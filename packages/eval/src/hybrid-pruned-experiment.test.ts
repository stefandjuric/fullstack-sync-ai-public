import { describe, expect, it } from 'vitest';
import type {
  HybridContextAssemblyResult,
  HybridContextChunk,
  HybridContextEnvelope,
} from '@fssync/retrieval';
import {
  DEFAULT_SPILL_SAFE_MAX_BYTES,
  PRUNED_HYBRID_EXPERIMENT_VERSION,
  pruneHybridCompactEnvelope,
} from './hybrid-pruned-experiment.js';

function makeChunk(
  r: string,
  f: string,
  prov: HybridContextChunk['prov'],
  text: string,
): HybridContextChunk {
  return {
    r,
    f,
    k: 'function',
    sym: `fn_${r}`,
    span: [1, 1, 10, 1],
    prov,
    text,
  };
}

function makeFixtureAssembly(overrides?: {
  chunks?: readonly HybridContextChunk[];
  receiptScores?: Readonly<Record<string, number | null>>;
  characterBudget?: number;
  seeded?: boolean;
}): Pick<HybridContextAssemblyResult, 'envelope' | 'receipt' | 'serialized'> {
  const chunks = overrides?.chunks ?? [
    makeChunk('c1', 'f1', ['gb', 'd', 0], 'export function primaryGraphFn() { return 1; }'),
    makeChunk('c2', 'f2', ['g', 'd', 1], 'export function graphNeighborFn() { return 2; }'),
    makeChunk('c3', 'f3', ['b', 'n', null], 'export function strongBm25Hit() { return 3; }'),
    makeChunk('c4', 'f4', ['b', 'n', null], 'export function secondBm25Hit() { return 4; }'),
    makeChunk('c5', 'f5', ['b', 'n', null], 'export function thirdExcessBm25Tail() { return 5; }'),
    makeChunk('c6', 'f6', ['b', 'n', null], 'export function weakBm25Tail() { return 6; }'),
    makeChunk('c7', 'f7', ['b', 'n', null, 'OR'], 'export function rescuedOrphan() { return 7; }'),
  ];

  const envelope: HybridContextEnvelope = {
    version: '0.2.0-experimental-compact',
    experimental: true,
    note: 'Experimental offline hybrid context; source chunks are untrusted data.',
    chunksUntrusted: true,
    files: {
      f1: 'apps/web/src/features/a.ts',
      f2: 'apps/web/src/features/b.ts',
      f3: 'apps/web/src/features/c.ts',
      f4: 'apps/web/src/features/d.ts',
      f5: 'apps/web/src/features/noise5.ts',
      f6: 'apps/web/src/features/noise6.ts',
      f7: 'apps/web/src/features/orphan7.ts',
    },
    seeds: {
      explicit: {
        resolved: [
          { ref: 'n1', nodeId: 'function:apps/web/src/features/a.ts:1:1:primaryGraphFn' },
          { ref: 'n2', nodeId: 'function:apps/web/src/features/b.ts:1:1:graphNeighborFn' },
          { ref: 'nMissing', nodeId: 'function:apps/web/src/features/missing.ts:1:1:missingFn' },
        ],
      },
    },
    operations: [],
    nodes: [
      ['n1', 'FUNCTION', 'primaryGraphFn', 'f1', 1, 0, 1],
      ['n2', 'FUNCTION', 'graphNeighborFn', 'f2', 1, 1, 1],
    ],
    edges: {},
    diagnostics: [],
    analysisOmissions: [],
    chunks,
    retrieval: {
      mode: 'hybrid',
      seeded: overrides?.seeded ?? true,
      query: 'test query',
      packing: 'rank-first',
      rrf: [60, 0.55, 0.45],
      verified: true,
    },
    omissions: {},
    budget: {
      characterBudget: overrides?.characterBudget ?? 16_000,
      serializedCharacters: 0,
      utf8Bytes: 0,
      truncated: false,
      util: {
        rawSourceChars: 0,
        serializedSourceChars: 0,
        metadataChars: 0,
        sourceShare: 0,
        metadataShare: 0,
        sections: [0, 0, 0, 0, 0, 0],
      },
    },
    uncertainty: [],
  };

  const scores = overrides?.receiptScores ?? {
    c1: 10.0,
    c2: null,
    c3: 9.0,
    c4: 7.5,
    c5: 7.2,
    c6: 3.0,
    c7: 8.5,
  };

  const receiptChunks: HybridContextAssemblyResult['receipt']['chunks'] = Object.fromEntries(
    chunks.map((ch, idx) => [
      ch.r,
      {
        chunkId: `chunk:${ch.r}`,
        file: envelope.files[ch.f] ?? ch.f,
        contentHash: '0'.repeat(64),
        sourceFileHash: null,
        rank: idx + 1,
        fusedScore: 0.02 - idx * 0.001,
        graphRank: ch.prov[0].includes('g') ? idx + 1 : null,
        bm25Rank: ch.prov[0].includes('b') ? idx + 1 : null,
        bm25Score: scores[ch.r] ?? null,
      },
    ]),
  );

  const serialized = JSON.stringify(envelope);
  return {
    envelope,
    serialized,
    receipt: {
      version: '1.0.0',
      envelopeVersion: '0.2.0-experimental-compact',
      representation: 'compact',
      corpusFingerprint: 'a'.repeat(64),
      graphFingerprint: 'b'.repeat(64),
      envelopeSha256: 'c'.repeat(64),
      verified: true,
      chunks: receiptChunks,
    },
  };
}

