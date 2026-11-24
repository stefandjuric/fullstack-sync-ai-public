import {
  type DiagnosticClassification,
  type GraphNode,
  type ProjectGraphSnapshot,
  type SymbolSpan,
} from '@fssync/core';
import { scopeDiagnostics } from './diagnostics.js';
import { TaskContextError } from './errors.js';
import { lookupSeeds } from './lookup.js';
import { redactContextText } from './redact.js';
import { retrieveContext } from './retrieve.js';
import {
  CONTEXT_NOTE,
  CONTEXT_VERSION,
  RANKING_POLICY,
  type ContextAnalysisOmission,
  type ContextDiagnostic,
  type ContextNode,
  type ContextProvenance,
  type ContextRelationship,
  type TaskContextEnvelope,
  type TaskContextOptions,
  type TaskContextRequest,
  type TaskOperationContract,
} from './types.js';
import { validateRequest } from './validate.js';

const BASE_LIMITATIONS = [
  'The description is metadata. This iteration does not parse it or retrieve from it.',
  'Traversal follows edges already in the snapshot. It does not infer runtime execution, cache invalidation, or callback dataflow.',
  'The default semantic relation does not cross IMPORTS.',
  'Test files, backend source, documentation, and requirements are not in this snapshot.',
  'Dynamic query parameter values are not resolved by this retrieval step.',
  'Ambiguous symbol seeds list every match and are not used as traversal seeds.',
] as const;

interface WorkingNode {
  graph: GraphNode;
  role: ContextNode['role'];
  distance: number;
  provenance: ContextProvenance[];
}

interface FitState {
  request: ReturnType<typeof validateRequest>;
  snapshot: ProjectGraphSnapshot;
  spans: readonly SymbolSpan[] | undefined;
  resolved: TaskContextEnvelope['seeds']['resolved'];
  ambiguous: TaskContextEnvelope['seeds']['ambiguous'];
  missing: TaskContextEnvelope['seeds']['missing'];
  nodes: WorkingNode[];
  operations: TaskOperationContract[];
  seedOperationIds: ReadonlySet<string>;
  boundedByDepth: boolean;
  unretrievedBeyondDepth: number;
  timing: TaskContextEnvelope['timing'];
  droppedDiagnostics: Set<string>;
  droppedOmissions: Set<string>;
  droppedNodeIds: Set<string>;
  droppedOperationKeys: Set<string>;
  maxUtf8Bytes: number | undefined;
}

export function assembleTaskContext(
  snapshot: ProjectGraphSnapshot,
  request: TaskContextRequest,
  options: TaskContextOptions = {},
): TaskContextEnvelope {
  const normalized = validateRequest(request, options.maxSerializedChars);
  const lookup = lookupSeeds(snapshot, normalized.seeds);
  const retrieval = retrieveContext(snapshot, lookup.expandNodeIds, normalized);
  const nodes = workingNodes(snapshot, lookup, retrieval.provenance);
  const state: FitState = {
    request: normalized,
    snapshot,
    spans: snapshot.symbolSpans,
    resolved: lookup.resolved,
    ambiguous: lookup.ambiguous,
    missing: lookup.missing,
    nodes,
    operations: [...(options.operations ?? [])].sort(compareOperations),
    seedOperationIds: new Set(
      lookup.resolved.filter((seed) => seed.kind === 'operation').map((seed) => seed.nodeId),
    ),
    boundedByDepth: retrieval.boundedByDepth,
    unretrievedBeyondDepth: retrieval.unretrievedBeyondDepth,
    timing: options.timing ?? null,
    droppedDiagnostics: new Set(),
    droppedOmissions: new Set(),
    droppedNodeIds: new Set(),
    droppedOperationKeys: new Set(),
    maxUtf8Bytes: options.maxUtf8Bytes,
  };
  return fit(state);
}

