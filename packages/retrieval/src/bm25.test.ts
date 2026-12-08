import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type FssyncConfig,
  type SourceChunk,
} from '@fssync/core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildBm25Index,
  computeBm25Idf,
  isBm25IndexStale,
  searchBm25Index,
} from './bm25.js';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeChunk(overrides: {
  id: string;
  file?: string;
  kind?: SourceChunk['kind'];
  symbolName?: string | null;
  enclosingSymbol?: string | null;
  startLine?: number;
  endLine?: number;
  text: string;
  sourceFileHash?: string | null;
  redacted?: boolean;
  contentHash?: string;
  untrustedSourceData?: true;
}): SourceChunk {
  const startLine = overrides.startLine ?? 1;
  const endLine = overrides.endLine ?? startLine;
  return {
    schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
    id: overrides.id,
    file: overrides.file ?? 'src/a.ts',
    kind: overrides.kind ?? 'function',
    symbolName: overrides.symbolName ?? null,
    enclosingSymbol: overrides.enclosingSymbol ?? null,
    span: { startLine, startColumn: 1, endLine, endColumn: 20 },
    text: overrides.text,
    contentHash: overrides.contentHash ?? sha256(overrides.text),
    sourceFileHash: overrides.sourceFileHash ?? sha256(`file:${overrides.file ?? 'src/a.ts'}`),
    graphNodeIds: [],
    parentChunkId: null,
    childChunkIds: [],
    completeness: 'complete',
    oversized: false,
    redacted: overrides.redacted ?? false,
    untrustedSourceData: overrides.untrustedSourceData ?? true,
  };
}

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Deterministic BM25 lexical index & scoring (@fssync/retrieval)', () => {
  it('matches hand-calculated standard BM25 scores (k1=1.2, b=0.75) to high precision', () => {
    // Pure single-field text corpus (metadata weights = 0) so every number is exact textbook BM25.
    const d1 = makeChunk({ id: 'c1', file: 'src/1.ts', text: 'alpha beta gamma' }); // len=3, tf(alpha)=1, tf(beta)=1
    const d2 = makeChunk({ id: 'c2', file: 'src/2.ts', text: 'alpha alpha delta epsilon zeta' }); // len=5, tf(alpha)=2
    const d3 = makeChunk({ id: 'c3', file: 'src/3.ts', text: 'beta delta eta theta' }); // len=4, tf(beta)=1

    const index = buildBm25Index([d1, d2, d3], {
      k1: 1.2,
      b: 0.75,
      fieldWeights: { text: 1, symbolName: 0, enclosingSymbol: 0, file: 0, kind: 0 },
    });

    expect(index.stats.documentCount).toBe(3);
    expect(index.stats.averageDocumentLength).toBeCloseTo((3 + 5 + 4) / 3, 12); // avgdl = 4

    // Hand calculation for query "alpha beta":
    // N = 3, avgdl = 4, k1 = 1.2, b = 0.75
    // df(alpha) = 2 -> idf(alpha) = ln((3 - 2 + 0.5) / (2 + 0.5) + 1) = ln(1.5/2.5 + 1) = ln(1.6)
    // df(beta)  = 2 -> idf(beta)  = ln(1.6)
    const idfAlpha = Math.log((3 - 2 + 0.5) / (2 + 0.5) + 1);
    const idfBeta = Math.log((3 - 2 + 0.5) / (2 + 0.5) + 1);
    expect(computeBm25Idf(3, 2)).toBeCloseTo(idfAlpha, 12);

    // d1 (len=3): norm = 1 - 0.75 + 0.75*(3/4) = 0.8125; k1*norm = 0.975
    //   alpha (tf=1): idf * (1 * 2.2) / (1 + 0.975)
    //   beta  (tf=1): idf * (1 * 2.2) / (1 + 0.975)
    const expectedD1 =
      idfAlpha * ((1 * 2.2) / (1 + 1.2 * 0.8125)) + idfBeta * ((1 * 2.2) / (1 + 1.2 * 0.8125));

    // d2 (len=5): norm = 1 - 0.75 + 0.75*(5/4) = 1.1875
    //   alpha (tf=2): idf * (2 * 2.2) / (2 + 1.2 * 1.1875)
    const expectedD2 = idfAlpha * ((2 * 2.2) / (2 + 1.2 * 1.1875));

    // d3 (len=4): norm = 1.0
    //   beta (tf=1): idf * (1 * 2.2) / (1 + 1.2)
    const expectedD3 = idfBeta * ((1 * 2.2) / (1 + 1.2));

    const res = searchBm25Index(index, 'alpha beta', { topK: 10 });
    expect(res.hits.map((h) => h.chunkId)).toEqual(['c1', 'c2', 'c3']);
    expect(res.hits[0]!.score).toBeCloseTo(expectedD1, 10);
    expect(res.hits[1]!.score).toBeCloseTo(expectedD2, 10);
    expect(res.hits[2]!.score).toBeCloseTo(expectedD3, 10);

    // Score equals sum of matched term contributions
    const sumD1 = res.hits[0]!.matchedTerms.reduce((s, m) => s + m.contribution, 0);
    expect(sumD1).toBeCloseTo(expectedD1, 10);
    expect(res.hits[0]!.matchedTerms.every((m) => m.matchedFields.includes('text'))).toBe(true);
  });

  it('ranks rare terms above common terms and obeys TF saturation and length normalization', () => {
    const textOnly = { text: 1, symbolName: 0, enclosingSymbol: 0, file: 0, kind: 0 };

    // 1. Rare vs common term: "common" in 4/4 docs, "rare" in 1/4 docs
    const rareCorpus = buildBm25Index(
      [
        makeChunk({ id: 'r1', text: 'common rare pad one' }),
        makeChunk({ id: 'r2', text: 'common common pad two' }),
        makeChunk({ id: 'r3', text: 'common filler pad three' }),
        makeChunk({ id: 'r4', text: 'common other pad four' }),
      ],
      { fieldWeights: textOnly },
    );
    const rareRes = searchBm25Index(rareCorpus, 'common rare');
    expect(rareRes.hits[0]!.chunkId).toBe('r1');
    const r1Terms = new Map(rareRes.hits[0]!.matchedTerms.map((m) => [m.term, m]));
    expect(r1Terms.get('rare')!.idf).toBeGreaterThan(r1Terms.get('common')!.idf);
    expect(r1Terms.get('rare')!.contribution).toBeGreaterThan(r1Terms.get('common')!.contribution);

    // 2. TF saturation (concave diminishing returns): equal doc length, tf=1 vs tf=2 vs tf=3
    const satCorpus = buildBm25Index(
      [
        makeChunk({ id: 's1', text: 'token a b c d' }),
        makeChunk({ id: 's2', text: 'token token a b c' }),
        makeChunk({ id: 's3', text: 'token token token a b' }),
        makeChunk({ id: 's4', text: 'x y z w q' }),
      ],
      { fieldWeights: textOnly, k1: 1.2, b: 0.75 },
    );
    const satRes = searchBm25Index(satCorpus, 'token');
    const scoreById = new Map(satRes.hits.map((h) => [h.chunkId, h.score]));
    const s1 = scoreById.get('s1')!;
    const s2 = scoreById.get('s2')!;
    const s3 = scoreById.get('s3')!;
    expect(s3).toBeGreaterThan(s2);
    expect(s2).toBeGreaterThan(s1);
    expect(s2 - s1).toBeGreaterThan(s3 - s2); // strict diminishing returns

    // k1 = 0 eliminates TF differentiation for equal-length docs
    const satZeroK1 = searchBm25Index(satCorpus, 'token', { k1: 0 });
    expect(satZeroK1.hits[0]!.score).toBeCloseTo(satZeroK1.hits[2]!.score, 10);

    // 3. Length normalization (b = 0.75 penalizes long doc; b = 0 removes length penalty)
    const lenCorpus = buildBm25Index(
      [
        makeChunk({ id: 'short', text: 'rollback guard' }),
        makeChunk({
          id: 'long',
          text: 'rollback guard padding one two three four five six seven eight nine ten',
        }),
        makeChunk({ id: 'other', text: 'unrelated words here' }),
      ],
      { fieldWeights: textOnly, k1: 1.2, b: 0.75 },
    );
    const lenNorm = searchBm25Index(lenCorpus, 'rollback');
    expect(lenNorm.hits[0]!.chunkId).toBe('short');
    expect(lenNorm.hits[0]!.score).toBeGreaterThan(lenNorm.hits[1]!.score);

    const noLenNorm = searchBm25Index(lenCorpus, 'rollback', { b: 0 });
    expect(noLenNorm.hits[0]!.score).toBeCloseTo(noLenNorm.hits[1]!.score, 10);
  });

  it('handles empty/unknown queries, deterministic tie-breaking, and candidate filters without changing scores', () => {
    const cB = makeChunk({ id: 'c-b', file: 'src/b.ts', startLine: 10, text: 'cache key' });
    const cA2 = makeChunk({ id: 'c-a2', file: 'src/a.ts', startLine: 20, text: 'cache key' });
    const cA1 = makeChunk({
      id: 'c-a1',
      file: 'src/a.ts',
      kind: 'validation-schema',
      symbolName: 'cacheSchema',
      startLine: 5,
      text: 'cache key',
    });

    // Different input orders must produce identical corpusFingerprint and identical hit ranking.
    const idx1 = buildBm25Index([cB, cA2, cA1], {
      fieldWeights: { text: 1, symbolName: 0, enclosingSymbol: 0, file: 0, kind: 0 },
    });
    const idx2 = buildBm25Index([cA1, cB, cA2], {
      fieldWeights: { text: 1, symbolName: 0, enclosingSymbol: 0, file: 0, kind: 0 },
    });
    expect(idx1.corpusFingerprint).toBe(idx2.corpusFingerprint);

    // Empty & unknown queries return 0 hits cleanly.
    expect(searchBm25Index(idx1, '').hits).toEqual([]);
    expect(searchBm25Index(idx1, '   ').hits).toEqual([]);
    expect(searchBm25Index(idx1, 'nonexistentTermXYZ').hits).toEqual([]);

    // Exact score tie breaks deterministically by file -> startLine -> startColumn -> chunkId.
    const tied1 = searchBm25Index(idx1, 'cache key');
    const tied2 = searchBm25Index(idx2, 'cache key');
    expect(tied1.hits.map((h) => h.chunkId)).toEqual(['c-a1', 'c-a2', 'c-b']);
    expect(tied2.hits.map((h) => h.chunkId)).toEqual(['c-a1', 'c-a2', 'c-b']);
    expect(tied1.hits[0]!.score).toBeCloseTo(tied1.hits[2]!.score, 10);

    // Filters (file, kind, symbol, allowedChunkIds) narrow candidates without altering BM25 score.
    const byFile = searchBm25Index(idx1, 'cache key', { filters: { files: ['src/b.ts'] } });
    expect(byFile.hits.map((h) => h.chunkId)).toEqual(['c-b']);
    expect(byFile.hits[0]!.score).toBeCloseTo(tied1.hits[2]!.score, 10);

    const byKind = searchBm25Index(idx1, 'cache key', {
      filters: { kinds: ['validation-schema'] },
    });
    expect(byKind.hits.map((h) => h.chunkId)).toEqual(['c-a1']);

    const bySymbol = searchBm25Index(idx1, 'cache key', {
      filters: { symbols: ['cacheSchema'] },
    });
    expect(bySymbol.hits.map((h) => h.chunkId)).toEqual(['c-a1']);

    const byAllowlist = searchBm25Index(idx1, 'cache key', {
      filters: { allowedChunkIds: new Set(['c-a2', 'c-b']) },
    });
    expect(byAllowlist.hits.map((h) => h.chunkId)).toEqual(['c-a2', 'c-b']);
    expect(byAllowlist.hits[0]!.score).toBeCloseTo(tied1.hits[1]!.score, 10);
  });

  it('rejects duplicate chunk IDs, tampered hashes, stale chunks, and redacted/rejected files, and detects staleness after source edits', () => {
    const valid = makeChunk({
      id: 'dup-1',
      file: 'src/ok.ts',
      text: 'export function ok() { return 1; }',
      sourceFileHash: 'hash-ok-v1',
    });
    const dupCopy = makeChunk({
      id: 'dup-1',
      file: 'src/ok.ts',
      text: 'export function ok() { return 2; }',
      sourceFileHash: 'hash-ok-v1',
    });
    const tampered = makeChunk({
      id: 'tampered-1',
      file: 'src/ok.ts',
      text: 'export function evil() {}',
      contentHash: '0'.repeat(64),
      sourceFileHash: 'hash-ok-v1',
    });
    const stale = makeChunk({
      id: 'stale-1',
      file: 'src/stale.ts',
      text: 'export function staleFn() {}',
      sourceFileHash: 'old-hash',
    });
    const rejected = makeChunk({
      id: 'rej-1',
      file: 'src/secret.ts',
      text: 'export const secret = "nope";',
      sourceFileHash: 'hash-secret',
    });

    const idx = buildBm25Index([valid, dupCopy, tampered, stale, rejected], {
      expectedFileHashes: {
        'src/ok.ts': 'hash-ok-v1',
        'src/stale.ts': 'new-hash',
        'src/secret.ts': 'hash-secret',
      },
      sourceIssues: [
        {
          file: 'src/secret.ts',
          status: 'rejected-sensitive',
          reason: 'Sensitive filename excluded.',
          skippedDescriptors: 1,
        },
      ],
    });

    expect(idx.stats.documentCount).toBe(1);
    expect(idx.diagnostics.duplicateChunkIds).toEqual(['dup-1']);
    expect(idx.diagnostics.skippedChunks.map((s) => s.reason).sort()).toEqual([
      'content-hash-mismatch',
      'duplicate-chunk-id',
      'rejected-source-file',
      'stale-file-hash',
    ]);

    // Staleness / invalidation detection when source file hashes change.
    expect(isBm25IndexStale(idx, { 'src/ok.ts': 'hash-ok-v1' })).toEqual({
      stale: false,
      changedFiles: [],
      removedFiles: [],
      addedFiles: [],
      corpusFingerprintMismatch: false,
    });
    expect(
      isBm25IndexStale(idx, { 'src/ok.ts': 'hash-ok-v2', 'src/new.ts': 'hash-new' }),
    ).toEqual({
      stale: true,
      changedFiles: ['src/ok.ts'],
      removedFiles: [],
      addedFiles: ['src/new.ts'],
      corpusFingerprintMismatch: false,
    });
    expect(isBm25IndexStale(idx, {})).toEqual({
      stale: true,
      changedFiles: [],
      removedFiles: ['src/ok.ts'],
      addedFiles: [],
      corpusFingerprintMismatch: false,
    });
  });

  it('indexes real post-redaction SourceChunks without leaking secrets and invalidates cleanly on real file edit', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-bm25-'));
    tempDirs.push(dir);
    fs.mkdirSync(path.join(dir, 'apps/web/src'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'apps/web/tsconfig.json'),
      JSON.stringify({ compilerOptions: { target: 'ES2022', jsx: 'react-jsx' } }),
    );
    fs.writeFileSync(
      path.join(dir, 'openapi.json'),
      JSON.stringify({ openapi: '3.0.3', info: { title: 't', version: '1' }, paths: {} }),
    );
    const authFile = path.join(dir, 'apps/web/src/authHelper.ts');
    fs.writeFileSync(
      authFile,
      `export function loadSessionToken() {\n  const apiKey = "fssync_syn_secret_SUPERSECRETVALUE99999";\n  return apiKey;\n}\n`,
    );
    fs.writeFileSync(
      path.join(dir, 'apps/web/src/secret.ts'),
      `export function hiddenSecret() { return "do-not-index"; }\n`,
    );

    const config: FssyncConfig = {
      projectName: 'bm25-test',
      frontend: { root: 'apps/web', tsconfig: 'apps/web/tsconfig.json', framework: 'react' },
      backend: { openapi: 'openapi.json' },
      matching: { ignorePaths: [], apiWrappers: [] },
    };

    const snap1 = buildProjectDependencyGraph({ projectRoot: dir, config });
    const extracted1 = extractProjectSourceChunks({
      projectRoot: dir,
      config,
      graphSnapshot: snap1,
    });
    const idx1 = buildBm25Index(extracted1.chunks, {
      expectedFileHashes: snap1.fileHashes,
      sourceIssues: extracted1.issues,
    });

    // Redacted secret value must never be searchable or present in index.
    expect(searchBm25Index(idx1, 'SUPERSECRETVALUE99999').hits).toEqual([]);
    expect(searchBm25Index(idx1, 'hiddenSecret').hits).toEqual([]);
    const found = searchBm25Index(idx1, 'loadSessionToken');
    expect(found.hits).toHaveLength(1);
    expect(found.hits[0]!.redacted).toBe(true);
    expect(found.hits[0]!.chunk.text).not.toContain('SUPERSECRETVALUE99999');

    // Modify source file -> index must be detected as stale, and rebuilt index must reflect edit.
    fs.writeFileSync(
      authFile,
      `export function loadSessionToken() {\n  return "updated-safe-marker";\n}\n`,
    );
    const snap2 = buildProjectDependencyGraph({ projectRoot: dir, config });
    const staleness = isBm25IndexStale(idx1, snap2.fileHashes);
    expect(staleness.stale).toBe(true);
    expect(staleness.changedFiles).toContain('apps/web/src/authHelper.ts');

    const extracted2 = extractProjectSourceChunks({
      projectRoot: dir,
      config,
      graphSnapshot: snap2,
    });
    const idx2 = buildBm25Index(extracted2.chunks, {
      expectedFileHashes: snap2.fileHashes,
      sourceIssues: extracted2.issues,
    });
    expect(idx2.corpusFingerprint).not.toBe(idx1.corpusFingerprint);
    expect(searchBm25Index(idx2, 'updated-safe-marker').hits).toHaveLength(1);
  });
});

