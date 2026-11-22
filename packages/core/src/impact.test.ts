import type { GraphEdge, GraphNode } from '@fssync/graph';
import { describe, expect, it } from 'vitest';
import { analyzeChangeImpact } from './impact.js';
import type { ProjectGraphSnapshot } from './project-graph.js';

describe('analyzeChangeImpact', () => {
  it('returns direct dependents and keeps the longer chain for a deeper query', () => {
    const graph = snapshot(
      [
        node('operation:GET /api/items', 'API_OPERATION', 'GET /api/items'),
        node('call:items', 'API_CALL', 'GET /api/items'),
        node('function:load', 'FUNCTION', 'load'),
        node('component:page', 'REACT_COMPONENT', 'Page'),
      ],
      [
        edge('operation:GET /api/items', 'call:items', 'CONSUMES_API', ['consumes']),
        edge('call:items', 'function:load', 'CALLS', ['enclosing load']),
        edge('function:load', 'component:page', 'CALLS', ['call page']),
      ],
    );
    const direct = analyzeChangeImpact(graph, { nodeId: 'operation:GET /api/items', maxDepth: 1 });
    expect(direct.impacted.map((item) => item.name)).toEqual(['GET /api/items']);
    expect(direct.impacted[0]?.distance).toBe(1);
    expect(direct.boundedByDepth).toBe(true);
    const full = analyzeChangeImpact(graph, { nodeId: 'operation:GET /api/items', maxDepth: 5 });
    expect(full.impacted.map((item) => item.name)).toEqual(['GET /api/items', 'load', 'Page']);
    expect(full.impacted[2]?.path.map((item) => item.name)).toEqual([
      'GET /api/items',
      'GET /api/items',
      'load',
      'Page',
    ]);
    expect(full.impacted[2]?.edges.map((item) => item.type)).toEqual([
      'CONSUMES_API',
      'CALLS',
      'CALLS',
    ]);
    expect(full.impacted[2]?.edges[1]?.evidence).toEqual(['enclosing load']);
    expect(full.start?.id).toBe('operation:GET /api/items');
    expect(full.impacted.some((item) => item.id === full.start?.id)).toBe(false);
  });

  it('keeps the shortest path when another path is longer', () => {
    const graph = snapshot(
      [node('a', 'FUNCTION', 'a'), node('b', 'FUNCTION', 'b'), node('d', 'FUNCTION', 'd')],
      [
        edge('a', 'd', 'CALLS', ['direct']),
        edge('a', 'b', 'CALLS', ['long']),
        edge('b', 'd', 'CALLS', ['long']),
      ],
    );
    const impact = analyzeChangeImpact(graph, { nodeId: 'a', maxDepth: 5 });
    const target = impact.impacted.find((item) => item.id === 'd');
    expect(target?.distance).toBe(1);
    expect(target?.path.map((item) => item.id)).toEqual(['a', 'd']);
    expect(target?.edges.map((item) => item.type)).toEqual(['CALLS']);
  });

  it('chooses the smaller id when two shortest paths diverge', () => {
    const graph = snapshot(
      [
        node('a', 'FUNCTION', 'a'),
        node('c', 'FUNCTION', 'c'),
        node('b', 'FUNCTION', 'b'),
        node('d', 'FUNCTION', 'd'),
      ],
      [
        edge('a', 'b', 'CALLS', ['b']),
        edge('a', 'c', 'CALLS', ['c']),
        edge('b', 'd', 'CALLS', ['from b']),
        edge('c', 'd', 'CALLS', ['from c']),
      ],
    );
    const again = analyzeChangeImpact(graph, { nodeId: 'a' });
    const impact = analyzeChangeImpact(graph, { nodeId: 'a' });
    const target = impact.impacted.find((item) => item.id === 'd');
    expect(target?.path.map((item) => item.id)).toEqual(['a', 'b', 'd']);
    expect(target?.edges[0]?.evidence).toEqual(['b']);
    expect(impact.impacted).toEqual(again.impacted);
  });

  it('stops a cycle without repeating the start', () => {
    const graph = snapshot(
      [node('a', 'FUNCTION', 'a'), node('b', 'FUNCTION', 'b')],
      [edge('a', 'b', 'CALLS', ['forward']), edge('b', 'a', 'CALLS', ['back'])],
    );
    const impact = analyzeChangeImpact(graph, { nodeId: 'a', maxDepth: 10 });
    expect(impact.impacted.map((item) => item.id)).toEqual(['b']);
    expect(impact.impacted[0]?.path.map((item) => item.id)).toEqual(['a', 'b']);
    expect(impact.boundedByDepth).toBe(false);
  });

  it('records one node when duplicate edges share a target', () => {
    const graph = snapshot(
      [node('a', 'FUNCTION', 'a'), node('b', 'FUNCTION', 'b')],
      [
        edge('a', 'b', 'CALLS', ['second']),
        edge('a', 'b', 'CALLS', ['first']),
        edge('a', 'b', 'REFERENCES', ['mention']),
      ],
    );
    const impact = analyzeChangeImpact(graph, { nodeId: 'a' });
    expect(impact.impacted).toHaveLength(1);
    expect(impact.impacted[0]?.edges).toEqual([
      { type: 'CALLS', evidence: ['first'], confidence: 'high' },
    ]);
  });

  it('filters returned nodes by type and still walks through other types', () => {
    const graph = chain();
    const impact = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      nodeType: 'FUNCTION',
    });
    expect(impact.traversedCount).toBe(3);
    expect(impact.impacted.map((item) => item.name)).toEqual(['load']);
    expect(impact.impacted[0]?.path.map((item) => item.type)).toEqual([
      'API_OPERATION',
      'API_CALL',
      'FUNCTION',
    ]);
  });

  it('lets edgeType constrain the walk', () => {
    const graph = chain();
    const impact = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      edgeType: 'CONSUMES_API',
    });
    expect(impact.edgeTypeConstrainsTraversal).toBe(true);
    expect(impact.impacted.map((item) => item.type)).toEqual(['API_CALL']);
    expect(impact.boundedByDepth).toBe(false);
  });

  it('pages the impacted nodes without shortening a returned path', () => {
    const graph = chain();
    const first = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      limit: 1,
      offset: 0,
    });
    const second = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      limit: 1,
      offset: 1,
    });
    expect(first.pagination).toMatchObject({ returned: 1, omitted: 2, truncated: true });
    expect(second.impacted).toHaveLength(1);
    expect(second.impacted[0]?.path.length).toBe((second.impacted[0]?.distance ?? 0) + 1);
    expect(first.impacted[0]?.id).not.toBe(second.impacted[0]?.id);
  });

  it('reports an unknown node and rejects an invalid depth', () => {
    const graph = chain();
    const missing = analyzeChangeImpact(graph, { nodeId: 'function:missing' });
    expect(missing.found).toBe(false);
    expect(missing.impacted).toEqual([]);
    expect(missing.message).toMatch(/function:missing/);
    expect(() =>
      analyzeChangeImpact(graph, { nodeId: 'operation:GET /api/items', maxDepth: 0 }),
    ).toThrow(/maxDepth/);
  });

  it('keeps a reference edge distinct from a call', () => {
    const graph = snapshot(
      [node('a', 'FUNCTION', 'a'), node('b', 'FUNCTION', 'b')],
      [edge('a', 'b', 'REFERENCES', ['reference'])],
    );
    const impact = analyzeChangeImpact(graph, { nodeId: 'a' });
    expect(impact.impacted[0]?.edges[0]?.type).toBe('REFERENCES');
  });
});

