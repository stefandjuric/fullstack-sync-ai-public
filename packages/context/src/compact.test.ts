import type {
  EdgeType,
  GraphEdge,
  GraphNode,
  NodeType,
  ProjectGraphDiagnostic,
  ProjectGraphSnapshot,
  SymbolSpan,
} from '@fssync/core';
import { describe, expect, it } from 'vitest';
import {
  assembleTaskContext,
  COMPACT_CONTEXT_VERSION,
  COMPACT_EDGE_DIRECTION,
  CONTEXT_VERSION,
  expandCompactEdges,
  reconstructCompactNodeId,
  reconstructCompactOperationNodeId,
  TaskContextError,
  validateCompactEnvelopeIntegrity,
  validateEnvelopeIntegrity,
  type CompactTaskContextEnvelope,
  type TaskContextEnvelope,
  type TaskOperationContract,
} from './index.js';

function makeNode(
  id: string,
  type: NodeType,
  name: string,
  filePath?: string,
  line?: number,
  column?: number,
): GraphNode {
  return {
    id,
    type,
    name,
    ...(filePath !== undefined ? { filePath } : {}),
    ...(line !== undefined && column !== undefined ? { location: { line, column } } : {}),
  };
}

function makeEdge(source: string, target: string, type: EdgeType, evidence?: string[]): GraphEdge {
  return {
    source,
    target,
    type,
    ...(evidence ? { evidence } : {}),
  };
}

function makeSnapshot(input: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  diagnostics?: ProjectGraphDiagnostic[];
  omissions?: ProjectGraphSnapshot['omissions'];
  symbolSpans?: SymbolSpan[];
}): ProjectGraphSnapshot {
  return {
    schemaVersion: '1.1.0',
    nodes: input.nodes,
    edges: input.edges,
    diagnostics: input.diagnostics ?? [],
    omissions: input.omissions ?? [],
    ...(input.symbolSpans !== undefined ? { symbolSpans: input.symbolSpans } : {}),
  };
}

