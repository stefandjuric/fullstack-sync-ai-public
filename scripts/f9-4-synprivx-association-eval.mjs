#!/usr/bin/env node
/**
 * F9.4 Phase A: compare association metrics on frozen Synprivx snapshot (read-only).
 * Baseline denominator for F9.3 "11896" = association edges with membership === 'ambiguous'.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverFeaturesToDocumentation } from '../packages/docs/dist/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshotRoot = path.join(repoRoot, '.local/example-fixture-snapshot');
const evalPath = path.join(repoRoot, 'docs/iterations/f9-4-traceability-evaluation.json');

const F93_BASELINE = {
  note: 'F9.3 reported ambiguousAssociationCount from inventory (association edges with membership=ambiguous)',
  uniqueInputObservations: 1115,
  ambiguousAssociationEdges: 11896,
  sharedAssociationEdges: 25,
  assignedRuleCount: 577,
  unassignedRuleCount: 538,
  associationEdgesWithFeatureId: 13019,
};

/** Frozen evaluation subset — defined before scoring improved strategy. */
const SUBSET = {
  createOp: 'POST /api/admin/content',
  publishOp: 'POST /api/admin/content/{id}/publish',
  unrelatedNameHints: [/bookmark/i, /feed/i, /collection/i],
};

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

const associations = result.associations;
const byMembership = {
  direct: associations.filter((a) => a.membership === 'direct').length,
  indirect: associations.filter((a) => a.membership === 'indirect').length,
  shared: associations.filter((a) => a.membership === 'shared').length,
  ambiguous: associations.filter((a) => a.membership === 'ambiguous').length,
  unassigned: associations.filter((a) => a.membership === 'unassigned').length,
};
const ambiguousWithFeatureId = associations.filter(
  (a) => a.membership === 'ambiguous' && a.featureId,
).length;
const ambiguousCollapsed = associations.filter(
  (a) => a.membership === 'ambiguous' && !a.featureId,
).length;
const observationsWithAmbiguous = new Set(
  associations.filter((a) => a.membership === 'ambiguous').map((a) => a.ruleId),
).size;

const leaf = result.artifact.snapshot.features.filter((f) => f.featureKind !== 'feature-group');
const create = leaf.filter((f) => (f.apiOperations ?? []).includes(SUBSET.createOp));
const publish = leaf.filter((f) => (f.apiOperations ?? []).includes(SUBSET.publishOp));
const unrelated = leaf.filter(
  (f) =>
    SUBSET.unrelatedNameHints.some((re) => re.test(f.name)) ||
    (f.apiOperations ?? []).some((op) => /bookmark|feed|collection/i.test(op)),
);

const incorrectMerges = [];
for (const c of [...create, ...publish]) {
  for (const u of unrelated) {
    if (c.id === u.id) incorrectMerges.push({ a: c.name, b: u.name });
    if (c.parentFeatureId && c.parentFeatureId === u.parentFeatureId) {
      incorrectMerges.push({ type: 'group', a: c.name, b: u.name });
    }
  }
}

const reduction =
  F93_BASELINE.ambiguousAssociationEdges === 0
    ? 0
    : (F93_BASELINE.ambiguousAssociationEdges - byMembership.ambiguous) /
      F93_BASELINE.ambiguousAssociationEdges;

const evaluation = {
  iteration: 'F9.4',
  date: '2026-12-05',
  status: 'COMPLETE_FOR_ARCHITECT_REVIEW',
  phaseA: {
    baseline: F93_BASELINE,
    baselineDenominatorDefinition:
      'ambiguousAssociationCount = number of RuleFeatureAssociation edges with membership === "ambiguous" (not unique rules). F9.3 reported 11896.',
    improved: {
      uniqueInputObservations: result.inventory.inputRuleCount,
      uniqueOutputObservations: result.inventory.outputRuleCount,
      inventoryReconciled: result.inventory.reconciled,
      membershipEdgeCounts: byMembership,
      ambiguousAssociationEdges: byMembership.ambiguous,
      ambiguousEdgesWithFeatureId: ambiguousWithFeatureId,
      ambiguousCollapsedFileFallbackRecords: ambiguousCollapsed,
      observationsWithAtLeastOneAmbiguousAssociation: observationsWithAmbiguous,
      directAssociations: byMembership.direct,
      indirectAssociations: byMembership.indirect,
      sharedAssociations: byMembership.shared,
      unassignedObservations: result.inventory.unassignedRuleCount,
      totalAssociationEdgesWithFeatureId: result.inventory.associationCount,
      totalAssociationRecords: associations.length,
    },
    ambiguousEdgeReduction: {
      baseline: F93_BASELINE.ambiguousAssociationEdges,
      improved: byMembership.ambiguous,
      absoluteReduction: F93_BASELINE.ambiguousAssociationEdges - byMembership.ambiguous,
      relativeReduction: Number(reduction.toFixed(4)),
      target: 0.8,
      targetMet: reduction >= 0.8,
    },
    focusedSubset: {
      expected: SUBSET,
      create: create.map((f) => f.name),
      publish: publish.map((f) => f.name),
      unrelatedSample: unrelated.map((f) => f.name).slice(0, 15),
      incorrectMerges,
    },
    remainingAmbiguityCauses: [
      'Genuine equal-rank multi-owner span overlaps',
      'Collapsed file-level fallback records (featureId null) — preserved ambiguity without fan-out',
      'Shared helpers still intentionally shared when symbol uniquely names infrastructure',
    ],
  },
  wallClockMs,
  graphNodeCount: result.graphNodeCount,
  graphEdgeCount: result.graphEdgeCount,
  featureCandidates: result.featureCandidateCount,
  featureGroups: result.featureGroupCount,
  limitations: [
    'Not a complete real-world association accuracy study.',
    'Lost relevant associations must be reviewed on the focused subset; see report.',
    'F8.23 remains BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE.',
  ],
};

fs.mkdirSync(path.dirname(evalPath), { recursive: true });
fs.writeFileSync(evalPath, `${JSON.stringify(evaluation, null, 2)}\n`);
console.log(
  JSON.stringify(
    {
      wallClockMs,
      baselineAmbiguous: F93_BASELINE.ambiguousAssociationEdges,
      improvedAmbiguous: byMembership.ambiguous,
      reduction: evaluation.phaseA.ambiguousEdgeReduction,
      inventory: result.inventory,
      create: create.map((f) => f.name),
      publish: publish.map((f) => f.name),
      incorrectMerges: incorrectMerges.length,
    },
    null,
    2,
  ),
);
