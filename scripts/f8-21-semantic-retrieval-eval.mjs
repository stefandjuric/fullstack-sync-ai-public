#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
/**
 * F8.21 — Local semantic embedding retrieval experiment harness.
 *
 * Freezes F8.19 combined discovery + F8.20 adaptive-combined packing as baseline.
 * Semantic arms require an approved local embedding model; without it the script
 * records fail-closed status and does not substitute BM25.
 *
 * Writes: docs/iterations/f8-21-semantic-retrieval-evaluation.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../packages/core/dist/index.js';
import {
  buildBm25Index,
  createOllamaEmbeddingProvider,
  searchBm25Index,
} from '../packages/retrieval/dist/index.js';
import { frozenTasks, syntheticTasks } from './f8-synprivx-eval-tasks.mjs';
import { paraphrasedTasks } from './f8-21-paraphrased-queries.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT_ROOT = path.join(ROOT, '.local/example-fixture-snapshot');
const CONFIG_PATH = path.join(PROJECT_ROOT, 'fssync.config.json');
const OUTPUT_PATH = path.join(ROOT, 'docs/iterations/f8-21-semantic-retrieval-evaluation.json');
const CACHE_DIR = path.join(ROOT, '.local/f8-18-cache');
const CHUNKS_CACHE = path.join(CACHE_DIR, 'chunks.json');
const F820 = path.join(ROOT, 'docs/iterations/f8-20-context-packing-evaluation.json');
const F819 = path.join(ROOT, 'docs/iterations/f8-19-retrieval-evaluation.json');

const MODEL_CANDIDATE = {
  id: 'nomic-embed-text',
  provider: 'ollama',
  license: 'Apache-2.0',
  downloadSizeApprox: '274 MB',
  dimensions: 768,
  maxContextTokens: 8192,
  parameters: '137M',
  installation: [
    'Ensure Ollama daemon supports embeddings (`ollama serve` with embeddings enabled; current daemon returned "does not support embeddings" without `--embeddings`).',
    'ollama pull nomic-embed-text',
    'Verify: curl -s localhost:11434/api/embed -d \'{"model":"nomic-embed-text","input":"ping"}\'',
  ],
  dependencies: ['Existing local Ollama 0.40.5 runtime (already installed)', 'No new npm packages'],
  redistributable: true,
  notes:
    'Preferred initial experiment model: strong NL↔text retrieval, Apache-2.0, CPU-friendly, reuses local Ollama. Not specialized for code, but suitable for first bounded experiment.',
};

function loadJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function unitToChunkHints(unitId) {
  if (unitId.startsWith('symbol:')) {
    const rest = unitId.slice('symbol:'.length);
    const hash = rest.lastIndexOf('#');
    const file = hash >= 0 ? rest.slice(0, hash) : rest;
    const symbolName = hash >= 0 ? rest.slice(hash + 1) : null;
    return { kind: 'symbol', file, symbolName, unitId };
  }
  if (unitId.startsWith('operation:')) {
    return { kind: 'operation', unitId, file: null, symbolName: null };
  }
  return { kind: 'other', unitId, file: null, symbolName: null };
}

function chunkMatchesUnit(chunk, hint) {
  if (hint.kind !== 'symbol') return false;
  if (hint.file && chunk.file !== hint.file) return false;
  if (hint.symbolName && chunk.symbolName !== hint.symbolName) return false;
  return true;
}

function recallAtK(rankedChunkIds, relevantChunkIds, k) {
  const top = new Set(rankedChunkIds.slice(0, k));
  let hit = 0;
  for (const id of relevantChunkIds) if (top.has(id)) hit += 1;
  return { hit, expected: relevantChunkIds.length, rate: relevantChunkIds.length === 0 ? null : hit / relevantChunkIds.length };
}

function mrr(rankedChunkIds, relevantChunkIds) {
  const rel = new Set(relevantChunkIds);
  for (let i = 0; i < rankedChunkIds.length; i += 1) {
    if (rel.has(rankedChunkIds[i])) return 1 / (i + 1);
  }
  return 0;
}

function classifyMiss(unitId, chunks, bm25TopIds, f820MissMeta) {
  const hint = unitToChunkHints(unitId);
  const inIndex =
    hint.kind === 'symbol'
      ? chunks.some((c) => chunkMatchesUnit(c, hint))
      : hint.kind === 'operation'
        ? true // operations live in OpenAPI/graph, not always as source chunks
        : false;
  const matchingChunkIds =
    hint.kind === 'symbol' ? chunks.filter((c) => chunkMatchesUnit(c, hint)).map((c) => c.id) : [];
  const inBm25 = matchingChunkIds.some((id) => bm25TopIds.has(id));
  const stage = f820MissMeta.retrievalMissed.has(unitId)
    ? 'candidate-discovery'
    : f820MissMeta.budgetDropped.has(unitId)
      ? 'packing'
      : 'unknown';

  let classification;
  if (hint.kind === 'operation' && stage === 'candidate-discovery') {
    classification = 'missing-from-graph-or-api-anchoring';
  } else if (!inIndex && hint.kind === 'symbol') {
    classification = 'unsupported-by-analyzer-or-absent-from-chunk-index';
  } else if (stage === 'packing') {
    classification = 'excluded-by-packing';
  } else if (inIndex && !inBm25) {
    classification = 'missing-from-lexical-candidates';
  } else if (inIndex && inBm25) {
    classification = 'present-in-lexical-but-lost-in-ranking-or-seed-association';
  } else {
    classification = 'needs-manual-review';
  }

  return {
    unitId,
    stage,
    inSourceChunkIndex: inIndex,
    matchingChunkIds,
    inBm25Top100: inBm25,
    embeddingImprovementCandidate:
      classification === 'missing-from-lexical-candidates' ||
      classification === 'present-in-lexical-but-lost-in-ranking-or-seed-association',
    classification,
  };
}

async function probeEmbed(modelId) {
  try {
    const res = await fetch('http://127.0.0.1:11434/api/embed', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: modelId, input: 'ping' }),
    });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      bodyPreview: text.slice(0, 240),
      error: res.ok ? null : text.slice(0, 240),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function probeOllama(modelId) {
  const provider = createOllamaEmbeddingProvider({ modelId, dimensions: 768 });
  const available = await provider.isAvailable();
  const embedProbe = await probeEmbed(modelId);
  // Also probe an installed chat model to detect daemon-level embeddings disablement
  // even when the target embedding model is absent.
  const installedEmbedProbe = await probeEmbed('llama3.2:3b');
  const embeddingsDisabled =
    /does not support embeddings/i.test(String(embedProbe.error ?? '')) ||
    /does not support embeddings/i.test(String(installedEmbedProbe.error ?? ''));
  return {
    runtimePresent: true,
    modelId,
    modelAvailableInTags: available,
    embedProbe,
    installedModelEmbedProbe: installedEmbedProbe,
    blockingReasons: [
      !available ? `Model ${modelId} is not installed in local Ollama tags.` : null,
      embeddingsDisabled
        ? 'Ollama daemon must be started with embeddings support (`--embeddings`).'
        : null,
      !embedProbe.ok && available && !embeddingsDisabled
        ? `Embed probe failed: ${embedProbe.error}`
        : null,
    ].filter(Boolean),
  };
}

function collectF820Misses(f820) {
  const retrievalMissed = new Set();
  const budgetDropped = new Set();
  for (const run of f820.enrichedRuns ?? []) {
    if (run.strategyId !== 'pack-d-adaptive-combined') continue;
    for (const u of run.retrievalMissed ?? []) retrievalMissed.add(u);
    for (const u of run.budgetDropped ?? []) budgetDropped.add(u);
  }
  return { retrievalMissed, budgetDropped };
}

function baselineFromF820(f820) {
  const rows = (f820.characterBudgetComparisons ?? []).filter(
    (r) => r.strategyId === 'pack-d-adaptive-combined' || r.strategyId === 'pack-e-compact-snippets',
  );
  return rows;
}

console.log('F8.21 semantic retrieval experiment — loading caches…');
if (!fs.existsSync(CHUNKS_CACHE) || !fs.existsSync(F820)) {
  throw new Error('Missing F8.18 cache or F8.20 evaluation artifact.');
}

const extracted = loadJson(CHUNKS_CACHE);
const chunks = extracted.chunks;
const f820 = loadJson(F820);
const f819 = loadJson(F819);
const missMeta = collectF820Misses(f820);
const config = loadConfig(CONFIG_PATH);
const bm25Index = buildBm25Index(chunks);

const representativeMisses = [...missMeta.retrievalMissed].sort();
const gapRows = [];
for (const unitId of representativeMisses) {
  // Use a neutral query derived from unit path tokens for lexical presence check only.
  const hint = unitToChunkHints(unitId);
  const q =
    hint.kind === 'symbol'
      ? `${hint.symbolName ?? ''} ${path.basename(hint.file ?? '')}`.trim()
      : unitId.replace(/^operation:/, '');
  const hits = searchBm25Index(bm25Index, q, { topK: 100 });
  const topIds = new Set(hits.hits.map((h) => h.chunkId));
  gapRows.push(classifyMiss(unitId, chunks, topIds, missMeta));
}

const embeddingCandidates = gapRows.filter((g) => g.embeddingImprovementCandidate);
const packingOnly = [...missMeta.budgetDropped].filter((u) => !missMeta.retrievalMissed.has(u));

// Candidate recall baseline: BM25-only against symbol fragments that exist in the chunk index.
const symbolGaps = gapRows.filter((g) => g.matchingChunkIds.length > 0);
const bm25CandidateMetrics = [];
for (const task of [...frozenTasks, ...syntheticTasks]) {
  const desc = task.query?.description ?? task.summary ?? task.title;
  const relevantSymbols = (task.relevant ?? [])
    .filter((u) => u.kind === 'symbol')
    .map((u) => unitToChunkHints(u.unitId))
    .flatMap((h) => chunks.filter((c) => chunkMatchesUnit(c, h)).map((c) => c.id));
  const uniqueRelevant = [...new Set(relevantSymbols)];
  const hits = searchBm25Index(bm25Index, desc, { topK: 20 });
  const ranked = hits.hits.map((h) => h.chunkId);
  bm25CandidateMetrics.push({
    taskId: task.id,
    group: task.id.startsWith('fe-')
      ? 'frontend'
      : task.id.startsWith('be-')
        ? 'backend'
        : task.id.startsWith('xl-')
          ? 'cross-layer'
          : 'synthetic',
    relevantChunkCount: uniqueRelevant.length,
    recallAt5: recallAtK(ranked, uniqueRelevant, 5),
    recallAt10: recallAtK(ranked, uniqueRelevant, 10),
    recallAt20: recallAtK(ranked, uniqueRelevant, 20),
    mrr: mrr(ranked, uniqueRelevant),
  });
}

const paraphraseFrozen = paraphrasedTasks.map((t) => ({
  id: t.id,
  sourceTaskId: t.sourceTaskId,
  group: t.group,
  query: t.query,
  expectedEvidence: t.expectedEvidence.map((e) => e.unitId),
  notes: t.notes,
  evaluationStatus: 'frozen-pending-embedding-provider',
}));

const ollamaStatus = await probeOllama(MODEL_CANDIDATE.id);
const semanticBlocked = ollamaStatus.blockingReasons.length > 0;

const artifact = {
  iteration: 'F8.21',
  generatedAt: new Date().toISOString(),
  artifactVersion: 'f8-21-semantic-retrieval-evaluation-v1',
  status: semanticBlocked
    ? 'stopped-for-architect-approval-model-download'
    : 'ready-for-semantic-arms',
  preservesHistoricalArtifacts: [
    'docs/iterations/f8-17-cross-layer-retrieval-evaluation.json',
    'docs/iterations/f8-18-retrieval-evaluation.json',
    'docs/iterations/f8-19-retrieval-evaluation.json',
    'docs/iterations/f8-20-context-packing-evaluation.json',
  ],
  frozenBaselines: {
    discovery: 'F8.19 combined',
    packing: 'F8.20 adaptive-combined',
    productionMcpDefaultsUnchanged: true,
  },
  modelSelection: {
    selected: MODEL_CANDIDATE,
    locallyAvailableBeforeApproval: false,
    ollamaRuntime: ollamaStatus,
    alternativesConsidered: [
      {
        id: 'all-minilm',
        provider: 'ollama',
        downloadSizeApprox: '45 MB',
        license: 'Apache-2.0',
        note: 'Smaller/faster but weaker NL↔code retrieval; kept as fallback if nomic is rejected.',
      },
      {
        id: 'llama3.2:3b',
        provider: 'ollama',
        locallyPresent: true,
        note: 'Chat model only; local daemon reports no embedding capability for this tag. Rejected.',
      },
    ],
    approvalRequired: {
      download: `ollama pull ${MODEL_CANDIDATE.id} (~${MODEL_CANDIDATE.downloadSizeApprox})`,
      runtimeFlag: 'Enable Ollama embeddings support on the local daemon',
      noNewNpmDependency: true,
      noPaidApi: true,
      noVectorDatabase: true,
    },
  },
  gapAnalysis: {
    note: 'Only candidate-discovery failures are treated as potential embedding wins. Packing misses stay attributed to F8.20.',
    f820AdaptiveCombinedRetrievalMissed: [...missMeta.retrievalMissed].sort(),
    f820AdaptiveCombinedBudgetDroppedOnly: packingOnly.sort(),
    classifiedRetrievalMisses: gapRows,
    embeddingImprovementCandidateCount: embeddingCandidates.length,
    embeddingImprovementCandidates: embeddingCandidates.map((g) => g.unitId),
  },
  strategies: {
    A: { id: 'bm25-lexical-only', status: 'measured-candidate-recall' },
    B: { id: 'embedding-only', status: semanticBlocked ? 'blocked-pending-model' : 'pending' },
    C: { id: 'bm25+embedding', status: semanticBlocked ? 'blocked-pending-model' : 'pending' },
    D: {
      id: 'f8.19-combined+f8.20-adaptive-combined',
      status: 'frozen-baseline-from-f8-20',
      characterBudgetComparisons: baselineFromF820(f820).filter(
        (r) => r.strategyId === 'pack-d-adaptive-combined',
      ),
    },
    E: {
      id: 'f8.19-combined+embedding+f8.20-adaptive-combined',
      status: semanticBlocked ? 'blocked-pending-model' : 'pending',
    },
    F: {
      id: 'explicit-seeded-compact-snippets',
      status: 'frozen-baseline-from-f8-20',
      characterBudgetComparisons: baselineFromF820(f820).filter(
        (r) => r.strategyId === 'pack-e-compact-snippets',
      ),
    },
  },
  candidateRecallBm25Only: {
    perTask: bm25CandidateMetrics,
    aggregates: (() => {
      const groups = ['frontend', 'backend', 'cross-layer', 'synthetic', 'all'];
      const out = {};
      for (const g of groups) {
        const rows =
          g === 'all' ? bm25CandidateMetrics : bm25CandidateMetrics.filter((r) => r.group === g);
        const sum = (picker) =>
          rows.reduce(
            (acc, r) => {
              const block = picker(r);
              acc.hit += block.hit;
              acc.expected += block.expected;
              return acc;
            },
            { hit: 0, expected: 0 },
          );
        const r5 = sum((r) => r.recallAt5);
        const r10 = sum((r) => r.recallAt10);
        const r20 = sum((r) => r.recallAt20);
        out[g] = {
          n: rows.length,
          recallAt5: { ...r5, rate: r5.expected ? r5.hit / r5.expected : null },
          recallAt10: { ...r10, rate: r10.expected ? r10.hit / r10.expected : null },
          recallAt20: { ...r20, rate: r20.expected ? r20.hit / r20.expected : null },
          meanMrr: rows.length ? rows.reduce((a, r) => a + r.mrr, 0) / rows.length : null,
        };
      }
      return out;
    })(),
  },
  paraphrasedQueries: {
    frozenBeforeSemanticEval: true,
    tasks: paraphraseFrozen,
  },
  semanticArms: {
    executed: false,
    reason: semanticBlocked
      ? ollamaStatus.blockingReasons
      : ['Provider available; run full semantic arms after approval confirmation.'],
    metricsPlaceholder: {
      candidateRecallAtK: null,
      mrr: null,
      exactSourceFragmentRecall: null,
      recoveredPreviouslyMissedChunks: null,
      irrelevantCandidatesIntroduced: null,
      evidencePer1000Tokens: null,
      indexConstructionMs: null,
      queryEmbeddingLatencyMs: null,
      vectorSearchLatencyMs: null,
      warmE2ELatencyMs: null,
      peakMemoryBytes: null,
      indexSizeBytes: null,
      budgetViolations: 0,
      integrityViolations: 0,
    },
  },
  infrastructureImplemented: {
    embeddingProviderInterface: true,
    ollamaAdapter: true,
    fakeProviderForTests: true,
    exactCosineIndex: true,
    rrfEmbeddingChannel: true,
    failClosedWhenRequestedWithoutProvider: true,
    productionMcpDefaultChanged: false,
    vectorDatabaseIntroduced: false,
    paidApiUsed: false,
    modelDownloaded: false,
  },
  dataset: {
    frozenTaskCount: frozenTasks.length,
    syntheticTaskCount: syntheticTasks.length,
    paraphrasedTaskCount: paraphrasedTasks.length,
    chunkCount: chunks.length,
    projectConfig: config.projectName ?? null,
  },
  historicalRefs: {
    f819ArtifactVersion: f819.artifactVersion ?? null,
    f820ArtifactVersion: f820.artifactVersion ?? null,
  },
  notes: [
    'Semantic evaluation arms B/C/E are intentionally incomplete until model download + embeddings-capable Ollama are approved.',
    'FakeEmbeddingProvider is for unit tests only and must not be used as a benchmark substitute.',
    'Remaining FE gaps classified as retrievalMissed under F8.20 are the primary embedding hypothesis.',
  ],
};

fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(artifact, null, 2)}\n`);
console.log('Wrote', OUTPUT_PATH);
console.log('Status:', artifact.status);
console.log('Embedding improvement candidates:', embeddingCandidates.length);
console.log('Blocking:', ollamaStatus.blockingReasons);
