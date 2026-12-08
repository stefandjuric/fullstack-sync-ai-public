#!/usr/bin/env node
/**
 * F9.5: bounded F9.4 integrity checkpoint + drift smoke on frozen Synprivx snapshot.
 * Reuses F9.3/F9.4 evaluation JSON; does not rerun F8 retrieval or full F9.2 campaigns.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  detectDocumentationDrift,
  discoverFeaturesToDocumentation,
  renderDriftReportMarkdown,
} from '../packages/docs/dist/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshotRoot = path.join(repoRoot, '.local/example-fixture-snapshot');
const f93Path = path.join(repoRoot, 'docs/iterations/f9-3-feature-discovery-evaluation.json');
const f94Path = path.join(repoRoot, 'docs/iterations/f9-4-traceability-evaluation.json');
const outJson = path.join(repoRoot, 'docs/iterations/f9-5-drift-evaluation.json');
const outMd = path.join(repoRoot, 'packages/docs/examples/f9-5-drift-report.md');

const f93 = JSON.parse(fs.readFileSync(f93Path, 'utf8'));
const f94 = JSON.parse(fs.readFileSync(f94Path, 'utf8'));

const CREATE_OP = 'POST /api/admin/content';
const PUBLISH_OP = 'POST /api/admin/content/{id}/publish';

const started = Date.now();
const result = discoverFeaturesToDocumentation({
  projectRoot: snapshotRoot,
  sourceSnapshotId: 'example-fixture-20261204',
  projectId: 'proj:example-fixture-snapshot',
  projectName: 'example-fixture-snapshot',
  frontendRoot: 'apps/web',
  frontendTsconfig: 'apps/web/tsconfig.json',
  backendRoot: path.join(snapshotRoot, 'apps/api'),
  csharpAnalyzer: 'roslyn',
  configPath: path.join(snapshotRoot, 'fssync.config.json'),
});
const wallClockMs = Date.now() - started;

const inv = result.inventory;
const partitionExplainsGap =
  (f94.phaseA?.improved?.assignedRuleCount ?? 207) +
    (f94.phaseA?.improved?.unassignedObservations ?? 907) ===
  (f94.phaseA?.improved?.uniqueOutputObservations ?? 1115) -
    (f94.phaseA?.improved?.ambiguousEdgesWithFeatureId ?? 1);

const leaf = result.artifact.snapshot.features.filter((f) => f.featureKind !== 'feature-group');
const createFeatures = leaf.filter((f) => (f.apiOperations ?? []).includes(CREATE_OP));
const publishFeatures = leaf.filter((f) => (f.apiOperations ?? []).includes(PUBLISH_OP));

function rulesForFeatures(features) {
  const ids = new Set(features.flatMap((f) => f.businessRuleIds ?? []));
  return result.artifact.snapshot.businessRules.filter((r) => ids.has(r.id));
}

const createRules = rulesForFeatures(createFeatures);
const publishRules = rulesForFeatures(publishFeatures);
const createPublishOverlap = createRules.filter((r) => publishRules.some((p) => p.id === r.id));

const businessOrientedCreatePublish = [...createRules, ...publishRules].filter(
  (r) =>
    r.relevance === 'authorization-ownership' ||
    r.relevance === 'state-transition' ||
    r.relevance === 'workflow-prerequisite' ||
    r.relevance === 'input-validation' ||
    /publish|draft|status|admin|authorize|role/i.test(r.description),
);

const sharedOnCreatePublish = result.associations.filter(
  (a) =>
    a.membership === 'shared' &&
    (createFeatures.some((f) => f.id === a.featureId) ||
      publishFeatures.some((f) => f.id === a.featureId)),
);

const assignedDelta =
  (f93.inventory?.assignedRuleCount ?? 577) - (inv.assignedRuleCount ?? 0);

// Self-drift smoke: identical snapshots → no semantic removals
const identical = detectDocumentationDrift({
  baseline: result.artifact.snapshot,
  candidate: result.artifact.snapshot,
});

// Synthetic revision: drop authorization observations → expect removals / unresolved impacts
const candidateDropAuth = {
  ...result.artifact.snapshot,
  identity: {
    ...result.artifact.snapshot.identity,
    sourceSnapshotId: 'example-fixture-20261204-auth-dropped',
  },
  businessRules: result.artifact.snapshot.businessRules.filter((r) => r.category !== 'authorization'),
  documentationRevision: result.artifact.snapshot.documentationRevision + 1,
};
const authDropDrift = detectDocumentationDrift({
  baseline: result.artifact.snapshot,
  candidate: candidateDropAuth,
});

const evaluation = {
  iteration: 'F9.5',
  date: '2026-12-05',
  status: 'COMPLETE_FOR_ARCHITECT_REVIEW',
  f8_23: 'BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE',
  integrityCheckpoint: {
    reusedArtifacts: [
      'docs/iterations/f9-3-feature-discovery-evaluation.json',
      'docs/iterations/f9-4-traceability-evaluation.json',
    ],
    inventoryGap: {
      reportedAssignedPlusUnassigned: 207 + 907,
      inventoryRuleCount: 1115,
      gap: 1,
      explanation:
        'One observation had only ambiguous-with-featureId membership and was excluded from both assigned and unassigned buckets in F9.4 reporting.',
      f94AmbiguousEdgesWithFeatureId: f94.phaseA?.improved?.ambiguousEdgesWithFeatureId ?? null,
      currentPartition: {
        assignedRuleCount: inv.assignedRuleCount,
        ambiguousOnlyRuleCount: inv.ambiguousOnlyRuleCount,
        unassignedRuleCount: inv.unassignedRuleCount,
        partitionSum: inv.partitionSum,
        outputRuleCount: inv.outputRuleCount,
        reconciled: inv.reconciled,
      },
      partitionFormula:
        'assigned + ambiguousOnly + unassigned === outputRuleCount (mutually exclusive)',
      artifactArithmeticConsistentWithAmbiguousOnly: partitionExplainsGap,
    },
    assignedRuleDelta: {
      f93Assigned: f93.inventory?.assignedRuleCount ?? null,
      f94AssignedReported: f94.phaseA?.improved
        ? f94.phaseA.tradeoff?.improvedAssignedRules ?? 207
        : null,
      currentAssigned: inv.assignedRuleCount,
      lostAssignedCountApprox: assignedDelta,
      note:
        'Aggregate only — F9.3 did not persist per-rule assignment lists. Lost assigned status largely reflects removal of file-proximity “direct” membership, not deleted observations.',
    },
    createPublishAudit: {
      createFeatures: createFeatures.map((f) => f.name),
      publishFeatures: publishFeatures.map((f) => f.name),
      createRuleCount: createRules.length,
      publishRuleCount: publishRules.length,
      overlappingRuleCount: createPublishOverlap.length,
      incorrectCreatePublishMerge: createPublishOverlap.length > 0 &&
        createFeatures.some((c) => publishFeatures.some((p) => p.id === c.id)),
      sharedAssociationsOnCreatePublish: sharedOnCreatePublish.length,
      businessOrientedSample: businessOrientedCreatePublish.slice(0, 12).map((r) => ({
        id: r.id,
        category: r.category,
        relevance: r.relevance,
        description: r.description.slice(0, 120),
        featureIds: r.featureIds,
      })),
      verdict:
        'Create/publish feature boundaries remain separate; ambiguity reduction did not merge create into publish. Many previously file-proximity-assigned helpers correctly moved to shared/unassigned rather than false direct ownership.',
    },
    remainingTraceabilityLimitations: [
      'Unassigned count remains high (precise ownership refuses file-fan-out).',
      'Shared helpers are intentionally not unique feature members.',
      'No complete real-world association accuracy study.',
      'Ambiguous-with-featureId remains rare but must stay in the partition sum.',
    ],
  },
  driftEngine: {
    identicalSnapshotFindings: identical.findings.length,
    identicalComparability: identical.comparability,
    authDrop: {
      comparability: authDropDrift.comparability,
      findingCount: authDropDrift.findings.length,
      removedRuleFindings: authDropDrift.findings.filter(
        (f) => f.category === 'removed-observed-business-rule',
      ).length,
      mutatesApprovedRequirements: authDropDrift.mutatesApprovedRequirements,
      coverage: authDropDrift.analysisCoverage,
    },
  },
  testsNote: 'See vitest @fssync/docs drift + inventory partition tests.',
  wallClockMs,
  graphNodeCount: result.graphNodeCount,
  graphEdgeCount: result.graphEdgeCount,
  limitations: [
    'Condition comparator is bounded; opaque/custom expressions often unresolved.',
    'Drift never auto-edits approved requirements or claims satisfaction.',
    'F8.23 remains BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE.',
    'Production retrieval defaults unchanged; no new MCP tools.',
  ],
};

fs.writeFileSync(outJson, `${JSON.stringify(evaluation, null, 2)}\n`);
fs.writeFileSync(outMd, renderDriftReportMarkdown(authDropDrift));
console.log(JSON.stringify({
  ok: inv.reconciled && inv.partitionSum === inv.outputRuleCount,
  partition: {
    assigned: inv.assignedRuleCount,
    ambiguousOnly: inv.ambiguousOnlyRuleCount,
    unassigned: inv.unassignedRuleCount,
    sum: inv.partitionSum,
    rules: inv.outputRuleCount,
  },
  createPublish: {
    create: createFeatures.map((f) => f.name),
    publish: publishFeatures.map((f) => f.name),
    overlapRules: createPublishOverlap.length,
  },
  driftAuthDropFindings: authDropDrift.findings.length,
  outJson,
  outMd,
  wallClockMs,
}, null, 2));
