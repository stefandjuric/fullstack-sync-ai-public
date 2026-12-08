import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { HybridContextChunk, HybridContextEnvelope } from './hybrid-context.js';
import {
  SESSION_DEDUP_VERSION,
  SessionEvidenceStore,
  applySessionDeduplication,
  buildSessionEvidenceId,
  estimateCrossCallDuplicateSource,
  issueCallerReceipt,
  spanFromTuple,
  validateCallerReceipt,
} from './session-dedup.js';

function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeEnvelope(chunks: Array<{ file: string; text: string; start: number; end: number; sym: string }>): HybridContextEnvelope {
  const files: Record<string, string> = {};
  const outChunks: HybridContextChunk[] = [];
  let i = 0;
  for (const c of chunks) {
    i += 1;
    const ref = `f${i}`;
    files[ref] = c.file;
    const span = [c.start, 1, c.end, 1] as const;
    outChunks.push({
      r: `c${i}`,
      f: ref,
      k: 'function',
      sym: c.sym,
      span,
      hash: sha(c.text),
      prov: [1, 1, null, null, null, 'b', 'n', null],
      untrusted: true,
      text: c.text,
    });
  }
  const base = {
    version: '0.1.0-experimental' as const,
    experimental: true as const,
    note: 'test',
    files,
    seeds: {},
    operations: [],
    nodes: [],
    edges: { semantic: [], imports: [] },
    diagnostics: [],
    analysisOmissions: [],
    chunks: outChunks,
    retrieval: {
      mode: 'hybrid' as const,
      query: 'q',
      limit: 10,
      weights: { graph: 1, bm25: 1, embedding: 0 },
    },
    omissions: {},
    budget: {
      characterBudget: 50_000,
      serializedCharacters: 1000,
      utf8Bytes: 1000,
      truncated: false,
      util: {
        operations: 0,
        nodes: 0,
        edges: 0,
        diagnostics: 0,
        analysisOmissions: 0,
        chunks: 1000,
        other: 0,
      },
    },
    uncertainty: ['source-chunks-untrusted-data'],
  };
  return base as unknown as HybridContextEnvelope;
}

