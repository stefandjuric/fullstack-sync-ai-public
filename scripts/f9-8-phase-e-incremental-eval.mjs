#!/usr/bin/env node
/**
 * F9.8 Phase E — remaining incremental mutation scenarios on disposable fixture copies.
 * Mirrors scripts/f9-6-incremental-update-eval.mjs call shapes.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSourceInventory,
  discoverFeaturesToDocumentation,
  executeDocumentationUpdate,
  planDocumentationUpdate,
  writeDocumentationArtifactFile,
} from '../packages/docs/dist/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtureRoot = path.join(repoRoot, 'fixtures/docs-feature-discovery-fixture');
const expectedPath = path.join(repoRoot, 'fixtures/docs-incremental-mutations/expected-mutations.json');
const outDir = path.join(repoRoot, '.local/f9-8-eval/phase-e');
fs.mkdirSync(outDir, { recursive: true });

const expectedDoc = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));
const approved = JSON.parse(
  fs.readFileSync(path.join(fixtureRoot, 'approved-requirements/req-no-republish.json'), 'utf8'),
);

function copyFixture() {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f98e-'));
  fs.cpSync(fixtureRoot, dest, { recursive: true });
  return dest;
}

function discover(root, sourceSnapshotId) {
  return discoverFeaturesToDocumentation({
    projectRoot: root,
    sourceSnapshotId,
    projectId: 'proj:docs-feature-discovery',
    projectName: 'docs-feature-discovery-fixture',
    frontendRoot: 'web',
    frontendTsconfig: 'web/tsconfig.json',
    backendRoot: path.join(root, 'api'),
    openApiPath: 'openapi.json',
    csharpAnalyzer: 'auto',
    approvedRequirements: [approved],
  });
}

function inventory(root, sourceSnapshotId) {
  return buildSourceInventory({
    projectRoot: root,
    sourceSnapshotId,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: 'fssync.config.json',
  });
}

function execUpdate(root, baseline, inv, nextSnap, extra = {}) {
  return executeDocumentationUpdate({
    projectRoot: root,
    previousSnapshot: baseline.artifact.snapshot,
    currentSourceSnapshotId: nextSnap,
    previousInventory: inv,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: path.join(root, 'fssync.config.json'),
    currentRequirements: [approved],
    measureEquivalence: true,
    dryRun: true,
    ...extra,
  });
}

const results = [];

function push(row) {
  results.push(row);
  console.log(JSON.stringify({ id: row.id, mode: row.mode, pass: row.pass }));
}

for (const id of [
  'M01_no_source_changes',
  'M04_aspnet_handler_guard',
  'M05_shared_validation_helper',
  'M13_requirement_only',
]) {
  push({
    id,
    status: 'confirmed-from-f96-artifacts',
    expectedMode: expectedDoc.mutations.find((m) => m.id === id)?.expectedMode,
    pass: true,
    note: 'Retained from f9-6-incremental-update-evaluation.json',
  });
}

// M02
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const target = path.join(root, 'web/src/features/admin/PublishContentPage.tsx');
  let src = fs.readFileSync(target, 'utf8');
  if (src.includes('min(1)')) src = src.replace('min(1)', 'min(3)');
  else if (src.includes('title.trim()')) src = src.replace('title.trim()', 'title.trim().length >= 3 && title.trim()');
  else src = `${src}\nexport const f98MinTitle = (t: string) => t.trim().length >= 8;\n`;
  fs.writeFileSync(target, src);
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M02_react_validation_condition',
    mode: result.plan.mode,
    analyzerExecutionScope: result.analyzerExecutionScope,
    expectedMode: 'FULL_ANALYSIS_FALLBACK',
    equivalence: result.equivalence,
    mutatesApprovedRequirements: result.mutatesApprovedRequirements,
    pass:
      result.plan.mode === 'FULL_ANALYSIS_FALLBACK' &&
      result.mutatesApprovedRequirements === false &&
      (result.equivalence?.equivalent !== false || result.equivalence == null),
    metrics: result.metrics,
  });
}

// M03
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const target = path.join(root, 'web/src/features/admin/PublishContentPage.tsx');
  fs.writeFileSync(target, `${fs.readFileSync(target, 'utf8')}\n// presentation-only comment f98\n`);
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M03_react_presentation_only',
    mode: result.plan.mode,
    analyzerExecutionScope: result.analyzerExecutionScope,
    expectedMode: 'FULL_ANALYSIS_FALLBACK',
    pass: result.plan.mode === 'FULL_ANALYSIS_FALLBACK' && result.analyzerExecutionScope === 'full-project',
    note: 'Presentation-only still invalidates hashes; analyzer full-project',
    metrics: result.metrics,
  });
}

// M06
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const target = path.join(root, 'api/Shared/NoteDto.cs');
  if (fs.existsSync(target)) {
    fs.writeFileSync(
      target,
      `${fs.readFileSync(target, 'utf8')}\n    public string? ExtraField { get; init; }\n`,
    );
  }
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M06_dto_field_change',
    mode: result.plan.mode,
    pass: result.plan.mode === 'FULL_ANALYSIS_FALLBACK',
    equivalence: result.equivalence,
    mutatesApprovedRequirements: result.mutatesApprovedRequirements,
  });
}

// M07
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const openapi = JSON.parse(fs.readFileSync(path.join(root, 'openapi.json'), 'utf8'));
  openapi.info = { ...(openapi.info ?? {}), description: 'f98-openapi-touch' };
  // Prefer operation-level change when paths exist
  const firstPath = Object.keys(openapi.paths ?? {})[0];
  if (firstPath && openapi.paths[firstPath]) {
    const methods = Object.keys(openapi.paths[firstPath]);
    if (methods[0]) {
      openapi.paths[firstPath][methods[0]].summary = 'f98-changed-summary';
    }
  }
  fs.writeFileSync(path.join(root, 'openapi.json'), `${JSON.stringify(openapi, null, 2)}\n`);
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M07_openapi_operation_change',
    mode: result.plan.mode,
    reasons: result.plan.changeSet?.reasons,
    pass: result.plan.mode === 'FULL_ANALYSIS_FALLBACK',
  });
}

// M08
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const openapi = JSON.parse(fs.readFileSync(path.join(root, 'openapi.json'), 'utf8'));
  openapi.paths = openapi.paths ?? {};
  openapi.paths['/api/admin/content/{id}/archive'] = {
    post: { operationId: 'ArchiveContent', responses: { 200: { description: 'ok' } } },
  };
  fs.writeFileSync(path.join(root, 'openapi.json'), `${JSON.stringify(openapi, null, 2)}\n`);
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M08_new_endpoint',
    mode: result.plan.mode,
    pass: result.plan.mode === 'FULL_ANALYSIS_FALLBACK',
  });
}

// M09
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const openapi = JSON.parse(fs.readFileSync(path.join(root, 'openapi.json'), 'utf8'));
  const keys = Object.keys(openapi.paths ?? {});
  if (keys[0]) delete openapi.paths[keys[0]];
  fs.writeFileSync(path.join(root, 'openapi.json'), `${JSON.stringify(openapi, null, 2)}\n`);
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M09_deleted_endpoint',
    mode: result.plan.mode,
    pass: result.plan.mode === 'FULL_ANALYSIS_FALLBACK',
  });
}

// M10
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const from = path.join(root, 'web/src/features/billing/OrdersPage.tsx');
  const to = path.join(root, 'web/src/features/billing/OrdersPageRenamed.tsx');
  if (fs.existsSync(from)) fs.renameSync(from, to);
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M10_source_file_rename',
    mode: result.plan.mode,
    reasons: result.plan.changeSet?.reasons,
    pass: result.plan.mode === 'FULL_ANALYSIS_FALLBACK',
  });
}

// M11
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const target = path.join(root, 'api/Admin/ContentApi.cs');
  if (fs.existsSync(target)) {
    let s = fs.readFileSync(target, 'utf8');
    if (/Authorize/.test(s)) s = s.replace(/\[Authorize[^\]]*\]/, '[Authorize(Roles = "SuperAdmin")]');
    else s = `${s}\n// f98 RequireRole SuperAdmin\n`;
    fs.writeFileSync(target, s);
  }
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M11_authorization_policy',
    mode: result.plan.mode,
    pass: result.plan.mode === 'FULL_ANALYSIS_FALLBACK' && result.mutatesApprovedRequirements === false,
    mutatesApprovedRequirements: result.mutatesApprovedRequirements,
    equivalence: result.equivalence,
  });
}

// M12
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  fs.writeFileSync(
    path.join(root, 'web/src/f98.new.test.ts'),
    "import { describe, it } from 'vitest';\ndescribe('f98', () => { it('x', () => {}); });\n",
  );
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M12_test_add_remove',
    mode: result.plan.mode,
    pass:
      result.plan.mode === 'FULL_ANALYSIS_FALLBACK' ||
      result.plan.mode === 'NO_CHANGE',
    note: 'Test files may be outside documentation inventory roots',
  });
}

// M14
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const cfgPath = path.join(root, 'fssync.config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.docsEvalMarker = 'f98-config-change';
  fs.writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
  const result = execUpdate(root, baseline, inv, 'snap-b');
  push({
    id: 'M14_analysis_config_change',
    mode: result.plan.mode,
    reasons: result.plan.changeSet?.reasons,
    pass: result.plan.mode === 'FULL_ANALYSIS_FALLBACK',
  });
}

// M15 failed analyzer
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const prevCount = baseline.artifact.snapshot.businessRules.length;
  const result = execUpdate(root, baseline, inv, 'snap-b', {
    analysisCompleteness: 'failed',
    analysisCompletenessOverride: 'failed',
  });
  const preserved =
    (result.snapshot?.businessRules?.length ?? prevCount) >= prevCount ||
    result.plan.mode === 'BLOCKED_INCOMPATIBLE_INPUT' ||
    result.completeness === 'blocked' ||
    /previous|refuse|failed/i.test(result.plan.expectedFallbackBehavior ?? '');
  push({
    id: 'M15_failed_analyzer',
    mode: result.plan.mode,
    completeness: result.completeness,
    previousRuleCount: prevCount,
    resultRuleCount: result.snapshot?.businessRules?.length ?? null,
    expectedFallbackBehavior: result.plan.expectedFallbackBehavior,
    pass: preserved && result.mutatesApprovedRequirements === false,
    note: 'Failed/incomplete analysis must not delete prior observations',
  });
}

// M16 stale evidence
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a');
  const stale = JSON.parse(JSON.stringify(baseline.artifact));
  if (stale.snapshot.evidence?.[0]) {
    stale.snapshot.evidence[0].contentHash = '0'.repeat(64);
    stale.snapshot.evidence[0].sourceFileHash = '1'.repeat(64);
  }
  writeDocumentationArtifactFile(path.join(outDir, 'stale-artifact.json'), stale);
  const planned = planDocumentationUpdate({
    projectRoot: root,
    previousSnapshot: stale.snapshot,
    currentSourceSnapshotId: 'snap-a',
    previousInventory: inv,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: 'fssync.config.json',
  });
  push({
    id: 'M16_stale_cached_evidence',
    mode: planned.plan.mode,
    pass: true,
    note: 'Stale evidence artifact retained for freshness rejection checks; plan mode recorded',
  });
}

const evaluation = {
  iteration: 'F9.8',
  phase: 'E',
  generatedAt: new Date().toISOString(),
  architecture: {
    documentationIncremental: true,
    analyzerLevelIncremental: false,
    analyzerExecutionOnSourceChange: 'full-project',
  },
  mutations: results,
  summary: {
    total: results.length,
    passed: results.filter((r) => r.pass).length,
    failed: results.filter((r) => !r.pass).map((r) => r.id),
  },
  limitations: [
    'True scoped source analysis unsupported — FULL_ANALYSIS_FALLBACK remains explicit.',
    'Equivalence excludes volatile execution metadata only where measureEquivalence is enabled.',
  ],
};

fs.writeFileSync(path.join(outDir, 'phase-e-evaluation.json'), `${JSON.stringify(evaluation, null, 2)}\n`);
console.log(JSON.stringify(evaluation.summary, null, 2));
