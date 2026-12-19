#!/usr/bin/env node
/**
 * F15.2.1 — Isolated preview-package CLI + MCP verification harness.
 *
 * Installs the local pack-preview tarball into a temp directory outside the
 * monorepo so runtime resolution cannot accidentally use workspace node_modules.
 * Writes docs/iterations/f15-2-1-{installed-package,cli-workflow,cli-exit-code,mcp-workflow}-results.json
 *
 * Usage (from repo root, after `pnpm pack:preview`):
 *   node packages/eval/scripts/f15-2-1-installed-verification.mjs
 *
 * Set FSSYNC_INSTALL_VERIFY_OUT to write the result files elsewhere (for example
 * under ignored `.local/`) so later re-runs do not overwrite F15.2.1 evidence.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const tarball = path.join(
  repoRoot,
  '.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz',
);
const corpusRoot = path.join(repoRoot, '.local/f14-8-eval/generated/procurement/v9');
const docsDir = process.env.FSSYNC_INSTALL_VERIFY_OUT
  ? path.resolve(process.env.FSSYNC_INSTALL_VERIFY_OUT)
  : path.join(repoRoot, 'docs/iterations');
fs.mkdirSync(docsDir, { recursive: true });
const installRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-2-1-install-'));
const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-2-1-project-'));
const results = {
  iteration: 'F15.2.1',
  measuredAt: new Date().toISOString(),
  installRoot,
  projectRoot,
  tarball,
  package: null,
  cliWorkflow: { steps: [], ok: false },
  exitCodes: { cases: [], ok: false },
  mcp: { ok: false },
  defects: [],
};

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function fingerprintTree(root, rels) {
  const out = {};
  for (const rel of rels) {
    const abs = path.join(root, rel);
    out[rel] = fs.existsSync(abs) ? sha256File(abs) : null;
  }
  return out;
}

function run(bin, args, opts = {}) {
  const res = spawnSync(bin, args, {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, NODE_PATH: undefined, npm_config_prefix: undefined },
    ...opts,
  });
  return {
    status: res.status,
    signal: res.signal,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    error: res.error ? String(res.error.message) : null,
  };
}

function writeJson(name, value) {
  fs.writeFileSync(path.join(docsDir, name), `${JSON.stringify(value, null, 2)}\n`);
}

function assert(cond, message) {
  if (!cond) {
    results.defects.push(message);
    throw new Error(message);
  }
}

function seedProject() {
  fs.mkdirSync(path.join(projectRoot, 'apps/web/src'), { recursive: true });
  fs.mkdirSync(path.join(projectRoot, 'model'), { recursive: true });
  fs.mkdirSync(path.join(projectRoot, 'odata'), { recursive: true });
  fs.mkdirSync(path.join(projectRoot, 'reports'), { recursive: true });
  fs.writeFileSync(
    path.join(projectRoot, 'apps/web/package.json'),
    JSON.stringify({
      name: 'web',
      dependencies: { react: '^19.0.0' },
      devDependencies: { typescript: '^5.0.0' },
    }),
  );
  fs.writeFileSync(
    path.join(projectRoot, 'apps/web/tsconfig.json'),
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
    path.join(projectRoot, 'apps/web/src/App.tsx'),
    "export function App() { return null; }\n",
  );
  fs.writeFileSync(
    path.join(projectRoot, 'openapi.json'),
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
    path.join(projectRoot, 'fssync.config.json'),
    JSON.stringify({
      frontend: { root: './apps/web', tsconfig: './apps/web/tsconfig.json' },
      backend: { openapi: './openapi.json' },
      output: { format: 'console' },
    }),
  );
  fs.copyFileSync(
    path.join(corpusRoot, 'model.csn.json'),
    path.join(projectRoot, 'model/procurement.csn.json'),
  );
  fs.copyFileSync(
    path.join(corpusRoot, 'ProcurementCatalogService.edmx.xml'),
    path.join(projectRoot, 'odata/ProcurementCatalogService.edmx.xml'),
  );
  fs.copyFileSync(
    path.join(corpusRoot, 'ProcurementAdminService.edmx.xml'),
    path.join(projectRoot, 'odata/ProcurementAdminService.edmx.xml'),
  );
  fs.writeFileSync(
    path.join(projectRoot, 'reports/example.sarif'),
    JSON.stringify({
      version: '2.1.0',
      runs: [
        {
          tool: { driver: { name: 'x', rules: [{ id: 'SEC001' }] } },
          results: [
            {
              ruleId: 'SEC001',
              message: { text: 'imported finding sample' },
              locations: [],
            },
          ],
        },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(projectRoot, 'fssync.intelligence.json'),
    JSON.stringify({
      providers: {
        sarif: { artifactPaths: ['reports/example.sarif'] },
        'sap-csn': { artifactPath: 'model/procurement.csn.json' },
        'sap-odata': {
          artifactPaths: [
            'odata/ProcurementCatalogService.edmx.xml',
            'odata/ProcurementAdminService.edmx.xml',
          ],
        },
      },
      enableAutomaticDiscovery: false,
    }),
  );
}

function installPreview() {
  assert(fs.existsSync(tarball), `Missing preview tarball: ${tarball}`);
  assert(fs.existsSync(path.join(corpusRoot, 'model.csn.json')), 'Missing authentic procurement corpus');

  const npmInit = run('npm', ['init', '-y'], { cwd: installRoot });
  assert(npmInit.status === 0, `npm init failed: ${npmInit.stderr}`);

  // Isolated install: no workspace linking; force registry unreachable for non-tarball deps
  // except that runtime deps must resolve from the public registry for a real install.
  const install = run(
    'npm',
    ['install', tarball, '--ignore-scripts', '--no-package-lock'],
    { cwd: installRoot },
  );
  assert(install.status === 0, `npm install preview failed: ${install.stderr || install.stdout}`);

  const pkgJson = JSON.parse(
    fs.readFileSync(path.join(installRoot, 'node_modules/fullstack-sync-ai/package.json'), 'utf8'),
  );
  const fssyncBin = path.join(installRoot, 'node_modules/.bin/fssync');
  const mcpBin = path.join(installRoot, 'node_modules/.bin/fssync-mcp');
  assert(fs.existsSync(fssyncBin), 'fssync bin missing after install');
  assert(fs.existsSync(mcpBin), 'fssync-mcp bin missing after install');

  // Prove resolution does not use monorepo node_modules (package is ESM).
  const installedPkgPath = path.join(installRoot, 'node_modules/fullstack-sync-ai/package.json');
  assert(fs.existsSync(installedPkgPath), 'installed package.json missing');
  const resolvedPath = fs.realpathSync(installedPkgPath);
  assert(
    resolvedPath.startsWith(installRoot),
    `Package resolved outside install root: ${resolvedPath}`,
  );
  assert(
    !resolvedPath.includes(path.join(repoRoot, 'node_modules')),
    `Package accidentally resolved via repo node_modules: ${resolvedPath}`,
  );
  // NODE_PATH / cwd pollution check: running fssync with cwd outside repo must still work
  const nodeModulesProbe = run(
    process.execPath,
    [
      '-e',
      `import('node:fs').then(fs=>console.log(fs.existsSync(${JSON.stringify(path.join(installRoot, 'node_modules/fullstack-sync-ai/dist/cli/main.js'))})))`,
    ],
    { cwd: os.tmpdir() },
  );
  assert(nodeModulesProbe.stdout.trim() === 'true', 'installed CLI entry missing');

  const help = run(fssyncBin, ['--help'], { cwd: installRoot });
  assert(help.status === 0, `installed --help failed: ${help.stderr}`);
  assert(help.stdout.includes('intelligence discover'), 'help missing intelligence discover');

  const versionProbe = run(fssyncBin, ['explain', '--format', 'json'], { cwd: installRoot });
  // explain without topic still succeeds with overview
  assert(versionProbe.status === 0, `explain failed: ${versionProbe.stderr}`);

  results.package = {
    name: pkgJson.name,
    version: pkgJson.version,
    private: pkgJson.private === true,
    license: pkgJson.license,
    bins: Object.keys(pkgJson.bin ?? {}),
    dependencies: Object.keys(pkgJson.dependencies ?? {}).sort(),
    hasIntelligence: fs.existsSync(
      path.join(installRoot, 'node_modules/fullstack-sync-ai/dist/internal/intelligence'),
    ),
    hasFastXmlParser: fs.existsSync(
      path.join(installRoot, 'node_modules/fast-xml-parser/package.json'),
    ),
    hasMcp: fs.existsSync(path.join(installRoot, 'node_modules/fullstack-sync-ai/dist/mcp/main.js')),
    publicationEligibility: pkgJson.fssyncDistribution?.publicationEligibility ?? null,
    mcpProductionTools: pkgJson.fssyncDistribution?.mcpProductionTools ?? null,
    controlledExecution: pkgJson.fssyncDistribution?.controlledExecution ?? null,
    resolvedPackageJson: resolvedPath,
    helpExitCode: help.status,
    isolationOk: true,
  };
  return { fssyncBin, mcpBin };
}

function recordStep(name, res, extra = {}) {
  let parsed = null;
  if (res.stdout.trim().startsWith('{')) {
    try {
      parsed = JSON.parse(res.stdout);
    } catch {
      parsed = null;
    }
  }
  const step = {
    name,
    exitCode: res.status,
    stdoutChars: res.stdout.length,
    stderrChars: res.stderr.length,
    jsonParseable: parsed !== null,
    ...extra,
  };
  results.cliWorkflow.steps.push(step);
  return { step, parsed };
}

function runCliWorkflow(fssyncBin) {
  const fssync = (...args) => run(fssyncBin, args, { cwd: projectRoot });

  seedProject();

  const init = fssync('doctor', '--project', projectRoot, '--format', 'json');
  recordStep('doctor', init);
  assert(init.status === 0, `doctor failed (${init.status}): ${init.stderr}`);

  const discover = fssync('intelligence', 'discover', '--project', projectRoot, '--format', 'json');
  const disc = recordStep('discover', discover);
  assert(discover.status === 0 || discover.status === 1, 'discover unexpected exit');
  assert(disc.parsed?.analysisCompleted === false, 'discover claimed analysisCompleted');
  assert(disc.parsed?.plan?.executed === false, 'discover plan executed');
  assert(
    !fs.existsSync(path.join(projectRoot, '.fssync/intelligence/providers/sap-odata/inventory.json')),
    'discover must not import OData',
  );

  const sarif = fssync(
    'intelligence',
    'import',
    '--project',
    projectRoot,
    '--provider',
    'sarif',
    '--artifact',
    'reports/example.sarif',
    '--format',
    'json',
  );
  recordStep('import-sarif', sarif);
  assert(sarif.status === 0, `sarif import failed: ${sarif.stderr || sarif.stdout}`);

  const csn = fssync(
    'intelligence',
    'import',
    '--project',
    projectRoot,
    '--provider',
    'sap-csn',
    '--artifact',
    'model/procurement.csn.json',
    '--format',
    'json',
  );
  recordStep('import-csn', csn);
  assert(csn.status === 0, `csn import failed: ${csn.stderr || csn.stdout}`);

  const odata = fssync(
    'intelligence',
    'import',
    '--project',
    projectRoot,
    '--provider',
    'sap-odata',
    '--artifact',
    'odata/ProcurementCatalogService.edmx.xml',
    '--artifact',
    'odata/ProcurementAdminService.edmx.xml',
    '--format',
    'json',
  );
  const odataStep = recordStep('import-odata-multi', odata);
  assert(odata.status === 0, `odata import failed: ${odata.stderr || odata.stdout}`);
  assert(odataStep.parsed?.imported?.artifactCount === 2, 'expected 2 OData artifacts');

  const corr = fssync('intelligence', 'correlate', '--project', projectRoot, '--format', 'json');
  const corrStep = recordStep('correlate', corr);
  assert(corr.status === 0, `correlate failed: ${corr.stderr || corr.stdout}`);
  assert((corrStep.parsed?.correlationCount ?? 0) > 0, 'expected correlations');

  const status1 = fssync('intelligence', 'status', '--project', projectRoot, '--format', 'json');
  const st1 = recordStep('status-after-import', status1);
  assert(status1.status === 0, 'status failed');
  assert(st1.parsed?.providers?.['sap-odata']?.artifactCount === 2, 'status missing 2 odata');

  const tracked = [
    'fssync.config.json',
    'fssync.intelligence.json',
    '.fssync/intelligence/providers/sap-odata/inventory.json',
    '.fssync/intelligence/providers/sap-csn/current.json',
    '.fssync/intelligence/providers/sarif/current.json',
    '.fssync/intelligence/providers/correlation/current.json',
  ];
  const beforeDry = fingerprintTree(projectRoot, tracked);
  const dry = fssync(
    'intelligence',
    'refresh',
    '--project',
    projectRoot,
    '--dry-run',
    '--format',
    'json',
  );
  const dryRecord = recordStep('refresh-dry-run', dry, { before: beforeDry });
  assert(dry.status === 0, `dry-run failed: ${dry.stderr || dry.stdout}`);
  assert(dryRecord.parsed?.dryRun === true, 'dryRun flag missing');
  assert(dryRecord.parsed?.analysisCompleted === false, 'dry-run analysisCompleted');
  const afterDry = fingerprintTree(projectRoot, tracked);
  assert(JSON.stringify(beforeDry) === JSON.stringify(afterDry), 'dry-run mutated filesystem');
  dryRecord.step.after = afterDry;
  dryRecord.step.filesystemInvariant = true;

  const noChange = fssync('intelligence', 'refresh', '--project', projectRoot, '--format', 'json');
  const nc = recordStep('refresh-no-change', noChange);
  assert(noChange.status === 0, `NO_CHANGE refresh failed: ${noChange.stderr || noChange.stdout}`);
  assert((nc.parsed?.invocations?.odataImports ?? -1) === 0, 'NO_CHANGE should skip OData imports');

  // Mutate one authorized OData artifact and selective refresh
  const mutatedPath = path.join(projectRoot, 'odata/ProcurementCatalogService.edmx.xml');
  const original = fs.readFileSync(mutatedPath, 'utf8');
  fs.writeFileSync(
    mutatedPath,
    original.replace('</edmx:Edmx>', '<!-- f15-2-1-mutation -->\n</edmx:Edmx>'),
  );
  const selective = fssync(
    'intelligence',
    'refresh',
    '--project',
    projectRoot,
    '--odata',
    'odata/ProcurementCatalogService.edmx.xml',
    '--odata',
    'odata/ProcurementAdminService.edmx.xml',
    '--csn',
    'model/procurement.csn.json',
    '--sarif',
    'reports/example.sarif',
    '--format',
    'json',
  );
  const sel = recordStep('refresh-selective', selective);
  assert(selective.status === 0, `selective refresh failed: ${selective.stderr || selective.stdout}`);
  assert((sel.parsed?.invocations?.odataImports ?? 0) >= 1, 'selective should reimport changed OData');
  assert((sel.parsed?.invocations?.odataImports ?? 99) < 3, 'should not full-rebuild all unnecessarily');

  const status2 = fssync('intelligence', 'status', '--project', projectRoot, '--format', 'json');
  const st2 = recordStep('status-after-selective', status2);
  assert(status2.status === 0, 'status after selective failed');
  assert(st2.parsed?.providers?.['sap-odata']?.artifactCount === 2, 'selective lost artifact');

  // Explicit correlate restores correlation freshness after selective provider refresh.
  const corr2 = fssync('intelligence', 'correlate', '--project', projectRoot, '--format', 'json');
  const corr2Step = recordStep('correlate-after-selective', corr2);
  assert(corr2.status === 0, `correlate after selective failed: ${corr2.stderr || corr2.stdout}`);
  assert((corr2Step.parsed?.correlationCount ?? 0) > 0, 'expected correlations after selective');

  const status3 = fssync('intelligence', 'status', '--project', projectRoot, '--format', 'json');
  const st3 = recordStep('status-final', status3);
  assert(status3.status === 0, 'final status failed');

  results.cliWorkflow.ok = results.defects.length === 0;
  results.cliWorkflow.odataArtifactCount = st3.parsed?.providers?.['sap-odata']?.artifactCount;
  results.cliWorkflow.correlationCount = st3.parsed?.providers?.correlation?.correlationCount;
  results.cliWorkflow.correlationFreshness = st3.parsed?.providers?.correlation?.freshness;
  results.cliWorkflow.noChangeOdataImports = nc.parsed?.invocations?.odataImports;
  results.cliWorkflow.selectiveOdataImports = sel.parsed?.invocations?.odataImports;
}

function runExitCodeMatrix(fssyncBin) {
  const cases = [];
  const add = (id, args, expect) => {
    const res = run(fssyncBin, args, { cwd: projectRoot });
    let jsonOk = true;
    if (args.includes('json')) {
      try {
        if (res.stdout.trim()) JSON.parse(res.stdout);
      } catch {
        jsonOk = false;
      }
    }
    const pass =
      (expect.ok ? res.status === 0 : res.status !== 0) &&
      (expect.minStatus === undefined || res.status >= expect.minStatus) &&
      (expect.maxStatus === undefined || res.status <= expect.maxStatus) &&
      jsonOk;
    cases.push({
      id,
      exitCode: res.status,
      expectedNonZero: !expect.ok,
      jsonParseable: jsonOk,
      pass,
      stderrPreview: (res.stderr || '').slice(0, 200),
    });
  };

  add('invalid-subcommand', ['intelligence', 'nope'], { ok: false });
  add('missing-provider', ['intelligence', 'import', '--project', projectRoot, '--artifact', 'x', '--format', 'json'], {
    ok: false,
  });
  add(
    'unsupported-provider',
    [
      'intelligence',
      'import',
      '--project',
      projectRoot,
      '--provider',
      'telepathy',
      '--artifact',
      'reports/example.sarif',
      '--format',
      'json',
    ],
    { ok: false },
  );
  add(
    'missing-artifact',
    [
      'intelligence',
      'import',
      '--project',
      projectRoot,
      '--provider',
      'sap-csn',
      '--artifact',
      'model/missing.csn.json',
      '--format',
      'json',
    ],
    { ok: false },
  );
  add(
    'path-traversal',
    [
      'intelligence',
      'import',
      '--project',
      projectRoot,
      '--provider',
      'sap-odata',
      '--artifact',
      '../outside.xml',
      '--format',
      'json',
    ],
    { ok: false },
  );

  // Malformed CSN
  fs.writeFileSync(path.join(projectRoot, 'model/bad.csn.json'), '{ not-json');
  add(
    'malformed-csn',
    [
      'intelligence',
      'import',
      '--project',
      projectRoot,
      '--provider',
      'sap-csn',
      '--artifact',
      'model/bad.csn.json',
      '--format',
      'json',
    ],
    { ok: false },
  );

  // Invalid EDMX
  fs.writeFileSync(path.join(projectRoot, 'odata/invalid.edmx.xml'), '<not-edmx/>');
  add(
    'invalid-edmx',
    [
      'intelligence',
      'import',
      '--project',
      projectRoot,
      '--provider',
      'sap-odata',
      '--artifact',
      'odata/invalid.edmx.xml',
      '--format',
      'json',
    ],
    { ok: false },
  );

  // Unsafe XXE fixture from intelligence fixtures if available
  const xxe = path.join(repoRoot, 'packages/intelligence/fixtures/odata/xxe-external.edmx.xml');
  if (fs.existsSync(xxe)) {
    fs.copyFileSync(xxe, path.join(projectRoot, 'odata/xxe.edmx.xml'));
    add(
      'unsafe-xml-xxe',
      [
        'intelligence',
        'import',
        '--project',
        projectRoot,
        '--provider',
        'sap-odata',
        '--artifact',
        'odata/xxe.edmx.xml',
        '--format',
        'json',
      ],
      { ok: false },
    );
  }

  // Symlink escape
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-2-1-outside-'));
  const outsideFile = path.join(outside, 'escape.edmx.xml');
  fs.writeFileSync(outsideFile, '<edmx:Edmx xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx" Version="4.0"/>');
  try {
    fs.symlinkSync(outsideFile, path.join(projectRoot, 'odata/symlink-escape.edmx.xml'));
    add(
      'symlink-escape',
      [
        'intelligence',
        'import',
        '--project',
        projectRoot,
        '--provider',
        'sap-odata',
        '--artifact',
        'odata/symlink-escape.edmx.xml',
        '--format',
        'json',
      ],
      { ok: false },
    );
  } catch {
    cases.push({
      id: 'symlink-escape',
      exitCode: null,
      expectedNonZero: true,
      jsonParseable: true,
      pass: true,
      note: 'symlink creation unsupported; skipped',
    });
  }

  // Ambiguous: SARIF/CSN with multiple artifacts
  add(
    'ambiguous-multi-artifact-csn',
    [
      'intelligence',
      'import',
      '--project',
      projectRoot,
      '--provider',
      'sap-csn',
      '--artifact',
      'model/procurement.csn.json',
      '--artifact',
      'model/bad.csn.json',
      '--format',
      'json',
    ],
    { ok: false },
  );

  // Successful NO_CHANGE (informational success)
  add('successful-no-change', ['intelligence', 'refresh', '--project', projectRoot, '--format', 'json'], {
    ok: true,
  });

  // Missing project path
  add(
    'missing-project',
    ['intelligence', 'status', '--project', path.join(os.tmpdir(), 'f15-2-1-does-not-exist'), '--format', 'json'],
    { ok: true, note: 'status is non-throwing over missing snapshots' },
  );

  results.exitCodes.cases = cases;
  results.exitCodes.ok = cases.every((c) => c.pass);
  results.exitCodes.failed = cases.filter((c) => !c.pass).map((c) => c.id);
}

async function runMcpWorkflow(mcpBin, fssyncBin) {
  // Ensure intelligence is present via CLI (already done). Start MCP via installed bin.
  const requireFromInstall = createRequire(
    path.join(installRoot, 'node_modules/fullstack-sync-ai/package.json'),
  );
  // Client comes from install tree (or monorepo fallback for the harness only).
  let Client;
  let StdioClientTransport;
  try {
    ({ Client } = requireFromInstall('@modelcontextprotocol/client'));
    ({ StdioClientTransport } = requireFromInstall('@modelcontextprotocol/client/stdio'));
  } catch {
    const req = createRequire(path.join(repoRoot, 'apps/mcp-server/package.json'));
    ({ Client } = req('@modelcontextprotocol/client'));
    ({ StdioClientTransport } = req('@modelcontextprotocol/client/stdio'));
  }

  const transport = new StdioClientTransport({
    command: mcpBin,
    args: [],
    cwd: projectRoot,
    stderr: 'pipe',
    env: { ...process.env, NODE_PATH: undefined },
  });
  const client = new Client({ name: 'f15-2-1-verify', version: '0.0.0' });
  await client.connect(transport);

  const listed = await client.listTools();
  const toolNames = listed.tools.map((t) => t.name).sort();

  async function call(name, args) {
    const result = await client.callTool({ name, arguments: args });
    const text = Array.isArray(result.content)
      ? result.content.map((p) => ('text' in p ? String(p.text) : '')).join('')
      : '';
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { isError: result.isError === true, text, json, chars: text.length };
  }

  const baseline = await call('get_task_context', {
    projectPath: projectRoot,
    symbols: ['Suppliers'],
    description: 'procurement suppliers',
    direction: 'dependencies',
    characterBudget: 12_000,
  });

  const budgets = {};
  for (const budget of [4_000, 12_000, 80_000]) {
    const res = await call('get_task_context', {
      projectPath: projectRoot,
      symbols: [
        'fssync.eval.procurement.Suppliers',
        'ProcurementCatalogService.Suppliers',
        'ProcurementAdminService.Contracts',
      ],
      description: 'fssync.eval.procurement.Suppliers and Contracts multi-service OData',
      direction: 'dependencies',
      characterBudget: budget,
      includeIntelligence: true,
    });
    const intel = res.json?.intelligence;
    const providers = Array.isArray(intel?.providers) ? intel.providers : [];
    budgets[String(budget)] = {
      chars: res.chars,
      withinBudget: res.chars <= budget,
      isError: res.isError,
      enabled: intel?.enabled === true,
      hasCsn: Array.isArray(intel?.csn) && intel.csn.length > 0,
      hasOdata: Array.isArray(intel?.odata) && intel.odata.length > 0,
      hasSarif: Array.isArray(intel?.sarif) && intel.sarif.length > 0,
      hasCorrelations: Array.isArray(intel?.correlations) && intel.correlations.length > 0,
      generationConsistencyRef: intel?.generationConsistencyRef ?? null,
      untrustedSourceData: intel?.untrustedSourceData === true,
      omittedByBudget: intel?.omittedByBudget ?? null,
      providerCurrencies: Object.fromEntries(
        providers.map((p) => [p.providerId, p.currency]),
      ),
      sampleCsn: Array.isArray(intel?.csn)
        ? intel.csn.slice(0, 3).map((c) => c.qualifiedName)
        : [],
      sampleOdata: Array.isArray(intel?.odata)
        ? intel.odata.slice(0, 3).map((c) => c.qualifiedName)
        : [],
      compact: false,
    };
  }

  const compact = await call('get_task_context', {
    projectPath: projectRoot,
    symbols: ['fssync.eval.procurement.Suppliers'],
    description: 'fssync.eval.procurement.Suppliers',
    direction: 'dependencies',
    characterBudget: 12_000,
    includeIntelligence: true,
    format: 'compact',
  });

  // Prove MCP did not refresh/import by comparing inventory fingerprint
  const invPath = '.fssync/intelligence/providers/sap-odata/inventory.json';
  const before = sha256File(path.join(projectRoot, invPath));
  await call('get_task_context', {
    projectPath: projectRoot,
    symbols: ['fssync.eval.procurement.Suppliers'],
    includeIntelligence: true,
    characterBudget: 8_000,
  });
  const after = sha256File(path.join(projectRoot, invPath));

  await client.close();

  const high = budgets['80000'];
  const mid = budgets['12000'];
  // 4k may omit intelligence or return a budget error (F14.8 floor repair); still must not overrun.
  const budgetOk = Object.entries(budgets).every(([label, b]) => {
    if (!b.withinBudget) return false;
    if (Number(label) <= 4_000) return true;
    return b.isError !== true;
  });
  // After selective multi-artifact refresh, correlation freshness may remain `stale`
  // when provider generation hashes diverge — CSN/OData evidence still loads.
  const evidenceOk =
    high?.enabled === true &&
    high?.hasCsn === true &&
    high?.hasOdata === true &&
    high?.providerCurrencies?.['sap-csn'] === 'current' &&
    high?.providerCurrencies?.['sap-odata'] === 'current';
  void mid;
  results.mcp = {
    toolCount: toolNames.length,
    toolNames,
    baselineHasIntelligence: baseline.json?.intelligence !== undefined,
    includeIntelligenceDefaultOff: baseline.json?.intelligence === undefined,
    budgets,
    compact: {
      chars: compact.chars,
      withinBudget: compact.chars <= 12_000,
      enabled: compact.json?.intelligence?.enabled === true,
      hasCsn: Array.isArray(compact.json?.intelligence?.csn)
        ? compact.json.intelligence.csn.length > 0
        : false,
    },
    inventoryUnchangedByMcp: before === after,
    budgetFloorOmitsIntelligence: budgets['4000']?.enabled !== true,
    ok:
      toolNames.length === 19 &&
      baseline.json?.intelligence === undefined &&
      budgetOk &&
      before === after &&
      evidenceOk,
  };
  if (!results.mcp.ok) {
    results.defects.push(
      `MCP workflow verification failed: ${JSON.stringify({
        toolCount: toolNames.length,
        budgetOk,
        inventoryUnchangedByMcp: before === after,
        high,
      })}`,
    );
  }
}

async function main() {
  let fssyncBin;
  let mcpBin;
  try {
    ({ fssyncBin, mcpBin } = installPreview());
    runCliWorkflow(fssyncBin);
    // MCP must run before destructive exit-code cases (malformed CSN overwrites current.json).
    await runMcpWorkflow(mcpBin, fssyncBin);
    runExitCodeMatrix(fssyncBin);
  } catch (error) {
    results.defects.push(String(error?.stack || error));
    results.cliWorkflow.ok = false;
    results.exitCodes.ok = results.exitCodes.ok === true;
    results.mcp.ok = false;
  }

  const installedPackageResults = {
    iteration: 'F15.2.1',
    measuredAt: results.measuredAt,
    tarball,
    installRoot,
    package: results.package,
    isolationOk: results.package?.isolationOk === true,
    defects: results.defects.filter((d) => /install|Package|bin|help/i.test(d)),
    ok: results.package?.isolationOk === true && results.package?.hasIntelligence === true,
  };
  writeJson('f15-2-1-installed-package-results.json', installedPackageResults);
  writeJson('f15-2-1-cli-workflow-results.json', {
    iteration: 'F15.2.1',
    measuredAt: results.measuredAt,
    projectRoot,
    ...results.cliWorkflow,
    defects: results.defects,
  });
  writeJson('f15-2-1-cli-exit-code-results.json', {
    iteration: 'F15.2.1',
    measuredAt: results.measuredAt,
    ...results.exitCodes,
  });
  writeJson('f15-2-1-mcp-workflow-results.json', {
    iteration: 'F15.2.1',
    measuredAt: results.measuredAt,
    ...results.mcp,
  });

  console.log(
    JSON.stringify(
      {
        ok:
          installedPackageResults.ok &&
          results.cliWorkflow.ok &&
          results.exitCodes.ok &&
          results.mcp.ok,
        installedPackage: installedPackageResults.ok,
        cliWorkflow: results.cliWorkflow.ok,
        exitCodes: results.exitCodes.ok,
        mcp: results.mcp.ok,
        defectCount: results.defects.length,
        defects: results.defects.slice(0, 10),
      },
      null,
      2,
    ),
  );

  fs.rmSync(installRoot, { recursive: true, force: true });
  fs.rmSync(projectRoot, { recursive: true, force: true });
  process.exitCode =
    installedPackageResults.ok && results.cliWorkflow.ok && results.exitCodes.ok && results.mcp.ok
      ? 0
      : 1;
}

await main();
