import { createHash } from 'node:crypto';
import {
  type DiagnosticClassification,
  type EdgeType,
  type GraphNode,
  type NodeType,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import { assembleCompactEnvelope } from './compact.js';
import {
  buildDiagnosticIndex,
  materializeIndexedDiagnostics,
  type DiagnosticIndex,
} from './diagnostics.js';
import { TaskContextError } from './errors.js';
import {
  buildIntelligenceSectionForRequest,
  reserveIntelligenceBudget,
  resolveIntelligenceContribution,
} from './intelligence/attach.js';
import type { IntelligenceContextSection } from './intelligence/types.js';
import { packIntelligenceSection } from './intelligence/pack.js';
import { lookupSeeds } from './lookup.js';
import { redactContextText } from './redact.js';
import { retrieveContext, type RawProvenance, type StepEdge } from './retrieve.js';
import {
  CONTEXT_NOTE,
  CONTEXT_VERSION,
  RANKING_POLICY,
  type CompactTaskContextEnvelope,
  type ContextAnalysisOmission,
  type ContextDiagnostic,
  type ContextNode,
  type ContextProvenance,
  type ContextRelationship,
  type TaskContextEnvelope,
  type TaskContextOptions,
  type TaskContextRequest,
  type TaskContextResult,
  type TaskOperationContract,
} from './types.js';
import { validateRequest, type NormalizedRequest } from './validate.js';

const BASE_LIMITATIONS = [
  'The description is metadata. This iteration does not parse it or retrieve from it.',
  'Traversal follows edges already in the snapshot. It does not infer runtime execution, cache invalidation, or callback dataflow.',
  'The default semantic relation does not cross IMPORTS.',
  'Test files, backend source, documentation, and requirements are not in this snapshot.',
  'Dynamic query parameter values are not resolved by this retrieval step.',
  'Ambiguous symbol seeds list every match and are not used as traversal seeds.',
] as const;

const CONTRACT_NODE_TYPES = new Set<NodeType>(['API_OPERATION', 'DTO', 'API_CALL']);

/**
 * Maximum count of direct (owner distance <= 1) symbol-owned `unresolved-local` diagnostics
 * co-protected alongside contract paths so neither category starves the other under tight budgets.
 */
const PROTECTED_DIRECT_UNRESOLVED_CAP = 3;

const TYPE_RANK: Record<NodeType, number> = {
  API_OPERATION: 0,
  DTO: 1,
  API_CALL: 2,
  REACT_HOOK: 3,
  FUNCTION: 4,
  REACT_COMPONENT: 5,
  MODULE: 6,
  TEST: 7,
};

interface CompiledProvenance {
  seedRef: string;
  direction: ContextProvenance['direction'];
  distance: number;
  pathIds: string[];
  retrievedAncestors: string[];
  relationshipIds: string[];
  finalEdgeType: EdgeType | null;
}

interface WorkingNode {
  ref: string;
  graph: GraphNode;
  role: ContextNode['role'];
  distance: number;
  provenance: CompiledProvenance[];
  effectivePriority: number;
}

type DropAction =
  | { kind: 'diagnostic'; key: string }
  | { kind: 'omission'; key: string }
  | { kind: 'node'; id: string }
  | { kind: 'operation'; key: string };

interface PreparedContext {
  request: NormalizedRequest;
  snapshot: ProjectGraphSnapshot;
  resolved: TaskContextEnvelope['seeds']['resolved'];
  ambiguous: TaskContextEnvelope['seeds']['ambiguous'];
  missing: TaskContextEnvelope['seeds']['missing'];
  allNodes: WorkingNode[];
  totalRetrievedCount: number;
  relationshipsById: Map<string, ContextRelationship>;
  allRelationshipsCount: number;
  evidenceById: Map<string, string>;
  evidenceIdByText: Map<string, string>;
  diagIndex: DiagnosticIndex;
  taskScopedStructuralCounts: Record<DiagnosticClassification, number>;
  allOmissions: { key: string; value: ContextAnalysisOmission }[];
  allOperations: { key: string; nodeId: string; value: TaskOperationContract }[];
  boundedByDepth: boolean;
  unretrievedBeyondDepth: number;
  timing: TaskContextEnvelope['timing'];
  limitations: string[];
  maxUtf8Bytes: number | undefined;
  actions: DropAction[];
  /**
   * 1-indexed transition steps `k` (`k - 1 -> k`) where dropping a node could re-bind a
   * surviving diagnostic's `ownerNodeId` to a longer enclosing span ID or `null`, making
   * `size(k) > size(k - 1)` theoretically possible. Partitioning `[0, totalSteps]` at these
   * steps restores provable monotonicity on every interval without O(K) serializations.
   */
  bumpSteps: number[];
}

export function assembleTaskContext(
  snapshot: ProjectGraphSnapshot,
  request: TaskContextRequest & { format: 'compact' },
  options?: TaskContextOptions,
): CompactTaskContextEnvelope;
export function assembleTaskContext(
  snapshot: ProjectGraphSnapshot,
  request: TaskContextRequest & { format?: 'v2' },
  options?: TaskContextOptions,
): TaskContextEnvelope;
export function assembleTaskContext(
  snapshot: ProjectGraphSnapshot,
  request: TaskContextRequest,
  options?: TaskContextOptions,
): TaskContextResult;
export function assembleTaskContext(
  snapshot: ProjectGraphSnapshot,
  request: TaskContextRequest,
  options: TaskContextOptions = {},
): TaskContextResult {
  const normalized = validateRequest(request, options.maxSerializedChars);
  const contribution = resolveIntelligenceContribution(options);
  const totalBudget = normalized.characterBudget;
  let working = normalized;
  let intelligenceBudget = 0;
  if (contribution) {
    const reserved = reserveIntelligenceBudget(totalBudget);
    intelligenceBudget = reserved.intelligenceBudget;
    working = { ...normalized, characterBudget: reserved.baseBudget };
  }

  const lookup = lookupSeeds(snapshot, working.seeds);
  const retrieval = retrieveContext(snapshot, lookup.expandNodeIds, working);
  if (working.format === 'compact') {
    const compact = assembleCompactEnvelope(
      snapshot,
      working,
      lookup,
      retrieval,
      options,
    );
    return attachIntelligenceToResult(
      compact,
      contribution,
      request,
      intelligenceBudget,
      totalBudget,
      options,
    );
  }
  const prepared = prepareContext(snapshot, working, lookup, retrieval, options);
  const envelope = fit(prepared);
  return attachIntelligenceToResult(
    envelope,
    contribution,
    request,
    intelligenceBudget,
    totalBudget,
    options,
  );
}

function attachIntelligenceToResult<T extends TaskContextEnvelope | CompactTaskContextEnvelope>(
  envelope: T,
  contribution: ReturnType<typeof resolveIntelligenceContribution>,
  request: TaskContextRequest,
  intelligenceBudget: number,
  totalBudget: number,
  options: TaskContextOptions,
): T {
  if (!contribution) return envelope;

  let section: IntelligenceContextSection = buildIntelligenceSectionForRequest(
    contribution,
    request,
    intelligenceBudget,
    options,
  );
  let next = { ...envelope, intelligence: section } as T;
  let text = JSON.stringify(next);
  let guard = 0;
  while (text.length > totalBudget && guard < 64) {
    guard += 1;
    const shrinkBudget = Math.max(200, Math.floor(JSON.stringify(section).length * 0.7));
    section = packIntelligenceSection(
      contribution,
      {
        nodeIds: request.nodeIds,
        symbols: (request.symbols ?? []).map((s) => (typeof s === 'string' ? s : s.name)),
        files: request.files,
        operations: (request.operations ?? []).map((o) =>
          typeof o === 'string' ? o : `${o.method} ${o.path}`,
        ),
        description: request.description ?? null,
      },
      shrinkBudget,
      options.intelligenceLimits,
    );
    next = { ...envelope, intelligence: section } as T;
    text = JSON.stringify(next);
  }

  // Hard budget: if an empty/minimal intelligence section still overflows, omit it.
  // Prefer a correct under-budget envelope over returning oversized untrusted evidence.
  let omittedEntireSection = false;
  if (text.length > totalBudget) {
    omittedEntireSection = true;
    next = { ...envelope } as T;
    text = JSON.stringify(next);
    if ('intelligence' in next) {
      delete (next as { intelligence?: IntelligenceContextSection }).intelligence;
    }
  }

  const omittedIntel =
    (section.omittedByBudget.csn +
      section.omittedByBudget.odata +
      section.omittedByBudget.sarif +
      section.omittedByBudget.correlations +
      (section.omittedByBudget.capHandlers ?? 0)) ||
    (omittedEntireSection ? 1 : 0);
  if (!('format' in envelope)) {
    const v2 = next as TaskContextEnvelope;
    v2.retrieval = {
      ...v2.retrieval,
      characterBudget: totalBudget,
      serializedCharacters: text.length,
      budgetTruncated: v2.retrieval.budgetTruncated || omittedIntel > 0 || omittedEntireSection,
    };
    if (omittedEntireSection) {
      v2.limitations = [
        ...v2.limitations,
        'includeIntelligence section omitted to satisfy characterBudget (metadata alone exceeded remaining capacity).',
      ];
    }
  } else {
    const compact = next as CompactTaskContextEnvelope;
    compact.retrieval = {
      ...compact.retrieval,
      characterBudget: totalBudget,
      serializedCharacters: text.length,
      budgetTruncated: compact.retrieval.budgetTruncated || omittedIntel > 0 || omittedEntireSection,
    };
  }
  return next;
}

function prepareContext(
  snapshot: ProjectGraphSnapshot,
  request: NormalizedRequest,
  lookup: ReturnType<typeof lookupSeeds>,
  retrieval: ReturnType<typeof retrieveContext>,
  options: TaskContextOptions,
): PreparedContext {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const seeds = new Set(lookup.expandNodeIds);
  const ambiguousIds = new Set<string>();
  const rawNodes: {
    graph: GraphNode;
    role: ContextNode['role'];
    distance: number;
    rawProvenance: RawProvenance[];
  }[] = [];

  for (const id of lookup.expandNodeIds) {
    const graph = byId.get(id);
    if (!graph) continue;
    rawNodes.push({
      graph,
      role: 'seed',
      distance: 0,
      rawProvenance: retrieval.provenance.get(id) ?? [],
    });
  }
  for (const seed of lookup.ambiguous) {
    for (const match of seed.matches) {
      const graph = byId.get(match.nodeId);
      if (!graph || seeds.has(graph.id) || ambiguousIds.has(graph.id)) continue;
      ambiguousIds.add(graph.id);
      rawNodes.push({ graph, role: 'ambiguous-match', distance: 0, rawProvenance: [] });
    }
  }
  for (const [id, records] of retrieval.provenance) {
    if (seeds.has(id) || ambiguousIds.has(id)) continue;
    const graph = byId.get(id);
    if (!graph) continue;
    const distance = records.reduce(
      (min, item) => Math.min(min, item.distance),
      Number.POSITIVE_INFINITY,
    );
    rawNodes.push({ graph, role: 'retrieved', distance, rawProvenance: records });
  }

  const allNodeIds = new Set(rawNodes.map((node) => node.graph.id));
  const allFiles = new Set<string>();
  for (const node of rawNodes) {
    if (node.graph.filePath) allFiles.add(node.graph.filePath);
  }

  // 1. Collect all unique redacted evidence strings (edges + eligible in-scope diagnostics)
  //    and assign deterministic content-derived `ev:<8-hex>` identifiers.
  const rawEvidenceStrings = new Set<string>();
  for (const node of rawNodes) {
    for (const prov of node.rawProvenance) {
      for (const edge of prov.edges) {
        for (const text of edge.evidence) rawEvidenceStrings.add(text);
      }
    }
  }
  const allowedClasses =
    request.classifications === undefined ? null : new Set(request.classifications);
  for (const item of snapshot.diagnostics) {
    if (!allFiles.has(item.file)) continue;
    if (
      allowedClasses !== null &&
      (!item.classification || !allowedClasses.has(item.classification))
    ) {
      continue;
    }
    for (const entry of item.classificationEvidence ?? []) {
      rawEvidenceStrings.add(redactContextText(entry));
    }
  }
  const { idByText: nodeRefById } = assignStableIds(
    [...allNodeIds].sort((a, b) => a.localeCompare(b)),
    'n',
    6,
  );
  const { idByText: evidenceIdByText, textById: evidenceById } = assignStableIds(
    [...rawEvidenceStrings].sort((a, b) => a.localeCompare(b)),
    'ev',
    8,
  );
  const resolveEvidenceId = (text: string): string => {
    const id = evidenceIdByText.get(text);
    if (id !== undefined) return id;
    throw new Error('Unexpected unregistered evidence text.');
  };

  // 2. Collect all unique edges across uncapped provenance and assign deterministic `rel:<8-hex>` IDs.
  const uniqueEdges = new Map<
    string,
    { source: string; target: string; type: EdgeType; evidenceIds: string[] }
  >();
  for (const node of rawNodes) {
    for (const prov of node.rawProvenance) {
      for (const edge of prov.edges) {
        if (!allNodeIds.has(edge.source) || !allNodeIds.has(edge.target)) continue;
        const evidenceIds = edge.evidence.map(resolveEvidenceId);
        const canonicalKey = edgeCanonicalKey(edge, evidenceIds);
        if (!uniqueEdges.has(canonicalKey)) {
          uniqueEdges.set(canonicalKey, {
            source: edge.source,
            target: edge.target,
            type: edge.type,
            evidenceIds,
          });
        }
      }
    }
  }
  const sortedEdgeEntries = [...uniqueEdges.entries()].sort(([, left], [, right]) =>
    compareRelationshipData(left, right),
  );
  const { idByText: relIdByCanonicalKey } = assignStableIds(
    sortedEdgeEntries.map(([key]) => key),
    'rel',
    8,
  );
  const relationshipsById = new Map<string, ContextRelationship>();
  for (const [canonicalKey, data] of sortedEdgeEntries) {
    const id = relIdByCanonicalKey.get(canonicalKey)!;
    relationshipsById.set(id, {
      id,
      sourceRef: nodeRefById.get(data.source)!,
      targetRef: nodeRefById.get(data.target)!,
      type: data.type,
      evidenceIds: data.evidenceIds,
    });
  }

  // 3. Build diagnostic index ONCE over the full uncapped scope.
  const diagIndex = buildDiagnosticIndex(
    snapshot,
    allFiles,
    allNodeIds,
    snapshot.symbolSpans,
    request.classifications,
    resolveEvidenceId,
  );
  const rawDistanceById = new Map(rawNodes.map((node) => [node.graph.id, node.distance]));
  const unresolvedOwnerIds = new Set<string>();
  const directProtectedDiagKeys = new Set<string>();
  const directProtectedOwnerIds = new Set<string>();
  const directUnresolvedCandidates = diagIndex.fullPrepared
    .filter(
      (item) =>
        item.value.classification === 'unresolved-local' &&
        item.value.ownership === 'symbol' &&
        item.value.ownerNodeId !== null,
    )
    .sort((left, right) => {
      const leftDist = rawDistanceById.get(left.value.ownerNodeId!) ?? Number.POSITIVE_INFINITY;
      const rightDist = rawDistanceById.get(right.value.ownerNodeId!) ?? Number.POSITIVE_INFINITY;
      return (
        leftDist - rightDist ||
        left.value.file.localeCompare(right.value.file) ||
        left.value.line - right.value.line ||
        left.value.column - right.value.column ||
        left.value.detail.localeCompare(right.value.detail)
      );
    });
  for (const item of directUnresolvedCandidates) {
    const ownerId = item.value.ownerNodeId!;
    unresolvedOwnerIds.add(ownerId);
    const ownerDist = rawDistanceById.get(ownerId) ?? Number.POSITIVE_INFINITY;
    if (ownerDist <= 1 && directProtectedDiagKeys.size < PROTECTED_DIRECT_UNRESOLVED_CAP) {
      directProtectedDiagKeys.add(item.key);
      directProtectedOwnerIds.add(ownerId);
    }
  }

  // 4. Compile WorkingNodes with relationshipId provenance and compute category-aware priorities.
  const retrievedIdSet = new Set(
    rawNodes.filter((node) => node.role === 'retrieved').map((node) => node.graph.id),
  );
  const working: WorkingNode[] = rawNodes.map((raw) => {
    const compiled: CompiledProvenance[] = raw.rawProvenance.map((prov) => {
      const relationshipIds = prov.edges.map((edge) => {
        const evidenceIds = edge.evidence.map(resolveEvidenceId);
        return relIdByCanonicalKey.get(edgeCanonicalKey(edge, evidenceIds))!;
      });
      const retrievedAncestors = prov.pathIds.slice(0, -1).filter((id) => retrievedIdSet.has(id));
      const lastEdge = prov.edges[prov.edges.length - 1];
      return {
        seedRef: nodeRefById.get(prov.seedId)!,
        direction: prov.direction,
        distance: prov.distance,
        pathIds: prov.pathIds,
        retrievedAncestors,
        relationshipIds,
        finalEdgeType: lastEdge ? lastEdge.type : null,
      };
    });
    return {
      ref: nodeRefById.get(raw.graph.id)!,
      graph: raw.graph,
      role: raw.role,
      distance: raw.distance,
      provenance: compiled,
      effectivePriority: 0,
    };
  });

  assignCategoryPriorities(working, unresolvedOwnerIds, directProtectedOwnerIds);
  working.sort(compareNodes);

  // 5. Precompute sorted in-scope omissions and matching operations ONCE.
  const allOmissions = snapshot.omissions
    .filter((item) => allFiles.has(item.file))
    .map((item) => {
      const value: ContextAnalysisOmission = {
        file: item.file,
        line: item.line,
        column: item.column,
        reason: item.reason,
        detail: redactContextText(item.detail),
      };
      return { key: omissionKey(value), value };
    })
    .sort((left, right) => compareOmissions(left.value, right.value));

  const seedOperationIds = new Set(
    lookup.resolved.filter((seed) => seed.kind === 'operation').map((seed) => seed.nodeId),
  );
  const allOperations = [...(options.operations ?? [])]
    .sort(compareOperations)
    .map((value) => ({
      key: operationKey(value),
      nodeId: operationNodeId(value),
      value,
    }))
    .filter((item) => allNodeIds.has(item.nodeId));

  // 6. Build the deterministic drop plan using topological safe-leaf peeling.
  const actions = buildDropPlan(
    working,
    diagIndex,
    directProtectedDiagKeys,
    allOmissions,
    allOperations,
    seedOperationIds,
  );
  const bumpSteps = findPotentialBumpSteps(working, diagIndex, actions);

  return {
    request,
    snapshot,
    resolved: lookup.resolved,
    ambiguous: lookup.ambiguous,
    missing: lookup.missing,
    allNodes: working,
    totalRetrievedCount: working.filter((node) => node.role === 'retrieved').length,
    relationshipsById,
    allRelationshipsCount: relationshipsById.size,
    evidenceById,
    evidenceIdByText,
    diagIndex,
    taskScopedStructuralCounts: countStructural(diagIndex.inScope),
    allOmissions,
    allOperations,
    boundedByDepth: retrieval.boundedByDepth,
    unretrievedBeyondDepth: retrieval.unretrievedBeyondDepth,
    timing: options.timing ?? null,
    limitations: limitationLines(snapshot.symbolSpans !== undefined),
    maxUtf8Bytes: options.maxUtf8Bytes,
    actions,
    bumpSteps,
  };
}

/**
 * Assigns generic, domain-grounded structural priorities to retrieved nodes and propagates
 * support priorities upward along the acyclic BFS provenance DAG.
 *
 * Priority levels (higher = retained longer):
 *   6: Contract-bearing nodes (`API_OPERATION`, `DTO`, `API_CALL`)
 *   5: Ancestors on a provenance path supporting a contract-bearing node
 *   4: Symbol-owned `unresolved-local` diagnostic owners (and their provenance ancestors)
 *   3: Behavioral symbols (`REACT_HOOK`, `FUNCTION`, and `REACT_COMPONENT` reached via non-RENDERS edges)
 *   2: Non-leaf `REACT_COMPONENT` reached via `RENDERS` (has downstream retrieved children)
 *   1: Container / test nodes (`MODULE`, `TEST`)
 *   0: Leaf presentational `REACT_COMPONENT` reached solely via `RENDERS`
 */
function assignCategoryPriorities(
  nodes: WorkingNode[],
  unresolvedOwnerIds: ReadonlySet<string>,
  directProtectedOwnerIds: ReadonlySet<string>,
): void {
  const byId = new Map(nodes.map((node) => [node.graph.id, node]));
  const hasRetrievedChild = new Set<string>();
  for (const node of nodes) {
    if (node.role !== 'retrieved') continue;
    for (const prov of node.provenance) {
      for (const ancestorId of prov.retrievedAncestors) {
        hasRetrievedChild.add(ancestorId);
      }
    }
  }

  for (const node of nodes) {
    if (node.role !== 'retrieved') {
      node.effectivePriority = 7;
      continue;
    }
    const type = node.graph.type;
    if (CONTRACT_NODE_TYPES.has(type)) {
      node.effectivePriority = 6;
    } else if (directProtectedOwnerIds.has(node.graph.id)) {
      node.effectivePriority = 5;
    } else if (unresolvedOwnerIds.has(node.graph.id)) {
      node.effectivePriority = 4;
    } else if (type === 'REACT_HOOK' || type === 'FUNCTION') {
      node.effectivePriority = 3;
    } else if (type === 'REACT_COMPONENT') {
      const hasNonRenderEdge = node.provenance.some(
        (prov) => prov.finalEdgeType !== null && prov.finalEdgeType !== 'RENDERS',
      );
      if (hasNonRenderEdge) {
        node.effectivePriority = 3;
      } else if (hasRetrievedChild.has(node.graph.id)) {
        node.effectivePriority = 2;
      } else {
        node.effectivePriority = 0;
      }
    } else {
      node.effectivePriority = 1;
    }
  }

  // Bottom-up DAG propagation (decreasing distance guarantees children are processed before parents).
  const retrievedByDistanceDesc = nodes
    .filter((node) => node.role === 'retrieved')
    .sort(
      (left, right) =>
        right.distance - left.distance || left.graph.id.localeCompare(right.graph.id),
    );

  for (const node of retrievedByDistanceDesc) {
    const propagated = node.effectivePriority === 6 ? 5 : node.effectivePriority;
    if (propagated <= 0) continue;
    for (const prov of node.provenance) {
      for (const ancestorId of prov.retrievedAncestors) {
        const ancestor = byId.get(ancestorId);
        if (ancestor && ancestor.role === 'retrieved' && propagated > ancestor.effectivePriority) {
          ancestor.effectivePriority = propagated;
        }
      }
    }
  }
}

/**
 * Peels retrieved nodes one by one into a provenance-closed drop order.
 * Because BFS provenance forms a strict DAG and `effectivePriority` is propagated upward,
 * every prefix of the peeled sequence leaves the remaining graph 100% provenance-closed and
 * is monotonically non-decreasing in `effectivePriority`.
 */
function peelRetrievedNodes(nodes: readonly WorkingNode[]): WorkingNode[] {
  const retrieved = nodes.filter((node) => node.role === 'retrieved');
  if (retrieved.length === 0) return [];

  const byId = new Map(retrieved.map((node) => [node.graph.id, node]));
  const remaining = new Set(byId.keys());
  const dependentsOf = new Map<string, Set<string>>();
  for (const node of retrieved) {
    for (const prov of node.provenance) {
      for (const ancestorId of prov.retrievedAncestors) {
        let deps = dependentsOf.get(ancestorId);
        if (!deps) {
          deps = new Set();
          dependentsOf.set(ancestorId, deps);
        }
        deps.add(node.graph.id);
      }
    }
  }

  const isSafeLeaf = (candidateId: string): boolean => {
    const deps = dependentsOf.get(candidateId);
    if (!deps || deps.size === 0) return true;
    for (const depId of deps) {
      if (!remaining.has(depId)) continue;
      const dep = byId.get(depId)!;
      const stillSupported = dep.provenance.some((prov) =>
        prov.retrievedAncestors.every((ancId) => ancId !== candidateId && remaining.has(ancId)),
      );
      if (!stillSupported) return false;
    }
    return true;
  };

  // Min-heap ordered by drop-first comparator: lowest effectivePriority, farthest distance, lowest typeRank, reverse id.
  const heap = new MinHeap<WorkingNode>(compareDropFirst);
  const inHeap = new Set<string>();
  for (const node of retrieved) {
    if (isSafeLeaf(node.graph.id)) {
      heap.push(node);
      inHeap.add(node.graph.id);
    }
  }

  const peeled: WorkingNode[] = [];
  while (heap.size > 0) {
    const next = heap.pop()!;
    inHeap.delete(next.graph.id);
    if (!remaining.has(next.graph.id)) continue;
    remaining.delete(next.graph.id);
    peeled.push(next);

    for (const prov of next.provenance) {
      for (const ancestorId of prov.retrievedAncestors) {
        if (!remaining.has(ancestorId) || inHeap.has(ancestorId)) continue;
        if (isSafeLeaf(ancestorId)) {
          heap.push(byId.get(ancestorId)!);
          inHeap.add(ancestorId);
        }
      }
    }
  }

  return peeled;
}

function buildDropPlan(
  allNodes: readonly WorkingNode[],
  diagIndex: DiagnosticIndex,
  directProtectedDiagKeys: ReadonlySet<string>,
  allOmissions: readonly { key: string; value: ContextAnalysisOmission }[],
  allOperations: readonly { key: string; nodeId: string; value: TaskOperationContract }[],
  seedOperationIds: ReadonlySet<string>,
): DropAction[] {
  const nodeDistanceById = new Map(allNodes.map((node) => [node.graph.id, node.distance]));
  const actions: DropAction[] = [];

  // Phase 1: non-unresolved-local diagnostics (framework-boundary -> external-boundary -> unsupported-pattern -> unknown)
  const nonUnresolvedDiags = [...diagIndex.fullPrepared]
    .filter((item) => item.value.classification !== 'unresolved-local')
    .reverse();
  for (const diag of nonUnresolvedDiags) {
    actions.push({ kind: 'diagnostic', key: diag.key });
  }

  // Phase 2: analysis omissions
  for (let i = allOmissions.length - 1; i >= 0; i -= 1) {
    actions.push({ kind: 'omission', key: allOmissions[i]!.key });
  }

  // Peel retrieved nodes in provenance-closed category-aware order
  const peeled = peelRetrievedNodes(allNodes);
  const lowNodes = peeled.filter((node) => node.effectivePriority <= 2);
  const midNodes = peeled.filter((node) => node.effectivePriority === 3);
  const unresolvedOwnerNodes = peeled.filter((node) => node.effectivePriority === 4);
  const protectedNodes = peeled.filter((node) => node.effectivePriority >= 5);

  // Phase 3: low-priority retrieved nodes (leaf renders, modules/tests, non-leaf renders)
  for (const node of lowNodes) actions.push({ kind: 'node', id: node.graph.id });

  // Phase 4: file-owned unresolved-local diagnostics
  const fileUnresolvedDiags = [...diagIndex.fullPrepared]
    .filter(
      (item) => item.value.classification === 'unresolved-local' && item.value.ownership === 'file',
    )
    .reverse();
  for (const diag of fileUnresolvedDiags) {
    actions.push({ kind: 'diagnostic', key: diag.key });
  }

  // Phase 5: peripheral behavioral nodes not on contract paths and not owning unresolved-local diagnostics
  for (const node of midNodes) actions.push({ kind: 'node', id: node.graph.id });

  // Phase 6: non-protected symbol-owned unresolved-local diagnostics (distant owners or excess count)
  const sortDiagsDropFirst = (
    items: readonly DiagnosticIndex['fullPrepared'][number][],
  ): DiagnosticIndex['fullPrepared'][number][] =>
    [...items].sort((left, right) => {
      const leftDist =
        left.value.ownerNodeId !== null ? (nodeDistanceById.get(left.value.ownerNodeId) ?? 0) : 0;
      const rightDist =
        right.value.ownerNodeId !== null ? (nodeDistanceById.get(right.value.ownerNodeId) ?? 0) : 0;
      return (
        rightDist - leftDist ||
        right.value.file.localeCompare(left.value.file) ||
        right.value.line - left.value.line ||
        right.value.column - left.value.column ||
        right.value.detail.localeCompare(left.value.detail)
      );
    });

  const nonProtectedSymbolUnresolved = sortDiagsDropFirst(
    diagIndex.fullPrepared.filter(
      (item) =>
        item.value.classification === 'unresolved-local' &&
        item.value.ownership === 'symbol' &&
        !directProtectedDiagKeys.has(item.key),
    ),
  );
  for (const diag of nonProtectedSymbolUnresolved) {
    actions.push({ kind: 'diagnostic', key: diag.key });
  }

  // Phase 7: distant unresolved-local owner nodes not on contract paths
  for (const node of unresolvedOwnerNodes) actions.push({ kind: 'node', id: node.graph.id });

  // Phase 8: co-protected direct symbol-owned unresolved-local diagnostics & contract paths
  const protectedDirectSymbolUnresolved = sortDiagsDropFirst(
    diagIndex.fullPrepared.filter((item) => directProtectedDiagKeys.has(item.key)),
  );
  for (const node of protectedNodes) actions.push({ kind: 'node', id: node.graph.id });
  for (const diag of protectedDirectSymbolUnresolved) {
    actions.push({ kind: 'diagnostic', key: diag.key });
  }

  // Phase 9: remaining operation contracts (non-seed operations first, then seed operations)
  const nonSeedOps = [...allOperations]
    .reverse()
    .filter((item) => !seedOperationIds.has(item.nodeId));
  const seedOps = [...allOperations].reverse().filter((item) => seedOperationIds.has(item.nodeId));
  for (const op of nonSeedOps) actions.push({ kind: 'operation', key: op.key });
  for (const op of seedOps) actions.push({ kind: 'operation', key: op.key });

  return actions;
}

/**
 * Identifies 1-indexed steps `k` (`k - 1 -> k`) where dropping a node could theoretically
 * increase serialized size because a surviving diagnostic in the same file re-binds its
 * `ownerNodeId` from a shorter dropped node ID to a longer enclosing span ID or `null`.
 */
function findPotentialBumpSteps(
  allNodes: readonly WorkingNode[],
  diagIndex: DiagnosticIndex,
  actions: readonly DropAction[],
): number[] {
  if (!diagIndex.symbolSpansAvailable) return [];
  const nodeById = new Map(allNodes.map((node) => [node.graph.id, node]));
  const maxOwnerBytesByFile = new Map<string, number>();
  for (const [file, spans] of diagIndex.spansByFile) {
    let maxBytes = 4; // JSON `null`
    for (const span of spans) {
      const len = Buffer.byteLength(JSON.stringify(span.nodeId), 'utf8');
      if (len > maxBytes) maxBytes = len;
    }
    maxOwnerBytesByFile.set(file, maxBytes);
  }

  // Track which diagnostics are still undropped at each step of the drop plan,
  // and count how many live diagnostics live inside each node's span.
  const droppedDiagKeys = new Set<string>();
  const diagDropStep = new Map<string, number>();
  for (let i = 0; i < actions.length; i += 1) {
    const action = actions[i]!;
    if (action.kind === 'diagnostic') diagDropStep.set(action.key, i);
  }
  const ownedDiagsByNode = new Map<string, string[]>();
  for (const item of diagIndex.fullPrepared) {
    const owner = item.value.ownerNodeId;
    if (owner === null) continue;
    const list = ownedDiagsByNode.get(owner);
    if (list) list.push(item.key);
    else ownedDiagsByNode.set(owner, [item.key]);
  }

  const bumpSteps: number[] = [];
  for (let i = 0; i < actions.length; i += 1) {
    const action = actions[i]!;
    if (action.kind === 'diagnostic') {
      droppedDiagKeys.add(action.key);
      continue;
    }
    if (action.kind !== 'node') continue;
    const node = nodeById.get(action.id);
    if (!node?.graph.filePath) continue;
    const ownedKeys = ownedDiagsByNode.get(node.graph.id);
    if (!ownedKeys || ownedKeys.length === 0) continue;
    let liveOwnedCount = 0;
    for (const key of ownedKeys) {
      if (!droppedDiagKeys.has(key) && (diagDropStep.get(key) ?? Number.POSITIVE_INFINITY) > i) {
        liveOwnedCount += 1;
      }
    }
    if (liveOwnedCount === 0) continue;
    const maxBytes = maxOwnerBytesByFile.get(node.graph.filePath) ?? 4;
    const nodeIdBytes = Buffer.byteLength(JSON.stringify(node.graph.id), 'utf8');
    if (maxBytes <= nodeIdBytes) continue;
    const maxGrowthBytes = liveOwnedCount * (maxBytes - nodeIdBytes);
    // Conservative lower bound on bytes removed by dropping the node object itself
    // (excludes relationships, provenance, and evidence pruning).
    const minNodeBytes = nodeIdBytes + Buffer.byteLength(node.graph.name, 'utf8') + 80;
    if (maxGrowthBytes >= minNodeBytes) {
      bumpSteps.push(i + 1);
    }
  }
  return bumpSteps;
}

/**
 * Fits the envelope within characterBudget (and optional maxUtf8Bytes) using partitioned
 * binary search over provably monotonically non-increasing intervals of the drop plan.
 *
 * Returns the exact smallest prefix `s` that satisfies both character and UTF-8 byte limits
 * (equivalent to exhaustive prefix search) while performing O(B + log K) serializations,
 * where B is the number of span-fallback bump steps (typically 0).
 */
function fit(prepared: PreparedContext): TaskContextEnvelope {
  const uncapped = seal(materializeAtStep(prepared, 0));
  if (overLimit(uncapped.text, prepared) === null) {
    return uncapped.envelope;
  }

  const totalSteps = prepared.actions.length;
  if (totalSteps === 0) {
    throw new TaskContextError(minimumEnvelopeMessage(uncapped.text, prepared));
  }

  // Partition [1, totalSteps] at any potential bump steps so every interval [start, end]
  // is guaranteed monotonically non-increasing in serialized characters and UTF-8 bytes.
  const intervals: { start: number; end: number }[] = [];
  let start = 1;
  for (const bump of prepared.bumpSteps) {
    if (bump > start && bump <= totalSteps) {
      intervals.push({ start, end: bump - 1 });
      start = bump;
    }
  }
  if (start <= totalSteps) {
    intervals.push({ start, end: totalSteps });
  }

  let lastChecked = uncapped;
  for (const interval of intervals) {
    const endResult = seal(materializeAtStep(prepared, interval.end));
    lastChecked = endResult;
    if (overLimit(endResult.text, prepared) !== null) {
      continue;
    }
    let lo = interval.start;
    let hi = interval.end;
    let best = endResult;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const candidate = seal(materializeAtStep(prepared, mid));
      if (overLimit(candidate.text, prepared) === null) {
        hi = mid;
        best = candidate;
      } else {
        lo = mid + 1;
      }
    }
    return best.envelope;
  }

  throw new TaskContextError(minimumEnvelopeMessage(lastChecked.text, prepared));
}

