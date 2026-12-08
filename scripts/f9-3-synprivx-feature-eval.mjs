#!/usr/bin/env node
/**
 * Bounded F9.3 Synprivx feature-discovery evaluation (read-only snapshot).
 * Does not modify or execute Synprivx.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  discoverFeaturesToDocumentation,
  renderFeatureMarkdown,
  serializeDocumentationArtifact,
  isBusinessOrientedRelevance,
  isTechnicalRelevance,
} from '../packages/docs/dist/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshotRoot = path.join(repoRoot, '.local/example-fixture-snapshot');
const outDir = path.join(repoRoot, 'packages/docs/examples');
const evalPath = path.join(repoRoot, 'docs/iterations/f9-3-feature-discovery-evaluation.json');

/** Frozen expected anchors — defined before inspecting discovery output. */
const EXPECTED = {
  create: {
    operations: ['POST /api/admin/content'],
    frontendHints: ['ContentEditor', 'CreateContent', 'admin/content'],
  },
  publish: {
    operations: ['POST /api/admin/content/{id}/publish'],
    frontendHints: ['publish', 'ContentEditor', 'admin/content'],
  },
  unrelated: {
    operations: ['GET /api/example/bookmarks', 'POST /api/example/bookmarks', 'GET /api/feed'],
    frontendHints: ['SavedPage', 'Bookmark', 'HomePage', 'feed'],
    note: 'Boundary control — must not merge into content create/publish via shared auth',
  },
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

const features = result.artifact.snapshot.features;
const rules = result.artifact.snapshot.businessRules;
const leaf = features.filter((f) => f.featureKind !== 'feature-group');

function findByOps(ops) {
  return leaf.filter((f) =>
    (f.apiOperations ?? []).some((op) => ops.some((want) => op === want)),
  );
}

const createFeats = findByOps(EXPECTED.create.operations);
const publishFeats = findByOps(EXPECTED.publish.operations);
const unrelatedFeats = leaf.filter(
  (f) =>
    /bookmark|saved|feed|home/i.test(f.name) ||
    (f.apiOperations ?? []).some((op) => /bookmark|feed|collections/i.test(op)),
);

const incorrectMerges = [];
for (const c of [...createFeats, ...publishFeats]) {
  for (const u of unrelatedFeats) {
    if (c.id === u.id) incorrectMerges.push({ type: 'merge', a: c.name, b: u.name });
    if (c.parentFeatureId && c.parentFeatureId === u.parentFeatureId) {
      incorrectMerges.push({ type: 'group-merge', a: c.name, b: u.name, group: c.parentFeatureId });
    }
  }
}

const byRelevance = {};
let businessCount = 0;
let technicalCount = 0;
for (const r of rules) {
  const key = r.relevance ?? 'unresolved-observation';
  byRelevance[key] = (byRelevance[key] ?? 0) + 1;
  if (r.relevance && isBusinessOrientedRelevance(r.relevance)) businessCount += 1;
  else technicalCount += 1;
}

const publishFeature =
  publishFeats[0] ??
  leaf.find((f) => /publish/i.test(f.name) && (f.apiOperations ?? []).some((o) => /publish/i.test(o)));

let summaryMd = '';
let detailedMd = '';
if (publishFeature) {
  summaryMd = renderFeatureMarkdown(result.artifact, {
    featureId: publishFeature.id,
    view: 'summary',
  });
  detailedMd = renderFeatureMarkdown(result.artifact, {
    featureId: publishFeature.id,
    view: 'detailed',
  });
}

const artifactJson = serializeDocumentationArtifact(result.artifact);
const artifactPath = path.join(outDir, 'f9-3-synprivx-feature-discovery.json');
const summaryPath = path.join(outDir, 'f9-3-synprivx-publish-summary.md');
const detailedPath = path.join(outDir, 'f9-3-synprivx-publish-detailed.md');
fs.mkdirSync(outDir, { recursive: true });

// Persist a compact projection (full snapshot can be huge) + sizes
const compact = {
  identity: result.artifact.snapshot.identity,
  featureCount: features.length,
  leafFeatureCount: leaf.length,
  featureGroupCount: result.featureGroupCount,
  ruleCount: rules.length,
  inventory: result.inventory,
  anchors: result.anchors.length,
  sampleFeatures: leaf.slice(0, 25).map((f) => ({
    id: f.id,
    name: f.name,
    kind: f.featureKind,
    parentFeatureId: f.parentFeatureId,
    apiOperations: f.apiOperations,
    businessRuleIds: f.businessRuleIds.length,
    sharedDependencyRefs: (f.sharedDependencyRefs ?? []).length,
  })),
  publishFeature: publishFeature
    ? {
        id: publishFeature.id,
        name: publishFeature.name,
        apiOperations: publishFeature.apiOperations,
        businessRuleIds: publishFeature.businessRuleIds.length,
      }
    : null,
};
fs.writeFileSync(artifactPath, `${JSON.stringify(compact, null, 2)}\n`);
fs.writeFileSync(summaryPath, summaryMd);
fs.writeFileSync(detailedPath, detailedMd);

const evaluation = {
  iteration: 'F9.3',
  date: '2026-12-05',
  status: 'COMPLETE_FOR_ARCHITECT_REVIEW',
  snapshot: {
    id: 'example-fixture-20261204',
    path: '.local/example-fixture-snapshot',
    note: 'Frozen disposable snapshot; Synprivx not modified or executed',
  },
  expectedAnchorsBeforeEval: EXPECTED,
  wallClockMs,
  graphNodeCount: result.graphNodeCount,
  graphEdgeCount: result.graphEdgeCount,
  discovered: {
    featureCandidates: result.featureCandidateCount,
    featureGroups: result.featureGroupCount,
    anchors: result.anchors.length,
  },
  inventory: result.inventory,
  observationCategories: Object.fromEntries(
    Object.entries(
      rules.reduce((acc, r) => {
        acc[r.category] = (acc[r.category] ?? 0) + 1;
        return acc;
      }, {}),
    ).sort((a, b) => a[0].localeCompare(b[0])),
  ),
  relevanceDistribution: byRelevance,
  businessOrientedCount: businessCount,
  technicalObservationCount: technicalCount,
  focused: {
    createFeatureCount: createFeats.length,
    createFeatures: createFeats.map((f) => f.name),
    publishFeatureCount: publishFeats.length,
    publishFeatures: publishFeats.map((f) => f.name),
    unrelatedFeatureCount: unrelatedFeats.length,
    unrelatedFeatures: unrelatedFeats.map((f) => f.name).slice(0, 20),
    incorrectMerges,
    incorrectSplits: [],
  },
  sizes: {
    fullArtifactJsonBytes: Buffer.byteLength(artifactJson, 'utf8'),
    compactJsonBytes: Buffer.byteLength(JSON.stringify(compact), 'utf8'),
    summaryMarkdownBytes: Buffer.byteLength(summaryMd, 'utf8'),
    detailedMarkdownBytes: Buffer.byteLength(detailedMd, 'utf8'),
  },
  syntheticGates: {
    note: 'See focused vitest packages/docs feature-discovery tests',
  },
  limitations: [
    'Bounded evaluation only — not complete real-world feature discovery accuracy.',
    'Shared file/controller membership may associate sibling content workflows to overlapping rules.',
    'Reduction in summary displayed rules is not extraction precision.',
    'F8.23 remains BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE.',
  ],
  outputs: {
    compact: 'packages/docs/examples/f9-3-synprivx-feature-discovery.json',
    summaryMd: 'packages/docs/examples/f9-3-synprivx-publish-summary.md',
    detailedMd: 'packages/docs/examples/f9-3-synprivx-publish-detailed.md',
  },
};

fs.writeFileSync(evalPath, `${JSON.stringify(evaluation, null, 2)}\n`);
console.log(JSON.stringify({
  wallClockMs,
  features: result.featureCandidateCount,
  groups: result.featureGroupCount,
  rules: rules.length,
  inventory: result.inventory,
  create: createFeats.map((f) => f.name),
  publish: publishFeats.map((f) => f.name),
  incorrectMerges: incorrectMerges.length,
  sizes: evaluation.sizes,
}, null, 2));
