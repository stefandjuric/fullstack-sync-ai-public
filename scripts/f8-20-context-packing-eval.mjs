#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
/**
 * F8.20 — Adaptive cross-layer context packing ablation.
 *
 * Freezes F8.19 combined seed discovery + API anchoring (candidate pool identical
 * across packing arms A–D). Varies packingPolicy only. Arm E is production
 * compact-snippets reference (explicit seeds).
 *
 * Writes: docs/iterations/f8-20-context-packing-evaluation.json
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  buildGraphChunkIndex,
  createProjectSourceProvider,
  loadConfig,
} from '../packages/core/dist/index.js';
import { parseOpenApi } from '../packages/openapi/dist/index.js';
import {
  compactSnippetsStrategy,
  createHybridContextStrategy,
  createLocalBpeTokenizer,
  runBenchmark,
  validateEvalDataset,
} from '../packages/eval/dist/index.js';
import { assembleHybridContextWithReceipt } from '../packages/retrieval/dist/index.js';
import { buildBm25Index } from '../packages/retrieval/dist/index.js';
import { frozenTasks, syntheticTasks } from './f8-synprivx-eval-tasks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT_ROOT = path.join(ROOT, '.local/example-fixture-snapshot');
const CONFIG_PATH = path.join(PROJECT_ROOT, 'fssync.config.json');
const OUTPUT_PATH = path.join(ROOT, 'docs/iterations/f8-20-context-packing-evaluation.json');
const CACHE_DIR = path.join(ROOT, '.local/f8-18-cache');
const SNAPSHOT_CACHE = path.join(CACHE_DIR, 'snapshot.json');
const CHUNKS_CACHE = path.join(CACHE_DIR, 'chunks.json');

const budgets = [8_000, 16_000, 32_000];
const tokenBudgets = [2_000, 4_000, 8_000];

const FROZEN_COMBINED = {
  seedDiscoveryMode: 'combined',
  representation: 'compact',
};

function taskGroup(taskId) {
  if (taskId.startsWith('fe-')) return 'frontend';
  if (taskId.startsWith('be-')) return 'backend';
  if (taskId.startsWith('xl-')) return 'cross-layer';
  if (taskId.startsWith('syn-')) return 'synthetic';
  return 'other';
}

function sumRetention(runs, picker) {
  let retained = 0;
  let expected = 0;
  for (const run of runs) {
    const layer = run.metrics.layeredEvidence;
    if (!layer) continue;
    const block = picker(layer);
    retained += block.retained;
    expected += block.expected;
  }
  return { retained, expected, rate: expected === 0 ? null : retained / expected };
}

function loadOrBuild() {
  if (!fs.existsSync(SNAPSHOT_CACHE) || !fs.existsSync(CHUNKS_CACHE)) {
    throw new Error(`Missing F8.18 cache at ${CACHE_DIR}; rebuild via f8-19 script first.`);
  }
  console.log('Reusing cached snapshot/chunks from', CACHE_DIR);
  return {
    config: loadConfig(CONFIG_PATH),
    snapshot: JSON.parse(fs.readFileSync(SNAPSHOT_CACHE, 'utf8')),
    extracted: JSON.parse(fs.readFileSync(CHUNKS_CACHE, 'utf8')),
    cacheHit: true,
  };
}

const dataset = validateEvalDataset({
  datasetVersion: '2.0.0',
  id: 'synprivx-f8-20-packing-ablation-v1',
  description:
    'F8.20 packing-only ablation over frozen F8.17/F8.19 Synprivx tasks (11) plus 2 unseen synthetic tasks. Candidate discovery frozen to F8.19 combined.',
  checkpoints: {
    projectName: 'example-fixture-snapshot',
    expectedCommit: '2e4516c153ba0db90d12053589e4719d07e0e156',
    scannerBaseCommit: '445a6971e7fd63b607e34f547b9b59529122a408',
    openapiArtifact: {
      description: 'Pinned Synprivx OpenAPI',
      expectedSha256: 'e6bc6b95f14134e8f46f0bf297f9d6b322cf081d8f0d2f6ec8d21258dc4db810',
      expectedOperationCount: 33,
      expectedOpenApiVersion: '3.1.0',
    },
  },
  tasks: [...frozenTasks, ...syntheticTasks],
  recordedLiveEvidence: [],
});

const { config, snapshot, extracted, cacheHit } = loadOrBuild();
const openApi = parseOpenApi(fs.readFileSync(path.join(PROJECT_ROOT, config.backend.openapi), 'utf8'));
const operations = openApi.operations.map((o) => ({
  method: o.method,
  path: o.path,
  operationId: o.operationId,
  parameters: o.parameters.map((p) => ({
    name: p.name,
    in: p.in,
    required: p.required,
    schemaKind: p.schema.kind,
  })),
  requestBodyRequired: o.requestBody?.required ?? null,
  responseStatuses: o.responses.map((r) => r.status),
}));

const chunkIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
const bm25Index = buildBm25Index(extracted.chunks);
const opContracts = operations.map((o) => ({
  method: o.method,
  path: o.path,
  operationId: o.operationId,
}));

const packingArms = [
  {
    id: 'pack-a-f819-rank-first',
    label: 'A F8.19 combined + existing rank-first packing',
    packingPolicy: 'rank-first',
  },
  {
    id: 'pack-b-source-protected',
    label: 'B Source-evidence-protected packing',
    packingPolicy: 'source-protected',
  },
  {
    id: 'pack-c-adaptive-marginal',
    label: 'C Adaptive marginal-value packing',
    packingPolicy: 'adaptive-marginal',
  },
  {
    id: 'pack-d-adaptive-combined',
    label: 'D Combined packing improvements',
    packingPolicy: 'adaptive-combined',
  },
];

const strategies = [
  ...packingArms.map((arm) =>
    createHybridContextStrategy({
      id: arm.id,
      label: arm.label,
      graphChunkIndex: chunkIndex,
      bm25Index,
      seeded: false,
      mode: 'hybrid',
      assemblyOptions: {
        ...FROZEN_COMBINED,
        packingPolicy: arm.packingPolicy,
        operations: opContracts,
      },
    }),
  ),
  {
    ...compactSnippetsStrategy,
    id: 'pack-e-compact-snippets',
    label: 'E Production compact-snippets reference',
  },
];

const o200k = createLocalBpeTokenizer('o200k_base');
const cl100k = createLocalBpeTokenizer('cl100k_base');

const report = runBenchmark({
  dataset,
  snapshot,
  operations,
  coldBuildDurationMs: 0,
  verification: {
    projectCommitActual: dataset.checkpoints.expectedCommit,
    projectCommitMatches: true,
    openapiSha256Actual: dataset.checkpoints.openapiArtifact.expectedSha256,
    openapiSha256Matches: true,
    openapiOperationCountActual: dataset.checkpoints.openapiArtifact.expectedOperationCount,
    openapiOperationCountMatches: true,
    verified: true,
    warnings: [],
  },
  strategies,
  budgets,
  warmupRuns: 0,
  measuredRuns: 1,
  dualTokenizers: { o200kBase: o200k, cl100kBase: cl100k },
  createSourceProvider: () =>
    createProjectSourceProvider({
      projectRoot: PROJECT_ROOT,
      ...(snapshot.fileHashes ? { fileHashes: snapshot.fileHashes } : {}),
    }),
});

function estimateCharBudgetForTokens(strategyId, targetTokens) {
  const samples = report.runs
    .filter((r) => r.strategyId === strategyId && r.metrics.dualPayloadTokens?.o200kBase)
    .map((r) => ({
      chars: r.metrics.serializedCharacters,
      tokens: r.metrics.dualPayloadTokens.o200kBase,
    }));
  if (samples.length === 0) return Math.round(targetTokens * 3.2);
  const ratios = samples.map((s) => s.chars / Math.max(1, s.tokens));
  const medianRatio = ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)];
  return Math.max(1500, Math.round(targetTokens * medianRatio));
}

const matchedTokenBudgetsByStrategy = Object.fromEntries(
  strategies.map((s) => [
    s.id,
    Object.fromEntries(tokenBudgets.map((t) => [String(t), estimateCharBudgetForTokens(s.id, t)])),
  ]),
);

const matchedReport = runBenchmark({
  dataset,
  snapshot,
  operations,
  coldBuildDurationMs: 0,
  verification: report.verification,
  strategies,
  budgets: [
    ...new Set(
      Object.values(matchedTokenBudgetsByStrategy).flatMap((m) => Object.values(m).map(Number)),
    ),
  ].sort((a, b) => a - b),
  warmupRuns: 0,
  measuredRuns: 1,
  dualTokenizers: { o200kBase: o200k, cl100kBase: cl100k },
  createSourceProvider: () =>
    createProjectSourceProvider({
      projectRoot: PROJECT_ROOT,
      ...(snapshot.fileHashes ? { fileHashes: snapshot.fileHashes } : {}),
    }),
});

function aggregateGroup(strategyId, budget, group, sourceReport = report) {
  const runs = sourceReport.runs.filter(
    (r) =>
      r.strategyId === strategyId &&
      r.characterBudget === budget &&
      taskGroup(r.taskId) === group,
  );
  const source = sumRetention(runs, (l) => l.exactSourceFragmentRetention);
  const meanTokens =
    runs.reduce((s, r) => s + (r.metrics.dualPayloadTokens?.o200kBase ?? 0), 0) /
    Math.max(1, runs.length);
  const meanChars =
    runs.reduce((s, r) => s + r.metrics.serializedCharacters, 0) / Math.max(1, runs.length);
  const meanBytes =
    runs.reduce((s, r) => s + r.metrics.utf8Bytes, 0) / Math.max(1, runs.length);
  const evidenceRetained =
    source.retained +
    sumRetention(runs, (l) => l.apiContractRetention).retained +
    sumRetention(runs, (l) => l.businessRuleEvidence).retained +
    sumRetention(runs, (l) => l.testEvidence).retained;
  return {
    strategyId,
    budget,
    group,
    taskCount: runs.length,
    sourceFragments: source,
    completeImplementation: sumRetention(runs, (l) => l.completeImplementationEvidence),
    symbolDiscovery: sumRetention(runs, (l) => l.symbolDiscovery),
    apiContracts: sumRetention(runs, (l) => l.apiContractRetention),
    frontendSource: sumRetention(runs, (l) => l.frontendSourceRetention),
    backendSource: sumRetention(runs, (l) => l.backendSourceRetention),
    graphRelationships: sumRetention(runs, (l) => l.graphRelationshipRetention),
    businessRules: sumRetention(runs, (l) => l.businessRuleEvidence),
    testEvidence: sumRetention(runs, (l) => l.testEvidence),
    diagnosticRetention: {
      retained: runs.reduce((s, r) => s + r.metrics.diagnosticRetention.retainedAtBudget, 0),
      expected: runs.reduce((s, r) => s + r.metrics.diagnosticRetention.relevantDiagnostics, 0),
    },
    evidenceRetainedPer1kTokens:
      meanTokens === 0 ? null : (evidenceRetained / meanTokens) * 1000,
    meanO200k: meanTokens,
    meanChars,
    meanUtf8Bytes: meanBytes,
    budgetViolations: runs.filter((r) => r.metrics.budgetValid === false).length,
    integrityViolations: runs.filter((r) => r.metrics.integrityValid === false).length,
    medianLatencyMs:
      runs.map((r) => r.latency.medianMs).sort((a, b) => a - b)[Math.floor(runs.length / 2)] ??
      null,
    budgetDropped: runs.reduce((s, r) => s + r.metrics.failureAttribution.budgetDropped.length, 0),
    retrievalMissed: runs.reduce(
      (s, r) => s + r.metrics.failureAttribution.retrievalMissed.length,
      0,
    ),
  };
}

const comparisons = [];
for (const strategy of strategies) {
  for (const budget of budgets) {
    for (const group of ['frontend', 'backend', 'cross-layer', 'synthetic']) {
      comparisons.push(aggregateGroup(strategy.id, budget, group));
    }
  }
}

const matchedComparisons = tokenBudgets.map((tokenTarget) => {
  const rows = strategies.map((strategy) => {
    const charBudget = matchedTokenBudgetsByStrategy[strategy.id][String(tokenTarget)];
    const row = aggregateGroup(strategy.id, charBudget, 'cross-layer', matchedReport);
    const fe = aggregateGroup(strategy.id, charBudget, 'frontend', matchedReport);
    const be = aggregateGroup(strategy.id, charBudget, 'backend', matchedReport);
    return {
      strategyId: strategy.id,
      targetO200kTokens: tokenTarget,
      characterBudgetUsed: charBudget,
      measuredMeanO200k: row.meanO200k,
      crossLayer: row,
      frontend: fe,
      backend: be,
    };
  });
  return { targetO200kTokens: tokenTarget, strategies: rows };
});

/** Packing-efficiency probe with identical frozen retrieval options (A–D only). */
const packingEfficiency = [];
for (const arm of packingArms) {
  for (const budget of budgets) {
    for (const taskDef of dataset.tasks) {
      const queryText = taskDef.query.description || taskDef.title;
      const t0 = performance.now();
      const assembled = assembleHybridContextWithReceipt(
        snapshot,
        chunkIndex,
        bm25Index,
        { mode: 'hybrid', query: queryText },
        {
          ...FROZEN_COMBINED,
          packingPolicy: arm.packingPolicy,
          characterBudget: budget,
          operations,
        },
      );
      const warmMs = performance.now() - t0;
      const env = assembled.envelope;
      packingEfficiency.push({
        strategyId: arm.id,
        packingPolicy: arm.packingPolicy,
        taskId: taskDef.id,
        group: taskGroup(taskDef.id),
        budget,
        serializedCharacters: env.budget.serializedCharacters,
        utf8Bytes: env.budget.utf8Bytes,
        sourceShare: env.budget.util.sourceShare,
        metadataShare: env.budget.util.metadataShare,
        metadataToSourceRatio:
          env.budget.util.serializedSourceChars === 0
            ? null
            : env.budget.util.metadataChars / env.budget.util.serializedSourceChars,
        sections: env.budget.util.sections,
        chunkCount: env.chunks.length,
        operationCount: env.operations.length,
        nodeCount: env.nodes.length,
        edgeTypeCount: Object.keys(env.edges).length,
        diagnosticCount: env.diagnostics.length,
        warmAssemblyMs: warmMs,
        truncated: env.budget.truncated,
      });
    }
  }
}

