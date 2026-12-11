#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../../../..');
const prov = path.join(root, '.local/providers/sap-cap-mcp');
const cdsMcp = path.join(prov, 'node_modules/@cap-js/mcp-server/index.js');
const out = path.join(root, 'docs/iterations/f15-r2-performance-results.json');

function pct(sorted, p) {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    n: samples.length,
    p50: pct(sorted, 50),
    p95: pct(sorted, 95),
    min: sorted[0] ?? null,
    max: sorted[sorted.length - 1] ?? null,
  };
}

const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  USER: process.env.USER,
  LANG: process.env.LANG ?? 'C.UTF-8',
  CDS_MCP_GENERIC_EMBEDDINGS: 'true',
  CDS_MCP_OFFLINE: 'true',
};

const cold = [];
for (let i = 0; i < 3; i += 1) {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [cdsMcp, 'search_docs', 'CDS aspects Node.js', '1'], {
    cwd: prov,
    env,
    encoding: 'utf8',
  });
  cold.push(performance.now() - t0);
  if (r.status !== 0) throw new Error(`cold failed: ${r.stderr}`);
}

const warm = [];
for (let i = 0; i < 10; i += 1) {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [cdsMcp, 'search_docs', 'transactions Node.js', '1'], {
    cwd: prov,
    env,
    encoding: 'utf8',
  });
  warm.push(performance.now() - t0);
  if (r.status !== 0) throw new Error(`warm failed: ${r.stderr}`);
}

const sdkRoot = path.join(prov, 'node_modules/@modelcontextprotocol/sdk');
const { Client } = await import(pathToFileURL(path.join(sdkRoot, 'dist/esm/client/index.js')).href);
const { StdioClientTransport } = await import(
  pathToFileURL(path.join(sdkRoot, 'dist/esm/client/stdio.js')).href
);

const multi = [];
{
  const t0 = performance.now();
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cdsMcp],
    cwd: prov,
    env,
    stderr: 'pipe',
  });
  const client = new Client({ name: 'f15-r2-perf', version: '0.0.0' });
  await client.connect(transport);
  for (const q of ['aspects', 'draft', 'messaging']) {
    await client.callTool({ name: 'search_docs', arguments: { query: `${q} Node.js`, maxResults: 2 } });
  }
  await client.close();
  multi.push(performance.now() - t0);
}

const passiveLoad = [];
const snapPath = '/tmp/f15-r2-acquire-demo/.fssync/intelligence/providers/sap-cap-docs/current.json';
for (let i = 0; i < 20; i += 1) {
  const t0 = performance.now();
  if (fs.existsSync(snapPath)) JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  passiveLoad.push(performance.now() - t0);
}

const report = {
  iteration: 'F15-R2',
  measuredAt: new Date().toISOString(),
  hardware: { node: process.version, platform: process.platform, arch: process.arch },
  provider: '@cap-js/mcp-server@0.1.0',
  metricsMs: {
    coldStartupSearch: summarize(cold),
    warmSearch: summarize(warm),
    multiQueryAcquisitionSession: summarize(multi),
    passiveSnapshotParse: summarize(passiveLoad),
  },
  notes: [
    'Cold includes process start + model init.',
    'No permanent provider process is retained.',
    'Ordinary context path uses passive snapshot parse only when includeIntelligence loads sap-cap-docs.',
  ],
};

fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
