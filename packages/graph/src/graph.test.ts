import { describe, expect, it } from 'vitest';
import {
  breadthFirst,
  createGraph,
  depthFirst,
  fromJSON,
  GraphError,
  GRAPH_SCHEMA_VERSION,
  type GraphNode,
} from '@fssync/graph';

function moduleNode(id: string, name = id): GraphNode {
  return { id, type: 'MODULE', name };
}

function ordersGraph() {
  const graph = createGraph();
  graph.addNode({ id: 'op:GET /api/orders', type: 'API_OPERATION', name: 'GET /api/orders' });
  graph.addNode({ id: 'fn:ordersApi', type: 'FUNCTION', name: 'ordersApi' });
  graph.addNode({ id: 'hook:useOrders', type: 'REACT_HOOK', name: 'useOrders' });
  graph.addNode({ id: 'cmp:OrdersPage', type: 'REACT_COMPONENT', name: 'OrdersPage' });
  graph.addEdge({
    source: 'op:GET /api/orders',
    target: 'fn:ordersApi',
    type: 'CONSUMES_API',
  });
  graph.addEdge({ source: 'fn:ordersApi', target: 'hook:useOrders', type: 'CALLS' });
  graph.addEdge({ source: 'hook:useOrders', target: 'cmp:OrdersPage', type: 'USES_HOOK' });
  return graph;
}

