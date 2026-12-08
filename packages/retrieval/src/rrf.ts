import type { ChunkSelectionAssociation } from '@fssync/context';
import type {
  SourceChunk,
  SourceChunkCompleteness,
  SourceChunkKind,
  SourceChunkSpan,
} from '@fssync/core';

export const HYBRID_RETRIEVAL_VERSION = '0.1.0-experimental' as const;

export const DEFAULT_RRF_K = 60;
export const DEFAULT_RRF_GRAPH_WEIGHT = 1.0;
export const DEFAULT_RRF_BM25_WEIGHT = 1.0;
export const DEFAULT_RRF_EMBEDDING_WEIGHT = 1.0;

export const RRF_TIE_BREAKING_POLICY =
  'fusedScore desc -> retrieverCount desc -> bestSingleRank asc -> bm25Score desc -> embeddingScore desc -> file asc -> span.startLine asc -> span.startColumn asc -> chunkId asc';

export type HybridCandidateSource = 'graph' | 'bm25' | 'graph-expansion' | 'embedding';

export type HybridGraphAssociation = ChunkSelectionAssociation | 'none';

export interface RrfFusionOptions {
  /** RRF smoothing constant k > 0 (default 60). */
  k?: number;
  /** Weight for the graph candidate channel >= 0 (default 1.0). */
  graphWeight?: number;
  /** Weight for the BM25 candidate channel >= 0 (default 1.0). */
  bm25Weight?: number;
  /**
   * Weight for the optional embedding candidate channel >= 0 (default 0).
   * When 0, embedding candidates are ignored even if supplied.
   */
  embeddingWeight?: number;
  /** Optional embedding channel inputs (F8.21 experimental). */
  embeddingCandidates?: readonly RrfEmbeddingCandidateInput[];
  /** Maximum fused candidates to return (default unbounded). */
  limit?: number;
}

export interface RrfGraphCandidateInput {
  readonly rank: number;
  readonly chunkId: string;
  readonly chunk: SourceChunk;
  readonly association: ChunkSelectionAssociation;
  readonly distance: number | null;
  readonly linkedNodeIds: readonly string[];
  /** Distinguishes direct graph retrieval from lexical-to-graph expansion. */
  readonly source: 'graph' | 'graph-expansion';
  readonly isOrphan?: boolean;
  readonly hasAmbiguousOwnership?: boolean;
}

export interface RrfBm25CandidateInput {
  readonly rank: number;
  readonly chunkId: string;
  readonly chunk: SourceChunk;
  readonly score: number;
  readonly matchedTerms: readonly string[];
  readonly isOrphan?: boolean;
  readonly hasAmbiguousOwnership?: boolean;
  readonly graphNodeIds?: readonly string[];
}

export interface RrfEmbeddingCandidateInput {
  readonly rank: number;
  readonly chunkId: string;
  readonly chunk: SourceChunk;
  readonly score: number;
  readonly isOrphan?: boolean;
  readonly hasAmbiguousOwnership?: boolean;
  readonly graphNodeIds?: readonly string[];
}

export interface FusedHybridCandidate {
  /** 1-based final fused rank. */
  readonly rank: number;
  readonly chunkId: string;
  /** Total RRF fused score across active channels. */
  readonly fusedScore: number;
  readonly contributions: {
    readonly graph: number;
    readonly bm25: number;
    readonly embedding: number;
  };
  /** 1-based rank in the graph channel, or `null` if absent from graph retrieval. */
  readonly graphRank: number | null;
  /** 1-based rank in the BM25 channel, or `null` if absent from lexical retrieval. */
  readonly bm25Rank: number | null;
  /** 1-based rank in the embedding channel, or `null` if absent. */
  readonly embeddingRank: number | null;
  /** Raw BM25 score, or `null` if absent from lexical retrieval. */
  readonly bm25Score: number | null;
  /** Raw embedding similarity score, or `null` if absent. */
  readonly embeddingScore: number | null;
  readonly bm25MatchedTerms: readonly string[];
  /** Sorted unique retrieval origins. */
  readonly sources: readonly HybridCandidateSource[];
  /** Graph association kind (`'direct' | 'operation-callsite' | 'enclosing-header' | 'inherited' | 'module-co-located' | 'none'`). */
  readonly graphAssociation: HybridGraphAssociation;
  readonly graphDistance: number | null;
  /** Verified graph node IDs associated with this chunk (empty for orphan chunks). */
  readonly graphNodeIds: readonly string[];
  readonly isOrphan: boolean;
  readonly hasAmbiguousOwnership: boolean;
  readonly file: string;
  readonly kind: SourceChunkKind;
  readonly symbolName: string | null;
  readonly enclosingSymbol: string | null;
  readonly span: SourceChunkSpan;
  readonly completeness: SourceChunkCompleteness;
  readonly redacted: boolean;
  readonly contentHash: string;
  readonly sourceFileHash: string | null;
  readonly untrustedSourceData: true;
  readonly chunk: SourceChunk;
}