function buildRichSyntheticFixture(): {
  snapshot: ProjectGraphSnapshot;
  operations: TaskOperationContract[];
} {
  const pageFile = 'apps/web/src/pages/EditorPage.tsx';
  const uiFile = 'apps/web/src/components/Ui.tsx';
  const helperFile = 'apps/web/src/lib/helpers.ts';
  const hookFile = 'apps/web/src/hooks/useAuth.ts';

  const pageId = `component:${pageFile}:10:1:EditorPage`;
  const q1Id = `function:${pageFile}:15:5:queryFn`;
  const q2Id = `function:${pageFile}:25:5:queryFn`;
  const m1Id = `function:${pageFile}:35:5:mutationFn`;
  const m2Id = `function:${pageFile}:45:5:mutationFn`;

  const callGet1Id = `call:${pageFile}:16:12:GET /api/items:wrapper:high:GET:/api/items`;
  const callGet2Id = `call:${pageFile}:26:12:GET /api/items/{id}:wrapper:medium:GET:/api/items/{itemId}`;
  const callPostId = `call:${pageFile}:36:12:POST /api/items:wrapper:high:POST:/api/items`;
  const callDelId = `call:${pageFile}:46:12:DELETE /api/items/{id}:wrapper:medium:DELETE:/api/items/{itemId}`;

  const opGet1Id = 'operation:GET /api/items';
  const opGet2Id = 'operation:GET /api/items/{id}';
  const opPostId = 'operation:POST /api/items';
  const opDelId = 'operation:DELETE /api/items/{id}';

  const hookId = `hook:${hookFile}:1:1:useAuth`;
  const helper1Id = `function:${helperFile}:1:1:formatLabel`;
  const helper2Id = `function:${helperFile}:15:1:normalizeItem`;
  const btnId = `component:${uiFile}:1:1:Button`;
  const cardId = `component:${uiFile}:20:1:Card`;
  const modalId = `component:${uiFile}:40:1:Modal`;

  const nodes: GraphNode[] = [
    makeNode(pageId, 'REACT_COMPONENT', 'EditorPage', pageFile, 10, 1),
    makeNode(q1Id, 'FUNCTION', 'queryFn', pageFile, 15, 5),
    makeNode(q2Id, 'FUNCTION', 'queryFn', pageFile, 25, 5),
    makeNode(m1Id, 'FUNCTION', 'mutationFn', pageFile, 35, 5),
    makeNode(m2Id, 'FUNCTION', 'mutationFn', pageFile, 45, 5),
    makeNode(callGet1Id, 'API_CALL', 'GET /api/items', pageFile, 16, 12),
    makeNode(callGet2Id, 'API_CALL', 'GET /api/items/{itemId}', pageFile, 26, 12),
    makeNode(callPostId, 'API_CALL', 'POST /api/items', pageFile, 36, 12),
    makeNode(callDelId, 'API_CALL', 'DELETE /api/items/{itemId}', pageFile, 46, 12),
    makeNode(opGet1Id, 'API_OPERATION', 'GET /api/items'),
    makeNode(opGet2Id, 'API_OPERATION', 'GET /api/items/{id}'),
    makeNode(opPostId, 'API_OPERATION', 'POST /api/items'),
    makeNode(opDelId, 'API_OPERATION', 'DELETE /api/items/{id}'),
    makeNode(hookId, 'REACT_HOOK', 'useAuth', hookFile, 1, 1),
    makeNode(helper1Id, 'FUNCTION', 'formatLabel', helperFile, 1, 1),
    makeNode(helper2Id, 'FUNCTION', 'normalizeItem', helperFile, 15, 1),
    makeNode(btnId, 'REACT_COMPONENT', 'Button', uiFile, 1, 1),
    makeNode(cardId, 'REACT_COMPONENT', 'Card', uiFile, 20, 1),
    makeNode(modalId, 'REACT_COMPONENT', 'Modal', uiFile, 40, 1),
  ];

  // Graph schema 1.1.0 direction: source -> target means target depends on source;
  // ENCLOSED_BY: inner -> enclosing.
  const edges: GraphEdge[] = [
    makeEdge(q1Id, pageId, 'ENCLOSED_BY'),
    makeEdge(q2Id, pageId, 'ENCLOSED_BY'),
    makeEdge(m1Id, pageId, 'ENCLOSED_BY'),
    makeEdge(m2Id, pageId, 'ENCLOSED_BY'),
    makeEdge(callGet1Id, q1Id, 'CALLS'),
    makeEdge(callGet2Id, q2Id, 'CALLS'),
    makeEdge(callPostId, m1Id, 'CALLS'),
    makeEdge(callDelId, m2Id, 'CALLS'),
    makeEdge(opGet1Id, callGet1Id, 'CONSUMES_API'),
    makeEdge(opGet2Id, callGet2Id, 'CONSUMES_API'),
    makeEdge(opPostId, callPostId, 'CONSUMES_API'),
    makeEdge(opDelId, callDelId, 'CONSUMES_API'),
    makeEdge(hookId, pageId, 'USES_HOOK'),
    makeEdge(helper1Id, pageId, 'CALLS'),
    makeEdge(helper2Id, helper1Id, 'CALLS'),
    makeEdge(btnId, pageId, 'RENDERS'),
    makeEdge(cardId, pageId, 'RENDERS'),
    makeEdge(modalId, cardId, 'RENDERS'),
  ];

  const symbolSpans: SymbolSpan[] = [
    { nodeId: pageId, filePath: pageFile, line: 10, column: 1, endLine: 120, endColumn: 2 },
    { nodeId: q1Id, filePath: pageFile, line: 15, column: 5, endLine: 19, endColumn: 6 },
    { nodeId: q2Id, filePath: pageFile, line: 25, column: 5, endLine: 29, endColumn: 6 },
    { nodeId: m1Id, filePath: pageFile, line: 35, column: 5, endLine: 39, endColumn: 6 },
    { nodeId: m2Id, filePath: pageFile, line: 45, column: 5, endLine: 49, endColumn: 6 },
    { nodeId: hookId, filePath: hookFile, line: 1, column: 1, endLine: 18, endColumn: 2 },
    { nodeId: helper1Id, filePath: helperFile, line: 1, column: 1, endLine: 12, endColumn: 2 },
    { nodeId: helper2Id, filePath: helperFile, line: 15, column: 1, endLine: 28, endColumn: 2 },
    { nodeId: btnId, filePath: uiFile, line: 1, column: 1, endLine: 18, endColumn: 2 },
    { nodeId: cardId, filePath: uiFile, line: 20, column: 1, endLine: 38, endColumn: 2 },
    { nodeId: modalId, filePath: uiFile, line: 40, column: 1, endLine: 60, endColumn: 2 },
  ];

  const diagnostics: ProjectGraphDiagnostic[] = [
    {
      source: 'structure',
      file: pageFile,
      line: 55,
      column: 7,
      reason: 'unresolved-callee',
      detail: "Call of 'onDraftSaved' does not resolve to one scanned function.",
      classification: 'unresolved-local',
      classificationEvidence: [],
    },
    {
      source: 'structure',
      file: pageFile,
      line: 60,
      column: 7,
      reason: 'unresolved-callee',
      detail: "Call of 'navigate' does not resolve to one scanned function.",
      classification: 'framework-boundary',
      classificationEvidence: [],
    },
    {
      source: 'structure',
      file: pageFile,
      line: 65,
      column: 7,
      reason: 'unresolved-callee',
      detail: "Call of 'navigate' does not resolve to one scanned function.",
      classification: 'framework-boundary',
      classificationEvidence: [],
    },
    {
      source: 'api-graph',
      file: pageFile,
      line: 72,
      column: 5,
      reason: 'unresolved-url',
      detail: 'Dynamic URL template could not be matched to an OpenAPI operation.',
      classification: 'unsupported-pattern',
      classificationEvidence: [],
    },
  ];

  const operations: TaskOperationContract[] = [
    {
      method: 'GET',
      path: '/api/items',
      operationId: 'ListItems',
      parameters: [{ name: 'page', in: 'query', required: false, schemaKind: 'integer' }],
      requestBodyRequired: null,
      responseStatuses: ['200'],
    },
    {
      method: 'GET',
      path: '/api/items/{id}',
      operationId: 'GetItem',
      parameters: [{ name: 'id', in: 'path', required: true, schemaKind: 'string' }],
      requestBodyRequired: null,
      responseStatuses: ['200', '404'],
    },
    {
      method: 'POST',
      path: '/api/items',
      operationId: 'CreateItem',
      parameters: [],
      requestBodyRequired: true,
      responseStatuses: ['201', '400'],
    },
    {
      method: 'DELETE',
      path: '/api/items/{id}',
      operationId: 'DeleteItem',
      parameters: [{ name: 'id', in: 'path', required: true, schemaKind: 'string' }],
      requestBodyRequired: null,
      responseStatuses: ['204', '404'],
    },
  ];

  return {
    snapshot: makeSnapshot({ nodes, edges, diagnostics, symbolSpans }),
    operations,
  };
}

