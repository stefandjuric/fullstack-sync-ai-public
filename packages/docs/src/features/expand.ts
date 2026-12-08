import type { GraphNode } from '@fssync/core';
import {
  isGenericFrontendChrome,
  isSharedInfrastructureNode,
  metaRole,
  type IndexedGraph,
} from './graph-index.js';

export interface ExpansionResult {
  readonly memberNodeIds: readonly string[];
  readonly sharedDependencyIds: readonly string[];
  readonly unresolvedNotes: readonly string[];
  readonly frontendSymbolRefs: readonly string[];
  readonly backendSymbolRefs: readonly string[];
  readonly apiOperations: readonly string[];
  readonly dtoRefs: readonly string[];
  readonly persistenceRefs: readonly string[];
  readonly testIds: readonly string[];
  readonly expansionReasons: readonly string[];
}

/** Primary membership depth — keep neighborhoods tight (F9.4). */
const MAX_PRIMARY_DEPTH = 2;
/** Extra hops allowed only along API_CALL / CONSUMES_API chains from pages. */
const MAX_API_BRIDGE_DEPTH = 4;
const MAX_MEMBERS = 48;

/**
 * Stage B — bounded semantic expansion from an anchor node.
 * Shared infrastructure is referenced without entering primary feature scope.
 */
export function expandFromAnchor(
  graph: IndexedGraph,
  seedNodeId: string,
): ExpansionResult {
  const members = new Set<string>();
  const shared = new Set<string>();
  const unresolved: string[] = [];
  const reasons: string[] = [`Seeded expansion from ${seedNodeId}`];
  const queue = [{ id: seedNodeId, depth: 0, apiBridge: false }];
  const visited = new Set<string>();
  const seed = graph.nodesById.get(seedNodeId);
  const preferDependents =
    seed?.type === 'API_OPERATION' || metaRole(seed) === 'endpoint';

  while (queue.length > 0 && members.size < MAX_MEMBERS) {
    const current = queue.shift()!;
    if (visited.has(current.id)) continue;
    visited.add(current.id);

    const node = graph.nodesById.get(current.id);
    if (!node) {
      unresolved.push(`Missing graph node during expansion: ${current.id}`);
      continue;
    }

    if (current.id !== seedNodeId && isSharedInfrastructureNode(node)) {
      shared.add(current.id);
      reasons.push(`Shared infra stop: ${current.id}`);
      continue;
    }
    if (current.id !== seedNodeId && isGenericFrontendChrome(node)) {
      shared.add(current.id);
      reasons.push(`Generic chrome stop: ${current.id}`);
      continue;
    }

    members.add(current.id);
    const depthLimit = current.apiBridge ? MAX_API_BRIDGE_DEPTH : MAX_PRIMARY_DEPTH;
    if (current.depth >= depthLimit) continue;

    // Prefer impact direction (dependents) from API/backend seeds; include
    // one-hop dependencies for exclusive DTOs/handlers only.
    const neighborIds = preferDependents
      ? unique([
          ...(graph.dependentsOf.get(current.id) ?? []),
          ...(current.depth === 0 ? (graph.dependenciesOf.get(current.id) ?? []) : []),
        ])
      : unique([
          ...(graph.dependentsOf.get(current.id) ?? []),
          ...(graph.dependenciesOf.get(current.id) ?? []),
        ]);

    for (const neighborId of neighborIds) {
      if (visited.has(neighborId) || members.has(neighborId)) continue;
      const neighbor = graph.nodesById.get(neighborId);
      if (!neighbor) {
        unresolved.push(`Unresolved neighbor of ${current.id}: ${neighborId}`);
        continue;
      }
      if (isSharedInfrastructureNode(neighbor) || isGenericFrontendChrome(neighbor)) {
        shared.add(neighborId);
        continue;
      }
      if (neighbor.type === 'DTO' && isDtoSharedAcrossOperations(graph, neighborId, seedNodeId)) {
        shared.add(neighborId);
        reasons.push(`Shared DTO stop: ${neighborId}`);
        continue;
      }
      // Do not hop through another API_OPERATION into a sibling workflow.
      if (
        neighbor.type === 'API_OPERATION' &&
        neighborId !== seedNodeId &&
        seed?.type === 'API_OPERATION'
      ) {
        shared.add(neighborId);
        reasons.push(`Sibling operation excluded from primary scope: ${neighborId}`);
        continue;
      }
      const towardApi =
        neighbor.type === 'API_CALL' ||
        neighbor.type === 'API_OPERATION' ||
        current.apiBridge ||
        node.type === 'API_CALL';
      queue.push({
        id: neighborId,
        depth: current.depth + 1,
        apiBridge: !preferDependents && towardApi,
      });
    }
  }

  const classified = classifyMembers(
    graph,
    [...members].sort((a, b) => a.localeCompare(b)),
    [...shared].sort((a, b) => a.localeCompare(b)),
  );
  return {
    ...classified,
    expansionReasons: unique(reasons).slice(0, 40),
  };
}

