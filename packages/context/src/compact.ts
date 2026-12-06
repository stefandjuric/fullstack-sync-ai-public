import {
  type DiagnosticClassification,
  type EdgeType,
  type GraphNode,
  type NodeType,
  type ProjectGraphSnapshot,
  type SymbolSpan,
} from '@fssync/core';
import {
  buildDiagnosticIndex,
  materializeIndexedDiagnostics,
  type DiagnosticIndex,
} from './diagnostics.js';
import { TaskContextError } from './errors.js';
import type { LookupResult } from './lookup.js';
import { redactContextPath, redactContextText } from './redact.js';
import type { RawProvenance, RetrievalResult } from './retrieve.js';
import { prepareCompactSnippets, type PreparedSnippetsResult } from './snippets.js';
import {
  COMPACT_CONTEXT_VERSION,
  COMPACT_EDGE_DIRECTION,
  COMPACT_SYMBOL_KINDS,
  type CompactAmbiguousSeed,
  type CompactCallsiteTuple,
  type CompactDiagnosticGroup,
  type CompactEdgesByRelation,
  type CompactFileGroup,
  type CompactOperation,
  type CompactResolvedSeed,
  type CompactSnippetSummary,
  type CompactSourceSnippet,
  type CompactSymbolTuple,
  type CompactTaskContextEnvelope,
  type ContextAnalysisOmission,
  type TaskContextOptions,
  type TaskContextTiming,
  type TaskOperationContract,
} from './types.js';
import type { NormalizedRequest } from './validate.js';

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

interface CompactWorkingNode {
  ref: string;
  graph: GraphNode;
  role: 'seed' | 'ambiguous-match' | 'retrieved';
  distance: number;
  provenance: {
    retrievedAncestors: string[];
    finalEdgeType: EdgeType | null;
  }[];
  effectivePriority: number;
  redactedFile?: string;
  span?: SymbolSpan;
}

interface RawOperationCallsite {
  callNodeId: string;
  viaNodeId: string | null;
  file: string;
  line: number;
  column: number;
}

interface PreparedOperation {
  ref: string;
  nodeId: string;
  method: string;
  path: string;
  distance: number;
  isSeed: boolean;
  contract: TaskOperationContract | null;
  callsites: RawOperationCallsite[];
}

interface PreparedEdge {
  sourceId: string;
  targetId: string;
  sourceRef: string;
  targetRef: string;
  type: EdgeType;
}

type CompactDropAction =
  | { kind: 'diagnostic'; key: string }
  | { kind: 'omission'; key: string }
  | { kind: 'snippet'; key: string }
  | { kind: 'node'; id: string }
  | { kind: 'trim-op-details'; nodeId: string }
  | { kind: 'operation'; nodeId: string };

interface PreparedCompactContext {
  request: NormalizedRequest;
  snapshot: ProjectGraphSnapshot;
  resolvedSeeds: CompactResolvedSeed[];
  ambiguousSeeds: CompactAmbiguousSeed[];
  missingSeeds: LookupResult['missing'];
  symbolNodes: CompactWorkingNode[];
  operations: PreparedOperation[];
  allEdges: PreparedEdge[];
  totalReachableNodes: number;
  diagIndex: DiagnosticIndex;
  allOmissions: { key: string; value: ContextAnalysisOmission }[];
  snippetsResult: PreparedSnippetsResult | null;
  refByNodeId: Map<string, string>;
  boundedByDepth: boolean;
  unretrievedBeyondDepth: number;
  timing: TaskContextTiming | null;
  maxUtf8Bytes: number | undefined;
  actions: CompactDropAction[];
}

export function assembleCompactEnvelope(
  snapshot: ProjectGraphSnapshot,
  request: NormalizedRequest,
  lookup: LookupResult,
  retrieval: RetrievalResult,
  options: TaskContextOptions,
): CompactTaskContextEnvelope {
  const prepared = prepareCompactContext(snapshot, request, lookup, retrieval, options);
  return fitCompact(prepared);
}

export interface CompactDropStepMeasurement {
  step: number;
  actionKind: CompactDropAction['kind'] | 'uncapped';
  serializedCharacters: number;
  utf8Bytes: number;
  retainedNodes: number;
  retainedOperations: number;
  retainedDiagnostics: number;
  retainedSnippets: number;
  operationDetailsTrimmed: boolean;
}

/**
 * Internal exhaustive serialization inspector used by correctness tests to compare
 * `fitCompact` against every single drop step `0..totalSteps` on synthetic fixtures.
 */
export function inspectCompactDropSteps(
  snapshot: ProjectGraphSnapshot,
  request: NormalizedRequest,
  lookup: LookupResult,
  retrieval: RetrievalResult,
  options: TaskContextOptions,
): CompactDropStepMeasurement[] {
  const prepared = prepareCompactContext(snapshot, request, lookup, retrieval, options);
  const results: CompactDropStepMeasurement[] = [];
  for (let step = 0; step <= prepared.actions.length; step += 1) {
    const sealed = sealCompact(materializeCompactAtStep(prepared, step));
    results.push({
      step,
      actionKind: step === 0 ? 'uncapped' : prepared.actions[step - 1]!.kind,
      serializedCharacters: sealed.text.length,
      utf8Bytes: Buffer.byteLength(sealed.text, 'utf8'),
      retainedNodes: sealed.envelope.retrieval.retained.nodes,
      retainedOperations: sealed.envelope.retrieval.retained.operations,
      retainedDiagnostics: sealed.envelope.retrieval.retained.diagnostics,
      retainedSnippets: sealed.envelope.snippets?.length ?? 0,
      operationDetailsTrimmed: sealed.envelope.uncertainty.includes('operation-details-trimmed'),
    });
  }
  return results;
}

