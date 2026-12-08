import type {
  EdgeType,
  GraphEdge,
  GraphNode,
  NodeType,
  ProjectGraphDiagnostic,
  ProjectGraphSnapshot,
  SourceFileReadResult,
  SourceSnippetProvider,
  SymbolSpan,
} from '@fssync/core';
import { describe, expect, it } from 'vitest';
import {
  assembleTaskContext,
  MAX_SNIPPET_CHARS,
  MAX_SNIPPET_LINES,
  TaskContextError,
  validateCompactEnvelopeIntegrity,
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

function makeEdge(source: string, target: string, type: EdgeType): GraphEdge {
  return { source, target, type };
}

function makeSnapshot(input: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  diagnostics?: ProjectGraphDiagnostic[];
  symbolSpans?: SymbolSpan[];
}): ProjectGraphSnapshot {
  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 0,
    nodeCount: input.nodes.length,
    edgeCount: input.edges.length,
    linkedCalls: 0,
    nodes: input.nodes,
    edges: input.edges,
    omissions: [],
    diagnostics: input.diagnostics ?? [],
    diagnosticCounts: {
      'unresolved-local': 0,
      'unsupported-pattern': 0,
      'external-boundary': 0,
      'framework-boundary': 0,
      unknown: 0,
    },
    ...(input.symbolSpans !== undefined ? { symbolSpans: input.symbolSpans } : {}),
  };
}

function makeMemoryProvider(
  files: Record<string, string | SourceFileReadResult>,
): SourceSnippetProvider {
  return {
    readFile(filePath: string): SourceFileReadResult {
      const entry = files[filePath];
      if (entry === undefined) return { status: 'missing', reason: 'File not found.' };
      if (typeof entry === 'string') {
        return { status: 'ok', lines: entry.replaceAll('\r\n', '\n').split('\n') };
      }
      return entry;
    },
  };
}

