/**
 * F15.5 — MCP stdio verification of persisted CAP handler bindings in full and compact
 * `get_task_context` formats. No new tools; handlers are read from persisted artifacts only.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import {
  importCapHandlers,
  importCsnArtifact,
  persistCapHandlerSnapshot,
  persistCsnImportSnapshot,
} from '@fssync/intelligence';
import { afterEach, describe, expect, it } from 'vitest';
import { PRODUCTION_TOOL_NAMES } from './tool-names.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const serverEntry = path.join(repoRoot, 'apps/mcp-server/dist/main.js');
const validRoot = path.join(repoRoot, 'fixtures/valid-project');
const catalogSample = path.join(repoRoot, 'packages/eval/fixtures/f15-5/samples/catalog-ts');
const PROJECT = 'mcp-cap-handlers-stdio';

const tempDirs: string[] = [];
const clients: Client[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close().catch(() => undefined)));
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

interface HandlerItem {
  readonly registrationId: string;
  readonly service?: string;
  readonly serviceCandidates?: readonly string[];
  readonly event?: string;
  readonly target: string | null;
  readonly operation?: string;
  readonly resolution: string;
  readonly runtimeProven: boolean;
  readonly claimClass: string;
}

async function call(
  client: Client,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; handlers: HandlerItem[] | undefined; text: string }> {
  const result = await client.callTool({ name: 'get_task_context', arguments: args });
  const text = Array.isArray(result.content)
    ? result.content.map((part) => ('text' in part ? String(part.text) : '')).join('')
    : '';
  let handlers: HandlerItem[] | undefined;
  try {
    handlers = (JSON.parse(text) as { intelligence?: { capHandlers?: HandlerItem[] } }).intelligence?.capHandlers;
  } catch {
    handlers = undefined;
  }
  return { isError: result.isError === true, handlers, text };
}

function seedProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-cap-handlers-'));
  tempDirs.push(root);
  fs.cpSync(validRoot, root, { recursive: true });
  fs.cpSync(catalogSample, root, { recursive: true, filter: (src) => !src.endsWith('package.json') });
  const csn = importCsnArtifact({
    projectRoot: root,
    projectId: PROJECT,
    artifactPath: 'model/model.csn.json',
    sourceSnapshotId: 'snap-handlers',
    nowIso: '2026-12-19T00:00:00.000Z',
  });
  persistCsnImportSnapshot(root, csn);
  persistCapHandlerSnapshot(
    root,
    importCapHandlers({
      projectRoot: root,
      projectId: PROJECT,
      sourceSnapshotId: 'snap-handlers',
      csn,
      odata: null,
      nowIso: '2026-12-19T00:00:00.000Z',
    }),
  );
  return root;
}

describe('F15.5 CAP handler bindings over MCP stdio', () => {
  it('returns exact, unresolved, and ambiguous bindings in full and compact formats', async () => {
    expect(fs.existsSync(serverEntry)).toBe(true);
    const root = seedProject();
    const persisted = path.join(root, '.fssync/intelligence/providers/sap-cap-handlers/current.json');
    const before = fs.readFileSync(persisted, 'utf8');

    const transport = new StdioClientTransport({ command: process.execPath, args: [serverEntry], stderr: 'pipe' });
    const client = new Client({ name: 'fssync-cap-handlers-stdio', version: '0.0.0' });
    clients.push(client);
    await client.connect(transport);

    const listed = await client.listTools();
    expect(listed.tools.map((t) => t.name).sort()).toEqual([...PRODUCTION_TOOL_NAMES].sort());

    const request = {
      projectPath: root,
      symbols: ['AdminCatalogService.Products', 'CatalogService.Products'],
      files: ['srv/legacy/catalog-service.ts'],
      description: 'discontinue products handler',
      direction: 'dependencies',
      characterBudget: 60_000,
      includeIntelligence: true,
    };

    const evidence: Record<string, unknown> = {
      iteration: 'F15.5',
      kind: 'mcp-stdio-cap-handlers',
      toolCount: listed.tools.length,
      request: { ...request, projectPath: '<temp-copy-of packages/eval/fixtures/f15-5/samples/catalog-ts>' },
      responses: {},
    };
    for (const format of ['full', 'compact'] as const) {
      const res = await call(client, format === 'compact' ? { ...request, format } : request);
      (evidence.responses as Record<string, unknown>)[format] = {
        isError: res.isError,
        serializedChars: res.text.length,
        capHandlerCount: res.handlers?.length ?? 0,
        selected: (res.handlers ?? []).filter((h) =>
          ['srv/catalog-service.ts#36:5#on', 'srv/catalog-service.ts#24:5#on', 'srv/legacy/catalog-service.ts#6:5#on'].includes(
            h.registrationId,
          ),
        ),
      };
      expect(res.isError, format).toBe(false);
      expect(res.text.length).toBeLessThanOrEqual(60_000);
      const handlers = res.handlers ?? [];

      const admin = handlers.find((h) => h.registrationId === 'srv/catalog-service.ts#36:5#on');
      expect(admin?.service, format).toBe('AdminCatalogService');
      expect(admin?.operation).toBe('AdminCatalogService.Products.discontinue');
      expect(admin?.resolution).toBe('exact');

      const wrongService = handlers.find((h) => h.registrationId === 'srv/catalog-service.ts#24:5#on');
      expect(wrongService?.resolution, format).toBe('unresolved');
      expect(wrongService?.operation).toBeUndefined();

      const ambiguous = handlers.find((h) => h.registrationId === 'srv/legacy/catalog-service.ts#6:5#on');
      expect(ambiguous?.resolution, format).toBe('ambiguous');
      expect(ambiguous?.service).toBeUndefined();

      expect(handlers.every((h) => h.runtimeProven === false && h.claimClass === 'static-source-observation')).toBe(true);
      expect(res.text).not.toMatch(/SECRET_SENTINEL|BEGIN PRIVATE KEY/i);
    }

    const tight = await call(client, { ...request, characterBudget: 4_000, format: 'compact' });
    expect(tight.isError).toBe(false);
    expect(tight.text.length).toBeLessThanOrEqual(4_000);

    const baseline = await call(client, { ...request, includeIntelligence: false });
    expect(baseline.isError).toBe(false);
    expect(baseline.handlers).toBeUndefined();

    const roundTrip = async (args: Record<string, unknown>): Promise<{ p50: number; p95: number; n: number }> => {
      const samples: number[] = [];
      for (let i = 0; i < 10; i += 1) {
        const t0 = performance.now();
        await call(client, args);
        samples.push(performance.now() - t0);
      }
      samples.sort((a, b) => a - b);
      return { p50: Number(samples[4]!.toFixed(2)), p95: Number(samples[9]!.toFixed(2)), n: samples.length };
    };
    evidence.tight = { serializedChars: tight.text.length, capHandlerCount: tight.handlers?.length ?? 0 };
    evidence.baselineHasHandlers = baseline.handlers !== undefined;
    evidence.roundTripMs = {
      optInFull: await roundTrip(request),
      optInCompact: await roundTrip({ ...request, format: 'compact' }),
      default: await roundTrip({ ...request, includeIntelligence: false }),
    };
    const outDir = path.join(repoRoot, '.local/f15-5-eval');
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'mcp-stdio.json'), `${JSON.stringify(evidence, null, 2)}\n`);

    expect(fs.readFileSync(persisted, 'utf8')).toBe(before);
    await client.close();
  });
});