describe('F14-R2.1 BM25 freshness vs zero-chunk inventory', () => {
  const chunkFile = 'src/impl.ts';
  const zeroFile = 'src/types-only.ts';
  const chunkHashV1 = 'hash-chunk-v1';
  const chunkHashV2 = 'hash-chunk-v2';
  const zeroHashV1 = 'hash-zero-v1';
  const zeroHashV2 = 'hash-zero-v2';

  function buildFreshIndex(params?: {
    chunks?: SourceChunk[];
    expectedFileHashes?: Record<string, string>;
  }) {
    const chunk = makeChunk({
      id: 'fn-1',
      file: chunkFile,
      text: 'export function run() { return 1; }',
      sourceFileHash: chunkHashV1,
    });
    const expectedFileHashes = params?.expectedFileHashes ?? {
      [chunkFile]: chunkHashV1,
      [zeroFile]: zeroHashV1,
    };
    return buildBm25Index(params?.chunks ?? [chunk], {
      expectedFileHashes,
    });
  }

  it('1+2: fresh index with unchanged chunk-bearing and zero-chunk files is not stale', () => {
    const idx = buildFreshIndex();
    expect(idx.version).toBe('1.1.0');
    expect(idx.fileHashes.get(chunkFile)).toBe(chunkHashV1);
    expect(idx.fileHashes.get(zeroFile)).toBe(zeroHashV1);
    expect(
      isBm25IndexStale(idx, { [chunkFile]: chunkHashV1, [zeroFile]: zeroHashV1 }),
    ).toEqual({
      stale: false,
      changedFiles: [],
      removedFiles: [],
      addedFiles: [],
      corpusFingerprintMismatch: false,
    });
  });

  it('3: modification of a chunk-bearing file marks changed', () => {
    const idx = buildFreshIndex();
    const report = isBm25IndexStale(idx, {
      [chunkFile]: chunkHashV2,
      [zeroFile]: zeroHashV1,
    });
    expect(report.stale).toBe(true);
    expect(report.changedFiles).toEqual([chunkFile]);
  });

  it('4: addition of a file producing chunks marks added (lexical rebuild required)', () => {
    const idx = buildFreshIndex();
    const report = isBm25IndexStale(idx, {
      [chunkFile]: chunkHashV1,
      [zeroFile]: zeroHashV1,
      'src/new-fn.ts': 'hash-new',
    });
    expect(report.stale).toBe(true);
    expect(report.addedFiles).toEqual(['src/new-fn.ts']);
  });

  it('5: removal of a chunk-bearing file marks removed', () => {
    const idx = buildFreshIndex();
    const report = isBm25IndexStale(idx, { [zeroFile]: zeroHashV1 });
    expect(report.stale).toBe(true);
    expect(report.removedFiles).toEqual([chunkFile]);
  });

  it('6: addition of a zero-chunk file marks added (fail-closed; re-extract before reuse)', () => {
    // Layer note: lexical index cannot prove the new file stays zero-chunk without
    // re-extraction. Graph/provider freshness is independently invalidated by the
    // new inventory entry; BM25 must rebuild (or re-bind inventory) as well.
    const idx = buildFreshIndex();
    const report = isBm25IndexStale(idx, {
      [chunkFile]: chunkHashV1,
      [zeroFile]: zeroHashV1,
      'src/new-types.ts': 'hash-new-zero',
    });
    expect(report.stale).toBe(true);
    expect(report.addedFiles).toEqual(['src/new-types.ts']);
  });

  it('7: modification of a zero-chunk file marks changed (fail-closed)', () => {
    // Layer note: file bytes changed so project fingerprint/graph may need rebuild.
    // BM25 corpus text is unchanged only if extraction still yields zero chunks —
    // unverifiable without re-extract, so lexical freshness fails closed.
    const idx = buildFreshIndex();
    const report = isBm25IndexStale(idx, {
      [chunkFile]: chunkHashV1,
      [zeroFile]: zeroHashV2,
    });
    expect(report.stale).toBe(true);
    expect(report.changedFiles).toEqual([zeroFile]);
  });

  it('8: removal of a zero-chunk file marks removed', () => {
    const idx = buildFreshIndex();
    const report = isBm25IndexStale(idx, { [chunkFile]: chunkHashV1 });
    expect(report.stale).toBe(true);
    expect(report.removedFiles).toEqual([zeroFile]);
  });

  it('9: zero-chunk file becoming chunk-bearing is detected via hash change then rebuild', () => {
    const idx = buildFreshIndex();
    const afterEdit = isBm25IndexStale(idx, {
      [chunkFile]: chunkHashV1,
      [zeroFile]: zeroHashV2,
    });
    expect(afterEdit.stale).toBe(true);

    const nowChunked = makeChunk({
      id: 'type-fn-1',
      file: zeroFile,
      text: 'export function newlyChunked() { return 2; }',
      sourceFileHash: zeroHashV2,
    });
    const rebuilt = buildBm25Index(
      [
        makeChunk({
          id: 'fn-1',
          file: chunkFile,
          text: 'export function run() { return 1; }',
          sourceFileHash: chunkHashV1,
        }),
        nowChunked,
      ],
      {
        expectedFileHashes: { [chunkFile]: chunkHashV1, [zeroFile]: zeroHashV2 },
      },
    );
    expect(rebuilt.stats.documentCount).toBe(2);
    expect(rebuilt.corpusFingerprint).not.toBe(idx.corpusFingerprint);
    expect(
      isBm25IndexStale(rebuilt, { [chunkFile]: chunkHashV1, [zeroFile]: zeroHashV2 }),
    ).toMatchObject({ stale: false });
  });

  it('10: chunk-bearing file becoming zero-chunk changes corpus fingerprint on rebuild', () => {
    const idx = buildFreshIndex();
    const rebuiltEmpty = buildBm25Index([], {
      expectedFileHashes: { [chunkFile]: chunkHashV2, [zeroFile]: zeroHashV1 },
    });
    expect(rebuiltEmpty.stats.documentCount).toBe(0);
    expect(rebuiltEmpty.corpusFingerprint).not.toBe(idx.corpusFingerprint);
    expect(rebuiltEmpty.fileHashes.get(chunkFile)).toBe(chunkHashV2);
    expect(
      isBm25IndexStale(rebuiltEmpty, { [chunkFile]: chunkHashV2, [zeroFile]: zeroHashV1 }),
    ).toMatchObject({ stale: false });
  });

  it('11: extraction/config identity is not implied by file hashes alone', () => {
    // Layer note: identical file hashes with a different chunk set change
    // corpusFingerprint. Callers must compare fingerprints (or rebuild) when
    // extraction options change; isBm25IndexStale file-hash mode alone is insufficient.
    const a = buildFreshIndex();
    const altChunk = makeChunk({
      id: 'fn-1-alt',
      file: chunkFile,
      text: 'export function run() { return 99; }',
      sourceFileHash: chunkHashV1,
    });
    const b = buildBm25Index([altChunk], {
      expectedFileHashes: { [chunkFile]: chunkHashV1, [zeroFile]: zeroHashV1 },
    });
    expect(a.corpusFingerprint).not.toBe(b.corpusFingerprint);
    expect(
      isBm25IndexStale(a, { [chunkFile]: chunkHashV1, [zeroFile]: zeroHashV1 }),
    ).toMatchObject({ stale: false, corpusFingerprintMismatch: false });
    expect(
      isBm25IndexStale(a, { [chunkFile]: chunkHashV1, [zeroFile]: zeroHashV1 }, {
        expectedCorpusFingerprint: b.corpusFingerprint,
      }),
    ).toEqual({
      stale: true,
      changedFiles: [],
      removedFiles: [],
      addedFiles: [],
      corpusFingerprintMismatch: true,
    });
  });

  it('12: changed corpus fingerprint option fails closed', () => {
    const idx = buildFreshIndex();
    expect(
      isBm25IndexStale(idx, { [chunkFile]: chunkHashV1, [zeroFile]: zeroHashV1 }, {
        expectedCorpusFingerprint: '0'.repeat(64),
      }).corpusFingerprintMismatch,
    ).toBe(true);
  });

  it('13+14: missing/incompatible index metadata fails closed', () => {
    const idx = buildFreshIndex();
    const broken = {
      ...idx,
      fileHashes: null as unknown as typeof idx.fileHashes,
    };
    const report = isBm25IndexStale(broken, { [chunkFile]: chunkHashV1 });
    expect(report.stale).toBe(true);
    expect(report.corpusFingerprintMismatch).toBe(true);
  });

  it('15: repeated index construction is deterministic including zero-chunk inventory', () => {
    const chunk = makeChunk({
      id: 'fn-1',
      file: chunkFile,
      text: 'export function run() { return 1; }',
      sourceFileHash: chunkHashV1,
    });
    const expected = { [chunkFile]: chunkHashV1, [zeroFile]: zeroHashV1 };
    const a = buildBm25Index([chunk], { expectedFileHashes: expected });
    const b = buildBm25Index([chunk], { expectedFileHashes: expected });
    expect(a.corpusFingerprint).toBe(b.corpusFingerprint);
    expect([...a.fileHashes.entries()]).toEqual([...b.fileHashes.entries()]);
    expect(isBm25IndexStale(a, expected)).toEqual(isBm25IndexStale(b, expected));
  });

  it('H1 valid-project reproduction: fresh index is not stale against snapshot.fileHashes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-bm25-h1-'));
    // Cleanup via parent afterEach tempDirs pattern is not used here; remove sync at end.
    try {
      fs.mkdirSync(path.join(dir, 'apps/web/src'), { recursive: true });
      fs.writeFileSync(
        path.join(dir, 'apps/web/tsconfig.json'),
        JSON.stringify({ compilerOptions: { target: 'ES2022', jsx: 'react-jsx' } }),
      );
      fs.writeFileSync(
        path.join(dir, 'openapi.json'),
        JSON.stringify({
          openapi: '3.0.3',
          info: { title: 't', version: '1' },
          paths: {
            '/api/users': {
              get: { responses: { '200': { description: 'ok' } } },
            },
          },
        }),
      );
      fs.writeFileSync(
        path.join(dir, 'apps/web/src/api.ts'),
        `export async function getUsers() {\n  return fetch('/api/users');\n}\n`,
      );
      fs.writeFileSync(
        path.join(dir, 'apps/web/src/types.ts'),
        `export type UserId = string;\n`,
      );
      const config: FssyncConfig = {
        projectName: 'h1',
        frontend: { root: 'apps/web', tsconfig: 'apps/web/tsconfig.json', framework: 'react' },
        backend: { openapi: 'openapi.json' },
        matching: { ignorePaths: [], apiWrappers: [] },
      };
      const snap = buildProjectDependencyGraph({ projectRoot: dir, config });
      const extracted = extractProjectSourceChunks({
        projectRoot: dir,
        config,
        graphSnapshot: snap,
      });
      const idx = buildBm25Index(extracted.chunks, {
        expectedFileHashes: snap.fileHashes,
        sourceIssues: extracted.issues,
      });
      const freshness = isBm25IndexStale(idx, snap.fileHashes ?? {});
      expect(freshness.stale).toBe(false);
      expect(freshness.addedFiles).toEqual([]);
      expect(Object.keys(snap.fileHashes ?? {}).some((f) => f.endsWith('types.ts'))).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
