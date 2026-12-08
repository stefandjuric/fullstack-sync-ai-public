import { createHash } from 'node:crypto';
import {
  selectGraphChunkCandidates,
  type AmbiguousSeed,
  type ChunkSelectionAssociation,
  type MissingSeed,
  type OperationSeed,
  type SymbolSeed,
  type TaskContextRequest,
  type TaskDirection,
} from '@fssync/context';
import {
  SOURCE_CHUNK_SCHEMA_VERSION,
  type GraphChunkIndex,
  type ImpactRelation,
  type ProjectGraphSnapshot,
  type SourceChunk,
} from '@fssync/core';
import { isBm25IndexStale, searchBm25Index } from './bm25.js';
import {
  DEFAULT_RRF_BM25_WEIGHT,
  DEFAULT_RRF_GRAPH_WEIGHT,
  DEFAULT_RRF_K,
  fuseCandidatesRrf,
  HYBRID_RETRIEVAL_VERSION,
  RRF_TIE_BREAKING_POLICY,
  validateRrfParams,
  DEFAULT_RRF_EMBEDDING_WEIGHT,
  type FusedHybridCandidate,
  type RrfBm25CandidateInput,
  type RrfEmbeddingCandidateInput,
  type RrfGraphCandidateInput,
} from './rrf.js';
import {
  discoverSeeds,
  type LexicalChunkSeedHint,
  type SeedDiscoveryReport,
  type SeedOperationContract,
  type SeedSelectionPolicy,
} from './seed-discovery.js';
import type { Bm25Index, Bm25SearchFilters, Bm25StalenessReport } from './types.js';
import { EmbeddingProviderError } from './embedding-provider.js';
import {
  applyAdaptiveRerank,
  resolveAdaptiveChannelWeights,
  type AdaptiveRankingReport,
  type ExperimentalRankingMode,
} from './adaptive-ranking.js';
import { classifyQueryIntent } from './query-intent.js';

export type HybridSeedDiscoveryMode =
  | 'legacy-bm25-association'
  | 'explainable-v1'
  | 'budget-aware'
  | 'api-anchoring'
  | 'combined';

export type HybridRetrievalMode = 'graph-only' | 'bm25-only' | 'embedding-only' | 'hybrid';

export type { ExperimentalRankingMode, AdaptiveRankingReport };
export interface HybridGraphSeedInput {
  readonly nodeIds?: readonly string[];
  readonly symbols?: readonly (string | SymbolSeed)[];
  readonly files?: readonly string[];
  readonly operations?: readonly (string | OperationSeed)[];
  readonly direction?: TaskDirection;
  readonly maxDepth?: number;
  readonly relation?: ImpactRelation;
  readonly edgeType?: TaskContextRequest['edgeType'];
}

export interface HybridRetrievalRequest {
  /** Retrieval mode: `'graph-only'`, `'bm25-only'`, `'embedding-only'`, or `'hybrid'` (default `'hybrid'`). */
  readonly mode?: HybridRetrievalMode;
  /** Free-text natural-language or code query (used by lexical / embedding / hybrid modes). */
  readonly query?: string;
  /** Optional explicit exact graph seeds (used by `'graph-only'` and seeded `'hybrid'`). */
  readonly graphSeeds?: HybridGraphSeedInput;
  /** Optional deterministic BM25 candidate filters. */
  readonly bm25Filters?: Bm25SearchFilters;
}

export interface HybridRetrievalOptions {
  /** RRF smoothing constant k > 0 (default 60). */
  readonly rrfK?: number;
  /** RRF weight for graph channel >= 0 (default 1.0). */
  readonly graphWeight?: number;
  /** RRF weight for BM25 channel >= 0 (default 1.0). */
  readonly bm25Weight?: number;
  /**
   * RRF weight for the optional embedding channel >= 0 (default 0).
   * Set > 0 only when `embeddingCandidates` are supplied (F8.21).
   */
  readonly embeddingWeight?: number;
  /**
   * Precomputed embedding hits (from `searchEmbeddingIndex`). Required when
   * `mode === 'embedding-only'` or `embeddingWeight > 0`. Fail-closed if missing —
   * never silently substitutes BM25/graph.
   */
  readonly embeddingCandidates?: readonly RrfEmbeddingCandidateInput[];
  /** Maximum candidates retained from the graph channel before fusion (default 100). */
  readonly graphCandidateLimit?: number;
  /** Maximum candidates retained from the BM25 channel before fusion (default 100). */
  readonly bm25CandidateLimit?: number;
  /** Maximum candidates retained from the embedding channel before fusion (default 100). */
  readonly embeddingCandidateLimit?: number;
  /** Maximum final candidates returned (default 50). */
  readonly limit?: number;
  /** Enable bounded graph expansion from top lexical chunks in hybrid mode (default true). */
  readonly enableLexicalGraphExpansion?: boolean;
  /** Top BM25 chunks inspected for seed discovery / lexical graph expansion (default 5). */
  readonly expansionTopLexicalChunks?: number;
  /** Maximum verified graph seed nodes discovered from lexical chunks (default 8). */
  readonly maxDiscoveredSeedNodes?: number;
  /** Maximum additional chunks added via bounded lexical-to-graph expansion in seeded hybrid (default 15). */
  readonly maxExpandedChunks?: number;
  /** Graph traversal depth for seed-free discovered seeds (default 2). */
  readonly seedFreeMaxDepth?: number;
  /** Graph traversal direction for seed-free discovered seeds (default `'both'`). */
  readonly seedFreeDirection?: TaskDirection;
  /**
   * Seed-free discovery algorithm.
   * - `'explainable-v1'` (default, F8.18 frozen): NL + BM25-association with F8.18 quotas
   * - `'legacy-bm25-association'`: pre-F8.18 BM25 chunk associations only
   * - `'budget-aware'`: F8.19 budget-aware selection without soft API anchoring
   * - `'api-anchoring'`: F8.19 API soft anchoring with F8.18-style quotas
   * - `'combined'`: F8.19 budget-aware selection + API anchoring
   */
  readonly seedDiscoveryMode?: HybridSeedDiscoveryMode;
  /** Character budget forwarded into budget-aware seed selection. */
  readonly characterBudget?: number;
  /** Optional OpenAPI contracts for operationId / path anchoring. */
  readonly operations?: readonly SeedOperationContract[];
  /** Verify chunk SHA-256 & snapshot file-hash freshness before emitting candidates (default true). */
  readonly verifyFreshness?: boolean;
  /**
   * Experimental adaptive ranking mode (F14-R3). Default `'off'` preserves frozen fixed RRF weights
   * and post-fusion order. Does not enable embeddings.
   */
  readonly rankingMode?: ExperimentalRankingMode;
}