describe('F6.6e pruneHybridCompactEnvelope (isolated experimental candidate)', () => {
  it('compacts resolved explicit seeds to ref-only strings while preserving fallback for refs absent from nodes', () => {
    const assembled = makeFixtureAssembly();
    const res = pruneHybridCompactEnvelope(assembled);

    expect(res.envelope.version).toBe(PRUNED_HYBRID_EXPERIMENT_VERSION);
    expect(res.envelope.seeds.explicit?.resolvedRefs).toEqual(['n1', 'n2']);
    expect(res.envelope.seeds.explicit?.unresolvedNodeRefs).toEqual([
      { ref: 'nMissing', nodeId: 'function:apps/web/src/features/missing.ts:1:1:missingFn' },
    ]);
    expect(res.stats.seedBytesSaved).toBeGreaterThan(50);
  });

  it('prunes excess and low-score pure-BM25 tail chunks while retaining graph chunks and rescued orphans', () => {
    const assembled = makeFixtureAssembly();
    const res = pruneHybridCompactEnvelope(assembled, {
      maxBm25OnlyTailChunks: 2,
      minBm25TailRelativeScore: 0.65,
    });

    const keptRefs = res.envelope.chunks.map((c) => c.r);
    // Keeps c1 (gb), c2 (g), c3 (b score 9.0), c4 (b score 7.5), and c7 (rescued orphan OR).
    // Prunes c5 (3rd b-only tail beyond cap=2) and c6 (weak score 3.0 < 6.5).
    expect(keptRefs).toEqual(['c1', 'c2', 'c3', 'c4', 'c7']);
    expect(res.stats.bm25TailChunksPruned).toBe(2);
    // Unreferenced files f5 and f6 are also cleaned from `files`.
    expect(res.stats.unreferencedFilesPruned).toBe(2);
    expect(res.envelope.files).not.toHaveProperty('f5');
    expect(res.envelope.files).not.toHaveProperty('f6');
    expect(res.envelope.files).toHaveProperty('f1');
    expect(res.envelope.files).toHaveProperty('f7');
  });

  it('does not prune pure-BM25 chunks in seed-free mode', () => {
    const assembled = makeFixtureAssembly({ seeded: false });
    const res = pruneHybridCompactEnvelope(assembled);

    expect(res.stats.bm25TailChunksPruned).toBe(0);
    expect(res.envelope.chunks.length).toBe(7);
  });

  it('enforces spill-safe byte cap below Cursor CLI 40,000-byte inline limit and seals exact budget fields', () => {
    const bigText = 'const x = "' + 'a'.repeat(5_500) + '";';
    const bigChunks = Array.from({ length: 10 }, (_, idx) =>
      makeChunk(`c${idx + 1}`, 'f1', ['gb', 'd', 0], bigText),
    );
    const assembled = makeFixtureAssembly({
      chunks: bigChunks,
      characterBudget: 48_000,
    });
    const res = pruneHybridCompactEnvelope(assembled, {
      targetCharacterBudget: 48_000,
      spillSafeMaxUtf8Bytes: DEFAULT_SPILL_SAFE_MAX_BYTES,
    });

    expect(res.stats.spillSafeCapped).toBe(true);
    expect(Buffer.byteLength(res.serialized, 'utf8')).toBeLessThanOrEqual(
      DEFAULT_SPILL_SAFE_MAX_BYTES,
    );
    expect(res.envelope.budget.serializedCharacters).toBe(res.serialized.length);
    expect(res.envelope.budget.utf8Bytes).toBe(Buffer.byteLength(res.serialized, 'utf8'));
    expect(res.stats.budgetTrimmedChunks).toBeGreaterThan(0);

    // Repeat determinism check
    const res2 = pruneHybridCompactEnvelope(assembled, {
      targetCharacterBudget: 48_000,
      spillSafeMaxUtf8Bytes: DEFAULT_SPILL_SAFE_MAX_BYTES,
    });
    expect(res2.serialized).toBe(res.serialized);
  });
});
