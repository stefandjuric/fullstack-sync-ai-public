import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanProject } from '@fssync/core';
import { analyzeStructure } from '@fssync/react-analyzer';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('scanner execution boundary', () => {
  it('does not execute scanned source, shell out, or call fetch', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-noexec-'));
    const sentinel = path.join(root, 'executed.txt');
    const frontend = path.join(root, 'web');
    fs.mkdirSync(path.join(frontend, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(frontend, 'src/trap.ts'),
      `
        import { execFileSync } from "node:child_process";
        import { writeFileSync } from "node:fs";
        writeFileSync(${JSON.stringify(sentinel)}, "executed");
        execFileSync("touch", [${JSON.stringify(sentinel + '.shell')}]);
        process.exit(97);
        export async function run() {
          await fetch("/api/items");
        }
      `,
    );
    fs.writeFileSync(
      path.join(root, 'openapi.json'),
      JSON.stringify({
        openapi: '3.0.3',
        paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
      }),
    );
    fs.writeFileSync(
      path.join(root, 'package.json'),
      JSON.stringify({
        scripts: { postinstall: `node -e "require('fs').writeFileSync('${sentinel}','npm')"` },
      }),
    );

    const originalFetch = globalThis.fetch;
    let fetches = 0;
    globalThis.fetch = (() => {
      fetches += 1;
      throw new Error('fetch was called');
    }) as typeof fetch;

    try {
      const report = scanProject({
        projectRoot: root,
        config: { frontend: { root: './web' }, backend: { openapi: './openapi.json' } },
      });
      const structure = analyzeStructure({ projectRoot: root, frontendRoot: frontend });
      expect(structure.nodes.some((node) => node.name === 'run')).toBe(true);
      expect(report.summary.totalCalls).toBe(1);
      expect(fetches).toBe(0);
      expect(fs.existsSync(sentinel)).toBe(false);
      expect(fs.existsSync(`${sentinel}.shell`)).toBe(false);
      expect(process.exitCode).not.toBe(97);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('rejects a remote OpenAPI URL instead of downloading it', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-remote-'));
    fs.mkdirSync(path.join(root, 'web'));
    expect(() =>
      scanProject({
        projectRoot: root,
        config: {
          frontend: { root: './web' },
          backend: { openapi: 'https://example.com/openapi.json' },
        },
      }),
    ).toThrow(/not fetched/);
    expect(fs.readdirSync(path.join(root, 'web'))).toEqual([]);
  });
});

describe('cli binary', () => {
  const cli = path.join(repoRoot, 'apps/cli/dist/main.js');

  function run(args: string[], cwd = repoRoot) {
    return spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
  }

  it('shows help', () => {
    const result = run(['--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('fssync scan');
    expect(result.stdout).toContain('read-only');
  });

  it('initializes a config without touching an existing one unless forced', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-init-'));
    const first = run(['init', '--project', root]);
    expect(first.status).toBe(0);
    const config = JSON.parse(fs.readFileSync(path.join(root, 'fssync.config.json'), 'utf8')) as {
      frontend: { root: string };
      backend: { openapi: string };
    };
    expect(config.frontend.root).toBe('./apps/web');
    expect(config.backend.openapi).toBe('./openapi.json');
    const second = run(['init', '--project', root]);
    expect(second.status).toBe(2);
    expect(second.stderr).toContain('--force');
  });

  it('scans fixtures to console, JSON, and Markdown without modifying source', () => {
    const output = path.join(os.tmpdir(), `fssync-valid-${process.pid}.json`);
    const valid = run([
      'scan',
      '--project',
      path.join(repoRoot, 'fixtures/valid-project'),
      '--format',
      'json',
      '--output',
      output,
    ]);
    expect(valid.status).toBe(0);
    const report = JSON.parse(valid.stdout) as {
      summary: { errors: number };
      schemaVersion: string;
    };
    expect(report.schemaVersion).toBe('1.1.0');
    expect(report.summary.errors).toBe(0);
    expect(JSON.parse(fs.readFileSync(output, 'utf8'))).toMatchObject({ schemaVersion: '1.1.0' });

    const markdown = path.join(os.tmpdir(), `fssync-broken-${process.pid}.md`);
    const broken = run([
      'scan',
      '--project',
      path.join(repoRoot, 'fixtures/broken-project'),
      '--format',
      'markdown',
      '--output',
      markdown,
    ]);
    expect(broken.status).toBe(1);
    expect(broken.stdout).toContain('ENDPOINT_NOT_FOUND');
    expect(broken.stdout).toContain('HTTP_METHOD_MISMATCH');
    expect(fs.readFileSync(markdown, 'utf8')).toContain('# FullStack Sync AI report');
    expect(
      fs.existsSync(
        path.join(repoRoot, 'fixtures/broken-project/apps/web/src/scanner-executed.txt'),
      ),
    ).toBe(false);
  });

  it('fails clearly on an invalid OpenAPI document', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-bad-openapi-'));
    fs.mkdirSync(path.join(root, 'apps/web/src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'apps/web/src/api.ts'), 'export const value = 1;\n');
    fs.writeFileSync(path.join(root, 'apps/web/tsconfig.json'), '{}\n');
    fs.writeFileSync(path.join(root, 'openapi.json'), '{ "swagger": "2.0", "paths": {} }\n');
    fs.writeFileSync(
      path.join(root, 'fssync.config.json'),
      JSON.stringify({
        frontend: { root: './apps/web', tsconfig: './apps/web/tsconfig.json' },
        backend: { openapi: './openapi.json' },
      }),
    );
    const result = run([
      'scan',
      '--project',
      root,
      '--format',
      'json',
      '--output',
      path.join(root, 'out.json'),
    ]);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/not supported|OpenAPI/);
    expect(fs.existsSync(path.join(root, 'out.json'))).toBe(false);
  });
});
