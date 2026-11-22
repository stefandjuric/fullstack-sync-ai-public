import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOpenApi } from '@fssync/openapi';
import { analyzeFrontend } from '@fssync/react-analyzer';
import type { DetectedCall } from '@fssync/react-analyzer';
import { describe, expect, it } from 'vitest';
import { buildDependencyGraph } from './api-graph.js';
import { evaluateCalls, type EvaluatedCall } from './compare.js';
import { loadConfig } from './config.js';
import type { Finding, RuleId } from './model.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function detected(overrides: Partial<DetectedCall> = {}): DetectedCall {
  return {
    method: 'GET',
    path: '/api/orders',
    query: [],
    requestBody: { presence: 'absent', closed: true, properties: [] },
    responseType: null,
    unresolved: false,
    unresolvedReason: null,
    file: 'apps/web/src/api.ts',
    line: 10,
    column: 4,
    client: 'fetch',
    confidence: 'high',
    evidence: ['URL pattern /api/orders'],
    ...overrides,
  };
}

function match(
  overrides: Partial<EvaluatedCall> & { call?: Partial<DetectedCall> } = {},
): EvaluatedCall {
  const { call: callOverrides, ...rest } = overrides;
  return {
    call: detected(callOverrides),
    matched: true,
    responseCompared: false,
    findings: [],
    resolution: 'full',
    requestCheck: 'none',
    responseCheck: 'none',
    operations: ['GET /api/orders'],
    ...rest,
  };
}

function expectedCallId(
  options: {
    file?: string;
    line?: number;
    column?: number;
    method?: string;
    route?: string;
    client?: string;
    confidence?: string;
    sourceMethod?: string;
    sourcePath?: string;
  } = {},
): string {
  const method = options.method ?? 'GET';
  const route = options.route ?? '/api/orders';
  return [
    'call',
    options.file ?? 'apps/web/src/api.ts',
    String(options.line ?? 10),
    String(options.column ?? 4),
    `${method} ${route}`,
    options.client ?? 'fetch',
    options.confidence ?? 'high',
    options.sourceMethod ?? method,
    options.sourcePath ?? route,
  ].join(':');
}

function finding(ruleId: RuleId, description: string): Finding {
  return {
    ruleId,
    severity: ruleId === 'UNRESOLVED_CALL' ? 'warning' : 'error',
    description,
    file: 'apps/web/src/api.ts',
    line: 10,
    column: 4,
    expected: null,
    observed: null,
    confidence: 'high',
    evidence: [],
    suggestion: 'Fix the call.',
  };
}

