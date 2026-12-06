import {
  type GraphChunkIndex,
  type ProjectGraphSnapshot,
  type SourceChunk,
  type SourceChunkCompleteness,
  type SourceChunkIssue,
  type SourceChunkKind,
  type SourceChunkSpan,
} from '@fssync/core';
import { buildDiagnosticIndex, type PreparedDiagnostic } from './diagnostics.js';
import { TaskContextError } from './errors.js';
import { lookupSeeds } from './lookup.js';
import { redactContextPath, redactContextText } from './redact.js';
import { retrieveContext } from './retrieve.js';
import {
  CONTEXT_NOTE,
  type AmbiguousSeed,
  type ContextAnalysisOmission,
  type ContextDiagnostic,
  type EnvelopeIntegrityResult,
  type MissingSeed,
  type ResolvedSeed,
  type TaskContextRequest,
  type TaskDirection,
  type TaskOperationContract,
} from './types.js';
import { validateRequest } from './validate.js';

export const EXPERIMENTAL_CHUNK_CONTEXT_VERSION = '0.1.0-experimental' as const;

export const EXPERIMENTAL_CHUNK_RANKING_POLICY =
  'tier(0:seed-direct, 1:reached-direct-by-distance, 2:enclosing-header, 3:seed-inline-behavior, 4:seed-inline-jsx-action, 5:reached-d1-hook-child-or-seed-validation-schema, 6:seed-inline-other) -> distance -> kind -> file -> startLine -> startColumn -> chunkId; relevant analysisOmissions and non-boundary diagnostics preserved ahead of source chunks';

export type ChunkSelectionAssociation =
  | 'direct'
  | 'operation-callsite'
  | 'enclosing-header'
  | 'inherited'
  | 'module-co-located';

/**
 * Compact graph node tuple `[ref, typeCode, name, fileRefOrNull, lineOrNull, distance, isSeed]`.
 * Preserves full identity (`type`, `name`, `file`, `line`) without repeating project-relative
 * paths across every node object.
 */
export type ExperimentalContextNodeTuple = readonly [
  string,
  string,
  string,
  string | null,
  number | null,
  number,
  0 | 1,
];

/** Compact directed static relationship tuple `[sourceRef, edgeType, targetRef]`. */
export type ExperimentalContextEdgeTuple = readonly [string, string, string];

/** Compact diagnostic tuple `[fileRef, line, column, reason, classification, ownerNodeRefOrNull]`. */
export type ExperimentalCompactDiagnosticTuple = readonly [
  string,
  number,
  number,
  string,
  string | null,
  string | null,
];

export interface ExperimentalRetrievedChunk {
  /** Compact envelope-local chunk ref (`c1`, `c2`, ...). */
  r: string;
  /** Canonical deterministic chunk ID from `@fssync/react-analyzer`. */
  id: string;
  /** Compact file ref (`f1`, ...) from `envelope.files`. */
  f: string;
  k: SourceChunkKind;
  sym: string | null;
  enc: string | null;
  /** Exact 1-based inclusive `[startLine, startColumn, endLine, endColumn]`. */
  span: readonly [number, number, number, number];
  st: SourceChunkCompleteness;
  ov?: true;
  origSpan?: readonly [number, number, number, number];
  red?: true;
  /** Exact SHA-256 hex digest of `text`. */
  hash: string;
  /** Compact parent chunk ref (`c1`, ...) if parent is retained. */
  p?: string;
  /** Compact child chunk refs (`c2`, ...) for retained children. */
  ch?: string[];
  /** Compact graph node refs (`n1`, ...) directly linked to this chunk. */
  nodes?: string[];
  assoc: ChunkSelectionAssociation;
  d: number | null;
  tier: number;
  untrusted: true;
  text: string;
}

export interface ExperimentalGraphChunkEnvelope {
  version: typeof EXPERIMENTAL_CHUNK_CONTEXT_VERSION;
  experimental: true;
  note: string;
  rankingPolicy: string;
  /** File ref table (`f1 -> project-relative POSIX path`). */
  files: Record<string, string>;
  seeds: {
    resolved: ResolvedSeed[];
    ambiguous: AmbiguousSeed[];
    missing: MissingSeed[];
  };
  nodes: ExperimentalContextNodeTuple[];
  edges: ExperimentalContextEdgeTuple[];
  operations: TaskOperationContract[];
  analysisOmissions: ContextAnalysisOmission[];
  diagnostics: ExperimentalCompactDiagnosticTuple[];
  chunks: ExperimentalRetrievedChunk[];
  indexDiagnostics: {
    orphanChunksInScope: number;
    ambiguousOwnershipInScope: number;
    invalidReferencesCount: number;
    sourceIssues: readonly SourceChunkIssue[];
  };
  retrieval: {
    direction: TaskDirection;
    maxDepth: number;
    relation: string;
    boundedByDepth: boolean;
    unretrievedBeyondDepth: number;
    /** Maximum serialized JSON length in UTF-16 code units (`serialized.length`). */
    characterBudget: number;
    /** Optional independent UTF-8 byte cap (`Buffer.byteLength(serialized, 'utf8')`). */
    maxUtf8Bytes?: number;
    serializedCharacters: number;
    utf8Bytes: number;
    budgetTruncated: boolean;
    chunkSummary: {
      candidates: number;
      retained: number;
      omittedByBudget: number;
      omittedByOverlap: number;
      byAssociation: Record<ChunkSelectionAssociation, number>;
    };
    omittedByBudget: {
      chunks: number;
      analysisOmissions: number;
      diagnostics: number;
      operations: number;
      nodes: number;
      relationships: number;
    };
  };
  limitations: string[];
}

export interface ExperimentalChunkRetrievalOptions {
  /** Optional OpenAPI operation summaries from the contract (same shape as `assembleTaskContext`). */
  operations?: readonly TaskOperationContract[];
  /** Optional source materialization issues (stale/rejected/unavailable) to surface in telemetry. */
  sourceIssues?: readonly SourceChunkIssue[];
  /** Maximum inline child chunks expanded per decomposed owner chunk (default 18). */
  maxInlineChildrenPerOwner?: number;
  /** Maximum depth when expanding descendants of a decomposed header (default 2). */
  maxChildExpansionDepth?: number;
  /** Maximum hook-config children (`query-config`/`mutation-config`/`effect`) expanded per distance-1 reached decomposed owner (default 4). */
  maxReachedOwnerHookChildren?: number;
  /** Maximum relevant analysis omissions prioritized ahead of lower-priority chunks (default 6). */
  protectedOmissionsCap?: number;
  /** Hard ceiling on serialized characters (default 256 KiB). */
  maxSerializedChars?: number;
  /**
   * Optional independent UTF-8 byte cap for the serialized envelope.
   * `characterBudget` still counts UTF-16 code units (`serialized.length`).
   */
  maxUtf8Bytes?: number;
}

