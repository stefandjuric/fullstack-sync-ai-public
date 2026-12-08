import { describe, expect, it } from 'vitest';
import {
  applyAdaptiveRerank,
  resolveAdaptiveChannelWeights,
  type ExperimentalRankingMode,
} from './adaptive-ranking.js';
import { classifyQueryIntent } from './query-intent.js';
import type { FusedHybridCandidate } from './rrf.js';
import type { SourceChunk } from '@fssync/core';

function fakeChunk(
  id: string,
  file: string,
  symbolName: string | null,
  kind: SourceChunk['kind'] = 'function',
): SourceChunk {
  return {
    schemaVersion: '1.0.0',
    id,
    file,
    kind,
    symbolName,
    enclosingSymbol: null,
    span: { startLine: 1, startColumn: 1, endLine: 10, endColumn: 1 },
    text: `export function ${symbolName ?? 'x'}() {}`,
    contentHash: 'a'.repeat(64),
    sourceFileHash: 'b'.repeat(64),
    completeness: 'complete',
    oversized: false,
    redacted: false,
    graphNodeIds: [],
    parentChunkId: null,
    childChunkIds: [],
    untrustedSourceData: true,
  };
}

function cand(
  partial: Partial<FusedHybridCandidate> &
    Pick<FusedHybridCandidate, 'chunkId' | 'rank' | 'fusedScore' | 'file' | 'symbolName'>,
): FusedHybridCandidate {
  const chunk = fakeChunk(partial.chunkId, partial.file, partial.symbolName, partial.kind);
  return {
    rank: partial.rank,
    chunkId: partial.chunkId,
    fusedScore: partial.fusedScore,
    contributions: { graph: 0.01, bm25: 0.01, embedding: 0 },
    graphRank: 1,
    bm25Rank: 1,
    embeddingRank: null,
    bm25Score: 1,
    embeddingScore: null,
    bm25MatchedTerms: [],
    sources: ['bm25'],
    graphAssociation: 'none',
    graphDistance: null,
    graphNodeIds: [],
    isOrphan: false,
    hasAmbiguousOwnership: false,
    file: partial.file,
    kind: partial.kind ?? 'function',
    symbolName: partial.symbolName,
    enclosingSymbol: null,
    span: chunk.span,
    completeness: 'complete',
    redacted: false,
    contentHash: chunk.contentHash,
    sourceFileHash: chunk.sourceFileHash,
    untrustedSourceData: true,
    chunk,
    ...partial,
  };
}

describe('adaptive ranking (F14-R3)', () => {
  it('resolves query-dependent channel weights with embeddings disabled', () => {
    const symbol = resolveAdaptiveChannelWeights(classifyQueryIntent('AuthGate'));
    expect(symbol.embeddingWeight).toBe(0);
    expect(symbol.bm25Weight).toBeGreaterThan(symbol.graphWeight);

    const impact = resolveAdaptiveChannelWeights(
      classifyQueryIntent('change impact of CheckoutPage'),
    );
    expect(impact.embeddingWeight).toBe(0);
    expect(impact.graphWeight).toBeGreaterThan(impact.bm25Weight);

    const ambiguous = resolveAdaptiveChannelWeights(
      classifyQueryIntent('random prose about widgets and banners'),
    );
    expect(ambiguous.graphWeight).toBe(1);
    expect(ambiguous.bm25Weight).toBe(1);
  });

  it('boosts exact unique symbol definitions without promoting ambiguous names', () => {
    const unique = [
      cand({
        chunkId: 'c1',
        rank: 2,
        fusedScore: 0.02,
        file: 'a.ts',
        symbolName: 'AuthGate',
      }),
      cand({
        chunkId: 'c2',
        rank: 1,
        fusedScore: 0.05,
        file: 'noise.ts',
        symbolName: 'NoiseWidget',
      }),
    ];
    const boosted = applyAdaptiveRerank(unique, 'AuthGate', { mode: 'symbol-aware' });
    expect(boosted.candidates[0]!.symbolName).toBe('AuthGate');
    expect(boosted.report.contributions[0]!.reasons.some((r) => r.includes('symbol-boost'))).toBe(
      true,
    );

    const ambiguous = [
      cand({
        chunkId: 'd1',
        rank: 1,
        fusedScore: 0.04,
        file: 'a.ts',
        symbolName: 'update',
      }),
      cand({
        chunkId: 'd2',
        rank: 2,
        fusedScore: 0.03,
        file: 'b.ts',
        symbolName: 'update',
      }),
      cand({
        chunkId: 'd3',
        rank: 3,
        fusedScore: 0.02,
        file: 'c.ts',
        symbolName: 'Other',
      }),
    ];
    const amb = applyAdaptiveRerank(ambiguous, 'update', { mode: 'symbol-aware' });
    const reasons = amb.report.contributions
      .filter((c) => c.chunkId === 'd1' || c.chunkId === 'd2')
      .flatMap((c) => c.reasons)
      .join(' ');
    expect(reasons).toContain('ambiguous-not-unique');
  });

  it('applies file coherence and saturation without unconditional test penalties', () => {
    const multi = [
      cand({
        chunkId: 'f1',
        rank: 1,
        fusedScore: 0.1,
        file: 'CheckoutPage.tsx',
        symbolName: 'CheckoutPage',
      }),
      cand({
        chunkId: 'f2',
        rank: 2,
        fusedScore: 0.09,
        file: 'CheckoutPage.tsx',
        symbolName: 'submitOrder',
      }),
      cand({
        chunkId: 'f3',
        rank: 3,
        fusedScore: 0.08,
        file: 'Noise.tsx',
        symbolName: 'Noise',
      }),
      cand({
        chunkId: 'f4',
        rank: 4,
        fusedScore: 0.07,
        file: 'Noise.tsx',
        symbolName: 'moreNoise',
      }),
    ];
    const result = applyAdaptiveRerank(multi, 'checkout flow', {
      mode: 'file-coherence',
      limit: 3,
    });
    expect(result.candidates).toHaveLength(3);
    expect(
      result.report.contributions.some((c) => c.reasons.some((r) => r.includes('file-coherence'))),
    ).toBe(true);
  });

  it('keeps off mode byte-stable relative to input order/scores', () => {
    const input = [
      cand({
        chunkId: 'a',
        rank: 1,
        fusedScore: 0.2,
        file: 'a.ts',
        symbolName: 'A',
      }),
      cand({
        chunkId: 'b',
        rank: 2,
        fusedScore: 0.1,
        file: 'b.ts',
        symbolName: 'B',
      }),
    ];
    const modes: ExperimentalRankingMode[] = ['off', 'adaptive-weights'];
    for (const mode of modes) {
      const out = applyAdaptiveRerank(input, 'AuthGate', { mode });
      expect(out.candidates.map((c) => c.chunkId)).toEqual(['a', 'b']);
      expect(out.candidates.map((c) => c.fusedScore)).toEqual([0.2, 0.1]);
    }
  });
});