function materializeAtStep(prepared: PreparedContext, step: number): TaskContextEnvelope {
  const droppedDiagnostics = new Set<string>();
  const droppedOmissions = new Set<string>();
  const droppedNodeIds = new Set<string>();
  const droppedOperationKeys = new Set<string>();

  for (let i = 0; i < step; i += 1) {
    const action = prepared.actions[i]!;
    if (action.kind === 'diagnostic') droppedDiagnostics.add(action.key);
    else if (action.kind === 'omission') droppedOmissions.add(action.key);
    else if (action.kind === 'node') droppedNodeIds.add(action.id);
    else droppedOperationKeys.add(action.key);
  }

  const keptNodes: WorkingNode[] = [];
  const keptNodeIds = new Set<string>();
  for (const node of prepared.allNodes) {
    if (!droppedNodeIds.has(node.graph.id)) {
      keptNodes.push(node);
      keptNodeIds.add(node.graph.id);
    }
  }

  // Filter provenance to kept nodes and collect referenced relationships.
  const usedRelIds = new Set<string>();
  const publicNodes: ContextNode[] = [];
  let keptRetrievedCount = 0;

  for (const node of keptNodes) {
    if (node.role === 'retrieved') keptRetrievedCount += 1;
    const validProv: ContextProvenance[] = [];
    for (const prov of node.provenance) {
      if (prov.pathIds.every((id) => keptNodeIds.has(id))) {
        validProv.push({
          seedRef: prov.seedRef,
          direction: prov.direction,
          distance: prov.distance,
          relationshipIds: prov.relationshipIds,
        });
        for (const relId of prov.relationshipIds) usedRelIds.add(relId);
      }
    }
    const pub: ContextNode = {
      ref: node.ref,
      id: node.graph.id,
      type: node.graph.type,
      name: node.graph.name,
      role: node.role,
      distance: node.distance,
      provenance: validProv,
    };
    if (node.graph.filePath !== undefined) pub.filePath = node.graph.filePath;
    if (node.graph.location) pub.location = { ...node.graph.location };
    publicNodes.push(pub);
  }

  const relationships: ContextRelationship[] = [];
  const usedEvidenceIds = new Set<string>();
  for (const [relId, rel] of prepared.relationshipsById) {
    if (!usedRelIds.has(relId)) continue;
    relationships.push(rel);
    for (const evId of rel.evidenceIds) usedEvidenceIds.add(evId);
  }

  const keptFiles = new Set<string>();
  for (const node of keptNodes) {
    if (node.graph.filePath) keptFiles.add(node.graph.filePath);
  }

  const preparedDiags = materializeIndexedDiagnostics(
    prepared.diagIndex,
    keptFiles,
    keptNodeIds,
    droppedDiagnostics,
    (text) => prepared.evidenceIdByText.get(text)!,
  );
  const diagnostics: ContextDiagnostic[] = [];
  let symbolOwnedCount = 0;
  let fileOwnedCount = 0;
  for (const item of preparedDiags) {
    diagnostics.push(item.value);
    if (item.value.ownership === 'symbol') symbolOwnedCount += 1;
    else fileOwnedCount += 1;
    for (const evId of item.value.classificationEvidenceIds) usedEvidenceIds.add(evId);
  }

  const omissions: ContextAnalysisOmission[] = [];
  for (const item of prepared.allOmissions) {
    if (keptFiles.has(item.value.file) && !droppedOmissions.has(item.key)) {
      omissions.push(item.value);
    }
  }

  const operations: TaskOperationContract[] = [];
  for (const item of prepared.allOperations) {
    if (keptNodeIds.has(item.nodeId) && !droppedOperationKeys.has(item.key)) {
      operations.push(item.value);
    }
  }

  // Deterministic sorted evidence table containing ONLY evidence referenced by retained items.
  const sortedEvidenceIds = [...usedEvidenceIds].sort((a, b) => a.localeCompare(b));
  const evidence: Record<string, string> = {};
  for (const evId of sortedEvidenceIds) {
    evidence[evId] = prepared.evidenceById.get(evId)!;
  }

  const omittedNodes = prepared.totalRetrievedCount - keptRetrievedCount;
  const omittedRelationships = Math.max(0, prepared.allRelationshipsCount - relationships.length);
  const omittedDiagnostics = prepared.diagIndex.fullPrepared.length - diagnostics.length;
  const omittedOperations = prepared.allOperations.length - operations.length;
  const omittedOmissions = prepared.allOmissions.length - omissions.length;

  return {
    ok: true,
    contextVersion: CONTEXT_VERSION,
    graphSchemaVersion: prepared.snapshot.schemaVersion,
    description: prepared.request.description,
    descriptionUsedForRetrieval: false,
    direction: prepared.request.direction,
    relation: prepared.request.relation,
    edgeType: prepared.request.edgeType ?? null,
    maxDepth: prepared.request.maxDepth,
    note: CONTEXT_NOTE,
    rankingPolicy: RANKING_POLICY,
    seeds: {
      resolved: prepared.resolved,
      ambiguous: prepared.ambiguous,
      missing: prepared.missing,
    },
    nodes: publicNodes,
    relationships,
    evidence,
    operations,
    diagnostics,
    analysisOmissions: omissions,
    diagnosticSummary: {
      globalCount: prepared.snapshot.diagnostics.length,
      globalStructuralCounts: { ...prepared.snapshot.diagnosticCounts },
      taskScopedCount: prepared.diagIndex.inScope.length,
      taskScopedStructuralCounts: { ...prepared.taskScopedStructuralCounts },
      returnedCount: diagnostics.length,
      excludedByScope: prepared.snapshot.diagnostics.length - prepared.diagIndex.inScope.length,
      excludedByClassification: prepared.diagIndex.excludedByClassification,
      excludedByBudget: omittedDiagnostics,
      symbolOwnedCount,
      fileOwnedCount,
      symbolSpansAvailable: prepared.diagIndex.symbolSpansAvailable,
    },
    retrieval: {
      boundedByDepth: prepared.boundedByDepth,
      unretrievedBeyondDepth: prepared.unretrievedBeyondDepth,
      budgetTruncated:
        omittedNodes > 0 ||
        omittedRelationships > 0 ||
        omittedDiagnostics > 0 ||
        omittedOperations > 0 ||
        omittedOmissions > 0,
      characterBudget: prepared.request.characterBudget,
      serializedCharacters: 0,
      omittedByBudget: {
        nodes: omittedNodes,
        relationships: omittedRelationships,
        diagnostics: omittedDiagnostics,
        operations: omittedOperations,
        analysisOmissions: omittedOmissions,
      },
    },
    timing: prepared.timing,
    limitations: prepared.limitations,
  };
}

