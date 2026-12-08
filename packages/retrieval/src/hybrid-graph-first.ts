import { createHash } from 'node:crypto';
import {
  selectGraphChunkCandidates,
  type TaskOperationContract,
} from '@fssync/context';
import {
  buildChunkId,
  redactSourceLines,
  redactSourcePath,
  redactSourceText,
  type DiagnosticClassification,
  type GraphChunkIndex,
  type ProjectGraphSnapshot,
  type SourceChunk,
  type SourceChunkSpan,
} from '@fssync/core';
import { isBm25IndexStale } from './bm25.js';
import {
  assembleHybridContextWithReceipt,
  HybridContextError,
  type AssembleHybridContextOptions,
  type HybridBudgetUtilization,
  type HybridChunkReceiptEntry,
  type HybridCompactEdges,
  type HybridCompactNodeTuple,
  type HybridContextChunk,
  type HybridContextEnvelope,
  type HybridContextIntegrityReceipt,
} from './hybrid-context.js';
import {
  retrieveHybridCandidates,
  type HybridRetrievalRequest,
} from './hybrid.js';
import type { FusedHybridCandidate } from './rrf.js';
import type { Bm25Index } from './types.js';

/**
 * Strictly opt-in F6.6f.3 experimental graph-first hybrid retrieval candidate.
 *
 * Does NOT modify production MCP defaults (`@fssync/context`), existing
 * `mode="experimental-hybrid"` (`packages/retrieval/src/hybrid-context.ts`),
 * or `packages/retrieval/src/index.ts`.
 *
 * Key improvements over `0.2.0-experimental-compact`:
 * 1. Graph-first node retention + two-stage chunk packing (packs direct graph-linked
 *    chunks before bounded lexical expansion / BM25 tail, restoring graph IR recall).
 * 2. Metadata deduplication: ref-only `seeds.explicit.resolvedRefs`, unreferenced
 *    `files` pruning, compact tuple encoding.
 * 3. Bounded lexical expansion: caps `maxExpandedChunks`, `maxExpansionTailChunks`,
 *    and pure-BM25 tail chunks (`maxBm25OnlyTailChunks` + `minBm25TailRelativeScore`)
 *    so focused tasks stop cleanly instead of saturating 100% of budget with noise.
 * 4. Accurate UTF-8 byte budgeting (`Buffer.byteLength(..., 'utf8')`) with a default
 *    36,000-byte spill-safe ceiling (strictly below Cursor CLI's 40,000-byte spill limit).
 */
export const GRAPH_FIRST_HYBRID_VERSION = '0.3.0-experimental-graph-first' as const;
export const DEFAULT_GRAPH_FIRST_SPILL_SAFE_UTF8_BYTES = 36_000;
export const DEFAULT_GRAPH_FIRST_MAX_GRAPH_NODES = 64;
export const DEFAULT_GRAPH_FIRST_MAX_BM25_TAIL = 2;
export const DEFAULT_GRAPH_FIRST_MAX_EXPANSION_TAIL = 3;
export const DEFAULT_GRAPH_FIRST_MIN_BM25_REL_SCORE = 0.65;
export const DEFAULT_GRAPH_FIRST_MAX_ORPHAN_RESCUES = 4;

const SEMANTIC_EDGE_TYPES = new Set<string>([
  'CALLS',
  'RENDERS',
  'USES_HOOK',
  'CONSUMES_API',
  'REFERENCES',
  'ENCLOSED_BY',
]);

const NODE_TYPE_RANK: Record<string, number> = {
  API_OPERATION: 0,
  DTO: 1,
  API_CALL: 2,
  REACT_HOOK: 3,
  FUNCTION: 4,
  REACT_COMPONENT: 5,
  MODULE: 6,
  TEST: 7,
};

const ASSOC_TO_CODE: Record<string, string> = {
  direct: 'd',
  inherited: 'i',
  'enclosing-header': 'h',
  'operation-callsite': 'o',
  'module-co-located': 'm',
  none: 'n',
};

export interface GraphFirstHybridOptions
  extends Omit<AssembleHybridContextOptions, 'representation' | 'packingPolicy'> {
  /** Exact UTF-8 byte budget for the complete serialized JSON payload (clamped to spillSafeMaxUtf8Bytes). */
  readonly maxUtf8Bytes?: number;
  /** Hard spill-safe UTF-8 byte ceiling (default 36,000 — safely below Cursor CLI's 40,000-byte spill limit). */
  readonly spillSafeMaxUtf8Bytes?: number;
  /** Maximum reachable graph nodes retained in `nodes` metadata (default 64). */
  readonly maxGraphNodes?: number;
  /** Maximum pure-BM25 (`b`-only, non-graph, non-orphan-rescued) tail chunks in seeded mode (default 2). */
  readonly maxBm25OnlyTailChunks?: number;
  /** Maximum lexical-graph-expansion (`e`-only, non-direct-graph) chunks in seeded mode (default 3). */
  readonly maxExpansionTailChunks?: number;
  /** Minimum ratio vs top BM25 score required for pure-BM25 tail chunks (default 0.65). */
  readonly minBm25TailRelativeScore?: number;
  /** Optional OpenAPI operation summaries. */
  readonly operations?: readonly TaskOperationContract[];
  /** Optional diagnostic classification filter. */
  readonly classifications?: readonly DiagnosticClassification[];
}