function seedModeFlags(mode: HybridSeedDiscoveryMode): {
  enableApiAnchoring: boolean;
  selectionPolicy: SeedSelectionPolicy;
} {
  switch (mode) {
    case 'budget-aware':
      return { enableApiAnchoring: false, selectionPolicy: 'budget-aware' };
    case 'api-anchoring':
      return { enableApiAnchoring: true, selectionPolicy: 'f818-quotas' };
    case 'combined':
      return { enableApiAnchoring: true, selectionPolicy: 'budget-aware' };
    case 'explainable-v1':
    default:
      return { enableApiAnchoring: false, selectionPolicy: 'f818-quotas' };
  }
}

export interface DiscoveredLexicalSeed {
  readonly fromChunkId: string;
  readonly fromChunkRank: number;
  readonly nodeIds: readonly string[];
  readonly association: 'direct' | 'inherited';
  readonly ambiguousOwnership: boolean;
}

export interface HybridSeedDiscoveryReport {
  readonly performed: boolean;
  readonly inspectedLexicalChunkIds: readonly string[];
  readonly discoveredSeeds: readonly DiscoveredLexicalSeed[];
  readonly seedNodeIds: readonly string[];
  readonly skippedOrphanChunkIds: readonly string[];
  readonly ambiguousChunkIds: readonly string[];
  /** Explainable F8.18 seed discovery detail (accepted/rejected/ambiguous with reasons). */
  readonly detail?: SeedDiscoveryReport;
}

export interface HybridExpansionReport {
  readonly performed: boolean;
  readonly seedChunkIds: readonly string[];
  readonly expandedNodeIds: readonly string[];
  readonly addedChunkIds: readonly string[];
  readonly skippedOrphanChunkIds: readonly string[];
  readonly boundedByLimit: boolean;
}

export interface HybridSkippedCandidate {
  readonly chunkId: string;
  readonly file: string;
  readonly reason: 'stale-file-hash' | 'content-hash-mismatch' | 'invalid-chunk';
}

export interface HybridRetrievalResult {
  readonly version: typeof HYBRID_RETRIEVAL_VERSION;
  readonly mode: HybridRetrievalMode;
  readonly seeded: boolean;
  readonly query: string;
  readonly fusion: {
    readonly algorithm: 'rrf' | 'graph-only' | 'bm25-only' | 'embedding-only';
    readonly k: number;
    readonly graphWeight: number;
    readonly bm25Weight: number;
    readonly embeddingWeight: number;
    readonly tieBreakingPolicy: string;
  };
  readonly explicitSeeds: {
    readonly supplied: boolean;
    readonly resolvedNodeIds: readonly string[];
    readonly ambiguous: readonly AmbiguousSeed[];
    readonly missing: readonly MissingSeed[];
  };
  readonly seedDiscovery: HybridSeedDiscoveryReport;
  readonly expansion: HybridExpansionReport;
  readonly poolStats: {
    readonly graphDirectCandidates: number;
    readonly graphExpandedCandidates: number;
    readonly graphTotalCandidates: number;
    readonly bm25Candidates: number;
    readonly embeddingCandidates: number;
    readonly unionCandidates: number;
    readonly intersectionCandidates: number;
    readonly graphOnlyCandidates: number;
    readonly bm25OnlyCandidates: number;
    readonly embeddingOnlyCandidates: number;
    readonly duplicatesEliminated: number;
    readonly returnedCandidates: number;
    readonly orphanCandidatesReturned: number;
    readonly ambiguousCandidatesReturned: number;
  };
  readonly diagnostics: {
    readonly bm25IndexStaleness: Bm25StalenessReport;
    readonly skippedUnverifiedCandidates: readonly HybridSkippedCandidate[];
    readonly graphBoundedByDepth: boolean;
    readonly graphUnretrievedBeyondDepth: number;
    /** Present when experimental rankingMode !== 'off'. */
    readonly adaptiveRanking?: AdaptiveRankingReport;
  };
  readonly candidates: readonly FusedHybridCandidate[];
}

