import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it } from 'vitest';
import { ANALYZE_API_CHANGE_TOOL_NAME, ANALYZE_API_CHANGE_VERSION } from './analyze-api-change.js';
import { createFssyncServer } from './server.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const builtServer = path.join(repoRoot, 'apps/mcp-server/dist/main.js');

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createFixtureProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-analyze-api-change-'));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, 'web/src/features'), { recursive: true });
  fs.mkdirSync(path.join(root, 'web/src/types'), { recursive: true });

  fs.writeFileSync(
    path.join(root, 'fssync.config.json'),
    JSON.stringify(
      {
        frontend: { root: './web', tsconfig: './web/tsconfig.json' },
        backend: { openapi: './openapi.json' },
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(root, 'web/tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        jsx: 'react-jsx',
        strict: true,
        noEmit: true,
      },
      include: ['src/**/*'],
    }),
  );
  fs.writeFileSync(
    path.join(root, 'openapi.json'),
    JSON.stringify(
      {
        openapi: '3.0.3',
        info: { title: 'Demo API', version: '1.0.0' },
        paths: {
          '/api/orders': {
            get: {
              operationId: 'ListOrders',
              responses: {
                '200': {
                  description: 'Order list',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'array',
                        items: { $ref: '#/components/schemas/OrderItem' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        components: {
          schemas: {
            OrderItem: {
              type: 'object',
              required: ['id', 'title'],
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
              },
            },
          },
        },
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(root, 'web/src/types/models.ts'),
    'export interface OrderItem { id: string; title: string; }\n',
  );
  fs.writeFileSync(
    path.join(root, 'web/src/features/OrdersPage.tsx'),
    [
      "import type { OrderItem } from '../types/models';",
      '// Multibyte comment: ČĆŽŠĐ — porudžbine',
      'export async function fetchOrders(): Promise<OrderItem[]> {',
      "  const res = await fetch('/api/orders');",
      '  return (await res.json()) as OrderItem[];',
      '}',
      'export function OrdersPage() {',
      '  const options = { queryKey: ["orders"], queryFn: fetchOrders };',
      '  void fetchOrders();',
      '  return options;',
      '}',
      '',
    ].join('\n'),
  );
  fs.writeFileSync(
    path.join(root, 'web/src/App.tsx'),
    [
      "import { OrdersPage } from './features/OrdersPage';",
      'export function App() {',
      '  return OrdersPage();',
      '}',
      '',
    ].join('\n'),
  );

  return root;
}

describe('F6.6h.2 experimental analyze_api_change MCP tool', () => {
  it('keeps default production stdio tool discovery without analyze_api_change (19 tools including docs + Test Intelligence)', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [builtServer],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'f66h-default-check', version: '0.1.0' });
    await client.connect(transport);
    try {
      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name).sort();
      expect(names).toEqual([
        'detect_documentation_drift',
        'detect_test_gaps',
        'generate_tests',
        'get_affected_tests',
        'get_business_rules',
        'get_change_impact',
        'get_contract_operation',
        'get_dependency_graph',
        'get_documentation_status',
        'get_feature_context',
        'get_findings',
        'get_requirements',
        'get_scan_summary',
        'get_task_context',
        'get_test_context',
        'get_test_quality',
        'list_features',
        'plan_tests',
        'scan_project',
      ]);
      expect(names).not.toContain(ANALYZE_API_CHANGE_TOOL_NAME);
    } finally {
      await client.close();
    }
  });

  it('registers analyze_api_change only when opted in via --experimental-tools over real stdio, enforces UTF-8 byte budget, and returns deterministic contract + callers + dependents + clues + verified complete files', async () => {
    const projectRoot = createFixtureProject();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [builtServer, '--experimental-tools'],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'f66h-exp-check', version: '0.1.0' });
    await client.connect(transport);
    try {
      const listed = await client.listTools();
      const names = listed.tools.map((t) => t.name);
      expect(names).toContain(ANALYZE_API_CHANGE_TOOL_NAME);

      const first = await client.callTool({
        name: ANALYZE_API_CHANGE_TOOL_NAME,
        arguments: {
          projectPath: projectRoot,
          operationId: 'ListOrders',
          intendedChange: 'Wrap response in { items, totalCount }',
          maxUtf8Bytes: 12_000,
        },
      });
      expect(first.isError).not.toBe(true);
      const rawText = (first.content as Array<{ type: string; text: string }>)[0]!.text;
      const utf8Bytes = Buffer.byteLength(rawText, 'utf8');
      expect(utf8Bytes).toBeLessThanOrEqual(12_000);

      const parsed = JSON.parse(rawText) as {
        version: string;
        experimental: boolean;
        sourceUntrusted: boolean;
        target: { method: string; path: string; operationId: string };
        contract: { method: string; path: string };
        directCallers: Array<{ name: string; file: string }>;
        transitiveDependents: Array<{ name: string }>;
        relatedTypes: string[];
        cacheAndMutationClues: Array<{ kind: string; file: string }>;
        completeFiles: Array<{ f: string; fileComplete: boolean; untrustedData: boolean }>;
        uncertainty: string[];
        suggestedVerification: string[];
        budget: { effectiveMaxUtf8Bytes: number; finalSerializedUtf8Bytes: number };
      };
      expect(parsed.version).toBe(ANALYZE_API_CHANGE_VERSION);
      expect(parsed.experimental).toBe(true);
      expect(parsed.sourceUntrusted).toBe(true);
      expect(parsed.target.method).toBe('GET');
      expect(parsed.target.path).toBe('/api/orders');
      expect(parsed.target.operationId).toBe('ListOrders');
      expect(parsed.contract.path).toBe('/api/orders');
      expect(parsed.directCallers.some((c) => c.file.endsWith('OrdersPage.tsx'))).toBe(true);
      expect(parsed.transitiveDependents.some((d) => d.name === 'App')).toBe(true);
      expect(parsed.relatedTypes).toContain('OrderItem');
      expect(parsed.cacheAndMutationClues.some((c) => c.kind === 'queryKey')).toBe(true);
      expect(parsed.completeFiles.length).toBeGreaterThanOrEqual(1);
      expect(parsed.completeFiles.every((cf) => cf.fileComplete && cf.untrustedData)).toBe(true);
      expect(parsed.completeFiles.every((cf) => !/^f\d+$/.test(cf.f))).toBe(true);
      expect(parsed.uncertainty.length).toBeGreaterThanOrEqual(2);
      expect(parsed.suggestedVerification.length).toBeGreaterThanOrEqual(2);
      expect(parsed.budget.finalSerializedUtf8Bytes).toBe(utf8Bytes);

      // Deterministic repeat calls: structural identity vs cold call and exact payload identity across cached calls.
      const second = await client.callTool({
        name: ANALYZE_API_CHANGE_TOOL_NAME,
        arguments: {
          projectPath: projectRoot,
          method: 'GET',
          path: '/api/orders',
          intendedChange: 'Wrap response in { items, totalCount }',
          maxUtf8Bytes: 12_000,
        },
      });
      const third = await client.callTool({
        name: ANALYZE_API_CHANGE_TOOL_NAME,
        arguments: {
          projectPath: projectRoot,
          operationId: 'ListOrders',
          intendedChange: 'Wrap response in { items, totalCount }',
          maxUtf8Bytes: 12_000,
        },
      });
      expect(second.isError).not.toBe(true);
      expect(third.isError).not.toBe(true);
      const parsed2 = JSON.parse(
        (second.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as Record<string, unknown>;
      const parsed3 = JSON.parse(
        (third.content as Array<{ type: string; text: string }>)[0]!.text,
      ) as Record<string, unknown>;
      const stripVolatile = (obj: Record<string, unknown>) => {
        const copy = { ...obj };
        delete copy.timing;
        delete copy.budget;
        return copy;
      };
      expect(stripVolatile(parsed2)).toEqual(stripVolatile(parsed as unknown as Record<string, unknown>));
      expect(stripVolatile(parsed3)).toEqual(stripVolatile(parsed2));

      // Tight byte budget forces deterministic demotion/error without invalid JSON truncation.
      const tight = await client.callTool({
        name: ANALYZE_API_CHANGE_TOOL_NAME,
        arguments: {
          projectPath: projectRoot,
          operationId: 'ListOrders',
          maxUtf8Bytes: 2_500,
        },
      });
      const tightText = (tight.content as Array<{ type: string; text: string }>)[0]!.text;
      expect(Buffer.byteLength(tightText, 'utf8')).toBeLessThanOrEqual(2_500);
    } finally {
      await client.close();
    }
  });

  it('fails closed when source mutates before pre-return freshness verification', async () => {
    const projectRoot = createFixtureProject();
    let mutated = false;
    const server = createFssyncServer({
      experimentalTools: true,
      hybridHooks: {
        onBeforeFinalFreshnessCheck() {
          if (!mutated) {
            mutated = true;
            fs.appendFileSync(
              path.join(projectRoot, 'web/src/features/OrdersPage.tsx'),
              '\n// stale mutation\n',
            );
          }
        },
      },
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'f66h-stale-check', version: '0.1.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const res = await client.callTool({
        name: ANALYZE_API_CHANGE_TOOL_NAME,
        arguments: {
          projectPath: projectRoot,
          operationId: 'ListOrders',
        },
      });
      expect(res.isError).toBe(true);
      const msg = (res.content as Array<{ type: string; text: string }>)[0]!.text;
      expect(msg).toMatch(/drift|stale|modified|fresh/i);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
