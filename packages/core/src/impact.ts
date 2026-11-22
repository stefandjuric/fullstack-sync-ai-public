import {
  breadthFirst,
  shortestPath,
  type EdgeType,
  type GraphEdge,
  type NodeType,
} from '@fssync/graph';
import type { ApiGraphOmission } from './api-graph.js';
import type { ProjectGraphDiagnostic, ProjectGraphSnapshot } from './project-graph.js';

export const DEFAULT_IMPACT_DEPTH = 5;
export const MAX_IMPACT_DEPTH = 20;
export const DEFAULT_IMPACT_LIMIT = 50;
export const MAX_IMPACT_LIMIT = 100;
export const MAX_IMPACT_OFFSET = 1_000_000;

export const IMPACT_NOTE =
  'These nodes are statically reachable by following dependency edges. Reachability does not mean the code runs at runtime, and it does not mean a change will break the dependent.';

export class ImpactQueryError extends Error {
  override readonly name = 'ImpactQueryError';

  constructor(message: string) {
    super(message);
  }
}

export interface ImpactQuery {
  nodeId: string;
  maxDepth?: number;
  nodeType?: NodeType;
  edgeType?: EdgeType;
  offset?: number;
  limit?: number;
}

export interface ImpactPathNode {
  id: string;
  type: NodeType;
  name: string;
}

export interface ImpactPathEdge {
  type: EdgeType;
  evidence: string[];
  confidence?: GraphEdge['confidence'];
}

export interface ImpactedNode extends ImpactPathNode {
  filePath?: string;
  location?: { line: number; column: number };
  distance: number;
  path: ImpactPathNode[];
  edges: ImpactPathEdge[];
}

export interface ChangeImpact {
  found: boolean;
  schemaVersion: ProjectGraphSnapshot['schemaVersion'];
  note: string;
  /** `edgeType` limits which edges the walk may cross. It is not applied after the walk. */
  edgeTypeConstrainsTraversal: true;
  /** `nodeType` removes nodes from the result. The walk still crosses other types. */
  nodeTypeFiltersResultsOnly: true;
  message?: string;
  start: ImpactPathNode | null;
  maxDepth: number;
  /** True when an edge continued past `maxDepth`. */
  boundedByDepth: boolean;
  /** Dependents reached within `maxDepth`, before the node-type filter. */
  traversedCount: number;
  /** Dependents that remain after the node-type filter. */
  impactedCount: number;
  impacted: ImpactedNode[];
  omissions: ApiGraphOmission[];
  diagnostics: ProjectGraphDiagnostic[];
  pagination: {
    offset: number;
    limit: number;
    returned: number;
    omitted: number;
    truncated: boolean;
  };
}

/**
 * Lists dependents of one node by BFS over outgoing edges.
 *
 * Direction is dependency → dependent. The start node is not an impacted
 * node. Each node is recorded once, at its shortest distance. A cycle cannot
 * extend the walk. When several edges share a source and target, the path
 * uses the first edge after sorting by type and evidence.
 */
export function analyzeChangeImpact(
  snapshot: ProjectGraphSnapshot,
  query: ImpactQuery,
): ChangeImpact {
  const maxDepth = clampDepth(query.maxDepth);
  const offset = clampOffset(query.offset);
  const limit = clampLimit(query.limit);
  const nodeId = requireNodeId(query.nodeId);
  const nodes = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const start = nodes.get(nodeId);
  const base = {
    schemaVersion: snapshot.schemaVersion,
    note: IMPACT_NOTE,
    edgeTypeConstrainsTraversal: true as const,
    nodeTypeFiltersResultsOnly: true as const,
    maxDepth,
    omissions: snapshot.omissions,
    diagnostics: snapshot.diagnostics,
  };
  if (!start) {
    return {
      ...base,
      found: false,
      message: `No graph node has id ${JSON.stringify(nodeId)}.`,
      start: null,
      boundedByDepth: false,
      traversedCount: 0,
      impactedCount: 0,
      impacted: [],
      pagination: { offset, limit, returned: 0, omitted: 0, truncated: false },
    };
  }

  const outgoing = groupEdges(snapshot.edges, query.edgeType);
  const depth = new Map<string, number>([[start.id, 0]]);
  let boundedByDepth = false;
  const neighbors = (id: string): readonly string[] => {
    const current = depth.get(id) ?? 0;
    const next = uniqueTargets(outgoing.get(id) ?? []);
    if (current >= maxDepth) {
      for (const target of next) {
        if (!depth.has(target)) boundedByDepth = true;
      }
      return [];
    }
    const childDepth = current + 1;
    for (const target of next) {
      if (!depth.has(target)) depth.set(target, childDepth);
    }
    return next;
  };
  const reached = breadthFirst(start.id, neighbors).slice(1);
  const matched = reached.filter((id) => {
    const node = nodes.get(id);
    return node !== undefined && (!query.nodeType || node.type === query.nodeType);
  });
  const page = matched.slice(offset, offset + limit);
  const impacted = page.map((id) => toImpacted(id, start.id, nodes, outgoing, neighbors, depth));
  return {
    ...base,
    found: true,
    start: pathNode(start),
    boundedByDepth,
    traversedCount: reached.length,
    impactedCount: matched.length,
    impacted,
    pagination: {
      offset,
      limit,
      returned: impacted.length,
      omitted: matched.length - impacted.length,
      truncated: matched.length > impacted.length,
    },
  };
}

