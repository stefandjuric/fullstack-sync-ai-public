/**
 * F15.3.1 — actual MCP stdio verification of CAP source-navigation fields.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import {
  importCsnArtifact,
  persistCsnImportSnapshot,
} from '@fssync/intelligence';
import { afterEach, describe, expect, it } from 'vitest';
import { PRODUCTION_TOOL_NAMES } from './tool-names.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const serverEntry = path.join(repoRoot, 'apps/mcp-server/dist/main.js');
const locatedCds = path.join(repoRoot, 'packages/intelligence/fixtures/csn/located-schema.cds');
const locatedCsn = path.join(repoRoot, 'packages/intelligence/fixtures/csn/located.csn.json');
const validRoot = path.join(repoRoot, 'fixtures/valid-project');

const tempDirs: string[] = [];
const clients: Client[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close().catch(() => undefined)));
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}

async function call(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ isError?: boolean; json: Record<string, unknown> | null; text: string }> {
  const result = await client.callTool({ name, arguments: args });
  const text = Array.isArray(result.content)
    ? result.content.map((part) => ('text' in part ? String(part.text) : '')).join('')
    : '';
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { isError: result.isError === true, json, text };
}

describe('F15.3.1 CAP source navigation over MCP stdio', () => {
  it('exposes verified declaration navigation fields through get_task_context', async () => {
    expect(fs.existsSync(serverEntry)).toBe(true);

    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-mcp-nav-'));
    tempDirs.push(root);
    copyDir(validRoot, root);
    fs.mkdirSync(path.join(root, 'db'), { recursive: true });
    fs.mkdirSync(path.join(root, 'model'), { recursive: true });
    fs.copyFileSync(locatedCds, path.join(root, 'db/located-schema.cds'));
    fs.copyFileSync(locatedCsn, path.join(root, 'model/located.csn.json'));

    persistCsnImportSnapshot(
      root,
      importCsnArtifact({
        projectRoot: root,
        projectId: 'mcp-nav-1',
        artifactPath: 'model/located.csn.json',
        sourceSnapshotId: 'snap-nav',
        nowIso: '2026-12-11T12:00:00.000Z',
      }),
    );

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry],
      stderr: 'pipe',
    });
    const client = new Client({ name: 'fssync-nav-stdio', version: '0.0.0' });
    clients.push(client);
    await client.connect(transport);

    const listed = await client.listTools();
    expect(listed.tools).toHaveLength(19);
    expect(listed.tools.map((t) => t.name).sort()).toEqual([...PRODUCTION_TOOL_NAMES].sort());

    const result = await call(client, 'get_task_context', {
      projectPath: root,
      symbols: ['demo.located.Books', 'Books'],
      description: 'navigate demo.located.Books CDS declaration',
      direction: 'dependencies',
      characterBudget: 60_000,
      includeIntelligence: true,
    });
    expect(result.isError).toBeFalsy();
    expect(result.json).toBeTruthy();

    const intelligence = result.json?.intelligence as
      | {
          enabled?: boolean;
          csn?: Array<{
            qualifiedName: string;
            file?: string;
            startLine?: number;
            startColumn?: number;
            endLine?: number;
            endColumn?: number;
            spanCompleteness?: string;
            origin?: string;
            freshness?: string;
            confidence?: string;
            candidates?: unknown[];
          }>;
        }
      | undefined;

    expect(intelligence?.enabled).toBe(true);
    const books = intelligence?.csn?.find((c) => c.qualifiedName === 'demo.located.Books');
    expect(books, 'Books CSN item with navigation fields').toBeTruthy();
    expect(books?.file).toBe('db/located-schema.cds');
    expect(books?.startLine).toBe(3);
    expect(books?.startColumn).toBe(8);
    expect(books?.spanCompleteness).toBe('declaration-verified');
    expect(books?.origin).toBe('source-verified');
    expect(books?.freshness).toBe('current');
    expect(books?.endLine).toBe(6);
    expect(result.text).not.toMatch(/SECRET_SENTINEL|BEGIN PRIVATE KEY/i);
    expect(result.text.length).toBeLessThanOrEqual(60_000);

    // Compact format retains ambiguity/navigation fields when present.
    const compact = await call(client, 'get_task_context', {
      projectPath: root,
      symbols: ['demo.located.Books'],
      description: 'compact Books navigation',
      direction: 'dependencies',
      characterBudget: 40_000,
      includeIntelligence: true,
      format: 'compact',
    });
    expect(compact.isError).toBeFalsy();
    const compactIntel = compact.json?.intelligence as
      | { csn?: Array<{ qualifiedName: string; file?: string; spanCompleteness?: string }> }
      | undefined;
    const compactBooks = compactIntel?.csn?.find((c) => c.qualifiedName === 'demo.located.Books');
    expect(compactBooks?.file).toBe('db/located-schema.cds');
    expect(compactBooks?.spanCompleteness).toBe('declaration-verified');

    await client.close();
  });
});