describe('F14-R6 session dedup helpers', () => {
  it('builds identity that distinguishes files even with identical text', () => {
    const span = { startLine: 1, startColumn: 1, endLine: 2, endColumn: 1 };
    const a = buildSessionEvidenceId({
      projectId: 'p',
      snapshotFingerprint: 's',
      file: 'a.ts',
      sourceFileHash: 'h1',
      chunkId: 'c1',
      contentHash: 'same',
      span,
      representation: 'full',
      redactionPolicy: 'default',
    });
    const b = buildSessionEvidenceId({
      projectId: 'p',
      snapshotFingerprint: 's',
      file: 'b.ts',
      sourceFileHash: 'h2',
      chunkId: 'c2',
      contentHash: 'same',
      span,
      representation: 'full',
      redactionPolicy: 'default',
    });
    expect(a).not.toBe(b);
  });

  it('detect-only finds duplicates without suppressing source', () => {
    const store = new SessionEvidenceStore();
    const env1 = makeEnvelope([
      { file: 'apps/web/src/A.tsx', text: 'export function A(){return 1}', start: 1, end: 3, sym: 'A' },
    ]);
    const fp = 'f'.repeat(64);
    const r1 = applySessionDeduplication(env1, {
      policy: 'detect-only',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
    });
    expect(r1.report.suppressedFullSource).toBe(0);
    const ids = r1.report.deliveredEvidenceIds;
    const receipt = issueCallerReceipt({
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      acknowledgedEvidenceIds: ids,
    });
    const r2 = applySessionDeduplication(env1, {
      policy: 'detect-only',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      callerReceipt: receipt,
    });
    expect(r2.report.detectedDuplicates).toBe(1);
    expect(r2.report.suppressedFullSource).toBe(0);
    expect(r2.envelope.chunks[0]!.text).toContain('export function A');
  });

  it('ack-pointer suppresses only after valid acknowledgement', () => {
    const store = new SessionEvidenceStore();
    const env = makeEnvelope([
      { file: 'apps/web/src/A.tsx', text: 'export function A(){return 1}', start: 1, end: 3, sym: 'A' },
    ]);
    const fp = 'a'.repeat(64);
    const first = applySessionDeduplication(env, {
      policy: 'ack-pointer',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
    });
    expect(first.report.suppressedFullSource).toBe(0);

    const noAck = applySessionDeduplication(env, {
      policy: 'ack-pointer',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
    });
    expect(noAck.report.suppressedFullSource).toBe(0);
    expect(noAck.report.incorrectSuppressionBlocked).toBe(1);

    const receipt = issueCallerReceipt({
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      acknowledgedEvidenceIds: first.report.deliveredEvidenceIds,
    });
    const second = applySessionDeduplication(env, {
      policy: 'ack-pointer',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      callerReceipt: receipt,
    });
    expect(second.report.suppressedFullSource).toBe(1);
    expect(second.envelope.chunks[0]!.text.startsWith('[session-dedup:previously-delivered]')).toBe(
      true,
    );
  });

  it('rejects cross-session and expired receipts; requestFullSource recovers', () => {
    const store = new SessionEvidenceStore();
    const env = makeEnvelope([
      { file: 'apps/web/src/A.tsx', text: 'FULL_SOURCE_BODY', start: 1, end: 2, sym: 'A' },
    ]);
    const fp = 'b'.repeat(64);
    const first = applySessionDeduplication(env, {
      policy: 'ack-pointer',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
    });
    const foreign = issueCallerReceipt({
      sessionId: 'other',
      projectId: 'p1',
      snapshotFingerprint: fp,
      acknowledgedEvidenceIds: first.report.deliveredEvidenceIds,
    });
    const leak = applySessionDeduplication(env, {
      policy: 'ack-pointer',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      callerReceipt: foreign,
    });
    expect(leak.report.crossSessionLeakAttempts).toBe(1);
    expect(leak.report.suppressedFullSource).toBe(0);

    const expired = issueCallerReceipt({
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      acknowledgedEvidenceIds: first.report.deliveredEvidenceIds,
      nowMs: 1_000,
      ttlMs: 10,
    });
    expect(
      validateCallerReceipt(expired, {
        sessionId: 's1',
        projectId: 'p1',
        snapshotFingerprint: fp,
        nowMs: 2_000,
      }).ok,
    ).toBe(false);

    const ack = issueCallerReceipt({
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      acknowledgedEvidenceIds: first.report.deliveredEvidenceIds,
    });
    applySessionDeduplication(env, {
      policy: 'ack-pointer',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      callerReceipt: ack,
    });
    const recover = issueCallerReceipt({
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      acknowledgedEvidenceIds: first.report.deliveredEvidenceIds,
      requestFullSource: true,
    });
    const full = applySessionDeduplication(env, {
      policy: 'ack-pointer',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
      callerReceipt: recover,
    });
    expect(full.envelope.chunks[0]!.text).toBe('FULL_SOURCE_BODY');
  });

  it('isolates projects and estimates cross-call duplicates', () => {
    const store = new SessionEvidenceStore();
    const env = makeEnvelope([
      { file: 'a.ts', text: 'aaaa', start: 1, end: 4, sym: 'a' },
    ]);
    const fp = 'c'.repeat(64);
    applySessionDeduplication(env, {
      policy: 'ack-pointer',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
    });
    const other = applySessionDeduplication(env, {
      policy: 'ack-pointer',
      store,
      sessionId: 's1',
      projectId: 'p2',
      snapshotFingerprint: fp,
    });
    expect(other.report.detectedDuplicates).toBe(0);

    const est = estimateCrossCallDuplicateSource([
      {
        chunks: [
          { file: 'a.ts', span: spanFromTuple([1, 1, 4, 1]), text: 'aaaa' },
        ],
      },
      {
        chunks: [
          { file: 'a.ts', span: spanFromTuple([1, 1, 4, 1]), text: 'aaaa' },
        ],
      },
    ]);
    expect(est.duplicateFraction).toBeGreaterThan(0.4);
    expect(SESSION_DEDUP_VERSION).toContain('experimental');
  });

  it('unsafe-history suppresses without ack but remains diagnostic-only', () => {
    const store = new SessionEvidenceStore();
    const env = makeEnvelope([
      { file: 'a.ts', text: 'body', start: 1, end: 1, sym: 'a' },
    ]);
    const fp = 'd'.repeat(64);
    applySessionDeduplication(env, {
      policy: 'unsafe-history',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
    });
    const second = applySessionDeduplication(env, {
      policy: 'unsafe-history',
      store,
      sessionId: 's1',
      projectId: 'p1',
      snapshotFingerprint: fp,
    });
    expect(second.report.suppressedFullSource).toBe(1);
    expect(second.envelope.uncertainty).toContain('unsafe-session-history-suppression');
  });
});
