import type { GraphEdge, GraphNode, ProjectGraphSnapshot, SymbolSpan } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import { assembleTaskContext, TaskContextError } from './index.js';

const PAGE = 'web/src/ExplorePage.tsx';
const COVER = 'web/src/BookCover.tsx';
const API = 'web/src/publicContent.ts';

describe('task context', () => {
  it('resolves an exact symbol name to one seed', () => {
    const result = assemble(graph(), {
      symbols: ['ExplorePage'],
      direction: 'dependencies',
      characterBudget: 100_000,
    });
    expect(result.seeds.resolved.map((seed) => seed.nodeId)).toEqual(['component:ExplorePage']);
    expect(result.seeds.ambiguous).toEqual([]);
    expect(result.seeds.missing).toEqual([]);
    expect(result.descriptionUsedForRetrieval).toBe(false);
  });

  it('resolves a symbol when the file is qualified', () => {
    const result = assemble(graph(), {
      symbols: [{ name: 'helper', file: API }],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    expect(result.seeds.resolved).toEqual([
      { kind: 'symbol', input: `helper @ ${API}`, nodeId: 'function:helper-api' },
    ]);
    expect(result.seeds.ambiguous).toEqual([]);
  });

  it('lists every match and does not expand an ambiguous symbol', () => {
    const result = assemble(graph(), {
      symbols: ['helper'],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    expect(result.seeds.resolved).toEqual([]);
    expect(result.seeds.ambiguous[0]?.matches.map((match) => match.nodeId)).toEqual([
      'function:helper-api',
      'function:helper-page',
    ]);
    expect(result.nodes.map((node) => node.id)).toEqual([
      'function:helper-api',
      'function:helper-page',
    ]);
    expect(result.nodes.every((node) => node.role === 'ambiguous-match')).toBe(true);
    expect(result.relationships).toEqual([]);
  });

  it('reports a missing node id and a missing operation', () => {
    const result = assemble(graph(), {
      nodeIds: ['function:missing'],
      operations: ['GET /api/missing'],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    expect(result.seeds.missing.map((seed) => seed.kind)).toEqual(['nodeId', 'operation']);
    expect(result.seeds.missing[0]?.message).toContain('function:missing');
    expect(result.seeds.missing[1]?.message).toContain('operation:GET /api/missing');
    expect(result.nodes).toEqual([]);
  });

  it('resolves GET /api/items from a method and path', () => {
    const result = assemble(graph(), {
      operations: [{ method: 'get', path: '/api/items' }],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    expect(result.seeds.resolved).toEqual([
      { kind: 'operation', input: 'GET /api/items', nodeId: 'operation:GET /api/items' },
    ]);
    expect(result.operations).toEqual([
      {
        method: 'GET',
        path: '/api/items',
        operationId: 'ListItems',
        parameters: [],
        requestBodyRequired: null,
        responseStatuses: ['200'],
      },
    ]);
  });

  it('expands two resolved seeds', () => {
    const result = assemble(graph(), {
      nodeIds: ['component:ExplorePage', 'function:getFeed'],
      direction: 'dependencies',
      characterBudget: 100_000,
    });
    expect(result.seeds.resolved).toHaveLength(2);
    expect(result.nodes.some((node) => node.id === 'operation:GET /api/items')).toBe(true);
  });

  it('walks dependencies toward the operation and dependents toward the page', () => {
    const dependencies = assemble(graph(), {
      symbols: [{ name: 'ExplorePage', file: PAGE }],
      direction: 'dependencies',
      characterBudget: 100_000,
    });
    expect(dependencies.nodes.map((node) => node.id)).toContain('operation:GET /api/items');
    expect(
      dependencies.nodes.find((node) => node.id === 'operation:GET /api/items')?.provenance[0]
        ?.direction,
    ).toBe('dependencies');
    const dependents = assemble(graph(), {
      operations: ['GET /api/items'],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    expect(dependents.nodes.map((node) => node.id)).toContain('component:ExplorePage');
    expect(dependents.nodes.map((node) => node.id)).not.toContain('component:BookCover');
    expect(dependents.direction).toBe('dependents');
  });

  it('stops past the depth bound and visits a cycle once', () => {
    const bounded = assemble(graph(), {
      operations: ['GET /api/items'],
      direction: 'dependents',
      maxDepth: 1,
      characterBudget: 100_000,
    });
    expect(bounded.retrieval.boundedByDepth).toBe(true);
    expect(bounded.retrieval.unretrievedBeyondDepth).toBeGreaterThan(0);
    expect(bounded.nodes.map((node) => node.id)).toEqual([
      'operation:GET /api/items',
      'call:items',
    ]);
    const cycled = assemble(cycle(), {
      nodeIds: ['function:a'],
      direction: 'dependents',
      maxDepth: 5,
      characterBudget: 100_000,
    });
    const seen = cycled.nodes.map((node) => node.id);
    expect(seen).toEqual(['function:a', 'function:b']);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('keeps a provenance entry from each seed on one node', () => {
    const result = assemble(graph(), {
      nodeIds: ['operation:GET /api/items', 'function:getFeed'],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    const page = result.nodes.find((node) => node.id === 'component:ExplorePage');
    expect(page?.provenance.map((item) => item.seedId).sort()).toEqual([
      'function:getFeed',
      'operation:GET /api/items',
    ]);
    expect(page?.role).toBe('retrieved');
    expect(result.nodes.filter((node) => node.id === 'component:ExplorePage')).toHaveLength(1);
  });

  it('excludes a BookCover diagnostic outside the walk by scope', () => {
    const result = assemble(graph(), {
      operations: ['GET /api/items'],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    expect(result.diagnostics.map((item) => item.file)).not.toContain(COVER);
    expect(result.diagnosticSummary.excludedByScope).toBeGreaterThan(0);
    expect(result.diagnosticSummary.globalCount).toBeGreaterThan(
      result.diagnosticSummary.returnedCount,
    );
  });

  it('marks a diagnostic inside a span as symbol-owned and one outside it as file-owned', () => {
    const result = assemble(graph(), {
      symbols: [{ name: 'ExplorePage', file: PAGE }],
      direction: 'dependents',
      maxDepth: 1,
      characterBudget: 100_000,
    });
    const owned = result.diagnostics.find((item) => item.detail === 'inside page');
    const loose = result.diagnostics.find((item) => item.detail === 'outside page');
    expect(owned).toMatchObject({ ownership: 'symbol', ownerNodeId: 'component:ExplorePage' });
    expect(loose).toMatchObject({ ownership: 'file', ownerNodeId: null });
  });

  it('keeps unresolved-local diagnostics and counts excluded framework diagnostics', () => {
    const result = assemble(graph(), {
      symbols: [{ name: 'ExplorePage', file: PAGE }],
      direction: 'dependents',
      maxDepth: 1,
      classifications: ['unresolved-local'],
      characterBudget: 100_000,
    });
    expect(result.diagnostics.map((item) => item.classification)).toEqual([
      'unresolved-local',
      'unresolved-local',
    ]);
    expect(result.diagnosticSummary.excludedByClassification).toBe(1);
    expect(result.diagnostics[0]?.classificationEvidence).toEqual(['local call']);
  });

  it('ranks seeds before farther nodes and unresolved-local before framework-boundary', () => {
    const result = assemble(graph(), {
      operations: ['GET /api/items'],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    expect(result.nodes.map((node) => node.role)).toEqual([
      'seed',
      'retrieved',
      'retrieved',
      'retrieved',
      'retrieved',
    ]);
    expect(result.nodes.map((node) => node.distance)).toEqual([0, 1, 2, 3, 4]);
    const ranked = assemble(graph(), {
      symbols: [{ name: 'ExplorePage', file: PAGE }],
      direction: 'dependents',
      maxDepth: 1,
      characterBudget: 100_000,
    });
    expect(ranked.diagnostics.map((item) => item.classification)).toEqual([
      'unresolved-local',
      'unresolved-local',
      'framework-boundary',
    ]);
  });

  it('omits a whole diagnostic when the character budget is tight', () => {
    const full = assemble(graph(), {
      operations: ['GET /api/items'],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    const tight = assemble(graph(), {
      operations: ['GET /api/items'],
      direction: 'dependents',
      characterBudget: full.retrieval.serializedCharacters - 200,
    });
    expect(tight.retrieval.budgetTruncated).toBe(true);
    expect(tight.retrieval.serializedCharacters).toBeLessThanOrEqual(
      tight.retrieval.characterBudget,
    );
    expect(tight.diagnosticSummary.excludedByBudget).toBeGreaterThan(0);
    expect(tight.seeds.resolved).toEqual(full.seeds.resolved);
    expect(JSON.stringify(tight)).not.toContain('LONG-DIAGNOSTIC-DETAIL');
    expect(() => JSON.parse(JSON.stringify(tight))).not.toThrow();
  });

  it('rejects a budget of 32 characters', () => {
    expect(() =>
      assemble(graph(), {
        operations: ['GET /api/items'],
        direction: 'dependents',
        characterBudget: 32,
      }),
    ).toThrow(TaskContextError);
    expect(() =>
      assemble(graph(), {
        operations: ['GET /api/items'],
        direction: 'dependents',
        characterBudget: 32,
      }),
    ).toThrow(/minimum context envelope/);
  });

  it('stringifies two assemblies to the same text', () => {
    const request = {
      symbols: [{ name: 'ExplorePage', file: PAGE }],
      direction: 'both' as const,
      characterBudget: 100_000,
    };
    const first = assemble(graph(), request);
    const second = assemble(graph(), request);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.retrieval.serializedCharacters).toBe(JSON.stringify(first).length);
  });

  it('rejects an absolute file seed without echoing the sentinel path', () => {
    const sentinel = '/tmp/fssync-secret-machine-path';
    expect(() =>
      assemble(graph(), { files: [sentinel], direction: 'dependents', characterBudget: 100_000 }),
    ).toThrow(/project-relative path/);
    try {
      assemble(graph(), { files: [sentinel], direction: 'dependents', characterBudget: 100_000 });
    } catch (error) {
      expect(error).toBeInstanceOf(TaskContextError);
      expect((error as Error).message).not.toContain(sentinel);
    }
  });

  it('redacts a bearer token in evidence', () => {
    const snapshot = graph();
    const rendered = snapshot.edges.find((item) => item.target === 'component:HomePage');
    if (!rendered) throw new Error('missing render edge');
    rendered.evidence = ['Bearer fssync_syn_secret_secretvalue'];
    const result = assemble(snapshot, {
      nodeIds: ['component:ExplorePage'],
      direction: 'dependents',
      relation: 'all',
      characterBudget: 100_000,
    });
    expect(JSON.stringify(result)).not.toContain('fssync_syn_secret_secretvalue');
    expect(JSON.stringify(result)).toContain('[redacted]');
  });

  it('does not change node ids when the description changes', () => {
    const first = assemble(graph(), {
      description: 'inspect explore search',
      symbols: ['ExplorePage'],
      direction: 'dependencies',
      characterBudget: 100_000,
    });
    const second = assemble(graph(), {
      description: 'unrelated wording',
      symbols: ['ExplorePage'],
      direction: 'dependencies',
      characterBudget: 100_000,
    });
    expect(first.description).toBe('inspect explore search');
    expect(first.nodes.map((node) => node.id)).toEqual(second.nodes.map((node) => node.id));
    expect(first.descriptionUsedForRetrieval).toBe(false);
  });

  it('does not cross IMPORTS unless relation is all', () => {
    const semantic = assemble(graph(), {
      nodeIds: ['module:api'],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    expect(semantic.nodes.map((node) => node.id)).toEqual(['module:api']);
    expect(semantic.relation).toBe('semantic');
    const all = assemble(graph(), {
      nodeIds: ['module:api'],
      direction: 'dependents',
      relation: 'all',
      characterBudget: 100_000,
    });
    expect(all.nodes.map((node) => node.id)).toContain('module:page');
  });

  it('keeps both seeds when a tight budget drops a retrieved node', () => {
    const snapshot = chain('x'.repeat(800));
    snapshot.nodes.push(node('function:other', 'FUNCTION', 'other', 'other.ts', 1));
    snapshot.nodeCount = snapshot.nodes.length;
    const request = {
      nodeIds: ['function:n0', 'function:other'],
      direction: 'dependents' as const,
    };
    const full = assemble(snapshot, { ...request, characterBudget: 100_000 });
    const tight = assemble(snapshot, {
      ...request,
      characterBudget: full.retrieval.serializedCharacters - 500,
    });
    expect(tight.retrieval.budgetTruncated).toBe(true);
    expect(tight.seeds.resolved.map((seed) => seed.nodeId).sort()).toEqual([
      'function:n0',
      'function:other',
    ]);
    expect(
      tight.nodes
        .filter((node) => node.role === 'seed')
        .map((node) => node.id)
        .sort(),
    ).toEqual(['function:n0', 'function:other']);
    expect(tight.retrieval.omittedByBudget.nodes).toBeGreaterThan(0);
    expectClosed(tight);
    expect(accounted(tight)).toBe(tight.diagnosticSummary.globalCount);
  });

  it('drops a whole provenance path instead of slicing its evidence', () => {
    const evidence = `PATH-EVIDENCE-${'x'.repeat(3000)}`;
    const snapshot = chain(evidence);
    const full = assemble(snapshot, {
      nodeIds: ['function:n0'],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    const tight = assemble(snapshot, {
      nodeIds: ['function:n0'],
      direction: 'dependents',
      characterBudget: full.retrieval.serializedCharacters - 1000,
    });
    expect(tight.retrieval.budgetTruncated).toBe(true);
    expect(tight.nodes.some((node) => node.id === 'function:n4')).toBe(false);
    const evidences = tight.nodes.flatMap((node) =>
      node.provenance.flatMap((item) => item.edges.flatMap((edge) => edge.evidence)),
    );
    expect(evidences.length).toBeGreaterThan(0);
    expect(evidences.every((item) => item === evidence)).toBe(true);
    expectClosed(tight);
  });

  it('counts omitted analysis notes as the budget drops them', () => {
    const snapshot = graph();
    snapshot.diagnostics = [];
    snapshot.diagnosticCounts = {
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 0,
      unknown: 0,
    };
    snapshot.omissions = Array.from({ length: 6 }, (_, index) => ({
      file: API,
      line: index + 1,
      column: 1,
      reason: 'ambiguous',
      detail: `OMISSION-${index}-${'y'.repeat(500)}`,
    }));
    const full = assemble(snapshot, {
      nodeIds: ['function:getFeed'],
      direction: 'dependents',
      maxDepth: 1,
      characterBudget: 100_000,
    });
    const tight = assemble(snapshot, {
      nodeIds: ['function:getFeed'],
      direction: 'dependents',
      maxDepth: 1,
      characterBudget: full.retrieval.serializedCharacters - 400,
    });
    const again = assemble(snapshot, {
      nodeIds: ['function:getFeed'],
      direction: 'dependents',
      maxDepth: 1,
      characterBudget: full.retrieval.serializedCharacters - 400,
    });
    expect(tight.retrieval.budgetTruncated).toBe(true);
    expect(tight.retrieval.omittedByBudget.analysisOmissions).toBe(
      full.analysisOmissions.length - tight.analysisOmissions.length,
    );
    expect(tight.retrieval.omittedByBudget.analysisOmissions).toBeGreaterThan(0);
    for (const item of tight.analysisOmissions) {
      expect(full.analysisOmissions.some((original) => original.detail === item.detail)).toBe(true);
    }
    expect(JSON.stringify(tight)).toBe(JSON.stringify(again));
    expect(tight.retrieval.serializedCharacters).toBeLessThanOrEqual(
      tight.retrieval.characterBudget,
    );
    expect(() => JSON.parse(JSON.stringify(tight))).not.toThrow();
  });

  it('rejects a one-byte envelope before emitting partial JSON', () => {
    expect(() =>
      assemble(
        graph(),
        { operations: ['GET /api/items'], direction: 'dependents', characterBudget: 100_000 },
        { maxUtf8Bytes: 1 },
      ),
    ).toThrow(/UTF-8 response limit of 1 bytes cannot hold the minimum context envelope/);
  });

  it('drops whole items when multibyte text exceeds the UTF-8 byte cap', () => {
    const snapshot = graph();
    const detail = '你'.repeat(400);
    snapshot.diagnostics.push(diagnostic(PAGE, 41, 'framework-boundary', detail));
    snapshot.diagnosticCounts['framework-boundary'] += 1;
    const full = assemble(
      snapshot,
      {
        symbols: [{ name: 'ExplorePage', file: PAGE }],
        direction: 'dependents',
        maxDepth: 1,
        characterBudget: 200_000,
      },
      { maxUtf8Bytes: 200_000 },
    );
    const bytes = new TextEncoder().encode(JSON.stringify(full)).length;
    expect(bytes).toBeGreaterThan(full.retrieval.serializedCharacters);
    const tight = assemble(
      snapshot,
      {
        symbols: [{ name: 'ExplorePage', file: PAGE }],
        direction: 'dependents',
        maxDepth: 1,
        characterBudget: full.retrieval.serializedCharacters,
      },
      { maxUtf8Bytes: bytes - 80 },
    );
    expect(tight.retrieval.budgetTruncated).toBe(true);
    expect(tight.retrieval.serializedCharacters).toBeLessThanOrEqual(
      tight.retrieval.characterBudget,
    );
    expect(new TextEncoder().encode(JSON.stringify(tight)).length).toBeLessThanOrEqual(bytes - 80);
    const details = tight.diagnostics.map((item) => item.detail);
    expect(details.includes(detail) || details.every((item) => !item.includes('你'))).toBe(true);
    expect(JSON.stringify(tight)).toBe(
      JSON.stringify(
        assemble(
          snapshot,
          {
            symbols: [{ name: 'ExplorePage', file: PAGE }],
            direction: 'dependents',
            maxDepth: 1,
            characterBudget: full.retrieval.serializedCharacters,
          },
          { maxUtf8Bytes: bytes - 80 },
        ),
      ),
    );
    expectClosed(tight);
  });

  it('redacts a secret and an absolute path in the description', () => {
    const secret = 'fssync_syn_secret_descriptionsecret';
    const sentinel = '/home/devuser/secret-machine/task';
    const result = assemble(graph(), {
      description: `Bearer ${secret} in ${sentinel}`,
      symbols: ['ExplorePage'],
      direction: 'dependencies',
      characterBudget: 100_000,
    });
    const text = JSON.stringify(result);
    expect(text).not.toContain(secret);
    expect(text).not.toContain(sentinel);
    expect(result.description).toContain('[redacted]');
    expect(result.description).toContain('[redacted-path]');
    expect(result.descriptionUsedForRetrieval).toBe(false);
    expect(result.nodes.map((node) => node.id)).toContain('component:ExplorePage');
  });

  it('rejects an absolute symbol file and a parent segment without echoing them', () => {
    const sentinel = '/tmp/fssync-secret-symbol-path';
    expect(() =>
      assemble(graph(), {
        symbols: [{ name: 'ExplorePage', file: sentinel }],
        direction: 'dependents',
        characterBudget: 100_000,
      }),
    ).toThrow(/project-relative path/);
    expect(() =>
      assemble(graph(), {
        files: ['web/../secret.ts'],
        direction: 'dependents',
        characterBudget: 100_000,
      }),
    ).toThrow(/project-relative path/);
    const windows = 'C:/Users/secret/file.ts';
    let message = '';
    try {
      assemble(graph(), {
        symbols: [{ name: 'ExplorePage', file: sentinel }],
        files: [windows],
        direction: 'dependents',
        characterBudget: 100_000,
      });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toMatch(/project-relative path/);
    expect(message).not.toContain(sentinel);
    expect(message).not.toContain(windows);
  });

  it('keeps diagnostic scope, classification, and budget counts disjoint', () => {
    const result = assemble(graph(), {
      symbols: [{ name: 'ExplorePage', file: PAGE }],
      direction: 'dependents',
      maxDepth: 1,
      classifications: ['unresolved-local'],
      characterBudget: 100_000,
    });
    expect(accounted(result)).toBe(result.diagnosticSummary.globalCount);
    expect(result.diagnosticSummary.taskScopedCount).toBeGreaterThan(
      result.diagnosticSummary.returnedCount,
    );
  });
});

function assemble(
  snapshot: ProjectGraphSnapshot,
  request: Parameters<typeof assembleTaskContext>[1],
  options?: Parameters<typeof assembleTaskContext>[2],
) {
  return assembleTaskContext(snapshot, request, {
    ...options,
    operations: [
      {
        method: 'GET',
        path: '/api/items',
        operationId: 'ListItems',
        parameters: [],
        requestBodyRequired: null,
        responseStatuses: ['200'],
      },
    ],
  });
}

function graph(): ProjectGraphSnapshot {
  const nodes = [
    node('operation:GET /api/items', 'API_OPERATION', 'GET /api/items'),
    node('call:items', 'API_CALL', 'GET /api/items', API, 12),
    node('function:getFeed', 'FUNCTION', 'getFeed', API, 10),
    node('function:helper-api', 'FUNCTION', 'helper', API, 30),
    node('function:helper-page', 'FUNCTION', 'helper', PAGE, 4),
    node('component:ExplorePage', 'REACT_COMPONENT', 'ExplorePage', PAGE, 10),
    node('component:BookCover', 'REACT_COMPONENT', 'BookCover', COVER, 1),
    node('component:HomePage', 'REACT_COMPONENT', 'HomePage', 'web/src/HomePage.tsx', 1),
    node('module:api', 'MODULE', API, API, 1),
    node('module:page', 'MODULE', PAGE, PAGE, 1),
  ];
  const edges: GraphEdge[] = [
    edge('operation:GET /api/items', 'call:items', 'CONSUMES_API'),
    edge('call:items', 'function:getFeed', 'CALLS'),
    edge('function:getFeed', 'component:ExplorePage', 'CALLS'),
    edge('component:BookCover', 'component:ExplorePage', 'RENDERS'),
    edge('component:ExplorePage', 'component:HomePage', 'RENDERS'),
    edge('function:helper-api', 'function:helper-page', 'CALLS'),
    edge('module:api', 'module:page', 'IMPORTS'),
  ];
  const spans: SymbolSpan[] = [
    { nodeId: 'component:ExplorePage', file: PAGE, line: 10, column: 1, endLine: 30, endColumn: 1 },
    { nodeId: 'function:helper-page', file: PAGE, line: 4, column: 1, endLine: 8, endColumn: 1 },
  ];
  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 4,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    linkedCalls: 1,
    nodes,
    edges,
    omissions: [
      {
        file: API,
        line: 2,
        column: 1,
        reason: 'ambiguous',
        detail: 'Bearer sk_test_omissionvalue',
      },
    ],
    diagnostics: [
      diagnostic(PAGE, 12, 'unresolved-local', 'inside page'),
      diagnostic(PAGE, 40, 'unresolved-local', 'outside page'),
      diagnostic(PAGE, 18, 'framework-boundary', 'setter'),
      diagnostic(COVER, 3, 'framework-boundary', 'cover setter'),
      diagnostic(API, 14, 'framework-boundary', `LONG-DIAGNOSTIC-DETAIL ${'x'.repeat(400)}`),
    ],
    diagnosticCounts: {
      'framework-boundary': 3,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 2,
      unknown: 0,
    },
    symbolSpans: spans,
  };
}

function cycle(): ProjectGraphSnapshot {
  const nodes = [
    node('function:a', 'FUNCTION', 'a', 'a.ts', 1),
    node('function:b', 'FUNCTION', 'b', 'b.ts', 1),
  ];
  const edges = [
    edge('function:a', 'function:b', 'CALLS'),
    edge('function:b', 'function:a', 'CALLS'),
  ];
  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 1,
    nodeCount: 2,
    edgeCount: 2,
    linkedCalls: 0,
    nodes,
    edges,
    omissions: [],
    diagnostics: [],
    diagnosticCounts: {
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 0,
      unknown: 0,
    },
    symbolSpans: [],
  };
}

function node(
  id: string,
  type: GraphNode['type'],
  name: string,
  filePath?: string,
  line?: number,
): GraphNode {
  return {
    id,
    type,
    name,
    ...(filePath ? { filePath, location: { line: line ?? 1, column: 1 } } : {}),
  };
}

function edge(
  source: string,
  target: string,
  type: GraphEdge['type'],
  evidence?: string[],
): GraphEdge {
  return { source, target, type, ...(evidence ? { evidence } : {}) };
}

function expectClosed(result: ReturnType<typeof assemble>): void {
  const ids = new Set(result.nodes.map((node) => node.id));
  for (const node of result.nodes) {
    for (const item of node.provenance) {
      for (const step of item.path) expect(ids.has(step.id)).toBe(true);
      for (const edge of item.edges) {
        expect(ids.has(edge.source)).toBe(true);
        expect(ids.has(edge.target)).toBe(true);
      }
    }
  }
  for (const relation of result.relationships) {
    expect(ids.has(relation.source)).toBe(true);
    expect(ids.has(relation.target)).toBe(true);
  }
  for (const item of result.diagnostics) {
    if (item.ownerNodeId !== null) expect(ids.has(item.ownerNodeId)).toBe(true);
  }
  expect(result.retrieval.serializedCharacters).toBe(JSON.stringify(result).length);
  expect(result.retrieval.serializedCharacters).toBeLessThanOrEqual(
    result.retrieval.characterBudget,
  );
}

function accounted(result: ReturnType<typeof assemble>): number {
  const summary = result.diagnosticSummary;
  return (
    summary.excludedByScope +
    summary.excludedByClassification +
    summary.returnedCount +
    summary.excludedByBudget
  );
}

function chain(evidence: string): ProjectGraphSnapshot {
  const nodes = [0, 1, 2, 3, 4].map((index) =>
    node(`function:n${index}`, 'FUNCTION', `n${index}`, `n${index}.ts`, 1),
  );
  const edges = [0, 1, 2, 3].map((index) =>
    edge(`function:n${index}`, `function:n${index + 1}`, 'CALLS', [evidence]),
  );
  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 1,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    linkedCalls: 0,
    nodes,
    edges,
    omissions: [],
    diagnostics: [],
    diagnosticCounts: {
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 0,
      unknown: 0,
    },
    symbolSpans: [],
  };
}

function diagnostic(
  file: string,
  line: number,
  classification: 'unresolved-local' | 'framework-boundary',
  detail: string,
): ProjectGraphSnapshot['diagnostics'][number] {
  return {
    source: 'structure',
    file,
    line,
    column: 1,
    reason: 'unresolved-callee',
    detail,
    classification,
    classificationEvidence:
      classification === 'unresolved-local' ? ['local call'] : ['react useState setter'],
  };
}
