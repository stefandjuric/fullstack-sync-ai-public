import { GraphError } from './errors.js';
import { breadthFirst, findDirectedCycles, shortestPath } from './traverse.js';
import { GRAPH_SCHEMA_VERSION, type GraphEdge, type GraphJson, type GraphNode } from './types.js';
import {
  cloneEdge,
  cloneNode,
  compareEdges,
  edgeIdentity,
  parseEdge,
  parseGraphDocument,
  parseNode,
  sameEdge,
  sameNode,
} from './validate.js';

/**
 * Directed dependency graph stored as adjacency lists.
 *
 * Stored direction: source → target means target depends on source.
 * Read call, reference, import, render, hook, DTO, and API edges as
 * `target <type> source`. Read `ENCLOSED_BY` as "source is enclosed by target".
 * Impact analysis follows outgoing edges, from the node that is used toward
 * the nodes that use it. Lexical enclosure is one of those edges. It is not
 * a function call.
 *
 * Duplicate policy for a live graph:
 * - The same node id and the same value is a no-op and returns the stored node.
 * - The same node id and a different value throws. The stored node is kept.
 * - The same source, target, and type with the same value is a no-op.
 * - The same source, target, and type with a different value throws.
 * Empty evidence and empty metadata are omitted. Metadata keys are sorted.
 * `fromJSON` is stricter: a document with a repeated node id or edge key is
 * rejected even when the two copies match.
 *
 * Returned nodes, edges, and id lists are copies. Callers cannot mutate the
 * adjacency lists or the stored records through them.
 *
 * Direct queries are the unique neighbors at distance 1, sorted by id.
 * A self-loop makes a node its own direct dependent and dependency.
 * Transitive queries are BFS order with the start node removed. The start is
 * not added again when a cycle returns to it. Visited sets stop the walk.
 * `findShortestDependencyPath` follows outgoing edges (impact direction).
 */
export interface DependencyGraph {
  addNode(node: GraphNode): GraphNode;
  addEdge(edge: GraphEdge): GraphEdge;
  getNode(id: string): GraphNode | undefined;
  getNodes(): readonly GraphNode[];
  getEdges(): readonly GraphEdge[];
  getDirectDependents(id: string): readonly string[];
  getDirectDependencies(id: string): readonly string[];
  getTransitiveDependents(id: string): readonly string[];
  getTransitiveDependencies(id: string): readonly string[];
  findShortestDependencyPath(fromId: string, toId: string): readonly string[] | null;
  detectCycles(): readonly (readonly string[])[];
  toJSON(): GraphJson;
}

export function createGraph(): DependencyGraph {
  return new GraphStore();
}

export function fromJSON(input: unknown): DependencyGraph {
  const document = parseGraphDocument(input);
  const graph = new GraphStore();
  const seenNodes = new Set<string>();
  for (const node of document.nodes) {
    if (seenNodes.has(node.id)) throw new GraphError(`Duplicate node id "${node.id}".`);
    seenNodes.add(node.id);
    graph.addNode(node);
  }
  const seenEdges = new Set<string>();
  for (const edge of document.edges) {
    const key = edgeIdentity(edge);
    if (seenEdges.has(key)) {
      throw new GraphError(`Duplicate edge "${edge.source}" -[${edge.type}]-> "${edge.target}".`);
    }
    seenEdges.add(key);
    graph.addEdge(edge);
  }
  return graph;
}

class GraphStore implements DependencyGraph {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly outgoing = new Map<string, GraphEdge[]>();
  private readonly incoming = new Map<string, GraphEdge[]>();
  private readonly edges = new Map<string, GraphEdge>();

  addNode(input: GraphNode): GraphNode {
    const node = parseNode(input);
    const existing = this.nodes.get(node.id);
    if (existing) {
      if (!sameNode(existing, node)) {
        throw new GraphError(`Node "${node.id}" already exists with a different value.`);
      }
      return cloneNode(existing);
    }
    this.nodes.set(node.id, node);
    this.outgoing.set(node.id, []);
    this.incoming.set(node.id, []);
    return cloneNode(node);
  }