function toImpacted(
  id: string,
  startId: string,
  nodes: ReadonlyMap<string, ProjectGraphSnapshot['nodes'][number]>,
  outgoing: ReadonlyMap<string, GraphEdge[]>,
  neighbors: (id: string) => readonly string[],
  depth: ReadonlyMap<string, number>,
): ImpactedNode {
  const node = nodes.get(id);
  if (!node) throw new ImpactQueryError(`Impact reached missing node "${id}".`);
  const ids = shortestPath(startId, id, neighbors);
  if (!ids || ids.length < 2) {
    throw new ImpactQueryError(`No evidence path from "${startId}" to "${id}".`);
  }
  const path = ids.map((step) => {
    const current = nodes.get(step);
    if (!current) throw new ImpactQueryError(`Impact path is missing node "${step}".`);
    return pathNode(current);
  });
  const edges: ImpactPathEdge[] = [];
  for (let index = 0; index < ids.length - 1; index += 1) {
    const source = ids[index];
    const target = ids[index + 1];
    if (!source || !target) throw new ImpactQueryError('Impact path has an empty step.');
    const edge = (outgoing.get(source) ?? []).find((item) => item.target === target);
    if (!edge) throw new ImpactQueryError(`Impact path is missing an edge to "${target}".`);
    const recorded: ImpactPathEdge = {
      type: edge.type,
      evidence: [...(edge.evidence ?? [])],
    };
    if (edge.confidence) recorded.confidence = edge.confidence;
    edges.push(recorded);
  }
  const impacted: ImpactedNode = {
    ...pathNode(node),
    distance: depth.get(id) ?? edges.length,
    path,
    edges,
  };
  if (node.filePath !== undefined) impacted.filePath = node.filePath;
  if (node.location) impacted.location = { ...node.location };
  return impacted;
}

function pathNode(node: ProjectGraphSnapshot['nodes'][number]): ImpactPathNode {
  return { id: node.id, type: node.type, name: node.name };
}

function groupEdges(
  edges: readonly GraphEdge[],
  edgeType: EdgeType | undefined,
): Map<string, GraphEdge[]> {
  const selected = edges
    .filter((edge) => edgeType === undefined || edge.type === edgeType)
    .sort(compareImpactEdges);
  const grouped = new Map<string, GraphEdge[]>();
  for (const edge of selected) {
    const list = grouped.get(edge.source);
    if (list) list.push(edge);
    else grouped.set(edge.source, [edge]);
  }
  return grouped;
}

function compareImpactEdges(left: GraphEdge, right: GraphEdge): number {
  return (
    left.source.localeCompare(right.source) ||
    left.target.localeCompare(right.target) ||
    left.type.localeCompare(right.type) ||
    (left.evidence ?? []).join('\0').localeCompare((right.evidence ?? []).join('\0'))
  );
}

function uniqueTargets(edges: readonly GraphEdge[]): string[] {
  const ids: string[] = [];
  for (const edge of edges) {
    if (ids.length === 0 || ids[ids.length - 1] !== edge.target) ids.push(edge.target);
  }
  return ids;
}

function requireNodeId(nodeId: string): string {
  if (nodeId.trim().length === 0 || nodeId.length > 1024 || nodeId.includes('\0')) {
    throw new ImpactQueryError('nodeId must be a non-empty string of at most 1024 characters.');
  }
  return nodeId;
}

function clampDepth(depth: number | undefined): number {
  if (depth === undefined) return DEFAULT_IMPACT_DEPTH;
  if (!Number.isInteger(depth) || depth < 1 || depth > MAX_IMPACT_DEPTH) {
    throw new ImpactQueryError(`maxDepth must be an integer from 1 to ${MAX_IMPACT_DEPTH}.`);
  }
  return depth;
}

function clampOffset(offset: number | undefined): number {
  if (offset === undefined) return 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_IMPACT_OFFSET) {
    throw new ImpactQueryError(`offset must be an integer from 0 to ${MAX_IMPACT_OFFSET}.`);
  }
  return offset;
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_IMPACT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_IMPACT_LIMIT) {
    throw new ImpactQueryError(`limit must be an integer from 1 to ${MAX_IMPACT_LIMIT}.`);
  }
  return limit;
}