export interface ValidateExperimentalChunkEnvelopeOptions {
  /** Optional independent UTF-8 byte cap to enforce in addition to `envelope.retrieval.maxUtf8Bytes`. */
  maxUtf8Bytes?: number;
}

const DEFAULT_MAX_INLINE_CHILDREN = 18;
const DEFAULT_MAX_CHILD_DEPTH = 2;
const DEFAULT_MAX_REACHED_OWNER_HOOK_CHILDREN = 4;
const DEFAULT_PROTECTED_OMISSIONS = 6;
const DEFAULT_MAX_SERIALIZED_CHARS = 256 * 1024;

const REACHED_OWNER_HOOK_CHILD_KINDS = new Set<SourceChunkKind>([
  'query-config',
  'mutation-config',
  'effect',
]);

const KIND_PRIORITY: Record<SourceChunkKind, number> = {
  'mutation-config': 0,
  'query-config': 1,
  function: 2,
  hook: 3,
  handler: 4,
  callback: 5,
  effect: 6,
  'control-flow': 7,
  component: 8,
  'validation-schema': 9,
  'jsx-action-block': 10,
  variable: 11,
  'jsx-section': 12,
  'csharp-endpoint': 2,
  'csharp-method': 3,
  'csharp-validation': 9,
  'csharp-business-rule': 7,
  'csharp-ef-config': 8,
  'csharp-test': 11,
  'csharp-type': 10,
  'csharp-property': 11,
};