function fit(state: FitState): TaskContextEnvelope {
  let sealed = seal(materialize(state));
  let guard = 0;
  while (overLimit(sealed.text, state) !== null) {
    guard += 1;
    if (guard > 10_000 || !dropOne(state)) {
      throw new TaskContextError(minimumEnvelopeMessage(sealed.text, state));
    }
    const next = seal(materialize(state));
    if (next.text.length >= sealed.text.length && utf8Bytes(next.text) >= utf8Bytes(sealed.text)) {
      throw new TaskContextError(minimumEnvelopeMessage(next.text, state));
    }
    sealed = next;
  }
  return sealed.envelope;
}

function overLimit(text: string, state: FitState): 'characters' | 'bytes' | null {
  if (text.length > state.request.characterBudget) return 'characters';
  if (state.maxUtf8Bytes !== undefined && utf8Bytes(text) > state.maxUtf8Bytes) return 'bytes';
  return null;
}

function minimumEnvelopeMessage(text: string, state: FitState): string {
  const reason = overLimit(text, state);
  if (reason === 'bytes' && state.maxUtf8Bytes !== undefined) {
    return `UTF-8 response limit of ${state.maxUtf8Bytes} bytes cannot hold the minimum context envelope (${utf8Bytes(text)} bytes).`;
  }
  return `characterBudget of ${state.request.characterBudget} cannot hold the minimum context envelope (${text.length} characters).`;
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

function dropOne(state: FitState): boolean {
  const diagnostics = currentDiagnostics(state);
  const diagnostic = diagnostics[diagnostics.length - 1];
  if (diagnostic) {
    state.droppedDiagnostics.add(diagnosticKey(diagnostic));
    return true;
  }
  const omission = currentOmissions(state).at(-1);
  if (omission) {
    state.droppedOmissions.add(omissionKey(omission));
    return true;
  }
  const retrieved = visibleNodes(state)
    .filter((node) => node.role === 'retrieved')
    .sort(
      (left, right) =>
        right.distance - left.distance || right.graph.id.localeCompare(left.graph.id),
    );
  const node = retrieved[0];
  if (node) {
    state.droppedNodeIds.add(node.graph.id);
    return true;
  }
  const operations = currentOperations(state);
  const extra = [...operations]
    .reverse()
    .find((item) => !state.seedOperationIds.has(operationNodeId(item)));
  const chosen = extra ?? operations.at(-1);
  if (chosen) {
    state.droppedOperationKeys.add(operationKey(chosen));
    return true;
  }
  return false;
}

function materialize(state: FitState): TaskContextEnvelope {
  const nodes = visibleNodes(state);
  const diagnostics = currentDiagnostics(state);
  const omissions = currentOmissions(state);
  const operations = currentOperations(state);
  const fullScope = scopeDiagnostics(
    state.snapshot,
    fileSet(state.nodes),
    new Set(state.nodes.map((node) => node.graph.id)),
    state.spans,
    state.request.classifications,
  );
  const visibleScope = scopeDiagnostics(
    state.snapshot,
    fileSet(nodes),
    new Set(nodes.map((node) => node.graph.id)),
    state.spans,
    state.request.classifications,
  );
  const lostToNodeDrops = fullScope.prepared.length - visibleScope.prepared.length;
  const explicitDiagnosticDrops = visibleScope.prepared.filter((item) =>
    state.droppedDiagnostics.has(diagnosticKey(item.value)),
  ).length;
  const relationships = relationshipsOf(nodes);
  const allRelationships = relationshipsOf(visibleNodes({ ...state, droppedNodeIds: new Set() }));
  return {
    ok: true,
    contextVersion: CONTEXT_VERSION,
    graphSchemaVersion: state.snapshot.schemaVersion,
    description: state.request.description,
    descriptionUsedForRetrieval: false,
    direction: state.request.direction,
    relation: state.request.relation,
    edgeType: state.request.edgeType ?? null,
    maxDepth: state.request.maxDepth,
    note: CONTEXT_NOTE,
    rankingPolicy: RANKING_POLICY,
    seeds: {
      resolved: state.resolved,
      ambiguous: state.ambiguous,
      missing: state.missing,
    },
    nodes: nodes.map(publicNode),
    relationships,
    operations,
    diagnostics,
    analysisOmissions: omissions,
    diagnosticSummary: {
      // Task scope is every retrieved candidate. Returned diagnostics use the nodes that remain after the budget.
      globalCount: state.snapshot.diagnostics.length,
      globalStructuralCounts: { ...state.snapshot.diagnosticCounts },
      taskScopedCount: fullScope.inScope.length,
      taskScopedStructuralCounts: countStructural(fullScope.inScope),
      returnedCount: diagnostics.length,
      excludedByScope: state.snapshot.diagnostics.length - fullScope.inScope.length,
      excludedByClassification: fullScope.excludedByClassification,
      excludedByBudget: lostToNodeDrops + explicitDiagnosticDrops,
      symbolOwnedCount: diagnostics.filter((item) => item.ownership === 'symbol').length,
      fileOwnedCount: diagnostics.filter((item) => item.ownership === 'file').length,
      symbolSpansAvailable: state.spans !== undefined,
    },
    retrieval: {
      boundedByDepth: state.boundedByDepth,
      unretrievedBeyondDepth: state.unretrievedBeyondDepth,
      budgetTruncated:
        explicitDiagnosticDrops > 0 ||
        lostToNodeDrops > 0 ||
        state.droppedOmissions.size > 0 ||
        state.droppedNodeIds.size > 0 ||
        state.droppedOperationKeys.size > 0,
      characterBudget: state.request.characterBudget,
      serializedCharacters: 0,
      omittedByBudget: {
        nodes:
          state.nodes.filter((node) => node.role === 'retrieved').length -
          nodes.filter((node) => node.role === 'retrieved').length,
        relationships: Math.max(0, allRelationships.length - relationships.length),
        diagnostics: lostToNodeDrops + explicitDiagnosticDrops,
        operations: state.droppedOperationKeys.size,
        analysisOmissions: state.droppedOmissions.size,
      },
    },
    timing: state.timing,
    limitations: limitationLines(state.spans !== undefined),
  };
}

function visibleNodes(state: FitState): WorkingNode[] {
  let nodes = state.nodes.filter((node) => !state.droppedNodeIds.has(node.graph.id));
  let changed = true;
  while (changed) {
    changed = false;
    const kept = new Set(nodes.map((node) => node.graph.id));
    const next: WorkingNode[] = [];
    for (const node of nodes) {
      const provenance = node.provenance.filter((item) => provenanceStays(item, kept));
      if (node.role === 'retrieved' && provenance.length === 0) {
        changed = true;
        continue;
      }
      next.push(provenance.length === node.provenance.length ? node : { ...node, provenance });
    }
    nodes = next;
  }
  return nodes.sort(compareNodes);
}

function provenanceStays(item: ContextProvenance, kept: ReadonlySet<string>): boolean {
  return (
    item.path.every((step) => kept.has(step.id)) &&
    item.edges.every((edge) => kept.has(edge.source) && kept.has(edge.target))
  );
}

function currentDiagnostics(state: FitState): ContextDiagnostic[] {
  const nodes = visibleNodes(state);
  const scoped = scopeDiagnostics(
    state.snapshot,
    fileSet(nodes),
    new Set(nodes.map((node) => node.graph.id)),
    state.spans,
    state.request.classifications,
  );
  return scoped.prepared
    .map((item) => item.value)
    .filter((item) => !state.droppedDiagnostics.has(diagnosticKey(item)));
}

function currentOmissions(state: FitState): ContextAnalysisOmission[] {
  const files = fileSet(visibleNodes(state));
  return state.snapshot.omissions
    .filter((item) => files.has(item.file))
    .map((item) => ({
      file: item.file,
      line: item.line,
      column: item.column,
      reason: item.reason,
      detail: redactContextText(item.detail),
    }))
    .filter((item) => !state.droppedOmissions.has(omissionKey(item)))
    .sort(compareOmissions);
}

function currentOperations(state: FitState): TaskOperationContract[] {
  const kept = new Set(visibleNodes(state).map((node) => node.graph.id));
  return state.operations.filter((operation) => {
    const id = operationNodeId(operation);
    return kept.has(id) && !state.droppedOperationKeys.has(operationKey(operation));
  });
}

function workingNodes(
  snapshot: ProjectGraphSnapshot,
  lookup: ReturnType<typeof lookupSeeds>,
  provenance: Map<string, ContextProvenance[]>,
): WorkingNode[] {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const seeds = new Set(lookup.expandNodeIds);
  const ambiguous = new Map<string, WorkingNode>();
  for (const seed of lookup.ambiguous) {
    for (const match of seed.matches) {
      const graph = byId.get(match.nodeId);
      if (!graph || seeds.has(graph.id) || ambiguous.has(graph.id)) continue;
      ambiguous.set(graph.id, { graph, role: 'ambiguous-match', distance: 0, provenance: [] });
    }
  }
  const nodes: WorkingNode[] = [];
  for (const id of lookup.expandNodeIds) {
    const graph = byId.get(id);
    if (!graph) continue;
    nodes.push({ graph, role: 'seed', distance: 0, provenance: provenance.get(id) ?? [] });
  }
  for (const node of ambiguous.values()) nodes.push(node);
  for (const [id, records] of provenance) {
    if (seeds.has(id) || ambiguous.has(id)) continue;
    const graph = byId.get(id);
    if (!graph) continue;
    const distance = records.reduce(
      (min, item) => Math.min(min, item.distance),
      Number.POSITIVE_INFINITY,
    );
    nodes.push({ graph, role: 'retrieved', distance, provenance: records });
  }
  return nodes.sort(compareNodes);
}

function publicNode(node: WorkingNode): ContextNode {
  const value: ContextNode = {
    id: node.graph.id,
    type: node.graph.type,
    name: node.graph.name,
    role: node.role,
    distance: node.distance,
    provenance: node.provenance,
  };
  if (node.graph.filePath !== undefined) value.filePath = node.graph.filePath;
  if (node.graph.location) value.location = { ...node.graph.location };
  return value;
}

function relationshipsOf(nodes: readonly WorkingNode[]): ContextRelationship[] {
  const kept = new Set(nodes.map((node) => node.graph.id));
  const grouped = new Map<string, ContextRelationship>();
  for (const node of nodes) {
    for (const item of node.provenance) {
      for (const edge of item.edges) {
        if (!kept.has(edge.source) || !kept.has(edge.target)) continue;
        const key = `${edge.source}\0${edge.target}\0${edge.type}\0${edge.evidence.join('\0')}`;
        const used = { seedId: item.seedId, direction: item.direction };
        const existing = grouped.get(key);
        if (existing) {
          if (
            !existing.usedBy.some(
              (entry) => entry.seedId === used.seedId && entry.direction === used.direction,
            )
          ) {
            existing.usedBy.push(used);
            existing.usedBy.sort(
              (left, right) =>
                left.seedId.localeCompare(right.seedId) ||
                left.direction.localeCompare(right.direction),
            );
          }
          continue;
        }
        grouped.set(key, { ...edge, usedBy: [used] });
      }
    }
  }
  return [...grouped.values()].sort(
    (left, right) =>
      left.source.localeCompare(right.source) ||
      left.target.localeCompare(right.target) ||
      left.type.localeCompare(right.type) ||
      left.evidence.join('\0').localeCompare(right.evidence.join('\0')),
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

function fileSet(nodes: readonly WorkingNode[]): Set<string> {
  const files = new Set<string>();
  for (const node of nodes) {
    if (node.graph.filePath) files.add(node.graph.filePath);
  }
  return files;
}

function compareNodes(left: WorkingNode, right: WorkingNode): number {
  return (
    roleRank(left.role) - roleRank(right.role) ||
    left.distance - right.distance ||
    left.graph.id.localeCompare(right.graph.id)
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

function diagnosticKey(diagnostic: ContextDiagnostic): string {
  return `${diagnostic.file}:${diagnostic.line}:${diagnostic.column}:${diagnostic.reason}:${diagnostic.detail}`;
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
