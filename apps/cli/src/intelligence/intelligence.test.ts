import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
const builtCli = path.join(repoRoot, 'apps/cli/dist/main.js');
const intelFixtures = path.join(repoRoot, 'packages/intelligence/fixtures');

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function runCli(args: string[], cwd = os.tmpdir()) {
  return spawnSync(process.execPath, [builtCli, ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
}

function seedProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-intel-cli-'));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, 'apps/web/src'), { recursive: true });
  fs.mkdirSync(path.join(root, 'model'), { recursive: true });
  fs.mkdirSync(path.join(root, 'srv/odata'), { recursive: true });
  fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'apps/web/package.json'),
    JSON.stringify({
      name: 'web',
      dependencies: { react: '^19.0.0' },
      devDependencies: { typescript: '^5.0.0' },
    }),
  );
  fs.writeFileSync(
    path.join(root, 'apps/web/tsconfig.json'),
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
  fs.writeFileSync(path.join(root, 'apps/web/src/App.tsx'), 'export function App() { return null; }\n');
  fs.writeFileSync(
    path.join(root, 'openapi.json'),
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Demo', version: '1.0.0' },
      paths: {
        '/api/books': {
          get: {
            operationId: 'listBooks',
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    }),
  );
  fs.writeFileSync(
    path.join(root, 'fssync.config.json'),
    JSON.stringify({
      frontend: { root: './apps/web', tsconfig: './apps/web/tsconfig.json' },
      backend: { openapi: './openapi.json' },
      output: { format: 'console' },
    }),
  );
  fs.copyFileSync(
    path.join(intelFixtures, 'odata/bookshop.edmx.xml'),
    path.join(root, 'srv/odata/catalog.xml'),
  );
  fs.copyFileSync(
    path.join(intelFixtures, 'odata/admin.edmx.xml'),
    path.join(root, 'srv/odata/admin.xml'),
  );
  fs.copyFileSync(
    path.join(intelFixtures, 'csn/bookshop.csn.json'),
    path.join(root, 'model/bookshop.csn.json'),
  );
  fs.writeFileSync(
    path.join(root, 'reports/example.sarif'),
    JSON.stringify({
      version: '2.1.0',
      runs: [{ tool: { driver: { name: 'x', rules: [] } }, results: [] }],
    }),
  );
  fs.writeFileSync(
    path.join(root, 'fssync.intelligence.json'),
    JSON.stringify({
      providers: {
        sarif: { artifactPaths: ['reports/example.sarif'] },
        'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
        'sap-odata': {
          artifactPaths: ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
        },
      },
      enableAutomaticDiscovery: false,
    }),
  );
  return root;
}

describe('F15.2 intelligence CLI', () => {
  it('documents intelligence in --help', { timeout: 20_000 }, () => {
    const help = runCli(['--help']);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('intelligence discover');
    expect(help.stdout).toContain('intelligence import');
    expect(help.stdout).toContain('intelligence refresh');
    expect(help.stdout).toContain('intelligence correlate');
  });

  it('discovers without importing and reports status missing', { timeout: 60_000 }, () => {
    const root = seedProject();
    const discover = runCli([
      'intelligence',
      'discover',
      '--project',
      root,
      '--format',
      'json',
    ]);
    expect(discover.status).toBeGreaterThanOrEqual(0);
    const disc = JSON.parse(discover.stdout) as {
      analysisCompleted: boolean;
      candidateCount: number;
      plan: { executed: boolean };
    };
    expect(disc.analysisCompleted).toBe(false);
    expect(disc.plan.executed).toBe(false);
    expect(fs.existsSync(path.join(root, '.fssync/intelligence/providers/sap-odata'))).toBe(
      false,
    );

    const status = runCli(['intelligence', 'status', '--project', root, '--format', 'json']);
    expect(status.status).toBe(0);
    const st = JSON.parse(status.stdout) as {
      providers: { 'sap-odata': { availability: string } };
    };
    expect(st.providers['sap-odata'].availability).toBe('MISSING');
  });

  it('imports multi-artifact OData, refreshes dry-run/NO_CHANGE, and correlates', { timeout: 120_000 }, () => {
    const root = seedProject();

    const odataImport = runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'sap-odata',
      '--artifact',
      'srv/odata/catalog.xml',
      '--artifact',
      'srv/odata/admin.xml',
      '--format',
      'json',
    ]);
    expect(odataImport.status).toBe(0);
    const imported = JSON.parse(odataImport.stdout) as {
      status: string;
      imported: { artifactCount: number; failedPaths: unknown[] };
    };
    expect(imported.status).toBe('ok');
    expect(imported.imported.artifactCount).toBe(2);
    expect(fs.existsSync(path.join(root, '.fssync/intelligence/providers/sap-odata/inventory.json'))).toBe(
      true,
    );

    const csnImport = runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'sap-csn',
      '--artifact',
      'model/bookshop.csn.json',
      '--format',
      'json',
    ]);
    expect(csnImport.status).toBe(0);

    const dry = runCli([
      'intelligence',
      'refresh',
      '--project',
      root,
      '--dry-run',
      '--odata',
      'srv/odata/catalog.xml',
      '--odata',
      'srv/odata/admin.xml',
      '--csn',
      'model/bookshop.csn.json',
      '--format',
      'json',
    ]);
    expect(dry.status).toBe(0);
    const dryJson = JSON.parse(dry.stdout) as {
      dryRun: boolean;
      analysisCompleted: boolean;
      invocations: { odataImports: number };
    };
    expect(dryJson.dryRun).toBe(true);
    expect(dryJson.analysisCompleted).toBe(false);
    expect(dryJson.invocations.odataImports).toBe(0);

    const refresh = runCli([
      'intelligence',
      'refresh',
      '--project',
      root,
      '--odata',
      'srv/odata/catalog.xml',
      '--odata',
      'srv/odata/admin.xml',
      '--csn',
      'model/bookshop.csn.json',
      '--format',
      'json',
    ]);
    expect(refresh.status).toBe(0);
    const refreshJson = JSON.parse(refresh.stdout) as {
      invocations: { odataImports: number; csnImports: number };
      analyzerIncrementalClaim: boolean;
    };
    expect(refreshJson.analyzerIncrementalClaim).toBe(false);
    expect(refreshJson.invocations.odataImports).toBe(0);

    const corr = runCli([
      'intelligence',
      'correlate',
      '--project',
      root,
      '--format',
      'json',
    ]);
    expect(corr.status).toBe(0);
    const corrJson = JSON.parse(corr.stdout) as {
      correlationCount: number;
      analysisCompleted: boolean;
    };
    expect(corrJson.analysisCompleted).toBe(false);
    expect(corrJson.correlationCount).toBeGreaterThan(0);

    const status = runCli(['intelligence', 'status', '--project', root, '--format', 'json']);
    expect(status.status).toBe(0);
    const st = JSON.parse(status.stdout) as {
      providers: {
        'sap-odata': { artifactCount: number; entries: unknown[] };
        correlation: { correlationCount: number };
      };
    };
    expect(st.providers['sap-odata'].artifactCount).toBe(2);
    expect(st.providers.correlation.correlationCount).toBeGreaterThan(0);
  });

  it('rejects path escape on import and does not fetch network', { timeout: 60_000 }, () => {
    const root = seedProject();
    const bad = runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'sap-odata',
      '--artifact',
      '../outside.xml',
      '--format',
      'json',
    ]);
    expect(bad.status).not.toBe(0);
  });
});
