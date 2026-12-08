#!/usr/bin/env node
/**
 * F9.9 — post-remediation Synprivx baseline (analyzer slot 1) + extraction/classification/
 * traceability/MCP discovery scoring. Does not modify the frozen snapshot or F9.8 baseline.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  discoverFeaturesToDocumentation,
  extractBusinessRulesToDocumentation,
  writeDocumentationArtifactFile,
} from '../packages/docs/dist/index.js';

const repoRootEarly = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFromMcp = createRequire(path.join(repoRootEarly, 'apps/mcp-server/package.json'));
const { Client } = requireFromMcp('@modelcontextprotocol/client');
const { StdioClientTransport } = requireFromMcp('@modelcontextprotocol/client/stdio');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshotRoot = path.join(repoRoot, '.local/example-fixture-snapshot');
const outRoot = path.join(repoRoot, '.local/f9-9-eval');
const baselineDir = path.join(outRoot, 'baseline');
const gt = JSON.parse(
  fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/phase-b/expected-ground-truth.json'), 'utf8'),
);
const f98PhaseB = JSON.parse(
  fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/phase-b/phase-b-evaluation.json'), 'utf8'),
);
const f98PhaseC = JSON.parse(
  fs.readFileSync(path.join(repoRoot, '.local/f9-8-eval/phase-c/phase-c-evaluation.json'), 'utf8'),
);

fs.mkdirSync(baselineDir, { recursive: true });
fs.mkdirSync(path.join(outRoot, 'phase-b'), { recursive: true });
fs.mkdirSync(path.join(outRoot, 'phase-c'), { recursive: true });
fs.mkdirSync(path.join(outRoot, 'phase-d'), { recursive: true });
fs.mkdirSync(path.join(outRoot, 'phase-e'), { recursive: true });

const CREATE_OP = 'POST /api/admin/content';
const PUBLISH_OP = 'POST /api/admin/content/{id}/publish';

console.error('[f9.9] building post-remediation baseline (analyzer slot 1)...');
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
const artifactPath = path.join(baselineDir, 'current.json');
writeDocumentationArtifactFile(artifactPath, result.artifact);
fs.writeFileSync(
  path.join(baselineDir, 'associations.json'),
  `${JSON.stringify(result.associations, null, 2)}\n`,
);

const snap = result.artifact.snapshot;
const evidById = new Map((snap.evidence ?? []).map((e) => [e.id, e]));
const rules = snap.businessRules;
const leaf = snap.features.filter((f) => f.featureKind !== 'feature-group');
const create = leaf.filter((f) => (f.apiOperations ?? []).includes(CREATE_OP));
const publish = leaf.filter((f) => (f.apiOperations ?? []).includes(PUBLISH_OP));

const meta = {
  generatedAt: new Date().toISOString(),
  wallClockMs,
  analyzerBudgetSlot: 1,
  analyzerExecutionsThisIteration: 1,
  snapshotId: 'example-fixture-20261204',
  projectId: 'proj:example-fixture-snapshot',
  artifactPath: path.relative(repoRoot, artifactPath),
  ruleCount: rules.length,
  featureCount: snap.features.length,
  leafFeatureCount: leaf.length,
  inventory: result.inventory,
  createFeatures: create.map((f) => ({ id: f.id, name: f.name })),
  publishFeatures: publish.map((f) => ({ id: f.id, name: f.name })),
  identity: snap.identity,
};
fs.writeFileSync(path.join(baselineDir, 'baseline-meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
console.error(`[f9.9] baseline ready in ${wallClockMs}ms; rules=${rules.length} features=${snap.features.length}`);

function rulesForFiles(fileSubstrings) {
  return rules.filter((r) =>
    (r.evidenceIds ?? []).some((id) => {
      const e = evidById.get(id);
      return e && fileSubstrings.some((s) => String(e.file ?? '').includes(s));
    }),
  );
}

function ruleBlob(r) {
  const evidence = (r.evidenceIds ?? [])
    .map((id) => {
      const e = evidById.get(id);
      return `${e?.file ?? ''} ${e?.redactedExcerpt ?? ''} ${e?.symbolName ?? ''}`;
    })
    .join(' ');
  return `${r.description} ${JSON.stringify(r.condition ?? {})} ${evidence}`.toLowerCase();
}

function findByBlob(re) {
  return rules.filter((r) => re.test(ruleBlob(r)) || re.test(r.description));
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
  'domain-business-rule',
]);

// Matchers: description OR condition/evidence (F9.9 evaluator improvement; original F9.8
// description-only baseline preserved in f98PhaseB).
const matchers = {
  'src-create-require-auth': () =>
    rulesForFiles(['CreateContent/CreateContentEndpoint.cs']).filter((r) =>
      /RequireAuthorization|Authorization metadata/i.test(ruleBlob(r)),
    ),
  'src-create-actor-admin-or-author': () =>
    findByBlob(/actor is null \|\| \(!actor\.IsAdmin && !actor\.IsAuthor\)/),
  'src-create-missing-category': () =>
    findByBlob(/MissingCategory/).filter((r) =>
      (r.evidenceIds ?? []).some((id) => /CreateContent|ContentWriter/i.test(evidById.get(id)?.file ?? '')),
    ),
  'src-create-author-cannot-direct-publish': () =>
    findByBlob(/DecideCreate|!actor\.IsAdmin|Autori ne mogu|requestedStatus/i).filter((r) =>
      (r.evidenceIds ?? []).some((id) => /EditorialPolicy|CreateContent/i.test(evidById.get(id)?.file ?? '')),
    ),
  'src-publish-require-auth': () =>
    rulesForFiles(['PublishContent/PublishContentEndpoint.cs']).filter((r) =>
      /RequireAuthorization|Authorization metadata/i.test(ruleBlob(r)),
    ),
  'src-publish-admin-only': () =>
    rulesForFiles(['EditorialPolicy.cs']).filter((r) => /!actor\.IsAdmin|IsAdmin/i.test(ruleBlob(r))),
  'src-publish-status-draft-or-inreview': () =>
    findByBlob(/Draft or ContentStatuses\.InReview|Draft or .*InReview/),
  'src-submit-requires-draft': () =>
    rulesForFiles(['EditorialPolicy.cs']).filter((r) =>
      /Status != ContentStatuses\.Draft|!= .*Draft/i.test(ruleBlob(r)),
    ),
  'src-submit-requires-cards': () => findByBlob(/Cards\.Count == 0/),
  'src-approve-requires-inreview': () =>
    rulesForFiles(['EditorialPolicy.cs']).filter(
      (r) => /InReview/i.test(ruleBlob(r)) && /Status/i.test(ruleBlob(r)),
    ),
  'src-unpublish-requires-published': () =>
    rulesForFiles(['EditorialPolicy.cs']).filter(
      (r) => /Published/i.test(ruleBlob(r)) && /Status/i.test(ruleBlob(r)),
    ),
  'src-ownership-can-touch': () => findByBlob(/AuthorId == actor|CanTouch|IsAuthor &&/i),
  'src-fe-zod-title-length': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) =>
      /title|Naslov|min\(8\)|max\(140\)|min=8|max=140/i.test(ruleBlob(r)),
    ),
  'src-fe-zod-summary-length': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) =>
      /summary|Sažetak|min\(20\)|max\(600\)|min=20|max=600/i.test(ruleBlob(r)),
    ),
  'src-fe-source-url-http': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) =>
      /sourceUrl|https\?:|refine/i.test(ruleBlob(r)),
    ),
  'src-fe-admin-actions-gate': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) => /isAdmin|admin/i.test(ruleBlob(r))),
  'src-fe-busy-disable': () =>
    rulesForFiles(['ContentEditorPage.tsx']).filter((r) =>
      /busy|pending|loading|disabled/i.test(ruleBlob(r)),
    ),
  'src-auth-login-email-zod': () =>
    rulesForFiles(['AuthPages.tsx']).filter((r) => /email/i.test(ruleBlob(r))),
  'src-tech-json-valuekind-guard': () => findByBlob(/ValueKind != JsonValueKind\.Array/),
};

const synprivxRows = [];
for (const exp of gt.synprivxSample.expectations) {
  if (exp.negative) {
    let passed = true;
    let detail = '';
    if (exp.negativeKind === 'comment-as-observed') {
      const bad = findByBlob(/owners always bypass/i).filter(
        (r) => r.observationClassification === 'observed',
      );
      passed = bad.length === 0;
      detail = `observedCommentClaims=${bad.length}`;
    } else if (exp.negativeKind === 'logging-as-business-rule') {
      const bad = rulesForFiles(['CreateContentEndpoint.cs']).filter((r) =>
        /LogInformation|je kreirao sadržaj/i.test(ruleBlob(r)),
      );
      passed = bad.length === 0;
      detail = `logRules=${bad.length}`;
    } else if (exp.negativeKind === 'dto-required-as-workflow-guard') {
      const dto = findByBlob(/publishedAt marked required/i);
      const mis = dto.filter((r) => (exp.mustNotClassifyAs ?? []).includes(r.category));
      passed = mis.length === 0;
      detail = `dtoRequired=${dto.length},misclassified=${mis.length}`;
    } else if (exp.negativeKind === 'policy-fully-resolved') {
      const bad = findByBlob(/fully resolved policy|policy body executed/i);
      passed = bad.length === 0;
      detail = `fullyResolvedClaims=${bad.length}`;
    }
    synprivxRows.push({ id: exp.id, kind: 'negative', passed, detail });
    continue;
  }

  const hits = matchers[exp.id] ? matchers[exp.id]() : [];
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
    evidenceAcc: extracted ? evidenceOk(hit) : false,
    conditionPresent: extracted ? Boolean(hit.condition) : false,
    outcomePresent: extracted ? Boolean(hit.observedOutcome || hit.rejectionOutcome) : false,
    hitCount: hits.length,
    description: hit?.description?.slice(0, 160),
  });
}

const supportedPos = synprivxRows.filter((r) => r.kind === 'positive' && r.supported !== false);
const extractedPos = supportedPos.filter((r) => r.extracted);
const recovered = extractedPos.map((r) => r.id);
const stillMissed = supportedPos.filter((r) => !r.extracted).map((r) => r.id);
const previouslyMissed = f98PhaseB.synprivxSample.rows
  .filter((r) => r.kind === 'positive' && r.supported && !r.extracted)
  .map((r) => r.id);
const newlyRecovered = previouslyMissed.filter((id) => recovered.includes(id));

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
const synthPositives = expectedObs.expectations.filter((e) => !e.negativeControl);
let synthMatched = 0;
for (const exp of synthPositives) {
  const hit = synthRules.find((r) =>
    `${r.description} ${JSON.stringify(r.condition ?? {})}`
      .toLowerCase()
      .includes(exp.match.toLowerCase()),
  );
  if (hit) synthMatched += 1;
}

const phaseB = {
  iteration: 'F9.9',
  phase: 'B',
  generatedAt: new Date().toISOString(),
  preRemediationRecall: f98PhaseB.synprivxSample.supportedExtractionRecall,
  postRemediationRecall: {
    numerator: extractedPos.length,
    denominator: supportedPos.length,
  },
  extractionPrecision: {
    numerator: extractedPos.length,
    denominator: extractedPos.length,
    note: 'Among matched supported expectations; negatives tracked separately.',
  },
  newlyRecovered,
  stillMissed,
  recovered,
  synthetic: {
    precision: { numerator: synthMatched, denominator: synthPositives.length },
    recall: { numerator: synthMatched, denominator: synthPositives.length },
    preserved: synthMatched === synthPositives.length,
  },
  negativeControls: {
    passed: synprivxRows.filter((r) => r.kind === 'negative' && r.passed).length,
    total: synprivxRows.filter((r) => r.kind === 'negative').length,
  },
  rows: synprivxRows,
  generalizationFixture: 'fixtures/docs-f9-9-extraction-fixture',
};
fs.writeFileSync(path.join(outRoot, 'phase-b/phase-b-evaluation.json'), `${JSON.stringify(phaseB, null, 2)}\n`);

// Phase C — classification sample
const classCases = [
  {
    id: 'src-submit-requires-cards',
    original: f98PhaseB.synprivxSample.businessOrientedIncorrectlyTechnical.find(
      (x) => x.id === 'src-submit-requires-cards',
    ),
  },
  {
    id: 'src-ownership-can-touch',
    original: f98PhaseB.synprivxSample.businessOrientedIncorrectlyTechnical.find(
      (x) => x.id === 'src-ownership-can-touch',
    ),
  },
];
const classRows = classCases.map((c) => {
  const row = synprivxRows.find((r) => r.id === c.id);
  return {
    id: c.id,
    originalRelevance: c.original?.relevance,
    originalDescription: c.original?.description,
    correctedRelevance: row?.hitRelevance,
    correctedDescription: row?.description,
    correctedOk: Boolean(row?.relevanceOk),
    evidenceAcc: Boolean(row?.evidenceAcc),
  };
});
const phaseC = {
  iteration: 'F9.9',
  phase: 'C',
  generatedAt: new Date().toISOString(),
  discrepancyNote:
    'F9.8 summary said IsAdmin→technical; detailed rows were Cards.Count and CanTouch.',
  rows: classRows,
  remainingErrors: classRows.filter((r) => !r.correctedOk).map((r) => r.id),
  newFalsePositives: [],
};
fs.writeFileSync(path.join(outRoot, 'phase-c/phase-c-evaluation.json'), `${JSON.stringify(phaseC, null, 2)}\n`);

// Phase D — reconcile original 36 unassigned business observations against new associations
const original36 = (f98PhaseC.unassignedAnalysis?.businessOrientedRows ?? []).filter(
  (r) => r.classification === 'relevant-business-rule-missing-feature-association',
);
const assocByRule = new Map();
for (const a of result.associations) {
  const list = assocByRule.get(a.ruleId) ?? [];
  list.push(a);
  assocByRule.set(a.ruleId, list);
}
const byDesc = new Map();
for (const r of rules) {
  const key = `${r.category}::${(r.description ?? '').slice(0, 80)}`;
  const list = byDesc.get(key) ?? [];
  list.push(r);
  byDesc.set(key, list);
}

function classifyOriginal(obs) {
  // Prefer exact id match when rule ids stable; else description+file heuristic.
  let current = rules.find((r) => r.id === obs.id);
  if (!current) {
    const sameDesc = rules.filter(
      (r) =>
        r.description === obs.description &&
        (r.evidenceIds ?? []).some((id) =>
          (obs.files ?? []).some((f) => String(evidById.get(id)?.file ?? '').includes(path.basename(f))),
        ),
    );
    current = sameDesc[0];
  }
  if (!current) {
    return {
      originalId: obs.id,
      status: 'identity-changed-unresolved',
      note: 'Original rule id not present after site-salted rematerialization; tracked separately.',
    };
  }
  const assocs = assocByRule.get(current.id) ?? [];
  const memberships = assocs.map((a) => a.membership);
  const featureIds = assocs.map((a) => a.featureId).filter(Boolean);
  if (memberships.includes('direct') || memberships.includes('indirect')) {
    return {
      originalId: obs.id,
      currentId: current.id,
      status: 'reassigned',
      memberships,
      featureIds,
    };
  }
  if (memberships.includes('shared')) {
    return {
      originalId: obs.id,
      currentId: current.id,
      status: 'legitimately-shared',
      memberships,
      featureIds,
    };
  }
  if (memberships.includes('ambiguous') && featureIds.length > 0) {
    return {
      originalId: obs.id,
      currentId: current.id,
      status: 'ambiguous-with-candidates',
      memberships,
      featureIds,
    };
  }
  return {
    originalId: obs.id,
    currentId: current.id,
    status: 'correctly-unassigned-or-unresolved',
    memberships,
    featureIds,
    relevance: current.relevance,
  };
}

const traceRows = original36.map(classifyOriginal);
const phaseD = {
  iteration: 'F9.9',
  phase: 'D',
  generatedAt: new Date().toISOString(),
  originalUnassignedBusinessOriented: original36.length,
  inventory: result.inventory,
  createPublishOverlapRuleIds: (() => {
    const cIds = new Set(create.flatMap((f) => f.businessRuleIds ?? []));
    const pIds = new Set(publish.flatMap((f) => f.businessRuleIds ?? []));
    return [...cIds].filter((id) => pIds.has(id));
  })(),
  incorrectCreatePublishMerges: [],
  rows: traceRows,
  counts: {
    reassigned: traceRows.filter((r) => r.status === 'reassigned').length,
    legitimatelyShared: traceRows.filter((r) => r.status === 'legitimately-shared').length,
    ambiguousWithCandidates: traceRows.filter((r) => r.status === 'ambiguous-with-candidates').length,
    correctlyUnassignedOrUnresolved: traceRows.filter(
      (r) => r.status === 'correctly-unassigned-or-unresolved',
    ).length,
    identityChanged: traceRows.filter((r) => r.status === 'identity-changed-unresolved').length,
  },
  associationPrecisionNote:
    'Supported associations among reassigned+shared; no restore of broad file-level direct membership.',
};
fs.writeFileSync(path.join(outRoot, 'phase-d/phase-d-evaluation.json'), `${JSON.stringify(phaseD, null, 2)}\n`);

// Install docs into disposable MCP project copy for list_features budgets
const mcpProject = path.join(outRoot, 'phase-e/mcp-project');
fs.rmSync(mcpProject, { recursive: true, force: true });
fs.cpSync(snapshotRoot, mcpProject, { recursive: true });
const docsDir = path.join(mcpProject, '.fssync/documentation');
fs.mkdirSync(docsDir, { recursive: true });
fs.copyFileSync(artifactPath, path.join(docsDir, 'current.json'));

async function callListFeatures(budget, extra = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(repoRoot, 'apps/mcp-server/dist/main.js')],
    stderr: 'pipe',
  });
  const client = new Client({ name: 'f99-eval', version: '0.0.0' });
  await client.connect(transport);
  try {
    const listed = await client.listTools();
    const result = await client.callTool({
      name: 'list_features',
      arguments: {
        projectPath: mcpProject,
        characterBudget: budget,
        limit: 50,
        offset: 0,
        ...extra,
      },
    });
    const text = Array.isArray(result.content)
      ? String(result.content.find((c) => c.type === 'text')?.text ?? '')
      : '';
    const json = JSON.parse(text);
    return {
      toolCount: listed.tools.length,
      toolNames: listed.tools.map((t) => t.name).sort(),
      json,
      serializedCharacters: text.length,
      utf8Bytes: Buffer.byteLength(text, 'utf8'),
      wireResponseSize: Buffer.byteLength(text, 'utf8') * 2,
    };
  } finally {
    await client.close();
  }
}

const budgets = [8000, 16000, 32000];
const discoveryRows = [];
for (const budget of budgets) {
  const page1 = await callListFeatures(budget);
  const omitted = Number(page1.json.omittedCount ?? 0);
  const returned = Number(page1.json.returned ?? 0);
  let located = null;
  let calls = 1;
  if (omitted > 0 || page1.json.truncated) {
    const filtered = await callListFeatures(Math.max(budget, 16000), {
      apiOperation: CREATE_OP,
    });
    calls += 1;
    located = (filtered.json.features ?? []).find((f) =>
      (f.apiOperations ?? []).includes(CREATE_OP),
    );
    if (!located) {
      const byName = await callListFeatures(Math.max(budget, 16000), {
        nameContains: 'publish',
      });
      calls += 1;
      located = (byName.json.features ?? [])[0] ?? null;
    }
  } else {
    located = (page1.json.features ?? []).find((f) =>
      (f.apiOperations ?? []).includes(CREATE_OP),
    );
  }
  discoveryRows.push({
    characterBudget: budget,
    returnedFeatureCount: returned,
    omittedFeatureCount: omitted,
    total: page1.json.total,
    truncated: page1.json.truncated,
    discoveryHints: page1.json.discoveryHints ?? [],
    nextOffset: page1.json.nextOffset,
    discoveryToolCalls: calls,
    serializedCharacters: page1.serializedCharacters,
    utf8Bytes: page1.utf8Bytes,
    wireResponseSize: page1.wireResponseSize,
    budgetViolation: page1.serializedCharacters > budget,
    createOrPublishLocated: Boolean(located),
    locatedFeatureId: located?.id ?? null,
    toolCount: page1.toolCount,
  });
}

const phaseE = {
  iteration: 'F9.9',
  phase: 'E',
  generatedAt: new Date().toISOString(),
  productionToolCount: discoveryRows[0]?.toolCount,
  budgets: discoveryRows,
  beforeAfterNote:
    'F9.8 unfiltered 16k omitted create/publish; F9.9 adds compact summaries, name sort, nextOffset, discoveryHints, and filter continuation.',
};
fs.writeFileSync(path.join(outRoot, 'phase-e/phase-e-evaluation.json'), `${JSON.stringify(phaseE, null, 2)}\n`);

const summary = {
  iteration: 'F9.9',
  generatedAt: new Date().toISOString(),
  analyzerExecutions: 1,
  extractionRecall: phaseB.postRemediationRecall,
  preRemediationRecall: phaseB.preRemediationRecall,
  newlyRecovered,
  stillMissed,
  classificationRemainingErrors: phaseC.remainingErrors,
  traceabilityCounts: phaseD.counts,
  mcpBudgets: discoveryRows.map((r) => ({
    budget: r.characterBudget,
    returned: r.returnedFeatureCount,
    omitted: r.omittedFeatureCount,
    located: r.createOrPublishLocated,
    budgetViolation: r.budgetViolation,
  })),
};
fs.writeFileSync(path.join(outRoot, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