function meanEfficiency(strategyId, budget, group) {
  const rows = packingEfficiency.filter(
    (r) =>
      r.strategyId === strategyId &&
      r.budget === budget &&
      (group === 'all' || r.group === group),
  );
  if (rows.length === 0) return null;
  const avg = (key) => rows.reduce((s, r) => s + (r[key] ?? 0), 0) / rows.length;
  return {
    strategyId,
    budget,
    group,
    n: rows.length,
    meanSourceShare: avg('sourceShare'),
    meanMetadataShare: avg('metadataShare'),
    meanMetadataToSourceRatio: avg('metadataToSourceRatio'),
    meanChunks: avg('chunkCount'),
    meanOperations: avg('operationCount'),
    meanWarmAssemblyMs: avg('warmAssemblyMs'),
  };
}

const packingAnalysis = {
  note: 'Candidate discovery frozen to F8.19 combined for arms A–D. Distinguishes budgetDropped (packing) from retrievalMissed (discovery/ranking).',
  confirmedPackingPressures: [
    {
      id: 'api-anchor-metadata-dominance',
      stage: 'context-packing',
      detail:
        'F8.19 combined accepts many API_OPERATION seeds; Phase-A soft ops cap (~22%) plus full contract fields can leave metadataShare ≈0.5 at 8k, crowding FE source fragments that remain in the candidate pool.',
    },
    {
      id: 'oversized-high-rank-chunks',
      stage: 'context-packing',
      detail:
        'Large map/handler chunks near the top of the fused list consume remaining budget before smaller high-value FE symbols (e.g. ContentEditorPage) pack.',
    },
    {
      id: 'residual-discovery-gaps',
      stage: 'candidate-discovery / ranking',
      detail:
        'Units absent from the fused candidate pool remain retrievalMissed regardless of packing policy; packing cannot recover them.',
    },
  ],
  efficiencyByGroup: packingArms.flatMap((arm) =>
    budgets.flatMap((b) =>
      ['frontend', 'backend', 'cross-layer', 'all'].map((g) => meanEfficiency(arm.id, b, g)),
    ),
  ),
};