describe('safe AST source snippets in compact mode', () => {
  it('extracts exact AST source lines, ranks API/behavioral helpers ahead of UI leaves, and stays deterministic', () => {
    const pageFile = 'src/OrderPage.tsx';
    const formFile = 'src/orderForm.ts';
    const uiFile = 'src/Ui.tsx';

    const pageSource = [
      'import { buildPayload, validateOrder } from "./orderForm";',
      'import { Badge } from "./Ui";',
      'export function OrderPage() {',
      '  async function saveOrder(input: unknown) {',
      '    const err = validateOrder(input);',
      '    if (err) throw new Error(err);',
      '    const body = buildPayload(input);',
      '    return fetch("/api/orders", { method: "POST", body: JSON.stringify(body) });',
      '  }',
      '  return <Badge />;',
      '}',
    ].join('\n');

    const formSource = [
      'export function validateOrder(input: unknown) {',
      '  return input ? null : "required";',
      '}',
      'export function buildPayload(input: unknown) {',
      '  return { payload: input };',
      '}',
    ].join('\n');

    const uiSource = [
      'export function Badge() {',
      '  return <span>ok</span>;',
      '}',
    ].join('\n');

    const pageId = `component:${pageFile}:3:1:OrderPage`;
    const saveId = `function:${pageFile}:4:3:saveOrder`;
    const callId = `call:${pageFile}:8:12:POST /api/orders:fetch:high:POST:/api/orders`;
    const opId = 'operation:POST /api/orders';
    const validateId = `function:${formFile}:1:1:validateOrder`;
    const payloadId = `function:${formFile}:4:1:buildPayload`;
    const badgeId = `component:${uiFile}:1:1:Badge`;

    const nodes: GraphNode[] = [
      makeNode(pageId, 'REACT_COMPONENT', 'OrderPage', pageFile, 3, 1),
      makeNode(saveId, 'FUNCTION', 'saveOrder', pageFile, 4, 3),
      makeNode(callId, 'API_CALL', 'POST /api/orders', pageFile, 8, 12),
      makeNode(opId, 'API_OPERATION', 'POST /api/orders'),
      makeNode(validateId, 'FUNCTION', 'validateOrder', formFile, 1, 1),
      makeNode(payloadId, 'FUNCTION', 'buildPayload', formFile, 4, 1),
      makeNode(badgeId, 'REACT_COMPONENT', 'Badge', uiFile, 1, 1),
    ];
    const edges: GraphEdge[] = [
      makeEdge(saveId, pageId, 'ENCLOSED_BY'),
      makeEdge(callId, saveId, 'CALLS'),
      makeEdge(opId, callId, 'CONSUMES_API'),
      makeEdge(validateId, saveId, 'CALLS'),
      makeEdge(payloadId, saveId, 'CALLS'),
      makeEdge(badgeId, pageId, 'RENDERS'),
    ];
    const symbolSpans: SymbolSpan[] = [
      // Small seed encloses saveOrder -> overlap deduplication keeps higher-priority saveOrder over OrderPage!
      { nodeId: pageId, filePath: pageFile, line: 3, column: 1, endLine: 11, endColumn: 2 },
      { nodeId: saveId, filePath: pageFile, line: 4, column: 3, endLine: 9, endColumn: 4 },
      { nodeId: validateId, filePath: formFile, line: 1, column: 1, endLine: 3, endColumn: 2 },
      { nodeId: payloadId, filePath: formFile, line: 4, column: 1, endLine: 6, endColumn: 2 },
      { nodeId: badgeId, filePath: uiFile, line: 1, column: 1, endLine: 3, endColumn: 2 },
    ];
    const operations: TaskOperationContract[] = [
      {
        method: 'POST',
        path: '/api/orders',
        operationId: 'CreateOrder',
        parameters: [],
        requestBodyRequired: true,
        responseStatuses: ['201'],
      },
    ];
    const provider = makeMemoryProvider({
      [pageFile]: pageSource,
      [formFile]: formSource,
      [uiFile]: uiSource,
    });

    const snapshot = makeSnapshot({ nodes, edges, symbolSpans });
    const reversedSnapshot = makeSnapshot({
      nodes: [...nodes].reverse(),
      edges: [...edges].reverse(),
      symbolSpans: [...symbolSpans].reverse(),
    });

    const a = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        includeSnippets: true,
        symbols: ['OrderPage'],
        direction: 'dependencies',
        relation: 'semantic',
        characterBudget: 16000,
      },
      { operations, sourceProvider: provider },
    );
    const b = assembleTaskContext(
      reversedSnapshot,
      {
        format: 'compact',
        includeSnippets: true,
        symbols: ['OrderPage'],
        direction: 'dependencies',
        relation: 'semantic',
        characterBudget: 16000,
      },
      { operations, sourceProvider: provider },
    );

    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(validateCompactEnvelopeIntegrity(a)).toEqual({ valid: true, errors: [] });
    expect(a.query.includeSnippets).toBe(true);
    expect(a.uncertainty).toContain('source-snippets-untrusted-data');
    // OrderPage (L3-11) overlapped higher-priority saveOrder (L4-9) and was deduplicated.
    expect(a.snippetSummary).toMatchObject({
      requested: true,
      candidates: 5,
      retained: 4,
      omittedByOverlap: 1,
      omittedByBudget: 0,
      unavailable: 0,
      stale: 0,
      rejected: 0,
      redacted: 0,
    });

    const saveSnippet = a.snippets!.find((s) => s.code.includes('saveOrder'));
    expect(saveSnippet).toBeDefined();
    expect(saveSnippet!.lines).toEqual([4, 9]);
    expect(saveSnippet!.status).toBe('complete');
    expect(saveSnippet!.code).toBe(pageSource.split('\n').slice(3, 9).join('\n'));
  });

  it('handles large seed components by preferring child functions or callsite-centered windows over blind first-N-line truncation', () => {
    const file = 'src/BigMonolith.tsx';
    const lines: string[] = [];
    for (let i = 1; i <= 140; i += 1) {
      if (i === 1) lines.push('export function BigMonolith() {');
      else if (i === 110) lines.push('  const res = fetch("/api/secret-report");');
      else if (i === 140) lines.push('}');
      else lines.push(`  const line${i} = ${i};`);
    }

    const seedId = `component:${file}:1:1:BigMonolith`;
    const callId = `call:${file}:110:15:GET /api/secret-report:fetch:high:GET:/api/secret-report`;
    const opId = 'operation:GET /api/secret-report';

    const snapshot = makeSnapshot({
      nodes: [
        makeNode(seedId, 'REACT_COMPONENT', 'BigMonolith', file, 1, 1),
        makeNode(callId, 'API_CALL', 'GET /api/secret-report', file, 110, 15),
        makeNode(opId, 'API_OPERATION', 'GET /api/secret-report'),
      ],
      edges: [
        makeEdge(callId, seedId, 'CALLS'),
        makeEdge(opId, callId, 'CONSUMES_API'),
      ],
      symbolSpans: [
        { nodeId: seedId, filePath: file, line: 1, column: 1, endLine: 140, endColumn: 2 },
      ],
    });

    const compact = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        includeSnippets: true,
        symbols: ['BigMonolith'],
        direction: 'dependencies',
        characterBudget: 16000,
      },
      { sourceProvider: makeMemoryProvider({ [file]: lines.join('\n') }) },
    );

    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });
    expect(compact.snippets).toHaveLength(1);
    const sn = compact.snippets![0]!;
    // Centered around line 110 (105..115), NOT blind lines 1..60!
    expect(sn.status).toBe('callsite-window');
    expect(sn.lines).toEqual([105, 115]);
    expect(sn.code).toContain('fetch("/api/secret-report")');
    expect(compact.uncertainty).toContain('source-snippets-partial');
  });

  it('caps oversized non-seed snippets deterministically and marks status as truncated-lines', () => {
    const file = 'src/BigHelper.ts';
    const seedFile = 'src/App.tsx';
    const helperLines: string[] = ['export function hugeHelper() {'];
    for (let i = 2; i <= MAX_SNIPPET_LINES + 25; i += 1) {
      helperLines.push(`  const step${i} = ${i};`);
    }
    helperLines.push('}');

    const longLineFile = 'src/LongLine.ts';
    const longLineSource = `export const huge = "${'x'.repeat(MAX_SNIPPET_CHARS + 500)}";`;

    const seedId = `component:${seedFile}:1:1:App`;
    const helperId = `function:${file}:1:1:hugeHelper`;
    const longId = `function:${longLineFile}:1:1:huge`;

    const snapshot = makeSnapshot({
      nodes: [
        makeNode(seedId, 'REACT_COMPONENT', 'App', seedFile, 1, 1),
        makeNode(helperId, 'FUNCTION', 'hugeHelper', file, 1, 1),
        makeNode(longId, 'FUNCTION', 'huge', longLineFile, 1, 1),
      ],
      edges: [
        makeEdge(helperId, seedId, 'CALLS'),
        makeEdge(longId, seedId, 'CALLS'),
      ],
      symbolSpans: [
        { nodeId: seedId, filePath: seedFile, line: 1, column: 1, endLine: 1, endColumn: 25 },
        { nodeId: helperId, filePath: file, line: 1, column: 1, endLine: helperLines.length, endColumn: 2 },
        { nodeId: longId, filePath: longLineFile, line: 1, column: 1, endLine: 1, endColumn: longLineSource.length },
      ],
    });

    const compact = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        includeSnippets: true,
        symbols: ['App'],
        direction: 'dependencies',
        characterBudget: 16000,
      },
      {
        sourceProvider: makeMemoryProvider({
          [seedFile]: 'export function App() {}',
          [file]: helperLines.join('\n'),
          [longLineFile]: longLineSource,
        }),
      },
    );

    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });
    const helperSnip = compact.snippets!.find((s) => s.code.includes('hugeHelper'));
    expect(helperSnip?.status).toBe('truncated-lines');
    expect(helperSnip?.lines).toEqual([1, MAX_SNIPPET_LINES]);

    const longSnip = compact.snippets!.find((s) => s.code.includes('export const huge'));
    expect(longSnip?.status).toBe('truncated-lines');
    expect(longSnip?.code.length).toBeLessThanOrEqual(MAX_SNIPPET_CHARS);
    expect(longSnip?.lines).toEqual([1, 1]);
  });

  it('reports stale, missing, rejected, unavailable, and invalid-span snippets explicitly without emitting stale or invented code', () => {
    const staleFile = 'src/stale.ts';
    const missingFile = 'src/missing.ts';
    const sensitiveFile = 'src/secret.ts';
    const invalidSpanFile = 'src/short.ts';
    const seedFile = 'src/App.tsx';

    const seedId = `component:${seedFile}:1:1:App`;
    const staleId = `function:${staleFile}:1:1:staleFn`;
    const missingId = `function:${missingFile}:1:1:missingFn`;
    const sensitiveId = `function:${sensitiveFile}:1:1:secretFn`;
    const invalidId = `function:${invalidSpanFile}:1:1:shortFn`;

    const snapshot = makeSnapshot({
      nodes: [
        makeNode(seedId, 'REACT_COMPONENT', 'App', seedFile, 1, 1),
        makeNode(staleId, 'FUNCTION', 'staleFn', staleFile, 1, 1),
        makeNode(missingId, 'FUNCTION', 'missingFn', missingFile, 1, 1),
        makeNode(sensitiveId, 'FUNCTION', 'secretFn', sensitiveFile, 1, 1),
        makeNode(invalidId, 'FUNCTION', 'shortFn', invalidSpanFile, 1, 1),
      ],
      edges: [
        makeEdge(staleId, seedId, 'CALLS'),
        makeEdge(missingId, seedId, 'CALLS'),
        makeEdge(sensitiveId, seedId, 'CALLS'),
        makeEdge(invalidId, seedId, 'CALLS'),
      ],
      symbolSpans: [
        { nodeId: seedId, filePath: seedFile, line: 1, column: 1, endLine: 1, endColumn: 25 },
        { nodeId: staleId, filePath: staleFile, line: 1, column: 1, endLine: 3, endColumn: 2 },
        { nodeId: missingId, filePath: missingFile, line: 1, column: 1, endLine: 3, endColumn: 2 },
        { nodeId: sensitiveId, filePath: sensitiveFile, line: 1, column: 1, endLine: 3, endColumn: 2 },
        // Out-of-bounds span (file only has 1 line)
        { nodeId: invalidId, filePath: invalidSpanFile, line: 1, column: 1, endLine: 50, endColumn: 2 },
      ],
    });

    const provider = makeMemoryProvider({
      [seedFile]: 'export function App() {}',
      [staleFile]: { status: 'stale', reason: 'File hash mismatch.' },
      [sensitiveFile]: { status: 'rejected-sensitive', reason: 'Sensitive file excluded.' },
      [invalidSpanFile]: 'export const onlyOneLine = 1;',
    });

    const compact = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        includeSnippets: true,
        symbols: ['App'],
        direction: 'dependencies',
        characterBudget: 16000,
      },
      { sourceProvider: provider },
    );

    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });
    expect(compact.snippets).toHaveLength(1); // Only App
    expect(compact.snippetSummary).toMatchObject({
      requested: true,
      candidates: 5,
      retained: 1,
      stale: 1,
      rejected: 1,
      unavailable: 2, // missing + invalid out-of-bounds span
    });
    expect(compact.uncertainty).toContain('source-snippets-stale');
    expect(compact.uncertainty).toContain('source-snippets-rejected');
    expect(compact.uncertainty).toContain('source-snippets-unavailable');
    expect(compact.snippetSummary?.issues?.length).toBeGreaterThanOrEqual(4);

    // Without a sourceProvider, every candidate is explicitly marked unavailable.
    const noProvider = assembleTaskContext(snapshot, {
      format: 'compact',
      includeSnippets: true,
      symbols: ['App'],
      direction: 'dependencies',
      characterBudget: 16000,
    });
    expect(validateCompactEnvelopeIntegrity(noProvider)).toEqual({ valid: true, errors: [] });
    expect(noProvider.snippets).toEqual([]);
    expect(noProvider.snippetSummary?.unavailable).toBe(5);
  });

  it('redacts recognizable hardcoded secrets and PEM blocks while preserving exact 1:1 line mapping', () => {
    const file = 'src/client.ts';
    const sourceLines = [
      'export function createClient() {',
      '  const apiKey = "super_hardcoded_secret_value";',
      '  const stripe = "fssync_syn_secret_AbCdEf1234567890";',
      '  const gh = "fssync_syn_secret_ghpad1234567890abcdefghij1234567890";',
      '  const aws = "AKIAIOSFODNN7EXAMPLE";',
      '  const db = "postgres://admin:topsecretpass@db.internal:5432/app";',
      '  const auth = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";',
      '  const pem = `-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEA0Z3VS5JJcds3xfn/ygWyF8PbnGy0AHB7',
      '-----END RSA PRIVATE KEY-----`;',
      '  const pathHint = "/home/alice/secrets/key.txt";',
      '  return { apiKey, stripe, gh, aws, db, auth, pem, pathHint };',
      '}',
    ];

    const fnId = `function:${file}:1:1:createClient`;
    const snapshot = makeSnapshot({
      nodes: [makeNode(fnId, 'FUNCTION', 'createClient', file, 1, 1)],
      edges: [],
      symbolSpans: [
        { nodeId: fnId, filePath: file, line: 1, column: 1, endLine: sourceLines.length, endColumn: 2 },
      ],
    });

    const compact = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        includeSnippets: true,
        symbols: ['createClient'],
        direction: 'dependencies',
        characterBudget: 16000,
      },
      { sourceProvider: makeMemoryProvider({ [file]: sourceLines.join('\n') }) },
    );

    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });
    expect(compact.snippets).toHaveLength(1);
    const sn = compact.snippets![0]!;
    expect(sn.redacted).toBe(true);
    expect(sn.lines).toEqual([1, sourceLines.length]);
    expect(sn.code.split('\n')).toHaveLength(sourceLines.length);
    expect(compact.snippetSummary?.redacted).toBe(1);
    expect(compact.uncertainty).toContain('source-snippets-redacted');

    const serialized = JSON.stringify(compact);
    expect(serialized).not.toContain('super_hardcoded_secret_value');
    expect(serialized).not.toContain('fssync_syn_secret_AbCdEf1234567890');
    expect(serialized).not.toContain('fssync_syn_secret_ghpad1234567890abcdefghij1234567890');
    expect(serialized).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(serialized).not.toContain('topsecretpass');
    expect(serialized).not.toContain('MIIEowIBAAKCAQEA');
    expect(serialized).not.toContain('/home/alice');
    expect(serialized).not.toContain('SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c');
  });

  it('enforces UTF-8 byte limits and tight budgets with snippets without truncating JSON or dropping operations', () => {
    const file = 'src/unicodeOps.ts';
    const seedId = `function:${file}:1:1:submit`;
    const callId = `call:${file}:3:10:POST /api/submit:fetch:high:POST:/api/submit`;
    const opId = 'operation:POST /api/submit';
    const helper1Id = `function:${file}:6:1:helperA`;
    const helper2Id = `function:${file}:10:1:helperB`;

    const lines = [
      'export function submit() {',
      '  // 処理 🚀🔥✨ 日本語コメント',
      '  return fetch("/api/submit", { method: "POST" });',
      '}',
      '',
      'export function helperA() {',
      '  // 🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀 漢字テスト文字列',
      '  return "データA";',
      '}',
      'export function helperB() {',
      '  // 🔥🔥🔥🔥🔥🔥🔥🔥🔥🔥 追加の日本語テスト',
      '  return "データB";',
      '}',
    ];

    const snapshot = makeSnapshot({
      nodes: [
        makeNode(seedId, 'FUNCTION', 'submit', file, 1, 1),
        makeNode(callId, 'API_CALL', 'POST /api/submit', file, 3, 10),
        makeNode(opId, 'API_OPERATION', 'POST /api/submit'),
        makeNode(helper1Id, 'FUNCTION', 'helperA', file, 6, 1),
        makeNode(helper2Id, 'FUNCTION', 'helperB', file, 10, 1),
      ],
      edges: [
        makeEdge(callId, seedId, 'CALLS'),
        makeEdge(opId, callId, 'CONSUMES_API'),
        makeEdge(helper1Id, seedId, 'CALLS'),
        makeEdge(helper2Id, seedId, 'CALLS'),
      ],
      symbolSpans: [
        { nodeId: seedId, filePath: file, line: 1, column: 1, endLine: 4, endColumn: 2 },
        { nodeId: helper1Id, filePath: file, line: 6, column: 1, endLine: 9, endColumn: 2 },
        { nodeId: helper2Id, filePath: file, line: 10, column: 1, endLine: 13, endColumn: 2 },
      ],
    });
    const operations: TaskOperationContract[] = [
      {
        method: 'POST',
        path: '/api/submit',
        operationId: 'Submit',
        parameters: [],
        requestBodyRequired: true,
        responseStatuses: ['200'],
      },
    ];
    const provider = makeMemoryProvider({ [file]: lines.join('\n') });

    const full = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        includeSnippets: true,
        symbols: ['submit'],
        direction: 'dependencies',
        characterBudget: 16000,
      },
      { operations, sourceProvider: provider },
    );
    const fullStr = JSON.stringify(full);
    const fullBytes = Buffer.byteLength(fullStr, 'utf8');
    expect(fullBytes).toBeGreaterThan(fullStr.length);
    expect(full.snippets).toHaveLength(3);

    // Constrain by UTF-8 bytes so lower-priority helper snippets drop while `submit` and operation survive!
    const maxUtf8Bytes = fullBytes - 150;
    const bounded = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        includeSnippets: true,
        symbols: ['submit'],
        direction: 'dependencies',
        characterBudget: 16000,
      },
      { operations, sourceProvider: provider, maxUtf8Bytes },
    );
    const boundedStr = JSON.stringify(bounded);
    expect(() => JSON.parse(boundedStr)).not.toThrow();
    expect(Buffer.byteLength(boundedStr, 'utf8')).toBeLessThanOrEqual(maxUtf8Bytes);
    expect(validateCompactEnvelopeIntegrity(bounded)).toEqual({ valid: true, errors: [] });
    expect(bounded.operations).toHaveLength(1);
    expect(bounded.snippetSummary!.omittedByBudget).toBeGreaterThan(0);
    expect(bounded.snippets!.some((s) => s.code.includes('function submit'))).toBe(true);
  });

  it('rejects includeSnippets=true in v2 mode and preserves compact metadata-only compatibility when false', () => {
    const file = 'src/a.ts';
    const id = `function:${file}:1:1:run`;
    const snapshot = makeSnapshot({
      nodes: [makeNode(id, 'FUNCTION', 'run', file, 1, 1)],
      edges: [],
      symbolSpans: [{ nodeId: id, filePath: file, line: 1, column: 1, endLine: 1, endColumn: 20 }],
    });

    // Default format is v2 -> includeSnippets: true must throw explicitly.
    expect(() =>
      assembleTaskContext(snapshot, {
        includeSnippets: true,
        symbols: ['run'],
        direction: 'dependencies',
        characterBudget: 16000,
      }),
    ).toThrow(TaskContextError);

    // Explicit format: 'v2' with includeSnippets: true must throw explicitly.
    expect(() =>
      assembleTaskContext(snapshot, {
        format: 'v2',
        includeSnippets: true,
        symbols: ['run'],
        direction: 'dependencies',
        characterBudget: 16000,
      }),
    ).toThrow(/only supported when format is "compact"/);

    // Compact metadata-only (includeSnippets omitted vs false) must be byte-identical and omit snippets fields.
    const metaOmitted = assembleTaskContext(snapshot, {
      format: 'compact',
      symbols: ['run'],
      direction: 'dependencies',
      characterBudget: 16000,
    });
    const metaFalse = assembleTaskContext(snapshot, {
      format: 'compact',
      includeSnippets: false,
      symbols: ['run'],
      direction: 'dependencies',
      characterBudget: 16000,
    });
    expect(JSON.stringify(metaOmitted)).toBe(JSON.stringify(metaFalse));
    expect(metaOmitted.snippets).toBeUndefined();
    expect(metaOmitted.snippetSummary).toBeUndefined();
    expect(metaOmitted.query.includeSnippets).toBeUndefined();
  });

  it('redacts multiline PEM private key blocks even when the BEGIN header starts before the snippet boundary', () => {
    const file = 'src/PemBoundary.ts';
    const lines: string[] = [
      'export function BigContainer() {', // L1
      '  const pem = `-----BEGIN RSA PRIVATE KEY-----', // L2 (starts BEFORE callsite window!)
      'MIIEowIBAAKCAQEA_SUPER_SECRET_KEY_BODY_LINE_1', // L3
      'MIIEowIBAAKCAQEA_SUPER_SECRET_KEY_BODY_LINE_2', // L4
      'MIIEowIBAAKCAQEA_SUPER_SECRET_KEY_BODY_LINE_3', // L5
      'MIIEowIBAAKCAQEA_SUPER_SECRET_KEY_BODY_LINE_4', // L6
      'MIIEowIBAAKCAQEA_SUPER_SECRET_KEY_BODY_LINE_5', // L7
      'MIIEowIBAAKCAQEA_SUPER_SECRET_KEY_BODY_LINE_6', // L8
      '-----END RSA PRIVATE KEY-----`;', // L9 (ends INSIDE callsite window!)
      '  const res = fetch("/api/vault");', // L10 (callsite -> window L5..L15!)
      ...Array.from({ length: 65 }, (_, i) => `  const pad${i} = ${i};`),
      '}', // L76
    ];

    const seedId = `component:${file}:1:1:BigContainer`;
    const callId = `call:${file}:10:15:GET /api/vault:fetch:high:GET:/api/vault`;
    const opId = 'operation:GET /api/vault';

    const snapshot = makeSnapshot({
      nodes: [
        makeNode(seedId, 'REACT_COMPONENT', 'BigContainer', file, 1, 1),
        makeNode(callId, 'API_CALL', 'GET /api/vault', file, 10, 15),
        makeNode(opId, 'API_OPERATION', 'GET /api/vault'),
      ],
      edges: [
        makeEdge(callId, seedId, 'CALLS'),
        makeEdge(opId, callId, 'CONSUMES_API'),
      ],
      symbolSpans: [
        { nodeId: seedId, file, line: 1, column: 1, endLine: 76, endColumn: 2 },
      ],
    });

    const compact = assembleTaskContext(
      snapshot,
      {
        format: 'compact',
        includeSnippets: true,
        symbols: ['BigContainer'],
        direction: 'dependencies',
        characterBudget: 16000,
      },
      { sourceProvider: makeMemoryProvider({ [file]: lines.join('\n') }) },
    );

    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });
    expect(compact.snippets).toHaveLength(1);
    const snip = compact.snippets![0]!;
    expect(snip.lines).toEqual([5, 15]);
    expect(snip.redacted).toBe(true);
    expect(snip.code).not.toContain('SUPER_SECRET_KEY_BODY');
    expect(snip.code).not.toContain('END RSA PRIVATE KEY');
    expect(snip.code).toContain('[redacted-private-key]');
    expect(snip.code).toContain('fetch("/api/vault")');
    expect(snip.code.split('\n')).toHaveLength(11);
  });
});