export interface RrfFusionResult {
  readonly k: number;
  readonly graphWeight: number;
  readonly bm25Weight: number;
  readonly embeddingWeight: number;
  readonly tieBreakingPolicy: string;
  readonly stats: {
    readonly graphInputCount: number;
    readonly bm25InputCount: number;
    readonly embeddingInputCount: number;
    readonly unionCount: number;
    readonly intersectionCount: number;
    readonly graphOnlyCount: number;
    readonly bm25OnlyCount: number;
    readonly embeddingOnlyCount: number;
    readonly duplicatesEliminated: number;
  };
  readonly candidates: readonly FusedHybridCandidate[];
}

export function validateRrfParams(
  k: number,
  graphWeight: number,
  bm25Weight: number,
  embeddingWeight = 0,
): void {
  if (!Number.isFinite(k) || k <= 0) {
    throw new Error(`Invalid RRF k parameter: expected finite number > 0, received ${String(k)}.`);
  }
  if (!Number.isFinite(graphWeight) || graphWeight < 0) {
    throw new Error(
      `Invalid RRF graphWeight parameter: expected finite number >= 0, received ${String(graphWeight)}.`,
    );
  }
  if (!Number.isFinite(bm25Weight) || bm25Weight < 0) {
    throw new Error(
      `Invalid RRF bm25Weight parameter: expected finite number >= 0, received ${String(bm25Weight)}.`,
    );
  }
  if (!Number.isFinite(embeddingWeight) || embeddingWeight < 0) {
    throw new Error(
      `Invalid RRF embeddingWeight parameter: expected finite number >= 0, received ${String(embeddingWeight)}.`,
    );
  }
  if (graphWeight === 0 && bm25Weight === 0 && embeddingWeight === 0) {
    throw new Error(
      'Invalid RRF weights: at least one of graphWeight, bm25Weight, or embeddingWeight must be > 0.',
    );
  }
}

function validateRank(rank: number, label: string, chunkId: string): void {
  if (!Number.isInteger(rank) || rank < 1) {
    throw new Error(
      `Invalid ${label} rank for chunk "${chunkId}": expected positive integer >= 1, received ${String(rank)}.`,
    );
  }
}

/**
 * Deterministic Reciprocal Rank Fusion (RRF) over canonical chunk IDs.
 *
 * Merges the **union** of graph, BM25, and optional embedding candidates:
 * `fusedScore(c) = Σ weight_r / (k + rank_r)` for each retriever r that lists c.
 *
 * Missing-rank behavior: a candidate present in only one retriever receives `null` for the
 * missing rank and `0` contribution from that retriever (never dropped or fabricated).
 */