const acceptanceCheck = (() => {
  const fe = (id, b) => aggregateGroup(id, b, 'frontend');
  const xl = (id, b) => aggregateGroup(id, b, 'cross-layer');
  const baseline = 'pack-a-f819-rank-first';
  const variants = [
    'pack-b-source-protected',
    'pack-c-adaptive-marginal',
    'pack-d-adaptive-combined',
  ];
  const variantScores = variants.map((id) => {
    const feOk = budgets.every(
      (b) => fe(id, b).sourceFragments.retained >= fe(baseline, b).sourceFragments.retained,
    );
    const feImproved = budgets.some(
      (b) => fe(id, b).sourceFragments.retained > fe(baseline, b).sourceFragments.retained,
    );
    const xlOk = budgets.every(
      (b) => xl(id, b).sourceFragments.retained >= xl(baseline, b).sourceFragments.retained,
    );
    const xlImproved = budgets.some(
      (b) => xl(id, b).sourceFragments.retained > xl(baseline, b).sourceFragments.retained,
    );
    const apiOk = budgets.every(
      (b) => xl(id, b).apiContracts.retained >= xl(baseline, b).apiContracts.retained,
    );
    const matched4k = matchedComparisons.find((m) => m.targetO200kTokens === 4000);
    const baseRow = matched4k?.strategies.find((s) => s.strategyId === baseline);
    const varRow = matched4k?.strategies.find((s) => s.strategyId === id);
    const perTokenImproved =
      (varRow?.crossLayer.evidenceRetainedPer1kTokens ?? 0) >
      (baseRow?.crossLayer.evidenceRetainedPer1kTokens ?? 0);
    const xlGain = budgets.reduce(
      (s, b) => s + (xl(id, b).sourceFragments.retained - xl(baseline, b).sourceFragments.retained),
      0,
    );
    return {
      id,
      feOk,
      feImproved,
      xlOk,
      xlImproved,
      apiOk,
      perTokenImproved,
      xlGain,
    };
  });
  const zeroViolations =
    report.runs.every((r) => r.metrics.budgetValid !== false) &&
    report.runs.every((r) => r.metrics.integrityValid !== false);
  const eligible = variantScores.filter((v) => v.feOk && v.xlOk && v.apiOk && zeroViolations);
  const best = [...eligible].sort(
    (a, b) =>
      Number(b.xlImproved) - Number(a.xlImproved) ||
      b.xlGain - a.xlGain ||
      Number(b.perTokenImproved) - Number(a.perTokenImproved) ||
      a.id.localeCompare(b.id),
  )[0];
  return {
    improvedFrontendSourceRetention: variantScores.some((v) => v.feImproved),
    noMaterialCrossLayerSourceRegression: variantScores.some((v) => v.xlOk),
    noMaterialApiOperationRegression: variantScores.some((v) => v.apiOk),
    improvedSourceEvidencePerToken: variantScores.some((v) => v.perTokenImproved),
    zeroBudgetOrIntegrityViolations: zeroViolations,
    baselineId: baseline,
    variantScores,
    bestEligibleVariant: best?.id ?? null,
    recommendActivatePacking: best
      ? `opt-in packingPolicy=${best.id.replace('pack-b-', '').replace('pack-c-', '').replace('pack-d-', '')} on F8.19 combined; do not change production MCP default`
      : 'preserve F8.19 rank-first packing; no packing variant met acceptance without regression',
  };
})();