function overLimit(text: string, prepared: PreparedContext): 'characters' | 'bytes' | null {
  if (text.length > prepared.request.characterBudget) return 'characters';
  if (
    prepared.maxUtf8Bytes !== undefined &&
    Buffer.byteLength(text, 'utf8') > prepared.maxUtf8Bytes
  ) {
    return 'bytes';
  }
  return null;
}

function minimumEnvelopeMessage(text: string, prepared: PreparedContext): string {
  const reason = overLimit(text, prepared);
  if (reason === 'bytes' && prepared.maxUtf8Bytes !== undefined) {
    return `UTF-8 response limit of ${prepared.maxUtf8Bytes} bytes cannot hold the minimum context envelope (${Buffer.byteLength(text, 'utf8')} bytes).`;
  }
  return `characterBudget of ${prepared.request.characterBudget} cannot hold the minimum context envelope (${text.length} characters).`;
}

function assignStableIds(
  sortedUniqueValues: readonly string[],
  prefix: 'ev' | 'rel' | 'n',
  hexLen: number,
): { idByText: Map<string, string>; textById: Map<string, string> } {
  const idByText = new Map<string, string>();
  const textById = new Map<string, string>();
  for (const value of sortedUniqueValues) {
    const hash = createHash('sha256').update(value, 'utf8').digest('hex').slice(0, hexLen);
    let candidate = `${prefix}:${hash}`;
    let suffix = 2;
    while (textById.has(candidate)) {
      candidate = `${prefix}:${hash}-${suffix}`;
      suffix += 1;
    }
    idByText.set(value, candidate);
    textById.set(candidate, value);
  }
  return { idByText, textById };
}