function prepareCompactContext(
  snapshot: ProjectGraphSnapshot,
  request: NormalizedRequest,
  lookup: LookupResult,
  retrieval: RetrievalResult,
  options: TaskContextOptions,
): PreparedCompactContext {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const spanByNodeId = new Map((snapshot.symbolSpans ?? []).map((span) => [span.nodeId, span]));
  const seedIds = new Set(lookup.expandNodeIds);
  const ambiguousIds = new Set<string>();

  const rawNodes: {
    graph: GraphNode;
    role: CompactWorkingNode['role'];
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
      if (!graph || seedIds.has(graph.id) || ambiguousIds.has(graph.id)) continue;
      ambiguousIds.add(graph.id);
      rawNodes.push({ graph, role: 'ambiguous-match', distance: 0, rawProvenance: [] });
    }
  }
  for (const [id, records] of retrieval.provenance) {
    if (seedIds.has(id) || ambiguousIds.has(id)) continue;
    const graph = byId.get(id);
    if (!graph) continue;
    const distance = records.reduce(
      (min, item) => Math.min(min, item.distance),
      Number.POSITIVE_INFINITY,
    );
    rawNodes.push({ graph, role: 'retrieved', distance, rawProvenance: records });
  }

  // Assign short, deterministic, collision-safe refs sorted by canonical graph node id.
  const opRawNodes = rawNodes
    .filter((item) => item.graph.type === 'API_OPERATION')
    .sort((left, right) => left.graph.id.localeCompare(right.graph.id));
  const symbolRawNodes = rawNodes
    .filter((item) => item.graph.type !== 'API_OPERATION')
    .sort((left, right) => left.graph.id.localeCompare(right.graph.id));

  const refByNodeId = new Map<string, string>();
  opRawNodes.forEach((item, index) => {
    refByNodeId.set(item.graph.id, `o${index + 1}`);
  });
  symbolRawNodes.forEach((item, index) => {
    refByNodeId.set(item.graph.id, `s${index + 1}`);
  });

  const allNodeIds = new Set(rawNodes.map((item) => item.graph.id));
  const allFiles = new Set<string>();
  for (const item of rawNodes) {
    if (item.graph.filePath) allFiles.add(item.graph.filePath);
  }

  // Build diagnostic index once over the full uncapped scope.
  const diagIndex = buildDiagnosticIndex(
    snapshot,
    allFiles,
    allNodeIds,
    snapshot.symbolSpans,
    request.classifications,
    (text) => text,
  );

  const rawDistanceById = new Map(rawNodes.map((item) => [item.graph.id, item.distance]));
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

  // Collect all unique directed edges from retrieved provenance.
  const edgeMap = new Map<string, PreparedEdge>();
  for (const item of rawNodes) {
    for (const prov of item.rawProvenance) {
      for (const edge of prov.edges) {
        if (!allNodeIds.has(edge.source) || !allNodeIds.has(edge.target)) continue;
        const sourceRef = refByNodeId.get(edge.source);
        const targetRef = refByNodeId.get(edge.target);
        if (!sourceRef || !targetRef) continue;
        const key = `${edge.source}\0${edge.target}\0${edge.type}`;
        if (!edgeMap.has(key)) {
          edgeMap.set(key, {
            sourceId: edge.source,
            targetId: edge.target,
            sourceRef,
            targetRef,
            type: edge.type,
          });
        }
      }
    }
  }
  const allEdges = [...edgeMap.values()].sort(
    (left, right) =>
      compareRefs(left.sourceRef, right.sourceRef) ||
      compareRefs(left.targetRef, right.targetRef) ||
      left.type.localeCompare(right.type),
  );

  // Derive operation callsites from CONSUMES_API + CALLS edges in the retrieved subgraph.
  const callEnclosingByCallId = new Map<string, string>();
  const callIdsByOpId = new Map<string, Set<string>>();
  for (const edge of allEdges) {
    if (edge.type === 'CONSUMES_API') {
      const set = callIdsByOpId.get(edge.sourceId) ?? new Set<string>();
      set.add(edge.targetId);
      callIdsByOpId.set(edge.sourceId, set);
    } else if (edge.type === 'CALLS') {
      const src = byId.get(edge.sourceId);
      if (src?.type === 'API_CALL' && !callEnclosingByCallId.has(edge.sourceId)) {
        callEnclosingByCallId.set(edge.sourceId, edge.targetId);
      }
    }
  }

  // Also inspect direct snapshot edges for API_CALL -> enclosing if not walked in provenance.
  for (const edge of snapshot.edges) {
    if (edge.type === 'CONSUMES_API' && allNodeIds.has(edge.source) && allNodeIds.has(edge.target)) {
      const set = callIdsByOpId.get(edge.source) ?? new Set<string>();
      set.add(edge.target);
      callIdsByOpId.set(edge.source, set);
    } else if (
      edge.type === 'CALLS' &&
      allNodeIds.has(edge.source) &&
      allNodeIds.has(edge.target) &&
      byId.get(edge.source)?.type === 'API_CALL' &&
      !callEnclosingByCallId.has(edge.source)
    ) {
      callEnclosingByCallId.set(edge.source, edge.target);
    }
  }

  const contractByOpId = new Map<string, TaskOperationContract>();
  for (const contract of options.operations ?? []) {
    contractByOpId.set(`operation:${contract.method} ${contract.path}`, contract);
  }

  const operations: PreparedOperation[] = opRawNodes
    .map((item) => {
      const contract = contractByOpId.get(item.graph.id) ?? null;
      const parsed = parseOperationName(item.graph.name);
      const method = contract?.method ?? parsed.method;
      const opPath = contract?.path ?? parsed.path;
      const callIds = [...(callIdsByOpId.get(item.graph.id) ?? [])].sort((a, b) =>
        a.localeCompare(b),
      );
      const callsites: RawOperationCallsite[] = [];
      for (const callId of callIds) {
        const callNode = byId.get(callId);
        if (!callNode?.filePath || !callNode.location) continue;
        callsites.push({
          callNodeId: callId,
          viaNodeId: callEnclosingByCallId.get(callId) ?? null,
          file: redactContextPath(callNode.filePath),
          line: callNode.location.line,
          column: callNode.location.column,
        });
      }
      callsites.sort(
        (left, right) =>
          left.file.localeCompare(right.file) ||
          left.line - right.line ||
          left.column - right.column ||
          left.callNodeId.localeCompare(right.callNodeId),
      );
      return {
        ref: refByNodeId.get(item.graph.id)!,
        nodeId: item.graph.id,
        method,
        path: opPath,
        distance: item.distance,
        isSeed: item.role === 'seed',
        contract,
        callsites,
      };
    })
    .sort(
      (left, right) =>
        Number(right.isSeed) - Number(left.isSeed) ||
        left.distance - right.distance ||
        left.method.localeCompare(right.method) ||
        left.path.localeCompare(right.path),
    );

  // Build working symbol nodes (non-API_OPERATION) and assign adaptive priorities.
  const retrievedSymbolIds = new Set(
    symbolRawNodes.filter((item) => item.role === 'retrieved').map((item) => item.graph.id),
  );
  const contractAncestorIds = new Set<string>();
  for (const op of opRawNodes) {
    for (const prov of op.rawProvenance) {
      for (const id of prov.pathIds) {
        if (retrievedSymbolIds.has(id)) contractAncestorIds.add(id);
      }
    }
  }

  const symbolNodes: CompactWorkingNode[] = symbolRawNodes.map((item) => {
    const provenance = item.rawProvenance.map((prov) => {
      const lastEdge = prov.edges[prov.edges.length - 1];
      return {
        retrievedAncestors: prov.pathIds
          .slice(0, -1)
          .filter((id) => retrievedSymbolIds.has(id)),
        finalEdgeType: lastEdge ? lastEdge.type : null,
      };
    });
    const span = spanByNodeId.get(item.graph.id);
    const working: CompactWorkingNode = {
      ref: refByNodeId.get(item.graph.id)!,
      graph: item.graph,
      role: item.role,
      distance: item.distance,
      provenance,
      effectivePriority: 0,
    };
    if (item.graph.filePath !== undefined) {
      working.redactedFile = redactContextPath(item.graph.filePath);
    }
    if (span !== undefined) {
      working.span = span;
    }
    return working;
  });

  assignCompactSymbolPriorities(
    symbolNodes,
    contractAncestorIds,
    unresolvedOwnerIds,
    directProtectedOwnerIds,
  );

  // Precompute redacted in-scope analysis omissions.
  const allOmissions = snapshot.omissions
    .filter((item) => allFiles.has(item.file))
    .map((item) => {
      const value: ContextAnalysisOmission = {
        file: redactContextPath(item.file),
        line: item.line,
        column: item.column,
        reason: item.reason,
        detail: redactContextText(item.detail),
      };
      return {
        key: `${value.file}:${value.line}:${value.column}:${value.reason}:${value.detail}`,
        value,
      };
    })
    .sort(
      (left, right) =>
        left.value.file.localeCompare(right.value.file) ||
        left.value.line - right.value.line ||
        left.value.column - right.value.column ||
        left.value.reason.localeCompare(right.value.reason),
    );

  const snippetsResult = request.includeSnippets
    ? prepareCompactSnippets(symbolNodes, allEdges, diagIndex, options.sourceProvider)
    : null;

  // Build deterministic adaptive drop plan.
  const actions = buildCompactDropPlan(
    symbolNodes,
    operations,
    diagIndex,
    directProtectedDiagKeys,
    allOmissions,
    snippetsResult,
  );

  const resolvedSeeds: CompactResolvedSeed[] = lookup.resolved.map((seed) => ({
    kind: seed.kind,
    input: redactSeedInput(seed.kind, seed.input),
    ref: refByNodeId.get(seed.nodeId)!,
  }));

  const ambiguousSeeds: CompactAmbiguousSeed[] = lookup.ambiguous.map((seed) => ({
    kind: seed.kind,
    input: redactSeedInput(seed.kind, seed.input),
    name: seed.name,
    file: seed.file === null ? null : redactContextPath(seed.file),
    matches: seed.matches.map((match) => ({
      ref: refByNodeId.get(match.nodeId)!,
      nodeId: redactNodeId(match.nodeId),
      name:
        match.type === 'MODULE' ? redactContextPath(match.name) : redactContextText(match.name),
      type: match.type,
      file: match.filePath === null ? null : redactContextPath(match.filePath),
    })),
  }));

  const missingSeeds = lookup.missing.map((seed) => ({
    kind: seed.kind,
    input: redactSeedInput(seed.kind, seed.input),
    message: redactContextText(seed.message),
  }));

  return {
    request,
    snapshot,
    resolvedSeeds,
    ambiguousSeeds,
    missingSeeds,
    symbolNodes,
    operations,
    allEdges,
    totalReachableNodes: rawNodes.length,
    diagIndex,
    allOmissions,
    snippetsResult,
    refByNodeId,
    boundedByDepth: retrieval.boundedByDepth,
    unretrievedBeyondDepth: retrieval.unretrievedBeyondDepth,
    timing: options.timing ?? null,
    maxUtf8Bytes: options.maxUtf8Bytes,
    actions,
  };
}

