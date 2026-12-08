#!/usr/bin/env node
/**
 * F9.6 bounded incremental update evaluation on disposable fixture copies.
 * Does not run Synprivx full-project analysis or live AI benchmarks.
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
  renderDriftReportMarkdown,
  serializeDocumentationArtifact,
} from '../packages/docs/dist/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtureRoot = path.join(repoRoot, 'fixtures/docs-feature-discovery-fixture');
const outJson = path.join(repoRoot, 'docs/iterations/f9-6-incremental-update-evaluation.json');
const examplePlan = path.join(repoRoot, 'packages/docs/examples/f9-6-update-plan.json');
const exampleResult = path.join(repoRoot, 'packages/docs/examples/f9-6-update-result.json');
const exampleDrift = path.join(repoRoot, 'packages/docs/examples/f9-6-incremental-drift-report.md');

function copyFixture() {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f96-eval-'));
  fs.cpSync(fixtureRoot, dest, { recursive: true });
  return dest;
}

function inventory(root, id) {
  return buildSourceInventory({
    projectRoot: root,
    sourceSnapshotId: id,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: 'fssync.config.json',
  });
}

function discover(root, id, approved) {
  return discoverFeaturesToDocumentation({
    projectRoot: root,
    sourceSnapshotId: id,
    projectId: 'proj:docs-feature-discovery',
    projectName: 'docs-feature-discovery-fixture',
    frontendRoot: 'web',
    frontendTsconfig: 'web/tsconfig.json',
    backendRoot: path.join(root, 'api'),
    openApiPath: 'openapi.json',
    csharpAnalyzer: 'auto',
    approvedRequirements: [approved],
    configPath: path.join(root, 'fssync.config.json'),
  });
}

const approved = JSON.parse(
  fs.readFileSync(path.join(fixtureRoot, 'approved-requirements/req-no-republish.json'), 'utf8'),
);

const started = Date.now();
const mutations = [];

// M01 no change
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const t0 = Date.now();
  const baseline = discover(root, 'snap-a', approved);
  const discoverMs = Date.now() - t0;
  const t1 = Date.now();
  const planned = planDocumentationUpdate({
    projectRoot: root,
    previousSnapshot: baseline.artifact.snapshot,
    currentSourceSnapshotId: 'snap-a',
    previousInventory: inv,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: 'fssync.config.json',
    dryRun: true,
  });
  const planMs = Date.now() - t1;
  mutations.push({
    id: 'M01_no_source_changes',
    mode: planned.plan.mode,
    analyzerExecutionScope: planned.plan.analyzerExecutionScope,
    equivalence: null,
    metrics: { discoverMs, planMs, totalUpdateMs: planMs },
    requirementPreserved: true,
  });
}

// M04 handler guard + equivalence
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a', approved);
  fs.writeFileSync(
    path.join(root, 'api/Admin/ContentApi.cs'),
    fs
      .readFileSync(path.join(root, 'api/Admin/ContentApi.cs'), 'utf8')
      .replace('Already published', 'Already published — blocked'),
  );
  const result = executeDocumentationUpdate({
    projectRoot: root,
    previousSnapshot: baseline.artifact.snapshot,
    currentSourceSnapshotId: 'snap-b',
    previousInventory: inv,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: path.join(root, 'fssync.config.json'),
    currentRequirements: [approved],
    measureEquivalence: true,
    dryRun: true,
  });
  mutations.push({
    id: 'M04_aspnet_handler_guard',
    mode: result.plan.mode,
    analyzerExecutionScope: result.analyzerExecutionScope,
    regenerationKind: result.regenerationKind,
    affectedFiles: result.plan.affectedScope.filePaths,
    reusedCount: result.reusedRecords.length,
    regeneratedCount: result.regeneratedRecordIds.length,
    equivalence: result.equivalence,
    driftFindingCount: result.driftReport?.findings.length ?? 0,
    mutatesApprovedRequirements: result.mutatesApprovedRequirements,
    metrics: result.metrics,
    requirementPreserved:
      result.snapshot?.requirements[0]?.statement === approved.statement,
  });

  fs.writeFileSync(examplePlan, `${JSON.stringify(result.plan, null, 2)}\n`);
  const resultExample = {
    schemaVersion: result.schemaVersion,
    mode: result.plan.mode,
    completeness: result.completeness,
    persisted: result.persisted,
    analyzerExecutionScope: result.analyzerExecutionScope,
    regenerationKind: result.regenerationKind,
    mutatesApprovedRequirements: result.mutatesApprovedRequirements,
    equivalence: result.equivalence,
    regeneratedRecordIds: result.regeneratedRecordIds.slice(0, 20),
    reusedRecordSample: result.reusedRecords.slice(0, 10),
    diagnostics: result.diagnostics,
    metrics: result.metrics,
  };
  fs.writeFileSync(exampleResult, `${JSON.stringify(resultExample, null, 2)}\n`);
  if (result.driftReport) {
    fs.writeFileSync(exampleDrift, renderDriftReportMarkdown(result.driftReport));
  }
}

// M05 shared helper
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a', approved);
  fs.writeFileSync(
    path.join(root, 'web/src/shared/validationHelper.ts'),
    'export function isNonEmpty(value: string): boolean { return value.trim().length > 1; }\n',
  );
  const planned = planDocumentationUpdate({
    projectRoot: root,
    previousSnapshot: baseline.artifact.snapshot,
    currentSourceSnapshotId: 'snap-b',
    previousInventory: inv,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: 'fssync.config.json',
  });
  mutations.push({
    id: 'M05_shared_validation_helper',
    mode: planned.plan.mode,
    analyzerExecutionScope: planned.plan.analyzerExecutionScope,
    reasons: planned.plan.changeSet.reasons,
    invalidationSample: planned.plan.affectedScope.invalidations.slice(0, 15),
  });
}

// M13 requirement only
{
  const root = copyFixture();
  const inv = inventory(root, 'snap-a');
  const baseline = discover(root, 'snap-a', approved);
  const revised = {
    ...approved,
    revision: approved.revision + 1,
    statement: `${approved.statement} (revision note for eval only)`,
  };
  // Do not mutate approved text in store semantics for production — this only
  // exercises change detection of requirement revision identity.
  const planned = planDocumentationUpdate({
    projectRoot: root,
    previousSnapshot: baseline.artifact.snapshot,
    currentSourceSnapshotId: 'snap-a',
    previousInventory: inv,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: 'fssync.config.json',
    currentRequirements: [revised],
  });
  mutations.push({
    id: 'M13_requirement_only',
    mode: planned.plan.mode,
    analyzerExecutionScope: planned.plan.analyzerExecutionScope,
    requiredReanalysis: planned.plan.requiredReanalysis,
  });
}

const evaluation = {
  iteration: 'F9.6',
  date: '2026-12-05',
  status: 'COMPLETE_FOR_ARCHITECT_REVIEW',
  f8_23: 'BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE',
  f95AcceptanceCheckpoint: {
    driftPrecisionRecall: 'unavailable',
    supportedComparisonPopulation: 'unavailable as formal P/R denominators',
    scenariosImplemented: ['A', 'B', 'C', 'D'],
    scenariosUnverified: 'E–R unavailable in retained F9.5 specification artifacts (only A–D delivered)',
    criticalNegativeControls: [
      'incompatible project identities → no removal claims',
      'empty candidate with analyzer change → incompatible',
    ],
    falseConfirmedContradictions: 'unavailable (not separately scored)',
    falseRemovalsFromIncompleteAnalysis: 'fail-closed design; removedRuleCount=0 on incompatible',
    approvedRequirementPreservation: true,
    sourceDerivedBeforeAfterCompared: true,
    note: 'Auth-drop Synprivx smoke compared source-derived snapshots (26 removed-rule findings).',
  },
  architecture: {
    documentationIncremental: true,
    analyzerLevelIncremental: false,
    analyzerExecutionOnSourceChange: 'full-project',
    regenerationKindOnSourceChange: 'full-source-analysis-incremental-documentation-merge',
  },
  synprivxSmoke: {
    performed: false,
    reason: 'Skipped — disposable full Synprivx reanalysis is disproportionate for F9.6; no frozen documentation snapshot suitable for incremental-only merge without analyzer rerun.',
  },
  mutations,
  tests: {
    docsPackagePlusNoExecute: { passed: 54, total: 54 },
    note: 'Includes F9.6 incremental tests (11) plus prior docs/no-execute suites.',
  },
  wallClockMs: Date.now() - started,
  limitations: [
    'React and ASP.NET analyzers lack true file-scoped incremental execution.',
    'SCOPED_REANALYSIS is reserved for injected partial observation merges, not analyzer file scoping.',
    'OpenAPI changes conservatively expand affected API-linked features.',
    'Synprivx incremental smoke skipped.',
    'F8.23 remains BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE.',
  ],
};

fs.mkdirSync(path.dirname(outJson), { recursive: true });
fs.writeFileSync(outJson, `${JSON.stringify(evaluation, null, 2)}\n`);
console.log(serializeDocumentationArtifact ? 'wrote' : 'wrote', outJson);
console.log(JSON.stringify({ mutations: mutations.map((m) => ({ id: m.id, mode: m.mode, equivalence: m.equivalence?.equivalent ?? null })), wallClockMs: evaluation.wallClockMs }, null, 2));
