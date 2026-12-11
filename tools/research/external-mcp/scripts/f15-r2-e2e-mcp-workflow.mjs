#!/usr/bin/env node
/**
 * F15-R2 authentic end-to-end: acquire → terminate provider → start fssync MCP →
 * inventory 19 → get_task_context includeIntelligence → unavailable provider path.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const out = path.join(root, 'docs/iterations/f15-r2-real-mcp-protocol-results.json');
const prov = path.join(root, '.local/providers/sap-cap-mcp');
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'f15-r2-e2e-'));
const cli = path.join(root, 'apps/cli/dist/main.js');
const mcpMain = path.join(root, 'apps/mcp-server/dist/main.js');

const report = {
  iteration: 'F15-R2',
  measuredAt: new Date().toISOString(),
  project,
  steps: {},
};

function step(name, ok, extra = {}) {
  report.steps[name] = { ok, ...extra };
}

// Minimal fssync project
fs.mkdirSync(path.join(project, 'apps/web/src'), { recursive: true });
fs.writeFileSync(
  path.join(project, 'fssync.config.json'),
  JSON.stringify(
    {
      frontend: { root: './apps/web', tsconfig: './apps/web/tsconfig.json' },
      backend: { openapi: './openapi.json' },
      output: { format: 'console', path: './fssync-report.json' },
    },
    null,
    2,
  ),
);
fs.writeFileSync(
  path.join(project, 'apps/web/tsconfig.json'),
  JSON.stringify({ compilerOptions: { strict: true, noEmit: true } }),
);
fs.writeFileSync(path.join(project, 'apps/web/src/main.ts'), 'export const x = 1;\n');
fs.writeFileSync(
  path.join(project, 'openapi.json'),
  JSON.stringify({ openapi: '3.0.3', info: { title: 't', version: '0' }, paths: {} }),
);

const acquire = spawnSync(
  process.execPath,
  [
    cli,
    'intelligence',
    'acquire-sap-docs',
    '--project',
    project,
    '--authorize-snapshot',
    '--sap-mcp-dir',
    prov,
    '--format',
    'json',
  ],
  { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
);
let acquireJson = null;
try {
  acquireJson = JSON.parse(acquire.stdout);
} catch {
  acquireJson = null;
}
step('acquire', acquire.status === 0 && acquireJson?.ok === true, {
  exitCode: acquire.status,
  projectionCount: acquireJson?.projectionCount ?? 0,
  stderrPreview: (acquire.stderr ?? '').slice(0, 300),
});

const snapPath = path.join(
  project,
  '.fssync/intelligence/providers/sap-cap-docs/current.json',
);
step('snapshotPersisted', fs.existsSync(snapPath), { path: snapPath });

const clientRoot = path.join(root, 'node_modules/@modelcontextprotocol/client');
const { Client } = await import(pathToFileURL(path.join(clientRoot, 'dist/index.mjs')).href);
const { StdioClientTransport } = await import(
  pathToFileURL(path.join(clientRoot, 'dist/stdio.mjs')).href
);

async function withFssyncMcp(fn) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpMain],
    cwd: project,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      LANG: process.env.LANG ?? 'C.UTF-8',
    },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'f15-r2-e2e', version: '0.0.0' });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

const listed = await withFssyncMcp(async (client) => {
  await client.callTool({
    name: 'get_dependency_graph',
    arguments: { projectPath: project, offset: 0, limit: 20 },
  });
  return client.listTools();
});
step('inventory19', listed.tools.length === 19, { toolCount: listed.tools.length });

const ctx = await withFssyncMcp(async (client) => {
  await client.callTool({
    name: 'get_dependency_graph',
    arguments: { projectPath: project, offset: 0, limit: 20 },
  });
  return client.callTool({
    name: 'get_task_context',
    arguments: {
      projectPath: project,
      description: 'CDS aspects and draft behavior Node.js',
      symbols: ['main'],
      direction: 'dependencies',
      includeIntelligence: true,
      characterBudget: 12000,
    },
  });
});
const ctxText = JSON.stringify(ctx);
let parsedBody = null;
try {
  const text = (ctx.content ?? []).map((c) => c.text ?? '').join('\n');
  parsedBody = JSON.parse(text);
} catch {
  parsedBody = null;
}
const intel = parsedBody?.intelligence;
const hasSapDocs = Array.isArray(intel?.sapDocs) && intel.sapDocs.length > 0;
const hasProvider = Array.isArray(intel?.providers)
  ? intel.providers.some((p) => p.providerId === 'sap-cap-docs')
  : false;
step('contextWithIntelligence', ctx.isError !== true && Boolean(intel?.enabled), {
  hasSapDocs,
  hasProvider,
  sapDocsCount: intel?.sapDocs?.length ?? 0,
  contentChars: ctxText.length,
});

// Unavailable provider during context: move snapshot aside
if (!fs.existsSync(path.dirname(snapPath))) {
  step('contextWithoutSnapshot', false, { reason: 'snapshot dir missing before rename' });
} else {
fs.renameSync(path.dirname(snapPath), `${path.dirname(snapPath)}.bak`);
const before = Date.now();
const ctx2 = await withFssyncMcp(async (client) => {
  await client.callTool({
    name: 'get_dependency_graph',
    arguments: { projectPath: project, offset: 0, limit: 20 },
  });
  return client.callTool({
    name: 'get_task_context',
    arguments: {
      projectPath: project,
      description: 'orders',
      symbols: ['main'],
      direction: 'dependencies',
      includeIntelligence: true,
      characterBudget: 8000,
    },
  });
});
let parsed2 = null;
try {
  parsed2 = JSON.parse((ctx2.content ?? []).map((c) => c.text ?? '').join('\n'));
} catch {
  parsed2 = null;
}
step('contextWithoutSnapshot', ctx2.isError !== true && (parsed2?.intelligence?.sapDocs?.length ?? 0) === 0, {
  ms: Date.now() - before,
  sapDocsCount: parsed2?.intelligence?.sapDocs?.length ?? 0,
  sapProviderPresent: Array.isArray(parsed2?.intelligence?.providers)
    ? parsed2.intelligence.providers.some((p) => p.providerId === 'sap-cap-docs')
    : false,
  notes: 'No SAP MCP process should start; passive miss only',
});
}

report.summary = {
  overall: Object.values(report.steps).every((s) => s.ok) ? 'VERIFIED' : 'PARTIAL',
  cursorIdeExercised: false,
};
fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exit(report.summary.overall === 'VERIFIED' ? 0 : 2);