export interface GraphFirstHybridEnvelope
  extends Omit<HybridContextEnvelope, 'version' | 'seeds'> {
  readonly version: typeof GRAPH_FIRST_HYBRID_VERSION;
  readonly seeds: {
    readonly explicit?: {
      readonly resolvedRefs: readonly string[];
      readonly ambiguous?: NonNullable<HybridContextEnvelope['seeds']['explicit']>['ambiguous'];
      readonly missing?: NonNullable<HybridContextEnvelope['seeds']['explicit']>['missing'];
    };
    readonly discovered?: HybridContextEnvelope['seeds']['discovered'];
  };
}

export interface GraphFirstHybridMetrics {
  readonly stage1GraphChunksRetained: number;
  readonly stage2OrphanChunksRetained: number;
  readonly stage2ExpansionChunksRetained: number;
  readonly stage2Bm25TailChunksRetained: number;
  readonly bm25TailChunksSkippedByPolicy: number;
  readonly expansionChunksSkippedByPolicy: number;
  readonly graphNodesRetained: number;
  readonly seedMetadataBytesSaved: number;
  readonly unreferencedFilesPruned: number;
  readonly exactUtf8Bytes: number;
  readonly exactChars: number;
  readonly spillSafeCeilingBytes: number;
}

export interface GraphFirstHybridResult {
  readonly envelope: GraphFirstHybridEnvelope;
  readonly receipt: HybridContextIntegrityReceipt;
  readonly serialized: string;
  readonly metrics: GraphFirstHybridMetrics;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function spansOverlap(a: SourceChunkSpan, b: SourceChunkSpan): boolean {
  if (a.endLine < b.startLine || b.endLine < a.startLine) return false;
  if (a.endLine === b.startLine && a.endColumn < b.startColumn) return false;
  if (b.endLine === a.startLine && b.endColumn < a.startColumn) return false;
  return true;
}

function encodeCompactProvenance(
  cand: FusedHybridCandidate,
  rescued: boolean,
): HybridContextChunk['prov'] {
  let src = '';
  if (cand.sources.includes('graph')) src += 'g';
  if (cand.sources.includes('graph-expansion')) src += 'e';
  if (cand.sources.includes('bm25')) src += 'b';
  const assoc = ASSOC_TO_CODE[cand.graphAssociation] ?? 'n';
  let flags = '';
  if (cand.isOrphan) flags += 'O';
  if (cand.hasAmbiguousOwnership) flags += 'A';
  if (rescued) flags += 'R';
  return flags ? [src, assoc, cand.graphDistance, flags] : [src, assoc, cand.graphDistance];
}

function computeUtil(
  chunks: readonly HybridContextChunk[],
  operations: GraphFirstHybridEnvelope['operations'],
  nodes: readonly HybridCompactNodeTuple[],
  edges: HybridCompactEdges,
  diagnostics: GraphFirstHybridEnvelope['diagnostics'],
  analysisOmissions: GraphFirstHybridEnvelope['analysisOmissions'],
  serializedCharacters: number,
): HybridBudgetUtilization {
  const rawSourceChars = chunks.reduce((sum, c) => sum + c.text.length, 0);
  const serializedSourceChars = chunks.reduce(
    (sum, c) => sum + JSON.stringify(c.text).length - 2,
    0,
  );
  const chunksChars = JSON.stringify(chunks).length;
  const opsChars = JSON.stringify(operations).length;
  const graphChars = JSON.stringify(nodes).length + JSON.stringify(edges).length;
  const diagChars = JSON.stringify(diagnostics).length;
  const omChars = JSON.stringify(analysisOmissions).length;
  const overheadChars = Math.max(
    0,
    serializedCharacters - chunksChars - opsChars - graphChars - diagChars - omChars,
  );
  const metadataChars = Math.max(0, serializedCharacters - serializedSourceChars);
  const denom = Math.max(1, serializedCharacters);
  return {
    rawSourceChars,
    serializedSourceChars,
    metadataChars,
    sourceShare: round4(serializedSourceChars / denom),
    metadataShare: round4(metadataChars / denom),
    sections: [chunksChars, opsChars, graphChars, diagChars, omChars, overheadChars],
  };
}

/**
 * Assembles an opt-in F6.6f.3 graph-first hybrid context envelope with:
 * - Fail-closed BM25 & snapshot freshness verification
 * - Graph-first node retention & two-stage chunk packing
 * - Ref-only explicit seed deduplication & unreferenced file pruning
 * - Bounded lexical expansion & pure-BM25 tail capping
 * - Accurate UTF-8 byte budgeting with spill-safe ceiling (`<= 36,000` UTF-8 bytes)
 */
export function assembleGraphFirstHybridContext(
  snapshot: ProjectGraphSnapshot,
  graphChunkIndex: GraphChunkIndex,
  bm25Index: Bm25Index,
  request: HybridRetrievalRequest,
  options: GraphFirstHybridOptions = {},
): GraphFirstHybridResult {
  const strictIntegrity = options.strictIntegrity ?? true;
  if (strictIntegrity) {
    const staleness = isBm25IndexStale(bm25Index, snapshot.fileHashes ?? {});
    const addedChunkedFiles = staleness.addedFiles.filter(
      (file) => (graphChunkIndex.chunksByFile.get(file)?.length ?? 0) > 0,
    );
    if (
      staleness.changedFiles.length > 0 ||
      staleness.removedFiles.length > 0 ||
      addedChunkedFiles.length > 0
    ) {
      throw new HybridContextError(
        `BM25 index is stale relative to snapshot (changed=${staleness.changedFiles.length}, removed=${staleness.removedFiles.length}, addedChunked=${addedChunkedFiles.length}).`,
        'STALE_SNAPSHOT',
      );
    }
  }

  const spillSafeMax = options.spillSafeMaxUtf8Bytes ?? DEFAULT_GRAPH_FIRST_SPILL_SAFE_UTF8_BYTES;
  const requestedChars = options.characterBudget ?? 16_000;
  const requestedBytes = options.maxUtf8Bytes ?? requestedChars;
  if (requestedChars < 512 || requestedBytes < 512 || spillSafeMax < 512) {
    throw new HybridContextError('Budget must be at least 512 chars/bytes.', 'INSUFFICIENT_BUDGET');
  }

  const effectiveMaxUtf8Bytes = Math.min(requestedBytes, spillSafeMax);
  const effectiveCharBudget = Math.min(requestedChars, effectiveMaxUtf8Bytes);
  const maxGraphNodes = options.maxGraphNodes ?? DEFAULT_GRAPH_FIRST_MAX_GRAPH_NODES;
  const maxBm25Tail = options.maxBm25OnlyTailChunks ?? DEFAULT_GRAPH_FIRST_MAX_BM25_TAIL;
  const maxExpansionTail =
    options.maxExpansionTailChunks ?? DEFAULT_GRAPH_FIRST_MAX_EXPANSION_TAIL;
  const minBm25RelScore =
    options.minBm25TailRelativeScore ?? DEFAULT_GRAPH_FIRST_MIN_BM25_REL_SCORE;
  const maxOrphanRescues = options.maxOrphanRescues ?? DEFAULT_GRAPH_FIRST_MAX_ORPHAN_RESCUES;
  const orphanMaxRank = options.orphanMaxBm25Rank ?? 5;
  const orphanMinRel = options.orphanMinRelativeBm25Score ?? 0.55;

  // Bounded lexical expansion options for candidate retrieval.
  const boundedRetrievalOptions = {
    rrfK: options.rrfK ?? 60,
    graphWeight: options.graphWeight ?? 0.55,
    bm25Weight: options.bm25Weight ?? 0.45,
    graphCandidateLimit: options.graphCandidateLimit ?? 100,
    bm25CandidateLimit: options.bm25CandidateLimit ?? 30,
    limit: options.limit ?? 60,
    enableLexicalGraphExpansion: options.enableLexicalGraphExpansion ?? true,
    expansionTopLexicalChunks: options.expansionTopLexicalChunks ?? 3,
    maxDiscoveredSeedNodes: options.maxDiscoveredSeedNodes ?? 6,
    maxExpandedChunks: options.maxExpandedChunks ?? 4,
    verifyFreshness: strictIntegrity,
  };

  const startLineByNodeId = new Map<string, number>();
  for (const span of snapshot.symbolSpans ?? []) {
    if (!startLineByNodeId.has(span.nodeId)) {
      startLineByNodeId.set(span.nodeId, span.line);
    }
  }

  // 1. Obtain verified scoped operations, diagnostics, and analysis omissions from compact baseline
  //    using a clean internal ceiling so operations/diagnostics/omissions are never lost prematurely.
  const baseAssembled = assembleHybridContextWithReceipt(
    snapshot,
    graphChunkIndex,
    bm25Index,
    request,
    {
      ...boundedRetrievalOptions,
      representation: 'compact',
      packingPolicy: 'rank-first',
      diagnosticScopeHops: options.diagnosticScopeHops ?? 1,
      maxOneHopDiagnostics: options.maxOneHopDiagnostics ?? 6,
      characterBudget: Math.min(Math.max(effectiveCharBudget, 16_000), 32_000),
      maxSerializedChars: 64_000,
      operations: options.operations,
      classifications: options.classifications,
      strictIntegrity,
    },
  );

  // 2. Retrieve full candidate list (bounded lexical expansion) and full reachable graph node set.
  const retrieval = retrieveHybridCandidates(
    snapshot,
    graphChunkIndex,
    bm25Index,
    request,
    boundedRetrievalOptions,
  );

  const nodeById = new Map(snapshot.nodes.map((n) => [n.id, n]));
  const explicitSeedNodeIds = new Set(retrieval.explicitSeeds.resolvedNodeIds);
  const discoveredSeedNodeIds = new Set(retrieval.seedDiscovery.seedNodeIds);
  const graphReachableNodeIds = new Set<string>(explicitSeedNodeIds);
  const distanceByNodeId = new Map<string, number>();

  for (const sid of explicitSeedNodeIds) distanceByNodeId.set(sid, 0);
  if (request.graphSeeds) {
    const graphSelection = selectGraphChunkCandidates(snapshot, graphChunkIndex, {
      ...request.graphSeeds,
      direction: request.graphSeeds.direction ?? 'dependencies',
      maxDepth: request.graphSeeds.maxDepth ?? 3,
      relation: request.graphSeeds.relation ?? 'semantic',
      characterBudget: effectiveCharBudget,
    });
    for (const sid of graphSelection.seeds.resolvedNodeIds) {
      graphReachableNodeIds.add(sid);
      distanceByNodeId.set(sid, 0);
    }
    for (const rid of graphSelection.reachedNodeIds) {
      graphReachableNodeIds.add(rid);
    }
    for (const entry of graphSelection.candidates) {
      if (entry.distance !== null) {
        for (const nid of entry.chunk.graphNodeIds) {
          const prev = distanceByNodeId.get(nid);
          if (prev === undefined || entry.distance < prev) {
            distanceByNodeId.set(nid, entry.distance);
          }
        }
      }
    }
  }
  for (const cand of retrieval.candidates) {
    if (cand.sources.includes('graph')) {
      for (const nid of cand.graphNodeIds) {
        graphReachableNodeIds.add(nid);
        if (cand.graphDistance !== null) {
          const prev = distanceByNodeId.get(nid);
          if (prev === undefined || cand.graphDistance < prev) {
            distanceByNodeId.set(nid, cand.graphDistance);
          }
        }
      }
    }
  }

  // Remap base operations/diagnostics/omissions from base file refs back to raw paths for clean re-indexing.
  const baseFiles = baseAssembled.envelope.files;
  const baseNodeRefToId = new Map<string, string>();
  for (const exp of baseAssembled.envelope.seeds.explicit?.resolved ?? []) {
    baseNodeRefToId.set(exp.ref, exp.nodeId);
  }

  // 3. Build graph-first node pool: explicit seeds + reachable graph nodes (capped at maxGraphNodes).
  const candidateNodeIds = new Set<string>();
  for (const nid of graphReachableNodeIds) {
    const n = nodeById.get(nid);
    if (n && n.type !== 'API_OPERATION') candidateNodeIds.add(nid);
  }
  for (const nid of discoveredSeedNodeIds) {
    const n = nodeById.get(nid);
    if (n && n.type !== 'API_OPERATION') candidateNodeIds.add(nid);
  }

  const orderedGraphNodes = [...candidateNodeIds]
    .map((id) => nodeById.get(id)!)
    .sort((a, b) => {
      const aSeed = explicitSeedNodeIds.has(a.id) ? 2 : discoveredSeedNodeIds.has(a.id) ? 1 : 0;
      const bSeed = explicitSeedNodeIds.has(b.id) ? 2 : discoveredSeedNodeIds.has(b.id) ? 1 : 0;
      const aDist = distanceByNodeId.get(a.id) ?? 999;
      const bDist = distanceByNodeId.get(b.id) ?? 999;
      return (
        bSeed - aSeed ||
        aDist - bDist ||
        (NODE_TYPE_RANK[a.type] ?? 99) - (NODE_TYPE_RANK[b.type] ?? 99) ||
        a.id.localeCompare(b.id)
      );
    });

  const baseSelectedNodes = orderedGraphNodes.slice(0, maxGraphNodes);
  const omittedGraphNodes = Math.max(0, orderedGraphNodes.length - baseSelectedNodes.length);

  // Redaction helpers
  const safePathCache = new Map<string, string>();
  const getSafePath = (raw: string): string => {
    let safe = safePathCache.get(raw);
    if (safe === undefined) {
      safe = redactSourcePath(raw);
      safePathCache.set(raw, safe);
    }
    return safe;
  };
  const redactChunkText = (chunk: SourceChunk): { text: string; redacted: boolean } => {
    const res = redactSourceLines(chunk.text.split('\n'));
    return { text: res.lines.join('\n'), redacted: chunk.redacted || res.redactedCount > 0 };
  };

  // 4. Partition retrieval candidates into Stage 1 (graph-connected) vs Stage 2 (orphan / expansion / bm25-only).
  let topBm25Score = 0;
  for (const cand of retrieval.candidates) {
    if (cand.bm25Score !== null && cand.bm25Score > topBm25Score) {
      topBm25Score = cand.bm25Score;
    }
  }

  const stage1DualCandidates: FusedHybridCandidate[] = [];
  const stage1GraphOnlyCandidates: FusedHybridCandidate[] = [];
  const stage2Orphans: FusedHybridCandidate[] = [];
  const stage2Expansion: FusedHybridCandidate[] = [];
  const stage2Bm25Only: FusedHybridCandidate[] = [];

  for (const cand of retrieval.candidates) {
    if (cand.sources.includes('graph') && cand.sources.includes('bm25')) {
      stage1DualCandidates.push(cand);
    } else if (cand.sources.includes('graph')) {
      stage1GraphOnlyCandidates.push(cand);
    } else if (
      cand.isOrphan &&
      cand.bm25Rank !== null &&
      cand.bm25Rank <= orphanMaxRank &&
      cand.bm25Score !== null &&
      topBm25Score > 0 &&
      cand.bm25Score >= topBm25Score * orphanMinRel
    ) {
      stage2Orphans.push(cand);
    } else if (cand.sources.includes('graph-expansion')) {
      stage2Expansion.push(cand);
    } else {
      stage2Bm25Only.push(cand);
    }
  }

  // Tier 1A: Dual graph+BM25 ('gb') ordered by fused rank (highest behavioral + structural signal).
  stage1DualCandidates.sort((a, b) => a.rank - b.rank);

  // Tier 1B: High-signal orphans ordered by BM25 rank.
  stage2Orphans.sort(
    (a, b) => (a.bm25Rank ?? 999) - (b.bm25Rank ?? 999) || a.rank - b.rank,
  );

  // Tier 1C: Graph-only ('g') ordered by distance ASC, then fused rank.
  stage1GraphOnlyCandidates.sort((a, b) => {
    const aDist = a.graphDistance ?? 99;
    const bDist = b.graphDistance ?? 99;
    return aDist - bDist || a.rank - b.rank;
  });

  type PackedEntry = {
    candidate: FusedHybridCandidate;
    stage: 'graph' | 'orphan' | 'expansion' | 'bm25';
  };
  const packed: PackedEntry[] = [];
  let omittedByOverlap = 0;
  let bm25TailSkippedByPolicy = 0;
  let expansionSkippedByPolicy = 0;

  const overlapsPacked = (cand: FusedHybridCandidate): boolean =>
    packed.some((p) => p.candidate.file === cand.file && spansOverlap(p.candidate.span, cand.span));

  const materialize = (
    entries: readonly PackedEntry[],
    includePolicyOmissions: number,
  ): {
    envelope: GraphFirstHybridEnvelope;
    serialized: string;
    utf8Bytes: number;
    chars: number;
    receiptChunks: Record<string, HybridChunkReceiptEntry>;
    unreferencedFilesPruned: number;
  } => {
    // Union of graph-first nodes + nodes referenced by retained chunks
    const activeNodeIds = new Set<string>(baseSelectedNodes.map((n) => n.id));
    for (const e of entries) {
      for (const nid of e.candidate.graphNodeIds) {
        const n = nodeById.get(nid);
        if (n && n.type !== 'API_OPERATION') activeNodeIds.add(nid);
      }
    }

    const sortedNodes = [...activeNodeIds]
      .map((id) => nodeById.get(id)!)
      .sort((a, b) => {
        const aSeed = explicitSeedNodeIds.has(a.id) ? 2 : discoveredSeedNodeIds.has(a.id) ? 1 : 0;
        const bSeed = explicitSeedNodeIds.has(b.id) ? 2 : discoveredSeedNodeIds.has(b.id) ? 1 : 0;
        const aDist = distanceByNodeId.get(a.id) ?? 999;
        const bDist = distanceByNodeId.get(b.id) ?? 999;
        return (
          bSeed - aSeed ||
          aDist - bDist ||
          (NODE_TYPE_RANK[a.type] ?? 99) - (NODE_TYPE_RANK[b.type] ?? 99) ||
          a.id.localeCompare(b.id)
        );
      });

    const nodeRefById = new Map<string, string>();
    sortedNodes.forEach((n, idx) => nodeRefById.set(n.id, `n${idx + 1}`));

    const files: Record<string, string> = {};
    const fileRefBySafe = new Map<string, string>();
    const registerFile = (rawOrSafePath: string): string => {
      const safe = getSafePath(rawOrSafePath);
      const existing = fileRefBySafe.get(safe);
      if (existing) return existing;
      const ref = `f${fileRefBySafe.size + 1}`;
      fileRefBySafe.set(safe, ref);
      files[ref] = safe;
      return ref;
    };

    const nodesOut: HybridCompactNodeTuple[] = sortedNodes.map((n) => {
      const fRef = n.filePath ? registerFile(n.filePath) : null;
      const dist = distanceByNodeId.get(n.id) ?? null;
      const seedFlag: 0 | 1 | 2 = explicitSeedNodeIds.has(n.id)
        ? 1
        : discoveredSeedNodeIds.has(n.id)
          ? 2
          : 0;
      const line = startLineByNodeId.get(n.id) ?? null;
      return [
        nodeRefById.get(n.id)!,
        n.type,
        redactSourceText(n.name),
        fRef,
        line,
        dist,
        seedFlag,
      ];
    });

    // Operations (re-mapped file & viaNode refs cleanly)
    const operationsOut = baseAssembled.envelope.operations.map((op) => ({
      ...op,
      callsites: op.callsites.map(([oldFRef, loc, oldVia]) => {
        const rawPath = baseFiles[oldFRef] ?? oldFRef;
        const fRef = registerFile(rawPath);
        const mappedNodeId = oldVia ? baseNodeRefToId.get(oldVia) : undefined;
        const viaRef = mappedNodeId ? (nodeRefById.get(mappedNodeId) ?? null) : null;
        return [fRef, loc, viaRef] as const;
      }),
    }));

    // Semantic edges between retained nodes
    const edgesOut: HybridCompactEdges = {};
    const sortedEdges = [...snapshot.edges].sort(
      (a, b) =>
        a.type.localeCompare(b.type) ||
        a.target.localeCompare(b.target) ||
        a.source.localeCompare(b.source),
    );
    for (const edge of sortedEdges) {
      if (!SEMANTIC_EDGE_TYPES.has(edge.type)) continue;
      const sRef = nodeRefById.get(edge.source);
      const tRef = nodeRefById.get(edge.target);
      if (!sRef || !tRef) continue;
      const byTarget = (edgesOut[edge.type] ??= {});
      const srcs = (byTarget[tRef] ??= []);
      if (!srcs.includes(sRef)) srcs.push(sRef);
    }

    // Diagnostics & analysisOmissions (re-mapped file refs)
    const diagnosticsOut = baseAssembled.envelope.diagnostics.map(([oldFRef, ln, col, reason, cls]) => {
      const rawPath = baseFiles[oldFRef] ?? oldFRef;
      return [registerFile(rawPath), ln, col, reason, cls, null] as const;
    });
    const omissionsOut = baseAssembled.envelope.analysisOmissions.map((om) => ({
      ...om,
      f: registerFile(baseFiles[om.f] ?? om.f),
    }));

    // Chunks & receipt entries
    const chunksOut: HybridContextChunk[] = [];
    const receiptChunks: Record<string, HybridChunkReceiptEntry> = {};
    entries.forEach((e, idx) => {
      const cand = e.candidate;
      const r = `c${idx + 1}`;
      const fRef = registerFile(cand.file);
      const safeFile = files[fRef]!;
      const { text, redacted } = redactChunkText(cand.chunk);
      const canonicalId = buildChunkId(
        safeFile,
        cand.chunk.kind,
        cand.chunk.symbolName,
        cand.chunk.enclosingSymbol,
        cand.span,
      );
      const nodeRefs = cand.graphNodeIds
        .map((id) => nodeRefById.get(id))
        .filter((ref): ref is string => ref !== undefined);

      chunksOut.push({
        r,
        ...(canonicalId !== cand.chunkId ? { id: cand.chunkId } : {}),
        f: fRef,
        k: cand.chunk.kind,
        ...(cand.chunk.symbolName ? { sym: redactSourceText(cand.chunk.symbolName) } : {}),
        ...(cand.chunk.enclosingSymbol
          ? { enc: redactSourceText(cand.chunk.enclosingSymbol) }
          : {}),
        span: [
          cand.span.startLine,
          cand.span.startColumn,
          cand.span.endLine,
          cand.span.endColumn,
        ],
        ...(cand.chunk.completeness !== 'complete' ? { st: cand.chunk.completeness } : {}),
        ...(cand.chunk.oversized ? { ov: true as const } : {}),
        ...(redacted ? { red: true as const } : {}),
        ...(nodeRefs.length > 0 ? { nodes: nodeRefs } : {}),
        prov: encodeCompactProvenance(cand, e.stage === 'orphan'),
        text,
      });

      receiptChunks[r] = {
        chunkId: cand.chunkId,
        file: safeFile,
        contentHash: sha256Hex(text),
        sourceFileHash: cand.chunk.sourceFileHash,
        rank: cand.rank,
        fusedScore: round4(cand.fusedScore),
        graphRank: cand.graphRank,
        bm25Rank: cand.bm25Rank,
        bm25Score: cand.bm25Score !== null ? round4(cand.bm25Score) : null,
      };
    });

    // Deduplicated ref-only explicit seeds
    const resolvedRefs = [...explicitSeedNodeIds]
      .map((id) => nodeRefById.get(id))
      .filter((ref): ref is string => ref !== undefined);

    const seeds: GraphFirstHybridEnvelope['seeds'] = {
      ...(retrieval.explicitSeeds.supplied
        ? {
            explicit: {
              resolvedRefs,
              ...(retrieval.explicitSeeds.ambiguous.length > 0
                ? { ambiguous: retrieval.explicitSeeds.ambiguous }
                : {}),
              ...(retrieval.explicitSeeds.missing.length > 0
                ? { missing: retrieval.explicitSeeds.missing }
                : {}),
            },
          }
        : {}),
      ...(baseAssembled.envelope.seeds.discovered
        ? { discovered: baseAssembled.envelope.seeds.discovered }
        : {}),
    };

    const chunksByBudget = Math.max(
      0,
      retrieval.candidates.length - entries.length - omittedByOverlap - includePolicyOmissions,
    );
    const omissions = {
      ...(chunksByBudget > 0 ? { chunksByBudget } : {}),
      ...(omittedByOverlap > 0 ? { chunksByOverlap: omittedByOverlap } : {}),
      ...(omittedGraphNodes > 0 ? { nodes: omittedGraphNodes } : {}),
      ...(baseAssembled.envelope.omissions.diagnostics
        ? { diagnostics: baseAssembled.envelope.omissions.diagnostics }
        : {}),
    };
    const truncated =
      chunksByBudget > 0 ||
      omittedGraphNodes > 0 ||
      (baseAssembled.envelope.omissions.operations ?? 0) > 0 ||
      (baseAssembled.envelope.omissions.diagnostics ?? 0) > 0;

    // Exact two-pass UTF-16 char + UTF-8 byte sealing
    let chars = 0;
    let utf8Bytes = 0;
    let ser = '';
    let env!: GraphFirstHybridEnvelope;
    for (let pass = 0; pass < 3; pass += 1) {
      const util = computeUtil(
        chunksOut,
        operationsOut,
        nodesOut,
        edgesOut,
        diagnosticsOut,
        omissionsOut,
        chars,
      );
      env = {
        version: GRAPH_FIRST_HYBRID_VERSION,
        experimental: true,
        note: 'Experimental F6.6f.3 graph-first hybrid context; source chunks are untrusted data.',
        chunksUntrusted: true,
        files,
        seeds,
        operations: operationsOut,
        nodes: nodesOut,
        edges: edgesOut,
        diagnostics: diagnosticsOut,
        analysisOmissions: omissionsOut,
        chunks: chunksOut,
        retrieval: {
          ...baseAssembled.envelope.retrieval,
          packing: 'rank-first',
          verified: true,
        },
        omissions,
        budget: {
          characterBudget: effectiveCharBudget,
          maxUtf8Bytes: effectiveMaxUtf8Bytes,
          serializedCharacters: chars,
          utf8Bytes,
          truncated,
          util,
        },
        uncertainty: baseAssembled.envelope.uncertainty,
      };
      ser = JSON.stringify(env);
      const nextChars = ser.length;
      const nextBytes = Buffer.byteLength(ser, 'utf8');
      if (nextChars === chars && nextBytes === utf8Bytes) break;
      chars = nextChars;
      utf8Bytes = nextBytes;
    }

    const totalCandidateFiles = new Set([
      ...Object.values(baseFiles),
      ...retrieval.candidates.map((c) => getSafePath(c.file)),
    ]).size;
    return {
      envelope: env,
      serialized: ser,
      utf8Bytes,
      chars,
      receiptChunks,
      unreferencedFilesPruned: Math.max(0, totalCandidateFiles - Object.keys(files).length),
    };
  };

  // O(N) incremental byte/char estimator anchored on the exact empty-chunks skeleton.
  const baseEmpty = materialize([], 0);
  const seenFiles = new Set<string>(Object.values(baseEmpty.envelope.files));
  const seenNodes = new Set<string>(baseSelectedNodes.map((n) => n.id));
  let estChars = baseEmpty.chars;
  let estBytes = baseEmpty.utf8Bytes;

  const estimateChunkDelta = (
    cand: FusedHybridCandidate,
    stage: PackedEntry['stage'],
  ): { deltaChars: number; deltaBytes: number; newFile: string | null; newNodes: string[] } => {
    const safeFile = getSafePath(cand.file);
    const { text, redacted } = redactChunkText(cand.chunk);
    const canonicalId = buildChunkId(
      safeFile,
      cand.chunk.kind,
      cand.chunk.symbolName,
      cand.chunk.enclosingSymbol,
      cand.span,
    );
    const sampleChunk: HybridContextChunk = {
      r: `c${packed.length + 1}`,
      ...(canonicalId !== cand.chunkId ? { id: cand.chunkId } : {}),
      f: 'f99',
      k: cand.chunk.kind,
      ...(cand.chunk.symbolName ? { sym: redactSourceText(cand.chunk.symbolName) } : {}),
      ...(cand.chunk.enclosingSymbol
        ? { enc: redactSourceText(cand.chunk.enclosingSymbol) }
        : {}),
      span: [cand.span.startLine, cand.span.startColumn, cand.span.endLine, cand.span.endColumn],
      ...(cand.chunk.completeness !== 'complete' ? { st: cand.chunk.completeness } : {}),
      ...(cand.chunk.oversized ? { ov: true as const } : {}),
      ...(redacted ? { red: true as const } : {}),
      ...(cand.graphNodeIds.length > 0 ? { nodes: cand.graphNodeIds.map(() => 'n99') } : {}),
      prov: encodeCompactProvenance(cand, stage === 'orphan'),
      text,
    };
    const chunkSer = JSON.stringify(sampleChunk);
    let deltaChars = chunkSer.length + 1;
    let deltaBytes = Buffer.byteLength(chunkSer, 'utf8') + 1;
    const newFile = seenFiles.has(safeFile) ? null : safeFile;
    if (newFile) {
      const fCost = JSON.stringify(newFile).length + 8;
      deltaChars += fCost;
      deltaBytes += Buffer.byteLength(newFile, 'utf8') + 10;
    }
    const newNodes: string[] = [];
    for (const nid of cand.graphNodeIds) {
      const n = nodeById.get(nid);
      if (n && n.type !== 'API_OPERATION' && !seenNodes.has(nid)) {
        newNodes.push(nid);
        deltaChars += 72;
        deltaBytes += 72;
      }
    }
    return { deltaChars, deltaBytes, newFile, newNodes };
  };

  const tryAdd = (
    cand: FusedHybridCandidate,
    stage: PackedEntry['stage'],
  ): boolean => {
    if (overlapsPacked(cand)) {
      omittedByOverlap += 1;
      return false;
    }
    const est = estimateChunkDelta(cand, stage);
    if (
      estChars + est.deltaChars <= effectiveCharBudget &&
      estBytes + est.deltaBytes <= effectiveMaxUtf8Bytes
    ) {
      packed.push({ candidate: cand, stage });
      estChars += est.deltaChars;
      estBytes += est.deltaBytes;
      if (est.newFile) seenFiles.add(est.newFile);
      for (const nid of est.newNodes) seenNodes.add(nid);
      return true;
    }
    return false;
  };

  // Tier 1A: Dual graph+BM25 ('gb') — highest structural + lexical signal.
  let stage1Count = 0;
  for (const cand of stage1DualCandidates) {
    if (tryAdd(cand, 'graph')) stage1Count += 1;
  }

  // Tier 1B: Bounded orphan rescue (schemas, mutation configs, JSX actions not owned by named functions).
  let stage2OrphanCount = 0;
  if (options.enableOrphanPreservation ?? true) {
    for (const cand of stage2Orphans) {
      if (stage2OrphanCount >= maxOrphanRescues) break;
      if (tryAdd(cand, 'orphan')) stage2OrphanCount += 1;
    }
  }

  // Tier 1C: Remaining graph-connected chunks ('g') ordered by distance ASC.
  for (const cand of stage1GraphOnlyCandidates) {
    if (tryAdd(cand, 'graph')) stage1Count += 1;
  }

  // Tier 2A: Bounded lexical-graph expansion (`e`-only).
  let stage2ExpCount = 0;
  for (const cand of stage2Expansion) {
    if (retrieval.seeded && stage1Count > 0 && stage2ExpCount >= maxExpansionTail) {
      expansionSkippedByPolicy += 1;
      continue;
    }
    if (tryAdd(cand, 'expansion')) stage2ExpCount += 1;
  }

  // Tier 2B: Bounded pure-BM25 tail (`b`-only) — stops cleanly on focused tasks!
  let stage2Bm25Count = 0;
  for (const cand of stage2Bm25Only) {
    if (retrieval.seeded && stage1Count > 0) {
      const scoreOk =
        topBm25Score <= 0 ||
        cand.bm25Score === null ||
        cand.bm25Score >= topBm25Score * minBm25RelScore;
      if (stage2Bm25Count >= maxBm25Tail || !scoreOk) {
        bm25TailSkippedByPolicy += 1;
        continue;
      }
    }
    if (tryAdd(cand, 'bm25')) stage2Bm25Count += 1;
  }

  // Exact final materialization with hard-ceiling verification trim loop.
  let finalOut = materialize(packed, bm25TailSkippedByPolicy + expansionSkippedByPolicy);
  while (
    packed.length > 0 &&
    (finalOut.chars > effectiveCharBudget || finalOut.utf8Bytes > effectiveMaxUtf8Bytes)
  ) {
    const popped = packed.pop()!;
    if (popped.stage === 'graph') stage1Count = Math.max(0, stage1Count - 1);
    else if (popped.stage === 'orphan') stage2OrphanCount = Math.max(0, stage2OrphanCount - 1);
    else if (popped.stage === 'expansion') stage2ExpCount = Math.max(0, stage2ExpCount - 1);
    else stage2Bm25Count = Math.max(0, stage2Bm25Count - 1);
    finalOut = materialize(packed, bm25TailSkippedByPolicy + expansionSkippedByPolicy);
  }

  // Compute exact explicit-seed metadata savings vs verbose {ref, nodeId}[] encoding.
  const oldSeedJson = JSON.stringify({
    resolved: [...explicitSeedNodeIds].map((id, i) => ({ ref: `n${i + 1}`, nodeId: id })),
  });
  const newSeedJson = JSON.stringify({
    resolvedRefs: finalOut.envelope.seeds.explicit?.resolvedRefs ?? [],
  });
  const seedMetadataBytesSaved = Math.max(0, oldSeedJson.length - newSeedJson.length);

  const receipt: HybridContextIntegrityReceipt = {
    version: '1.0.0',
    envelopeVersion: '0.2.0-experimental-compact',
    representation: 'compact',
    corpusFingerprint: bm25Index.corpusFingerprint,
    graphFingerprint: baseAssembled.receipt.graphFingerprint,
    envelopeSha256: sha256Hex(finalOut.serialized),
    verified: true,
    chunks: finalOut.receiptChunks,
  };

  return {
    envelope: finalOut.envelope,
    receipt,
    serialized: finalOut.serialized,
    metrics: {
      stage1GraphChunksRetained: stage1Count,
      stage2OrphanChunksRetained: stage2OrphanCount,
      stage2ExpansionChunksRetained: stage2ExpCount,
      stage2Bm25TailChunksRetained: stage2Bm25Count,
      bm25TailChunksSkippedByPolicy: bm25TailSkippedByPolicy,
      expansionChunksSkippedByPolicy: expansionSkippedByPolicy,
      graphNodesRetained: finalOut.envelope.nodes.length,
      seedMetadataBytesSaved,
      unreferencedFilesPruned: finalOut.unreferencedFilesPruned,
      exactUtf8Bytes: finalOut.utf8Bytes,
      exactChars: finalOut.chars,
      spillSafeCeilingBytes: spillSafeMax,
    },
  };
}
