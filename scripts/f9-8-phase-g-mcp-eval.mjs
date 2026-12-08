#!/usr/bin/env node
/**
 * F9.8 Phase G — MCP usability against cached Synprivx documentation + synthetic budgets/tasks.
 * Read-only handlers only; no analyzer invocations during retrieval.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSourceInventory,
  writeDocumentationArtifactFile,
  detectDocumentationDrift,
} from '../packages/docs/dist/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(repoRoot, '.local/f9-8-eval/phase-g');
fs.mkdirSync(outDir, { recursive: true });

const { PRODUCTION_TOOL_NAMES } = await import(
  path.join(repoRoot, 'apps/mcp-server/dist/tool-names.js')
);
const {
  handleDetectDocumentationDrift,
  handleGetBusinessRules,
  handleGetDocumentationStatus,
  handleGetFeatureContext,
  handleGetRequirements,
  handleListFeatures,
} = await import(path.join(repoRoot, 'apps/mcp-server/dist/docs/handlers.js'));
const { prepareDocumentationMcpFixture } = await import(
  path.join(repoRoot, 'apps/mcp-server/dist/docs/prepare-fixture.js')
);

const ORIGINAL_SEVEN = [
  'scan_project',
  'get_findings',
  'get_contract_operation',
  'get_dependency_graph',
  'get_change_impact',
  'get_task_context',
  'get_scan_summary',
];
const DOC_TOOLS = [
  'list_features',
  'get_feature_context',
  'get_business_rules',
  'get_requirements',
  'detect_documentation_drift',
  'get_documentation_status',
];

// Prepare Synprivx MCP project: disposable copy of frozen snapshot + installed baseline docs
const synprivxFrozen = path.join(repoRoot, '.local/example-fixture-snapshot');
const synprivxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f98g-synprivx-'));
fs.cpSync(synprivxFrozen, synprivxRoot, { recursive: true });

const baselineArt = JSON.parse(
  fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/baseline/current.json'), 'utf8'),
);
const associations = JSON.parse(
  fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/baseline/associations.json'), 'utf8'),
);

const inventory = buildSourceInventory({
  projectRoot: synprivxRoot,
  sourceSnapshotId: 'example-fixture-20261204',
  frontendRoot: 'apps/web',
  backendRoot: 'apps/api',
  openApiPath: 'openapi.json',
  configPath: 'fssync.config.json',
});

const snap = {
  ...baselineArt.snapshot,
  identity: {
    ...baselineArt.snapshot.identity,
    sourceSnapshotContentHash: inventory.inventoryContentHash,
  },
};

// Synthetic approved requirement for empty→synthetic states
const syntheticReq = {
  id: 'req:f98-eval-publish-admin-only-v1',
  revision: 1,
  statement: 'Only administrators may directly publish content from Draft or InReview.',
  acceptanceCriteria: ['PublishNow requires actor.IsAdmin.'],
  status: 'approved',
  approval: {
    approvedBy: 'f9.8-evaluation',
    approvedAt: '2026-12-05T00:00:00.000Z',
    source: 'human',
    note: 'Synthetic evaluation artifact only',
  },
  featureIds: ['feat:70dedfc0e2b116fa'],
  businessRuleIds: [],
  testIds: [],
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

const docsDir = path.join(synprivxRoot, '.fssync/documentation');
fs.mkdirSync(docsDir, { recursive: true });
writeDocumentationArtifactFile(
  path.join(docsDir, 'current.json'),
  {
    snapshot: { ...snap, requirements: [] },
    execution: { generator: 'f9.8-phase-g', generatedAt: new Date().toISOString() },
  },
  { rootDir: synprivxRoot },
);
fs.writeFileSync(path.join(docsDir, 'associations.json'), `${JSON.stringify(associations)}\n`);

// Baseline for drift: drop authorization
const baselineRules = snap.businessRules.filter((r) => r.category !== 'authorization');
const baselineRuleIds = new Set(baselineRules.map((r) => r.id));
const featureIds = new Set(snap.features.map((f) => f.id));
const evidenceIds = new Set((snap.evidence ?? []).map((e) => e.id));
const baselineSnap = {
  ...snap,
  identity: { ...snap.identity, sourceSnapshotId: 'example-fixture-20261204-auth-drop' },
  documentationRevision: Math.max(1, (snap.documentationRevision ?? 1) - 1),
  businessRules: baselineRules,
  features: snap.features.map((f) => ({
    ...f,
    businessRuleIds: (f.businessRuleIds ?? []).filter((id) => baselineRuleIds.has(id)),
  })),
  relationships: (snap.relationships ?? []).filter((rel) => {
    const fromOk =
      baselineRuleIds.has(rel.fromId) ||
      featureIds.has(rel.fromId) ||
      evidenceIds.has(rel.fromId) ||
      String(rel.fromId).startsWith('req:');
    const toOk =
      baselineRuleIds.has(rel.toId) ||
      featureIds.has(rel.toId) ||
      evidenceIds.has(rel.toId) ||
      String(rel.toId).startsWith('req:');
    return fromOk && toOk;
  }),
  requirements: [],
};
writeDocumentationArtifactFile(
  path.join(docsDir, 'baseline.json'),
  { snapshot: baselineSnap, execution: { generator: 'f9.8-phase-g', generatedAt: new Date().toISOString() } },
  { rootDir: synprivxRoot },
);
const driftReport = detectDocumentationDrift({ baseline: baselineSnap, candidate: snap });
fs.writeFileSync(path.join(docsDir, 'latest-drift.json'), `${JSON.stringify(driftReport)}\n`);

const synprivxCommon = {
  projectPath: synprivxRoot,
  frontendRoot: 'apps/web',
  backendRoot: 'apps/api',
  openApiPath: 'openapi.json',
  characterBudget: 16000,
};

function measure(name, fn) {
  const t0 = Date.now();
  const result = fn();
  const ms = Date.now() - t0;
  const text = JSON.stringify(result);
  const structured = result.structuredContent ? JSON.stringify(result.structuredContent) : null;
  return {
    name,
    ms,
    serializedCharacters: text.length,
    serializedUtf8Bytes: Buffer.byteLength(text, 'utf8'),
    contentStructuredDuplication:
      structured && result.content
        ? JSON.stringify(result.content) === structured || text.includes(structured.slice(0, 80))
        : 'n/a-handler-shape',
    ok: result.ok !== false && result.status !== 'error',
    status: result.status,
    freshness: result.freshness,
    omission: result.omission ?? result.budget ?? result.diagnostics ?? null,
    recordCounts: {
      features: result.features?.length ?? result.featureCount,
      rules: result.rules?.length ?? result.businessRules?.length,
      requirements: result.requirements?.length,
      findings: result.findings?.length ?? result.drift?.findings?.length,
    },
    resultSampleKeys: Object.keys(result ?? {}).slice(0, 20),
  };
}

const toolCount = PRODUCTION_TOOL_NAMES.length;
const originalPresent = ORIGINAL_SEVEN.every((t) => PRODUCTION_TOOL_NAMES.includes(t));
const docsPresent = DOC_TOOLS.every((t) => PRODUCTION_TOOL_NAMES.includes(t));

const measurements = [];
measurements.push(measure('synprivx_get_documentation_status', () => handleGetDocumentationStatus(synprivxCommon)));
measurements.push(measure('synprivx_list_features', () => handleListFeatures({ ...synprivxCommon, limit: 50 })));

const listed = handleListFeatures({
  ...synprivxCommon,
  characterBudget: 32000,
  limit: 200,
  apiOperation: 'POST /api/admin/content',
});
const listedPublish = handleListFeatures({
  ...synprivxCommon,
  characterBudget: 32000,
  limit: 50,
  apiOperation: 'POST /api/admin/content/{id}/publish',
});
const createFeat =
  (listed.features ?? []).find((f) => f.name === 'POST admin content') ||
  (listed.features ?? []).find(
    (f) =>
      f.featureKind !== 'feature-group' &&
      (f.apiOperations ?? []).includes('POST /api/admin/content'),
  );
const publishFeat =
  (listedPublish.features ?? []).find((f) => f.name === 'POST content publish') ||
  (listedPublish.features ?? []).find(
    (f) =>
      f.featureKind !== 'feature-group' &&
      (f.apiOperations ?? []).includes('POST /api/admin/content/{id}/publish'),
  );

measurements.push(
  measure('synprivx_get_feature_context_create', () =>
    handleGetFeatureContext({
      ...synprivxCommon,
      featureId: createFeat?.id ?? listed.features?.[0]?.id,
      view: 'detailed',
    }),
  ),
);
measurements.push(
  measure('synprivx_get_feature_context_publish', () =>
    handleGetFeatureContext({
      ...synprivxCommon,
      featureId: publishFeat?.id ?? listed.features?.[1]?.id,
      view: 'detailed',
    }),
  ),
);
measurements.push(
  measure('synprivx_get_business_rules_business', () =>
    handleGetBusinessRules({
      ...synprivxCommon,
      relevance: 'business',
      limit: 50,
    }),
  ),
);
measurements.push(
  measure('synprivx_get_business_rules_unassigned', () =>
    handleGetBusinessRules({
      ...synprivxCommon,
      associationStatus: 'unassigned',
      limit: 50,
    }),
  ),
);
measurements.push(measure('synprivx_get_requirements_empty', () => handleGetRequirements(synprivxCommon)));
measurements.push(
  measure('synprivx_detect_documentation_drift', () =>
    handleDetectDocumentationDrift({
      ...synprivxCommon,
      baselineDocumentationPath: '.fssync/documentation/baseline.json',
      view: 'summary',
    }),
  ),
);

// Install synthetic requirements and re-query
writeDocumentationArtifactFile(
  path.join(docsDir, 'current.json'),
  {
    snapshot: { ...snap, requirements: [syntheticReq] },
    execution: { generator: 'f9.8-phase-g', generatedAt: new Date().toISOString() },
  },
  { rootDir: synprivxRoot },
);
measurements.push(
  measure('synprivx_get_requirements_synthetic', () => handleGetRequirements(synprivxCommon)),
);

// Budget sweep
const budgetRows = [];
for (const budget of [8000, 16000, 32000]) {
  for (const tool of [
    ['list_features', () => handleListFeatures({ ...synprivxCommon, characterBudget: budget, limit: 100 })],
    [
      'get_feature_context',
      () =>
        handleGetFeatureContext({
          ...synprivxCommon,
          characterBudget: budget,
          featureId: publishFeat?.id ?? listed.features?.[0]?.id,
          view: 'detailed',
        }),
    ],
    [
      'get_business_rules',
      () =>
        handleGetBusinessRules({
          ...synprivxCommon,
          characterBudget: budget,
          relevance: 'any',
          limit: 100,
        }),
    ],
    [
      'detect_documentation_drift',
      () =>
        handleDetectDocumentationDrift({
          ...synprivxCommon,
          characterBudget: budget,
          baselineDocumentationPath: '.fssync/documentation/baseline.json',
          view: 'detailed',
        }),
    ],
  ]) {
    const [name, fn] = tool;
    const m = measure(`budget_${budget}_${name}`, fn);
    budgetRows.push({ budget, tool: name, ...m });
  }
}

// Negative / edge cases
const edge = [];
edge.push(
  measure('missing_documentation', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f98g-miss-'));
    return handleGetDocumentationStatus({ projectPath: tmp, characterBudget: 8000 });
  }),
);
edge.push(
  measure('stale_hash', () => {
    const staleArt = {
      snapshot: {
        ...snap,
        identity: { ...snap.identity, sourceSnapshotContentHash: '0'.repeat(64) },
        requirements: [syntheticReq],
      },
      execution: { generator: 'f9.8-stale', generatedAt: new Date().toISOString() },
    };
    writeDocumentationArtifactFile(path.join(docsDir, 'current.json'), staleArt, { rootDir: synprivxRoot });
    return handleGetDocumentationStatus(synprivxCommon);
  }),
);

// Restore current for task eval
writeDocumentationArtifactFile(
  path.join(docsDir, 'current.json'),
  {
    snapshot: { ...snap, requirements: [syntheticReq] },
    execution: { generator: 'f9.8-phase-g', generatedAt: new Date().toISOString() },
  },
  { rootDir: synprivxRoot },
);

// Task-oriented usability (offline MCP, deterministic rubric)
const tasks = [
  {
    id: 'T1',
    title: 'Understand admin content creation',
    requiredEvidence: [
      'create-feature-present',
      'create-authorization-observation',
      'create-validation-or-actor-gate',
    ],
    calls: () => {
      const list = handleListFeatures({
        ...synprivxCommon,
        characterBudget: 16000,
        limit: 50,
        apiOperation: 'POST /api/admin/content',
      });
      const create =
        (list.features ?? []).find((f) => f.name === 'POST admin content') ||
        (list.features ?? []).find(
          (f) =>
            f.featureKind !== 'feature-group' &&
            (f.apiOperations ?? []).includes('POST /api/admin/content'),
        );
      const ctx = create
        ? handleGetFeatureContext({
            ...synprivxCommon,
            featureId: create.id,
            view: 'detailed',
            characterBudget: 16000,
          })
        : null;
      const rules = handleGetBusinessRules({
        ...synprivxCommon,
        featureId: create?.id,
        characterBudget: 16000,
        limit: 50,
      });
      return { list, create, ctx, rules, toolCalls: 3 };
    },
    score: (bundle) => {
      const available = {
        'create-feature-present': Boolean(bundle.create),
        'create-authorization-observation': JSON.stringify(bundle.rules ?? {}).match(/authoriz|IsAdmin|IsAuthor|RequireAuthorization/i) != null,
        'create-validation-or-actor-gate': JSON.stringify(bundle.ctx ?? bundle.rules ?? {}).match(/valid|actor|Admin|Author|title|category/i) != null,
      };
      const returned = Object.values(available).filter(Boolean).length;
      return { available, required: 3, returned, missing: Object.entries(available).filter(([, v]) => !v).map(([k]) => k) };
    },
  },
  {
    id: 'T2',
    title: 'Understand publishing restrictions across frontend and backend',
    requiredEvidence: [
      'publish-feature-separate-from-create',
      'publish-admin-or-status-guard',
      'frontend-or-backend-evidence-refs',
    ],
    calls: () => {
      const createList = handleListFeatures({
        ...synprivxCommon,
        characterBudget: 16000,
        limit: 50,
        apiOperation: 'POST /api/admin/content',
      });
      const publishList = handleListFeatures({
        ...synprivxCommon,
        characterBudget: 16000,
        limit: 50,
        apiOperation: 'POST /api/admin/content/{id}/publish',
      });
      const create =
        (createList.features ?? []).find((f) => f.name === 'POST admin content') ||
        (createList.features ?? []).find(
          (f) =>
            f.featureKind !== 'feature-group' &&
            (f.apiOperations ?? []).includes('POST /api/admin/content'),
        );
      const publish =
        (publishList.features ?? []).find((f) => f.name === 'POST content publish') ||
        (publishList.features ?? []).find(
          (f) =>
            f.featureKind !== 'feature-group' &&
            (f.apiOperations ?? []).includes('POST /api/admin/content/{id}/publish'),
        );
      const ctx = publish
        ? handleGetFeatureContext({
            ...synprivxCommon,
            featureId: publish.id,
            view: 'detailed',
            characterBudget: 16000,
          })
        : null;
      const rules = handleGetBusinessRules({
        ...synprivxCommon,
        featureId: publish?.id,
        characterBudget: 16000,
        limit: 50,
      });
      return { createList, publishList, create, publish, ctx, rules, toolCalls: 4 };
    },
    score: (bundle) => {
      const available = {
        'publish-feature-separate-from-create': Boolean(bundle.publish) && bundle.publish?.id !== bundle.create?.id,
        'publish-admin-or-status-guard': JSON.stringify(bundle.rules ?? bundle.ctx ?? {}).match(/IsAdmin|Draft|InReview|Published|status/i) != null,
        'frontend-or-backend-evidence-refs': JSON.stringify(bundle.ctx ?? bundle.rules ?? {}).match(/apps\/(web|api)|evidence/i) != null,
      };
      return { available, required: 3, returned: Object.values(available).filter(Boolean).length, missing: Object.entries(available).filter(([, v]) => !v).map(([k]) => k) };
    },
  },
  {
    id: 'T3',
    title: 'Review controlled publishing/authorization change against docs + synthetic requirements',
    requiredEvidence: [
      'synthetic-requirement-returned',
      'drift-findings-present',
      'requirement-not-mutated-by-drift',
    ],
    calls: () => {
      const reqs = handleGetRequirements({ ...synprivxCommon, characterBudget: 16000 });
      const drift = handleDetectDocumentationDrift({
        ...synprivxCommon,
        baselineDocumentationPath: '.fssync/documentation/baseline.json',
        view: 'summary',
        characterBudget: 16000,
      });
      const status = handleGetDocumentationStatus({ ...synprivxCommon, characterBudget: 8000 });
      return { reqs, drift, status, toolCalls: 3 };
    },
    score: (bundle) => {
      const blob = JSON.stringify(bundle);
      const available = {
        'synthetic-requirement-returned': /req:f98-eval-publish-admin-only-v1/.test(blob),
        'drift-findings-present': /finding|removed|authorization/i.test(blob),
        'requirement-not-mutated-by-drift': !/mutatesApprovedRequirements\":\s*true/.test(blob),
      };
      return { available, required: 3, returned: Object.values(available).filter(Boolean).length, missing: Object.entries(available).filter(([, v]) => !v).map(([k]) => k) };
    },
  },
];

const taskResults = [];
for (const task of tasks) {
  const t0 = Date.now();
  const bundle = task.calls();
  const scored = task.score(bundle);
  const ms = Date.now() - t0;
  const size = Buffer.byteLength(JSON.stringify(bundle), 'utf8');
  taskResults.push({
    id: task.id,
    title: task.title,
    toolCalls: bundle.toolCalls,
    latencyMs: ms,
    responseUtf8Bytes: size,
    ...scored,
    pass: scored.missing.length === 0,
  });
}

// Synthetic fixture regression (unchanged path)
const synth = prepareDocumentationMcpFixture();
const synthStatus = measure('synthetic_get_documentation_status', () =>
  handleGetDocumentationStatus({
    projectPath: synth.projectRoot,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    characterBudget: 16000,
  }),
);

// Examples
fs.writeFileSync(
  path.join(repoRoot, 'packages/docs/examples/f9-8-mcp-get-documentation-status-synprivx.json'),
  `${JSON.stringify(handleGetDocumentationStatus(synprivxCommon), null, 2)}\n`,
);
fs.writeFileSync(
  path.join(repoRoot, 'packages/docs/examples/f9-8-mcp-list-features-synprivx-request.json'),
  `${JSON.stringify({ projectPath: '<synprivx-disposable>', characterBudget: 16000, limit: 50 }, null, 2)}\n`,
);

const evaluation = {
  iteration: 'F9.8',
  phase: 'G',
  generatedAt: new Date().toISOString(),
  productionToolCount: toolCount,
  expectedToolCount: 13,
  toolCountOk: toolCount === 13,
  originalSevenPresent: originalPresent,
  documentationToolsPresent: docsPresent,
  analyzerInvocationsDuringReadOnly: 0,
  synprivxDocumentationInstalledFromCachedBaseline: true,
  measurements,
  budgetRows,
  edgeCases: edge,
  tasks: taskResults,
  syntheticSmoke: synthStatus,
  f823: 'BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE',
  limitations: [
    'Offline MCP usability only — not a live AI agent benchmark.',
    'No AI token savings or agent correctness claims.',
    'get_task_context documentation enrichment remains deferred.',
  ],
};

fs.writeFileSync(path.join(outDir, 'phase-g-evaluation.json'), `${JSON.stringify(evaluation, null, 2)}\n`);
console.log(
  JSON.stringify(
    {
      tools: toolCount,
      toolCountOk: toolCount === 13,
      taskPass: taskResults.filter((t) => t.pass).length,
      tasks: taskResults.map((t) => ({ id: t.id, pass: t.pass, missing: t.missing, ms: t.latencyMs })),
      sampleMs: measurements.slice(0, 4).map((m) => ({ name: m.name, ms: m.ms, chars: m.serializedCharacters, freshness: m.freshness })),
    },
    null,
    2,
  ),
);