function edgeCanonicalKey(edge: StepEdge, evidenceIds: readonly string[]): string {
  return `${edge.source}\0${edge.target}\0${edge.type}\0${evidenceIds.join(',')}`;
}

function compareRelationshipData(
  left: { source: string; target: string; type: EdgeType; evidenceIds: readonly string[] },
  right: { source: string; target: string; type: EdgeType; evidenceIds: readonly string[] },
): number {
  return (
    left.source.localeCompare(right.source) ||
    left.target.localeCompare(right.target) ||
    left.type.localeCompare(right.type) ||
    left.evidenceIds.join(',').localeCompare(right.evidenceIds.join(','))
  );
}

function countStructural(
  diagnostics: readonly ProjectGraphSnapshot['diagnostics'][number][],
): Record<DiagnosticClassification, number> {
  const counts: Record<DiagnosticClassification, number> = {
    'framework-boundary': 0,
    'external-boundary': 0,
    'unsupported-pattern': 0,
    'unresolved-local': 0,
    unknown: 0,
  };
  for (const item of diagnostics) {
    if (item.classification) counts[item.classification] = (counts[item.classification] ?? 0) + 1;
  }
  return counts;
}

function limitationLines(spansAvailable: boolean): string[] {
  return [
    ...BASE_LIMITATIONS,
    spansAvailable
      ? 'Symbol ownership is claimed only when a diagnostic position falls inside a function, hook, or component span of a returned node. Other in-scope diagnostics stay file-scoped.'
      : 'Symbol spans are absent, so diagnostics in a relevant file are file-scoped and symbol ownership is not claimed.',
  ];
}