  addEdge(input: GraphEdge): GraphEdge {
    const edge = parseEdge(input);
    this.requireNode(edge.source);
    this.requireNode(edge.target);
    const key = edgeIdentity(edge);
    const existing = this.edges.get(key);
    if (existing) {
      if (!sameEdge(existing, edge)) {
        throw new GraphError(
          `Edge "${edge.source}" -[${edge.type}]-> "${edge.target}" already exists with a different value.`,
        );
      }
      return cloneEdge(existing);
    }
    this.edges.set(key, edge);
    insertEdge(this.outgoing.get(edge.source)!, edge, compareOutgoing);
    insertEdge(this.incoming.get(edge.target)!, edge, compareIncoming);
    return cloneEdge(edge);
  }

  getNode(id: string): GraphNode | undefined {
    const node = this.nodes.get(id);
    return node ? cloneNode(node) : undefined;
  }

  getNodes(): readonly GraphNode[] {
    return [...this.nodes.keys()].sort().map((id) => cloneNode(this.nodes.get(id)!));
  }

  getEdges(): readonly GraphEdge[] {
    return [...this.edges.values()].sort(compareEdges).map((edge) => cloneEdge(edge));
  }

  getDirectDependents(id: string): readonly string[] {
    this.requireNode(id);
    return this.outgoingIds(id);
  }

  getDirectDependencies(id: string): readonly string[] {
    this.requireNode(id);
    return this.incomingIds(id);
  }

  getTransitiveDependents(id: string): readonly string[] {
    this.requireNode(id);
    return breadthFirst(id, (current) => this.outgoingIds(current)).slice(1);
  }

  getTransitiveDependencies(id: string): readonly string[] {
    this.requireNode(id);
    return breadthFirst(id, (current) => this.incomingIds(current)).slice(1);
  }

  findShortestDependencyPath(fromId: string, toId: string): readonly string[] | null {
    this.requireNode(fromId);
    this.requireNode(toId);
    return shortestPath(fromId, toId, (current) => this.outgoingIds(current));
  }

  detectCycles(): readonly (readonly string[])[] {
    const ids = [...this.nodes.keys()].sort();
    return findDirectedCycles(ids, (id) => this.outgoingIds(id));
  }

  toJSON(): GraphJson {
    return {
      schemaVersion: GRAPH_SCHEMA_VERSION,
      nodes: [...this.getNodes()],
      edges: [...this.getEdges()],
    };
  }

  private requireNode(id: string): void {
    if (!this.nodes.has(id)) throw new GraphError(`Unknown node "${id}".`);
  }

  private outgoingIds(id: string): readonly string[] {
    return uniqueEndpoint(this.outgoing.get(id) ?? [], 'target');
  }

  private incomingIds(id: string): readonly string[] {
    return uniqueEndpoint(this.incoming.get(id) ?? [], 'source');
  }
}

function uniqueEndpoint(edges: readonly GraphEdge[], endpoint: 'source' | 'target'): string[] {
  const ids: string[] = [];
  for (const edge of edges) {
    const id = edge[endpoint];
    if (ids.length === 0 || ids[ids.length - 1] !== id) ids.push(id);
  }
  return ids;
}

function compareOutgoing(left: GraphEdge, right: GraphEdge): number {
  if (left.target !== right.target) return left.target < right.target ? -1 : 1;
  if (left.type !== right.type) return left.type < right.type ? -1 : 1;
  return 0;
}

function compareIncoming(left: GraphEdge, right: GraphEdge): number {
  if (left.source !== right.source) return left.source < right.source ? -1 : 1;
  if (left.type !== right.type) return left.type < right.type ? -1 : 1;
  return 0;
}

function insertEdge(
  edges: GraphEdge[],
  edge: GraphEdge,
  compare: (left: GraphEdge, right: GraphEdge) => number,
): void {
  let lo = 0;
  let hi = edges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (compare(edges[mid]!, edge) < 0) lo = mid + 1;
    else hi = mid;
  }
  edges.splice(lo, 0, edge);
}
