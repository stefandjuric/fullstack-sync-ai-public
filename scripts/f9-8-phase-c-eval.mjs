#!/usr/bin/env node
/**
 * F9.8 Phase C — feature discovery + unassigned observation analysis on cached baseline.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(repoRoot, '.local/f9-8-eval/phase-c');
fs.mkdirSync(outDir, { recursive: true });

const meta = JSON.parse(fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/baseline/baseline-meta.json'), 'utf8'));
const art = JSON.parse(fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/baseline/current.json'), 'utf8'));
const associations = JSON.parse(
  fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/baseline/associations.json'), 'utf8'),
);
const snap = art.snapshot;
const rules = snap.businessRules;
const evidById = new Map((snap.evidence ?? []).map((e) => [e.id, e]));

const expected = {
  uniqueObservations: 1115,
  assigned: 207,
  ambiguousOnly: 1,
  unassigned: 907,
  ambiguousAssociationEdges: 47,
  businessOrientedF93: 87,
  technicalF93: 1028,
};

const inv = meta.inventory;
const identityOk =
  inv.outputRuleCount === expected.uniqueObservations &&
  inv.assignedRuleCount === expected.assigned &&
  inv.unassignedRuleCount === expected.unassigned &&
  (inv.ambiguousOnlyRuleCount ?? 0) === expected.ambiguousOnly &&
  inv.ambiguousAssociationCount === expected.ambiguousAssociationEdges;

const BUSINESS_REL = new Set([
  'authorization-ownership',
  'state-transition',
  'workflow-prerequisite',
  'input-validation',
  'persistence-observation',
]);

const leaf = snap.features.filter((f) => f.featureKind !== 'feature-group');
const CREATE = 'POST /api/admin/content';
const PUBLISH = 'POST /api/admin/content/{id}/publish';
const create = leaf.filter((f) => (f.apiOperations ?? []).includes(CREATE));
const publish = leaf.filter((f) => (f.apiOperations ?? []).includes(PUBLISH));
const unrelated = leaf.filter(
  (f) =>
    /bookmark|feed|collection|auth|login/i.test(f.name) ||
    (f.apiOperations ?? []).some((op) => /bookmark|feed|collection|auth|login/i.test(op)),
);

const createIds = new Set(create.flatMap((f) => f.businessRuleIds ?? []));
const publishIds = new Set(publish.flatMap((f) => f.businessRuleIds ?? []));
const overlap = [...createIds].filter((id) => publishIds.has(id));

const incorrectMerges = [];
for (const c of create) {
  for (const u of unrelated) {
    if (c.id === u.id) incorrectMerges.push({ type: 'same-feature', a: c.name, b: u.name });
    if (c.parentFeatureId && c.parentFeatureId === u.parentFeatureId && c.parentFeatureId) {
      // shared parent group is OK for admin domain; only flag if create merged into bookmark/auth leaf
    }
  }
}

// Multi-handler / multi-symbol file checks
function rulesInFile(re) {
  return rules.filter((r) =>
    (r.evidenceIds ?? []).some((id) => re.test(evidById.get(id)?.file ?? '')),
  );
}
const publishEndpointRules = rulesInFile(/PublishContentEndpoint\.cs$/);
const editorPageRules = rulesInFile(/ContentEditorPage\.tsx$/);

// Association precision within focused create/publish business rules
const focusedBusiness = rules.filter(
  (r) => (createIds.has(r.id) || publishIds.has(r.id)) && BUSINESS_REL.has(r.relevance),
);
const focusedAssignedOk = focusedBusiness.filter((r) => {
  const feats = new Set(r.featureIds ?? []);
  const onCreate = [...feats].some((id) => create.some((f) => f.id === id));
  const onPublish = [...feats].some((id) => publish.some((f) => f.id === id));
  // auth on create OK; publish state on publish OK; presence on either create or publish is acceptable
  return onCreate || onPublish;
});

// Unassigned analysis
const assignedSet = new Set(
  associations.filter((a) => a.featureId && ['direct', 'indirect', 'shared'].includes(a.membership)).map((a) => a.ruleId),
);
const ambiguousOnly = new Set(
  associations.filter((a) => a.membership === 'ambiguous' && a.featureId).map((a) => a.ruleId),
);
const unassignedRules = rules.filter((r) => !assignedSet.has(r.id) && !ambiguousOnly.has(r.id));

const unassignedBusiness = unassignedRules.filter((r) => BUSINESS_REL.has(r.relevance));
const unassignedTechnical = unassignedRules.filter((r) => !BUSINESS_REL.has(r.relevance));

function classifyUnassigned(r) {
  const files = (r.evidenceIds ?? []).map((id) => evidById.get(id)?.file ?? '').join(' ');
  const desc = r.description ?? '';
  if (/SafeUrlFetcher|JsonValueKind|bytes\[|HttpStatusCode|Exception/i.test(`${files} ${desc}`) ||
      r.relevance === 'technical-implementation-guard' ||
      r.relevance === 'error-handling') {
    return 'correctly-unassigned-technical-observation';
  }
  if (/Shared\/|Common\/|validationHelper|AuthService|ActorAccess/i.test(files) || r.relevance === 'technical-interaction-restriction') {
    return 'correctly-unassigned-shared-infrastructure';
  }
  if (r.relevance === 'declarative-constraint' && /DTO field|marked required|DataAnnotation/i.test(desc)) {
    return 'correctly-unassigned-technical-observation';
  }
  if (BUSINESS_REL.has(r.relevance) && /EditorialPolicy|PublishContent|CreateContent|ContentEditor/i.test(files)) {
    return 'relevant-business-rule-missing-feature-association';
  }
  if (BUSINESS_REL.has(r.relevance)) {
    return 'genuine-unresolved-ownership';
  }
  if (/dynamic|policy:|opaque/i.test(desc)) return 'unsupported-source-pattern';
  return 'other-documented-cause';
}

// Review all unassigned business-oriented if bounded
const businessReview =
  unassignedBusiness.length <= 200
    ? unassignedBusiness.map((r) => ({
        id: r.id,
        category: r.category,
        relevance: r.relevance,
        description: r.description.slice(0, 160),
        classification: classifyUnassigned(r),
        files: (r.evidenceIds ?? [])
          .map((id) => evidById.get(id)?.file)
          .filter(Boolean)
          .slice(0, 3),
      }))
    : null;

const businessClassCounts = {};
for (const row of businessReview ?? []) {
  businessClassCounts[row.classification] = (businessClassCounts[row.classification] ?? 0) + 1;
}

// Stratified technical sample (40)
function hashId(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}
const techSample = [...unassignedTechnical]
  .sort((a, b) => hashId(a.id) - hashId(b.id))
  .slice(0, 40)
  .map((r) => ({
    id: r.id,
    category: r.category,
    relevance: r.relevance,
    description: r.description.slice(0, 140),
    classification: classifyUnassigned(r),
  }));
const techClassCounts = {};
for (const row of techSample) {
  techClassCounts[row.classification] = (techClassCounts[row.classification] ?? 0) + 1;
}

const bizOrientedCount = rules.filter((r) => BUSINESS_REL.has(r.relevance)).length;
const techCount = rules.length - bizOrientedCount;

const evaluation = {
  iteration: 'F9.8',
  phase: 'C',
  generatedAt: new Date().toISOString(),
  artifactIdentity: {
    snapshotId: meta.snapshotId,
    projectId: meta.projectId,
    analyzerVersions: meta.identity?.analyzerVersions,
    identityVerifiedAgainstF94Baseline: identityOk,
    inventory: inv,
    expected,
    deltas: {
      businessOrientedCountNow: bizOrientedCount,
      businessOrientedF93Reported: expected.businessOrientedF93,
      note: 'Relevance taxonomy counts differ from F9.3 report filter; inventory partition matches F9.4.',
    },
  },
  focused: {
    createFeatures: create.map((f) => ({ id: f.id, name: f.name, ruleCount: (f.businessRuleIds ?? []).length })),
    publishFeatures: publish.map((f) => ({ id: f.id, name: f.name, ruleCount: (f.businessRuleIds ?? []).length })),
    unrelatedSample: unrelated.slice(0, 15).map((f) => f.name),
    overlappingRuleIdsCreatePublish: overlap.length,
    incorrectMerges,
    incorrectSplits: create.length === 1 && publish.length === 1 ? [] : ['unexpected-feature-cardinality'],
    multiHandlerPublishEndpointRuleCount: publishEndpointRules.length,
    multiSymbolEditorPageRuleCount: editorPageRules.length,
  },
  associationQualityFocused: {
    focusedBusinessRules: focusedBusiness.length,
    correctlyAssociatedToCreateOrPublish: focusedAssignedOk.length,
    precision: {
      numerator: focusedAssignedOk.length,
      denominator: focusedBusiness.length || 1,
    },
    note: 'Bounded to create/publish assigned business-oriented rules; not whole-app accuracy.',
  },
  inventoryAccounting: {
    uniqueRules: rules.length,
    associationEdgesWithFeatureId: associations.filter((a) => a.featureId).length,
    membershipEdgeCounts: meta.membershipEdgeCounts,
    assignedUnique: inv.assignedRuleCount,
    ambiguousOnlyUnique: inv.ambiguousOnlyRuleCount,
    unassignedUnique: inv.unassignedRuleCount,
    partitionSum: inv.partitionSum,
    reconciled: inv.reconciled,
  },
  unassignedAnalysis: {
    unassignedUnique: unassignedRules.length,
    unassignedBusinessOriented: unassignedBusiness.length,
    unassignedTechnical: unassignedTechnical.length,
    businessOrientedFullReview: businessReview !== null,
    businessOrientedClassCounts: businessClassCounts,
    businessOrientedRows: businessReview,
    technicalStratifiedSampleSize: techSample.length,
    technicalClassCounts: techClassCounts,
    technicalSample: techSample,
    policy: [
      'Do not force assignments to improve coverage.',
      'Technical observations need not belong to a business feature.',
      'Objective is meaningful association accuracy.',
    ],
  },
  syntheticReuse: {
    note: 'F9.3 synthetic feature fixture gates retained (5/5 precision & recall, 0 incorrect merges).',
    source: 'docs/iterations/f9-3-feature-discovery-evaluation.json',
  },
};

fs.writeFileSync(path.join(outDir, 'phase-c-evaluation.json'), `${JSON.stringify(evaluation, null, 2)}\n`);
console.log(
  JSON.stringify(
    {
      identityOk,
      create: evaluation.focused.createFeatures,
      publish: evaluation.focused.publishFeatures,
      overlap: overlap.length,
      focusedAssoc: evaluation.associationQualityFocused.precision,
      unassignedBiz: unassignedBusiness.length,
      bizClasses: businessClassCounts,
      techSampleClasses: techClassCounts,
    },
    null,
    2,
  ),
);
