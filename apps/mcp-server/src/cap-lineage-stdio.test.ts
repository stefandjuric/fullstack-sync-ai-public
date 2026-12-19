/**
 * F15.4 closure — MCP stdio verification of CAP semantic lineage in full and compact formats.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { importCsnArtifact, persistCsnImportSnapshot } from '@fssync/intelligence';
import { afterEach, describe, expect, it } from 'vitest';
import { PRODUCTION_TOOL_NAMES } from './tool-names.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const serverEntry = path.join(repoRoot, 'apps/mcp-server/dist/main.js');
const validRoot = path.join(repoRoot, 'fixtures/valid-project');
const intelFixtures = path.join(repoRoot, 'packages/intelligence/fixtures');

const tempDirs: string[] = [];
const clients: Client[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close().catch(() => undefined)));
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

interface LineageCsnItem {
  readonly qualifiedName: string;
  readonly includes?: readonly string[];
  readonly projectionSource?: string;
  readonly elementOrigins?: readonly {
    elementName: string;
    originKind: string;
    resolution: string;
  }[];
  readonly lineage?: readonly { kind: string; to: string; resolution: string }[];
  readonly runtimeProven?: boolean;
}

async function call(
  client: Client,
  args: Record<string, unknown>,
): Promise<{ isError: boolean; csn: LineageCsnItem[]; text: string }> {
  const result = await client.callTool({ name: 'get_task_context', arguments: args });
  const text = Array.isArray(result.content)
    ? result.content.map((part) => ('text' in part ? String(part.text) : '')).join('')
    : '';
  let csn: LineageCsnItem[];
  try {
    const json = JSON.parse(text) as { intelligence?: { csn?: LineageCsnItem[] } };
    csn = json.intelligence?.csn ?? [];
  } catch {
    csn = [];
  }
  return { isError: result.isError === true, csn, text };
}

function seedLineageProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-lineage-stdio-'));
  tempDirs.push(root);
  fs.cpSync(validRoot, root, { recursive: true });
  fs.cpSync(path.join(intelFixtures, 'csn/lineage-src'), root, { recursive: true });
  fs.mkdirSync(path.join(root, 'model'), { recursive: true });
  fs.copyFileSync(
    path.join(intelFixtures, 'csn/lineage-model.csn.json'),
    path.join(root, 'model/lineage.csn.json'),
  );
  persistCsnImportSnapshot(
    root,
    importCsnArtifact({
      projectRoot: root,
      projectId: 'mcp-lineage-stdio',
      artifactPath: 'model/lineage.csn.json',
      sourceSnapshotId: 'snap-lin',
      nowIso: '2026-12-19T00:00:00.000Z',
    }),
  );
  return root;
}

describe('F15.4 CAP semantic lineage over MCP stdio', () => {
  it('returns lineage in full and compact formats within budget without new tools', async () => {
    expect(fs.existsSync(serverEntry)).toBe(true);
    const root = seedLineageProject();
    const persisted = path.join(root, '.fssync/intelligence/providers/sap-csn/current.json');
    const before = fs.readFileSync(persisted, 'utf8');

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'fssync-lineage-stdio', version: '0.0.0' });
    clients.push(client);
    await client.connect(transport);

    const listed = await client.listTools();
    expect(listed.tools.map((t) => t.name).sort()).toEqual([...PRODUCTION_TOOL_NAMES].sort());

    const request = {
      projectPath: root,
      symbols: ['fssync.lineage.Products', 'CatalogService.Products', 'fssync.lineage.AmbiguousBase'],
      description: 'CAP fssync.lineage.Products aspect and projection lineage',
      direction: 'dependencies',
      characterBudget: 60_000,
      includeIntelligence: true,
    };

    for (const format of ['full', 'compact'] as const) {
      const res = await call(client, format === 'compact' ? { ...request, format } : request);
      expect(res.isError, format).toBe(false);
      expect(res.text.length).toBeLessThanOrEqual(60_000);

      const products = res.csn.find((c) => c.qualifiedName === 'fssync.lineage.Products');
      expect(products?.includes, format).toEqual([
        'fssync.lineage.Audited',
        'fssync.lineage.Named',
      ]);
      expect(products?.lineage?.some((e) => e.kind === 'includes-aspect')).toBe(true);
      expect(
        products?.elementOrigins?.some(
          (o) => o.elementName === 'createdAt' && o.originKind === 'aspect-contributed',
        ),
      ).toBe(true);

      const ambiguous = res.csn.find((c) => c.qualifiedName === 'fssync.lineage.AmbiguousBase');
      const shared = ambiguous?.elementOrigins?.find((o) => o.elementName === 'shared');
      expect(shared?.resolution, format).toBe('ambiguous');

      expect(res.csn.every((c) => c.runtimeProven === false)).toBe(true);
      expect(res.text).not.toMatch(/SECRET_SENTINEL|BEGIN PRIVATE KEY/i);
    }

    const tight = await call(client, { ...request, characterBudget: 4_000, format: 'compact' });
    expect(tight.text.length).toBeLessThanOrEqual(4_000);

    const baseline = await call(client, { ...request, includeIntelligence: false });
    expect(baseline.isError).toBe(false);
    expect(baseline.csn).toEqual([]);

    expect(fs.readFileSync(persisted, 'utf8')).toBe(before);
    await client.close();
  });
});
