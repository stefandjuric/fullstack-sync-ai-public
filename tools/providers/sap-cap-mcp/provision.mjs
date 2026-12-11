#!/usr/bin/env node
/**
 * F15-R2 provisioning for official SAP CAP MCP (optional, isolated).
 *
 * Separates provisioning from SNAPSHOT acquisition and context retrieval.
 * Does not modify the FullStack Sync AI package tree dependencies.
 *
 * Root cause addressed: nested onnxruntime-node@1.30.0 (transformers) vs
 * top-level onnxruntime-node@1.31.1 (@cap-js/mcp-server) causes
 * `version VERS_1.31.1 not found` when the 1.31.1 binding loads the 1.30.0
 * libonnxruntime.so.1. Force a single version via npm overrides.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const targetDir = path.resolve(
  process.env.FSSYNC_SAP_MCP_PROVISION_DIR ??
    path.join(repoRoot, '.local/providers/sap-cap-mcp'),
);
const pin = '@cap-js/mcp-server@0.1.0';
const onnxOverride = process.env.FSSYNC_ONNX_OVERRIDE ?? '1.31.1';

const started = Date.now();
fs.mkdirSync(targetDir, { recursive: true });

const packageJson = {
  name: 'fssync-sap-cap-mcp-provision',
  private: true,
  type: 'module',
  dependencies: {
    '@cap-js/mcp-server': '0.1.0',
  },
  overrides: {
    'onnxruntime-node': onnxOverride,
  },
};

fs.writeFileSync(
  path.join(targetDir, 'package.json'),
  `${JSON.stringify(packageJson, null, 2)}\n`,
  'utf8',
);

const npm = spawnSync('npm', ['install'], {
  cwd: targetDir,
  encoding: 'utf8',
  env: { ...process.env },
});
if (npm.status !== 0) {
  console.error(npm.stdout);
  console.error(npm.stderr);
  process.exit(npm.status ?? 1);
}

const cdsMcp = path.join(targetDir, 'node_modules/@cap-js/mcp-server/index.js');
if (!fs.existsSync(cdsMcp)) {
  console.error('Provisioning failed: cds-mcp entry missing');
  process.exit(1);
}

const lockPath = path.join(targetDir, 'package-lock.json');
const lockHash = fs.existsSync(lockPath)
  ? createHash('sha256').update(fs.readFileSync(lockPath)).digest('hex')
  : null;

const manifest = {
  iteration: 'F15-R2',
  provisionedAt: new Date().toISOString(),
  durationMs: Date.now() - started,
  targetDir,
  providerPackage: pin,
  onnxOverride,
  cdsMcpEntry: cdsMcp,
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  packageLockSha256: lockHash,
  model: 'BAAI/bge-small-en-v1.5',
  modelCacheHint: '~/.cds/models/BAAI/bge-small-en-v1.5',
  notes: [
    'Provisioning may download npm packages and the embedding model on first validation.',
    'Acquisition and get_task_context must not invoke this script.',
    'Do not use npx to fetch unreviewed provider versions during acquisition.',
  ],
  launchExample: {
    command: process.execPath,
    args: [cdsMcp],
    cwd: targetDir,
    envAllowlist: ['PATH', 'HOME', 'USER', 'LANG', 'CDS_MCP_*'],
  },
};

const manifestPath = path.join(targetDir, 'provision-manifest.json');
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(manifest, null, 2));
