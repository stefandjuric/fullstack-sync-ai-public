import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { HYBRID_COMPACT_CONTEXT_VERSION } from '@fssync/retrieval';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ADAPTIVE_GRAPH_FIRST_ENVELOPE_VERSION,
  ADAPTIVE_GRAPH_FIRST_MODE,
  type AdaptiveGraphFirstEnvelope,
} from './adaptive-graph-first.js';
import { createFssyncServer, type FssyncServerOptions } from './server.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const serverEntry = path.join(repoRoot, 'apps/mcp-server/dist/main.js');

interface ToolCallResult {
  isError: boolean;
  text: string;
  json: Record<string, unknown> | null;
}

describe('F6.6g.2 integrated experimental-adaptive-graph-first MCP protocol', () => {
  const clients: Client[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => client.close()));
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function connectStdio(): Promise<Client> {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'fssync-adaptive-stdio', version: '0.0.0' });
    clients.push(client);
    await client.connect(transport);
    return client;
  }

  async function connectInMemory(options?: FssyncServerOptions): Promise<Client> {
    const server = createFssyncServer(options);
    const client = new Client({ name: 'fssync-adaptive-mem', version: '0.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(clientTransport), server.connect(serverTransport)]);
    clients.push(client);
    return client;
  }

  async function callTaskContext(
    client: Client,
    args: Record<string, unknown>,
  ): Promise<ToolCallResult> {
    const raw = await client.callTool({ name: 'get_task_context', arguments: args });
    const content = Array.isArray(raw.content) ? raw.content : [];
    const text = content
      .filter(
        (item): item is { type: 'text'; text: string } =>
          typeof item === 'object' && item !== null && item.type === 'text',
      )
      .map((item) => item.text)
      .join('');
    let parsed: Record<string, unknown> | null;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
    return {
      isError: Boolean(raw.isError),
      text,
      json: parsed,
    };
  }

  function makeProject(files: Record<string, string>): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-adaptive-'));
    tempDirs.push(root);
    fs.mkdirSync(path.join(root, 'web/src'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'openapi.json'),
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'adaptive-mcp-fixture', version: '1.0.0' },
        paths: {
          '/api/orders': {
            get: {
              operationId: 'listOrders',
              responses: { '200': { description: 'ok' } },
            },
            post: {
              operationId: 'createOrder',
              responses: { '201': { description: 'created' } },
            },
          },
        },
      }),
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
        },
        include: ['src/**/*'],
      }),
    );
    fs.writeFileSync(
      path.join(root, 'fssync.config.json'),
      JSON.stringify({
        frontend: {
          root: 'web/src',
          tsconfig: 'web/tsconfig.json',
          apiClients: ['fetch'],
        },
        backend: {
          openapi: 'openapi.json',
        },
      }),
    );
    for (const [rel, body] of Object.entries(files)) {
      const full = path.join(root, 'web', rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, body, 'utf8');
    }
    return root;
  }

  function assertReferentialIntegrity(env: AdaptiveGraphFirstEnvelope): void {
    const fileKeys = new Set(Object.keys(env.files));
    const nodeKeys = new Set(env.nodes.map((n) => n[0]));
    const completeKeys = new Set<string>();

    for (const cf of env.completeFiles) {
      expect(fileKeys.has(cf.f)).toBe(true);
      expect(cf.fileComplete).toBe(true);
      expect(cf.representation).toBe('complete-file');
      expect(cf.freshnessVerified).toBe(true);
      expect(cf.untrustedData).toBe(true);
      expect(cf.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(completeKeys.has(cf.f)).toBe(false);
      completeKeys.add(cf.f);
    }

    for (const c of env.chunks) {
      expect(fileKeys.has(c.f)).toBe(true);
      expect(completeKeys.has(c.f)).toBe(false); // ZERO duplication between completeFiles and chunks
      expect(c.fileComplete).toBe(false);
      expect(c.representation).toBe('fragment');
      for (const nRef of c.nodes ?? []) {
        expect(nodeKeys.has(nRef)).toBe(true);
      }
    }

    for (const op of env.operations) {
      for (const cs of op.callsites) {
        expect(fileKeys.has(cs[0])).toBe(true);
      }
    }
    for (const d of env.diagnostics) {
      expect(fileKeys.has(d[0])).toBe(true);
    }
    for (const ref of env.seeds.explicit?.resolvedRefs ?? []) {
      expect(nodeKeys.has(ref)).toBe(true);
    }
  }

  it('preserves production & experimental-hybrid modes unchanged and runs adaptive graph-first + complete-file + contract/diagnostic retention + repeat determinism over real stdio MCP', async () => {
    const apiFile = [
      'export async function fetchOrders() {',
      '  return fetch("/api/orders").then((r) => r.json());',
      '}',
      'export async function createOrder(payload: { total: number }) {',
      '  return fetch("/api/orders", { method: "POST", body: JSON.stringify(payload) });',
      '}',
      '',
    ].join('\n');
    const pageFile = [
      'import { fetchOrders, createOrder } from "./ordersApi";',
      'export function OrdersPage(dynamicUrl: string) {',
      '  fetch(dynamicUrl);', // triggers structural/api-link diagnostic (unresolved dynamic URL)
      '  const load = () => fetchOrders();',
      '  const submit = () => createOrder({ total: 42 });',
      '  return { load, submit };',
      '}',
      '',
    ].join('\n');

    const root = makeProject({
      'src/ordersApi.ts': apiFile,
      'src/OrdersPage.tsx': pageFile,
    });
    const expectedApiSha = createHash('sha256').update(apiFile, 'utf8').digest('hex');

    const client = await connectStdio();

    // 1. Tool list advertises experimental-adaptive-graph-first
    const listed = await client.listTools();
    const taskTool = listed.tools.find((t) => t.name === 'get_task_context');
    expect(taskTool).toBeDefined();
    expect(JSON.stringify(taskTool?.inputSchema)).toContain(ADAPTIVE_GRAPH_FIRST_MODE);

    // 2. Stable production mode unchanged (default + explicit mode: 'production')
    const prodDefault = await callTaskContext(client, {
      projectPath: root,
      symbols: ['OrdersPage'],
      direction: 'dependencies',
    });
    expect(prodDefault.isError).toBe(false);
    expect(prodDefault.json?.contextVersion).toBe('2.0.0');

    // Production rejects adaptive-only args
    const prodRejectBytes = await callTaskContext(client, {
      projectPath: root,
      symbols: ['OrdersPage'],
      direction: 'dependencies',
      maxUtf8Bytes: 12000,
    });
    expect(prodRejectBytes.isError).toBe(true);
    expect(prodRejectBytes.text).toMatch(/maxUtf8Bytes is only supported/);

    // 3. Existing experimental-hybrid mode unchanged
    const expHybrid = await callTaskContext(client, {
      projectPath: root,
      mode: 'experimental-hybrid',
      query: 'fetchOrders createOrder',
      symbols: ['OrdersPage'],
      direction: 'dependencies',
    });
    expect(expHybrid.isError).toBe(false);
    expect(expHybrid.json?.version).toBe(HYBRID_COMPACT_CONTEXT_VERSION);

    // experimental-hybrid rejects adaptive-only args
    const hybridRejectComplete = await callTaskContext(client, {
      projectPath: root,
      mode: 'experimental-hybrid',
      symbols: ['OrdersPage'],
      direction: 'dependencies',
      includeCompleteFiles: true,
    });
    expect(hybridRejectComplete.isError).toBe(true);

    // 4. New integrated experimental-adaptive-graph-first mode over stdio
    const adaptive1 = await callTaskContext(client, {
      projectPath: root,
      mode: ADAPTIVE_GRAPH_FIRST_MODE,
      query: 'fetchOrders createOrder orders',
      symbols: ['OrdersPage'],
      direction: 'dependencies',
      characterBudget: 16000,
      maxUtf8Bytes: 16000,
    });
    expect(adaptive1.isError).toBe(false);
    const env1 = adaptive1.json as unknown as AdaptiveGraphFirstEnvelope;
    expect(env1.version).toBe(ADAPTIVE_GRAPH_FIRST_ENVELOPE_VERSION);
    expect(env1.mode).toBe(ADAPTIVE_GRAPH_FIRST_MODE);
    expect(env1.experimental).toBe(true);
    expect(env1.chunksUntrusted).toBe(true);
    expect(env1.snapshotFingerprint.length).toBeGreaterThan(10);

    // Complete-file coalescing verified with exact SHA-256 and zero duplication
    expect(env1.completeFiles.length).toBeGreaterThanOrEqual(1);
    const apiRef = Object.entries(env1.files).find(([, p]) => p.endsWith('ordersApi.ts'))?.[0];
    expect(apiRef).toBeDefined();
    const apiComplete = env1.completeFiles.find((cf) => cf.f === apiRef);
    expect(apiComplete).toBeDefined();
    expect(apiComplete?.sourceSha256).toBe(expectedApiSha);
    expect(apiComplete?.fileComplete).toBe(true);
    expect(apiComplete?.text).toContain('fetchOrders');

    // Contract operations & referential integrity preserved
    expect(env1.operations.length).toBeGreaterThanOrEqual(1);
    expect(env1.budget.utf8Bytes).toBeLessThanOrEqual(16000);
    expect(Buffer.byteLength(adaptive1.text, 'utf8')).toBeLessThanOrEqual(16000);
    assertReferentialIntegrity(env1);

    // 5. Repeat determinism: identical JSON on repeated stdio call
    const adaptive2 = await callTaskContext(client, {
      projectPath: root,
      mode: ADAPTIVE_GRAPH_FIRST_MODE,
      query: 'fetchOrders createOrder orders',
      symbols: ['OrdersPage'],
      direction: 'dependencies',
      characterBudget: 16000,
      maxUtf8Bytes: 16000,
    });
    expect(adaptive2.isError).toBe(false);
    expect(adaptive2.text).toBe(adaptive1.text);

    // 6. Opt-out includeCompleteFiles: false keeps all retrieved code as explicit fragments
    const fragOnly = await callTaskContext(client, {
      projectPath: root,
      mode: ADAPTIVE_GRAPH_FIRST_MODE,
      query: 'fetchOrders',
      symbols: ['OrdersPage'],
      direction: 'dependencies',
      includeCompleteFiles: false,
    });
    expect(fragOnly.isError).toBe(false);
    const fragEnv = fragOnly.json as unknown as AdaptiveGraphFirstEnvelope;
    expect(fragEnv.completeFiles).toHaveLength(0);
    expect(fragEnv.chunks.length).toBeGreaterThan(0);
    assertReferentialIntegrity(fragEnv);
  }, 45000);

  it('enforces exact multibyte Unicode UTF-8 byte budget, explicit omissions on exhaustion, and rejects invalid/malformed inputs cleanly', async () => {
    // Multibyte Serbian Cyrillic & emoji where UTF-8 bytes >> UTF-16 code units
    const unicodeBody = [
      '// Српски ћирилични коментар за наруџбине и категорије 🚀🔥✨',
      'export const naslov = "Преглед наруџбина и ажурирање кеша на клијенту 🌟";',
      ...Array.from(
        { length: 40 },
        (_, i) => `export const stavka_${i} = "Ставка број ${i} — Ћирилица и емоџи 🚀";`,
      ),
      'export async function loadUnicodeOrders() {',
      '  return fetch("/api/orders");',
      '}',
      '',
    ].join('\n');

    const root = makeProject({
      'src/unicodeOrders.ts': unicodeBody,
    });

    const client = await connectInMemory();

    // Tight UTF-8 byte cap smaller than characterBudget forces UTF-8-aware trimming/demotion with valid JSON
    const tightRes = await callTaskContext(client, {
      projectPath: root,
      mode: ADAPTIVE_GRAPH_FIRST_MODE,
      query: 'loadUnicodeOrders',
      symbols: ['loadUnicodeOrders'],
      direction: 'dependencies',
      characterBudget: 16000,
      maxUtf8Bytes: 3200,
    });
    expect(tightRes.isError).toBe(false);
    expect(tightRes.json).not.toBeNull(); // Valid JSON, NEVER truncated mid-token!
    const actualBytes = Buffer.byteLength(tightRes.text, 'utf8');
    expect(actualBytes).toBeLessThanOrEqual(3200);
    const tightEnv = tightRes.json as unknown as AdaptiveGraphFirstEnvelope;
    expect(tightEnv.budget.utf8Bytes).toBe(actualBytes);
    expect(tightEnv.budget.effectiveMaxUtf8Bytes).toBe(3200);
    assertReferentialIntegrity(tightEnv);

    // Impossible budget (e.g. 200 bytes) fails closed cleanly instead of emitting broken JSON
    const impossible = await callTaskContext(client, {
      projectPath: root,
      mode: ADAPTIVE_GRAPH_FIRST_MODE,
      symbols: ['loadUnicodeOrders'],
      direction: 'dependencies',
      characterBudget: 200,
      maxUtf8Bytes: 200,
    });
    expect(impossible.isError).toBe(true);
    expect(impossible.text).toMatch(/exceeds|budget|cannot fit/i);

    // Invalid mode rejected cleanly
    const badMode = await callTaskContext(client, {
      projectPath: root,
      mode: 'nonexistent-mode',
      symbols: ['loadUnicodeOrders'],
      direction: 'dependencies',
    });
    expect(badMode.isError).toBe(true);

    // Malformed requests in adaptive mode rejected cleanly
    const emptySeedFree = await callTaskContext(client, {
      projectPath: root,
      mode: ADAPTIVE_GRAPH_FIRST_MODE,
      query: '   ',
      direction: 'dependencies',
    });
    expect(emptySeedFree.isError).toBe(true);

    const badFormat = await callTaskContext(client, {
      projectPath: root,
      mode: ADAPTIVE_GRAPH_FIRST_MODE,
      symbols: ['loadUnicodeOrders'],
      direction: 'dependencies',
      format: 'compact',
    });
    expect(badFormat.isError).toBe(true);
  });

  it('fails closed on mid-call source mutation (stale-source rejection, never returns false fileComplete)', async () => {
    const root = makeProject({
      'src/ordersApi.ts': 'export const getOrders = () => fetch("/api/orders");\n',
    });
    const targetFile = path.join(root, 'web/src/ordersApi.ts');
    let mutated = false;

    const client = await connectInMemory({
      hybridHooks: {
        onBeforeFinalFreshnessCheck: () => {
          if (!mutated) {
            mutated = true;
            fs.writeFileSync(
              targetFile,
              'export const getOrders = () => fetch("/api/orders?mutated=1");\n',
              'utf8',
            );
          }
        },
      },
    });

    const staleRes = await callTaskContext(client, {
      projectPath: root,
      mode: ADAPTIVE_GRAPH_FIRST_MODE,
      symbols: ['getOrders'],
      direction: 'dependencies',
    });
    expect(staleRes.isError).toBe(true);
    expect(staleRes.text).toMatch(/freshness verification failed/i);
  });
});