const DEFAULT_GRAPH_CANDIDATE_LIMIT = 100;
const DEFAULT_BM25_CANDIDATE_LIMIT = 100;
const DEFAULT_RESULT_LIMIT = 50;
const DEFAULT_EXPANSION_TOP_LEXICAL = 5;
const DEFAULT_MAX_DISCOVERED_SEEDS = 8;
const DEFAULT_MAX_EXPANDED_CHUNKS = 15;
const DEFAULT_SEED_FREE_MAX_DEPTH = 2;

const SEMANTIC_EDGE_TYPES = new Set<string>(['CALLS', 'RENDERS', 'USES_HOOK', 'CONSUMES_API', 'REFERENCES', 'ENCLOSED_BY']);

function hasExplicitGraphSeeds(seeds?: HybridGraphSeedInput): boolean {
  if (!seeds) return false;
  return Boolean(
    (seeds.nodeIds && seeds.nodeIds.length > 0) ||
      (seeds.symbols && seeds.symbols.length > 0) ||
      (seeds.files && seeds.files.length > 0) ||
      (seeds.operations && seeds.operations.length > 0),
  );
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function verifyChunkSafety(
  chunk: SourceChunk,
  snapshotFileHashes: Readonly<Record<string, string>> | undefined,
  verifyFreshness: boolean,
): HybridSkippedCandidate | null {
  if (chunk.schemaVersion !== SOURCE_CHUNK_SCHEMA_VERSION || chunk.untrustedSourceData !== true) {
    return { chunkId: chunk.id, file: chunk.file, reason: 'invalid-chunk' };
  }
  if (sha256Hex(chunk.text) !== chunk.contentHash) {
    return { chunkId: chunk.id, file: chunk.file, reason: 'content-hash-mismatch' };
  }
  if (verifyFreshness && snapshotFileHashes) {
    const expected = snapshotFileHashes[chunk.file];
    if (expected && (!chunk.sourceFileHash || chunk.sourceFileHash !== expected)) {
      return { chunkId: chunk.id, file: chunk.file, reason: 'stale-file-hash' };
    }
  }
  return null;
}

function buildGraphRequest(seeds: HybridGraphSeedInput): TaskContextRequest {
  return {
    ...(seeds.nodeIds && seeds.nodeIds.length > 0 ? { nodeIds: [...seeds.nodeIds] } : {}),
    ...(seeds.symbols && seeds.symbols.length > 0 ? { symbols: [...seeds.symbols] } : {}),
    ...(seeds.files && seeds.files.length > 0 ? { files: [...seeds.files] } : {}),
    ...(seeds.operations && seeds.operations.length > 0
      ? { operations: [...seeds.operations] }
      : {}),
    direction: seeds.direction ?? 'dependencies',
    maxDepth: seeds.maxDepth ?? 4,
    relation: seeds.relation ?? 'semantic',
    ...(seeds.edgeType ? { edgeType: seeds.edgeType } : {}),
    characterBudget: 262144,
  };
}

/**
 * Deterministic bounded 1-hop semantic graph expansion from high-ranked lexical chunks.
 *
 * Strictly uses verified direct/inherited graph links from `graphChunkIndex` and existing
 * semantic edges in `snapshot.edges`. Never fabricates ownership, never walks MODULE siblings,
 * never expands entire oversized components, and prevents cycles via visited sets.
 */
function expandFromLexicalChunks(
  snapshot: ProjectGraphSnapshot,
  graphChunkIndex: GraphChunkIndex,
  topBm25Hits: readonly RrfBm25CandidateInput[],
  existingGraphChunkIds: ReadonlySet<string>,
  params: {
    maxSeedChunks: number;
    maxExpandedChunks: number;
    orphanSet: ReadonlySet<string>;
    ambiguousSet: ReadonlySet<string>;
    verifyFreshness: boolean;
    skipped: HybridSkippedCandidate[];
  },
): {
  expandedCandidates: RrfGraphCandidateInput[];
  report: HybridExpansionReport;
} {
  const inspected = topBm25Hits.slice(0, params.maxSeedChunks);
  const seedChunkIds: string[] = [];
  const skippedOrphanChunkIds: string[] = [];
  const seedNodeIds: string[] = [];
  const seenSeedNodes = new Set<string>();

  for (const hit of inspected) {
    const info = graphChunkIndex.getNodesForChunk(hit.chunkId);
    if (!info || info.classification === 'orphan') {
      skippedOrphanChunkIds.push(hit.chunkId);
      continue;
    }
    seedChunkIds.push(hit.chunkId);
    const linked =
      info.classification === 'direct' ? info.directNodeIds : info.inheritedNodeIds;
    for (const nodeId of linked) {
      if (!seenSeedNodes.has(nodeId)) {
        seenSeedNodes.add(nodeId);
        seedNodeIds.push(nodeId);
      }
    }
  }

  if (seedNodeIds.length === 0 || params.maxExpandedChunks <= 0) {
    return {
      expandedCandidates: [],
      report: {
        performed: inspected.length > 0,
        seedChunkIds,
        expandedNodeIds: [],
        addedChunkIds: [],
        skippedOrphanChunkIds,
        boundedByLimit: false,
      },
    };
  }

  // Build deterministic 1-hop semantic adjacency (excluding MODULE nodes to avoid module-sibling blowup).
  const nodeById = new Map(snapshot.nodes.map((n) => [n.id, n]));
  const neighborNodes = new Set<string>();

  for (const edge of snapshot.edges) {
    if (!SEMANTIC_EDGE_TYPES.has(edge.type)) continue;
    if (seenSeedNodes.has(edge.source) && !seenSeedNodes.has(edge.target)) {
      const targetNode = nodeById.get(edge.target);
      if (targetNode && targetNode.type !== 'MODULE') neighborNodes.add(edge.target);
    }
    if (seenSeedNodes.has(edge.target) && !seenSeedNodes.has(edge.source)) {
      const sourceNode = nodeById.get(edge.source);
      if (sourceNode && sourceNode.type !== 'MODULE') neighborNodes.add(edge.source);
    }
  }

  const sortedNeighbors = [...neighborNodes].sort((a, b) => a.localeCompare(b));
  const addedChunkIds: string[] = [];
  const addedSet = new Set<string>(existingGraphChunkIds);
  const expandedCandidates: RrfGraphCandidateInput[] = [];
  let boundedByLimit = false;

  const tryAddChunk = (
    chunk: SourceChunk,
    association: ChunkSelectionAssociation,
    linkedNodeId: string,
  ): boolean => {
    if (addedSet.has(chunk.id)) return true;
    if (expandedCandidates.length >= params.maxExpandedChunks) {
      boundedByLimit = true;
      return false;
    }
    const safetyErr = verifyChunkSafety(chunk, snapshot.fileHashes, params.verifyFreshness);
    if (safetyErr) {
      params.skipped.push(safetyErr);
      return true;
    }
    addedSet.add(chunk.id);
    addedChunkIds.push(chunk.id);
    expandedCandidates.push({
      rank: 1, // reassigned cleanly after appending to direct graph candidates
      chunkId: chunk.id,
      chunk,
      association,
      distance: 1,
      linkedNodeIds: [...new Set([...chunk.graphNodeIds, linkedNodeId])].sort((a, b) =>
        a.localeCompare(b),
      ),
      source: 'graph-expansion',
      isOrphan: params.orphanSet.has(chunk.id),
      hasAmbiguousOwnership: params.ambiguousSet.has(chunk.id),
    });
    return true;
  };

  for (const neighborId of sortedNeighbors) {
    if (boundedByLimit) break;
    const node = nodeById.get(neighborId);
    if (!node) continue;

    if (node.type === 'API_OPERATION') {
      for (const link of graphChunkIndex.getChunksForOperation(neighborId)) {
        const chunk = graphChunkIndex.chunkById.get(link.chunkId);
        if (!chunk) continue;
        if (!tryAddChunk(chunk, 'operation-callsite', neighborId)) break;
      }
      continue;
    }

    for (const entry of graphChunkIndex.getChunksForNode(neighborId, { includeInherited: false })) {
      const chunk = graphChunkIndex.chunkById.get(entry.chunkId);
      if (!chunk) continue;
      if (!tryAddChunk(chunk, 'direct', neighborId)) break;
    }
  }

  return {
    expandedCandidates,
    report: {
      performed: true,
      seedChunkIds,
      expandedNodeIds: sortedNeighbors,
      addedChunkIds,
      skippedOrphanChunkIds,
      boundedByLimit,
    },
  };
}

/**
 * Deterministic offline hybrid candidate retrieval combining graph-assisted chunk retrieval
 * and BM25 lexical retrieval via Reciprocal Rank Fusion (RRF).
 *
 * Strictly candidate-level retrieval — separated from final context serialization (F6.5b).
 * Supports `'graph-only'`, `'bm25-only'`, `'embedding-only'`, and `'hybrid'` modes.
 * Embedding hits must be precomputed and passed via `embeddingCandidates` (async search
 * stays outside this sync API). Explicit embedding requests fail closed when hits are absent.
 */
export function retrieveHybridCandidates(
  snapshot: ProjectGraphSnapshot,
  graphChunkIndex: GraphChunkIndex,
  bm25Index: Bm25Index,
  request: HybridRetrievalRequest,
  options?: HybridRetrievalOptions,
): HybridRetrievalResult {
  const mode: HybridRetrievalMode = request.mode ?? 'hybrid';
  const query = request.query ?? '';
  const rankingMode: ExperimentalRankingMode = options?.rankingMode ?? 'off';
  const rrfK = options?.rrfK ?? DEFAULT_RRF_K;
  const intentForWeights =
    rankingMode === 'adaptive-weights' || rankingMode === 'combined'
      ? classifyQueryIntent(query)
      : null;
  const adaptiveWeights = intentForWeights
    ? resolveAdaptiveChannelWeights(intentForWeights)
    : null;
  // Explicit caller weights always win; adaptive weights only fill defaults when rankingMode asks.
  const graphWeight =
    options?.graphWeight ??
    adaptiveWeights?.graphWeight ??
    DEFAULT_RRF_GRAPH_WEIGHT;
  const bm25Weight =
    options?.bm25Weight ??
    adaptiveWeights?.bm25Weight ??
    DEFAULT_RRF_BM25_WEIGHT;
  const embeddingWeight =
    options?.embeddingWeight ??
    (mode === 'embedding-only'
      ? DEFAULT_RRF_EMBEDDING_WEIGHT
      : options?.embeddingCandidates && options.embeddingCandidates.length > 0
        ? DEFAULT_RRF_EMBEDDING_WEIGHT
        : 0);
  validateRrfParams(
    rrfK,
    mode === 'embedding-only' ? 0 : mode === 'bm25-only' ? 0 : graphWeight,
    mode === 'embedding-only' || mode === 'graph-only' ? 0 : bm25Weight,
    mode === 'graph-only' || mode === 'bm25-only' ? 0 : embeddingWeight,
  );

  const embeddingRequested =
    mode === 'embedding-only' || (embeddingWeight > 0 && mode === 'hybrid');
  if (embeddingRequested && (!options?.embeddingCandidates || options.embeddingCandidates.length === 0)) {
    throw new EmbeddingProviderError(
      `Embedding retrieval was explicitly requested (mode=${mode}, embeddingWeight=${embeddingWeight}) but no embeddingCandidates were supplied. Refusing to substitute BM25/graph.`,
      'PROVIDER_UNAVAILABLE',
      { details: { mode, embeddingWeight } },
    );
  }

  const graphCandidateLimit = Math.max(
    0,
    options?.graphCandidateLimit ?? DEFAULT_GRAPH_CANDIDATE_LIMIT,
  );
  const bm25CandidateLimit = Math.max(
    0,
    options?.bm25CandidateLimit ?? DEFAULT_BM25_CANDIDATE_LIMIT,
  );
  const embeddingCandidateLimit = Math.max(
    0,
    options?.embeddingCandidateLimit ?? DEFAULT_BM25_CANDIDATE_LIMIT,
  );
  const limit = Math.max(0, options?.limit ?? DEFAULT_RESULT_LIMIT);
  const enableExpansion = options?.enableLexicalGraphExpansion ?? true;
  const expansionTopLexical = Math.max(
    0,
    options?.expansionTopLexicalChunks ?? DEFAULT_EXPANSION_TOP_LEXICAL,
  );
  const maxDiscoveredSeeds = Math.max(
    0,
    options?.maxDiscoveredSeedNodes ?? DEFAULT_MAX_DISCOVERED_SEEDS,
  );
  const maxExpandedChunks = Math.max(
    0,
    options?.maxExpandedChunks ?? DEFAULT_MAX_EXPANDED_CHUNKS,
  );
  const verifyFreshness = options?.verifyFreshness ?? true;
  const seedDiscoveryMode: HybridSeedDiscoveryMode =
    options?.seedDiscoveryMode ?? 'explainable-v1';

  const orphanSet = new Set(graphChunkIndex.diagnostics.orphanChunkIds);
  const ambiguousSet = new Set(graphChunkIndex.diagnostics.ambiguousOwnership.map((a) => a.chunkId));
  const bm25IndexStaleness = isBm25IndexStale(bm25Index, snapshot.fileHashes ?? {});
  const skippedUnverified: HybridSkippedCandidate[] = [];

  const explicitSeedsSupplied = hasExplicitGraphSeeds(request.graphSeeds);

  // 1. BM25 lexical candidate channel (for `'bm25-only'` and `'hybrid'`).
  const bm25Inputs: RrfBm25CandidateInput[] = [];
  if (mode === 'bm25-only' || mode === 'hybrid') {
    const bm25Res = searchBm25Index(bm25Index, query, {
      topK: bm25CandidateLimit,
      ...(request.bm25Filters ? { filters: request.bm25Filters } : {}),
    });
    let bm25Rank = 0;
    for (const hit of bm25Res.hits) {
      const safetyErr = verifyChunkSafety(hit.chunk, snapshot.fileHashes, verifyFreshness);
      if (safetyErr) {
        skippedUnverified.push(safetyErr);
        continue;
      }
      bm25Rank += 1;
      const nodeLookup = graphChunkIndex.getNodesForChunk(hit.chunkId);
      const verifiedNodeIds =
        nodeLookup && nodeLookup.classification === 'direct'
          ? nodeLookup.directNodeIds
          : nodeLookup && nodeLookup.classification === 'inherited'
            ? nodeLookup.inheritedNodeIds
            : [];
      bm25Inputs.push({
        rank: bm25Rank,
        chunkId: hit.chunkId,
        chunk: hit.chunk,
        score: hit.score,
        matchedTerms: hit.matchedTerms.map((m) => m.term),
        isOrphan: orphanSet.has(hit.chunkId),
        hasAmbiguousOwnership: ambiguousSet.has(hit.chunkId),
        graphNodeIds: verifiedNodeIds,
      });
    }
  }

  // 2. Graph candidate channel (explicit seeds OR deterministic seed-free discovery).
  const directGraphInputs: RrfGraphCandidateInput[] = [];
  const expandedGraphInputs: RrfGraphCandidateInput[] = [];
  let explicitResolved: readonly string[] = [];
  let explicitAmbiguous: readonly AmbiguousSeed[] = [];
  let explicitMissing: readonly MissingSeed[] = [];
  let graphBoundedByDepth = false;
  let graphUnretrievedBeyondDepth = 0;

  let seedDiscovery: HybridSeedDiscoveryReport = {
    performed: false,
    inspectedLexicalChunkIds: [],
    discoveredSeeds: [],
    seedNodeIds: [],
    skippedOrphanChunkIds: [],
    ambiguousChunkIds: [],
  };

  let expansion: HybridExpansionReport = {
    performed: false,
    seedChunkIds: [],
    expandedNodeIds: [],
    addedChunkIds: [],
    skippedOrphanChunkIds: [],
    boundedByLimit: false,
  };

  // 1b. Embedding candidate channel (precomputed; F8.21 experimental).
  const embeddingInputs: RrfEmbeddingCandidateInput[] = [];
  if (embeddingRequested && options?.embeddingCandidates) {
    let eRank = 0;
    for (const hit of options.embeddingCandidates.slice(0, embeddingCandidateLimit)) {
      const safetyErr = verifyChunkSafety(hit.chunk, snapshot.fileHashes, verifyFreshness);
      if (safetyErr) {
        skippedUnverified.push(safetyErr);
        continue;
      }
      eRank += 1;
      const nodeLookup = graphChunkIndex.getNodesForChunk(hit.chunkId);
      const verifiedNodeIds =
        nodeLookup && nodeLookup.classification === 'direct'
          ? nodeLookup.directNodeIds
          : nodeLookup && nodeLookup.classification === 'inherited'
            ? nodeLookup.inheritedNodeIds
            : [];
      embeddingInputs.push({
        rank: eRank,
        chunkId: hit.chunkId,
        chunk: hit.chunk,
        score: hit.score,
        isOrphan: orphanSet.has(hit.chunkId),
        hasAmbiguousOwnership: ambiguousSet.has(hit.chunkId),
        graphNodeIds: hit.graphNodeIds ?? verifiedNodeIds,
      });
    }
  }

  if (mode === 'graph-only' || (mode === 'hybrid' && explicitSeedsSupplied)) {
    if (explicitSeedsSupplied && request.graphSeeds) {
      const graphSel = selectGraphChunkCandidates(
        snapshot,
        graphChunkIndex,
        buildGraphRequest(request.graphSeeds),
        { candidateLimit: graphCandidateLimit },
      );
      explicitResolved = graphSel.seeds.resolvedNodeIds;
      explicitAmbiguous = graphSel.seeds.ambiguous;
      explicitMissing = graphSel.seeds.missing;
      graphBoundedByDepth = graphSel.boundedByDepth;
      graphUnretrievedBeyondDepth = graphSel.unretrievedBeyondDepth;

      let gRank = 0;
      for (const cand of graphSel.candidates) {
        const safetyErr = verifyChunkSafety(cand.chunk, snapshot.fileHashes, verifyFreshness);
        if (safetyErr) {
          skippedUnverified.push(safetyErr);
          continue;
        }
        gRank += 1;
        directGraphInputs.push({
          rank: gRank,
          chunkId: cand.chunkId,
          chunk: cand.chunk,
          association: cand.association,
          distance: cand.distance,
          linkedNodeIds: cand.linkedNodeIds,
          source: 'graph',
          isOrphan: orphanSet.has(cand.chunkId),
          hasAmbiguousOwnership: ambiguousSet.has(cand.chunkId),
        });
      }
    }

    // Optional bounded 1-hop semantic graph expansion from high-ranked BM25 hits in seeded hybrid mode.
    if (mode === 'hybrid' && enableExpansion && bm25Inputs.length > 0) {
      const existingGraphIds = new Set(directGraphInputs.map((c) => c.chunkId));
      const expRes = expandFromLexicalChunks(
        snapshot,
        graphChunkIndex,
        bm25Inputs,
        existingGraphIds,
        {
          maxSeedChunks: expansionTopLexical,
          maxExpandedChunks,
          orphanSet,
          ambiguousSet,
          verifyFreshness,
          skipped: skippedUnverified,
        },
      );
      expansion = expRes.report;
      let nextRank = directGraphInputs.length;
      for (const expCand of expRes.expandedCandidates) {
        nextRank += 1;
        expandedGraphInputs.push({ ...expCand, rank: nextRank });
      }
    }
  } else if (
    mode === 'hybrid' &&
    !explicitSeedsSupplied &&
    enableExpansion &&
    (seedDiscoveryMode === 'legacy-bm25-association' ? bm25Inputs.length > 0 : true)
  ) {
    const inspected = bm25Inputs.slice(0, expansionTopLexical);
    const inspectedIds = inspected.map((h) => h.chunkId);
    const skippedOrphanChunkIds: string[] = [];
    const ambiguousChunkIds: string[] = [];
    let discoveredSeeds: DiscoveredLexicalSeed[] = [];
    let seedNodeIds: string[] = [];
    let detail: SeedDiscoveryReport | undefined;

    if (seedDiscoveryMode === 'legacy-bm25-association') {
      // Pre-F8.18 behavior: accept verified graph associations from top BM25 hits only.
      const seenSeedNodes = new Set<string>();
      for (const hit of inspected) {
        const lookup = graphChunkIndex.getNodesForChunk(hit.chunkId);
        if (!lookup || lookup.classification === 'orphan') {
          skippedOrphanChunkIds.push(hit.chunkId);
          continue;
        }
        const isAmbiguous = ambiguousSet.has(hit.chunkId);
        if (isAmbiguous) ambiguousChunkIds.push(hit.chunkId);
        const association = lookup.classification === 'direct' ? 'direct' : 'inherited';
        const candidateNodes =
          association === 'direct' ? lookup.directNodeIds : lookup.inheritedNodeIds;
        const acceptedForHit: string[] = [];
        for (const nodeId of candidateNodes) {
          if (seedNodeIds.length >= maxDiscoveredSeeds) break;
          if (!seenSeedNodes.has(nodeId)) {
            seenSeedNodes.add(nodeId);
            seedNodeIds.push(nodeId);
            acceptedForHit.push(nodeId);
          }
        }
        if (acceptedForHit.length > 0) {
          discoveredSeeds.push({
            fromChunkId: hit.chunkId,
            fromChunkRank: hit.rank,
            nodeIds: acceptedForHit,
            association,
            ambiguousOwnership: isAmbiguous,
          });
        }
      }
      seedDiscovery = {
        performed: true,
        inspectedLexicalChunkIds: inspectedIds,
        discoveredSeeds,
        seedNodeIds,
        skippedOrphanChunkIds,
        ambiguousChunkIds,
      };
    } else {
      // F8.18 explainable NL + BM25-association seed discovery.
      const lexicalHints: LexicalChunkSeedHint[] = [];
      for (const hit of inspected) {
        const lookup = graphChunkIndex.getNodesForChunk(hit.chunkId);
        if (!lookup || lookup.classification === 'orphan') {
          skippedOrphanChunkIds.push(hit.chunkId);
          continue;
        }
        const isAmbiguous = ambiguousSet.has(hit.chunkId);
        if (isAmbiguous) ambiguousChunkIds.push(hit.chunkId);
        const association = lookup.classification === 'direct' ? 'direct' : 'inherited';
        const candidateNodes =
          association === 'direct' ? lookup.directNodeIds : lookup.inheritedNodeIds;
        lexicalHints.push({
          chunkId: hit.chunkId,
          rank: hit.rank,
          nodeIds: candidateNodes,
          association,
          ambiguousOwnership: isAmbiguous,
        });
      }

      const flags = seedModeFlags(seedDiscoveryMode);
      detail = discoverSeeds({
        snapshot,
        query: request.query ?? '',
        explicitSeedsSupplied: false,
        lexicalChunkHints: lexicalHints,
        maxAcceptedSeeds: maxDiscoveredSeeds,
        enableApiAnchoring: flags.enableApiAnchoring,
        selectionPolicy: flags.selectionPolicy,
        ...(options?.characterBudget !== undefined
          ? { characterBudget: options.characterBudget }
          : {}),
        ...(options?.operations ? { operations: options.operations } : {}),
      });

      discoveredSeeds = detail.allCandidates
        .filter((c) => c.accepted && c.fromChunkId)
        .map((c) => ({
          fromChunkId: c.fromChunkId!,
          fromChunkRank:
            lexicalHints.find((h) => h.chunkId === c.fromChunkId)?.rank ??
            Number.MAX_SAFE_INTEGER,
          nodeIds: [c.nodeId],
          association: c.graphAssociation === 'inherited' ? 'inherited' : 'direct',
          ambiguousOwnership: c.confidence === 'ambiguous',
        }));

      for (const cand of detail.allCandidates.filter((c) => c.accepted && !c.fromChunkId)) {
        discoveredSeeds.push({
          fromChunkId: `nl:${cand.discoveryMethod}`,
          fromChunkRank: 0,
          nodeIds: [cand.nodeId],
          association: 'direct',
          ambiguousOwnership: false,
        });
      }

      seedNodeIds = [...detail.acceptedSeedNodeIds];
      seedDiscovery = {
        performed: detail.performed,
        inspectedLexicalChunkIds: inspectedIds,
        discoveredSeeds,
        seedNodeIds,
        skippedOrphanChunkIds,
        ambiguousChunkIds: [
          ...new Set([
            ...ambiguousChunkIds,
            ...detail.ambiguousCandidates
              .map((c) => c.fromChunkId)
              .filter((id): id is string => !!id),
          ]),
        ],
        detail,
      };
    }

    if (seedNodeIds.length > 0) {
      const seedFreeSel = selectGraphChunkCandidates(
        snapshot,
        graphChunkIndex,
        {
          nodeIds: seedNodeIds,
          direction: options?.seedFreeDirection ?? 'both',
          maxDepth: options?.seedFreeMaxDepth ?? DEFAULT_SEED_FREE_MAX_DEPTH,
          relation: 'semantic',
          characterBudget: 262144,
        },
        {
          candidateLimit: graphCandidateLimit,
          // Tightly bounded expansion so seed-free discovery never expands entire oversized components.
          maxChildExpansionDepth: 1,
          maxInlineChildrenPerOwner: 8,
          maxReachedOwnerHookChildren: 4,
          includeSeedValidationSchemas: false,
        },
      );
      graphBoundedByDepth = seedFreeSel.boundedByDepth;
      graphUnretrievedBeyondDepth = seedFreeSel.unretrievedBeyondDepth;

      let gRank = 0;
      const addedChunkIds: string[] = [];
      for (const cand of seedFreeSel.candidates) {
        const safetyErr = verifyChunkSafety(cand.chunk, snapshot.fileHashes, verifyFreshness);
        if (safetyErr) {
          skippedUnverified.push(safetyErr);
          continue;
        }
        gRank += 1;
        addedChunkIds.push(cand.chunkId);
        expandedGraphInputs.push({
          rank: gRank,
          chunkId: cand.chunkId,
          chunk: cand.chunk,
          association: cand.association,
          distance: cand.distance,
          linkedNodeIds: cand.linkedNodeIds,
          source: 'graph-expansion',
          isOrphan: orphanSet.has(cand.chunkId),
          hasAmbiguousOwnership: ambiguousSet.has(cand.chunkId),
        });
      }

      expansion = {
        performed: true,
        seedChunkIds: discoveredSeeds.map((s) => s.fromChunkId),
        expandedNodeIds: seedFreeSel.reachedNodeIds,
        addedChunkIds,
        skippedOrphanChunkIds,
        boundedByLimit: seedFreeSel.totalCandidatesBeforeLimit > graphCandidateLimit,
      };
    }
  }

  const allGraphInputs: RrfGraphCandidateInput[] = [...directGraphInputs, ...expandedGraphInputs];

  // 3. Produce final ranked candidates by mode.
  const effectiveGraphWeight =
    mode === 'bm25-only' || mode === 'embedding-only' ? 0 : graphWeight;
  const effectiveBm25Weight =
    mode === 'graph-only' || mode === 'embedding-only' ? 0 : bm25Weight;
  const effectiveEmbeddingWeight =
    mode === 'graph-only' || mode === 'bm25-only' ? 0 : embeddingWeight;

  // Over-fetch before experimental post-RRF rerank so diversity/boosts can reshuffle.
  const needsOverFetch =
    rankingMode === 'symbol-aware' ||
    rankingMode === 'file-coherence' ||
    rankingMode === 'combined';
  const fusionLimit =
    needsOverFetch && limit > 0 ? Math.min(limit * 5, Math.max(limit, 250)) : limit;

  const fusionRes =
    mode === 'graph-only'
      ? fuseCandidatesRrf(allGraphInputs, [], {
          k: rrfK,
          graphWeight: effectiveGraphWeight > 0 ? effectiveGraphWeight : 1.0,
          bm25Weight: 0,
          embeddingWeight: 0,
          limit: fusionLimit,
        })
      : mode === 'bm25-only'
        ? fuseCandidatesRrf([], bm25Inputs, {
            k: rrfK,
            graphWeight: 0,
            bm25Weight: effectiveBm25Weight > 0 ? effectiveBm25Weight : 1.0,
            embeddingWeight: 0,
            limit: fusionLimit,
          })
        : mode === 'embedding-only'
          ? fuseCandidatesRrf([], [], {
              k: rrfK,
              graphWeight: 0,
              bm25Weight: 0,
              embeddingWeight: effectiveEmbeddingWeight > 0 ? effectiveEmbeddingWeight : 1.0,
              embeddingCandidates: embeddingInputs,
              limit: fusionLimit,
            })
          : fuseCandidatesRrf(allGraphInputs, bm25Inputs, {
              k: rrfK,
              graphWeight: effectiveGraphWeight,
              bm25Weight: effectiveBm25Weight,
              embeddingWeight: effectiveEmbeddingWeight,
              embeddingCandidates: embeddingInputs,
              limit: fusionLimit,
            });

  const reranked = applyAdaptiveRerank(fusionRes.candidates, query, {
    mode: rankingMode,
    limit,
  });
  const finalCandidates = reranked.candidates;

  const orphanCandidatesReturned = finalCandidates.filter((c) => c.isOrphan).length;
  const ambiguousCandidatesReturned = finalCandidates.filter(
    (c) => c.hasAmbiguousOwnership,
  ).length;

  return {
    version: HYBRID_RETRIEVAL_VERSION,
    mode,
    seeded: explicitSeedsSupplied,
    query,
    fusion: {
      algorithm: mode === 'hybrid' ? 'rrf' : mode,
      k: fusionRes.k,
      graphWeight: fusionRes.graphWeight,
      bm25Weight: fusionRes.bm25Weight,
      embeddingWeight: fusionRes.embeddingWeight,
      tieBreakingPolicy: RRF_TIE_BREAKING_POLICY,
    },
    explicitSeeds: {
      supplied: explicitSeedsSupplied,
      resolvedNodeIds: explicitResolved,
      ambiguous: explicitAmbiguous,
      missing: explicitMissing,
    },
    seedDiscovery,
    expansion,
    poolStats: {
      graphDirectCandidates: directGraphInputs.length,
      graphExpandedCandidates: expandedGraphInputs.length,
      graphTotalCandidates: fusionRes.stats.graphInputCount,
      bm25Candidates: fusionRes.stats.bm25InputCount,
      embeddingCandidates: fusionRes.stats.embeddingInputCount,
      unionCandidates: fusionRes.stats.unionCount,
      intersectionCandidates: fusionRes.stats.intersectionCount,
      graphOnlyCandidates: fusionRes.stats.graphOnlyCount,
      bm25OnlyCandidates: fusionRes.stats.bm25OnlyCount,
      embeddingOnlyCandidates: fusionRes.stats.embeddingOnlyCount,
      duplicatesEliminated: fusionRes.stats.duplicatesEliminated,
      returnedCandidates: finalCandidates.length,
      orphanCandidatesReturned,
      ambiguousCandidatesReturned,
    },
    diagnostics: {
      bm25IndexStaleness,
      skippedUnverifiedCandidates: skippedUnverified,
      graphBoundedByDepth,
      graphUnretrievedBeyondDepth,
      ...(rankingMode !== 'off' ? { adaptiveRanking: reranked.report } : {}),
    },
    candidates: finalCandidates,
  };
}