const BEHAVIORAL_INLINE_KINDS = new Set<SourceChunkKind>([
  'mutation-config',
  'query-config',
  'function',
  'hook',
  'handler',
  'callback',
  'effect',
  'control-flow',
  'validation-schema',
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

const LOW_PRIORITY_DIAG_CLASSES = new Set<string>(['framework-boundary', 'external-boundary']);

interface InternalNodeEntry {
  ref: string;
  id: string;
  type: string;
  name: string;
  fileRef: string | null;
  rawFile: string | null;
  line: number | null;
  role: 'seed' | 'retrieved';
  distance: number;
}

interface CandidateChunk {
  chunk: SourceChunk;
  association: ChunkSelectionAssociation;
  tier: number;
  distance: number | null;
  linkedNodeIds: Set<string>;
}

export interface GraphChunkCandidateEntry {
  /** 1-based deterministic rank within the graph candidate channel. */
  readonly rank: number;
  readonly chunkId: string;
  readonly chunk: SourceChunk;
  readonly association: ChunkSelectionAssociation;
  readonly tier: number;
  readonly distance: number | null;
  readonly linkedNodeIds: readonly string[];
}

export interface GraphChunkCandidateOptions {
  /** Maximum inline child chunks expanded per decomposed seed owner (default 18). */
  maxInlineChildrenPerOwner?: number;
  /** Maximum depth when expanding descendants of a decomposed header (default 2). */
  maxChildExpansionDepth?: number;
  /** Maximum hook-config children expanded per distance-1 reached decomposed owner (default 4). */
  maxReachedOwnerHookChildren?: number;
  /** Maximum candidates to return after deterministic ranking (default unbounded). */
  candidateLimit?: number;
  /** Whether to include module-co-located validation schemas in seed files (default true). */
  includeSeedValidationSchemas?: boolean;
}

export interface GraphChunkCandidateResult {
  readonly seeds: {
    readonly resolvedNodeIds: readonly string[];
    readonly ambiguous: readonly AmbiguousSeed[];
    readonly missing: readonly MissingSeed[];
  };
  readonly reachedNodeIds: readonly string[];
  readonly boundedByDepth: boolean;
  readonly unretrievedBeyondDepth: number;
  readonly totalCandidatesBeforeLimit: number;
  readonly omittedByOverlap: number;
  readonly candidates: readonly GraphChunkCandidateEntry[];
}

/**
 * Pure candidate-level graph-assisted AST chunk selection (separated from final context assembly).
 *
 * Reuses `@fssync/context`'s exact seed resolution, semantic graph traversal, bounded
 * parent/child expansion, deterministic ranking, and overlap deduplication without
 * running budget serialization.
 */
export function selectGraphChunkCandidates(
  snapshot: ProjectGraphSnapshot,
  index: GraphChunkIndex,
  request: TaskContextRequest,
  options?: GraphChunkCandidateOptions,
): GraphChunkCandidateResult {
  const maxInlineChildren = options?.maxInlineChildrenPerOwner ?? DEFAULT_MAX_INLINE_CHILDREN;
  const maxChildDepth = options?.maxChildExpansionDepth ?? DEFAULT_MAX_CHILD_DEPTH;
  const maxReachedHookChildren =
    options?.maxReachedOwnerHookChildren ?? DEFAULT_MAX_REACHED_OWNER_HOOK_CHILDREN;
  const includeSeedValidationSchemas = options?.includeSeedValidationSchemas ?? true;

  const normalized = validateRequest(request, DEFAULT_MAX_SERIALIZED_CHARS);
  const lookup = lookupSeeds(snapshot, normalized.seeds);
  const retrieved = retrieveContext(snapshot, lookup.expandNodeIds, normalized);

  const seedIdSet = new Set(lookup.expandNodeIds);
  const nodeById = new Map(snapshot.nodes.map((node) => [node.id, node]));

  const distanceByNodeId = new Map<string, number>();
  for (const seedId of lookup.expandNodeIds) {
    if (nodeById.has(seedId)) distanceByNodeId.set(seedId, 0);
  }
  for (const [nodeId, provs] of retrieved.provenance.entries()) {
    if (!nodeById.has(nodeId)) continue;
    const minDist = Math.min(...provs.map((p) => p.distance));
    const existing = distanceByNodeId.get(nodeId);
    if (existing === undefined || minDist < existing) {
      distanceByNodeId.set(nodeId, minDist);
    }
  }

  const sortedNodeEntries = [...distanceByNodeId.entries()].sort((a, b) => {
    const na = nodeById.get(a[0])!;
    const nb = nodeById.get(b[0])!;
    return (
      Number(seedIdSet.has(b[0])) - Number(seedIdSet.has(a[0])) ||
      a[1] - b[1] ||
      (NODE_TYPE_RANK[na.type] ?? 99) - (NODE_TYPE_RANK[nb.type] ?? 99) ||
      na.id.localeCompare(nb.id)
    );
  });

  const allNodes: InternalNodeEntry[] = sortedNodeEntries.map(([id, distance], idx) => {
    const node = nodeById.get(id)!;
    return {
      ref: `n${idx + 1}`,
      id: node.id,
      type: node.type,
      name: node.name,
      fileRef: null,
      rawFile: node.filePath ?? null,
      line: node.location?.line ?? null,
      role: seedIdSet.has(id) ? 'seed' : 'retrieved',
      distance,
    };
  });

  const seedFiles = new Set<string>();
  for (const node of allNodes) {
    if (node.rawFile && node.role === 'seed') seedFiles.add(node.rawFile);
  }

  const { nonOverlappingCandidates, omittedByOverlap } = collectRankedGraphCandidates(
    allNodes,
    seedFiles,
    nodeById,
    index,
    {
      maxInlineChildren,
      maxChildDepth,
      maxReachedHookChildren,
      includeSeedValidationSchemas,
    },
  );

  const limited =
    options?.candidateLimit !== undefined
      ? nonOverlappingCandidates.slice(0, Math.max(0, options.candidateLimit))
      : nonOverlappingCandidates;

  const candidates: GraphChunkCandidateEntry[] = limited.map((cand, idx) => ({
    rank: idx + 1,
    chunkId: cand.chunk.id,
    chunk: cand.chunk,
    association: cand.association,
    tier: cand.tier,
    distance: cand.distance,
    linkedNodeIds: [...cand.linkedNodeIds].sort((a, b) => a.localeCompare(b)),
  }));

  return {
    seeds: {
      resolvedNodeIds: [...lookup.expandNodeIds],
      ambiguous: lookup.ambiguous,
      missing: lookup.missing,
    },
    reachedNodeIds: allNodes.map((n) => n.id),
    boundedByDepth: retrieved.boundedByDepth,
    unretrievedBeyondDepth: retrieved.unretrievedBeyondDepth,
    totalCandidatesBeforeLimit: nonOverlappingCandidates.length,
    omittedByOverlap,
    candidates,
  };
}

function collectRankedGraphCandidates(
  allNodes: readonly InternalNodeEntry[],
  seedFiles: ReadonlySet<string>,
  nodeById: ReadonlyMap<string, ProjectGraphSnapshot['nodes'][number]>,
  index: GraphChunkIndex,
  params: {
    maxInlineChildren: number;
    maxChildDepth: number;
    maxReachedHookChildren: number;
    includeSeedValidationSchemas: boolean;
  },
): { nonOverlappingCandidates: CandidateChunk[]; omittedByOverlap: number } {
  const candidateMap = new Map<string, CandidateChunk>();
  const registerCandidate = (
    chunk: SourceChunk,
    association: ChunkSelectionAssociation,
    tier: number,
    distance: number | null,
    linkedNodeId?: string,
  ): void => {
    const existing = candidateMap.get(chunk.id);
    if (!existing) {
      const linkedNodeIds = new Set<string>(chunk.graphNodeIds.filter((id) => nodeById.has(id)));
      if (linkedNodeId && nodeById.has(linkedNodeId)) linkedNodeIds.add(linkedNodeId);
      candidateMap.set(chunk.id, {
        chunk,
        association,
        tier,
        distance,
        linkedNodeIds,
      });
      return;
    }
    if (linkedNodeId && nodeById.has(linkedNodeId)) existing.linkedNodeIds.add(linkedNodeId);
    const betterTier = tier < existing.tier;
    const sameTierBetterDist =
      tier === existing.tier &&
      distance !== null &&
      (existing.distance === null || distance < existing.distance);
    if (betterTier || sameTierBetterDist) {
      existing.tier = tier;
      existing.distance = distance;
      existing.association = association;
    }
  };

  // Step A: Direct graph node -> chunk links and API_OPERATION -> callsite chunk links.
  const decomposedSeedHeaders: Array<{ chunk: SourceChunk; nodeId: string; distance: number }> = [];
  const decomposedReachedHeaders: Array<{ chunk: SourceChunk; nodeId: string; distance: number }> = [];
  for (const node of allNodes) {
    if (node.type === 'MODULE' && node.role !== 'seed') continue;

    if (node.type === 'API_OPERATION') {
      const opLinks = index.getChunksForOperation(node.id);
      for (const link of opLinks) {
        const chunk = index.chunkById.get(link.chunkId);
        if (!chunk) continue;
        registerCandidate(
          chunk,
          'operation-callsite',
          node.role === 'seed' ? 0 : 1,
          node.distance,
          node.id,
        );
      }
      continue;
    }

    const directEntries = index.getChunksForNode(node.id, { includeInherited: false });
    for (const entry of directEntries) {
      const chunk = index.chunkById.get(entry.chunkId);
      if (!chunk) continue;
      registerCandidate(chunk, 'direct', node.role === 'seed' ? 0 : 1, node.distance, node.id);
      if (chunk.completeness === 'decomposed-header') {
        if (node.role === 'seed') {
          decomposedSeedHeaders.push({ chunk, nodeId: node.id, distance: node.distance });
        } else if (node.distance === 1) {
          decomposedReachedHeaders.push({ chunk, nodeId: node.id, distance: node.distance });
        }
      }
    }
  }

  // Step B: Bounded upward expansion — include enclosing decomposed-header ancestors.
  for (const cand of [...candidateMap.values()]) {
    for (const ancestor of index.getAncestors(cand.chunk.id)) {
      if (ancestor.completeness !== 'decomposed-header') continue;
      registerCandidate(ancestor, 'enclosing-header', 2, cand.distance);
    }
  }

  // Step C: Bounded downward expansion for seed decomposed-header chunks.
  for (const { chunk: header, nodeId, distance } of decomposedSeedHeaders) {
    const descendants = index.getDescendants(header.id, params.maxChildDepth);
    const rankedDescendants = [...descendants].sort(
      (a, b) =>
        inlineChildTier(a) - inlineChildTier(b) ||
        (KIND_PRIORITY[a.kind] ?? 99) - (KIND_PRIORITY[b.kind] ?? 99) ||
        a.span.startLine - b.span.startLine ||
        a.span.startColumn - b.span.startColumn ||
        a.id.localeCompare(b.id),
    );
    let expandedCount = 0;
    for (const child of rankedDescendants) {
      if (expandedCount >= params.maxInlineChildren) break;
      if (candidateMap.has(child.id)) continue;
      const tier = inlineChildTier(child);
      const lookupInfo = index.getNodesForChunk(child.id);
      const assoc: ChunkSelectionAssociation =
        lookupInfo?.classification === 'direct' ? 'direct' : 'inherited';
      registerCandidate(
        child,
        assoc,
        tier,
        distance,
        assoc === 'inherited' ? nodeId : undefined,
      );
      expandedCount += 1;
    }
  }

  // Step C2: Tightly bounded hook-config child expansion (`query-config`, `mutation-config`,
  // `effect`) for distance-1 reached decomposed components.
  if (params.maxChildDepth >= 1 && params.maxReachedHookChildren > 0) {
    for (const { chunk: header, nodeId, distance } of decomposedReachedHeaders) {
      const directChildren = index
        .getDescendants(header.id, 1)
        .filter((child) => REACHED_OWNER_HOOK_CHILD_KINDS.has(child.kind))
        .sort(
          (a, b) =>
            (KIND_PRIORITY[a.kind] ?? 99) - (KIND_PRIORITY[b.kind] ?? 99) ||
            a.span.startLine - b.span.startLine ||
            a.span.startColumn - b.span.startColumn ||
            a.id.localeCompare(b.id),
        );
      let expandedCount = 0;
      for (const child of directChildren) {
        if (expandedCount >= params.maxReachedHookChildren) break;
        if (candidateMap.has(child.id)) continue;
        registerCandidate(child, 'inherited', 5, distance, nodeId);
        expandedCount += 1;
      }
    }
  }

  // Step D: Module-co-located validation schemas in seed files (explicitly labeled
  // `module-co-located`, NEVER fabricated as a graph edge).
  if (params.includeSeedValidationSchemas) {
    for (const seedFile of [...seedFiles].sort((a, b) => a.localeCompare(b))) {
      for (const chunk of index.getChunksInFile(seedFile)) {
        if (chunk.kind !== 'validation-schema') continue;
        if (candidateMap.has(chunk.id)) continue;
        registerCandidate(chunk, 'module-co-located', 5, null);
      }
    }
  }

  // Sort candidates deterministically and enforce zero overlapping source ranges.
  const sortedCandidates = [...candidateMap.values()].sort(compareCandidates);
  const nonOverlappingCandidates: CandidateChunk[] = [];
  let omittedByOverlap = 0;
  for (const cand of sortedCandidates) {
    if (overlapsAny(cand.chunk, nonOverlappingCandidates)) {
      omittedByOverlap += 1;
      continue;
    }
    nonOverlappingCandidates.push(cand);
  }

  return { nonOverlappingCandidates, omittedByOverlap };
}

/**
 * Experimental offline graph-assisted AST chunk retrieval.
 *
 * Reuses `@fssync/context`'s exact seed resolution, semantic graph traversal, and
 * diagnostic scoping while assembling compact, budget-bounded AST chunks with explicit
 * direct/inherited/header/module-co-located provenance and zero silent truncation.
 *
 * Do not wire into production MCP handlers until evaluated and approved.
 */
export function retrieveGraphAssistedChunks(
  snapshot: ProjectGraphSnapshot,
  index: GraphChunkIndex,
  request: TaskContextRequest,
  options?: ExperimentalChunkRetrievalOptions,
): ExperimentalGraphChunkEnvelope {
  const maxSerializedChars = options?.maxSerializedChars ?? DEFAULT_MAX_SERIALIZED_CHARS;
  const maxUtf8Bytes = options?.maxUtf8Bytes;
  if (maxUtf8Bytes !== undefined && (!Number.isInteger(maxUtf8Bytes) || maxUtf8Bytes < 1)) {
    throw new TaskContextError('maxUtf8Bytes must be a positive integer number of bytes.');
  }
  const maxInlineChildren = options?.maxInlineChildrenPerOwner ?? DEFAULT_MAX_INLINE_CHILDREN;
  const maxChildDepth = options?.maxChildExpansionDepth ?? DEFAULT_MAX_CHILD_DEPTH;
  const maxReachedHookChildren =
    options?.maxReachedOwnerHookChildren ?? DEFAULT_MAX_REACHED_OWNER_HOOK_CHILDREN;
  const protectedOmissionsCap = options?.protectedOmissionsCap ?? DEFAULT_PROTECTED_OMISSIONS;

  const normalized = validateRequest(request, maxSerializedChars);
  const lookup = lookupSeeds(snapshot, normalized.seeds);
  const retrieved = retrieveContext(snapshot, lookup.expandNodeIds, normalized);

  const seedIdSet = new Set(lookup.expandNodeIds);
  const nodeById = new Map(snapshot.nodes.map((node) => [node.id, node]));

  const distanceByNodeId = new Map<string, number>();
  for (const seedId of lookup.expandNodeIds) {
    if (nodeById.has(seedId)) distanceByNodeId.set(seedId, 0);
  }
  for (const [nodeId, provs] of retrieved.provenance.entries()) {
    if (!nodeById.has(nodeId)) continue;
    const minDist = Math.min(...provs.map((p) => p.distance));
    const existing = distanceByNodeId.get(nodeId);
    if (existing === undefined || minDist < existing) {
      distanceByNodeId.set(nodeId, minDist);
    }
  }

  const filePathToRef = new Map<string, string>();
  const registerFile = (rawFile: string): string => {
    const safe = redactContextPath(rawFile);
    const existing = filePathToRef.get(safe);
    if (existing) return existing;
    const ref = `f${filePathToRef.size + 1}`;
    filePathToRef.set(safe, ref);
    return ref;
  };

  const sortedNodeEntries = [...distanceByNodeId.entries()].sort((a, b) => {
    const na = nodeById.get(a[0])!;
    const nb = nodeById.get(b[0])!;
    return (
      Number(seedIdSet.has(b[0])) - Number(seedIdSet.has(a[0])) ||
      a[1] - b[1] ||
      (NODE_TYPE_RANK[na.type] ?? 99) - (NODE_TYPE_RANK[nb.type] ?? 99) ||
      na.id.localeCompare(nb.id)
    );
  });

  const nodeIdToRef = new Map<string, string>();
  const allNodes: InternalNodeEntry[] = sortedNodeEntries.map(([id, distance], idx) => {
    const node = nodeById.get(id)!;
    const ref = `n${idx + 1}`;
    nodeIdToRef.set(id, ref);
    const fileRef = node.filePath ? registerFile(node.filePath) : null;
    return {
      ref,
      id: node.id,
      type: node.type,
      name: node.name,
      fileRef,
      rawFile: node.filePath ?? null,
      line: node.location?.line ?? null,
      role: seedIdSet.has(id) ? 'seed' : 'retrieved',
      distance,
    };
  });

  // Collect traversed relationships (deduplicated & sorted).
  const relMap = new Map<string, { sourceId: string; targetId: string; type: string }>();
  for (const provs of retrieved.provenance.values()) {
    for (const prov of provs) {
      for (const edge of prov.edges) {
        const key = `${edge.source}\0${edge.type}\0${edge.target}`;
        if (!relMap.has(key)) {
          relMap.set(key, { sourceId: edge.source, targetId: edge.target, type: edge.type });
        }
      }
    }
  }
  const allRelationships = [...relMap.values()].sort(
    (a, b) =>
      a.sourceId.localeCompare(b.sourceId) ||
      a.type.localeCompare(b.type) ||
      a.targetId.localeCompare(b.targetId),
  );

  // Collect matched API operation contracts.
  const contractByOpId = new Map<string, TaskOperationContract>();
  for (const op of options?.operations ?? []) {
    contractByOpId.set(`operation:${op.method.toUpperCase()} ${op.path}`, op);
  }
  const allOperations: Array<{ nodeId: string; distance: number; value: TaskOperationContract }> = [];
  for (const node of allNodes) {
    if (node.type !== 'API_OPERATION') continue;
    const existing = contractByOpId.get(node.id);
    if (existing) {
      allOperations.push({ nodeId: node.id, distance: node.distance, value: existing });
    } else {
      const meta = nodeById.get(node.id)?.metadata;
      const method =
        typeof meta?.method === 'string' ? meta.method : (node.name.split(' ')[0] ?? 'GET');
      const opPath =
        typeof meta?.path === 'string' ? meta.path : node.name.split(' ').slice(1).join(' ');
      allOperations.push({
        nodeId: node.id,
        distance: node.distance,
        value: {
          method,
          path: opPath,
          operationId: null,
          parameters: [],
          requestBodyRequired: false,
          responseStatuses: [],
        },
      });
    }
  }
  allOperations.sort(
    (a, b) =>
      a.distance - b.distance ||
      a.value.method.localeCompare(b.value.method) ||
      a.value.path.localeCompare(b.value.path),
  );

  // Task-scoped files and diagnostics (reusing @fssync/context's exact diagnostic index).
  const seedFiles = new Set<string>();
  const reachedFiles = new Set<string>();
  for (const node of allNodes) {
    if (!node.rawFile) continue;
    reachedFiles.add(node.rawFile);
    if (node.role === 'seed') seedFiles.add(node.rawFile);
  }

  const evidenceIds = new Map<string, string>();
  const registerEvidence = (text: string): string => {
    const existing = evidenceIds.get(text);
    if (existing) return existing;
    const id = `ev:${evidenceIds.size + 1}`;
    evidenceIds.set(text, id);
    return id;
  };
  const retainedNodeIdsInitial = new Set(allNodes.map((n) => n.id));
  const diagIndex = buildDiagnosticIndex(
    snapshot,
    reachedFiles,
    retainedNodeIdsInitial,
    snapshot.symbolSpans,
    normalized.classifications,
    registerEvidence,
  );

  const highPriorityDiags: PreparedDiagnostic[] = [];
  const lowPriorityDiags: PreparedDiagnostic[] = [];
  for (const diag of diagIndex.fullPrepared) {
    if (diag.value.classification && LOW_PRIORITY_DIAG_CLASSES.has(diag.value.classification)) {
      lowPriorityDiags.push(diag);
    } else {
      highPriorityDiags.push(diag);
    }
  }

  // Relevant analysisOmissions scoped to seed and reached files.
  const allOmissions: Array<{ isSeedFile: boolean; value: ContextAnalysisOmission }> = snapshot.omissions
    .filter((o) => reachedFiles.has(o.file))
    .map((o) => ({
      isSeedFile: seedFiles.has(o.file),
      value: {
        file: redactContextPath(o.file),
        line: o.line,
        column: o.column,
        reason: o.reason,
        detail: redactContextText(o.detail),
      },
    }))
    .sort(
      (a, b) =>
        Number(b.isSeedFile) - Number(a.isSeedFile) ||
        a.value.file.localeCompare(b.value.file) ||
        a.value.line - b.value.line ||
        a.value.column - b.value.column ||
        a.value.reason.localeCompare(b.value.reason),
    );

  // Build candidate chunks deterministically via GraphChunkIndex.
  const { nonOverlappingCandidates, omittedByOverlap } = collectRankedGraphCandidates(
    allNodes,
    seedFiles,
    nodeById,
    index,
    {
      maxInlineChildren,
      maxChildDepth,
      maxReachedHookChildren,
      includeSeedValidationSchemas: true,
    },
  );

  for (const cand of nonOverlappingCandidates) registerFile(cand.chunk.file);
  for (const d of diagIndex.fullPrepared) registerFile(d.value.file);

  const orphanSet = new Set(index.diagnostics.orphanChunkIds);
  const orphanChunksInScope = [...reachedFiles].reduce((acc, file) => {
    const fileChunks = index.chunksByFile.get(file) ?? [];
    return acc + fileChunks.filter((id) => orphanSet.has(id)).length;
  }, 0);
  const ambiguousOwnershipInScope = index.diagnostics.ambiguousOwnership.filter((a) =>
    reachedFiles.has(a.file),
  ).length;

  // Budget-aware assembly over the COMPLETE serialized JSON payload.
  const budget = normalized.characterBudget;
  const retainedNodes = [...allNodes];
  const retainedOps = [...allOperations];
  const retainedOmissions = allOmissions.slice(0, protectedOmissionsCap);
  const overflowOmissions = allOmissions.slice(protectedOmissionsCap);
  const retainedDiags: PreparedDiagnostic[] = [...highPriorityDiags];
  const retainedChunks: CandidateChunk[] = [];

  const totalDiagCount = diagIndex.fullPrepared.length;

  const buildEnvelope = (
    placeholderChars = 100000,
    placeholderBytes = 100000,
  ): ExperimentalGraphChunkEnvelope => {
    const nodeIdSet = new Set(retainedNodes.map((n) => n.id));
    const retainedEdges: ExperimentalContextEdgeTuple[] = [];
    for (const rel of allRelationships) {
      if (!nodeIdSet.has(rel.sourceId) || !nodeIdSet.has(rel.targetId)) continue;
      const sRef = nodeIdToRef.get(rel.sourceId);
      const tRef = nodeIdToRef.get(rel.targetId);
      if (sRef && tRef) retainedEdges.push([sRef, rel.type, tRef]);
    }

    const chunkIdToRef = new Map<string, string>();
    for (let i = 0; i < retainedChunks.length; i += 1) {
      chunkIdToRef.set(retainedChunks[i]!.chunk.id, `c${i + 1}`);
    }

    const byAssociation: Record<ChunkSelectionAssociation, number> = {
      direct: 0,
      'operation-callsite': 0,
      'enclosing-header': 0,
      inherited: 0,
      'module-co-located': 0,
    };

    const usedFileRefs = new Set<string>();
    const nodesOut: ExperimentalContextNodeTuple[] = retainedNodes.map((n) => {
      if (n.fileRef) usedFileRefs.add(n.fileRef);
      return [n.ref, n.type, n.name, n.fileRef, n.line, n.distance, n.role === 'seed' ? 1 : 0];
    });

    const diagsOut: ExperimentalCompactDiagnosticTuple[] = retainedDiags.map((d) => {
      const fRef = registerFile(d.value.file);
      usedFileRefs.add(fRef);
      const ownerRef =
        d.value.ownerNodeId && nodeIdSet.has(d.value.ownerNodeId)
          ? (nodeIdToRef.get(d.value.ownerNodeId) ?? null)
          : null;
      return [fRef, d.value.line, d.value.column, d.value.reason, d.value.classification, ownerRef];
    });

    const chunksOut: ExperimentalRetrievedChunk[] = retainedChunks.map((cand) => {
      byAssociation[cand.association] += 1;
      const c = cand.chunk;
      const fRef = registerFile(c.file);
      usedFileRefs.add(fRef);
      const cRef = chunkIdToRef.get(c.id)!;
      const verifiedParentId = index.parentByChunkId.get(c.id) ?? null;
      const pRef = verifiedParentId ? chunkIdToRef.get(verifiedParentId) : undefined;
      const verifiedChildIds = index.childrenByChunkId.get(c.id) ?? [];
      const chRefs = verifiedChildIds
        .map((id) => chunkIdToRef.get(id))
        .filter((ref): ref is string => ref !== undefined);
      const linkedRefs = [...cand.linkedNodeIds]
        .filter((id) => nodeIdSet.has(id))
        .map((id) => nodeIdToRef.get(id)!)
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
      return {
        r: cRef,
        id: c.id,
        f: fRef,
        k: c.kind,
        sym: c.symbolName,
        enc: c.enclosingSymbol,
        span: [c.span.startLine, c.span.startColumn, c.span.endLine, c.span.endColumn],
        st: c.completeness,
        ...(c.oversized ? { ov: true as const } : {}),
        ...(c.originalSpan
          ? {
              origSpan: [
                c.originalSpan.startLine,
                c.originalSpan.startColumn,
                c.originalSpan.endLine,
                c.originalSpan.endColumn,
              ] as const,
            }
          : {}),
        ...(c.redacted ? { red: true as const } : {}),
        hash: c.contentHash,
        ...(pRef ? { p: pRef } : {}),
        ...(chRefs.length > 0 ? { ch: chRefs } : {}),
        ...(linkedRefs.length > 0 ? { nodes: linkedRefs } : {}),
        assoc: cand.association,
        d: cand.distance,
        tier: cand.tier,
        untrusted: true,
        text: c.text,
      };
    });

    const filesTable: Record<string, string> = {};
    for (const [safePath, fRef] of filePathToRef.entries()) {
      if (usedFileRefs.has(fRef)) filesTable[fRef] = safePath;
    }

    const omitted = {
      chunks: nonOverlappingCandidates.length - retainedChunks.length,
      analysisOmissions: allOmissions.length - retainedOmissions.length,
      diagnostics: totalDiagCount - retainedDiags.length,
      operations: allOperations.length - retainedOps.length,
      nodes: allNodes.length - retainedNodes.length,
      relationships: allRelationships.length - retainedEdges.length,
    };

    const budgetTruncated =
      omitted.chunks > 0 ||
      omitted.analysisOmissions > 0 ||
      omitted.diagnostics > 0 ||
      omitted.operations > 0 ||
      omitted.nodes > 0 ||
      omitted.relationships > 0;

    return {
      version: EXPERIMENTAL_CHUNK_CONTEXT_VERSION,
      experimental: true,
      note: `${CONTEXT_NOTE} Experimental AST chunks preserve static syntax only and do not infer runtime execution.`,
      rankingPolicy: EXPERIMENTAL_CHUNK_RANKING_POLICY,
      files: filesTable,
      seeds: {
        resolved: lookup.resolved,
        ambiguous: lookup.ambiguous,
        missing: lookup.missing,
      },
      nodes: nodesOut,
      edges: retainedEdges,
      operations: retainedOps.map((o) => o.value),
      analysisOmissions: retainedOmissions.map((o) => o.value),
      diagnostics: diagsOut,
      chunks: chunksOut,
      indexDiagnostics: {
        orphanChunksInScope,
        ambiguousOwnershipInScope,
        invalidReferencesCount: index.diagnostics.invalidReferences.length,
        sourceIssues: options?.sourceIssues ?? [],
      },
      retrieval: {
        direction: normalized.direction,
        maxDepth: normalized.maxDepth,
        relation: normalized.relation,
        boundedByDepth: retrieved.boundedByDepth,
        unretrievedBeyondDepth: retrieved.unretrievedBeyondDepth,
        characterBudget: budget,
        ...(maxUtf8Bytes !== undefined ? { maxUtf8Bytes } : {}),
        serializedCharacters: placeholderChars,
        utf8Bytes: placeholderBytes,
        budgetTruncated,
        chunkSummary: {
          candidates: nonOverlappingCandidates.length,
          retained: chunksOut.length,
          omittedByBudget: omitted.chunks,
          omittedByOverlap,
          byAssociation,
        },
        omittedByBudget: omitted,
      },
      limitations: [
        'Experimental offline graph-assisted chunk retrieval; not active in production MCP.',
        'The description is metadata and is not used for retrieval (no BM25 or embeddings in F6.4a.3).',
        'Graph traversal follows static snapshot edges only and does not infer runtime execution, backend C# code, or dynamic query keys.',
        'Module-co-located validation schemas are labeled explicitly and are not fabricated graph edges.',
      ],
    };
  };

  const sealEnvelope = (
    env: ExperimentalGraphChunkEnvelope,
  ): {
    envelope: ExperimentalGraphChunkEnvelope;
    serialized: string;
    chars: number;
    bytes: number;
  } => {
    let serialized = JSON.stringify(env);
    for (let pass = 0; pass < 6; pass += 1) {
      const chars = serialized.length;
      const bytes = Buffer.byteLength(serialized, 'utf8');
      if (
        env.retrieval.serializedCharacters === chars &&
        env.retrieval.utf8Bytes === bytes
      ) {
        return { envelope: env, serialized, chars, bytes };
      }
      env.retrieval.serializedCharacters = chars;
      env.retrieval.utf8Bytes = bytes;
      serialized = JSON.stringify(env);
    }
    return {
      envelope: env,
      serialized,
      chars: serialized.length,
      bytes: Buffer.byteLength(serialized, 'utf8'),
    };
  };

  const overLimit = (chars: number, bytes: number): 'characters' | 'bytes' | null => {
    if (chars > budget) return 'characters';
    if (maxUtf8Bytes !== undefined && bytes > maxUtf8Bytes) return 'bytes';
    return null;
  };

  const fitsExact = (): boolean => {
    const sealed = sealEnvelope(buildEnvelope(0, 0));
    return overLimit(sealed.chars, sealed.bytes) === null;
  };

  // Phase 1: Ensure the compact core metadata skeleton + protected omissions + high-signal
  // diagnostics fit within `budget` (UTF-16 characters) and optional `maxUtf8Bytes`.
  while (!fitsExact() && retainedDiags.length > 3) {
    retainedDiags.pop();
  }
  while (!fitsExact() && retainedOmissions.length > 0) {
    retainedOmissions.pop();
  }
  while (!fitsExact() && retainedDiags.length > 0) {
    retainedDiags.pop();
  }
  while (!fitsExact() && retainedOps.length > 0) {
    retainedOps.pop();
  }
  while (
    !fitsExact() &&
    retainedNodes.length > 0 &&
    retainedNodes[retainedNodes.length - 1]!.role !== 'seed'
  ) {
    retainedNodes.pop();
  }

  // Mandatory minimum skeleton check: never silently emit an envelope exceeding characterBudget or maxUtf8Bytes.
  const minSealed = sealEnvelope(buildEnvelope(0, 0));
  const minViolation = overLimit(minSealed.chars, minSealed.bytes);
  if (minViolation !== null) {
    if (minViolation === 'bytes' && maxUtf8Bytes !== undefined) {
      throw new TaskContextError(
        `UTF-8 response limit of ${maxUtf8Bytes} bytes cannot hold the minimum experimental chunk context envelope (${minSealed.bytes} bytes).`,
      );
    }
    throw new TaskContextError(
      `characterBudget of ${budget} cannot hold the minimum experimental chunk context envelope (${minSealed.chars} characters).`,
    );
  }

  // Phase 2: Exact-verified greedy chunk packing (never silently truncating).
  // Checks every plausible candidate against its actual sealed envelope (including JSON escaping
  // and self-reported size fields) so rejecting an oversized candidate never prevents a smaller
  // subsequent candidate from being retained.
  let currentChars = minSealed.chars;
  let currentBytes = minSealed.bytes;
  for (const cand of nonOverlappingCandidates) {
    // Safe lower-bound pre-filter: JSON stringification cannot shrink `text` below its raw length;
    // the 16-unit slack accounts for digit shrinkage in `omittedByBudget.chunks` or `budgetTruncated`.
    if (currentChars + cand.chunk.text.length - 16 > budget) {
      continue;
    }
    if (
      maxUtf8Bytes !== undefined &&
      currentBytes + Buffer.byteLength(cand.chunk.text, 'utf8') - 16 > maxUtf8Bytes
    ) {
      continue;
    }
    retainedChunks.push(cand);
    const candidateSealed = sealEnvelope(buildEnvelope(0, 0));
    if (overLimit(candidateSealed.chars, candidateSealed.bytes) === null) {
      currentChars = candidateSealed.chars;
      currentBytes = candidateSealed.bytes;
    } else {
      retainedChunks.pop();
    }
  }

  // Phase 3: Fill remaining budget with overflow analysisOmissions, then low-priority diagnostics.
  if (overflowOmissions.length > 0 && fitsExact()) {
    for (const om of overflowOmissions) {
      retainedOmissions.push(om);
      if (!fitsExact()) {
        retainedOmissions.pop();
        break;
      }
    }
  }
  if (lowPriorityDiags.length > 0 && fitsExact()) {
    // Batch-test all low-priority diagnostics first for O(1) uncapped speed.
    const prevLen = retainedDiags.length;
    retainedDiags.push(...lowPriorityDiags);
    if (!fitsExact()) {
      retainedDiags.length = prevLen;
      for (const diag of lowPriorityDiags) {
        retainedDiags.push(diag);
        if (!fitsExact()) {
          retainedDiags.pop();
          break;
        }
      }
    }
  }

  // Final fixed-point serialization so `serializedCharacters` and `utf8Bytes` are exact.
  return sealEnvelope(buildEnvelope(0, 0)).envelope;
}

/**
 * Validates structural, budget, non-overlap, and completeness integrity of an
 * `ExperimentalGraphChunkEnvelope`.
 *
 * `characterBudget` is validated in UTF-16 code units (`serialized.length`), while
 * `maxUtf8Bytes` (on `envelope.retrieval.maxUtf8Bytes` and/or `options.maxUtf8Bytes`)
 * is validated independently in UTF-8 bytes (`Buffer.byteLength(serialized, 'utf8')`).
 */
export function validateExperimentalChunkEnvelope(
  envelope: ExperimentalGraphChunkEnvelope,
  options?: ValidateExperimentalChunkEnvelopeOptions,
): EnvelopeIntegrityResult {
  const errors: string[] = [];
  const serialized = JSON.stringify(envelope);
  const actualChars = serialized.length;
  const actualBytes = Buffer.byteLength(serialized, 'utf8');

  if (envelope.retrieval.serializedCharacters !== actualChars) {
    errors.push(
      `serializedCharacters mismatch: recorded ${envelope.retrieval.serializedCharacters}, actual ${actualChars}.`,
    );
  }
  if (envelope.retrieval.utf8Bytes !== actualBytes) {
    errors.push(
      `utf8Bytes mismatch: recorded ${envelope.retrieval.utf8Bytes}, actual ${actualBytes}.`,
    );
  }
  if (actualChars > envelope.retrieval.characterBudget) {
    errors.push(
      `Serialized length (${actualChars}) exceeds characterBudget (${envelope.retrieval.characterBudget}).`,
    );
  }
  if (
    envelope.retrieval.maxUtf8Bytes !== undefined &&
    actualBytes > envelope.retrieval.maxUtf8Bytes
  ) {
    errors.push(
      `Serialized UTF-8 size (${actualBytes}) exceeds envelope maxUtf8Bytes (${envelope.retrieval.maxUtf8Bytes}).`,
    );
  }
  if (options?.maxUtf8Bytes !== undefined && actualBytes > options.maxUtf8Bytes) {
    errors.push(
      `Serialized UTF-8 size (${actualBytes}) exceeds maxUtf8Bytes (${options.maxUtf8Bytes}).`,
    );
  }

  const nodeRefs = new Set(envelope.nodes.map((n) => n[0]));
  for (const node of envelope.nodes) {
    const fileRef = node[3];
    if (fileRef !== null && !(fileRef in envelope.files)) {
      errors.push(`Dangling file ref ${fileRef} on node ${node[0]}`);
    }
  }
  for (const [src, , dst] of envelope.edges) {
    if (!nodeRefs.has(src)) errors.push(`Dangling edge source ref: ${src}`);
    if (!nodeRefs.has(dst)) errors.push(`Dangling edge target ref: ${dst}`);
  }
  for (const diag of envelope.diagnostics) {
    if (!(diag[0] in envelope.files)) errors.push(`Dangling diagnostic file ref: ${diag[0]}`);
    if (diag[5] !== null && !nodeRefs.has(diag[5])) {
      errors.push(`Dangling diagnostic owner ref: ${diag[5]}`);
    }
  }

  const chunkRefs = new Set<string>();
  const chunkIds = new Set<string>();
  for (const chunk of envelope.chunks) {
    if (chunkRefs.has(chunk.r)) errors.push(`Duplicate chunk ref: ${chunk.r}`);
    if (chunkIds.has(chunk.id)) errors.push(`Duplicate chunk ID: ${chunk.id}`);
    chunkRefs.add(chunk.r);
    chunkIds.add(chunk.id);
    if (!(chunk.f in envelope.files)) {
      errors.push(`Dangling file ref ${chunk.f} on chunk ${chunk.id}`);
    }
    if (!chunk.untrusted) {
      errors.push(`Chunk ${chunk.id} missing untrusted: true marker.`);
    }
    for (const nRef of chunk.nodes ?? []) {
      if (!nodeRefs.has(nRef)) {
        errors.push(`Dangling node ref ${nRef} on chunk ${chunk.id}`);
      }
    }
  }

  const chunkByRef = new Map<string, ExperimentalRetrievedChunk>(
    envelope.chunks.map((chunk) => [chunk.r, chunk]),
  );
  for (const chunk of envelope.chunks) {
    if (chunk.p) {
      const parent = chunkByRef.get(chunk.p);
      if (!parent) {
        errors.push(`Dangling parent chunk ref ${chunk.p} on chunk ${chunk.id}`);
      } else if (!(parent.ch ?? []).includes(chunk.r)) {
        errors.push(
          `Asymmetric parent/child ref: chunk ${chunk.r} points to parent ${chunk.p}, which does not list ${chunk.r} in ch.`,
        );
      }
    }
    for (const childRef of chunk.ch ?? []) {
      const child = chunkByRef.get(childRef);
      if (!child) {
        errors.push(`Dangling child chunk ref ${childRef} on chunk ${chunk.id}`);
      } else if (child.p !== chunk.r) {
        errors.push(
          `Asymmetric parent/child ref: chunk ${chunk.r} lists child ${childRef}, whose p is ${child.p ?? 'undefined'}.`,
        );
      }
    }
  }

  // Verify zero overlapping source ranges across all retained chunks.
  const byFile = new Map<string, ExperimentalRetrievedChunk[]>();
  for (const chunk of envelope.chunks) {
    const file = envelope.files[chunk.f] ?? chunk.f;
    const list = byFile.get(file);
    if (list) list.push(chunk);
    else byFile.set(file, [chunk]);
  }
  for (const [file, list] of byFile.entries()) {
    const ordered = [...list].sort(
      (a, b) => a.span[0] - b.span[0] || a.span[1] - b.span[1],
    );
    for (let i = 1; i < ordered.length; i += 1) {
      const prev = ordered[i - 1]!;
      const curr = ordered[i]!;
      if (
        spansOverlap(
          {
            startLine: prev.span[0],
            startColumn: prev.span[1],
            endLine: prev.span[2],
            endColumn: prev.span[3],
          },
          {
            startLine: curr.span[0],
            startColumn: curr.span[1],
            endLine: curr.span[2],
            endColumn: curr.span[3],
          },
        )
      ) {
        errors.push(`Overlapping chunks in ${file}: ${prev.id} and ${curr.id}`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

function inlineChildTier(chunk: SourceChunk): number {
  if (BEHAVIORAL_INLINE_KINDS.has(chunk.kind)) return 3;
  if (chunk.kind === 'jsx-action-block') return 4;
  return 6;
}

function compareCandidates(left: CandidateChunk, right: CandidateChunk): number {
  const leftDist = left.distance ?? Number.POSITIVE_INFINITY;
  const rightDist = right.distance ?? Number.POSITIVE_INFINITY;
  return (
    left.tier - right.tier ||
    leftDist - rightDist ||
    (KIND_PRIORITY[left.chunk.kind] ?? 99) - (KIND_PRIORITY[right.chunk.kind] ?? 99) ||
    left.chunk.file.localeCompare(right.chunk.file) ||
    left.chunk.span.startLine - right.chunk.span.startLine ||
    left.chunk.span.startColumn - right.chunk.span.startColumn ||
    left.chunk.id.localeCompare(right.chunk.id)
  );
}

function overlapsAny(chunk: SourceChunk, accepted: readonly CandidateChunk[]): boolean {
  for (const existing of accepted) {
    if (existing.chunk.file !== chunk.file) continue;
    if (spansOverlap(existing.chunk.span, chunk.span)) return true;
  }
  return false;
}

function spansOverlap(a: SourceChunkSpan, b: SourceChunkSpan): boolean {
  if (a.endLine < b.startLine || b.endLine < a.startLine) return false;
  if (a.endLine === b.startLine && a.endColumn < b.startColumn) return false;
  if (b.endLine === a.startLine && b.endColumn < a.startColumn) return false;
  return true;
}

export type { ContextDiagnostic };