export function fuseCandidatesRrf(
  graphCandidates: readonly RrfGraphCandidateInput[],
  bm25Candidates: readonly RrfBm25CandidateInput[],
  options?: RrfFusionOptions,
): RrfFusionResult {
  const k = options?.k ?? DEFAULT_RRF_K;
  const graphWeight = options?.graphWeight ?? DEFAULT_RRF_GRAPH_WEIGHT;
  const bm25Weight = options?.bm25Weight ?? DEFAULT_RRF_BM25_WEIGHT;
  const embeddingWeight = options?.embeddingWeight ?? 0;
  validateRrfParams(k, graphWeight, bm25Weight, embeddingWeight);

  if (
    options?.limit !== undefined &&
    (!Number.isInteger(options.limit) || options.limit < 0)
  ) {
    throw new Error(
      `Invalid RRF limit parameter: expected non-negative integer, received ${String(options.limit)}.`,
    );
  }

  let duplicatesEliminated = 0;

  // Deduplicate each input channel by canonical chunkId, keeping the best (lowest) rank.
  const graphById = new Map<string, RrfGraphCandidateInput>();
  for (const entry of graphCandidates) {
    validateRank(entry.rank, 'graph', entry.chunkId);
    const existing = graphById.get(entry.chunkId);
    if (!existing) {
      graphById.set(entry.chunkId, entry);
    } else {
      duplicatesEliminated += 1;
      if (entry.rank < existing.rank) {
        graphById.set(entry.chunkId, entry);
      }
    }
  }

  const bm25ById = new Map<string, RrfBm25CandidateInput>();
  for (const entry of bm25Candidates) {
    validateRank(entry.rank, 'bm25', entry.chunkId);
    const existing = bm25ById.get(entry.chunkId);
    if (!existing) {
      bm25ById.set(entry.chunkId, entry);
    } else {
      duplicatesEliminated += 1;
      if (entry.rank < existing.rank) {
        bm25ById.set(entry.chunkId, entry);
      }
    }
  }

  const embeddingById = new Map<string, RrfEmbeddingCandidateInput>();
  const embeddingInputs =
    embeddingWeight > 0 ? (options?.embeddingCandidates ?? []) : [];
  for (const entry of embeddingInputs) {
    validateRank(entry.rank, 'embedding', entry.chunkId);
    const existing = embeddingById.get(entry.chunkId);
    if (!existing) {
      embeddingById.set(entry.chunkId, entry);
    } else {
      duplicatesEliminated += 1;
      if (entry.rank < existing.rank) {
        embeddingById.set(entry.chunkId, entry);
      }
    }
  }

  const unionIds = new Set<string>([
    ...graphById.keys(),
    ...bm25ById.keys(),
    ...embeddingById.keys(),
  ]);
  let intersectionCount = 0;
  let graphOnlyCount = 0;
  let bm25OnlyCount = 0;
  let embeddingOnlyCount = 0;

  interface WorkingCandidate {
    chunkId: string;
    fusedScore: number;
    graphContribution: number;
    bm25Contribution: number;
    embeddingContribution: number;
    retrieverCount: number;
    bestSingleRank: number;
    graphRank: number | null;
    bm25Rank: number | null;
    embeddingRank: number | null;
    bm25Score: number | null;
    embeddingScore: number | null;
    bm25MatchedTerms: readonly string[];
    sources: readonly HybridCandidateSource[];
    graphAssociation: HybridGraphAssociation;
    graphDistance: number | null;
    graphNodeIds: readonly string[];
    isOrphan: boolean;
    hasAmbiguousOwnership: boolean;
    chunk: SourceChunk;
  }

  const merged: WorkingCandidate[] = [];

  for (const chunkId of unionIds) {
    const g = graphById.get(chunkId);
    const b = bm25ById.get(chunkId);
    const e = embeddingById.get(chunkId);
    const channelCount = (g ? 1 : 0) + (b ? 1 : 0) + (e ? 1 : 0);
    if (channelCount >= 2) intersectionCount += 1;
    else if (g) graphOnlyCount += 1;
    else if (b) bm25OnlyCount += 1;
    else embeddingOnlyCount += 1;

    const graphContribution = g ? graphWeight / (k + g.rank) : 0;
    const bm25Contribution = b ? bm25Weight / (k + b.rank) : 0;
    const embeddingContribution = e ? embeddingWeight / (k + e.rank) : 0;
    const fusedScore = graphContribution + bm25Contribution + embeddingContribution;

    const sources: HybridCandidateSource[] = [];
    if (g) sources.push(g.source);
    if (b) sources.push('bm25');
    if (e) sources.push('embedding');
    sources.sort((a, s) => a.localeCompare(s));

    const chunk = (g ?? b ?? e)!.chunk;
    const nodeIdSet = new Set<string>();
    if (g) {
      for (const id of g.linkedNodeIds) nodeIdSet.add(id);
    }
    if (b?.graphNodeIds) {
      for (const id of b.graphNodeIds) nodeIdSet.add(id);
    }
    if (e?.graphNodeIds) {
      for (const id of e.graphNodeIds) nodeIdSet.add(id);
    }

    const retrieverCount = channelCount;
    const bestSingleRank = Math.min(
      g?.rank ?? Infinity,
      b?.rank ?? Infinity,
      e?.rank ?? Infinity,
    );

    merged.push({
      chunkId,
      fusedScore,
      graphContribution,
      bm25Contribution,
      embeddingContribution,
      retrieverCount,
      bestSingleRank,
      graphRank: g?.rank ?? null,
      bm25Rank: b?.rank ?? null,
      embeddingRank: e?.rank ?? null,
      bm25Score: b?.score ?? null,
      embeddingScore: e?.score ?? null,
      bm25MatchedTerms: b?.matchedTerms ?? [],
      sources,
      graphAssociation: g?.association ?? 'none',
      graphDistance: g?.distance ?? null,
      graphNodeIds: [...nodeIdSet].sort((a, id) => a.localeCompare(id)),
      isOrphan: g?.isOrphan ?? b?.isOrphan ?? e?.isOrphan ?? false,
      hasAmbiguousOwnership:
        g?.hasAmbiguousOwnership ?? b?.hasAmbiguousOwnership ?? e?.hasAmbiguousOwnership ?? false,
      chunk,
    });
  }

  // Deterministic canonical tie-breaking.
  merged.sort(
    (a, b) =>
      b.fusedScore - a.fusedScore ||
      b.retrieverCount - a.retrieverCount ||
      a.bestSingleRank - b.bestSingleRank ||
      (b.bm25Score ?? -1) - (a.bm25Score ?? -1) ||
      (b.embeddingScore ?? -1) - (a.embeddingScore ?? -1) ||
      a.chunk.file.localeCompare(b.chunk.file) ||
      a.chunk.span.startLine - b.chunk.span.startLine ||
      a.chunk.span.startColumn - b.chunk.span.startColumn ||
      a.chunkId.localeCompare(b.chunkId),
  );

  const sliced = options?.limit !== undefined ? merged.slice(0, options.limit) : merged;

  const candidates: FusedHybridCandidate[] = sliced.map((item, idx) => ({
    rank: idx + 1,
    chunkId: item.chunkId,
    fusedScore: item.fusedScore,
    contributions: {
      graph: item.graphContribution,
      bm25: item.bm25Contribution,
      embedding: item.embeddingContribution,
    },
    graphRank: item.graphRank,
    bm25Rank: item.bm25Rank,
    embeddingRank: item.embeddingRank,
    bm25Score: item.bm25Score,
    embeddingScore: item.embeddingScore,
    bm25MatchedTerms: item.bm25MatchedTerms,
    sources: item.sources,
    graphAssociation: item.graphAssociation,
    graphDistance: item.graphDistance,
    graphNodeIds: item.graphNodeIds,
    isOrphan: item.isOrphan,
    hasAmbiguousOwnership: item.hasAmbiguousOwnership,
    file: item.chunk.file,
    kind: item.chunk.kind,
    symbolName: item.chunk.symbolName,
    enclosingSymbol: item.chunk.enclosingSymbol,
    span: item.chunk.span,
    completeness: item.chunk.completeness,
    redacted: item.chunk.redacted,
    contentHash: item.chunk.contentHash,
    sourceFileHash: item.chunk.sourceFileHash,
    untrustedSourceData: item.chunk.untrustedSourceData,
    chunk: item.chunk,
  }));

  return {
    k,
    graphWeight,
    bm25Weight,
    embeddingWeight,
    tieBreakingPolicy: RRF_TIE_BREAKING_POLICY,
    stats: {
      graphInputCount: graphById.size,
      bm25InputCount: bm25ById.size,
      embeddingInputCount: embeddingById.size,
      unionCount: unionIds.size,
      intersectionCount,
      graphOnlyCount,
      bm25OnlyCount,
      embeddingOnlyCount,
      duplicatesEliminated,
    },
    candidates,
  };
}