describe('compact task context serializer', () => {
  it('keeps duplicate symbol names (queryFn, mutationFn) distinguishable with unique refs and lossless canonical ID reconstruction', () => {
    const { snapshot, operations } = buildRichSyntheticFixture();
    const compact = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        symbols: [{ name: 'EditorPage', file: 'apps/web/src/pages/EditorPage.tsx' }],
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 16000,
      },
      { operations },
    );

    expect(compact.format).toBe('compact');
    expect(compact.compactVersion).toBe(COMPACT_CONTEXT_VERSION);
    expect(compact.edgeDirection).toBe(COMPACT_EDGE_DIRECTION);
    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });

    const pageGroup = compact.files.find((g) => g.path === 'apps/web/src/pages/EditorPage.tsx');
    expect(pageGroup).toBeDefined();

    const queryFns = pageGroup!.syms.filter((s) => s[1] === 'queryFn');
    const mutationFns = pageGroup!.syms.filter((s) => s[1] === 'mutationFn');
    expect(queryFns).toHaveLength(2);
    expect(mutationFns).toHaveLength(2);
    expect(queryFns[0]![0]).not.toBe(queryFns[1]![0]);
    expect(queryFns[0]![4]).not.toBe(queryFns[1]![4]);
    expect(mutationFns[0]![0]).not.toBe(mutationFns[1]![0]);
    expect(mutationFns[0]![4]).not.toBe(mutationFns[1]![4]);

    // Every single graph node ID must reconstruct losslessly from compact tuples & operations.
    const reconstructedIds = new Set<string>();
    for (const group of compact.files) {
      for (const sym of group.syms) {
        reconstructedIds.add(reconstructCompactNodeId(group.path, sym));
      }
    }
    for (const op of compact.operations) {
      reconstructedIds.add(reconstructCompactOperationNodeId(op));
    }
    expect(reconstructedIds).toEqual(new Set(snapshot.nodes.map((n) => n.id)));
  });

  it('produces byte-identical deterministic JSON regardless of snapshot input ordering', () => {
    const { snapshot, operations } = buildRichSyntheticFixture();
    const reversedSnapshot: ProjectGraphSnapshot = {
      schemaVersion: '1.1.0',
      nodes: [...snapshot.nodes].reverse(),
      edges: [...snapshot.edges].reverse(),
      diagnostics: [...snapshot.diagnostics].reverse(),
      omissions: [...snapshot.omissions].reverse(),
      symbolSpans: [...(snapshot.symbolSpans ?? [])].reverse(),
    };

    const a = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        symbols: ['EditorPage'],
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 16000,
      },
      { operations },
    );
    const b = assembleTaskContext(
      reversedSnapshot,
      {
        format: 'compact',
        symbols: ['EditorPage'],
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 16000,
      },
      { operations: [...operations].reverse() },
    );

    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('preserves exact directed static edges and callsite references without dangling refs', () => {
    const { snapshot, operations } = buildRichSyntheticFixture();
    const compact = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        symbols: ['EditorPage'],
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 16000,
      },
      { operations },
    );

    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });

    // Build ref -> canonical id map and compare expanded edges to snapshot edges 1:1.
    const refToId = new Map<string, string>();
    for (const group of compact.files) {
      for (const sym of group.syms) {
        refToId.set(sym[0], reconstructCompactNodeId(group.path, sym));
      }
    }
    for (const op of compact.operations) {
      refToId.set(op.ref, reconstructCompactOperationNodeId(op));
    }

    const expanded = new Set(
      expandCompactEdges(compact).map(
        (e) => `${refToId.get(e.sourceRef)}->${refToId.get(e.targetRef)}:${e.type}`,
      ),
    );
    const expected = new Set(snapshot.edges.map((e) => `${e.source}->${e.target}:${e.type}`));
    expect(expanded).toEqual(expected);

    // Every operation must link back to its exact callRef, viaRef, and file ref.
    const fileByRef = new Map(compact.files.map((f) => [f.f, f.path]));
    for (const op of compact.operations) {
      expect(op.callsites).toHaveLength(1);
      const [fileField, loc, callRef, viaRef] = op.callsites[0]!;
      expect(fileByRef.get(fileField)).toBe('apps/web/src/pages/EditorPage.tsx');
      expect(loc).toMatch(/^\d+:\d+$/);
      expect(callRef).toBeTruthy();
      expect(viaRef).toBeTruthy();
      expect(refToId.get(viaRef!)).toMatch(/^function:.*:(queryFn|mutationFn)$/);
    }
  });

  it('preserves all reachable API operations and callsites even when peripheral symbols and API_CALL nodes are shed under tight budgets', () => {
    const { snapshot, operations } = buildRichSyntheticFixture();

    // Add 25 peripheral UI components to create heavy budget pressure.
    const extraNodes: GraphNode[] = [];
    const extraEdges: GraphEdge[] = [];
    const uiFile = 'apps/web/src/components/Ui.tsx';
    const pageId = 'component:apps/web/src/pages/EditorPage.tsx:10:1:EditorPage';
    for (let i = 0; i < 25; i += 1) {
      const id = `component:${uiFile}:${100 + i * 10}:1:PeripheralWidget${i}`;
      extraNodes.push(makeNode(id, 'REACT_COMPONENT', `PeripheralWidget${i}`, uiFile, 100 + i * 10, 1));
      extraEdges.push(makeEdge(id, pageId, 'RENDERS'));
    }
    const heavySnapshot = makeSnapshot({
      nodes: [...snapshot.nodes, ...extraNodes],
      edges: [...snapshot.edges, ...extraEdges],
      diagnostics: snapshot.diagnostics,
      symbolSpans: snapshot.symbolSpans,
    });

    // At 1,800 chars, peripheral widgets & API_CALL symbols must be dropped, yet all 4 operations stay intact!
    const tight = assembleTaskContext(
      heavySnapshot,
      {
        format: 'compact',
        symbols: ['EditorPage'],
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 1800,
      },
      { operations },
    );

    expect(validateCompactEnvelopeIntegrity(tight)).toEqual({ valid: true, errors: [] });
    expect(tight.operations).toHaveLength(4);
    expect(tight.retrieval.omittedByBudget.operations).toBe(0);
    expect(tight.retrieval.omittedByBudget.nodes).toBeGreaterThan(20);
    expect(tight.retrieval.budgetTruncated).toBe(true);
    expect(tight.uncertainty).toContain('budget-truncated');

    // Every preserved operation still retains its exact callsite file and line:column even if callRef was shed.
    for (const op of tight.operations) {
      expect(op.callsites).toHaveLength(1);
      expect(op.callsites[0]![1]).toMatch(/^\d+:\d+$/);
    }

    // Under an extreme budget where even all 4 operations cannot fit, non-seed operations drop explicitly and deterministically.
    const extreme = assembleTaskContext(
      heavySnapshot,
      {
        format: 'compact',
        symbols: ['EditorPage'],
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 1250,
      },
      { operations },
    );
    expect(validateCompactEnvelopeIntegrity(extreme)).toEqual({ valid: true, errors: [] });
    expect(extreme.operations.length).toBeLessThan(4);
    expect(extreme.retrieval.omittedByBudget.operations).toBe(4 - extreme.operations.length);
    expect(extreme.retrieval.omittedByBudget.operations).toBeGreaterThan(0);
    expect(extreme.retrieval.budgetTruncated).toBe(true);
    expect(extreme.uncertainty).toContain('budget-truncated');
  });

  it('tracks accurate omission counts and diagnostic occurrence counts across grouped diagnostics', () => {
    const { snapshot, operations } = buildRichSyntheticFixture();
    const full = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        symbols: ['EditorPage'],
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 16000,
      },
      { operations },
    );

    expect(validateCompactEnvelopeIntegrity(full)).toEqual({ valid: true, errors: [] });
    // 4 diagnostics total (two identical framework-boundary `navigate` diagnostics grouped into one tuple with 2 sites)
    expect(full.retrieval.retained.diagnostics).toBe(4);
    expect(full.diagnostics.length).toBe(3);
    expect(full.retrieval.omittedByBudget).toEqual({
      nodes: 0,
      operations: 0,
      edges: 0,
      diagnostics: 0,
      analysisOmissions: 0,
    });
    // Non-structure source ('api-graph') is preserved in the 6th tuple element.
    const apiDiag = full.diagnostics.find((d) => d[2] === 'unresolved-url');
    expect(apiDiag).toBeDefined();
    expect(apiDiag![5]).toBe('api-graph');
  });

  it('rejects extremely small budgets explicitly without truncating JSON', () => {
    const { snapshot, operations } = buildRichSyntheticFixture();
    expect(() =>
      assembleTaskContext(
        snapshot,
        {
          format: 'compact',
          symbols: ['EditorPage'],
          direction: 'dependencies',
          characterBudget: 200,
        },
        { operations },
      ),
    ).toThrow(TaskContextError);

    try {
      assembleTaskContext(
        snapshot,
        {
          format: 'compact',
          symbols: ['EditorPage'],
          direction: 'dependencies',
          characterBudget: 200,
        },
        { operations },
      );
    } catch (error) {
      expect(error).toBeInstanceOf(TaskContextError);
      expect((error as Error).message).toMatch(/cannot hold the minimum compact context envelope/);
    }
  });

  it('handles ambiguous and missing seeds explicitly with uncertainty flags and zero dangling refs', () => {
    const aId = 'function:src/a.ts:1:1:shared';
    const bId = 'function:src/b.ts:1:1:shared';
    const snapshot = makeSnapshot({
      nodes: [
        makeNode(aId, 'FUNCTION', 'shared', 'src/a.ts', 1, 1),
        makeNode(bId, 'FUNCTION', 'shared', 'src/b.ts', 1, 1),
      ],
      edges: [],
    });

    const compact = assembleTaskContext(snapshot, {
      format: 'compact',
      symbols: ['shared', 'doesNotExist'],
      direction: 'dependencies',
      characterBudget: 16000,
    });

    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });
    expect(compact.seeds.resolved).toHaveLength(0);
    expect(compact.seeds.ambiguous).toHaveLength(1);
    expect(compact.seeds.ambiguous[0]!.matches).toHaveLength(2);
    expect(compact.seeds.missing).toHaveLength(1);
    expect(compact.seeds.missing[0]!.input).toBe('doesNotExist');
    expect(compact.uncertainty).toContain('ambiguous-seeds-not-expanded');
    expect(compact.uncertainty).toContain('missing-seeds-present');
    expect(compact.uncertainty).toContain('symbol-spans-unavailable');
  });

  it('enforces UTF-8 byte limits with multi-byte Unicode without truncating JSON', () => {
    const file = 'src/unicode.ts';
    const rootId = `function:${file}:1:1:rootFn`;
    const nodes: GraphNode[] = [makeNode(rootId, 'FUNCTION', 'rootFn', file, 1, 1)];
    const edges: GraphEdge[] = [];
    // Add child functions with multi-byte Unicode names (4 UTF-8 bytes per emoji / 3 bytes per CJK char).
    for (let i = 0; i < 8; i += 1) {
      const name = `処理関数_🚀🔥✨_${i}`;
      const id = `function:${file}:${10 + i}:1:${name}`;
      nodes.push(makeNode(id, 'FUNCTION', name, file, 10 + i, 1));
      edges.push(makeEdge(id, rootId, 'CALLS'));
    }
    const snapshot = makeSnapshot({ nodes, edges });

    const full = assembleTaskContext(snapshot, {
      format: 'compact',
      symbols: ['rootFn'],
      direction: 'dependencies',
      characterBudget: 16000,
    });
    const fullText = JSON.stringify(full);
    const fullBytes = Buffer.byteLength(fullText, 'utf8');
    expect(fullBytes).toBeGreaterThan(fullText.length);

    // Choose a UTF-8 byte limit strictly below fullBytes but above the minimum envelope.
    const maxUtf8Bytes = fullBytes - 120;
    const bounded = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        symbols: ['rootFn'],
        direction: 'dependencies',
        characterBudget: 16000,
      },
      { maxUtf8Bytes },
    );

    const boundedText = JSON.stringify(bounded);
    expect(() => JSON.parse(boundedText)).not.toThrow();
    expect(Buffer.byteLength(boundedText, 'utf8')).toBeLessThanOrEqual(maxUtf8Bytes);
    expect(bounded.retrieval.budgetTruncated).toBe(true);
    expect(validateCompactEnvelopeIntegrity(bounded)).toEqual({ valid: true, errors: [] });

    // An impossibly small UTF-8 byte limit throws explicitly with UTF-8 explanation.
    expect(() =>
      assembleTaskContext(
        snapshot,
        {
          format: 'compact',
          symbols: ['rootFn'],
          direction: 'dependencies',
          characterBudget: 16000,
        },
        { maxUtf8Bytes: 250 },
      ),
    ).toThrow(/UTF-8 response limit/);
  });

  it('redacts sensitive paths, absolute paths, and secrets without corrupting normal paths or API_CALL IDs', () => {
    const absFile = '/home/alice/private/app.ts';
    const envFile = 'apps/web/.env.local';
    const exampleEnvFile = 'apps/web/.env.example';
    const credFile = 'config/credentials.json';
    const pemFile = 'certs/server.pem';
    const normalFile = 'apps/web/src/api.ts';

    const rootId = `function:${normalFile}:1:1:callApi`;
    const absId = `function:${absFile}:1:1:absHelper`;
    const envId = `function:${envFile}:1:1:loadSecret`;
    const exampleId = `function:${exampleEnvFile}:1:1:loadExample`;
    const credId = `module:${credFile}`;
    const pemId = `module:${pemFile}`;
    const apiCallId = `call:${normalFile}:5:10:GET /api/items:wrapper:high:GET:/api/items`;
    const opId = 'operation:GET /api/items';

    const snapshot = makeSnapshot({
      nodes: [
        makeNode(rootId, 'FUNCTION', 'callApi', normalFile, 1, 1),
        makeNode(absId, 'FUNCTION', 'absHelper', absFile, 1, 1),
        makeNode(envId, 'FUNCTION', 'loadSecret', envFile, 1, 1),
        makeNode(exampleId, 'FUNCTION', 'loadExample', exampleEnvFile, 1, 1),
        makeNode(credId, 'MODULE', credFile, credFile),
        makeNode(pemId, 'MODULE', pemFile, pemFile),
        makeNode(apiCallId, 'API_CALL', 'GET /api/items', normalFile, 5, 10),
        makeNode(opId, 'API_OPERATION', 'GET /api/items'),
      ],
      edges: [
        makeEdge(absId, rootId, 'CALLS'),
        makeEdge(envId, rootId, 'CALLS'),
        makeEdge(exampleId, rootId, 'CALLS'),
        makeEdge(credId, rootId, 'IMPORTS'),
        makeEdge(pemId, rootId, 'IMPORTS'),
        makeEdge(apiCallId, rootId, 'CALLS'),
        makeEdge(opId, apiCallId, 'CONSUMES_API'),
      ],
      diagnostics: [
        {
          source: 'structure',
          file: envFile,
          line: 2,
          column: 1,
          reason: 'unresolved-callee',
          detail: 'Token Bearer eyJhbGciOiJIUzI1NiJ9 and fssync_syn_secret_AbCdEf123456 at C:\\Users\\alice\\secret.ts',
          classification: 'unresolved-local',
          classificationEvidence: [],
        },
      ],
    });

    const compact = assembleTaskContext(snapshot, {
      format: 'compact',
      symbols: [{ name: 'callApi', file: normalFile }],
      description: 'Investigate Bearer supersecrettoken in /home/alice/repo and sk_test_99999',
      direction: 'dependencies',
      relation: 'all',
      maxDepth: 4,
      characterBudget: 16000,
    });

    const text = JSON.stringify(compact);
    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });

    // Sensitive paths and secrets must NEVER appear in serialized output.
    expect(text).not.toContain('/home/alice');
    expect(text).not.toContain('C:\\\\Users\\\\alice');
    expect(text).not.toContain('.env.local');
    expect(text).not.toContain('credentials.json');
    expect(text).not.toContain('server.pem');
    expect(text).not.toContain('supersecrettoken');
    expect(text).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(text).not.toContain('fssync_syn_secret_AbCdEf123456');
    expect(text).not.toContain('sk_test_99999');

    // Non-sensitive paths (.env.example, normalFile) and API_CALL IDs remain intact & reconstructible.
    expect(text).toContain('.env.example');
    expect(text).toContain(normalFile);
    expect(text).not.toContain('GE[redacted-path]');

    const normalGroup = compact.files.find((f) => f.path === normalFile);
    const callSym = normalGroup?.syms.find((s) => s[2] === 'call');
    expect(callSym).toBeDefined();
    expect(reconstructCompactNodeId(normalFile, callSym!)).toBe(apiCallId);
  });

  it('preserves default v2 format compatibility and rejects invalid format values', () => {
    const { snapshot, operations } = buildRichSyntheticFixture();

    const defaultEnv: TaskContextEnvelope = assembleTaskContext(
      snapshot,
      {
        symbols: ['EditorPage'],
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 16000,
      },
      { operations },
    );
    const explicitV2: TaskContextEnvelope = assembleTaskContext(
      snapshot,
      {
        format: 'v2',
        symbols: ['EditorPage'],
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 16000,
      },
      { operations },
    );

    expect(defaultEnv.contextVersion).toBe(CONTEXT_VERSION);
    expect(JSON.stringify(defaultEnv)).toBe(JSON.stringify(explicitV2));
    expect(validateEnvelopeIntegrity(defaultEnv)).toEqual({ valid: true, errors: [] });

    // Description is stored on compact envelope and does not change retrieval.
    const compactNoDesc: CompactTaskContextEnvelope = assembleTaskContext(
      snapshot,
      { format: 'compact', symbols: ['EditorPage'], direction: 'dependencies', characterBudget: 16000 },
      { operations },
    );
    const compactWithDesc: CompactTaskContextEnvelope = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        symbols: ['EditorPage'],
        direction: 'dependencies',
        description: 'Update delete endpoint handling',
        characterBudget: 16000,
      },
      { operations },
    );
    expect(compactWithDesc.description).toBe('Update delete endpoint handling');
    expect(compactWithDesc.descriptionUsedForRetrieval).toBe(false);
    expect(compactWithDesc.files).toEqual(compactNoDesc.files);
    expect(compactWithDesc.operations).toEqual(compactNoDesc.operations);
    expect(compactWithDesc.edges).toEqual(compactNoDesc.edges);

    expect(() =>
      assembleTaskContext(snapshot, {
        // @ts-expect-error runtime validation check
        format: 'invalid-format',
        symbols: ['EditorPage'],
        direction: 'dependencies',
        characterBudget: 16000,
      }),
    ).toThrow(TaskContextError);
  });

  it('supports unfiled custom nodes, DTO/TEST kinds, and dependents/both directions', () => {
    const dtoId = 'dto:ItemDto';
    const opId = 'operation:GET /api/items';
    const testId = 'test:apps/web/src/items.test.ts:1:1:renders items';
    const customId = 'custom:synthetic-node-1';

    const snapshot = makeSnapshot({
      nodes: [
        makeNode(opId, 'API_OPERATION', 'GET /api/items'),
        makeNode(dtoId, 'DTO', 'ItemDto'),
        makeNode(testId, 'TEST', 'renders items', 'apps/web/src/items.test.ts', 1, 1),
        makeNode(customId, 'FUNCTION', 'syntheticFn'),
      ],
      edges: [
        makeEdge(opId, dtoId, 'REFERENCES'),
        makeEdge(dtoId, testId, 'REFERENCES'),
        makeEdge(dtoId, customId, 'CALLS'),
      ],
    });

    const compact = assembleTaskContext(snapshot, {
      format: 'compact',
      operations: [{ method: 'GET', path: '/api/items' }],
      direction: 'dependents',
      relation: 'all',
      maxDepth: 3,
      characterBudget: 16000,
    });

    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });
    expect(compact.operations).toHaveLength(1);
    expect(compact.unfiled?.length).toBe(2);

    const reconstructed = new Set<string>([
      ...compact.operations.map(reconstructCompactOperationNodeId),
      ...compact.files.flatMap((f) => f.syms.map((s) => reconstructCompactNodeId(f.path, s))),
      ...(compact.unfiled ?? []).map((s) => reconstructCompactNodeId(undefined, s)),
    ]);
    expect(reconstructed).toEqual(new Set([opId, dtoId, testId, customId]));
  });

  it('maintains monotonic retention and optimal fit when dropping the last symbol of a multi-callsite long-path file', () => {
    const seedFile = 'src/Seed.tsx';
    const longFile = 'apps/web/src/very/deeply/nested/feature/long-module-name.ts';
    const seedId = `component:${seedFile}:1:1:Seed`;
    const nodes: GraphNode[] = [makeNode(seedId, 'REACT_COMPONENT', 'Seed', seedFile, 1, 1)];
    const edges: GraphEdge[] = [];
    const operations: TaskOperationContract[] = [];

    for (let i = 1; i <= 6; i += 1) {
      const callId = `call:${longFile}:${10 + i}:5:GET /api/r${i}:wrapper:high:GET:/api/r${i}`;
      const opId = `operation:GET /api/r${i}`;
      nodes.push(makeNode(callId, 'API_CALL', `GET /api/r${i}`, longFile, 10 + i, 5));
      nodes.push(makeNode(opId, 'API_OPERATION', `GET /api/r${i}`));
      edges.push(makeEdge(callId, seedId, 'CALLS'));
      edges.push(makeEdge(opId, callId, 'CONSUMES_API'));
      operations.push({
        method: 'GET',
        path: `/api/r${i}`,
        operationId: `GetR${i}`,
        parameters: [],
        requestBodyRequired: null,
        responseStatuses: ['200'],
      });
    }

    const snapshot = makeSnapshot({ nodes, edges });
    const full = assembleTaskContext(
      snapshot,
      { format: 'compact', symbols: ['Seed'], direction: 'dependencies', characterBudget: 16000 },
      { operations },
    );

    // Sweeping budgets downward must never jump back up in retained nodes/ops or skip a valid fit.
    let prevNodes = full.retrieval.retained.nodes;
    let prevOps = full.retrieval.retained.operations;
    for (let budget = full.retrieval.serializedCharacters; budget >= 1100; budget -= 15) {
      let res: CompactTaskContextEnvelope;
      try {
        res = assembleTaskContext(
          snapshot,
          { format: 'compact', symbols: ['Seed'], direction: 'dependencies', characterBudget: budget },
          { operations },
        );
      } catch (error) {
        expect(error).toBeInstanceOf(TaskContextError);
        break;
      }
      expect(validateCompactEnvelopeIntegrity(res)).toEqual({ valid: true, errors: [] });
      expect(res.retrieval.serializedCharacters).toBeLessThanOrEqual(budget);
      expect(res.retrieval.retained.nodes).toBeLessThanOrEqual(prevNodes);
      expect(res.retrieval.retained.operations).toBeLessThanOrEqual(prevOps);
      prevNodes = res.retrieval.retained.nodes;
      prevOps = res.retrieval.retained.operations;
    }

    // Specifically verify the tight range where all 6 API_CALL symbols drop while all 6 operations stay intact!
    const allOpsStillKept = assembleTaskContext(
      snapshot,
      { format: 'compact', symbols: ['Seed'], direction: 'dependencies', characterBudget: 1950 },
      { operations },
    );
    expect(validateCompactEnvelopeIntegrity(allOpsStillKept)).toEqual({ valid: true, errors: [] });
    expect(allOpsStillKept.operations).toHaveLength(6);
    expect(allOpsStillKept.retrieval.omittedByBudget.operations).toBe(0);
  });

  it('matches exhaustive serialization for both budget validity and retention optimality across >96 drop steps with multiple non-monotonic bumps', { timeout: 120_000 }, async () => {
    const { inspectCompactDropSteps } = await import('./compact.js');
    const { validateRequest } = await import('./validate.js');
    const { lookupSeeds } = await import('./lookup.js');
    const { retrieveContext } = await import('./retrieve.js');

    const seedFile = 'apps/web/src/features/huge/LargeSeedPage.tsx';
    const seedId = `component:${seedFile}:1:1:LargeSeedPage`;
    const nodes: GraphNode[] = [makeNode(seedId, 'REACT_COMPONENT', 'LargeSeedPage', seedFile, 1, 1)];
    const edges: GraphEdge[] = [];
    const diagnostics: ProjectGraphSnapshot['diagnostics'] = [];
    const operations: TaskOperationContract[] = [];
    const symbolSpans: NonNullable<ProjectGraphSnapshot['symbolSpans']> = [
      { nodeId: seedId, file: seedFile, line: 1, column: 1, endLine: 20, endColumn: 2 },
    ];

    // Create 18 non-unresolved diagnostics sharing one group so step=1 drops 1 short site (-6 chars)
    // while adding `"budget-truncated"` (+19 chars) -> deliberate non-monotonic bump #1!
    for (let i = 1; i <= 18; i += 1) {
      diagnostics.push({
        source: 'structure',
        file: seedFile,
        line: i,
        column: 1,
        reason: 'unresolved-symbol',
        detail: 'shared-framework-detail',
        classification: 'framework-boundary',
      });
    }

    // Create 40 leaf presentational components + 25 helper functions across files -> pushes totalSteps > 120!
    for (let i = 1; i <= 40; i += 1) {
      const f = `apps/web/src/components/Leaf${i}.tsx`;
      const id = `component:${f}:1:1:Leaf${i}`;
      nodes.push(makeNode(id, 'REACT_COMPONENT', `Leaf${i}`, f, 1, 1));
      edges.push(makeEdge(id, seedId, 'RENDERS'));
      symbolSpans.push({ nodeId: id, file: f, line: 1, column: 1, endLine: 5, endColumn: 2 });
    }
    for (let i = 1; i <= 25; i += 1) {
      const f = `apps/web/src/utils/helper${i}.ts`;
      const id = `function:${f}:1:1:helper${i}`;
      nodes.push(makeNode(id, 'FUNCTION', `helper${i}`, f, 1, 1));
      edges.push(makeEdge(id, seedId, 'CALLS'));
      symbolSpans.push({ nodeId: id, file: f, line: 1, column: 1, endLine: 5, endColumn: 2 });
    }

    // Create 20 operations with 1-char `operationId` ("a".."t") so first `trim-op-details` adds
    // `"operation-details-trimmed"` (+28 chars) while only removing `,"opId":"a"` (-11 chars) ->
    // deliberate non-monotonic bump #2 spanning multiple consecutive steps!
    const apiFile = 'apps/web/src/features/extremely/deeply/nested/api/clientOperations.ts';
    for (let i = 1; i <= 20; i += 1) {
      const callId = `call:${apiFile}:${10 + i}:5:GET /api/item-${i}:client:high:GET:/api/item-${i}`;
      const opId = `operation:GET /api/item-${i}`;
      nodes.push(makeNode(callId, 'API_CALL', `GET /api/item-${i}`, apiFile, 10 + i, 5));
      nodes.push(makeNode(opId, 'API_OPERATION', `GET /api/item-${i}`));
      edges.push(makeEdge(callId, seedId, 'CALLS'));
      edges.push(makeEdge(opId, callId, 'CONSUMES_API'));
      operations.push({
        method: 'GET',
        path: `/api/item-${i}`,
        operationId: String.fromCharCode(96 + i),
        parameters: [],
        requestBodyRequired: null,
        responseStatuses: ['200'],
      });
    }

    const snapshot = makeSnapshot({ nodes, edges, diagnostics, symbolSpans });
    const rawRequest = {
      format: 'compact' as const,
      symbols: ['LargeSeedPage'],
      direction: 'dependencies' as const,
      relation: 'semantic' as const,
      maxDepth: 4,
      characterBudget: 256 * 1024,
    };

    const normalized = validateRequest(rawRequest);
    const lookup = lookupSeeds(snapshot, normalized.seeds);
    const retrieval = retrieveContext(snapshot, lookup.expandNodeIds, normalized);
    const steps = inspectCompactDropSteps(snapshot, normalized, lookup, retrieval, { operations });

    // Confirm > 96 steps (exercises binary-search path!) and >= 2 distinct non-monotonic size increases!
    expect(steps.length - 1).toBeGreaterThan(96);
    const nonMonotonicSteps: number[] = [];
    for (let i = 1; i < steps.length; i += 1) {
      if (steps[i]!.serializedCharacters > steps[i - 1]!.serializedCharacters) {
        nonMonotonicSteps.push(i);
      }
    }
    expect(nonMonotonicSteps.length).toBeGreaterThanOrEqual(2);

    // Collect representative critical budgets around every transition (including every non-monotonic bump
    // and both segment A and segment B), then compare against the exact exhaustive oracle computed at
    // each budget (since `query.budget` itself is serialized inside the envelope).
    const baseBudget = rawRequest.characterBudget;
    const candidateBudgets = new Set<number>();
    const criticalIndices = new Set<number>([
      0,
      1,
      2,
      3,
      steps.length - 1,
      steps.length - 2,
      ...nonMonotonicSteps.flatMap((idx) => [idx - 2, idx - 1, idx, idx + 1, idx + 2]),
    ]);
    // Also sample every 5th step across the full >120-step drop curve.
    for (let i = 0; i < steps.length; i += 5) criticalIndices.add(i);
    for (const idx of criticalIndices) {
      const s = steps[idx];
      if (!s) continue;
      // Account for serialized digit-length change between 262144 (6 digits) and smaller budgets.
      const adjusted = s.serializedCharacters - (String(baseBudget).length - String(s.serializedCharacters).length);
      for (const delta of [-2, -1, 0, 1]) {
        const b = adjusted + delta;
        if (b >= 100) candidateBudgets.add(b);
      }
    }

    let validChecked = 0;
    let optimalChecked = 0;
    for (const budget of [...candidateBudgets].sort((a, b) => a - b)) {
      const budgetReq = validateRequest({ ...rawRequest, characterBudget: budget });
      const exactSteps = inspectCompactDropSteps(snapshot, budgetReq, lookup, retrieval, {
        operations,
      });
      const expectedStep = exactSteps.find((s) => s.serializedCharacters <= budget);

      if (!expectedStep) {
        expect(() =>
          assembleTaskContext(snapshot, { ...rawRequest, characterBudget: budget }, { operations }),
        ).toThrow(TaskContextError);
        continue;
      }

      const actual = assembleTaskContext(
        snapshot,
        { ...rawRequest, characterBudget: budget },
        { operations },
      );
      const serialized = JSON.stringify(actual);

      // 1. Verify budget validity & structural integrity separately.
      expect(serialized.length).toBeLessThanOrEqual(budget);
      expect(actual.retrieval.serializedCharacters).toBe(serialized.length);
      expect(validateCompactEnvelopeIntegrity(actual)).toEqual({ valid: true, errors: [] });
      validChecked += 1;

      // 2. Verify exact retention optimality against exhaustive oracle at the exact same budget.
      expect(actual.retrieval.retained.nodes).toBe(expectedStep.retainedNodes);
      expect(actual.retrieval.retained.operations).toBe(expectedStep.retainedOperations);
      expect(actual.retrieval.retained.diagnostics).toBe(expectedStep.retainedDiagnostics);
      expect(actual.uncertainty.includes('operation-details-trimmed')).toBe(
        expectedStep.operationDetailsTrimmed,
      );
      expect(serialized.length).toBe(expectedStep.serializedCharacters);
      optimalChecked += 1;
    }

    expect(validChecked).toBeGreaterThan(80);
    expect(optimalChecked).toBe(validChecked);
  });

  it('does not falsely reject a valid budget when the final trim-op-details step increases size above step(totalSteps - 1)', async () => {
    const { inspectCompactDropSteps } = await import('./compact.js');
    const { validateRequest } = await import('./validate.js');
    const { lookupSeeds } = await import('./lookup.js');
    const { retrieveContext } = await import('./retrieve.js');

    // Seed is an API_OPERATION with a 1-char operationId ("x") + 1 droppable dependent function.
    // Phase 11 is empty because the only operation is a seed, so the very last drop action
    // (`totalSteps`) is `trim-op-details` ("operation-details-trimmed" +28 vs ,"opId":"x" -11 => +17 chars!).
    const opId = 'operation:GET /api/ping';
    const fnFile = 'apps/web/src/ping.ts';
    const fnId = `function:${fnFile}:1:1:fetchPing`;
    const snapshot = makeSnapshot({
      nodes: [
        makeNode(opId, 'API_OPERATION', 'GET /api/ping'),
        makeNode(fnId, 'FUNCTION', 'fetchPing', fnFile, 1, 1),
      ],
      edges: [makeEdge(opId, fnId, 'CONSUMES_API')],
    });
    const operations: TaskOperationContract[] = [
      {
        method: 'GET',
        path: '/api/ping',
        operationId: 'x',
        parameters: [],
        requestBodyRequired: null,
        responseStatuses: ['200'],
      },
    ];
    const rawRequest = {
      format: 'compact' as const,
      operations: [{ method: 'GET', path: '/api/ping' }],
      direction: 'dependents' as const,
      relation: 'semantic' as const,
      maxDepth: 2,
      characterBudget: 2000,
    };

    const normalized = validateRequest(rawRequest);
    const lookup = lookupSeeds(snapshot, normalized.seeds);
    const retrieval = retrieveContext(snapshot, lookup.expandNodeIds, normalized);
    const steps = inspectCompactDropSteps(snapshot, normalized, lookup, retrieval, { operations });

    const penultimate = steps[steps.length - 2]!;
    const last = steps[steps.length - 1]!;
    expect(last.actionKind).toBe('trim-op-details');
    expect(last.serializedCharacters).toBeGreaterThan(penultimate.serializedCharacters);

    // Budget equals `penultimate.serializedCharacters` (same 4-digit length as 2000, strictly smaller than `last`!):
    // fitCompact MUST return the penultimate step instead of falsely throwing TaskContextError!
    const exactFit = assembleTaskContext(
      snapshot,
      { ...rawRequest, characterBudget: penultimate.serializedCharacters },
      { operations },
    );
    expect(validateCompactEnvelopeIntegrity(exactFit)).toEqual({ valid: true, errors: [] });
    expect(exactFit.retrieval.serializedCharacters).toBe(penultimate.serializedCharacters);
    expect(exactFit.operations[0]!.opId).toBe('x');
    expect(exactFit.uncertainty).not.toContain('operation-details-trimmed');
  });
});