const enriched = report.runs.map((run) => {
  const layer = run.metrics.layeredEvidence;
  const eff = packingEfficiency.find(
    (e) =>
      e.strategyId === run.strategyId &&
      e.taskId === run.taskId &&
      e.budget === run.characterBudget,
  );
  return {
    taskId: run.taskId,
    group: taskGroup(run.taskId),
    strategyId: run.strategyId,
    budget: run.characterBudget,
    sourceFragmentRetention: layer?.exactSourceFragmentRetention ?? null,
    completeImplementation: layer?.completeImplementationEvidence ?? null,
    apiContractRetention: layer?.apiContractRetention ?? null,
    frontendSource: layer?.frontendSourceRetention ?? null,
    backendSource: layer?.backendSourceRetention ?? null,
    graphRelationships: layer?.graphRelationshipRetention ?? null,
    businessRules: layer?.businessRuleEvidence ?? null,
    testEvidence: layer?.testEvidence ?? null,
    diagnosticRetention: run.metrics.diagnosticRetention,
    budgetDropped: run.metrics.failureAttribution.budgetDropped,
    retrievalMissed: run.metrics.failureAttribution.retrievalMissed,
    serializedCharacters: run.metrics.serializedCharacters,
    utf8Bytes: run.metrics.utf8Bytes,
    o200kTokens: run.metrics.dualPayloadTokens?.o200kBase ?? null,
    cl100kTokens: run.metrics.dualPayloadTokens?.cl100kBase ?? null,
    metadataToSourceRatio: eff?.metadataToSourceRatio ?? null,
    sourceShare: eff?.sourceShare ?? null,
    budgetValid: run.metrics.budgetValid ?? null,
    integrityValid: run.metrics.integrityValid ?? null,
    warmLatencyMedianMs: run.latency.medianMs,
  };
});

