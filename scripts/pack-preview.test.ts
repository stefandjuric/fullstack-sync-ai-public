import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACK_SCRIPT = path.join(REPO_ROOT, 'scripts/pack-preview.mjs');

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function ensureBuilt(): void {
  const required = [
    'packages/docs/dist/index.js',
    'packages/test-intelligence/dist/index.js',
    'packages/test-execution/dist/passive.js',
    'apps/cli/dist/main.js',
    'apps/mcp-server/dist/main.js',
  ];
  for (const rel of required) {
    if (!fs.existsSync(path.join(REPO_ROOT, rel))) {
      execFileSync('pnpm', ['build'], { cwd: REPO_ROOT, stdio: 'pipe', encoding: 'utf8' });
      break;
    }
  }
}

describe('F11.5 pack:preview distribution closure', () => {
  it('declares Apache-2.0 with private:true and includes required runtime packages in source', () => {
    const text = fs.readFileSync(PACK_SCRIPT, 'utf8');
    expect(text).toContain("@fssync/docs");
    expect(text).toContain("@fssync/intelligence");
    expect(text).toContain("@fssync/test-intelligence");
    expect(text).toContain("@fssync/test-execution");
    expect(text).toContain("@fssync/test-execution/passive");
    expect(text).toMatch(/license:\s*['"]Apache-2\.0['"]/);
    expect(text).toMatch(/private:\s*true/);
    expect(text).not.toMatch(/license:\s*['"]MIT['"]/);
    expect(text).toContain('LICENSE');
    expect(text).toContain('NOTICE');
  });

  it('produces a local tarball with docs, TI, passive TE, and no execute.js', () => {
    ensureBuilt();
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-pack-preview-test-'));
    tempDirs.push(outDir);

    const stdout = execFileSync('node', [PACK_SCRIPT, '--out-dir', outDir], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: { ...process.env, npm_config_registry: 'http://127.0.0.1:9' },
    });
    const summary = JSON.parse(stdout) as {
      tarballPath: string;
      license: string;
      private: boolean;
      includedRuntimePackages: string[];
      publicationEligibility: string;
    };

    expect(summary.license).toBe('Apache-2.0');
    expect(summary.private).toBe(true);
    expect(summary.publicationEligibility).toBe('NOT_READY_FOR_PUBLICATION');
    expect(summary.includedRuntimePackages).toEqual(
      expect.arrayContaining([
        '@fssync/docs',
        '@fssync/intelligence',
        '@fssync/test-intelligence',
        '@fssync/test-execution',
        '@fssync/cli',
        '@fssync/mcp-server',
      ]),
    );
    expect(fs.existsSync(summary.tarballPath)).toBe(true);

    const listing = execFileSync('tar', ['-tzf', summary.tarballPath], { encoding: 'utf8' });
    expect(listing).toMatch(/dist\/internal\/docs\//);
    expect(listing).toMatch(/dist\/internal\/intelligence\//);
    expect(listing).toMatch(/dist\/internal\/test-intelligence\//);
    expect(listing).toMatch(/dist\/internal\/test-execution\/passive\.js/);
    expect(listing).toMatch(/dist\/cli\/main\.js/);
    expect(listing).toMatch(/dist\/mcp\/main\.js/);
    expect(listing).not.toMatch(/test-execution\/execute\.js/);
    expect(listing).not.toMatch(/prepare-fixture/);
    expect(listing).not.toMatch(/synprivx|synprivy/i);
    expect(listing).toMatch(/LICENSE/);
    expect(listing).toMatch(/NOTICE/);
    expect(listing).toMatch(/THIRD_PARTY_NOTICES\.md/);
  }, 120_000);
});
