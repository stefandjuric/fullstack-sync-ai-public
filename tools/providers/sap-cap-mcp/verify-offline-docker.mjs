#!/usr/bin/env node
/**
 * F15-R2 Docker --network=none offline verification for provisioned SAP CAP MCP.
 * Does not claim host unshare capability. Distinguishes offline flag vs containment.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const prov =
  process.env.FSSYNC_SAP_MCP_PROVISION_DIR ??
  path.join(repoRoot, '.local/providers/sap-cap-mcp');
const outPath = path.join(repoRoot, 'docs/iterations/f15-r2-offline-docker-results.json');
const modelCache = path.join(process.env.HOME ?? '', '.cds');

const report = {
  iteration: 'F15-R2',
  measuredAt: new Date().toISOString(),
  mechanism: 'docker run --network=none',
  provisionDir: prov,
  claims: {
    offlineFlagConfigured: true,
    offlineExecutionSucceeded: false,
    zeroOutboundConnectionAttemptsObserved: false,
    outboundAccessBlockedByContainment: true,
  },
  steps: {},
};

function run(name, args) {
  const started = Date.now();
  const r = spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  report.steps[name] = {
    exitCode: r.status,
    ms: Date.now() - started,
    stdoutChars: (r.stdout ?? '').length,
    stderrPreview: (r.stderr ?? '').slice(0, 400),
    stdoutPreview: (r.stdout ?? '').slice(0, 400),
    relevant:
      (r.status === 0 &&
        /headingPath:|source:\s*https:\/\/cap\.cloud\.sap\//i.test(r.stdout ?? '')) ||
      false,
  };
  return r;
}

if (!fs.existsSync(path.join(prov, 'node_modules/@cap-js/mcp-server/index.js'))) {
  report.error = 'Provision directory missing; run provision.mjs first';
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  process.exit(2);
}

const common = [
  'run',
  '--rm',
  '--network=none',
  '-v',
  `${prov}:/prov:ro`,
  '-v',
  `${modelCache}:/root/.cds:ro`,
  '-w',
  '/prov',
  '-e',
  'CDS_MCP_OFFLINE=true',
  '-e',
  'CDS_MCP_GENERIC_EMBEDDINGS=true',
  '-e',
  'HOME=/root',
  'node:24-bookworm-slim',
];

run('startup_and_search', [
  ...common,
  'node',
  'node_modules/@cap-js/mcp-server/index.js',
  'search_docs',
  'CDS aspects mixins Node.js',
  '2',
]);

run('repeated_warm_query', [
  ...common,
  'node',
  'node_modules/@cap-js/mcp-server/index.js',
  'search_docs',
  'transactions cds.tx Node.js',
  '1',
]);

// Missing-cache: override HOME to empty writable tmp inside container (no model/embeddings).
run('missing_cache_failure', [
  'run',
  '--rm',
  '--network=none',
  '-v',
  `${prov}:/prov:ro`,
  '-w',
  '/prov',
  '-e',
  'CDS_MCP_OFFLINE=true',
  '-e',
  'HOME=/tmp/empty-home',
  'node:24-bookworm-slim',
  'bash',
  '-lc',
  'mkdir -p /tmp/empty-home && node node_modules/@cap-js/mcp-server/index.js search_docs "aspects" 1; echo EXIT:$?',
]);

report.claims.offlineExecutionSucceeded = Boolean(
  report.steps.startup_and_search?.relevant && report.steps.repeated_warm_query?.relevant,
);
report.claims.zeroOutboundConnectionAttemptsObserved = false; // not instrumented; containment only
report.summary = {
  overall: report.claims.offlineExecutionSucceeded ? 'VERIFIED_CONTAINED_OFFLINE' : 'PARTIAL',
  notes: [
    'Outbound blocked by Docker --network=none containment.',
    'Does not prove zero connection attempts without packet capture.',
    'Missing-cache case expected to fail without model/embeddings under offline flag.',
  ],
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exit(report.claims.offlineExecutionSucceeded ? 0 : 2);