function isDtoSharedAcrossOperations(
  graph: IndexedGraph,
  dtoId: string,
  seedNodeId: string,
): boolean {
  const seedOpGroup = operationSeedsTouching(graph, seedNodeId);
  const ops = new Set<string>();
  for (const dep of graph.dependentsOf.get(dtoId) ?? []) {
    const n = graph.nodesById.get(dep);
    if (!n) continue;
    if (n.type === 'API_OPERATION') ops.add(n.id);
    if (metaRole(n) === 'endpoint') {
      for (const d of graph.dependentsOf.get(n.id) ?? []) {
        if (graph.nodesById.get(d)?.type === 'API_OPERATION') ops.add(d);
      }
    }
  }
  if (ops.size <= 1) return false;
  if (seedOpGroup.size === 0) return ops.size > 1;
  for (const op of ops) {
    if (![...seedOpGroup].some((s) => s === op || operationsRelated(s, op))) {
      return true;
    }
  }
  return false;
}

function operationsRelated(a: string, b: string): boolean {
  if (a === b) return true;
  const pathA = a.replace(/^operation:[A-Z]+\s+/, '');
  const pathB = b.replace(/^operation:[A-Z]+\s+/, '');
  const prefix = longestCommonPrefixPath(pathA, pathB);
  return prefix.split('/').filter(Boolean).length >= 3;
}

function longestCommonPrefixPath(a: string, b: string): string {
  const pa = a.split('/');
  const pb = b.split('/');
  const out: string[] = [];
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    if (pa[i] !== pb[i]) break;
    out.push(pa[i]!);
  }
  return out.join('/');
}

function operationSeedsTouching(graph: IndexedGraph, seedNodeId: string): Set<string> {
  const out = new Set<string>();
  const seed = graph.nodesById.get(seedNodeId);
  if (!seed) return out;
  if (seed.type === 'API_OPERATION') out.add(seed.id);
  for (const id of [
    seedNodeId,
    ...(graph.dependentsOf.get(seedNodeId) ?? []),
    ...(graph.dependenciesOf.get(seedNodeId) ?? []),
  ]) {
    if (graph.nodesById.get(id)?.type === 'API_OPERATION') out.add(id);
  }
  return out;
}

function classifyMembers(
  graph: IndexedGraph,
  memberIds: readonly string[],
  sharedIds: readonly string[],
): Omit<ExpansionResult, 'expansionReasons'> {
  const frontendSymbolRefs: string[] = [];
  const backendSymbolRefs: string[] = [];
  const apiOperations: string[] = [];
  const dtoRefs: string[] = [];
  const persistenceRefs: string[] = [];
  const testIds: string[] = [];

  for (const id of memberIds) {
    const node = graph.nodesById.get(id);
    if (!node) continue;
    switch (node.type) {
      case 'API_OPERATION':
        apiOperations.push(node.name);
        break;
      case 'REACT_COMPONENT':
      case 'REACT_HOOK':
        frontendSymbolRefs.push(node.id);
        break;
      case 'FUNCTION': {
        const role = metaRole(node);
        if (role === 'test') testIds.push(node.id);
        else if (role === 'endpoint' || role === 'service' || node.metadata?.layer === 'backend') {
          backendSymbolRefs.push(node.id);
        } else {
          frontendSymbolRefs.push(node.id);
        }
        break;
      }
      case 'DTO': {
        if (metaRole(node) === 'ef-entity') persistenceRefs.push(node.id);
        else dtoRefs.push(node.id);
        break;
      }
      case 'TEST':
        testIds.push(node.id);
        break;
      case 'API_CALL':
        frontendSymbolRefs.push(node.id);
        break;
      default:
        break;
    }
  }

  return {
    memberNodeIds: memberIds,
    sharedDependencyIds: sharedIds,
    unresolvedNotes: [],
    frontendSymbolRefs: unique(frontendSymbolRefs),
    backendSymbolRefs: unique(backendSymbolRefs),
    apiOperations: unique(apiOperations),
    dtoRefs: unique(dtoRefs),
    persistenceRefs: unique(persistenceRefs),
    testIds: unique(testIds),
  };
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

export function mergeExpansions(parts: readonly ExpansionResult[]): ExpansionResult {
  const merge = (picker: (e: ExpansionResult) => readonly string[]): string[] =>
    unique(parts.flatMap((p) => [...picker(p)]));
  return {
    memberNodeIds: merge((e) => e.memberNodeIds),
    sharedDependencyIds: merge((e) => e.sharedDependencyIds),
    unresolvedNotes: unique(parts.flatMap((p) => [...p.unresolvedNotes])),
    frontendSymbolRefs: merge((e) => e.frontendSymbolRefs),
    backendSymbolRefs: merge((e) => e.backendSymbolRefs),
    apiOperations: merge((e) => e.apiOperations),
    dtoRefs: merge((e) => e.dtoRefs),
    persistenceRefs: merge((e) => e.persistenceRefs),
    testIds: merge((e) => e.testIds),
    expansionReasons: unique(parts.flatMap((p) => [...(p.expansionReasons ?? [])])),
  };
}

export type { GraphNode };
