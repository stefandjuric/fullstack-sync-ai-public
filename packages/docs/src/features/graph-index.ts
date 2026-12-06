import type { EdgeType, GraphEdge, GraphNode, NodeType } from '@fssync/core';

export interface IndexedGraph {
  readonly nodesById: ReadonlyMap<string, GraphNode>;
  readonly edges: readonly GraphEdge[];
  /** Impact direction: source → dependents (target). */
  readonly dependentsOf: ReadonlyMap<string, readonly string[]>;
  /** Reverse: target → dependencies (source). */
  readonly dependenciesOf: ReadonlyMap<string, readonly string[]>;
  readonly edgesByPair: ReadonlyMap<string, readonly GraphEdge[]>;
}

const SEMANTIC_EDGE_TYPES: ReadonlySet<EdgeType> = new Set([
  'CONSUMES_API',
  'CALLS',
  'REFERENCES',
  'USES_HOOK',
  'USES_DTO',
  'RENDERS',
  'ENCLOSED_BY',
  'DEPENDS_ON',
]);

/** Import edges are intentionally excluded from feature expansion. */
export function isSemanticEdge(type: EdgeType): boolean {
  return SEMANTIC_EDGE_TYPES.has(type);
}

export function indexGraph(nodes: readonly GraphNode[], edges: readonly GraphEdge[]): IndexedGraph {
  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const dependentsOf = new Map<string, string[]>();
  const dependenciesOf = new Map<string, string[]>();
  const edgesByPair = new Map<string, GraphEdge[]>();

  const add = (map: Map<string, string[]>, key: string, value: string): void => {
    const list = map.get(key);
    if (list) {
      if (!list.includes(value)) list.push(value);
    } else {
      map.set(key, [value]);
    }
  };

  for (const edge of edges) {
    if (!isSemanticEdge(edge.type)) continue;
    add(dependentsOf, edge.source, edge.target);
    add(dependenciesOf, edge.target, edge.source);
    const key = `${edge.source}\0${edge.target}`;
    const bucket = edgesByPair.get(key);
    if (bucket) bucket.push(edge);
    else edgesByPair.set(key, [edge]);
  }

  for (const list of dependentsOf.values()) list.sort((a, b) => a.localeCompare(b));
  for (const list of dependenciesOf.values()) list.sort((a, b) => a.localeCompare(b));

  return {
    nodesById,
    edges: edges.filter((e) => isSemanticEdge(e.type)),
    dependentsOf,
    dependenciesOf,
    edgesByPair,
  };
}

export function metaString(node: GraphNode | undefined, key: string): string | undefined {
  const value = node?.metadata?.[key];
  return typeof value === 'string' ? value : undefined;
}

export function metaRole(node: GraphNode | undefined): string | undefined {
  return metaString(node, 'role');
}

export function isSharedInfrastructureNode(node: GraphNode): boolean {
  const role = metaRole(node);
  if (role === 'authorization') return true;
  const name = node.name.toLowerCase();
  const file = (node.filePath ?? '').toLowerCase();
  if (
    /\b(auth|identity|authorization|shared|common|util|utils|helper|helpers|validationhelper|infra|repository|unitofwork|dbcontext|apperror|errorhandler)\b/.test(
      name,
    )
  ) {
    return true;
  }
  if (
    /\/(shared|common|auth|infra|utils?|helpers?|components\/ui|api\/client|lib\/|stores?\/)\//.test(
      file,
    )
  ) {
    return true;
  }
  if (/\/components\/ui\.[tj]sx?$/.test(file)) return true;
  if (/\/(layout|app|root|providers?)\.[tj]sx?$/.test(file)) return true;
  if (role === 'service' && /auth|identity|token|session|repository|cache/.test(name)) return true;
  // Generic layout / chrome components are shared, not feature-primary.
  if (node.type === 'REACT_COMPONENT' && /^(Layout|AppShell|Nav|Navbar|Sidebar|Header|Footer|Provider)/.test(node.name)) {
    return true;
  }
  return false;
}

/** High-fan-out frontend nodes that must not widen primary feature scope. */
export function isGenericFrontendChrome(node: GraphNode): boolean {
  if (node.type !== 'REACT_COMPONENT' && node.type !== 'FUNCTION' && node.type !== 'REACT_HOOK') {
    return false;
  }
  const file = (node.filePath ?? '').toLowerCase();
  const name = node.name.toLowerCase();
  if (/\/components\/ui\./.test(file)) return true;
  if (/^(button|input|textarea|field|modal|dialog|spinner|loader|card|badge)$/.test(name)) return true;
  if (/use(query|mutation|queryclient|navigate|location|params)$/i.test(node.name)) return true;
  return false;
}

export function isPageLikeComponent(node: GraphNode): boolean {
  if (node.type !== 'REACT_COMPONENT') return false;
  const name = node.name;
  const file = node.filePath ?? '';
  if (/Page$/.test(name) || /Form$/.test(name)) return true;
  if (/\/(pages|routes|features|screens)\//i.test(file)) return true;
  return false;
}

export function operationPathKey(operationNodeId: string): string | undefined {
  const m = operationNodeId.match(/^operation:[A-Z]+\s+(\/\S+)/);
  return m?.[1];
}

/** Path prefix used for grouping related workflows — not a domain name. */
export function operationGroupKey(operationNodeId: string): string | undefined {
  const path = operationPathKey(operationNodeId);
  if (!path) return undefined;
  const parts = path.split('/').filter(Boolean);
  if (parts.length <= 2) return `/${parts.join('/')}`;
  // Drop trailing resource id / action segment for grouping: /api/admin/content/{id}/publish → /api/admin/content
  const trimmed = [...parts];
  while (
    trimmed.length > 2 &&
    (/^\{[^}]+\}$/.test(trimmed[trimmed.length - 1]!) ||
      /^(publish|create|update|delete|edit|list|get|post)$/i.test(trimmed[trimmed.length - 1]!))
  ) {
    trimmed.pop();
  }
  return `/${trimmed.join('/')}`;
}

export function nodesOfType(graph: IndexedGraph, type: NodeType): GraphNode[] {
  return [...graph.nodesById.values()]
    .filter((n) => n.type === type)
    .sort((a, b) => a.id.localeCompare(b.id));
}