describe('buildDependencyGraph', () => {
  it('links one matched call from the operation to the call', () => {
    const result = buildDependencyGraph([match()]);
    const operationId = 'operation:GET /api/orders';
    const callId = expectedCallId();

    expect(result.omissions).toEqual([]);
    expect(result.graph.getNode(operationId)).toMatchObject({
      type: 'API_OPERATION',
      name: 'GET /api/orders',
    });
    expect(result.graph.getNode(callId)?.filePath).toBe('apps/web/src/api.ts');
    expect(result.graph.getEdges()).toEqual([
      expect.objectContaining({
        source: operationId,
        target: callId,
        type: 'CONSUMES_API',
        confidence: 'high',
      }),
    ]);
    expect(result.graph.getEdges()[0]?.evidence).toEqual(
      expect.arrayContaining([
        'operation GET /api/orders',
        'call apps/web/src/api.ts:10:4',
        'match full',
        'URL pattern /api/orders',
      ]),
    );
    expect(result.graph.getDirectDependencies(callId)).toEqual([operationId]);
    expect(result.graph.findShortestDependencyPath(operationId, callId)).toEqual([
      operationId,
      callId,
    ]);
  });

  it('points several calls at one operation in id order', () => {
    const result = buildDependencyGraph([
      match({ call: { file: 'apps/web/src/b.ts', line: 2, column: 1 } }),
      match({ call: { file: 'apps/web/src/a.ts', line: 8, column: 3 } }),
    ]);
    const operationId = 'operation:GET /api/orders';
    expect(result.graph.getNodes().filter((node) => node.type === 'API_OPERATION')).toHaveLength(1);
    expect(result.graph.getTransitiveDependents(operationId)).toEqual([
      expectedCallId({ file: 'apps/web/src/a.ts', line: 8, column: 3 }),
      expectedCallId({ file: 'apps/web/src/b.ts', line: 2, column: 1 }),
    ]);
  });

  it('keeps a separate operation node for each contract route', () => {
    const result = buildDependencyGraph([
      match(),
      match({
        call: { method: 'POST', path: '/api/orders', line: 20 },
        operations: ['POST /api/orders'],
      }),
    ]);
    expect(
      result.graph
        .getNodes()
        .filter((node) => node.type === 'API_OPERATION')
        .map((node) => node.id),
    ).toEqual(['operation:GET /api/orders', 'operation:POST /api/orders']);
    expect(result.graph.getEdges()).toHaveLength(2);
  });

  it('omits an unresolved dynamic call', () => {
    const result = buildDependencyGraph([
      match({
        matched: false,
        resolution: 'unresolved',
        operations: [],
        call: {
          unresolved: true,
          unresolvedReason: 'URL expression is dynamic.',
          method: null,
          path: null,
        },
        findings: [finding('UNRESOLVED_CALL', 'URL expression is dynamic.')],
      }),
    ]);
    expect(result.graph.getEdges()).toEqual([]);
    expect(result.omissions).toEqual([
      expect.objectContaining({ reason: 'unresolved', detail: 'URL expression is dynamic.' }),
    ]);
  });

  it('omits a missing endpoint and a method mismatch', () => {
    const result = buildDependencyGraph([
      match({
        matched: false,
        operations: [],
        call: { line: 4, path: '/api/missing' },
        findings: [finding('ENDPOINT_NOT_FOUND', 'No OpenAPI path matches GET /api/missing.')],
      }),
      match({
        matched: false,
        operations: [],
        call: { line: 8, method: 'DELETE' },
        findings: [finding('HTTP_METHOD_MISMATCH', 'DELETE is not documented for /api/orders.')],
      }),
    ]);
    expect(result.graph.getNodes()).toEqual([]);
    expect(result.omissions.map((item) => item.reason)).toEqual([
      'missing-endpoint',
      'method-mismatch',
    ]);
  });

  it('omits an ambiguous match instead of guessing an operation', () => {
    const result = buildDependencyGraph([
      match({
        operations: ['GET /api/orders/{orderId}', 'GET /api/orders/{id}'],
      }),
    ]);
    expect(result.graph.getEdges()).toEqual([]);
    expect(result.omissions[0]).toMatchObject({
      reason: 'ambiguous',
      detail: 'The call matches 2 operations: GET /api/orders/{id}, GET /api/orders/{orderId}.',
    });
  });

  it('collapses duplicate calls into one node and one edge', () => {
    const result = buildDependencyGraph([match(), match()]);
    expect(result.graph.getNodes()).toHaveLength(2);
    expect(result.graph.getEdges()).toHaveLength(1);
    expect(result.omissions).toEqual([]);
  });

  it('gives different calls at one location stable ids in either order', () => {
    const fetchCall = match({ call: { client: 'fetch', evidence: ['from fetch'] } });
    const axiosCall = match({ call: { client: 'axios', evidence: ['from axios'] } });
    const forward = buildDependencyGraph([fetchCall, axiosCall]);
    const backward = buildDependencyGraph([axiosCall, fetchCall]);
    expect(JSON.stringify(backward.graph.toJSON())).toBe(JSON.stringify(forward.graph.toJSON()));
    expect(
      forward.graph
        .getNodes()
        .filter((node) => node.type === 'API_CALL')
        .map((node) => node.id),
    ).toEqual([expectedCallId({ client: 'axios' }), expectedCallId({ client: 'fetch' })]);
    expect(JSON.stringify(forward.graph.toJSON())).not.toContain('~2');
    expect(forward.graph.getEdges()).toHaveLength(2);
    expect(forward.omissions).toEqual([]);
  });

  it('serializes the same graph when matches are shuffled', () => {
    const calls = [
      match({ call: { file: 'apps/web/src/c.ts', line: 4, column: 1, evidence: ['c'] } }),
      match({ call: { file: 'apps/web/src/a.ts', line: 2, column: 8, evidence: ['a'] } }),
      match({
        call: { file: 'apps/web/src/b.ts', line: 9, column: 3, method: 'POST', path: '/api/users' },
        operations: ['POST /api/users'],
      }),
    ];
    const canonical = JSON.stringify(buildDependencyGraph(calls).graph.toJSON());
    expect(JSON.stringify(buildDependencyGraph([...calls].reverse()).graph.toJSON())).toBe(
      canonical,
    );
    expect(
      JSON.stringify(buildDependencyGraph([calls[2]!, calls[0]!, calls[1]!]).graph.toJSON()),
    ).toBe(canonical);
  });

  it('combines evidence from identical calls without dropping either record', () => {
    const result = buildDependencyGraph([
      match({ call: { evidence: ['zeta', 'alpha'] } }),
      match({ call: { evidence: ['alpha', 'mid'] } }),
    ]);
    expect(result.graph.getEdges()).toHaveLength(1);
    expect(result.graph.getEdges()[0]?.evidence).toEqual([
      'operation GET /api/orders',
      'call apps/web/src/api.ts:10:4',
      'match full',
      'alpha',
      'mid',
      'zeta',
    ]);
  });

  it('uses the same ids and JSON after the input is reordered', () => {
    const first = match({ call: { file: 'apps/web/src/later.ts', line: 3, column: 1 } });
    const second = match({
      call: {
        file: 'apps/web/src/early.ts',
        line: 9,
        column: 2,
        method: 'POST',
        path: '/api/users',
      },
      operations: ['POST /api/users'],
    });
    const forward = buildDependencyGraph([first, second]).graph.toJSON();
    const backward = buildDependencyGraph([second, first]).graph.toJSON();
    expect(JSON.stringify(backward)).toBe(JSON.stringify(forward));
    expect(forward.nodes.map((node) => node.id)).toEqual([
      expectedCallId({
        file: 'apps/web/src/early.ts',
        line: 9,
        column: 2,
        method: 'POST',
        route: '/api/users',
      }),
      expectedCallId({ file: 'apps/web/src/later.ts', line: 3, column: 1 }),
      'operation:GET /api/orders',
      'operation:POST /api/users',
    ]);
  });

  it('keeps file paths project-relative and drops absolute paths', () => {
    const result = buildDependencyGraph([
      match({ call: { file: 'apps\\web\\src\\api.ts' } }),
      match({
        call: { file: '/home/devuser/Desktop/example-eval-app/apps/web/src/api.ts', line: 11 },
      }),
    ]);
    expect(result.graph.getNodes().find((node) => node.type === 'API_CALL')?.filePath).toBe(
      'apps/web/src/api.ts',
    );
    expect(JSON.stringify(result.graph.toJSON())).not.toContain('/home/devuser');
    expect(JSON.stringify(result.omissions)).not.toContain('/home/devuser');
    expect(result.omissions.map((item) => item.reason)).toEqual(['unsafe-path']);
  });

  it('does not mutate the evaluated calls', () => {
    const calls = [match({ operations: ['GET /api/orders', 'POST /api/orders'] })];
    const before = structuredClone(calls);
    buildDependencyGraph(calls);
    expect(calls).toEqual(before);
  });

  it('returns an empty graph for an empty scan', () => {
    const result = buildDependencyGraph([]);
    expect(result.graph.getNodes()).toEqual([]);
    expect(result.graph.getEdges()).toEqual([]);
    expect(result.omissions).toEqual([]);
  });

  it('leaves a finite POST or DELETE bookmark call ambiguous', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-bookmark-'));
    const frontend = path.join(root, 'web');
    fs.mkdirSync(path.join(frontend, 'src'), { recursive: true });
    const source = `
      export async function api<T>(path: string, init?: RequestInit): Promise<T> {
        const response = await fetch(path, { ...init, headers: {} });
        return (await response.json()) as T;
      }
      export async function toggle(id: string, next: boolean) {
        await api(\`/api/example/bookmarks/\${id}\`, { method: next ? "POST" : "DELETE" });
      }
    `;
    fs.writeFileSync(path.join(frontend, 'src/api.ts'), source);
    const analysis = analyzeFrontend({ projectRoot: root, frontendRoot: frontend });
    const contract = parseOpenApi({
      openapi: '3.0.3',
      paths: {
        '/api/example/bookmarks/{contentId}': {
          post: { responses: { '204': { description: 'Saved' } } },
          delete: { responses: { '204': { description: 'Removed' } } },
        },
      },
    });
    const evaluated = evaluateCalls(contract, analysis.calls);
    expect(evaluated).toHaveLength(1);
    expect(evaluated[0]?.matched).toBe(true);
    expect(evaluated[0]?.call.method).toBeNull();
    expect(evaluated[0]?.operations.slice().sort()).toEqual([
      'DELETE /api/example/bookmarks/{contentId}',
      'POST /api/example/bookmarks/{contentId}',
    ]);

    const result = buildDependencyGraph(evaluated);
    expect(result.graph.getEdges()).toEqual([]);
    expect(result.omissions.map((item) => item.reason)).toEqual(['ambiguous']);
    expect(fs.readFileSync(path.join(frontend, 'src/api.ts'), 'utf8')).toBe(source);
  });

  it('builds edges from the valid fixture and omits only unproven broken calls', () => {
    const valid = evaluateProject('fixtures/valid-project');
    const validGraph = buildDependencyGraph(valid);
    expect(valid.every((item) => item.matched && item.operations.length === 1)).toBe(true);
    expect(validGraph.omissions).toEqual([]);
    expect(validGraph.graph.getEdges()).toHaveLength(valid.length);
    expect(validGraph.graph.getEdges().every((edge) => edge.source.startsWith('operation:'))).toBe(
      true,
    );
    expect(
      validGraph.graph
        .getNodes()
        .every((node) => !node.filePath || !path.isAbsolute(node.filePath)),
    ).toBe(true);

    const broken = evaluateProject('fixtures/broken-project');
    const brokenGraph = buildDependencyGraph(broken);
    const reasons = brokenGraph.omissions.map((item) => `${item.file} ${item.reason}`);
    expect(reasons).toContain('apps/web/src/unresolved-call.ts unresolved');
    expect(reasons).toContain('apps/web/src/missing-endpoint.ts missing-endpoint');
    expect(reasons).toContain('apps/web/src/wrong-method.ts method-mismatch');
    expect(reasons.some((item) => item.includes('missing-field.ts'))).toBe(false);
    expect(
      brokenGraph.graph
        .getEdges()
        .some((edge) => edge.evidence?.join(' ').includes('missing-field.ts')),
    ).toBe(true);
    expect(brokenGraph.graph.getEdges().length).toBe(
      broken.filter((item) => item.matched && item.operations.length === 1).length,
    );
  });
});

function evaluateProject(relativeRoot: string): EvaluatedCall[] {
  const projectRoot = path.join(repoRoot, relativeRoot);
  const config = loadConfig(path.join(projectRoot, 'fssync.config.json'));
  const frontendRoot = path.resolve(projectRoot, config.frontend.root);
  const tsconfig = config.frontend.tsconfig;
  const analysis = analyzeFrontend({
    projectRoot,
    frontendRoot,
    ...(tsconfig ? { tsconfigPath: path.resolve(projectRoot, tsconfig) } : {}),
  });
  const contract = parseOpenApi(
    fs.readFileSync(path.resolve(projectRoot, config.backend.openapi), 'utf8'),
  );
  return evaluateCalls(contract, analysis.calls);
}
