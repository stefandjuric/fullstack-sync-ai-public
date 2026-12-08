import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import { scanProject, loadConfig } from '@fssync/core';
import {
  validateCompactEnvelopeIntegrity,
  validateEnvelopeIntegrity,
  type CompactTaskContextEnvelope,
  type TaskContextEnvelope,
} from '@fssync/context';
import { afterEach, describe, expect, it } from 'vitest';
import { boundOutput } from './limits.js';
import { createFssyncServer } from './server.js';
import { PRODUCTION_TOOL_NAMES } from './tool-names.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const validRoot = path.join(repoRoot, 'fixtures/valid-project');
const brokenRoot = path.join(repoRoot, 'fixtures/broken-project');
const serverEntry = path.join(repoRoot, 'apps/mcp-server/dist/main.js');

interface ToolText {
  isError?: boolean;
  text: string;
  json: Record<string, unknown> | null;
}

describe('MCP server', () => {
  const clients: Client[] = [];

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
  });

  it('lists the scanner tools', async () => {
    const client = await connect();
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name).sort()).toEqual([...PRODUCTION_TOOL_NAMES].sort());
    expect(listed.tools).toHaveLength(19);
    const graphTool = listed.tools.find((tool) => tool.name === 'get_dependency_graph');
    expect(graphTool?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    const impactTool = listed.tools.find((tool) => tool.name === 'get_change_impact');
    const impactSchema = JSON.stringify(impactTool?.inputSchema ?? {});
    expect(impactSchema).toContain('semantic');
    expect(impactSchema).toContain('module');
    expect(impactSchema).toContain('"all"');
    expect(impactSchema).toContain('ENCLOSED_BY');
    expect(impactTool?.description).toMatch(/ENCLOSED_BY is lexical containment/);
    expect(impactTool?.description).toMatch(/IMPORTS is import reachability/);
    const contextTool = listed.tools.find((tool) => tool.name === 'get_task_context');
    expect(contextTool?.description).toMatch(/contextVersion 2\.0\.0/);
    expect(contextTool?.description).toMatch(/evidence\[id\]/);
    expect(contextTool?.description).toMatch(/relationshipIds/);
  });

  it('scans a project without writing a report and matches the core scanner', async () => {
    const before = fingerprint(validRoot);
    const client = await connect();
    const result = await call(client, 'scan_project', { projectPath: validRoot });
    expect(result.isError).toBeFalsy();
    expect(result.json?.ok).toBe(true);
    expect(result.json?.schemaVersion).toBe('1.1.0');
    const report = scanProject({
      projectRoot: validRoot,
      config: loadConfig(path.join(validRoot, 'fssync.config.json')),
    });
    expect(result.json?.summary).toEqual(report.summary);
    expect(result.json?.findings).toEqual([]);
    expect(fingerprint(validRoot)).toBe(before);
    expect(fs.existsSync(path.join(validRoot, 'fssync-report.json'))).toBe(false);
  });

  it('filters findings from the latest scan', async () => {
    const client = await connect();
    await call(client, 'scan_project', { projectPath: brokenRoot });
    const errors = await call(client, 'get_findings', { severity: 'error', limit: 100 });
    const unresolved = await call(client, 'get_findings', { ruleId: 'UNRESOLVED_CALL' });
    const limited = await call(client, 'get_findings', { limit: 1 });
    const errorFindings = errors.json?.findings as Array<{ severity: string; ruleId: string }>;
    const unresolvedFindings = unresolved.json?.findings as Array<{
      ruleId: string;
      evidence: string[];
    }>;
    expect(errorFindings.length).toBeGreaterThan(0);
    expect(errorFindings.every((finding) => finding.severity === 'error')).toBe(true);
    expect(errorFindings.some((finding) => finding.ruleId === 'HTTP_METHOD_MISMATCH')).toBe(true);
    expect(unresolvedFindings).toHaveLength(1);
    expect(unresolvedFindings[0]?.evidence.length).toBeGreaterThan(0);
    expect(limited.json?.returned).toBe(1);
    expect(limited.json?.truncated).toBe(true);
    expect(fs.existsSync(path.join(brokenRoot, 'apps/web/src/scanner-executed.txt'))).toBe(false);
    expect(fs.existsSync(path.join(brokenRoot, 'ran.txt'))).toBe(false);
  });

  it('returns a normalized operation and refuses to include a bearer token', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: {
          '/api/items': {
            get: {
              operationId: 'listItems',
              parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }],
              responses: {
                '200': {
                  description: 'ok',
                  content: {
                    'application/json': {
                      schema: { type: 'string', enum: ['Bearer secret-token-value'] },
                    },
                  },
                },
              },
            },
          },
        },
      },
      source: 'export function load() { return fetch("/api/items"); }\n',
    });
    const client = await connect();
    await call(client, 'scan_project', { projectPath: root });
    const operation = await call(client, 'get_contract_operation', {
      method: 'get',
      path: '/api/items',
    });
    expect(operation.json?.found).toBe(true);
    const body = JSON.stringify(operation.json);
    expect(body).toContain('listItems');
    expect(body).toContain('requestSchema');
    expect(body).toContain('responseSchema');
    expect(body).toContain('"name":"q"');
    expect(body).not.toContain('secret-token-value');
    expect(body).toContain('[redacted]');
  });

  it('reports scan summary counts and duration', async () => {
    const client = await connect();
    await call(client, 'scan_project', { projectPath: validRoot });
    const summary = await call(client, 'get_scan_summary', {});
    expect(summary.json).toMatchObject({
      scanned: true,
      callsDetected: 6,
      callsMatched: 6,
      callsUnresolved: 0,
      errors: 0,
      warnings: 0,
    });
    expect(summary.json?.requestBodiesChecked).toEqual(expect.any(Number));
    expect(summary.json?.responseSchemasChecked).toEqual(expect.any(Number));
    expect(summary.json?.durationMs).toEqual(expect.any(Number));
  });

  it('rejects a missing project, a file path, and a missing config', async () => {
    const client = await connect();
    const missing = await call(client, 'scan_project', {
      projectPath: path.join(os.tmpdir(), 'fssync-mcp-missing-project'),
    });
    const filePath = await call(client, 'scan_project', {
      projectPath: path.join(validRoot, 'openapi.json'),
    });
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-noconfig-'));
    const noConfig = await call(client, 'scan_project', { projectPath: empty });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/does not exist/);
    expect(filePath.isError).toBe(true);
    expect(filePath.text).toMatch(/not a directory/);
    expect(noConfig.isError).toBe(true);
    expect(noConfig.text).toMatch(/Config not found/);
  });

  it('does not read a .env config', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-env-'));
    const secret = 'super-secret-mcp-value';
    fs.writeFileSync(path.join(root, '.env'), `TOKEN=${secret}\n`);
    const client = await connect();
    const result = await call(client, 'scan_project', {
      projectPath: root,
      configPath: '.env',
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/sensitive file/);
    expect(result.text).not.toContain(secret);
  });

  it('reports that no scan has been performed', async () => {
    const client = await connect();
    const findings = await call(client, 'get_findings', {});
    const summary = await call(client, 'get_scan_summary', {});
    const operation = await call(client, 'get_contract_operation', {
      method: 'GET',
      path: '/api/items',
    });
    expect(findings.isError).toBe(true);
    expect(findings.text).toMatch(/No scan has been performed/);
    expect(summary.isError).toBe(true);
    expect(summary.text).toMatch(/No scan has been performed/);
    expect(operation.isError).toBe(true);
    expect(operation.text).toMatch(/No scan has been performed/);
  });

  it('caps tool output', async () => {
    const client = await connect({ maxOutputChars: 400 });
    const result = await call(client, 'scan_project', { projectPath: brokenRoot });
    expect(result.text.length).toBeLessThanOrEqual(400);
    expect(result.json?.truncated).toBe(true);
    const direct = boundOutput(
      {
        ok: true,
        findings: Array.from({ length: 20 }, (_, index) => ({ index, text: 'x'.repeat(80) })),
      },
      200,
    );
    expect(direct.text.length).toBeLessThanOrEqual(200);
    expect(direct.payload.truncated).toBe(true);
  });

  it('returns a paged dependency graph without a prior scan', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      },
      source: `
        export function one() { return 1; }
        export function two() { return one(); }
        export function load() { return fetch("/api/items"); }
        export function missing() { return fetch("/api/missing"); }
        export function run(name: string) { return one[name](); }
        export function other(name: string) { return two[name](); }
      `,
    });
    const before = fingerprint(root);
    const client = await connect();
    const page = await call(client, 'get_dependency_graph', {
      projectPath: root,
      nodeLimit: 1,
      edgeLimit: 1,
    });
    expect(page.isError).toBeFalsy();
    expect(page.json?.schemaVersion).toBe('1.1.0');
    expect(page.json?.cached).toBe(false);
    expect(page.text).not.toContain(root);
    const pagination = page.json?.pagination as {
      truncated: boolean;
      returnedNodes: number;
      matchedNodes: number;
      omittedNodes: number;
      nodeCount?: number;
    };
    expect(pagination.returnedNodes).toBe(1);
    expect(pagination.truncated).toBe(true);
    expect(pagination.omittedNodes).toBe(pagination.matchedNodes - 1);
    expect(page.json?.nodeCount).toBe(pagination.matchedNodes);

    const functions = await call(client, 'get_dependency_graph', {
      projectPath: root,
      nodeType: 'FUNCTION',
      nodeLimit: 100,
      edgeLimit: 1,
    });
    const functionNodes = functions.json?.nodes as Array<{ type: string }>;
    expect(functionNodes.length).toBeGreaterThan(0);
    expect(functionNodes.every((node) => node.type === 'FUNCTION')).toBe(true);

    const consumes = await call(client, 'get_dependency_graph', {
      projectPath: root,
      edgeType: 'CONSUMES_API',
      nodeLimit: 1,
      edgeLimit: 100,
    });
    const consumeEdges = consumes.json?.edges as Array<{ type: string }>;
    expect(consumeEdges.length).toBeGreaterThan(0);
    expect(consumeEdges.every((edge) => edge.type === 'CONSUMES_API')).toBe(true);
    const edgeCounts = consumes.json?.edgeCounts as { CONSUMES_API: number };
    expect(edgeCounts.CONSUMES_API).toBe(consumeEdges.length);

    const ids: string[] = [];
    const nodeCount = page.json?.nodeCount as number;
    for (let offset = 0; offset < nodeCount; offset += 1) {
      const slice = await call(client, 'get_dependency_graph', {
        projectPath: root,
        nodeOffset: offset,
        nodeLimit: 1,
        edgeLimit: 1,
        diagnosticLimit: 1,
        omissionLimit: 1,
      });
      const nodes = slice.json?.nodes as Array<{ id: string; type: string; name: string }>;
      expect(nodes).toHaveLength(1);
      const node = nodes[0];
      if (!node) throw new Error('missing node');
      expect(node.id).toEqual(expect.any(String));
      expect(node.type).toEqual(expect.any(String));
      expect(node.name).toEqual(expect.any(String));
      ids.push(node.id);
      expect(slice.json?.cached).toBe(true);
    }
    expect(new Set(ids).size).toBe(nodeCount);

    const again = await call(client, 'get_dependency_graph', {
      projectPath: root,
      nodeLimit: 100,
      edgeLimit: 100,
    });
    expect(again.json?.nodes).toEqual(
      (
        await call(client, 'get_dependency_graph', {
          projectPath: root,
          nodeLimit: 100,
          edgeLimit: 100,
        })
      ).json?.nodes,
    );
    expect(again.json?.edges).toEqual(
      (
        await call(client, 'get_dependency_graph', {
          projectPath: root,
          nodeLimit: 100,
          edgeLimit: 100,
        })
      ).json?.edges,
    );

    const omissions = again.json?.omissions as Array<{ reason: string }>;
    expect(omissions.map((item) => item.reason)).toContain('missing-endpoint');
    expect(
      (again.json?.nodes as Array<{ name: string }>).some((node) =>
        node.name.includes('/api/missing'),
      ),
    ).toBe(false);
    const diagnostics = again.json?.diagnostics as Array<{ source: string; reason: string }>;
    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'structure', reason: 'dynamic-call' }),
      ]),
    );
    const limitedDiagnostics = await call(client, 'get_dependency_graph', {
      projectPath: root,
      diagnosticLimit: 1,
      nodeLimit: 1,
      edgeLimit: 1,
      omissionLimit: 1,
    });
    const diagnosticPage = limitedDiagnostics.json?.pagination as {
      returnedDiagnostics: number;
      omittedDiagnostics: number;
      truncated: boolean;
    };
    expect(diagnosticPage.returnedDiagnostics).toBe(1);
    expect(diagnosticPage.omittedDiagnostics).toBeGreaterThan(0);
    expect(diagnosticPage.truncated).toBe(true);

    const known = (again.json?.nodes as Array<{ id: string }>)[0];
    const byId = await call(client, 'get_dependency_graph', {
      projectPath: root,
      nodeId: known?.id,
      nodeLimit: 10,
      edgeLimit: 100,
    });
    expect(byId.json?.nodeFound).toBe(true);
    expect(byId.json?.nodes).toHaveLength(1);
    const missingId = await call(client, 'get_dependency_graph', {
      projectPath: root,
      nodeId: 'function:missing',
    });
    expect(missingId.json?.nodeFound).toBe(false);
    expect(missingId.json?.nodes).toEqual([]);
    expect(missingId.json?.edges).toEqual([]);
    expect(missingId.json?.nodeCount).toBe(nodeCount);

    fs.appendFileSync(path.join(root, 'web/src/api.ts'), 'export function extra() { return 3; }\n');
    const changed = await call(client, 'get_dependency_graph', {
      projectPath: root,
      nodeType: 'FUNCTION',
      nodeLimit: 100,
      edgeLimit: 1,
    });
    expect(changed.json?.cached).toBe(false);
    expect(changed.json?.nodes as Array<{ name: string }>).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'extra' })]),
    );
    const source = fs.readFileSync(path.join(root, 'web/src/api.ts'), 'utf8');
    await call(client, 'get_dependency_graph', { projectPath: root, nodeLimit: 1, edgeLimit: 1 });
    expect(fs.readFileSync(path.join(root, 'web/src/api.ts'), 'utf8')).toBe(source);
    expect(fingerprint(root)).not.toBe(before);
  });

  it('rejects invalid graph filters and an empty graph stays empty', async () => {
    const client = await connect();
    const low = await call(client, 'get_dependency_graph', {
      projectPath: validRoot,
      nodeLimit: 0,
    });
    const negative = await call(client, 'get_dependency_graph', {
      projectPath: validRoot,
      edgeOffset: -1,
    });
    const unknownType = await call(client, 'get_dependency_graph', {
      projectPath: validRoot,
      nodeType: 'CLASS',
    });
    expect(low.isError).toBe(true);
    expect(negative.isError).toBe(true);
    expect(unknownType.isError).toBe(true);

    const empty = writeMiniProject({
      openapi: { openapi: '3.0.3', info: { title: 'empty', version: '1' }, paths: {} },
      source: null,
    });
    const result = await call(client, 'get_dependency_graph', { projectPath: empty });
    expect(result.json).toMatchObject({
      ok: true,
      schemaVersion: '1.1.0',
      nodeCount: 0,
      edgeCount: 0,
      linkedCalls: 0,
      nodes: [],
      edges: [],
      omissions: [],
      diagnostics: [],
    });
    expect((result.json?.pagination as { truncated: boolean }).truncated).toBe(false);
  });

  it('refuses a graph page that exceeds the output limit', async () => {
    const client = await connect({ maxOutputChars: 400 });
    const result = await call(client, 'get_dependency_graph', { projectPath: validRoot });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/output limit/);
    expect(result.text).not.toContain('"nodes"');
  });

  it('reports static dependents without mutating the project or replacing the other tools', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      },
      source: `
        export function load() { return fetch("/api/items"); }
        export function page() { return load(); }
        export function mention() { const callback = load; return callback; }
      `,
    });
    const before = fingerprint(root);
    const client = await connect();
    const graph = await call(client, 'get_dependency_graph', {
      projectPath: root,
      nodeLimit: 100,
      edgeLimit: 100,
    });
    expect(graph.json?.cached).toBe(false);
    const operation = 'operation:GET /api/items';
    const impact = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: operation,
    });
    expect(impact.isError).toBeFalsy();
    expect(impact.json?.cached).toBe(true);
    expect(impact.json?.found).toBe(true);
    expect(impact.json?.note).toMatch(/does not mean the code runs at runtime/);
    expect(impact.text).not.toContain(root);
    const impacted = impact.json?.impacted as Array<{
      name: string;
      distance: number;
      path: Array<{ name: string }>;
      edges: Array<{ type: string }>;
    }>;
    expect(impacted.map((item) => item.name)).toEqual(
      expect.arrayContaining(['GET /api/items', 'load', 'page', 'mention']),
    );
    const page = impacted.find((item) => item.name === 'page');
    const mention = impacted.find((item) => item.name === 'mention');
    expect(page?.edges.map((edge) => edge.type)).toContain('CALLS');
    expect(mention?.edges.at(-1)?.type).toBe('REFERENCES');
    expect(page?.path.length).toBe((page?.distance ?? 0) + 1);

    const direct = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: operation,
      maxDepth: 1,
    });
    expect((direct.json?.impacted as Array<{ type: string }>).map((item) => item.type)).toEqual([
      'API_CALL',
    ]);
    expect(direct.json?.boundedByDepth).toBe(true);

    const functions = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: operation,
      nodeType: 'FUNCTION',
      limit: 100,
    });
    const functionImpacts = functions.json?.impacted as Array<{
      type: string;
      path: Array<{ type: string }>;
    }>;
    expect(functionImpacts.every((item) => item.type === 'FUNCTION')).toBe(true);
    expect(functionImpacts.some((item) => item.path.some((step) => step.type === 'API_CALL'))).toBe(
      true,
    );

    const consumes = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: operation,
      edgeType: 'CONSUMES_API',
    });
    expect((consumes.json?.impacted as Array<{ type: string }>).map((item) => item.type)).toEqual([
      'API_CALL',
    ]);

    const paged = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: operation,
      limit: 1,
      offset: 0,
    });
    expect(paged.json?.pagination).toMatchObject({ returned: 1, truncated: true });
    const next = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: operation,
      limit: 1,
      offset: 1,
    });
    const firstId = (paged.json?.impacted as Array<{ id: string }>)[0]?.id;
    const secondId = (next.json?.impacted as Array<{ id: string }>)[0]?.id;
    expect(firstId).not.toBe(secondId);
    expect((next.json?.impacted as Array<{ path: unknown[] }>)[0]?.path.length).toBeGreaterThan(1);

    const repeated = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: operation,
      limit: 100,
    });
    expect(repeated.json?.impacted).toEqual(impact.json?.impacted);
    expect(repeated.json?.cached).toBe(true);

    const unknown = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'function:missing',
    });
    expect(unknown.json?.found).toBe(false);
    expect(unknown.json?.impacted).toEqual([]);
    const invalid = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: operation,
      maxDepth: 0,
    });
    const badType = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: operation,
      nodeType: 'CLASS',
    });
    expect(invalid.isError).toBe(true);
    expect(badType.isError).toBe(true);

    const scan = await call(client, 'scan_project', { projectPath: root });
    expect(scan.json?.ok).toBe(true);
    expect(scan.json?.summary).toBeDefined();
    expect(fingerprint(root)).toBe(before);
  });

  it('applies relation filters over MCP without crossing import edges in semantic mode', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'reader', version: '1' },
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      },
      source: 'export function getItem() { return fetch("/api/items"); }\n',
    });
    fs.writeFileSync(
      path.join(root, 'web/src/Page.tsx'),
      [
        'import { getItem } from "./api";',
        'export function Page() {',
        '  const query = { queryFn: () => getItem() };',
        '  return <section>{String(query)}</section>;',
        '}',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(root, 'web/src/App.tsx'),
      'import { Page } from "./Page";\nexport function App() { return <Page />; }\n',
    );
    fs.writeFileSync(
      path.join(root, 'web/src/main.tsx'),
      'import { App } from "./App";\nexport const ready = true;\n',
    );
    const client = await connect();
    const badRelation = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
      relation: 'imports',
    });
    expect(badRelation.isError).toBe(true);

    const semantic = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
      relation: 'semantic',
      maxDepth: 8,
      limit: 100,
    });
    expect(semantic.isError).toBeFalsy();
    expect(semantic.json?.schemaVersion).toBe('1.1.0');
    expect(semantic.json?.relation).toBe('semantic');
    const semanticNodes = semantic.json?.impacted as Array<{
      name: string;
      type: string;
      id: string;
      edges: Array<{ type: string }>;
      path: unknown[];
      distance: number;
    }>;
    const page = semanticNodes.find((item) => item.name === 'Page');
    expect(page?.edges.map((edge) => edge.type)).toContain('ENCLOSED_BY');
    expect(
      semanticNodes.some((item) => item.name === 'App' && item.type === 'REACT_COMPONENT'),
    ).toBe(true);
    expect(semanticNodes.some((item) => item.id === 'module:web/src/main.tsx')).toBe(false);

    const defaults = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
      maxDepth: 8,
      limit: 100,
    });
    expect(defaults.json?.relation).toBe('all');
    const allNodes = defaults.json?.impacted as Array<{ id: string }>;
    expect(allNodes.some((item) => item.id === 'module:web/src/main.tsx')).toBe(true);
    expect(allNodes.some((item) => item.id === page?.id)).toBe(true);

    const modules = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
      relation: 'module',
      maxDepth: 8,
    });
    expect(modules.json?.impacted).toEqual([]);

    const intersect = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
      relation: 'semantic',
      edgeType: 'IMPORTS',
      maxDepth: 8,
    });
    expect(intersect.json?.impacted).toEqual([]);
    expect(intersect.json?.filtersIntersect).toBe(true);

    const shallow = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
      relation: 'semantic',
      maxDepth: 1,
    });
    expect(shallow.json?.boundedByDepth).toBe(true);
    expect((shallow.json?.impacted as Array<{ type: string }>).map((item) => item.type)).toEqual([
      'API_CALL',
    ]);
    const paged = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
      relation: 'semantic',
      limit: 1,
      offset: 0,
      maxDepth: 8,
    });
    expect(paged.json?.pagination).toMatchObject({ returned: 1, truncated: true });
    expect(
      (paged.json?.impacted as Array<{ path: unknown[]; distance: number }>)[0]?.path.length,
    ).toBe(((paged.json?.impacted as Array<{ distance: number }>)[0]?.distance ?? 0) + 1);
  });

  it('refuses an impact page that exceeds the output limit', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      },
      source: 'export function load() { return fetch("/api/items"); }\n',
    });
    const client = await connect({ maxOutputChars: 300 });
    const result = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/output limit/);
  });

  it('does not modify scanned source', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      },
      source: 'export function load() { return fetch("/api/items"); }\n',
    });
    const before = fingerprint(root);
    const source = fs.readFileSync(path.join(root, 'web/src/api.ts'), 'utf8');
    const client = await connect();
    await call(client, 'scan_project', { projectPath: root });
    expect(fingerprint(root)).toBe(before);
    expect(fs.readFileSync(path.join(root, 'web/src/api.ts'), 'utf8')).toBe(source);
  });

  it('speaks MCP over stdio without writing logs to stdout', async () => {
    const captured = await captureInitializeStdout();
    expect(captured.stderr).toBe('');
    expect(captured.stdout.startsWith('{')).toBe(true);
    const lines = captured.stdout.split('\n').filter((line) => line.length > 0);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const message = JSON.parse(line) as { jsonrpc?: string };
      expect(message.jsonrpc).toBe('2.0');
    }

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'fssync-stdio', version: '0.0.0' });
    clients.push(client);
    await client.connect(transport);
    const listed = await client.listTools();
    expect(listed.tools).toHaveLength(19);
    const impactTool = listed.tools.find((tool) => tool.name === 'get_change_impact');
    expect(JSON.stringify(impactTool?.inputSchema ?? {})).toContain('ENCLOSED_BY');
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'stdio', version: '1' },
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      },
      source: 'export function load() { return fetch("/api/items"); }\n',
    });
    const impact = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
      relation: 'all',
      maxDepth: 4,
      limit: 20,
    });
    expect(impact.isError).toBeFalsy();
    expect(impact.json?.schemaVersion).toBe('1.1.0');
    expect(impact.json?.relation).toBe('all');
    expect(impact.json?.note).toMatch(/does not mean the code runs at runtime/);
    await client.close();
  });

  it('keeps classified diagnostics and existing graph pages compatible', async () => {
    const client = await connect();
    const root = await writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'diagnostics', version: '1' },
        paths: {},
      },
      source: `
        import { useState } from "react";
        function useLocalState(initial: number) {
          return [initial, (next: number) => next] as const;
        }
        export function Page() {
          const [value, setValue] = useState(0);
          const [other, setOther] = useLocalState(0);
          setValue(1);
          setOther(2);
          return value + other;
        }
      `,
    });
    const graph = await call(client, 'get_dependency_graph', {
      projectPath: root,
      nodeLimit: 50,
      edgeLimit: 50,
      diagnosticLimit: 10,
    });
    expect(graph.isError).toBeFalsy();
    expect(graph.json?.schemaVersion).toBe('1.1.0');
    const diagnostics = graph.json?.diagnostics as Array<{
      source: string;
      reason: string;
      detail: string;
      classification: string;
    }>;
    expect(diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: 'structure',
          reason: 'unresolved-callee',
          detail: "Call of 'setValue' does not resolve to one scanned function.",
          classification: 'framework-boundary',
        }),
        expect.objectContaining({
          source: 'structure',
          reason: 'unresolved-callee',
          detail: "Call of 'setOther' does not resolve to one scanned function.",
          classification: 'unresolved-local',
        }),
      ]),
    );
    expect(diagnostics).toHaveLength(2);
    expect(graph.json?.diagnosticCounts).toEqual({
      'framework-boundary': 1,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 1,
      unknown: 0,
    });
    const page = graph.json?.pagination as { diagnosticCount: number; truncated: boolean };
    expect(page.diagnosticCount).toBe(2);
    expect(page.truncated).toBe(false);
    const limited = await call(client, 'get_dependency_graph', {
      projectPath: root,
      diagnosticLimit: 1,
      nodeLimit: 1,
      edgeLimit: 1,
    });
    expect((limited.json?.diagnostics as unknown[]).length).toBe(1);
    expect(limited.json?.diagnosticCounts).toEqual(graph.json?.diagnosticCounts);
    expect((limited.json?.pagination as { omittedDiagnostics: number }).omittedDiagnostics).toBe(1);
    await client.close();
  });

  it('redacts classification evidence in graph diagnostics', async () => {
    const client = await connect();
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'diagnostics', version: '1' },
        paths: {},
      },
      source: `
        export function Page(fssync_syn_secret_testtoken: () => void) {
          fssync_syn_secret_testtoken();
          return 1;
        }
      `,
    });
    const graph = await call(client, 'get_dependency_graph', {
      projectPath: root,
      diagnosticLimit: 5,
    });
    expect(graph.isError).toBeFalsy();
    const diagnostic = (
      graph.json?.diagnostics as Array<{ detail: string; classificationEvidence: string[] }>
    )[0];
    expect(diagnostic?.detail).not.toContain('fssync_syn_secret_testtoken');
    expect(diagnostic?.classificationEvidence).toEqual(['parameter [redacted]']);
    expect(graph.json?.diagnosticCounts).toEqual({
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 1,
      unknown: 0,
    });
    await client.close();
  });

  it('rejects an unknown task direction and reuses the graph cache', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      },
      source: `
        export function load() { return fetch("/api/items"); }
        export function other() { return load(); }
      `,
    });
    const client = await connect();
    const invalid = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'sideways',
      symbols: ['load'],
    });
    expect(invalid.isError).toBe(true);
    const first = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependents',
      symbols: ['load'],
      characterBudget: 100_000,
    });
    const second = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependents',
      symbols: ['load'],
      characterBudget: 100_000,
    });
    expect(first.isError).toBeFalsy();
    expect(first.json?.contextVersion).toBe('2.0.0');
    expect(first.json?.graphSchemaVersion).toBe('1.1.0');
    expect(first.json?.descriptionUsedForRetrieval).toBe(false);
    expect(first.json?.relation).toBe('semantic');
    expect(validateEnvelopeIntegrity(first.json as unknown as TaskContextEnvelope)).toEqual({
      valid: true,
      errors: [],
    });
    expect(first.text).not.toContain(root);
    expect((first.json?.timing as { cached?: boolean } | undefined)?.cached).toBe(false);
    expect((second.json?.timing as { cached?: boolean } | undefined)?.cached).toBe(true);
    const impact = await call(client, 'get_change_impact', {
      projectPath: root,
      nodeId: 'operation:GET /api/items',
      relation: 'semantic',
    });
    expect(impact.isError).toBeFalsy();
    expect(impact.json?.schemaVersion).toBe('1.1.0');
    const secret = 'fssync_syn_secret_taskdescription';
    const sentinel = '/tmp/fssync-secret-task-path';
    const redacted = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependents',
      symbols: ['load'],
      description: `Bearer ${secret} ${sentinel}`,
      characterBudget: 100_000,
    });
    expect(redacted.isError).toBeFalsy();
    expect(redacted.text).not.toContain(secret);
    expect(redacted.text).not.toContain(sentinel);
    expect(redacted.text).toContain('[redacted-path]');
    expect(redacted.json?.descriptionUsedForRetrieval).toBe(false);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('rejects a task context that cannot fit the byte cap without slicing JSON', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      },
      source: `export function load() { return fetch("/api/items"); }`,
    });
    const client = await connect({ maxOutputChars: 400 });
    const result = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependents',
      symbols: ['load'],
      characterBudget: 400,
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/minimum context envelope/);
    expect(result.text).not.toContain('"contextVersion"');
    expect(result.json).toBeNull();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('supports optional format="compact" on get_task_context while keeping v2 as default and validating format', async () => {
    const root = writeMiniProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'compact-mcp', version: '1' },
        paths: {
          '/api/items': {
            get: { operationId: 'ListItems', responses: { '200': { description: 'ok' } } },
          },
        },
      },
      source: 'export function getItems() { return fetch("/api/items"); }\n',
    });
    fs.writeFileSync(
      path.join(root, 'web/src/Page.tsx'),
      [
        'import { getItems } from "./api";',
        'export function Page() {',
        '  const load = () => getItems();',
        '  return <main>{String(load)}</main>;',
        '}',
        '',
      ].join('\n'),
    );

    const client = await connect();

    // Documentation tools are registered; get_task_context still carries optional format.
    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name).sort()).toEqual([...PRODUCTION_TOOL_NAMES].sort());

    // Default format remains v2.
    const v2Default = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependencies',
      relation: 'semantic',
      symbols: [{ name: 'Page', file: 'web/src/Page.tsx' }],
    });
    expect(v2Default.isError).toBeFalsy();
    expect(v2Default.json?.contextVersion).toBe('2.0.0');
    expect(validateEnvelopeIntegrity(v2Default.json as unknown as TaskContextEnvelope)).toEqual({
      valid: true,
      errors: [],
    });

    // Explicit format="compact" returns a valid compact envelope with retained API operation.
    const compactRaw = await client.callTool({
      name: 'get_task_context',
      arguments: {
        projectPath: root,
        direction: 'dependencies',
        relation: 'semantic',
        format: 'compact',
        symbols: [{ name: 'Page', file: 'web/src/Page.tsx' }],
      },
    });
    expect(compactRaw.isError).toBeFalsy();
    const block = compactRaw.content[0];
    const compactText = block && block.type === 'text' ? block.text : '';
    const compactEnv = JSON.parse(compactText) as CompactTaskContextEnvelope;
    expect(compactEnv.format).toBe('compact');
    expect(compactEnv.compactVersion).toBe('1.0.0');
    expect(compactEnv.operations).toHaveLength(1);
    expect(compactEnv.operations[0]?.method).toBe('GET');
    expect(compactEnv.operations[0]?.path).toBe('/api/items');
    expect(compactEnv.operations[0]?.opId).toBe('ListItems');
    expect(validateCompactEnvelopeIntegrity(compactEnv)).toEqual({ valid: true, errors: [] });
    // Existing MCP wrapper behavior (`content` + `structuredContent`) is preserved.
    expect(compactRaw.structuredContent).toEqual(compactEnv);
    expect(compactText.length).toBeLessThan(v2Default.text.length);

    // Invalid format value is rejected by MCP schema validation.
    const invalidFormat = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependencies',
      format: 'xml',
      symbols: ['Page'],
    });
    expect(invalidFormat.isError).toBe(true);

    // Extremely small budget in compact mode rejects explicitly without truncated JSON.
    const tinyClient = await connect({ maxOutputChars: 200 });
    const tinyCompact = await call(tinyClient, 'get_task_context', {
      projectPath: root,
      direction: 'dependencies',
      format: 'compact',
      symbols: ['Page'],
      characterBudget: 200,
    });
    expect(tinyCompact.isError).toBe(true);
    expect(tinyCompact.text).toMatch(/minimum compact context envelope/);
    expect(tinyCompact.json).toBeNull();

    // includeSnippets: true in compact mode returns verified AST snippets with exact source lines.
    const withSnippetsRaw = await client.callTool({
      name: 'get_task_context',
      arguments: {
        projectPath: root,
        direction: 'dependencies',
        relation: 'semantic',
        format: 'compact',
        includeSnippets: true,
        symbols: [{ name: 'Page', file: 'web/src/Page.tsx' }],
      },
    });
    expect(withSnippetsRaw.isError).toBeFalsy();
    const snipBlock = withSnippetsRaw.content[0];
    const snipText = snipBlock && snipBlock.type === 'text' ? snipBlock.text : '';
    const snipEnv = JSON.parse(snipText) as CompactTaskContextEnvelope;
    expect(validateCompactEnvelopeIntegrity(snipEnv)).toEqual({ valid: true, errors: [] });
    expect(withSnippetsRaw.structuredContent).toEqual(snipEnv);
    expect(snipEnv.query.includeSnippets).toBe(true);
    expect(snipEnv.snippets?.length).toBeGreaterThanOrEqual(2);
    expect(snipEnv.snippets?.some((s) => s.code.includes('fetch("/api/items")'))).toBe(true);
    expect(snipEnv.uncertainty).toContain('source-snippets-untrusted-data');

    // Incompatible parameter combinations (includeSnippets=true with default or explicit v2) are rejected.
    const incompatibleDefault = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependencies',
      includeSnippets: true,
      symbols: ['Page'],
    });
    expect(incompatibleDefault.isError).toBe(true);
    expect(incompatibleDefault.text).toMatch(/only supported when format is "compact"/);

    const incompatibleV2 = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependencies',
      format: 'v2',
      includeSnippets: true,
      symbols: ['Page'],
    });
    expect(incompatibleV2.isError).toBe(true);
    expect(incompatibleV2.text).toMatch(/only supported when format is "compact"/);

    // Invalid includeSnippets type rejected by MCP Zod schema.
    const invalidSnipType = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependencies',
      format: 'compact',
      includeSnippets: 'yes',
      symbols: ['Page'],
    });
    expect(invalidSnipType.isError).toBe(true);

    // Modifying a file on disk refreshes the snapshot via fingerprint and extracts fresh lines safely.
    fs.writeFileSync(
      path.join(root, 'web/src/api.ts'),
      '// refreshed header\nexport function getItems() { return fetch("/api/items"); }\n',
    );
    const refreshed = await call(client, 'get_task_context', {
      projectPath: root,
      direction: 'dependencies',
      relation: 'semantic',
      format: 'compact',
      includeSnippets: true,
      symbols: [{ name: 'Page', file: 'web/src/Page.tsx' }],
    });
    expect(refreshed.isError).toBeFalsy();
    const refreshedEnv = refreshed.json as unknown as CompactTaskContextEnvelope;
    expect(validateCompactEnvelopeIntegrity(refreshedEnv)).toEqual({ valid: true, errors: [] });
    const apiSnip = refreshedEnv.snippets?.find((s) => s.code.includes('getItems'));
    expect(apiSnip?.lines).toEqual([2, 2]);

    fs.rmSync(root, { recursive: true, force: true });
  });

  async function connect(options?: { maxOutputChars?: number }): Promise<Client> {
    const server = createFssyncServer(options);
    const client = new Client({ name: 'fssync-test', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
    clients.push(client);
    return client;
  }
});

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolText> {
  const result = await client.callTool({ name, arguments: args });
  const block = result.content[0];
  const text = block && block.type === 'text' ? block.text : '';
  let json: Record<string, unknown> | null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { ...(result.isError ? { isError: true } : {}), text, json };
}

