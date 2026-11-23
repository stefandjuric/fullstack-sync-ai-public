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

  it('reaches a named component through lexical enclosure in semantic impact', () => {
    const graph = readerGraph();
    const impact = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      relation: 'semantic',
      maxDepth: 8,
    });
    const page = impact.impacted.find((item) => item.id === 'component:page');
    const app = impact.impacted.find((item) => item.id === 'component:app');
    expect(page?.edges.map((item) => item.type)).toEqual([
      'CONSUMES_API',
      'CALLS',
      'CALLS',
      'ENCLOSED_BY',
    ]);
    expect(app?.edges.at(-1)?.type).toBe('RENDERS');
    expect(impact.relation).toBe('semantic');
    expect(impact.relationNote).toMatch(/ENCLOSED_BY records lexical containment/);
    expect(impact.relationNote).toMatch(/IMPORTS records import reachability/);
    expect(impact.note).toMatch(/does not mean a change will break the dependent/);
  });

  it('keeps import-only dependents out of semantic impact', () => {
    const graph = readerGraph();
    const impact = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      relation: 'semantic',
      maxDepth: 8,
    });
    expect(impact.impacted.map((item) => item.id)).not.toContain('module:page');
    expect(impact.impacted.map((item) => item.id)).not.toContain('module:main');
    expect(impact.impacted.map((item) => item.id)).toContain('component:page');
  });

  it('follows import edges only in module impact', () => {
    const graph = readerGraph();
    const fromOperation = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      relation: 'module',
      maxDepth: 8,
    });
    expect(fromOperation.impacted).toEqual([]);
    expect(fromOperation.traversedCount).toBe(0);
    expect(fromOperation.boundedByDepth).toBe(false);
    const fromHelper = analyzeChangeImpact(graph, {
      nodeId: 'function:getItem',
      relation: 'module',
      maxDepth: 8,
    });
    expect(fromHelper.impacted.map((item) => item.id)).toEqual(['module:page', 'module:main']);
    expect(
      fromHelper.impacted.every((item) => item.edges.every((edge) => edge.type === 'IMPORTS')),
    ).toBe(true);
  });

  it('follows every supported edge in all impact', () => {
    const graph = readerGraph();
    const impact = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      relation: 'all',
      maxDepth: 8,
    });
    expect(impact.impacted.map((item) => item.id)).toEqual(
      expect.arrayContaining([
        'call:items',
        'function:getItem',
        'function:queryFn',
        'component:page',
        'component:app',
        'module:page',
        'module:main',
      ]),
    );
    const main = impact.impacted.find((item) => item.id === 'module:main');
    expect(
      main?.edges.every(
        (edge) => edge.type === 'IMPORTS' || edge.type === 'CALLS' || edge.type === 'CONSUMES_API',
      ),
    ).toBe(true);
    expect(main?.edges.some((edge) => edge.type === 'IMPORTS')).toBe(true);
  });

  it('uses all as the default impact relation', () => {
    const graph = readerGraph();
    const implicit = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      maxDepth: 8,
    });
    const explicit = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      relation: 'all',
      maxDepth: 8,
    });
    expect(implicit.relation).toBe('all');
    expect(implicit.impacted).toEqual(explicit.impacted);
    expect(implicit.traversedCount).toBe(explicit.traversedCount);
  });

  it('intersects relation with edgeType and does not cross into the other relation', () => {
    const graph = readerGraph();
    const semanticImports = analyzeChangeImpact(graph, {
      nodeId: 'function:getItem',
      relation: 'semantic',
      edgeType: 'IMPORTS',
      maxDepth: 8,
    });
    const moduleCalls = analyzeChangeImpact(graph, {
      nodeId: 'function:getItem',
      relation: 'module',
      edgeType: 'CALLS',
      maxDepth: 8,
    });
    const enclosed = analyzeChangeImpact(graph, {
      nodeId: 'function:queryFn',
      relation: 'semantic',
      edgeType: 'ENCLOSED_BY',
      maxDepth: 8,
    });
    expect(semanticImports.impacted).toEqual([]);
    expect(semanticImports.filtersIntersect).toBe(true);
    expect(moduleCalls.impacted).toEqual([]);
    expect(enclosed.impacted.map((item) => item.id)).toEqual(['component:page']);
    expect(enclosed.impacted[0]?.edges.map((item) => item.type)).toEqual(['ENCLOSED_BY']);
    expect(enclosed.boundedByDepth).toBe(false);
  });

  it('pages semantic impact and honors maxDepth', () => {
    const graph = readerGraph();
    const page = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      relation: 'semantic',
      limit: 1,
      offset: 1,
      maxDepth: 8,
    });
    expect(page.pagination.truncated).toBe(true);
    expect(page.impacted).toHaveLength(1);
    expect(page.impacted[0]?.path.length).toBe((page.impacted[0]?.distance ?? 0) + 1);
    const shallow = analyzeChangeImpact(graph, {
      nodeId: 'operation:GET /api/items',
      relation: 'semantic',
      maxDepth: 1,
    });
    expect(shallow.impacted.map((item) => item.type)).toEqual(['API_CALL']);
    expect(shallow.boundedByDepth).toBe(true);
  });

  it('rejects an unknown impact relation', () => {
    const graph = readerGraph();
    expect(() =>
      analyzeChangeImpact(graph, {
        nodeId: 'operation:GET /api/items',
        relation: 'imports' as 'all',
      }),
    ).toThrow(/relation/);
  });
});

function readerGraph(): ProjectGraphSnapshot {
  return snapshot(
    [
      node('operation:GET /api/items', 'API_OPERATION', 'GET /api/items'),
      node('call:items', 'API_CALL', 'GET /api/items'),
      node('function:getItem', 'FUNCTION', 'getItem'),
      node('function:queryFn', 'FUNCTION', 'queryFn'),
      node('component:page', 'REACT_COMPONENT', 'Page'),
      node('component:app', 'REACT_COMPONENT', 'App'),
      node('module:page', 'MODULE', 'page.tsx'),
      node('module:main', 'MODULE', 'main.tsx'),
    ],
    [
      edge('operation:GET /api/items', 'call:items', 'CONSUMES_API', ['consumes']),
      edge('call:items', 'function:getItem', 'CALLS', ['enclosing getItem']),
      edge('function:getItem', 'function:queryFn', 'CALLS', ['call queryFn']),
      edge('function:queryFn', 'component:page', 'ENCLOSED_BY', ['lexical queryFn', 'owner Page']),
      edge('component:page', 'component:app', 'RENDERS', ['jsx Page']),
      edge('function:getItem', 'module:page', 'IMPORTS', ['import getItem']),
      edge('module:page', 'module:main', 'IMPORTS', ['import page']),
    ],
  );
}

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
    schemaVersion: '1.1.0',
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
        classification: 'unknown',
        classificationEvidence: ['symbol is missing'],
      },
    ],
    diagnosticCounts: {
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 0,
      unknown: 1,
    },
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
