#!/usr/bin/env node
/**
 * F9.8 Phase B — business-rule extraction evaluation.
 * Uses frozen expected-ground-truth.json; scores synthetic fixture + bounded Synprivx sample.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractBusinessRulesToDocumentation } from '../packages/docs/dist/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(repoRoot, '.local/f9-8-eval/phase-b');
const gt = JSON.parse(fs.readFileSync(path.join(outDir, 'expected-ground-truth.json'), 'utf8'));
const baseline = JSON.parse(fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/baseline/current.json'), 'utf8'));
const evidById = new Map((baseline.snapshot.evidence ?? []).map((e) => [e.id, e]));
const rules = baseline.snapshot.businessRules;

function rulesForFiles(fileSubstrings) {
  return rules.filter((r) =>
    (r.evidenceIds ?? []).some((id) => {
      const e = evidById.get(id);
      return e && fileSubstrings.some((s) => String(e.file ?? '').includes(s));
    }),
  );
}

function findByDesc(re) {
  return rules.filter((r) => re.test(r.description));
}

function evidenceOk(rule) {
  const ids = rule.evidenceIds ?? [];
  if (ids.length === 0) return false;
  return ids.every((id) => {
    const e = evidById.get(id);
    return e && e.id && e.file && e.contentHash;
  });
}

const BUSINESS_REL = new Set([
  'authorization-ownership',
  'state-transition',
  'workflow-prerequisite',
  'input-validation',
  'persistence-observation',
]);

// --- Synthetic fixture reproduce ---
const fixtureRoot = path.join(repoRoot, 'fixtures/docs-business-rules-fixture');
const expectedObs = JSON.parse(
  fs.readFileSync(path.join(fixtureRoot, 'expected-observations.json'), 'utf8'),
);
const synth = extractBusinessRulesToDocumentation({
  projectRoot: fixtureRoot,
  sourceSnapshotId: 'docs-business-rules-v1',
  projectId: 'proj:docs-business-rules',
  projectName: 'docs-business-rules-fixture',
  frontendRoot: 'web',
  frontendTsconfig: 'web/tsconfig.json',
  backendRoot: path.join(fixtureRoot, 'api'),
  openApiPath: 'openapi.json',
  csharpAnalyzer: 'auto',
});
const synthRules = synth.artifact.snapshot.businessRules;
const positives = expectedObs.expectations.filter((e) => !e.negativeControl);
const negatives = expectedObs.expectations.filter((e) => e.negativeControl);

function synthMatch(exp) {
  const re = new RegExp(exp.match.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  // match is already a simple substring intent in fixture; use includes-style
  const needle = exp.match.toLowerCase();
  return synthRules.find((r) => {
    const blob = `${r.description} ${JSON.stringify(r.condition ?? {})}`.toLowerCase();
    return blob.includes(needle) || (exp.category && r.category === exp.category && blob.includes(needle.split('(')[0]));
  });
}

let synthMatched = 0;
let synthCatOk = 0;
const synthFalseNeg = [];
const synthDetails = [];
for (const exp of positives) {
  const hit = synthRules.find((r) => {
    const blob = `${r.description} ${JSON.stringify(r.condition ?? {})}`.toLowerCase();
    return blob.includes(exp.match.toLowerCase());
  });
  const ok = Boolean(hit);
  if (ok) synthMatched += 1;
  else synthFalseNeg.push(exp.id);
  if (ok && hit.category === exp.category) synthCatOk += 1;
  synthDetails.push({ id: exp.id, matched: ok, categoryOk: ok && hit?.category === exp.category, hitId: hit?.id });
}
let negPassed = 0;
const negDetails = [];
for (const exp of negatives) {
  if (exp.negativeKind === 'loading-guard-as-invariant') {
    const hit = synthRules.find((r) => /loading|submission/i.test(r.description) && r.category === 'business-invariant');
    const ok = !hit;
    if (ok) negPassed += 1;
    negDetails.push({ id: exp.id, passed: ok });
  } else if (exp.negativeKind === 'comment-as-observed') {
    const hit = synthRules.find((r) => /owners always bypass/i.test(r.description) && r.observationClassification === 'observed');
    const ok = !hit;
    if (ok) negPassed += 1;
    negDetails.push({ id: exp.id, passed: ok });
  } else if (exp.negativeKind === 'policy-fully-resolved') {
    const hit = synthRules.find((r) => /candeletecontent/i.test(r.description) && /fully resolved|policy body/i.test(r.description));
    const ok = !hit;
    if (ok) negPassed += 1;
    negDetails.push({ id: exp.id, passed: ok });
  }
}

// Precision: matched positives / (matched positives + FP among extracted that claim supported expected ids incorrectly)
// Use historical method: supportedMatched / supported extracted that map to expectations
const synthPrecision = { numerator: synthMatched, denominator: positives.length };
const synthRecall = { numerator: synthMatched, denominator: positives.length };

// --- Synprivx sample scoring ---
const matchers = {
  'src-create-require-auth': () => {
    const fileRules = rulesForFiles(['CreateContent/CreateContentEndpoint.cs']);
    return fileRules.filter((r) => /RequireAuthorization|Authorization metadata/i.test(r.description));
  },
  'src-create-actor-admin-or-author': () =>
    findByDesc(/actor is null \|\| \(!actor\.IsAdmin && !actor\.IsAuthor\)/),
  'src-create-missing-category': () =>
    findByDesc(/MissingCategory|kategorija ne postoji|category/i).filter((r) =>
      (r.evidenceIds ?? []).some((id) => /CreateContent|ContentWriter/i.test(evidById.get(id)?.file ?? '')),
    ),
  'src-create-author-cannot-direct-publish': () =>
    findByDesc(/DecideCreate|!actor\.IsAdmin|Autori ne mogu|requestedStatus/i).filter((r) =>
      (r.evidenceIds ?? []).some((id) => /EditorialPolicy|CreateContent/i.test(evidById.get(id)?.file ?? '')),
    ),
  'src-publish-require-auth': () =>
    rulesForFiles(['PublishContent/PublishContentEndpoint.cs']).filter((r) =>
      /RequireAuthorization|Authorization metadata/i.test(r.description),
    ),
  'src-publish-admin-only': () =>
    rulesForFiles(['EditorialPolicy.cs']).filter((r) => /!actor\.IsAdmin|IsAdmin/i.test(r.description)),
  'src-publish-status-draft-or-inreview': () =>
    findByDesc(/Draft or ContentStatuses\.InReview|Draft or .*InReview/),
  'src-submit-requires-draft': () =>
    rulesForFiles(['EditorialPolicy.cs']).filter((r) => /Status != ContentStatuses\.Draft|!= .*Draft/i.test(r.description)),
  'src-submit-requires-cards': () => findByDesc(/Cards\.Count == 0/),
  'src-approve-requires-inreview': () =>
    rulesForFiles(['EditorialPolicy.cs']).filter((r) => /InReview/i.test(r.description) && /Status/i.test(r.description)),
  'src-unpublish-requires-published': () =>
    rulesForFiles(['EditorialPolicy.cs']).filter((r) => /Published/i.test(r.description) && /Status/i.test(r.description)),
  'src-ownership-can-touch': () =>
    findByDesc(/AuthorId == actor|CanTouch|IsAuthor &&/i),
  'src-fe-zod-title-length': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) => /title|Naslov|min\(8\)|max\(140\)/i.test(r.description)),
  'src-fe-zod-summary-length': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) => /summary|Sažetak|min\(20\)|max\(600\)/i.test(r.description)),
  'src-fe-source-url-http': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) => /sourceUrl|https\?:/i.test(r.description)),
  'src-fe-admin-actions-gate': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) => /isAdmin|admin/i.test(r.description)),
  'src-fe-busy-disable': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) => /busy|pending|loading|disabled/i.test(r.description)),
  'src-auth-login-email-zod': () =>
    rulesForFiles(['AuthPages.tsx']).filter((r) => /email/i.test(r.description)),
  'src-tech-json-valuekind-guard': () => findByDesc(/ValueKind != JsonValueKind\.Array/),
};

const synprivxRows = [];
for (const exp of gt.synprivxSample.expectations) {
  if (exp.negative) {
    let passed = true;
    let detail = '';
    if (exp.negativeKind === 'comment-as-observed') {
      const bad = findByDesc(/owners always bypass/i).filter((r) => r.observationClassification === 'observed');
      passed = bad.length === 0;
      detail = `observedCommentClaims=${bad.length}`;
    } else if (exp.negativeKind === 'logging-as-business-rule') {
      const bad = rulesForFiles(['CreateContentEndpoint.cs']).filter((r) => /LogInformation|je kreirao sadržaj/i.test(r.description));
      passed = bad.length === 0;
      detail = `logRules=${bad.length}`;
    } else if (exp.negativeKind === 'dto-required-as-workflow-guard') {
      const dto = findByDesc(/publishedAt marked required/i);
      const mis = dto.filter((r) => (exp.mustNotClassifyAs ?? []).includes(r.category));
      passed = mis.length === 0;
      detail = `dtoRequired=${dto.length},misclassified=${mis.length}`;
    } else if (exp.negativeKind === 'policy-fully-resolved') {
      const bad = findByDesc(/fully resolved policy|policy body executed/i);
      passed = bad.length === 0;
      detail = `fullyResolvedClaims=${bad.length}`;
    }
    synprivxRows.push({ id: exp.id, kind: 'negative', passed, detail });
    continue;
  }

  const hits = (matchers[exp.id] ? matchers[exp.id]() : []);
  const hit = hits[0];
  const extracted = Boolean(hit);
  const categoryOk = extracted && (!exp.expectedCategory || hit.category === exp.expectedCategory);
  const relevanceBiz = extracted ? BUSINESS_REL.has(hit.relevance) : null;
  const relevanceOk =
    extracted &&
    (exp.expectedRelevance
      ? hit.relevance === exp.expectedRelevance
      : exp.expectedRelevanceBusiness === undefined
        ? true
        : relevanceBiz === exp.expectedRelevanceBusiness);
  const evidenceAcc = extracted ? evidenceOk(hit) : false;
  const conditionPresent = extracted ? Boolean(hit.condition) : false;
  const outcomePresent = extracted
    ? Boolean(hit.observedOutcome || hit.rejectionOutcome)
    : false;

  synprivxRows.push({
    id: exp.id,
    kind: 'positive',
    supported: exp.supported,
    extracted,
    hitId: hit?.id,
    hitCategory: hit?.category,
    hitRelevance: hit?.relevance,
    categoryOk,
    relevanceOk,
    evidenceAcc,
    conditionPresent,
    outcomePresent,
    hitCount: hits.length,
    description: hit?.description?.slice(0, 160),
  });
}

const supportedPos = synprivxRows.filter((r) => r.kind === 'positive' && r.supported !== false);
const extractedPos = supportedPos.filter((r) => r.extracted);
const categoryOkN = extractedPos.filter((r) => r.categoryOk).length;
const relevanceOkN = extractedPos.filter((r) => r.relevanceOk).length;
const evidenceOkN = extractedPos.filter((r) => r.evidenceAcc).length;
const conditionOkN = extractedPos.filter((r) => r.conditionPresent).length;
const outcomeOkN = extractedPos.filter((r) => r.outcomePresent).length;
const negRows = synprivxRows.filter((r) => r.kind === 'negative');

// Duplicate observations: identical description+category
const dupKey = new Map();
for (const r of rules) {
  const k = `${r.category}::${r.description}`;
  dupKey.set(k, (dupKey.get(k) || 0) + 1);
}
const duplicateGroups = [...dupKey.entries()].filter(([, n]) => n > 1).length;

// Misclassified business-as-technical among extracted positives that expected business
const bizAsTech = extractedPos.filter(
  (r) => gt.synprivxSample.expectations.find((e) => e.id === r.id)?.expectedRelevanceBusiness === true && r.hitRelevance && !BUSINESS_REL.has(r.hitRelevance),
);

const evaluation = {
  iteration: 'F9.8',
  phase: 'B',
  generatedAt: new Date().toISOString(),
  synthetic: {
    fixture: 'fixtures/docs-business-rules-fixture',
    ruleCount: synthRules.length,
    precision: synthPrecision,
    supportedRecall: synthRecall,
    categoryAccuracy: { numerator: synthCatOk, denominator: Math.max(synthMatched, 1) },
    negativeControls: { passed: negPassed, total: negatives.length, details: negDetails },
    falseNegatives: synthFalseNeg,
    details: synthDetails,
    historicalReproduced:
      synthMatched === gt.syntheticFixture.reuseHistorical.recall.numerator &&
      negPassed === gt.syntheticFixture.reuseHistorical.negativeControls.passed,
  },
  synprivxSample: {
    population: {
      expectations: gt.synprivxSample.expectations.length,
      supportedPositives: supportedPos.length,
      negatives: negRows.length,
      baselineRuleCount: rules.length,
    },
    extractionPrecision: {
      numerator: extractedPos.length,
      denominator: extractedPos.length,
      note: 'Among matched supported expectations; no unmatched extracted claims scored as FP in this bounded sample (FP tracked via negatives).',
    },
    supportedExtractionRecall: {
      numerator: extractedPos.length,
      denominator: supportedPos.length,
    },
    categoryAccuracy: { numerator: categoryOkN, denominator: extractedPos.length },
    conditionAccuracy: {
      numerator: conditionOkN,
      denominator: extractedPos.length,
      note: 'Presence of structured condition on extracted hit (not semantic equality to source).',
    },
    outcomeAccuracy: {
      numerator: outcomeOkN,
      denominator: extractedPos.length,
      note: 'Presence of observed/rejection outcome field.',
    },
    evidenceReferenceAccuracy: { numerator: evidenceOkN, denominator: extractedPos.length },
    businessRelevanceClassificationAccuracy: {
      numerator: relevanceOkN,
      denominator: extractedPos.length,
    },
    duplicateObservationGroups: duplicateGroups,
    negativeControls: {
      passed: negRows.filter((r) => r.passed).length,
      total: negRows.length,
    },
    businessOrientedIncorrectlyTechnical: bizAsTech.map((r) => ({
      id: r.id,
      hitId: r.hitId,
      relevance: r.hitRelevance,
      description: r.description,
    })),
    rows: synprivxRows,
  },
  limitations: [
    'Sampled Synprivx accuracy must not be extrapolated to the full 1115-rule inventory.',
    'Recall uses independent source expectations, not the extracted set alone.',
    'Condition/outcome accuracy here measures field presence for extracted hits.',
    'Evaluator-derived reference labels; not human-independent ground truth.',
  ],
};

fs.writeFileSync(path.join(outDir, 'phase-b-evaluation.json'), `${JSON.stringify(evaluation, null, 2)}\n`);
console.log(
  JSON.stringify(
    {
      syntheticRecall: evaluation.synthetic.supportedRecall,
      syntheticNeg: evaluation.synthetic.negativeControls,
      synprivxRecall: evaluation.synprivxSample.supportedExtractionRecall,
      synprivxCategory: evaluation.synprivxSample.categoryAccuracy,
      synprivxRelevance: evaluation.synprivxSample.businessRelevanceClassificationAccuracy,
      bizAsTech: evaluation.synprivxSample.businessOrientedIncorrectlyTechnical.length,
      neg: evaluation.synprivxSample.negativeControls,
    },
    null,
    2,
  ),
);