function writeMiniProject(input: { openapi: unknown; source: string | null }): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-mini-'));
  fs.mkdirSync(path.join(root, 'web/src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'openapi.json'), JSON.stringify(input.openapi));
  fs.writeFileSync(
    path.join(root, 'fssync.config.json'),
    JSON.stringify({ frontend: { root: './web' }, backend: { openapi: './openapi.json' } }),
  );
  if (input.source !== null) fs.writeFileSync(path.join(root, 'web/src/api.ts'), input.source);
  fs.writeFileSync(
    path.join(root, 'web/tsconfig.json'),
    JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', jsx: 'react-jsx', strict: true },
      include: ['src'],
    }),
  );
  return root;
}

function fingerprint(directory: string): string {
  const hash = createHash('sha256');
  const files: string[] = [];
  const walk = (current: string) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  walk(directory);
  for (const file of files.sort()) {
    hash.update(path.relative(directory, file));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex');
}

function captureInitializeStdout(): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverEntry], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`stdio server produced no JSON-RPC response. stderr=${stderr}`));
    }, 5000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      if (stdout.includes('\n')) {
        clearTimeout(timer);
        child.kill();
        resolve({ stdout, stderr });
      }
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'fssync-raw', version: '0.0.0' },
        },
      })}\n`,
    );
  });
}