function chain(): ProjectGraphSnapshot {
  return snapshot(
    [
      node('operation:GET /api/items', 'API_OPERATION', 'GET /api/items'),
      node('call:items', 'API_CALL', 'GET /api/items'),
      node('function:load', 'FUNCTION', 'load'),
      node('component:page', 'REACT_COMPONENT', 'Page'),
    ],
    [
      edge('operation:GET /api/items', 'call:items', 'CONSUMES_API', ['consumes']),
      edge('call:items', 'function:load', 'CALLS', ['enclosing load']),
      edge('function:load', 'component:page', 'CALLS', ['call page']),
    ],
  );
}

function snapshot(nodes: GraphNode[], edges: GraphEdge[]): ProjectGraphSnapshot {
  return {
    schemaVersion: '1.0.0',
    analysisDurationMs: 0,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    linkedCalls: 0,
    nodes,
    edges,
    omissions: [
      { file: 'web/src/api.ts', line: 2, column: 3, reason: 'ambiguous', detail: 'two operations' },
    ],
    diagnostics: [
      {
        source: 'structure',
        file: 'web/src/api.ts',
        line: 4,
        column: 5,
        reason: 'unresolved-callee',
        detail: 'Call of selector does not resolve.',
      },
    ],
  };
}

function node(id: string, type: GraphNode['type'], name: string): GraphNode {
  return { id, type, name };
}

function edge(
  source: string,
  target: string,
  type: GraphEdge['type'],
  evidence: string[],
): GraphEdge {
  return { source, target, type, evidence, confidence: 'high' };
}