function compareNodes(left: WorkingNode, right: WorkingNode): number {
  return (
    roleRank(left.role) - roleRank(right.role) ||
    right.effectivePriority - left.effectivePriority ||
    left.distance - right.distance ||
    TYPE_RANK[left.graph.type] - TYPE_RANK[right.graph.type] ||
    left.graph.id.localeCompare(right.graph.id)
  );
}

function compareDropFirst(left: WorkingNode, right: WorkingNode): number {
  return (
    left.effectivePriority - right.effectivePriority ||
    right.distance - left.distance ||
    TYPE_RANK[right.graph.type] - TYPE_RANK[left.graph.type] ||
    right.graph.id.localeCompare(left.graph.id)
  );
}

function roleRank(role: ContextNode['role']): number {
  if (role === 'seed') return 0;
  if (role === 'ambiguous-match') return 1;
  return 2;
}

function compareOperations(left: TaskOperationContract, right: TaskOperationContract): number {
  return left.method.localeCompare(right.method) || left.path.localeCompare(right.path);
}

function compareOmissions(left: ContextAnalysisOmission, right: ContextAnalysisOmission): number {
  return (
    left.file.localeCompare(right.file) ||
    left.line - right.line ||
    left.column - right.column ||
    left.reason.localeCompare(right.reason)
  );
}