/**
 * Priority tiers for compact non-operation symbol nodes (higher = retained longer):
 *   7: Seeds and ambiguous matches (never dropped)
 *   5: Contract-supporting behavioral ancestors & direct unresolved-local owners
 *   4: Distant unresolved-local owners (and their ancestors) & API_CALL nodes
 *      (API_CALL drops before API_OPERATION contracts because callsites are preserved on operations)
 *   3: Direct/behavioral hooks, functions, and non-RENDERS components
 *   2: Non-leaf RENDERS components
 *   1: MODULE / TEST container nodes
 *   0: Leaf presentational RENDERS components
 */
function assignCompactSymbolPriorities(
  nodes: CompactWorkingNode[],
  contractAncestorIds: ReadonlySet<string>,
  unresolvedOwnerIds: ReadonlySet<string>,
  directProtectedOwnerIds: ReadonlySet<string>,
): void {
  const byId = new Map(nodes.map((node) => [node.graph.id, node]));
  const hasRetrievedChild = new Set<string>();
  for (const node of nodes) {
    if (node.role !== 'retrieved') continue;
    for (const prov of node.provenance) {
      for (const anc of prov.retrievedAncestors) hasRetrievedChild.add(anc);
    }
  }

  for (const node of nodes) {
    if (node.role !== 'retrieved') {
      node.effectivePriority = 7;
      continue;
    }
    const type = node.graph.type;
    if (type === 'DTO') {
      node.effectivePriority = 5;
    } else if (type === 'API_CALL') {
      // API contracts & callsites live first-class on `operations`, so API_CALL symbol nodes
      // can shed cleanly before operations under tight budgets.
      node.effectivePriority = 4;
    } else if (contractAncestorIds.has(node.graph.id) || directProtectedOwnerIds.has(node.graph.id)) {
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

  // Propagate support priorities bottom-up along retrieved provenance.
  const byDistDesc = nodes
    .filter((node) => node.role === 'retrieved')
    .sort((left, right) => right.distance - left.distance || left.graph.id.localeCompare(right.graph.id));

  for (const node of byDistDesc) {
    if (node.effectivePriority <= 0) continue;
    for (const prov of node.provenance) {
      for (const ancId of prov.retrievedAncestors) {
        const ancestor = byId.get(ancId);
        if (ancestor && ancestor.role === 'retrieved' && node.effectivePriority > ancestor.effectivePriority) {
          ancestor.effectivePriority = node.effectivePriority;
        }
      }
    }
  }
}

function buildCompactDropPlan(
  symbolNodes: readonly CompactWorkingNode[],
  operations: readonly PreparedOperation[],
  diagIndex: DiagnosticIndex,
  directProtectedDiagKeys: ReadonlySet<string>,
  allOmissions: readonly { key: string; value: ContextAnalysisOmission }[],
  snippetsResult: PreparedSnippetsResult | null,
): CompactDropAction[] {
  const distById = new Map(symbolNodes.map((node) => [node.graph.id, node.distance]));
  const actions: CompactDropAction[] = [];

  const sortDropFirstNodes = (items: readonly CompactWorkingNode[]): CompactWorkingNode[] =>
    [...items].sort(
      (left, right) =>
        left.effectivePriority - right.effectivePriority ||
        right.distance - left.distance ||
        TYPE_RANK[right.graph.type] - TYPE_RANK[left.graph.type] ||
        right.graph.id.localeCompare(left.graph.id),
    );

  const sortDropFirstDiags = (
    items: readonly DiagnosticIndex['fullPrepared'][number][],
  ): DiagnosticIndex['fullPrepared'][number][] =>
    [...items].sort((left, right) => {
      const leftDist = left.value.ownerNodeId ? (distById.get(left.value.ownerNodeId) ?? 0) : 0;
      const rightDist = right.value.ownerNodeId ? (distById.get(right.value.ownerNodeId) ?? 0) : 0;
      return (
        rightDist - leftDist ||
        right.value.file.localeCompare(left.value.file) ||
        right.value.line - left.value.line ||
        right.value.column - left.value.column ||
        right.value.detail.localeCompare(left.value.detail)
      );
    });

  // Snippets arrive sorted highest-priority first; reversing drops lowest-priority first within each tier.
  const allSnippetsDropFirst = snippetsResult ? [...snippetsResult.snippets].reverse() : [];
  const lowPrioritySnippets = allSnippetsDropFirst.filter((s) => s.priority <= 55);
  const midPrioritySnippets = allSnippetsDropFirst.filter((s) => s.priority > 55 && s.priority < 75);
  const secondaryHighSnippets = allSnippetsDropFirst.filter(
    (s) => s.priority >= 75 && s.priority < 90,
  );
  const coreApiSnippets = allSnippetsDropFirst.filter((s) => s.priority >= 90);

  const retrievedSymbols = symbolNodes.filter((node) => node.role === 'retrieved');

  // Phase 1: low-signal (non-unresolved-local) diagnostics.
  const nonUnresolvedDiags = [...diagIndex.fullPrepared]
    .filter((item) => item.value.classification !== 'unresolved-local')
    .reverse();
  for (const diag of nonUnresolvedDiags) actions.push({ kind: 'diagnostic', key: diag.key });

  // Phase 2: analysis omissions.
  for (let i = allOmissions.length - 1; i >= 0; i -= 1) {
    actions.push({ kind: 'omission', key: allOmissions[i]!.key });
  }

  // Phase 3a: peripheral low-priority snippets (UI leaves, distant utilities).
  for (const snippet of lowPrioritySnippets) actions.push({ kind: 'snippet', key: snippet.key });

  // Phase 3b: mid-priority snippets (secondary enclosed callbacks, diagnostic owner snippets).
  for (const snippet of midPrioritySnippets) actions.push({ kind: 'snippet', key: snippet.key });

  // Phase 4: peripheral structural symbols (leaf RENDERS, MODULE/TEST, non-leaf RENDERS).
  // Actionable Tier 1–3 snippets are preserved ahead of peripheral structural metadata.
  for (const node of sortDropFirstNodes(retrievedSymbols.filter((n) => n.effectivePriority <= 2))) {
    actions.push({ kind: 'node', id: node.graph.id });
  }

  // Phase 5: file-owned unresolved-local diagnostics.
  const fileUnresolved = [...diagIndex.fullPrepared]
    .filter(
      (item) => item.value.classification === 'unresolved-local' && item.value.ownership === 'file',
    )
    .reverse();
  for (const diag of fileUnresolved) actions.push({ kind: 'diagnostic', key: diag.key });

  // Phase 6: secondary high-priority snippets (direct helpers, small seeds, transitive payload helpers).
  for (const snippet of secondaryHighSnippets) actions.push({ kind: 'snippet', key: snippet.key });

  // Phase 7: distant behavioral symbols (d >= 2, priority === 3).
  for (const node of sortDropFirstNodes(
    retrievedSymbols.filter((n) => n.effectivePriority === 3 && n.distance >= 2),
  )) {
    actions.push({ kind: 'node', id: node.graph.id });
  }

  // Phase 8: non-direct symbol-owned unresolved-local diagnostics.
  const nonDirectSymbolUnresolved = sortDropFirstDiags(
    diagIndex.fullPrepared.filter(
      (item) =>
        item.value.classification === 'unresolved-local' &&
        item.value.ownership === 'symbol' &&
        !directProtectedDiagKeys.has(item.key),
    ),
  );
  for (const diag of nonDirectSymbolUnresolved) actions.push({ kind: 'diagnostic', key: diag.key });

  // Phase 9: core API snippets (API call enclosing functions, mutation handlers, direct payload builders).
  for (const snippet of coreApiSnippets) actions.push({ kind: 'snippet', key: snippet.key });

  // Phase 10: direct non-contract behavioral symbols (d <= 1, priority === 3).
  for (const node of sortDropFirstNodes(
    retrievedSymbols.filter((n) => n.effectivePriority === 3 && n.distance <= 1),
  )) {
    actions.push({ kind: 'node', id: node.graph.id });
  }

  // Phase 8: API_CALL symbol nodes & distant unresolved owners (priority === 4).
  // Operations still preserve callsite file:line:column even when API_CALL nodes are dropped.
  for (const node of sortDropFirstNodes(retrievedSymbols.filter((n) => n.effectivePriority === 4))) {
    actions.push({ kind: 'node', id: node.graph.id });
  }

  // Phase 9: direct protected unresolved-local diagnostics.
  const directProtectedDiags = sortDropFirstDiags(
    diagIndex.fullPrepared.filter((item) => directProtectedDiagKeys.has(item.key)),
  );
  for (const diag of directProtectedDiags) actions.push({ kind: 'diagnostic', key: diag.key });

  // Phase 10: contract-supporting wrapper/ancestor symbols (priority === 5).
  for (const node of sortDropFirstNodes(retrievedSymbols.filter((n) => n.effectivePriority === 5))) {
    actions.push({ kind: 'node', id: node.graph.id });
  }

  // Phase 10.5 (tight budget): shed optional operation detail fields (opId, params)
  // before dropping any whole API operation.
  const opsByDropOrder = [...operations].sort(
    (left, right) =>
      Number(left.isSeed) - Number(right.isSeed) ||
      right.distance - left.distance ||
      right.method.localeCompare(left.method) ||
      right.path.localeCompare(left.path),
  );
  for (const op of opsByDropOrder) {
    if (op.contract && (op.contract.operationId || op.contract.parameters.length > 0)) {
      actions.push({ kind: 'trim-op-details', nodeId: op.nodeId });
    }
  }

  // Phase 11 (extreme budget only): non-seed API operations (farthest / reverse order first).
  // Seed operations are never dropped so seed references never dangle.
  const nonSeedOps = opsByDropOrder.filter((op) => !op.isSeed);
  for (const op of nonSeedOps) {
    actions.push({ kind: 'operation', nodeId: op.nodeId });
  }

  return actions;
}

const EXACT_SCAN_STEP_THRESHOLD = 96;

function fitCompact(prepared: PreparedCompactContext): CompactTaskContextEnvelope {
  const uncapped = sealCompact(materializeCompactAtStep(prepared, 0));
  if (overLimit(uncapped.text, prepared) === null) {
    return uncapped.envelope;
  }

  const totalSteps = prepared.actions.length;
  if (totalSteps === 0) {
    throw new TaskContextError(minimumEnvelopeMessage(uncapped.text, prepared));
  }

  // Partition at the first `trim-op-details` action (where adding `"operation-details-trimmed"`
  // can introduce a one-time positive size bump). Because any step in `[1, firstTrimStep - 1]`
  // retains strictly more information than any step in `[firstTrimStep, totalSteps]`, checking
  // segment A first guarantees we neither miss an earlier fitting step nor falsely throw when
  // `firstTrimStep === totalSteps` causes `step(totalSteps)` to exceed the budget while
  // `step(totalSteps - 1)` fits.
  const firstTrimIdx = prepared.actions.findIndex((action) => action.kind === 'trim-op-details');
  const firstTrimStep = firstTrimIdx >= 0 ? firstTrimIdx + 1 : null;

  if (firstTrimStep !== null && firstTrimStep > 1) {
    const preTrimEnd = sealCompact(materializeCompactAtStep(prepared, firstTrimStep - 1));
    if (overLimit(preTrimEnd.text, prepared) === null) {
      return searchFittingStep(prepared, 1, firstTrimStep - 1, preTrimEnd);
    }
  }

  const minCandidate = sealCompact(materializeCompactAtStep(prepared, totalSteps));
  if (overLimit(minCandidate.text, prepared) !== null) {
    throw new TaskContextError(minimumEnvelopeMessage(minCandidate.text, prepared));
  }

  const startStep = firstTrimStep !== null && firstTrimStep > 1 ? firstTrimStep : 1;
  return searchFittingStep(prepared, startStep, totalSteps, minCandidate);
}

function searchFittingStep(
  prepared: PreparedCompactContext,
  rangeStart: number,
  rangeEnd: number,
  endCandidate: { envelope: CompactTaskContextEnvelope; text: string },
): CompactTaskContextEnvelope {
  if (rangeStart >= rangeEnd) {
    return endCandidate.envelope;
  }

  // Exact linear scan for modest segments eliminates any sensitivity to tiny local bumps.
  if (rangeEnd - rangeStart + 1 <= EXACT_SCAN_STEP_THRESHOLD) {
    for (let step = rangeStart; step < rangeEnd; step += 1) {
      const candidate = sealCompact(materializeCompactAtStep(prepared, step));
      if (overLimit(candidate.text, prepared) === null) {
        return candidate.envelope;
      }
    }
    return endCandidate.envelope;
  }

  // Binary search across large monotonic segments, followed by a local backward probe.
  let lo = rangeStart;
  let hi = rangeEnd;
  let bestStep = rangeEnd;
  let best = endCandidate;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const candidate = sealCompact(materializeCompactAtStep(prepared, mid));
    if (overLimit(candidate.text, prepared) === null) {
      hi = mid;
      bestStep = mid;
      best = candidate;
    } else {
      lo = mid + 1;
    }
  }

  // Walk backward across a bounded safety window in case of any subtle local bump
  // (e.g. file-table ref-count transition or counter digit rollover).
  const probeFloor = Math.max(rangeStart, bestStep - 8);
  for (let step = bestStep - 1; step >= probeFloor; step -= 1) {
    const candidate = sealCompact(materializeCompactAtStep(prepared, step));
    if (overLimit(candidate.text, prepared) === null) {
      best = candidate;
    }
  }

  return best.envelope;
}

function materializeCompactAtStep(
  prepared: PreparedCompactContext,
  step: number,
): CompactTaskContextEnvelope {
  const droppedDiagnostics = new Set<string>();
  const droppedOmissions = new Set<string>();
  const droppedSnippets = new Set<string>();
  const droppedNodeIds = new Set<string>();
  const trimmedOpDetailIds = new Set<string>();
  const droppedOperationIds = new Set<string>();

  for (let i = 0; i < step; i += 1) {
    const action = prepared.actions[i]!;
    if (action.kind === 'diagnostic') droppedDiagnostics.add(action.key);
    else if (action.kind === 'omission') droppedOmissions.add(action.key);
    else if (action.kind === 'snippet') droppedSnippets.add(action.key);
    else if (action.kind === 'node') droppedNodeIds.add(action.id);
    else if (action.kind === 'trim-op-details') trimmedOpDetailIds.add(action.nodeId);
    else droppedOperationIds.add(action.nodeId);
  }

  const keptSymbolNodes: CompactWorkingNode[] = [];
  const keptNodeIds = new Set<string>();
  const keptRefs = new Set<string>();
  const keptRawFiles = new Set<string>();

  for (const node of prepared.symbolNodes) {
    if (droppedNodeIds.has(node.graph.id)) continue;
    keptSymbolNodes.push(node);
    keptNodeIds.add(node.graph.id);
    keptRefs.add(node.ref);
    if (node.graph.filePath) keptRawFiles.add(node.graph.filePath);
  }

  const keptOperations: PreparedOperation[] = [];
  for (const op of prepared.operations) {
    if (droppedOperationIds.has(op.nodeId)) continue;
    keptOperations.push(op);
    keptNodeIds.add(op.nodeId);
    keptRefs.add(op.ref);
  }

  const keptPreparedSnippets = prepared.snippetsResult
    ? prepared.snippetsResult.snippets.filter((item) => !droppedSnippets.has(item.key))
    : [];

  // Materialize scoped diagnostics first so we know which files are referenced across sections.
  const preparedDiags = materializeIndexedDiagnostics(
    prepared.diagIndex,
    keptRawFiles,
    keptNodeIds,
    droppedDiagnostics,
    (text) => text,
  );

  // Group kept symbol nodes by redacted file path.
  const symbolsByFile = new Map<string, CompactSymbolTuple[]>();
  const unfiled: CompactSymbolTuple[] = [];

  const sortedKeptSymbols = [...keptSymbolNodes].sort(
    (left, right) =>
      (left.redactedFile ?? '').localeCompare(right.redactedFile ?? '') ||
      (left.span?.line ?? left.graph.location?.line ?? 0) -
        (right.span?.line ?? right.graph.location?.line ?? 0) ||
      (left.span?.column ?? left.graph.location?.column ?? 0) -
        (right.span?.column ?? right.graph.location?.column ?? 0) ||
      compareRefs(left.ref, right.ref),
  );

  for (const node of sortedKeptSymbols) {
    const symbol = buildCompactSymbolTuple(node);
    if (node.redactedFile !== undefined) {
      const list = symbolsByFile.get(node.redactedFile);
      if (list) list.push(symbol);
      else symbolsByFile.set(node.redactedFile, [symbol]);
    } else {
      unfiled.push(symbol);
    }
  }

  // Keep a file table entry (`syms: []`) when a file with 0 retained symbols is still referenced
  // >= 2 times by callsites, diagnostics, or snippets; this keeps size strictly monotonic and smaller.
  const externalFileRefCounts = new Map<string, number>();
  const bumpFileRef = (redactedPath: string) => {
    externalFileRefCounts.set(redactedPath, (externalFileRefCounts.get(redactedPath) ?? 0) + 1);
  };
  for (const op of keptOperations) {
    for (const cs of op.callsites) bumpFileRef(cs.file);
  }
  for (const diag of preparedDiags) bumpFileRef(redactContextPath(diag.value.file));
  for (const snip of keptPreparedSnippets) bumpFileRef(snip.redactedFile);
  for (const [filePath, count] of externalFileRefCounts) {
    if (count >= 2 && !symbolsByFile.has(filePath)) {
      symbolsByFile.set(filePath, []);
    }
  }

  const fileRefByPath = new Map<string, string>();
  const files: CompactFileGroup[] = [...symbolsByFile.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([filePath, syms], idx) => {
      const f = `f${idx + 1}`;
      fileRefByPath.set(filePath, f);
      return { f, path: filePath, syms };
    });

  const resolveFileField = (redactedPath: string): string => {
    const ref = fileRefByPath.get(redactedPath);
    if (ref) return ref;
    // Prevent a literal path like "f1" from colliding with file ref syntax when ungrouped.
    return /^f[1-9]\d*$/.test(redactedPath) ? `./${redactedPath}` : redactedPath;
  };

  // Materialize first-class API operations with zero dangling file / callRef / viaRef.
  const operations: CompactOperation[] = keptOperations.map((op) => {
    const callsites: CompactCallsiteTuple[] = op.callsites.map((cs) => [
      resolveFileField(cs.file),
      `${cs.line}:${cs.column}`,
      keptNodeIds.has(cs.callNodeId) ? prepared.refByNodeId.get(cs.callNodeId)! : null,
      cs.viaNodeId && keptNodeIds.has(cs.viaNodeId)
        ? prepared.refByNodeId.get(cs.viaNodeId)!
        : null,
    ]);
    const entry: CompactOperation = {
      ref: op.ref,
      method: op.method,
      path: op.path,
      d: op.distance,
      callsites,
    };
    const canonicalOpId = `operation:${op.method} ${op.path}`;
    if (op.nodeId !== canonicalOpId) {
      entry.nodeId = op.nodeId;
    }
    if (op.contract) {
      const trimDetails = trimmedOpDetailIds.has(op.nodeId);
      if (!trimDetails && op.contract.operationId) {
        entry.opId = redactContextText(op.contract.operationId);
      }
      if (!trimDetails && op.contract.parameters.length > 0) {
        entry.params = op.contract.parameters.map(
          (param) =>
            `${param.name}:${param.in}${param.required ? '*' : ''}(${param.schemaKind})`,
        );
      }
      if (op.contract.requestBodyRequired !== null) {
        entry.bodyReq = op.contract.requestBodyRequired;
      }
      if (op.contract.responseStatuses.length > 0) {
        entry.statuses = [...op.contract.responseStatuses];
      }
    }
    return entry;
  });

  // Retain only edges whose both endpoints remain in the envelope, grouped by relation -> target -> sources[].
  const edges: CompactEdgesByRelation = {};
  let retainedEdgeCount = 0;
  for (const edge of prepared.allEdges) {
    if (!keptRefs.has(edge.sourceRef) || !keptRefs.has(edge.targetRef)) continue;
    let byTarget = edges[edge.type];
    if (!byTarget) {
      byTarget = {};
      edges[edge.type] = byTarget;
    }
    let sources = byTarget[edge.targetRef];
    if (!sources) {
      sources = [];
      byTarget[edge.targetRef] = sources;
    }
    sources.push(edge.sourceRef);
    retainedEdgeCount += 1;
  }

  // Canonicalize edge map key order (relation, targetRef, sourceRef) deterministically.
  const orderedEdges: CompactEdgesByRelation = {};
  const edgeTypes = (Object.keys(edges) as EdgeType[]).sort();
  for (const edgeType of edgeTypes) {
    const rawMap = edges[edgeType]!;
    const sortedTargets = Object.keys(rawMap).sort(compareRefs);
    const orderedMap: Record<string, string[]> = {};
    for (const targetRef of sortedTargets) {
      orderedMap[targetRef] = [...rawMap[targetRef]!].sort(compareRefs);
    }
    orderedEdges[edgeType] = orderedMap;
  }

  // Materialize scoped diagnostics with zero dangling ownerRef, grouped losslessly by
  // (source, file, classification, reason, detail) so repeated occurrences share one header.
  const diagGroups = new Map<
    string,
    {
      source: (typeof preparedDiags)[number]['value']['source'];
      fileField: string;
      classification: DiagnosticClassification | 'unclassified';
      reason: string;
      detail: string;
      sites: string[];
    }
  >();
  for (const item of preparedDiags) {
    const ownerRef =
      item.value.ownerNodeId && keptNodeIds.has(item.value.ownerNodeId)
        ? (prepared.refByNodeId.get(item.value.ownerNodeId) ?? null)
        : null;
    const redactedFile = redactContextPath(item.value.file);
    const fileField = resolveFileField(redactedFile);
    const classification = item.value.classification ?? 'unclassified';
    const groupKey = `${item.value.source}\0${fileField}\0${classification}\0${item.value.reason}\0${item.value.detail}`;
    const site = ownerRef
      ? `${item.value.line}:${item.value.column}@${ownerRef}`
      : `${item.value.line}:${item.value.column}`;
    const existing = diagGroups.get(groupKey);
    if (existing) {
      existing.sites.push(site);
    } else {
      diagGroups.set(groupKey, {
        source: item.value.source,
        fileField,
        classification,
        reason: item.value.reason,
        detail: item.value.detail,
        sites: [site],
      });
    }
  }
  const diagnostics: CompactDiagnosticGroup[] = [...diagGroups.values()].map((group) =>
    group.source === 'structure'
      ? [group.fileField, group.classification, group.reason, group.detail, group.sites]
      : [
          group.fileField,
          group.classification,
          group.reason,
          group.detail,
          group.sites,
          group.source,
        ],
  );

  // Materialize source snippets deterministically sorted by (file, startLine, endLine, sym).
  let snippets: CompactSourceSnippet[] | undefined;
  let snippetSummary: CompactSnippetSummary | undefined;
  let omittedSnippetsByBudget = 0;
  let anySnippetRedacted = false;
  let anySnippetPartial = false;

  if (prepared.snippetsResult) {
    const sortedKeptSnippets = [...keptPreparedSnippets].sort(
      (left, right) =>
        left.redactedFile.localeCompare(right.redactedFile) ||
        left.startLine - right.startLine ||
        left.endLine - right.endLine ||
        (left.symRef ?? '').localeCompare(right.symRef ?? ''),
    );
    snippets = sortedKeptSnippets.map((item) => {
      const sym = item.symRef && keptRefs.has(item.symRef) ? item.symRef : null;
      if (item.redacted) anySnippetRedacted = true;
      if (item.status !== 'complete') anySnippetPartial = true;
      const entry: CompactSourceSnippet = {
        f: resolveFileField(item.redactedFile),
        sym,
        lines: [item.startLine, item.endLine],
        status: item.status,
        code: item.code,
      };
      if (item.redacted) entry.redacted = true;
      return entry;
    });
    omittedSnippetsByBudget = Math.max(
      0,
      prepared.snippetsResult.snippets.length - snippets.length,
    );
    const redactedCount = snippets.filter((s) => s.redacted === true).length;
    snippetSummary = {
      requested: true,
      candidates: prepared.snippetsResult.totalCandidates,
      retained: snippets.length,
      omittedByBudget: omittedSnippetsByBudget,
      omittedByOverlap: prepared.snippetsResult.omittedByOverlap,
      unavailable: prepared.snippetsResult.unavailable,
      stale: prepared.snippetsResult.stale,
      rejected: prepared.snippetsResult.rejected,
      redacted: redactedCount,
    };
    if (prepared.snippetsResult.issues.length > 0) {
      snippetSummary.issues = prepared.snippetsResult.issues.map((issue) => ({
        ...issue,
        file: issue.file === '*' ? '*' : resolveFileField(issue.file),
      }));
    }
  }

  const analysisOmissions: ContextAnalysisOmission[] = [];
  for (const item of prepared.allOmissions) {
    if (!droppedOmissions.has(item.key)) {
      const fileRef = fileRefByPath.get(item.value.file);
      if (fileRef) {
        analysisOmissions.push({ ...item.value, file: fileRef });
      }
    }
  }

  const retainedNodesCount = keptSymbolNodes.length + keptOperations.length;
  const retainedDiagnosticsCount = preparedDiags.length;
  const omittedNodes = Math.max(0, prepared.totalReachableNodes - retainedNodesCount);
  const omittedOperations = Math.max(0, prepared.operations.length - operations.length);
  const omittedEdges = Math.max(0, prepared.allEdges.length - retainedEdgeCount);
  const omittedDiagnostics = Math.max(
    0,
    prepared.diagIndex.fullPrepared.length - retainedDiagnosticsCount,
  );
  const omittedOmissions = Math.max(0, prepared.allOmissions.length - analysisOmissions.length);
  const trimmedAnyOpDetails = trimmedOpDetailIds.size > 0;
  const budgetTruncated =
    omittedNodes > 0 ||
    omittedOperations > 0 ||
    omittedEdges > 0 ||
    omittedDiagnostics > 0 ||
    omittedOmissions > 0 ||
    omittedSnippetsByBudget > 0 ||
    trimmedAnyOpDetails;

  const uncertainty: string[] = [
    'static-reachability-only',
    'description-not-used-for-retrieval',
  ];
  if (prepared.request.relation === 'semantic') uncertainty.push('semantic-excludes-imports');
  if (prepared.boundedByDepth) uncertainty.push('bounded-by-depth');
  if (budgetTruncated) uncertainty.push('budget-truncated');
  if (trimmedAnyOpDetails) uncertainty.push('operation-details-trimmed');
  if (prepared.ambiguousSeeds.length > 0) uncertainty.push('ambiguous-seeds-not-expanded');
  if (prepared.missingSeeds.length > 0) uncertainty.push('missing-seeds-present');
  if (!prepared.diagIndex.symbolSpansAvailable) uncertainty.push('symbol-spans-unavailable');
  if (prepared.snippetsResult) {
    uncertainty.push('source-snippets-untrusted-data');
    if (anySnippetRedacted) uncertainty.push('source-snippets-redacted');
    if (anySnippetPartial) uncertainty.push('source-snippets-partial');
    if (prepared.snippetsResult.stale > 0) uncertainty.push('source-snippets-stale');
    if (prepared.snippetsResult.rejected > 0) uncertainty.push('source-snippets-rejected');
    if (prepared.snippetsResult.unavailable > 0) uncertainty.push('source-snippets-unavailable');
  }

  const query: CompactTaskContextEnvelope['query'] = {
    direction: prepared.request.direction,
    relation: prepared.request.relation,
    maxDepth: prepared.request.maxDepth,
  };
  if (prepared.request.edgeType !== undefined) {
    query.edgeType = prepared.request.edgeType;
  }
  if (prepared.request.includeSnippets) {
    query.includeSnippets = true;
  }

  const retainedCounts: CompactTaskContextEnvelope['retrieval']['retained'] = {
    nodes: retainedNodesCount,
    operations: operations.length,
    edges: retainedEdgeCount,
    diagnostics: retainedDiagnosticsCount,
  };
  const omittedCounts: CompactTaskContextEnvelope['retrieval']['omittedByBudget'] = {
    nodes: omittedNodes,
    operations: omittedOperations,
    edges: omittedEdges,
    diagnostics: omittedDiagnostics,
    analysisOmissions: omittedOmissions,
  };
  if (snippets !== undefined) {
    retainedCounts.snippets = snippets.length;
    omittedCounts.snippets = omittedSnippetsByBudget;
  }

  const envelope: CompactTaskContextEnvelope = {
    ok: true,
    format: 'compact',
    compactVersion: COMPACT_CONTEXT_VERSION,
    graphSchemaVersion: prepared.snapshot.schemaVersion,
    description: prepared.request.description,
    descriptionUsedForRetrieval: false,
    query,
    edgeDirection: COMPACT_EDGE_DIRECTION,
    seeds: {
      resolved: prepared.resolvedSeeds,
      ambiguous: prepared.ambiguousSeeds,
      missing: prepared.missingSeeds,
    },
    operations,
    files,
    edges: orderedEdges,
    diagnostics,
    retrieval: {
      boundedByDepth: prepared.boundedByDepth,
      unretrievedBeyondDepth: prepared.unretrievedBeyondDepth,
      budgetTruncated,
      characterBudget: prepared.request.characterBudget,
      serializedCharacters: 0,
      retained: retainedCounts,
      omittedByBudget: omittedCounts,
      diagnosticsSummary: {
        global: prepared.snapshot.diagnostics.length,
        taskScoped: prepared.diagIndex.inScope.length,
        excludedByClassification: prepared.diagIndex.excludedByClassification,
        symbolSpansAvailable: prepared.diagIndex.symbolSpansAvailable,
      },
    },
    uncertainty,
  };

  if (snippets !== undefined) envelope.snippets = snippets;
  if (snippetSummary !== undefined) envelope.snippetSummary = snippetSummary;
  if (prepared.timing !== null) envelope.timing = prepared.timing;
  if (unfiled.length > 0) envelope.unfiled = unfiled;
  if (analysisOmissions.length > 0) envelope.analysisOmissions = analysisOmissions;

  return envelope;
}

function buildCompactSymbolTuple(node: CompactWorkingNode): CompactSymbolTuple {
  const kind = COMPACT_SYMBOL_KINDS[node.graph.type];
  const displayName =
    node.graph.type === 'MODULE'
      ? redactContextPath(node.graph.name)
      : redactContextText(node.graph.name);
  const loc = node.span
    ? `${node.span.line}:${node.span.column}-${node.span.endLine}:${node.span.endColumn}`
    : node.graph.location
      ? `${node.graph.location.line}:${node.graph.location.column}`
      : null;

  if (isStandardReconstructibleId(node)) {
    return [node.ref, displayName, kind, node.distance, loc];
  }

  // For standard API_CALL nodes (`call:${file}:${line}:${col}:${opKey}:${client}:${conf}:${srcMethod}:${srcPath}`),
  // omit repeated file/line/col and (when identical to `name`) repeated method/path so the exact canonical ID
  // reconstructs losslessly in `reconstructCompactNodeId`.
  if (
    node.graph.type === 'API_CALL' &&
    node.graph.filePath &&
    node.redactedFile === node.graph.filePath &&
    node.graph.location
  ) {
    const prefix = `call:${node.graph.filePath}:${node.graph.location.line}:${node.graph.location.column}:`;
    if (node.graph.id.startsWith(prefix)) {
      const rest = redactContextText(node.graph.id.slice(prefix.length));
      const parts = /^([^:]+):([^:]+):([^:]+):([^:]+):(.*)$/.exec(rest);
      if (parts) {
        const [, opKey, client, conf, srcMethod, srcPath] = parts;
        const srcKey = `${srcMethod} ${srcPath}`;
        if (opKey === displayName && srcKey === displayName) {
          return [node.ref, displayName, kind, node.distance, loc, `:=:${client}:${conf}`];
        }
        if (srcKey === displayName) {
          return [
            node.ref,
            displayName,
            kind,
            node.distance,
            loc,
            `:${opKey}:${client}:${conf}:=`,
          ];
        }
      }
      return [node.ref, displayName, kind, node.distance, loc, `:${rest}`];
    }
  }

  return [node.ref, displayName, kind, node.distance, loc, redactNodeId(node.graph.id)];
}

function redactSeedInput(kind: string, input: string): string {
  if (kind === 'file') return redactContextPath(input);
  if (kind === 'symbol') {
    const atIdx = input.indexOf(' @ ');
    if (atIdx !== -1) {
      const sym = redactContextText(input.slice(0, atIdx));
      const file = redactContextPath(input.slice(atIdx + 3));
      return `${sym} @ ${file}`;
    }
  }
  return redactContextText(input);
}

/**
 * Standard structure node IDs follow `{kind}:{file}:{line}:{column}:{name}` (or `module:{file}`)
 * and can be reconstructed losslessly from `(type, file, loc, name)` without repeating the file path.
 * Non-standard or synthetic IDs (and `API_CALL` / `DTO` / `TEST` nodes) retain an explicit `id`.
 */
function isStandardReconstructibleId(node: CompactWorkingNode): boolean {
  const file = node.graph.filePath;
  if (!file || node.redactedFile !== file) return false;
  if (node.graph.type === 'MODULE') {
    return node.graph.id === `module:${file}`;
  }
  const line = node.span?.line ?? node.graph.location?.line;
  const col = node.span?.column ?? node.graph.location?.column;
  if (line === undefined || col === undefined) return false;
  const prefix =
    node.graph.type === 'FUNCTION'
      ? 'function'
      : node.graph.type === 'REACT_HOOK'
        ? 'hook'
        : node.graph.type === 'REACT_COMPONENT'
          ? 'component'
          : null;
  if (!prefix) return false;
  return node.graph.id === `${prefix}:${file}:${line}:${col}:${node.graph.name}`;
}

function redactNodeId(nodeId: string): string {
  const colonIdx = nodeId.indexOf(':');
  if (colonIdx > 0) {
    const prefix = nodeId.slice(0, colonIdx);
    const rest = nodeId.slice(colonIdx + 1);
    const firstSep = rest.indexOf(':');
    if (
      (prefix === 'component' ||
        prefix === 'function' ||
        prefix === 'hook' ||
        prefix === 'call' ||
        prefix === 'module') &&
      rest.length > 0
    ) {
      const candidatePath = prefix === 'module' ? rest : firstSep > 0 ? rest.slice(0, firstSep) : rest;
      const redacted = redactContextPath(candidatePath);
      if (redacted !== candidatePath) {
        return prefix === 'module'
          ? `${prefix}:${redacted}`
          : firstSep > 0
            ? `${prefix}:${redacted}${rest.slice(firstSep)}`
            : `${prefix}:${redacted}`;
      }
    }
  }
  return redactContextText(nodeId);
}

function parseOperationName(name: string): { method: string; path: string } {
  const idx = name.indexOf(' ');
  if (idx <= 0) return { method: 'UNKNOWN', path: name };
  return { method: name.slice(0, idx).trim(), path: name.slice(idx + 1).trim() };
}

function compareRefs(left: string, right: string): number {
  const leftPrefix = left[0] ?? '';
  const rightPrefix = right[0] ?? '';
  if (leftPrefix !== rightPrefix) return leftPrefix.localeCompare(rightPrefix);
  const leftNum = Number(left.slice(1));
  const rightNum = Number(right.slice(1));
  if (!Number.isNaN(leftNum) && !Number.isNaN(rightNum)) return leftNum - rightNum;
  return left.localeCompare(right);
}

function overLimit(text: string, prepared: PreparedCompactContext): 'characters' | 'bytes' | null {
  if (text.length > prepared.request.characterBudget) return 'characters';
  if (
    prepared.maxUtf8Bytes !== undefined &&
    Buffer.byteLength(text, 'utf8') > prepared.maxUtf8Bytes
  ) {
    return 'bytes';
  }
  return null;
}

function minimumEnvelopeMessage(text: string, prepared: PreparedCompactContext): string {
  const reason = overLimit(text, prepared);
  if (reason === 'bytes' && prepared.maxUtf8Bytes !== undefined) {
    return `UTF-8 response limit of ${prepared.maxUtf8Bytes} bytes cannot hold the minimum compact context envelope (${Buffer.byteLength(text, 'utf8')} bytes).`;
  }
  return `characterBudget of ${prepared.request.characterBudget} cannot hold the minimum compact context envelope (${text.length} characters).`;
}

function sealCompact(
  envelope: CompactTaskContextEnvelope,
): { envelope: CompactTaskContextEnvelope; text: string } {
  const next: CompactTaskContextEnvelope = {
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