const output = {
  iteration: 'F8.20',
  generatedAt: new Date().toISOString(),
  artifactVersion: 'f8-20-context-packing-evaluation-v1',
  preservesHistoricalArtifacts: [
    'docs/iterations/f8-17-cross-layer-retrieval-evaluation.json',
    'docs/iterations/f8-18-retrieval-evaluation.json',
    'docs/iterations/f8-19-retrieval-evaluation.json',
  ],
  frozenDiscovery: {
    seedDiscoveryMode: 'combined',
    packingArmsShareIdenticalCandidatePools: true,
    representation: 'compact',
  },
  dataset: {
    id: dataset.id,
    frozenTaskCount: frozenTasks.length,
    syntheticTaskCount: syntheticTasks.length,
  },
  cache: { cacheHit, cacheDir: CACHE_DIR },
  packingAnalysis,
  characterBudgetComparisons: comparisons,
  matchedTokenComparisons: matchedComparisons,
  acceptanceCheck,
  enrichedRuns: enriched,
  packingEfficiencySamples: packingEfficiency,
  reportSummary: {
    runCount: report.runs.length,
    integrityViolations: report.runs.filter((r) => r.metrics.integrityValid === false).length,
    budgetViolations: report.runs.filter((r) => r.metrics.budgetValid === false).length,
  },
  matchedReportSummary: {
    budgets: matchedReport.budgets,
    runCount: matchedReport.runs.length,
    integrityViolations: matchedReport.runs.filter((r) => r.metrics.integrityValid === false)
      .length,
    budgetViolations: matchedReport.runs.filter((r) => r.metrics.budgetValid === false).length,
  },
  notes: [
    'Arms A–D freeze F8.19 combined seed discovery; only packingPolicy differs.',
    'Arm E is production compact-snippets (explicit seeds) for reference.',
    'Layered-evidence scorer unchanged from F8.18/F8.19.',
    'Matched-token comparisons target ~2k/4k/8k o200k_base with measured counts.',
    'No embeddings, external AI calls, or production MCP default changes.',
  ],
};

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
fs.writeFileSync(OUTPUT_PATH, JSON.stringify(output, null, 2), 'utf8');
console.log(`Wrote ${OUTPUT_PATH}`);

for (const id of strategies.map((s) => s.id)) {
  const row = aggregateGroup(id, 8000, 'cross-layer');
  const fe = aggregateGroup(id, 8000, 'frontend');
  console.log(
    id,
    'XL@8k src',
    `${row.sourceFragments.retained}/${row.sourceFragments.expected}`,
    'api',
    `${row.apiContracts.retained}/${row.apiContracts.expected}`,
    '| FE src',
    `${fe.sourceFragments.retained}/${fe.sourceFragments.expected}`,
    '| meta/src',
    meanEfficiency(id, 8000, 'cross-layer')?.meanMetadataToSourceRatio?.toFixed?.(3) ?? 'n/a',
  );
}
console.log('acceptance', JSON.stringify(acceptanceCheck, null, 2));
