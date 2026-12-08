#!/usr/bin/env node
/**
 * F9.8 — one reusable full-project Synprivx documentation baseline.
 * Counts as analyzer budget slot 1. Does not modify the frozen snapshot.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  discoverFeaturesToDocumentation,
  serializeDocumentationArtifact,
  writeDocumentationArtifactFile,
} from '../packages/docs/dist/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshotRoot = path.join(repoRoot, '.local/example-fixture-snapshot');
const outDir = path.join(repoRoot, '.local/f9-8-eval/baseline');
const metaPath = path.join(outDir, 'baseline-meta.json');

fs.mkdirSync(outDir, { recursive: true });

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

const artifactPath = path.join(outDir, 'current.json');
writeDocumentationArtifactFile(artifactPath, result.artifact);

const associationsPath = path.join(outDir, 'associations.json');
fs.writeFileSync(associationsPath, `${JSON.stringify(result.associations, null, 2)}\n`);

const inv = result.inventory;
const snap = result.artifact.snapshot;
const leaf = snap.features.filter((f) => f.featureKind !== 'feature-group');
const CREATE_OP = 'POST /api/admin/content';
const PUBLISH_OP = 'POST /api/admin/content/{id}/publish';
const create = leaf.filter((f) => (f.apiOperations ?? []).includes(CREATE_OP));
const publish = leaf.filter((f) => (f.apiOperations ?? []).includes(PUBLISH_OP));

const membership = {
  direct: result.associations.filter((a) => a.membership === 'direct').length,
  indirect: result.associations.filter((a) => a.membership === 'indirect').length,
  shared: result.associations.filter((a) => a.membership === 'shared').length,
  ambiguous: result.associations.filter((a) => a.membership === 'ambiguous').length,
  unassigned: result.associations.filter((a) => a.membership === 'unassigned').length,
};

const businessOriented = snap.businessRules.filter((r) =>
  [
    'authorization-ownership',
    'state-transition',
    'workflow-prerequisite',
    'input-validation',
    'persistence-observation',
  ].includes(r.relevance),
).length;

const meta = {
  generatedAt: new Date().toISOString(),
  wallClockMs,
  analyzerBudgetSlot: 1,
  snapshotId: 'example-fixture-20261204',
  projectId: 'proj:example-fixture-snapshot',
  artifactPath: path.relative(repoRoot, artifactPath),
  associationsPath: path.relative(repoRoot, associationsPath),
  serializedBytes: Buffer.byteLength(serializeDocumentationArtifact(result.artifact), 'utf8'),
  graphNodeCount: result.graph?.nodes?.length ?? null,
  inventory: inv,
  membershipEdgeCounts: membership,
  ruleCount: snap.businessRules.length,
  featureCount: snap.features.length,
  leafFeatureCount: leaf.length,
  businessOrientedCount: businessOriented,
  technicalObservationCount: snap.businessRules.length - businessOriented,
  createFeatures: create.map((f) => ({ id: f.id, name: f.name })),
  publishFeatures: publish.map((f) => ({ id: f.id, name: f.name })),
  identity: snap.identity,
  partitionCheck: {
    assigned: inv.assignedRuleCount,
    ambiguousOnly: inv.ambiguousOnlyRuleCount ?? null,
    unassigned: inv.unassignedRuleCount,
    output: inv.outputRuleCount,
    sum:
      (inv.assignedRuleCount ?? 0) +
      (inv.ambiguousOnlyRuleCount ?? 0) +
      (inv.unassignedRuleCount ?? 0),
  },
};

fs.writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
console.log(JSON.stringify({ ok: true, wallClockMs, metaPath: path.relative(repoRoot, metaPath), partition: meta.partitionCheck }, null, 2));