function operationNodeId(operation: TaskOperationContract): string {
  return `operation:${operation.method} ${operation.path}`;
}

function operationKey(operation: TaskOperationContract): string {
  return `${operation.method} ${operation.path}`;
}

function omissionKey(omission: ContextAnalysisOmission): string {
  return `${omission.file}:${omission.line}:${omission.column}:${omission.reason}:${omission.detail}`;
}

function seal(envelope: TaskContextEnvelope): { envelope: TaskContextEnvelope; text: string } {
  const next: TaskContextEnvelope = {
    ...envelope,
    retrieval: { ...envelope.retrieval, serializedCharacters: 0 },
  };
  let text = JSON.stringify(next);
  next.retrieval.serializedCharacters = text.length;
  text = JSON.stringify(next);
  while (next.retrieval.serializedCharacters !== text.length) {
    next.retrieval.serializedCharacters = text.length;
    text = JSON.stringify(next);
  }
  return { envelope: next, text };
}

class MinHeap<T> {
  private readonly items: T[] = [];
  constructor(private readonly compare: (a: T, b: T) => number) {}

  get size(): number {
    return this.items.length;
  }

  push(value: T): void {
    this.items.push(value);
    this.siftUp(this.items.length - 1);
  }

  pop(): T | undefined {
    const first = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last !== undefined) {
      this.items[0] = last;
      this.siftDown(0);
    }
    return first;
  }

  private siftUp(index: number): void {
    let i = index;
    while (i > 0) {
      const parent = (i - 1) >>> 1;
      if (this.compare(this.items[i]!, this.items[parent]!) >= 0) break;
      [this.items[i], this.items[parent]] = [this.items[parent]!, this.items[i]!];
      i = parent;
    }
  }

  private siftDown(index: number): void {
    let i = index;
    const len = this.items.length;
    while (true) {
      const left = 2 * i + 1;
      const right = left + 1;
      let smallest = i;
      if (left < len && this.compare(this.items[left]!, this.items[smallest]!) < 0) {
        smallest = left;
      }
      if (right < len && this.compare(this.items[right]!, this.items[smallest]!) < 0) {
        smallest = right;
      }
      if (smallest === i) break;
      [this.items[i], this.items[smallest]] = [this.items[smallest]!, this.items[i]!];
      i = smallest;
    }
  }
}
