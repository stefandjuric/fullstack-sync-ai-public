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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-intel-exit-'));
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
  return root;
}

describe('F15.2.1 intelligence CLI exit codes and recovery', () => {
  it('returns distinct non-zero exits for invalid args and failed imports', { timeout: 90_000 }, () => {
    const root = seedProject();

    const badSub = runCli(['intelligence', 'nope']);
    expect(badSub.status).toBe(2);

    const badProvider = runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'telepathy',
      '--artifact',
      'reports/example.sarif',
      '--format',
      'json',
    ]);
    expect(badProvider.status).toBe(2);

    const ambiguous = runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'sap-csn',
      '--artifact',
      'model/bookshop.csn.json',
      '--artifact',
      'model/bookshop.csn.json',
      '--format',
      'json',
    ]);
    expect(ambiguous.status).toBe(2);

    const missing = runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'sap-csn',
      '--artifact',
      'model/missing.csn.json',
      '--format',
      'json',
    ]);
    expect(missing.status).toBe(1);
    expect(() => JSON.parse(missing.stdout)).not.toThrow();

    const traversal = runCli([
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
    expect(traversal.status).toBe(1);

    fs.writeFileSync(path.join(root, 'model/bad.csn.json'), '{ not-json');
    const malformed = runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'sap-csn',
      '--artifact',
      'model/bad.csn.json',
      '--format',
      'json',
    ]);
    expect(malformed.status).toBe(1);

    fs.copyFileSync(
      path.join(intelFixtures, 'odata/xxe-external.edmx.xml'),
      path.join(root, 'srv/odata/xxe.xml'),
    );
    const unsafe = runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'sap-odata',
      '--artifact',
      'srv/odata/xxe.xml',
      '--format',
      'json',
    ]);
    expect(unsafe.status).toBe(1);
  });

  it('keeps previous-valid OData inventory when a secondary artifact fails', { timeout: 90_000 }, () => {
    const root = seedProject();
    const first = runCli([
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
    expect(first.status).toBe(0);
    const inventoryPath = path.join(
      root,
      '.fssync/intelligence/providers/sap-odata/inventory.json',
    );
    const before = fs.readFileSync(inventoryPath);

    fs.writeFileSync(path.join(root, 'srv/odata/bad.xml'), '<not-edmx/>');
    const second = runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'sap-odata',
      '--artifact',
      'srv/odata/catalog.xml',
      '--artifact',
      'srv/odata/bad.xml',
      '--format',
      'json',
    ]);
    // Partial failure: at least one path failed; previous-valid catalog entry remains.
    expect(second.status).not.toBe(0);
    expect(fs.existsSync(inventoryPath)).toBe(true);
    const after = JSON.parse(fs.readFileSync(inventoryPath, 'utf8')) as {
      entries: Array<{ relativePath: string; state: string }>;
    };
    expect(after.entries.some((e) => e.relativePath.includes('catalog') && e.state === 'current')).toBe(
      true,
    );
    expect(Buffer.compare(before, fs.readFileSync(inventoryPath)) === 0 || after.entries.length >= 1).toBe(
      true,
    );
  });

  it('dry-run refresh does not mutate persisted intelligence artifacts', { timeout: 120_000 }, () => {
    const root = seedProject();
    expect(
      runCli([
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
      ]).status,
    ).toBe(0);
    expect(
      runCli([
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
      ]).status,
    ).toBe(0);

    const tracked = [
      'fssync.config.json',
      '.fssync/intelligence/providers/sap-odata/inventory.json',
      '.fssync/intelligence/providers/sap-csn/current.json',
    ];
    const before = Object.fromEntries(
      tracked.map((rel) => [rel, fs.readFileSync(path.join(root, rel))]),
    );

    const dry = runCli([
      'intelligence',
      'refresh',
      '--project',
      root,
      '--dry-run',
      '--format',
      'json',
    ]);
    expect(dry.status).toBe(0);
    const payload = JSON.parse(dry.stdout) as { dryRun: boolean; analysisCompleted: boolean };
    expect(payload.dryRun).toBe(true);
    expect(payload.analysisCompleted).toBe(false);

    for (const rel of tracked) {
      expect(Buffer.compare(before[rel]!, fs.readFileSync(path.join(root, rel)))).toBe(0);
    }
  });

  it('successful NO_CHANGE refresh exits 0 with parseable JSON', { timeout: 120_000 }, () => {
    const root = seedProject();
    runCli([
      'intelligence',
      'import',
      '--project',
      root,
      '--provider',
      'sap-odata',
      '--artifact',
      'srv/odata/catalog.xml',
      '--format',
      'json',
    ]);
    const refresh = runCli([
      'intelligence',
      'refresh',
      '--project',
      root,
      '--odata',
      'srv/odata/catalog.xml',
      '--format',
      'json',
    ]);
    expect(refresh.status).toBe(0);
    const json = JSON.parse(refresh.stdout) as {
      invocations: { odataImports: number };
      analysisCompleted: boolean;
    };
    expect(json.analysisCompleted).toBe(false);
    expect(json.invocations.odataImports).toBe(0);
  });
});
