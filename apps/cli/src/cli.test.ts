import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { MISSING_RULE_DOCS } from './explain.js';
import { CLI_VERSION } from './help.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const builtCli = path.join(repoRoot, 'apps/cli/dist/main.js');

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function runCli(args: string[], cwd: string) {
  return spawnSync(process.execPath, [builtCli, ...args], { cwd, encoding: 'utf8' });
}

function createSampleProject(dirName = 'projekat čćžšđ demo'): string {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-cli-e2e-'));
  tempDirs.push(base);
  const root = path.join(base, dirName);
  fs.mkdirSync(path.join(root, 'web app/src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'web app/package.json'),
    JSON.stringify({ name: 'web-app', dependencies: { react: '^19.0.0' }, devDependencies: { typescript: '^5.0.0' } }),
  );
  fs.writeFileSync(
    path.join(root, 'web app/tsconfig.json'),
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
    path.join(root, 'web app/src/Orders.tsx'),
    [
      'export interface Order { id: string; }',
      'export async function listOrders(): Promise<Order[]> {',
      "  const res = await fetch('/api/orders');",
      '  return (await res.json()) as Order[];',
      '}',
      'export function OrdersView() {',
      '  void listOrders();',
      '  return null;',
      '}',
      '',
    ].join('\n'),
  );
  fs.writeFileSync(
    path.join(root, 'openapi.json'),
    JSON.stringify(
      {
        openapi: '3.0.3',
        info: { title: 'Orders API', version: '1.0.0' },
        paths: {
          '/api/orders': {
            get: {
              operationId: 'ListOrders',
              responses: {
                '200': {
                  description: 'ok',
                  content: {
                    'application/json': {
                      schema: {
                        type: 'array',
                        items: {
                          type: 'object',
                          required: ['id'],
                          properties: { id: { type: 'string' } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      null,
      2,
    ),
  );
  return root;
}

describe('F7.1 developer CLI end-to-end', () => {
  it('documents every RuleId in explain catalog and serves --version / --help / explain cleanly', () => {
    expect(MISSING_RULE_DOCS).toEqual([]);

    const ver = runCli(['--version'], os.tmpdir());
    expect(ver.status).toBe(0);
    expect(ver.stdout.trim()).toBe(CLI_VERSION);

    const help = runCli(['--help'], os.tmpdir());
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('doctor');
    expect(help.stdout).toContain('status');
    expect(help.stdout).toContain('refresh');
    expect(help.stdout).toContain('intelligence');
    expect(help.stdout).toContain('explain');
    expect(help.stdout).toContain('impact');
    expect(help.stdout).toContain('mcp');

    const expUnresolved = runCli(['explain', 'UNRESOLVED_CALL', '--format', 'json'], os.tmpdir());
    expect(expUnresolved.status).toBe(0);
    const parsed = JSON.parse(expUnresolved.stdout) as {
      entries: Array<{ id: string; isConfirmedDefect: boolean }>;
    };
    expect(parsed.entries[0]?.id).toBe('UNRESOLVED_CALL');
    expect(parsed.entries[0]?.isConfirmedDefect).toBe(false);

    const expBad = runCli(['explain', 'NON_EXISTENT_RULE'], os.tmpdir());
    expect(expBad.status).toBe(2);
  });

  it('works from an external directory on paths with spaces and non-ASCII characters across init, doctor, scan, and impact', () => {
    const projectRoot = createSampleProject('projekat čćžšđ demo');
    const externalCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-ext-cwd-'));
    tempDirs.push(externalCwd);

    // 1. init --dry-run does not write files
    const dry = runCli(['init', '--project', projectRoot, '--dry-run', '--json'], externalCwd);
    expect(dry.status).toBe(0);
    const dryJson = JSON.parse(dry.stdout) as { written: boolean; discovery: { status: string } };
    expect(dryJson.written).toBe(false);
    expect(dryJson.discovery.status).toBe('confirmed');
    expect(fs.existsSync(path.join(projectRoot, 'fssync.config.json'))).toBe(false);

    // 2. init writes discovered config without touching package.json
    const pkgBefore = fs.readFileSync(path.join(projectRoot, 'web app/package.json'), 'utf8');
    const initRes = runCli(['init', '--project', projectRoot], externalCwd);
    expect(initRes.status).toBe(0);
    expect(fs.readFileSync(path.join(projectRoot, 'web app/package.json'), 'utf8')).toBe(pkgBefore);
    const cfg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'fssync.config.json'), 'utf8')) as {
      frontend: { root: string; tsconfig: string };
      backend: { openapi: string };
    };
    expect(cfg.frontend.root).toBe('./web app');
    expect(cfg.backend.openapi).toBe('./openapi.json');

    // 3. doctor passes in JSON mode
    const doc = runCli(['doctor', '--project', projectRoot, '--format', 'json'], externalCwd);
    expect(doc.status).toBe(0);
    const docJson = JSON.parse(doc.stdout) as { ok: boolean; canScan: boolean };
    expect(docJson.ok).toBe(true);
    expect(docJson.canScan).toBe(true);

    // 4. scan finishes cleanly with 0 errors
    const scan = runCli(['scan', '--project', projectRoot, '--format', 'json'], externalCwd);
    expect(scan.status).toBe(0);
    const scanJson = JSON.parse(scan.stdout) as { summary: { errors: number; matchedCalls: number } };
    expect(scanJson.summary.errors).toBe(0);
    expect(scanJson.summary.matchedCalls).toBe(1);

    // 5. impact resolves API operation and returns static dependents
    const imp = runCli(
      ['impact', '--project', projectRoot, '--operation', 'GET /api/orders', '--relation', 'semantic', '--format', 'json'],
      externalCwd,
    );
    expect(imp.status).toBe(0);
    const impJson = JSON.parse(imp.stdout) as {
      found: boolean;
      impacted: Array<{ name: string }>;
    };
    expect(impJson.found).toBe(true);
    expect(impJson.impacted.some((n) => n.name === 'OrdersView')).toBe(true);
  });

  it('V26 — scan --output rejects paths that escape the project root', () => {
    const projectRoot = createSampleProject('v26-output-demo');
    runCli(['init', '--project', projectRoot], os.tmpdir());
    const escapeTarget = path.join(os.tmpdir(), `fssync-v26-escape-${process.pid}.json`);
    fs.rmSync(escapeTarget, { force: true });
    const absEscape = runCli(
      ['scan', '--project', projectRoot, '--format', 'json', '--output', escapeTarget],
      os.tmpdir(),
    );
    expect(absEscape.status).toBe(2);
    expect(absEscape.stderr).toMatch(/escapes project root/i);
    expect(fs.existsSync(escapeTarget)).toBe(false);

    const traversal = runCli(
      ['scan', '--project', projectRoot, '--format', 'json', '--output', '../escape-report.json'],
      os.tmpdir(),
    );
    expect(traversal.status).toBe(2);
    expect(traversal.stderr).toMatch(/escapes project root/i);

    const ok = runCli(
      ['scan', '--project', projectRoot, '--format', 'json', '--output', './fssync-report.json'],
      os.tmpdir(),
    );
    expect(ok.status).toBe(0);
    expect(fs.existsSync(path.join(projectRoot, 'fssync-report.json'))).toBe(true);
  });

  it('refuses to guess silently on ambiguous OpenAPI layouts during init', () => {
    const projectRoot = createSampleProject('ambiguous-demo');
    fs.writeFileSync(
      path.join(projectRoot, 'openapi-v2.json'),
      fs.readFileSync(path.join(projectRoot, 'openapi.json'), 'utf8'),
    );
    const res = runCli(['init', '--project', projectRoot], os.tmpdir());
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/Ambiguous/i);
    expect(fs.existsSync(path.join(projectRoot, 'fssync.config.json'))).toBe(false);
  });

  it('launches local MCP stdio server via `fssync mcp` with nineteen production tools', async () => {
    const child = spawn(process.execPath, [builtCli, 'mcp'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    try {
      const responses: Array<{ id?: number; result?: { tools?: Array<{ name: string }> } }> = [];
      let buf = '';
      const waitForId = (targetId: number) =>
        new Promise<{ id?: number; result?: { tools?: Array<{ name: string }> } }>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`Timeout waiting for JSON-RPC id ${targetId}`)), 10_000);
          const onData = (chunk: Buffer | string) => {
            buf += chunk.toString();
            let idx = buf.indexOf('\n');
            while (idx >= 0) {
              const line = buf.slice(0, idx).trim();
              buf = buf.slice(idx + 1);
              if (line.startsWith('{')) {
                const msg = JSON.parse(line) as { id?: number; result?: { tools?: Array<{ name: string }> } };
                responses.push(msg);
                if (msg.id === targetId) {
                  clearTimeout(timer);
                  child.stdout.off('data', onData);
                  resolve(msg);
                  return;
                }
              }
              idx = buf.indexOf('\n');
            }
          };
          child.stdout.on('data', onData);
        });

      const initPromise = waitForId(1);
      child.stdin.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'cli-mcp-test', version: '0.1.0' },
          },
        })}\n`,
      );
      await initPromise;
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      const listPromise = waitForId(2);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })}\n`);
      const listed = await listPromise;
      const names = (listed.result?.tools ?? []).map((t) => t.name).sort();
      expect(names).toHaveLength(19);
      expect(names).not.toContain('analyze_api_change');
      expect(names).toContain('get_documentation_status');
      expect(names).toContain('get_test_context');
    } finally {
      child.kill('SIGINT');
    }
  });
});