describe('dependency graph', () => {
  it('starts empty', () => {
    const graph = createGraph();
    expect(graph.getNodes()).toEqual([]);
    expect(graph.getEdges()).toEqual([]);
    expect(graph.getNode('missing')).toBeUndefined();
    expect(graph.detectCycles()).toEqual([]);
    expect(graph.toJSON()).toEqual({ schemaVersion: GRAPH_SCHEMA_VERSION, nodes: [], edges: [] });
    expect(() => graph.getDirectDependents('missing')).toThrow(GraphError);
    expect(() => graph.getTransitiveDependencies('missing')).toThrow(/Unknown node/);
  });

  it('keeps a single disconnected node', () => {
    const graph = createGraph();
    graph.addNode(moduleNode('only'));
    expect(graph.getNode('only')).toEqual(moduleNode('only'));
    expect(graph.getDirectDependents('only')).toEqual([]);
    expect(graph.getDirectDependencies('only')).toEqual([]);
    expect(graph.getTransitiveDependents('only')).toEqual([]);
    expect(graph.getTransitiveDependencies('only')).toEqual([]);
    expect(graph.findShortestDependencyPath('only', 'only')).toEqual(['only']);
    expect(graph.detectCycles()).toEqual([]);
  });

  it('walks a linear impact chain from the dependency toward the dependent', () => {
    const graph = ordersGraph();
    expect(graph.getDirectDependents('op:GET /api/orders')).toEqual(['fn:ordersApi']);
    expect(graph.getDirectDependencies('cmp:OrdersPage')).toEqual(['hook:useOrders']);
    expect(graph.getTransitiveDependents('op:GET /api/orders')).toEqual([
      'fn:ordersApi',
      'hook:useOrders',
      'cmp:OrdersPage',
    ]);
    expect(graph.getTransitiveDependencies('cmp:OrdersPage')).toEqual([
      'hook:useOrders',
      'fn:ordersApi',
      'op:GET /api/orders',
    ]);
    expect(graph.findShortestDependencyPath('op:GET /api/orders', 'cmp:OrdersPage')).toEqual([
      'op:GET /api/orders',
      'fn:ordersApi',
      'hook:useOrders',
      'cmp:OrdersPage',
    ]);
    expect(graph.findShortestDependencyPath('cmp:OrdersPage', 'op:GET /api/orders')).toBeNull();
  });

  it('lists branching dependents in id order and keeps the shorter path', () => {
    const graph = createGraph();
    for (const id of ['api', 'hook', 'page']) graph.addNode(moduleNode(id));
    graph.addEdge({ source: 'api', target: 'page', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'api', target: 'hook', type: 'CALLS' });
    graph.addEdge({ source: 'hook', target: 'page', type: 'USES_HOOK' });

    expect(graph.getDirectDependents('api')).toEqual(['hook', 'page']);
    expect(graph.getTransitiveDependents('api')).toEqual(['hook', 'page']);
    expect(graph.getDirectDependencies('page')).toEqual(['api', 'hook']);
    expect(graph.findShortestDependencyPath('api', 'page')).toEqual(['api', 'page']);
  });

  it('chooses the stable equal-length branch in a diamond', () => {
    const graph = createGraph();
    for (const id of ['a', 'b', 'c', 'd']) graph.addNode(moduleNode(id));
    graph.addEdge({ source: 'a', target: 'c', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'a', target: 'b', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'b', target: 'd', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'c', target: 'd', type: 'DEPENDS_ON' });

    expect(graph.getTransitiveDependents('a')).toEqual(['b', 'c', 'd']);
    expect(graph.findShortestDependencyPath('a', 'd')).toEqual(['a', 'b', 'd']);
    expect(graph.detectCycles()).toEqual([]);
  });

  it('stops at a cycle and reports the back edge', () => {
    const graph = createGraph();
    graph.addNode(moduleNode('a'));
    graph.addNode(moduleNode('b'));
    graph.addNode(moduleNode('c'));
    graph.addEdge({ source: 'a', target: 'b', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'b', target: 'c', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'c', target: 'b', type: 'CALLS' });

    expect(graph.getTransitiveDependents('a')).toEqual(['b', 'c']);
    expect(graph.getTransitiveDependents('b')).toEqual(['c']);
    expect(graph.detectCycles()).toEqual([['b', 'c', 'b']]);
    expect(graph.findShortestDependencyPath('a', 'c')).toEqual(['a', 'b', 'c']);
  });

  it('records a self-loop as a direct neighbor and a cycle', () => {
    const graph = createGraph();
    graph.addNode(moduleNode('a'));
    graph.addNode(moduleNode('b'));
    graph.addEdge({ source: 'a', target: 'a', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'a', target: 'b', type: 'CALLS' });

    expect(graph.getDirectDependents('a')).toEqual(['a', 'b']);
    expect(graph.getDirectDependencies('a')).toEqual(['a']);
    expect(graph.getTransitiveDependents('a')).toEqual(['b']);
    expect(graph.detectCycles()).toEqual([['a', 'a']]);
    expect(graph.findShortestDependencyPath('a', 'a')).toEqual(['a']);
  });

  it('does not cross from one component into another', () => {
    const graph = createGraph();
    graph.addNode(moduleNode('a'));
    graph.addNode(moduleNode('b'));
    graph.addNode(moduleNode('c'));
    graph.addEdge({ source: 'a', target: 'b', type: 'IMPORTS' });

    expect(graph.getNodes().map((node) => node.id)).toEqual(['a', 'b', 'c']);
    expect(graph.getTransitiveDependents('a')).toEqual(['b']);
    expect(graph.getTransitiveDependents('c')).toEqual([]);
    expect(graph.getDirectDependencies('c')).toEqual([]);
    expect(graph.findShortestDependencyPath('a', 'c')).toBeNull();
    expect(graph.detectCycles()).toEqual([]);
  });

  it('accepts an identical node and rejects a conflicting one', () => {
    const graph = createGraph();
    const first = { id: 'a', type: 'MODULE' as const, name: 'A', metadata: { z: 1, a: true } };
    graph.addNode(first);
    graph.addNode({ id: 'a', type: 'MODULE', name: 'A', metadata: { a: true, z: 1 } });
    expect(graph.getNodes()).toHaveLength(1);
    expect(graph.getNode('a')?.metadata).toEqual({ a: true, z: 1 });

    expect(() => graph.addNode({ id: 'a', type: 'TEST', name: 'A' })).toThrow(
      /already exists with a different value/,
    );
    expect(graph.getNode('a')?.type).toBe('MODULE');
  });

  it('accepts an identical edge and rejects a conflicting one', () => {
    const graph = createGraph();
    graph.addNode(moduleNode('a'));
    graph.addNode(moduleNode('b'));
    graph.addEdge({ source: 'a', target: 'b', type: 'CALLS', evidence: ['direct'] });
    graph.addEdge({
      source: 'a',
      target: 'b',
      type: 'CALLS',
      evidence: ['direct'],
      confidence: undefined,
    });
    graph.addEdge({ source: 'a', target: 'b', type: 'DEPENDS_ON' });
    expect(graph.getEdges()).toHaveLength(2);
    expect(graph.getDirectDependents('a')).toEqual(['b']);

    expect(() =>
      graph.addEdge({ source: 'a', target: 'b', type: 'CALLS', evidence: ['other'] }),
    ).toThrow(/already exists with a different value/);
    expect(() =>
      graph.addEdge({ source: 'a', target: 'b', type: 'CALLS', confidence: 'low' }),
    ).toThrow(GraphError);
    expect(graph.getEdges().find((edge) => edge.type === 'CALLS')?.evidence).toEqual(['direct']);
  });

  it('rejects an edge whose endpoint is missing and leaves the graph unchanged', () => {
    const graph = createGraph();
    graph.addNode(moduleNode('a'));
    expect(() => graph.addEdge({ source: 'missing', target: 'a', type: 'IMPORTS' })).toThrow(
      /Unknown node "missing"/,
    );
    expect(() => graph.addEdge({ source: 'a', target: 'missing', type: 'IMPORTS' })).toThrow(
      /Unknown node "missing"/,
    );
    expect(() => graph.addEdge({ source: 'a', target: 'a', type: 'CALLS' })).not.toThrow();
    expect(graph.getEdges()).toHaveLength(1);
    graph.addNode(moduleNode('b'));
    expect(() => graph.addEdge({ source: 'gone', target: 'also-gone', type: 'USES_DTO' })).toThrow(
      /Unknown node "gone"/,
    );
    expect(graph.getEdges()).toHaveLength(1);
  });

  it('separates direct neighbors from the transitive closure', () => {
    const graph = createGraph();
    for (const id of ['a', 'b', 'c']) graph.addNode(moduleNode(id));
    graph.addEdge({ source: 'a', target: 'b', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'b', target: 'c', type: 'DEPENDS_ON' });

    expect(graph.getDirectDependents('a')).toEqual(['b']);
    expect(graph.getTransitiveDependents('a')).toEqual(['b', 'c']);
    expect(graph.getDirectDependencies('c')).toEqual(['b']);
    expect(graph.getTransitiveDependencies('c')).toEqual(['b', 'a']);
  });

  it('visits a shared descendant during the earlier branch', () => {
    const graph = createGraph();
    for (const id of ['A', 'B', 'C', 'D']) graph.addNode(moduleNode(id));
    graph.addEdge({ source: 'A', target: 'B', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'A', target: 'C', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'B', target: 'C', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'B', target: 'D', type: 'DEPENDS_ON' });

    const order = depthFirst('A', (id) => graph.getDirectDependents(id));
    expect(order).toEqual(['A', 'B', 'C', 'D']);
    expect(new Set(order).size).toBe(order.length);
  });

  it('follows a cross edge once, after the earlier branch', () => {
    const graph = createGraph();
    for (const id of ['A', 'B', 'C']) graph.addNode(moduleNode(id));
    graph.addEdge({ source: 'A', target: 'B', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'B', target: 'C', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'A', target: 'C', type: 'DEPENDS_ON' });

    expect(depthFirst('A', (id) => graph.getDirectDependents(id))).toEqual(['A', 'B', 'C']);
  });

  it('does not revisit a node through a cycle or a self-loop', () => {
    const graph = createGraph();
    for (const id of ['A', 'B', 'C', 'S']) graph.addNode(moduleNode(id));
    graph.addEdge({ source: 'A', target: 'B', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'B', target: 'C', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'C', target: 'A', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'S', target: 'S', type: 'CALLS' });
    graph.addEdge({ source: 'S', target: 'B', type: 'CALLS' });

    expect(depthFirst('A', (id) => graph.getDirectDependents(id))).toEqual(['A', 'B', 'C']);
    expect(depthFirst('S', (id) => graph.getDirectDependents(id))).toEqual(['S', 'B', 'C', 'A']);
    expect(graph.detectCycles()).toEqual([
      ['A', 'B', 'C', 'A'],
      ['S', 'S'],
    ]);
  });

  it('stays inside the component that contains the start node', () => {
    const graph = createGraph();
    for (const id of ['A', 'B', 'C', 'D']) graph.addNode(moduleNode(id));
    graph.addEdge({ source: 'A', target: 'B', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'C', target: 'D', type: 'DEPENDS_ON' });

    expect(depthFirst('A', (id) => graph.getDirectDependents(id))).toEqual(['A', 'B']);
    expect(depthFirst('C', (id) => graph.getDirectDependents(id))).toEqual(['C', 'D']);
    expect(depthFirst('D', (id) => graph.getDirectDependents(id))).toEqual(['D']);
  });

  it('walks a long chain in recursive preorder without recursion', () => {
    const count = 10_000;
    const neighbors = new Map<string, readonly string[]>();
    for (let index = 0; index < count; index += 1) {
      const next = index + 1;
      neighbors.set(String(index), next < count ? [String(next)] : []);
    }

    const order = depthFirst('0', (id) => neighbors.get(id) ?? []);
    expect(order).toHaveLength(count);
    expect(order[0]).toBe('0');
    expect(order[count - 1]).toBe(String(count - 1));
    expect(order[count / 2]).toBe(String(count / 2));
  });

  it('uses BFS for the shortest path and DFS preorder for a deep walk', () => {
    const graph = createGraph();
    for (const id of ['s', 'a', 'm', 't', 'b']) graph.addNode(moduleNode(id));
    graph.addEdge({ source: 's', target: 'a', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'a', target: 'b', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'b', target: 't', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 's', target: 'm', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'm', target: 't', type: 'DEPENDS_ON' });

    expect(graph.findShortestDependencyPath('s', 't')).toEqual(['s', 'm', 't']);
    expect(depthFirst('s', (id) => graph.getDirectDependents(id))).toEqual([
      's',
      'a',
      'b',
      't',
      'm',
    ]);
    expect(breadthFirst('s', (id) => graph.getDirectDependents(id))).toEqual([
      's',
      'a',
      'm',
      'b',
      't',
    ]);
  });

  it('reports every DFS back edge, including a second component', () => {
    const graph = createGraph();
    for (const id of ['a', 'b', 'c']) graph.addNode(moduleNode(id));
    graph.addEdge({ source: 'a', target: 'b', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'b', target: 'a', type: 'DEPENDS_ON' });
    graph.addEdge({ source: 'c', target: 'c', type: 'CALLS', evidence: ['recursive'] });

    expect(graph.detectCycles()).toEqual([
      ['a', 'b', 'a'],
      ['c', 'c'],
    ]);
  });

  it('walks neighbors in id order even when edges were inserted in reverse', () => {
    const graph = createGraph();
    graph.addNode(moduleNode('root'));
    for (const id of ['m', 'a', 'z']) graph.addNode(moduleNode(id));
    for (const id of ['z', 'm', 'a']) {
      graph.addEdge({ source: 'root', target: id, type: 'IMPORTS' });
    }

    expect(graph.getNodes().map((node) => node.id)).toEqual(['a', 'm', 'root', 'z']);
    expect(graph.getDirectDependents('root')).toEqual(['a', 'm', 'z']);
    expect(graph.getTransitiveDependents('root')).toEqual(['a', 'm', 'z']);
    expect(depthFirst('root', (id) => graph.getDirectDependents(id))).toEqual([
      'root',
      'a',
      'm',
      'z',
    ]);
    expect(graph.getEdges().map((edge) => edge.target)).toEqual(['a', 'm', 'z']);
  });

  it('round-trips a deterministic JSON document', () => {
    const graph = createGraph();
    graph.addNode({
      id: 'dto:Order',
      type: 'DTO',
      name: 'Order',
      filePath: 'apps/web/src/types.ts',
      location: { line: 4, column: 1 },
      metadata: { fields: ['id', 'total'], stable: true },
    });
    graph.addNode({ id: 'fn:readOrder', type: 'FUNCTION', name: 'readOrder' });
    graph.addEdge({
      source: 'dto:Order',
      target: 'fn:readOrder',
      type: 'USES_DTO',
      evidence: ['return type'],
      confidence: 'high',
    });

    const reversed = createGraph();
    reversed.addNode({ id: 'fn:readOrder', type: 'FUNCTION', name: 'readOrder' });
    reversed.addNode({
      metadata: { stable: true, fields: ['id', 'total'] },
      location: { column: 1, line: 4 },
      filePath: 'apps/web/src/types.ts',
      name: 'Order',
      type: 'DTO',
      id: 'dto:Order',
    });
    reversed.addEdge({
      confidence: 'high',
      evidence: ['return type'],
      type: 'USES_DTO',
      target: 'fn:readOrder',
      source: 'dto:Order',
    });

    const json = graph.toJSON();
    expect(JSON.stringify(reversed.toJSON())).toBe(JSON.stringify(json));
    expect(json.schemaVersion).toBe('1.1.0');
    expect(json.nodes.map((node) => node.id)).toEqual(['dto:Order', 'fn:readOrder']);
    expect(fromJSON(json).toJSON()).toEqual(json);
    expect(fromJSON(JSON.parse(JSON.stringify(json))).getNode('dto:Order')).toEqual(
      graph.getNode('dto:Order'),
    );
  });

  it('round-trips lexical enclosure in schema 1.1.0 and rejects schema 1.0.0', () => {
    const graph = createGraph();
    graph.addNode({ id: 'function:queryFn', type: 'FUNCTION', name: 'queryFn' });
    graph.addNode({ id: 'component:Page', type: 'REACT_COMPONENT', name: 'Page' });
    graph.addEdge({
      source: 'function:queryFn',
      target: 'component:Page',
      type: 'ENCLOSED_BY',
      confidence: 'high',
      evidence: ['lexical src/page.tsx:4:16-4:30', 'owner REACT_COMPONENT Page src/page.tsx:2:1'],
    });
    const json = graph.toJSON();
    const again = graph.toJSON();
    expect(json.schemaVersion).toBe(GRAPH_SCHEMA_VERSION);
    expect(JSON.stringify(again)).toBe(JSON.stringify(json));
    expect(fromJSON(json).toJSON()).toEqual(json);
    expect(() =>
      fromJSON({ schemaVersion: '1.0.0', nodes: json.nodes, edges: json.edges }),
    ).toThrow(GraphError);
  });

  it('rejects malformed documents before they become a graph', () => {
    const validNode = { id: 'a', type: 'MODULE', name: 'A' };
    const cases: unknown[] = [
      null,
      [],
      { nodes: [], edges: [] },
      { schemaVersion: '2.0.0', nodes: [], edges: [] },
      { schemaVersion: 1, nodes: [], edges: [] },
      { schemaVersion: '1.0.0', nodes: [], edges: [], eval: 'no' },
      { schemaVersion: '1.0.0', nodes: null, edges: [] },
      { schemaVersion: '1.0.0', nodes: [{ id: 'a' }], edges: [] },
      { schemaVersion: '1.0.0', nodes: [{ ...validNode, type: 'CLASS' }], edges: [] },
      {
        schemaVersion: '1.0.0',
        nodes: [validNode, { id: 'a', type: 'MODULE', name: 'A' }],
        edges: [],
      },
      {
        schemaVersion: '1.0.0',
        nodes: [validNode],
        edges: [{ source: 'a', target: 'missing', type: 'CALLS' }],
      },
      {
        schemaVersion: '1.0.0',
        nodes: [validNode],
        edges: [
          { source: 'a', target: 'a', type: 'CALLS' },
          { source: 'a', target: 'a', type: 'CALLS' },
        ],
      },
      {
        schemaVersion: '1.0.0',
        nodes: [{ ...validNode, metadata: { run: () => 1 } }],
        edges: [],
      },
      {
        schemaVersion: '1.0.0',
        nodes: [{ ...validNode, location: { line: 0, column: 1 } }],
        edges: [],
      },
    ];

    for (const input of cases) {
      expect(() => fromJSON(input)).toThrow(GraphError);
    }

    const code = fromJSON({
      schemaVersion: '1.1.0',
      nodes: [{ ...validNode, metadata: { note: 'process.exit(1)' } }],
      edges: [],
    });
    expect(code.getNode('a')?.metadata).toEqual({ note: 'process.exit(1)' });
  });

  it('rejects a prototype key and metadata nested past 32 levels', () => {
    const graph = createGraph();
    const polluted = JSON.parse('{"__proto__":{"admin":true}}') as Record<string, unknown>;
    expect(() =>
      graph.addNode({ id: 'a', type: 'MODULE', name: 'A', metadata: polluted as never }),
    ).toThrow(/not allowed/);
    expect('admin' in {}).toBe(false);

    let deep: unknown = 'leaf';
    for (let level = 0; level < 33; level += 1) deep = { child: deep };
    expect(() =>
      graph.addNode({ id: 'a', type: 'MODULE', name: 'A', metadata: deep as never }),
    ).toThrow(/nested too deeply/);
    expect(graph.getNodes()).toEqual([]);
  });

  it('does not expose internal collections or share callers input', () => {
    const graph = createGraph();
    const metadata = { role: 'root' };
    const input: GraphNode = { id: 'a', type: 'MODULE', name: 'A', metadata };
    graph.addNode(input);
    input.name = 'changed';
    metadata.role = 'nope';
    graph.addEdge({ source: 'a', target: 'a', type: 'DEPENDS_ON', evidence: ['loop'] });

    const nodes = graph.getNodes();
    const returned = nodes[0]!;
    returned.name = 'mutated';
    returned.metadata!.role = 'mutated';
    nodes.pop();

    const edges = [...graph.getEdges()];
    (edges[0]!.evidence as string[]).push('extra');

    const dependents = [...graph.getDirectDependents('a')];
    dependents.push('z');

    const json = graph.toJSON();
    json.nodes[0]!.name = 'from-json';
    json.edges.push({ source: 'a', target: 'a', type: 'CALLS' });

    expect(graph.getNode('a')).toEqual({
      id: 'a',
      type: 'MODULE',
      name: 'A',
      metadata: { role: 'root' },
    });
    expect(graph.getEdges()).toEqual([
      { source: 'a', target: 'a', type: 'DEPENDS_ON', evidence: ['loop'] },
    ]);
    expect(graph.getDirectDependents('a')).toEqual(['a']);

    const raw = {
      schemaVersion: '1.1.0',
      nodes: [{ id: 'b', type: 'TEST', name: 'B', metadata: { ok: true } }],
      edges: [] as [],
    };
    const restored = fromJSON(raw);
    raw.nodes[0]!.name = 'later';
    raw.nodes[0]!.metadata.ok = false;
    expect(restored.getNode('b')).toEqual({
      id: 'b',
      type: 'TEST',
      name: 'B',
      metadata: { ok: true },
    });
  });

  it('traverses a long chain without recursion', () => {
    const graph = createGraph();
    const count = 10_000;
    for (let index = 0; index < count; index += 1) {
      graph.addNode(moduleNode(String(index)));
    }
    for (let index = 0; index < count - 1; index += 1) {
      graph.addEdge({ source: String(index), target: String(index + 1), type: 'DEPENDS_ON' });
    }

    const dependents = graph.getTransitiveDependents('0');
    expect(dependents).toHaveLength(count - 1);
    expect(dependents[0]).toBe('1');
    expect(dependents[count - 2]).toBe(String(count - 1));
    expect(graph.findShortestDependencyPath('0', String(count - 1))).toHaveLength(count);
    expect(depthFirst('0', (id) => graph.getDirectDependents(id))).toHaveLength(count);
    expect(graph.detectCycles()).toEqual([]);
  });
});
