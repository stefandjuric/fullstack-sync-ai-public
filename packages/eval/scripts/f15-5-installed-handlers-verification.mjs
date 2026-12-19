#!/usr/bin/env node
/* global console */
/**
 * F15.5 — installed-preview verification of static CAP handler analysis.
 *
 * Installs `.local/pack-preview/*.tgz` into an isolated temp directory with
 * `--ignore-scripts`, then exercises the installed `fssync` and `fssync-mcp` bins against a
 * temp copy of the committed catalog-ts sample: CSN import, `intelligence handlers`
 * (dry-run and persist), `intelligence status`, and MCP `get_task_context` with and without
 * `includeIntelligence`. Writes `installed-handlers-results.json` to FSSYNC_INSTALL_VERIFY_OUT
 * (default `.local/f15-5-installed`). Never executes the analyzed sample.
 *
 * Usage (from repo root, after `pnpm pack:preview`):
 *   node packages/eval/scripts/f15-5-installed-handlers-verification.mjs
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const outDir = path.resolve(process.env.FSSYNC_INSTALL_VERIFY_OUT ?? path.join(repoRoot, '.local/f15-5-installed'));
const packDir = path.join(repoRoot, '.local/pack-preview');
const sample = path.join(repoRoot, 'packages/eval/fixtures/f15-5/samples/catalog-ts');
const installRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-5-install-'));
const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-5-project-'));
const checks = [];
const defects = [];

function check(name, ok, detail = undefined) {
  checks.push({ name, ok, ...(detail === undefined ? {} : { detail }) });
  if (!ok) defects.push(name);
}

function run(bin, args, cwd = installRoot) {
  const res = spawnSync(bin, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NODE_PATH: undefined, npm_config_prefix: undefined },
    timeout: 180_000,
  });
  return { status: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}

function portable(text) {
  return text.split(installRoot).join('<install-root>').split(projectRoot).join('<project-root>');
}

const tarballs = fs.existsSync(packDir) ? fs.readdirSync(packDir).filter((f) => f.endsWith('.tgz')) : [];
if (tarballs.length !== 1) {
  console.error(`Expected exactly one preview tarball in .local/pack-preview, found ${tarballs.length}`);
  process.exit(2);
}
const tarball = path.join(packDir, tarballs[0]);

run('npm', ['init', '-y']);
const install = run('npm', ['install', tarball, '--ignore-scripts', '--no-package-lock']);
check('npm-install-preview', install.status === 0);
const fssync = path.join(installRoot, 'node_modules/.bin/fssync');
const mcpBin = path.join(installRoot, 'node_modules/.bin/fssync-mcp');
check('bins-present', fs.existsSync(fssync) && fs.existsSync(mcpBin));
const installedPkg = path.join(installRoot, 'node_modules/fullstack-sync-ai/package.json');
check('package-resolves-inside-install-root', fs.realpathSync(installedPkg).startsWith(installRoot));
const deps = Object.keys(JSON.parse(fs.readFileSync(installedPkg, 'utf8')).dependencies ?? {});
check(
  'no-sap-onnx-docker-runtime-dependencies',
  deps.every((d) => !/^@sap\/|^@cap-js\/|onnx|docker/i.test(d)),
  deps,
);

fs.cpSync(path.join(repoRoot, 'fixtures/valid-project'), projectRoot, { recursive: true });
fs.cpSync(sample, projectRoot, { recursive: true, filter: (src) => !src.endsWith('package.json') });
const sentinel = path.join(projectRoot, 'executed.sentinel');

const csn = run(
  fssync,
  ['intelligence', 'import', '--provider', 'sap-csn', '--artifact', 'model/model.csn.json', '--project', projectRoot, '--format', 'json'],
  projectRoot,
);
check('csn-import-exit-0', csn.status === 0, portable(csn.stderr).slice(0, 400) || undefined);

const persisted = path.join(projectRoot, '.fssync/intelligence/providers/sap-cap-handlers/current.json');
const dry = run(fssync, ['intelligence', 'handlers', '--dry-run', '--project', projectRoot, '--format', 'json'], projectRoot);
check('handlers-dry-run-exit-0', dry.status === 0, portable(dry.stderr).slice(0, 400) || undefined);
check('handlers-dry-run-does-not-persist', !fs.existsSync(persisted));

const handlers = run(fssync, ['intelligence', 'handlers', '--project', projectRoot, '--format', 'json'], projectRoot);
check('handlers-exit-0', handlers.status === 0, portable(handlers.stderr).slice(0, 400) || undefined);
check('handlers-persisted', fs.existsSync(persisted));
let snapshot;
try {
  snapshot = JSON.parse(fs.readFileSync(persisted, 'utf8'));
} catch {
  snapshot = null;
}
const bindings = (snapshot?.registrations ?? []).flatMap((r) => r.bindings ?? []);
const byResolution = snapshot?.counts?.byResolution ?? {};
check('handlers-has-exact-bindings', (byResolution.exact ?? 0) > 0, byResolution);
check(
  'handlers-never-runtime-proven',
  snapshot?.runtimeProven === false && snapshot?.claimClass === 'static-source-observation',
);

const status = run(fssync, ['intelligence', 'status', '--project', projectRoot, '--format', 'json'], projectRoot);
let handlerStatus;
try {
  const parsed = JSON.parse(status.stdout);
  handlerStatus = parsed.providers?.['sap-cap-handlers'];
} catch {
  handlerStatus = undefined;
}
check(
  'status-reports-current-sap-cap-handlers',
  handlerStatus?.availability === 'AVAILABLE_CURRENT' && handlerStatus?.freshness === 'current',
  handlerStatus ?? portable(status.stdout).slice(0, 400),
);

const handlerSource = path.join(projectRoot, 'srv/catalog-service.ts');
fs.appendFileSync(handlerSource, '\n// edited after import\n');
const staleStatus = run(fssync, ['intelligence', 'status', '--project', projectRoot, '--format', 'json'], projectRoot);
let staleHandlers;
try {
  staleHandlers = JSON.parse(staleStatus.stdout).providers?.['sap-cap-handlers'];
} catch {
  staleHandlers = undefined;
}
check('status-detects-stale-after-source-edit', staleHandlers?.freshness === 'stale', staleHandlers);
const refreshed = run(fssync, ['intelligence', 'handlers', '--project', projectRoot, '--format', 'json'], projectRoot);
check('handlers-reimport-exit-0', refreshed.status === 0);

const before = fs.existsSync(persisted) ? fs.readFileSync(persisted, 'utf8') : '';
let Client;
let StdioClientTransport;
try {
  const req = createRequire(installedPkg);
  ({ Client } = req('@modelcontextprotocol/client'));
  ({ StdioClientTransport } = req('@modelcontextprotocol/client/stdio'));
} catch {
  const req = createRequire(path.join(repoRoot, 'apps/mcp-server/package.json'));
  ({ Client } = req('@modelcontextprotocol/client'));
  ({ StdioClientTransport } = req('@modelcontextprotocol/client/stdio'));
}
const client = new Client({ name: 'f15-5-installed-handlers', version: '0.0.0' });
await client.connect(new StdioClientTransport({ command: mcpBin, args: [], cwd: projectRoot, stderr: 'pipe' }));
const tools = (await client.listTools()).tools.map((t) => t.name);
check('mcp-tool-count-19', tools.length === 19, tools.length);
const request = {
  projectPath: projectRoot,
  symbols: ['AdminCatalogService.Products', 'CatalogService.Products'],
  files: ['srv/legacy/catalog-service.ts'],
  direction: 'dependencies',
  characterBudget: 60_000,
};
const textOf = (r) => (Array.isArray(r.content) ? r.content.map((p) => ('text' in p ? String(p.text) : '')).join('') : '');
const mcp = {};
for (const [label, args] of [
  ['optInFull', { ...request, includeIntelligence: true }],
  ['optInCompact', { ...request, includeIntelligence: true, format: 'compact' }],
  ['default', request],
]) {
  const res = await client.callTool({ name: 'get_task_context', arguments: args });
  const text = textOf(res);
  let capHandlers;
  try {
    capHandlers = JSON.parse(text).intelligence?.capHandlers;
  } catch {
    capHandlers = undefined;
  }
  mcp[label] = { isError: res.isError === true, serializedChars: text.length, capHandlerCount: capHandlers?.length ?? 0 };
  check(`mcp-${label}-ok`, res.isError !== true, res.isError === true ? portable(text).slice(0, 300) : undefined);
  check(`mcp-${label}-no-absolute-install-paths`, !text.includes(installRoot));
  if (label === 'default') check('mcp-default-omits-handlers', capHandlers === undefined);
  else check(`mcp-${label}-has-handlers`, (capHandlers?.length ?? 0) > 0);
}
await client.close();
check('mcp-does-not-mutate-snapshot', fs.readFileSync(persisted, 'utf8') === before);
check('analyzed-sample-not-executed', !fs.existsSync(sentinel));

const result = {
  iteration: 'F15.5',
  kind: 'installed-preview-cap-handlers',
  tarball: path.basename(tarball),
  ok: defects.length === 0,
  bindingCount: bindings.length,
  registrationCount: snapshot?.registrations?.length ?? 0,
  byResolution,
  handlerStatus: handlerStatus
    ? { availability: handlerStatus.availability, freshness: handlerStatus.freshness, registrationCount: handlerStatus.registrationCount }
    : null,
  afterSourceEdit: staleHandlers
    ? { freshness: staleHandlers.freshness, staleRegistrationCount: staleHandlers.staleRegistrationCount }
    : null,
  mcp,
  checks,
  defects,
};
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'installed-handlers-results.json'), `${JSON.stringify(result, null, 2)}\n`);
fs.rmSync(installRoot, { recursive: true, force: true });
fs.rmSync(projectRoot, { recursive: true, force: true });
console.log(JSON.stringify({ ok: result.ok, defects, byResolution, mcp }, null, 2));
process.exit(result.ok ? 0 : 1);
