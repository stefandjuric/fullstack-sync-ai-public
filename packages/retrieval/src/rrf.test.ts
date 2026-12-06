import { createHash } from 'node:crypto';
import { SOURCE_CHUNK_SCHEMA_VERSION, type SourceChunk } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RRF_BM25_WEIGHT,
  DEFAULT_RRF_GRAPH_WEIGHT,
  DEFAULT_RRF_K,
  fuseCandidatesRrf,
  type RrfBm25CandidateInput,
  type RrfGraphCandidateInput,
} from './rrf.js';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeChunk(id: string, file: string, startLine: number, text: string): SourceChunk {
  return {
    schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
    id,
    file,
    kind: 'function',
    symbolName: id,
    enclosingSymbol: null,
    span: { startLine, startColumn: 1, endLine: startLine + 2, endColumn: 10 },
    text,
    contentHash: sha256(text),
    sourceFileHash: sha256(`file:${file}`),
    graphNodeIds: [],
    parentChunkId: null,
    childChunkIds: [],
    completeness: 'complete',
    oversized: false,
    redacted: false,
    untrustedSourceData: true,
  };
}

describe('Deterministic Reciprocal Rank Fusion (@fssync/retrieval)', () => {
  it('matches hand-calculated RRF scores over the union of graph and BM25 candidates', () => {
    const cA = makeChunk('cA', 'src/a.ts', 1, 'export function a() {}');
    const cB = makeChunk('cB', 'src/b.ts', 1, 'export function b() {}');
    const cC = makeChunk('cC', 'src/c.ts', 1, 'export function c() {}');
    const cD = makeChunk('cD', 'src/d.ts', 1, 'export function d() {}');

    // Graph ranks: cA=1, cB=2, cC=3 (graph-only)
    const graphInputs: RrfGraphCandidateInput[] = [
      { rank: 1, chunkId: 'cA', chunk: cA, association: 'direct', distance: 0, linkedNodeIds: ['nA'], source: 'graph' },
      { rank: 2, chunkId: 'cB', chunk: cB, association: 'direct', distance: 1, linkedNodeIds: ['nB'], source: 'graph' },
      { rank: 3, chunkId: 'cC', chunk: cC, association: 'inherited', distance: 2, linkedNodeIds: ['nC'], source: 'graph' },
    ];
    // BM25 ranks: cB=1, cD=2 (bm25-only orphan), cA=4
    const bm25Inputs: RrfBm25CandidateInput[] = [
      { rank: 1, chunkId: 'cB', chunk: cB, score: 9.5, matchedTerms: ['b'] },
      { rank: 2, chunkId: 'cD', chunk: cD, score: 7.2, matchedTerms: ['d'], isOrphan: true },
      { rank: 4, chunkId: 'cA', chunk: cA, score: 5.0, matchedTerms: ['a'] },
    ];

    const res = fuseCandidatesRrf(graphInputs, bm25Inputs);
    expect(res.k).toBe(DEFAULT_RRF_K);
    expect(res.graphWeight).toBe(DEFAULT_RRF_GRAPH_WEIGHT);
    expect(res.bm25Weight).toBe(DEFAULT_RRF_BM25_WEIGHT);
    expect(res.stats).toEqual({
      graphInputCount: 3,
      bm25InputCount: 3,
      embeddingInputCount: 0,
      unionCount: 4,
      intersectionCount: 2,
      graphOnlyCount: 1,
      bm25OnlyCount: 1,
      embeddingOnlyCount: 0,
      duplicatesEliminated: 0,
    });
    expect(res.embeddingWeight).toBe(0);

    // Hand calculations (k = 60, wG = 1, wB = 1):
    // cB: 1/(60+2) + 1/(60+1) = 1/62 + 1/61
    // cA: 1/(60+1) + 1/(60+4) = 1/61 + 1/64
    // cD: 0        + 1/(60+2) = 1/62 (bm25-only, missing graphRank = null)
    // cC: 1/(60+3) + 0        = 1/63 (graph-only, missing bm25Rank = null)
    expect(res.candidates.map((c) => c.chunkId)).toEqual(['cB', 'cA', 'cD', 'cC']);

    const [r1, r2, r3, r4] = res.candidates;
    expect(r1!.fusedScore).toBeCloseTo(1 / 62 + 1 / 61, 12);
    expect(r1!.contributions.graph).toBeCloseTo(1 / 62, 12);
    expect(r1!.contributions.bm25).toBeCloseTo(1 / 61, 12);
    expect(r1!.sources).toEqual(['bm25', 'graph']);

    expect(r2!.fusedScore).toBeCloseTo(1 / 61 + 1 / 64, 12);
    expect(r2!.graphRank).toBe(1);
    expect(r2!.bm25Rank).toBe(4);

    // Missing-rank checks (union preserves single-retriever candidates cleanly)
    expect(r3!.chunkId).toBe('cD');
    expect(r3!.graphRank).toBeNull();
    expect(r3!.contributions.graph).toBe(0);
    expect(r3!.bm25Rank).toBe(2);
    expect(r3!.fusedScore).toBeCloseTo(1 / 62, 12);
    expect(r3!.graphAssociation).toBe('none');
    expect(r3!.isOrphan).toBe(true);

    expect(r4!.chunkId).toBe('cC');
    expect(r4!.bm25Rank).toBeNull();
    expect(r4!.bm25Score).toBeNull();
    expect(r4!.contributions.bm25).toBe(0);
    expect(r4!.fusedScore).toBeCloseTo(1 / 63, 12);
    expect(r4!.graphAssociation).toBe('inherited');

    // Custom weights: graphWeight = 2.0, bm25Weight = 0.5, k = 10
    const weighted = fuseCandidatesRrf(graphInputs, bm25Inputs, {
      k: 10,
      graphWeight: 2.0,
      bm25Weight: 0.5,
    });
    // cA: 2/11 + 0.5/14 vs cB: 2/12 + 0.5/11 -> cA wins
    expect(weighted.candidates[0]!.chunkId).toBe('cA');
    expect(weighted.candidates[0]!.fusedScore).toBeCloseTo(2 / 11 + 0.5 / 14, 12);
  });

  it('breaks exact fused-score ties deterministically and eliminates duplicates', () => {
    const c1 = makeChunk('c1', 'src/b.ts', 5, 'const x = 1;');
    const c2 = makeChunk('c2', 'src/a.ts', 20, 'const y = 2;');
    const c3 = makeChunk('c3', 'src/a.ts', 10, 'const z = 3;');

    // Equal score tie: c1 is graph-only rank 1 (1/61), c2 and c3 are bm25-only rank 1 (1/61)
    // Wait: both c2 and c3 have bm25Score = 4.0 and rank 1 (synthetic tie test) -> break by file asc -> startLine asc.
    const res = fuseCandidatesRrf(
      [
        { rank: 1, chunkId: 'c1', chunk: c1, association: 'direct', distance: 0, linkedNodeIds: [], source: 'graph' },
        // Duplicate chunkId with worse rank must be eliminated while keeping rank 1
        { rank: 5, chunkId: 'c1', chunk: c1, association: 'direct', distance: 2, linkedNodeIds: [], source: 'graph' },
      ],
      [
        { rank: 1, chunkId: 'c2', chunk: c2, score: 4.0, matchedTerms: ['y'] },
        { rank: 1, chunkId: 'c3', chunk: c3, score: 4.0, matchedTerms: ['z'] },
      ],
    );

    expect(res.stats.duplicatesEliminated).toBe(1);
    // All three have fusedScore = 1/61, retrieverCount = 1, bestSingleRank = 1.
    // Tie-break: bm25Score desc (c2 & c3 have 4.0 > c1's null), then file asc, then startLine asc -> c3, c2, c1.
    expect(res.candidates.map((c) => c.chunkId)).toEqual(['c3', 'c2', 'c1']);
  });

  it('rejects invalid fusion parameters and invalid ranks cleanly', () => {
    const c1 = makeChunk('c1', 'src/a.ts', 1, 'const a = 1;');
    const g: RrfGraphCandidateInput[] = [
      { rank: 1, chunkId: 'c1', chunk: c1, association: 'direct', distance: 0, linkedNodeIds: [], source: 'graph' },
    ];

    expect(() => fuseCandidatesRrf(g, [], { k: 0 })).toThrow(/Invalid RRF k/);
    expect(() => fuseCandidatesRrf(g, [], { k: -5 })).toThrow(/Invalid RRF k/);
    expect(() => fuseCandidatesRrf(g, [], { k: Number.NaN })).toThrow(/Invalid RRF k/);
    expect(() => fuseCandidatesRrf(g, [], { graphWeight: -1 })).toThrow(/graphWeight/);
    expect(() => fuseCandidatesRrf(g, [], { bm25Weight: -0.1 })).toThrow(/bm25Weight/);
    expect(() => fuseCandidatesRrf(g, [], { graphWeight: 0, bm25Weight: 0 })).toThrow(
      /at least one/,
    );
    expect(() =>
      fuseCandidatesRrf(g, [], { graphWeight: 0, bm25Weight: 0, embeddingWeight: -1 }),
    ).toThrow(/embeddingWeight/);
    expect(() => fuseCandidatesRrf(g, [], { limit: -1 })).toThrow(/limit/);
    expect(() =>
      fuseCandidatesRrf([{ ...g[0]!, rank: 0 }], []),
    ).toThrow(/Invalid graph rank/);
  });

  it('handles empty graph, empty lexical, or both empty cleanly', () => {
    const c1 = makeChunk('c1', 'src/a.ts', 1, 'const a = 1;');
    expect(fuseCandidatesRrf([], []).candidates).toEqual([]);
    const bm25Only = fuseCandidatesRrf([], [
      { rank: 1, chunkId: 'c1', chunk: c1, score: 3.1, matchedTerms: ['a'] },
    ]);
    expect(bm25Only.candidates).toHaveLength(1);
    expect(bm25Only.candidates[0]!.graphRank).toBeNull();
    expect(bm25Only.candidates[0]!.embeddingRank).toBeNull();
    expect(bm25Only.candidates[0]!.sources).toEqual(['bm25']);
    expect(bm25Only.candidates[0]!.contributions.embedding).toBe(0);
  });

  it('fuses an optional embedding channel without dropping single-retriever hits', () => {
    const cA = makeChunk('cA', 'src/a.ts', 1, 'export function a() {}');
    const cE = makeChunk('cE', 'src/e.ts', 1, 'export function e() {}');
    const res = fuseCandidatesRrf(
      [{ rank: 1, chunkId: 'cA', chunk: cA, association: 'direct', distance: 0, linkedNodeIds: ['nA'], source: 'graph' }],
      [],
      {
        embeddingWeight: 1,
        embeddingCandidates: [
          { rank: 1, chunkId: 'cE', chunk: cE, score: 0.91 },
          { rank: 2, chunkId: 'cA', chunk: cA, score: 0.55 },
        ],
      },
    );
    expect(res.stats.embeddingInputCount).toBe(2);
    expect(res.stats.embeddingOnlyCount).toBe(1);
    expect(res.candidates.map((c) => c.chunkId)).toEqual(['cA', 'cE']);
    expect(res.candidates[0]!.sources).toEqual(['embedding', 'graph']);
    expect(res.candidates[0]!.embeddingRank).toBe(2);
    expect(res.candidates[1]!.sources).toEqual(['embedding']);
    expect(res.candidates[1]!.graphRank).toBeNull();
  });
});
