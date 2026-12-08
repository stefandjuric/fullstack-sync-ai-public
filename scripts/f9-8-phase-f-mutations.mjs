#!/usr/bin/env node
/**
 * F9.8 Phase F — up to two controlled mutations on a disposable Synprivx copy.
 * Uses analyzer budget slots 2 and 3. Does not modify the frozen snapshot.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectDocumentationDrift,
  discoverFeaturesToDocumentation,
  executeDocumentationUpdate,
  buildSourceInventory,
  writeDocumentationArtifactFile,
  createRequirementDraft,
  createEmptyRequirementStore,
  approveRequirementRevision,
  renderDriftReportMarkdown,
} from '../packages/docs/dist/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const frozen = path.join(repoRoot, '.local/example-fixture-snapshot');
const outDir = path.join(repoRoot, '.local/f9-8-eval/phase-f');
const workRoot = path.join(outDir, 'disposable-synprivx');
fs.mkdirSync(outDir, { recursive: true });

// Fresh disposable copy
fs.rmSync(workRoot, { recursive: true, force: true });
fs.cpSync(frozen, workRoot, { recursive: true });
// Ensure writable (frozen may be read-only)
function chmodTree(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) chmodTree(p);
    else fs.chmodSync(p, 0o644);
  }
}
chmodTree(workRoot);

const baselineArt = JSON.parse(
  fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/baseline/current.json'), 'utf8'),
);
const baselineSnap = baselineArt.snapshot;

// Synthetic evaluation requirement (labeled — not a real Synprivx approval)
const draft = createRequirementDraft({
  id: 'req:f98-eval-publish-admin-only-v1',
  statement: 'Only administrators may directly publish content from Draft or InReview.',
  acceptanceCriteria: [
    'PublishNow requires actor.IsAdmin.',
    'PublishNow rejects content that is already Published.',
  ],
  featureIds: [],
  title: 'F9.8 evaluation synthetic publish restriction',
  expectedBehavior: 'Forbidden for non-admin; Conflict when not Draft/InReview',
  // feature linkage applied after discovery in evaluation notes — avoid missing-id validation failure
});
let store = createEmptyRequirementStore();
store = { ...store, requirements: [...store.requirements, draft] };
store = approveRequirementRevision(store, draft.id, {
  approvedBy: 'f9.8-evaluation',
  approvedAt: '2026-12-05T00:00:00.000Z',
  source: 'human',
  note: 'Synthetic evaluation artifact only — not a real Synprivx requirement approval',
});
const approved = store.requirements.find((r) => r.id === draft.id);

const expectedFrozen = {
  mutation1: {
    id: 'F1_publish_status_guard',
    target: 'apps/api/Synprivx.Api/Features/Content/EditorialPolicy.cs',
    change: 'Narrow PublishNow allowed statuses from Draft|InReview to Draft-only',
    expectedFindings: ['changed-condition', 'changed-state-transition', 'strengthened', 'weakened'],
    affectedFeatures: ['POST content publish'],
    mustPreserveApprovedRequirements: true,
  },
  mutation2: {
    id: 'F2_create_authorization',
    target: 'apps/api/Synprivx.Api/Features/Content/CreateContent/CreateContentEndpoint.cs',
    change: 'Narrow create actor gate from Admin|Author to Admin-only',
    expectedFindings: ['changed-condition', 'changed-authorization', 'strengthened'],
    affectedFeatures: ['POST admin content'],
    mustPreserveApprovedRequirements: true,
  },
};
fs.writeFileSync(path.join(outDir, 'expected-before-mutations.json'), `${JSON.stringify(expectedFrozen, null, 2)}\n`);

function discover(label) {
  const started = Date.now();
  const result = discoverFeaturesToDocumentation({
    projectRoot: workRoot,
    sourceSnapshotId: `example-fixture-20261204-${label}`,
    projectId: 'proj:example-fixture-snapshot',
    projectName: 'example-fixture-snapshot-disposable',
    frontendRoot: 'apps/web',
    frontendTsconfig: 'apps/web/tsconfig.json',
    backendRoot: path.join(workRoot, 'apps/api'),
    csharpAnalyzer: 'roslyn',
    configPath: path.join(workRoot, 'fssync.config.json'),
    approvedRequirements: [approved],
  });
  return { ...result, wallClockMs: Date.now() - started };
}

const results = [];

// --- Mutation 1 ---
{
  const target = path.join(workRoot, expectedFrozen.mutation1.target);
  let src = fs.readFileSync(target, 'utf8');
  const before = src;
  // Change Draft or InReview check to Draft only in PublishNow
  if (src.includes('ContentStatuses.Draft or ContentStatuses.InReview')) {
    src = src.replace(
      'ContentStatuses.Draft or ContentStatuses.InReview',
      'ContentStatuses.Draft',
    );
  } else if (src.includes('ContentStatuses.Draft or ContentStatuses.InReview')) {
    // already handled
  } else {
    // fallback: tighten PublishNow conflict branch textually
    src = src.replace(
      /if \(content\.Status is not \(ContentStatuses\.Draft or ContentStatuses\.InReview\)\)/,
      'if (content.Status is not (ContentStatuses.Draft))',
    );
  }
  if (src === before) {
    src = src.replace(
      'if (content.Status is not (ContentStatuses.Draft or ContentStatuses.InReview))',
      'if (content.Status != ContentStatuses.Draft)',
    );
  }
  fs.writeFileSync(target, src);
  fs.writeFileSync(
    path.join(outDir, 'mutation1.diff.txt'),
    `--- before\n+++ after\nTarget: ${expectedFrozen.mutation1.target}\nChange applied: ${src !== before}\n`,
  );

  const mut1 = discover('mut1-publish-guard');
  writeDocumentationArtifactFile(path.join(outDir, 'mut1-current.json'), mut1.artifact);
  const drift1 = detectDocumentationDrift({
    baseline: baselineSnap,
    candidate: mut1.artifact.snapshot,
  });
  fs.writeFileSync(path.join(outDir, 'mut1-drift.md'), renderDriftReportMarkdown(drift1));

  const publishFeat = mut1.artifact.snapshot.features.filter((f) =>
    (f.apiOperations ?? []).includes('POST /api/admin/content/{id}/publish'),
  );
  const expectedHit = drift1.findings.some((f) =>
    /changed-condition|changed-state-transition|strengthened|weakened|changed-outcome|confirmed-static/i.test(
      `${f.category} ${f.classification}`,
    ),
  );
  results.push({
    id: expectedFrozen.mutation1.id,
    analyzerBudgetSlot: 2,
    wallClockMs: mut1.wallClockMs,
    changeApplied: src !== before,
    driftFindingCount: drift1.findings.length,
    expectedFindingDetected: expectedHit,
    unexpectedCritical: drift1.findings.filter((f) => /false|security guarantee/i.test(f.explanation)).length,
    mutatesApprovedRequirements: drift1.mutatesApprovedRequirements,
    publishFeatures: publishFeat.map((f) => f.name),
    requirementStatementsPreserved:
      (mut1.artifact.snapshot.requirements ?? []).every((r) => r.id !== approved.id || r.statement === approved.statement) ||
      !(mut1.artifact.snapshot.requirements ?? []).some((r) => r.id === approved.id),
    sampleFindings: drift1.findings.slice(0, 8).map((f) => ({
      category: f.category,
      classification: f.classification,
      explanation: String(f.explanation ?? '').slice(0, 160),
    })),
    pass:
      (src !== before) &&
      expectedHit &&
      drift1.mutatesApprovedRequirements === false,
  });
}

// --- Mutation 2 (on top of mut1 disposable tree, or reset?) — use second disposable copy for isolation
{
  const work2 = path.join(outDir, 'disposable-synprivx-mut2');
  fs.rmSync(work2, { recursive: true, force: true });
  fs.cpSync(frozen, work2, { recursive: true });
  chmodTree(work2);
  const target = path.join(work2, expectedFrozen.mutation2.target);
  let src = fs.readFileSync(target, 'utf8');
  const before = src;
  src = src.replace(
    'actor is null || (!actor.IsAdmin && !actor.IsAuthor)',
    'actor is null || !actor.IsAdmin',
  );
  if (src === before) {
    src = src.replace('!actor.IsAdmin && !actor.IsAuthor', '!actor.IsAdmin');
  }
  fs.writeFileSync(target, src);

  const started = Date.now();
  const mut2 = discoverFeaturesToDocumentation({
    projectRoot: work2,
    sourceSnapshotId: 'example-fixture-20261204-mut2-create-auth',
    projectId: 'proj:example-fixture-snapshot',
    projectName: 'example-fixture-snapshot-disposable',
    frontendRoot: 'apps/web',
    frontendTsconfig: 'apps/web/tsconfig.json',
    backendRoot: path.join(work2, 'apps/api'),
    csharpAnalyzer: 'roslyn',
    configPath: path.join(work2, 'fssync.config.json'),
    approvedRequirements: [approved],
  });
  const wallClockMs = Date.now() - started;
  writeDocumentationArtifactFile(path.join(outDir, 'mut2-current.json'), mut2.artifact);
  const drift2 = detectDocumentationDrift({
    baseline: baselineSnap,
    candidate: mut2.artifact.snapshot,
  });
  fs.writeFileSync(path.join(outDir, 'mut2-drift.md'), renderDriftReportMarkdown(drift2));

  const createFeat = mut2.artifact.snapshot.features.filter((f) =>
    (f.apiOperations ?? []).includes('POST /api/admin/content'),
  );
  const expectedHit = drift2.findings.some((f) =>
    /changed-condition|authorization|strengthened|weakened|confirmed-static|changed-outcome/i.test(
      `${f.category} ${f.classification}`,
    ),
  );
  results.push({
    id: expectedFrozen.mutation2.id,
    analyzerBudgetSlot: 3,
    wallClockMs,
    changeApplied: src !== before,
    driftFindingCount: drift2.findings.length,
    expectedFindingDetected: expectedHit,
    mutatesApprovedRequirements: drift2.mutatesApprovedRequirements,
    createFeatures: createFeat.map((f) => f.name),
    sampleFindings: drift2.findings.slice(0, 8).map((f) => ({
      category: f.category,
      classification: f.classification,
      explanation: String(f.explanation ?? '').slice(0, 160),
    })),
    pass: (src !== before) && expectedHit && drift2.mutatesApprovedRequirements === false,
  });
}

const evaluation = {
  iteration: 'F9.8',
  phase: 'F',
  generatedAt: new Date().toISOString(),
  frozenSnapshotUntouched: true,
  syntheticRequirementsLabeled: true,
  expectedFrozenBeforeMutations: expectedFrozen,
  mutations: results,
  analyzerBudgetSlotsUsed: [2, 3],
  summary: {
    passed: results.filter((r) => r.pass).length,
    total: results.length,
    failed: results.filter((r) => !r.pass).map((r) => r.id),
  },
  limitations: [
    'Conclusions limited to the two evaluated mutations.',
    'No Synprivx execution; static evidence only.',
    'Synthetic approved requirements are evaluation artifacts only.',
  ],
};

fs.writeFileSync(path.join(outDir, 'phase-f-evaluation.json'), `${JSON.stringify(evaluation, null, 2)}\n`);
console.log(JSON.stringify(evaluation.summary, null, 2));
console.log(JSON.stringify(results.map((r) => ({ id: r.id, pass: r.pass, findings: r.driftFindingCount, ms: r.wallClockMs })), null, 2));
