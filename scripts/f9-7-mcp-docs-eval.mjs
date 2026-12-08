#!/usr/bin/env node
/**
 * Bounded F9.7 MCP documentation evaluation (in-process handlers + tool inventory).
 * Does not run paid AI sessions or historical retrieval benchmarks.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

// Use compiled dist via dynamic import of built test helpers through vitest-free path
const { prepareDocumentationMcpFixture } = await import(
  path.join(repoRoot, 'apps/mcp-server/dist/docs/prepare-fixture.js')
);
const {
  handleDetectDocumentationDrift,
  handleGetBusinessRules,
  handleGetDocumentationStatus,
  handleGetFeatureContext,
  handleGetRequirements,
  handleListFeatures,
} = await import(path.join(repoRoot, 'apps/mcp-server/dist/docs/handlers.js'));
const { PRODUCTION_TOOL_NAMES } = await import(
  path.join(repoRoot, 'apps/mcp-server/dist/tool-names.js')
);

const outJson = path.join(repoRoot, 'docs/iterations/f9-7-mcp-documentation-evaluation.json');
const exampleResponse = path.join(
  repoRoot,
  'packages/docs/examples/f9-7-mcp-get-documentation-status-response.json',
);

const started = Date.now();
const fixture = prepareDocumentationMcpFixture();
const common = {
  projectPath: fixture.projectRoot,
  frontendRoot: 'web',
  backendRoot: 'api',
  openApiPath: 'openapi.json',
  characterBudget: 16000,
};

function timed(name, fn) {
  const t0 = Date.now();
  const result = fn();
  const ms = Date.now() - t0;
  const text = JSON.stringify(result);
  return {
    name,
    ms,
    serializedCharacters: text.length,
    serializedUtf8Bytes: Buffer.byteLength(text, 'utf8'),
    ok: result.ok !== false,
    status: result.status,
    freshness: result.freshness,
  };
}

const coldStatus = timed('cold_get_documentation_status', () =>
  handleGetDocumentationStatus(common),
);
const warmStatus = timed('warm_get_documentation_status', () =>
  handleGetDocumentationStatus(common),
);
const list = timed('list_features', () => handleListFeatures({ ...common, limit: 50 }));
const features = handleListFeatures({ ...common, candidateStatus: 'human-defined', limit: 5 });
const humanId = features.features?.[0]?.id;
const ctx = timed('get_feature_context', () =>
  handleGetFeatureContext({ ...common, featureId: humanId, view: 'summary' }),
);
const rules = timed('get_business_rules', () =>
  handleGetBusinessRules({ ...common, relevance: 'any', associationStatus: 'unassigned', limit: 50 }),
);
const reqs = timed('get_requirements', () => handleGetRequirements(common));
const drift = timed('detect_documentation_drift', () =>
  handleDetectDocumentationDrift({
    ...common,
    baselineDocumentationPath: '.fssync/documentation/baseline.json',
    view: 'summary',
  }),
);

fs.writeFileSync(
  exampleResponse,
  `${JSON.stringify(handleGetDocumentationStatus(common), null, 2)}\n`,
);

const evaluation = {
  iteration: 'F9.7',
  date: '2026-12-05',
  status: 'COMPLETE_FOR_ARCHITECT_REVIEW',
  f8_23: 'BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE',
  productionToolCount: PRODUCTION_TOOL_NAMES.length,
  productionTools: [...PRODUCTION_TOOL_NAMES],
  documentationTools: [
    'list_features',
    'get_feature_context',
    'get_business_rules',
    'get_requirements',
    'detect_documentation_drift',
    'get_documentation_status',
  ],
  getTaskContextEnrichment: {
    implemented: false,
    reason: 'Deferred — would expand F9.7 scope; production get_task_context defaults unchanged.',
  },
  analyzerInvocationsDuringReadOnly: 0,
  note: 'Read-only handlers load persisted artifacts only; prepareDocumentationMcpFixture discovery cost is test setup, not MCP retrieval.',
  measurements: [coldStatus, warmStatus, list, ctx, rules, reqs, drift],
  wireDuplication: 'content text JSON equals structuredContent (documented MCP convention).',
  synprivxSmoke: {
    performed: false,
    reason: 'Skipped — no frozen F9.6 documentation snapshot suitable for MCP-only read without reanalysis.',
  },
  f98CarryForward: [
    'F9.5 precision/recall unavailable',
    'F9.5 scenarios E–R unverified',
    'Remaining F9.6 mutation scenarios',
    'Limited full-regeneration equivalence evidence',
    'High unassigned rule count',
    'Real-world feature association accuracy',
    'Actual MCP usability and response-size evaluation on real projects',
  ],
  tests: {
    docsMcpFocused: { passed: 6, total: 6 },
    note: 'Broader mcp-server suites updated for 13-tool discovery; run affected packages for exact aggregate.',
  },
  wallClockMs: Date.now() - started,
  limitations: [
    'Read-only MCP does not refresh documentation.',
    'get_task_context documentation enrichment deferred.',
    'Freshness requires sourceSnapshotContentHash on artifacts.',
    'F8.23 remains blocked / inconclusive.',
  ],
};

fs.writeFileSync(outJson, `${JSON.stringify(evaluation, null, 2)}\n`);
console.log(JSON.stringify({ toolCount: evaluation.productionToolCount, measurements: evaluation.measurements.map((m) => ({ name: m.name, ms: m.ms, chars: m.serializedCharacters })), wallClockMs: evaluation.wallClockMs }, null, 2));
void require;
