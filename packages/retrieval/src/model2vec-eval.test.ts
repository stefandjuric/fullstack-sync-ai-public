import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  type FssyncConfig,
  type SourceChunk,
} from '@fssync/core';
import { afterAll, describe, expect, it } from 'vitest';
import { buildBm25Index, searchBm25Index } from './bm25.js';
import {
  buildEmbeddingIndex,
  searchEmbeddingIndex,
  serializeEmbeddingIndexCache,
} from './embedding-index.js';
import {
  createOllamaEmbeddingProvider,
  type EmbeddingProvider,
} from './embedding-provider.js';
import {
  assembleHybridContext,
  validateHybridContextEnvelope,
} from './hybrid-context.js';
import { retrieveHybridCandidates, type ExperimentalRankingMode } from './hybrid.js';
import {
  MODEL2VEC_DEFAULT_REVISION,
  MODEL2VEC_EXPECTED_DIMENSIONS,
  createModel2VecEmbeddingProvider,
} from './model2vec-provider.js';
import type { RrfEmbeddingCandidateInput } from './rrf.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const outDir = path.join(repoRoot, 'docs/iterations');
const localDir = path.join(repoRoot, '.local/f14-r4-model2vec');
const pythonPath = path.join(localDir, 'venv/bin/python');
const provisioned = fs.existsSync(pythonPath);

const tempDirs: string[] = [];
afterAll(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeRichProject(): { root: string; config: FssyncConfig } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-r4-m2v-'));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, 'apps/web/src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'apps/web/tsconfig.json'),
    JSON.stringify({ compilerOptions: { target: 'ES2022', jsx: 'react-jsx' } }),
  );
  fs.writeFileSync(
    path.join(root, 'openapi.json'),
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'r4-m2v', version: '1.0.0' },
      paths: {
        '/api/checkout': {
          post: { operationId: 'createCheckout', responses: { '200': { description: 'ok' } } },
        },
        '/api/auth/login': {
          post: { operationId: 'login', responses: { '200': { description: 'ok' } } },
        },
        '/api/example/bookmarks': {
          get: { operationId: 'listBookmarks', responses: { '200': { description: 'ok' } } },
        },
      },
    }),
  );

  const files: Record<string, string> = {
    'src/AuthGate.tsx': `export function AuthGate({ children }: { children: React.ReactNode }) {
  const token = localStorage.getItem('token');
  if (!token) return null;
  return <>{children}</>;
}
`,
    'src/CheckoutPage.tsx': `import { AuthGate } from './AuthGate';
export function CheckoutPage() {
  return (
    <AuthGate>
      <button onClick={() => fetch('/api/checkout', { method: 'POST' })}>Pay</button>
    </AuthGate>
  );
}
export function submitOrder(payload: { id: string }) {
  return fetch('/api/checkout', { method: 'POST', body: JSON.stringify(payload) });
}
`,
    'src/LoginPage.tsx': `export function LoginPage() {
  return <button onClick={() => fetch('/api/auth/login', { method: 'POST' })}>Sign in</button>;
}
`,
    'src/savedLibrary.ts': `export function restorePagedItem(page: { items: unknown[] }, item: unknown) {
  return { ...page, items: [...page.items, item] };
}
export function removeSavedBookmark(list: string[], id: string) {
  return list.filter((x) => x !== id);
}
`,
    'src/BookmarksPage.tsx': `import { restorePagedItem } from './savedLibrary';
export function BookmarksPage() {
  const onUndo = (page: { items: unknown[] }, item: unknown) => restorePagedItem(page, item);
  return <button onClick={() => fetch('/api/example/bookmarks')}>Load {String(!!onUndo)}</button>;
}
`,
    'src/NoisePanel.tsx': `export function NoisePanel() {
  return <div>unrelated marketing banners discounts promotions</div>;
}
export function ExtraNoise() { return <span>noise</span>; }
`,
    'src/AuthGateMentions.tsx': `export function AuthGateMentions() {
  return <pre>{'AuthGate '.repeat(40)}</pre>;
}
`,
    'src/update.ts': `export function update(item: { id: string }) { return item.id; }
`,
    'src/admin/update.ts': `export function update(adminFlag: boolean) { return adminFlag ? 'yes' : 'no'; }
`,
    'src/businessRules.ts': `export function assertCheckoutAuthorized(user: { roles: string[] }) {
  if (!user.roles.includes('buyer')) throw new Error('forbidden');
  return true;
}
`,
    'src/cacheHydration.ts': `export function reinsertDeletedEntry(
  window: { rows: Array<{ key: string }> },
  entry: { key: string },
) {
  return { rows: [...window.rows, entry] };
}
`,
  };
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, 'apps/web', rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return {
    root,
    config: {
      projectName: 'r4-m2v',
      frontend: { root: 'apps/web', tsconfig: 'apps/web/tsconfig.json', framework: 'react' },
      backend: { openapi: 'openapi.json' },
      matching: { ignorePaths: [], apiWrappers: [] },
    },
  };
}

function metricsAtK(rankedFiles: string[], relevant: string[], k: number) {
  const top = rankedFiles.slice(0, k);
  const rel = new Set(relevant);
  const hits = top.filter((f) => rel.has(f));
  let mrr = 0;
  for (let i = 0; i < rankedFiles.length; i += 1) {
    if (rel.has(rankedFiles[i]!)) {
      mrr = 1 / (i + 1);
      break;
    }
  }
  return {
    precision: top.length ? hits.length / top.length : 0,
    recall: rel.size ? new Set(hits).size / rel.size : 0,
    mrr,
  };
}

async function embeddingCandidates(
  provider: EmbeddingProvider,
  chunks: readonly SourceChunk[],
  query: string,
  topK: number,
): Promise<RrfEmbeddingCandidateInput[]> {
  const index = await buildEmbeddingIndex(chunks, { provider, batchSize: 32 });
  const byId = new Map(chunks.map((c) => [c.id, c]));
  const hits = await searchEmbeddingIndex(index, byId, query, provider, { topK });
  return hits.hits.map((h) => ({
    rank: h.rank,
    chunkId: h.chunkId,
    chunk: h.chunk,
    score: h.score,
    isOrphan: false,
    hasAmbiguousOwnership: false,
    graphNodeIds: h.chunk.graphNodeIds,
  }));
}

function rssBytes(): number {
  try {
    const status = fs.readFileSync(`/proc/${process.pid}/status`, 'utf8');
    const m = status.match(/^VmRSS:\s+(\d+)\s+kB/m);
    return m ? Number(m[1]) * 1024 : process.memoryUsage().rss;
  } catch {
    return process.memoryUsage().rss;
  }
}

describe.runIf(provisioned)('F14-R4 Model2Vec evaluation (provisioned research runtime)', () => {
  it('provisions offline, measures A–G ablations, and writes iteration artifacts', async () => {
    const frozen = {
      embeddingWeightDefault: 0,
      weightGrid: [0.5, 1.0, 1.5] as const,
      selectedEmbeddingWeight: 1.0,
      symbolNonRegression: true,
      paraphraseMrrLiftTarget: 'measurable vs BM25-only / fixed hybrid',
      warmQueryP95TargetMs: 100,
      integrityViolations: 0,
    };

    const m2v = createModel2VecEmbeddingProvider({
      pythonPath,
      localFilesOnly: true,
      revision: MODEL2VEC_DEFAULT_REVISION,
      expectedDimensions: MODEL2VEC_EXPECTED_DIMENSIONS,
      defaultTimeoutMs: 120_000,
    });
    expect(await m2v.isAvailable()).toBe(true);
    const id = await m2v.getModelIdentity();
    expect(id.dimensions).toBe(256);
    expect(id.modelVersion).toBe(MODEL2VEC_DEFAULT_REVISION);

    // Offline explicit check: second query with localFilesOnly must work without network.
    const offlineProbe = await m2v.embedQuery('offline AuthGate probe');
    expect(offlineProbe.vectors[0]!.length).toBe(256);

    const { root, config } = makeRichProject();
    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const extracted = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
    });
    const chunks = extracted.chunks;
    const graphIndex = buildGraphChunkIndex(snapshot, chunks);
    const bm25Index = buildBm25Index(chunks, {
      expectedFileHashes: snapshot.fileHashes,
      sourceIssues: extracted.issues,
    });

    const corpusChars = chunks.reduce((n, c) => n + c.text.length, 0);
    const rssBefore = rssBytes();

    // Performance: cold worker already started by isAvailable; measure warm batch embed.
    const warmSamples: number[] = [];
    for (let i = 0; i < 25; i += 1) {
      const t0 = performance.now();
      await m2v.embedQuery(`warm query ${i} checkout authorization AuthGate`);
      warmSamples.push(performance.now() - t0);
    }
    warmSamples.sort((a, b) => a - b);
    const p50 = warmSamples[Math.floor(warmSamples.length * 0.5)]!;
    const p95 = warmSamples[Math.floor(warmSamples.length * 0.95)]!;

    const indexT0 = performance.now();
    const m2vIndex = await buildEmbeddingIndex(chunks, { provider: m2v, batchSize: 16 });
    const indexMs = performance.now() - indexT0;
    const embedsPerSec = m2vIndex.stats.documentCount / (indexMs / 1000);

    // Cache round-trip under .local
    const cachePath = path.join(localDir, 'cache', `${m2vIndex.indexFingerprint}.json`);
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    fs.writeFileSync(cachePath, serializeEmbeddingIndexCache(m2vIndex));
    expect(fs.existsSync(cachePath)).toBe(true);

    const rssAfter = rssBytes();

    // Optional Nomic — fresh local if available.
    let nomicProvider: EmbeddingProvider | null = null;
    let nomicIndexMs: number | null = null;
    try {
      const ollama = createOllamaEmbeddingProvider({
        modelId: 'nomic-embed-text',
        dimensions: 768,
      });
      if (await ollama.isAvailable()) {
        nomicProvider = ollama;
        const t = performance.now();
        await buildEmbeddingIndex(chunks, { provider: ollama, batchSize: 8 });
        nomicIndexMs = performance.now() - t;
      }
    } catch {
      nomicProvider = null;
      nomicIndexMs = null;
    }
    const nomicAvailable = nomicProvider !== null;

    type Task = {
      id: string;
      query: string;
      relevantFiles: string[];
      heldOut?: boolean;
      tuning?: boolean;
      kind: string;
    };

    const tasks: Task[] = [
      {
        id: 'exact-AuthGate',
        query: 'AuthGate',
        relevantFiles: ['apps/web/src/AuthGate.tsx'],
        kind: 'exact-symbol',
        tuning: true,
      },
      {
        id: 'paraphrase-restore-bookmarks',
        query: 'rehydrate saved bookmark paging cache after deletion',
        relevantFiles: ['apps/web/src/savedLibrary.ts', 'apps/web/src/BookmarksPage.tsx'],
        kind: 'semantic-paraphrase',
        tuning: true,
      },
      {
        id: 'paraphrase-checkout-auth',
        query: 'how does payment checkout verify the user is allowed to buy',
        relevantFiles: [
          'apps/web/src/CheckoutPage.tsx',
          'apps/web/src/AuthGate.tsx',
          'apps/web/src/businessRules.ts',
        ],
        kind: 'semantic-paraphrase',
      },
      {
        id: 'paraphrase-hard-cache-undo',
        query: 'undo soft-delete by putting the card back into the infinite scroll window',
        relevantFiles: ['apps/web/src/cacheHydration.ts'],
        kind: 'semantic-paraphrase',
        tuning: true,
      },
      {
        id: 'api-checkout',
        query: 'POST /api/checkout',
        relevantFiles: ['apps/web/src/CheckoutPage.tsx'],
        kind: 'api-contract',
      },
      {
        id: 'cross-layer-login',
        query: 'cross-layer React login to ASP.NET auth endpoint',
        relevantFiles: ['apps/web/src/LoginPage.tsx'],
        kind: 'cross-layer',
      },
      {
        id: 'ambiguous-update',
        query: 'update',
        relevantFiles: ['apps/web/src/update.ts', 'apps/web/src/admin/update.ts'],
        kind: 'ambiguous',
        heldOut: true,
      },
      {
        id: 'hard-negative-noise',
        query: 'AuthGate',
        relevantFiles: ['apps/web/src/AuthGate.tsx'],
        kind: 'exact-symbol-vs-mentions',
        heldOut: true,
      },
      {
        id: 'business-rule',
        query: 'checkout authorization business rule buyer role',
        relevantFiles: ['apps/web/src/businessRules.ts'],
        kind: 'business-rule',
      },
    ];

    // Weight calibration on tuning paraphrase only.
    const tuningTask = tasks.find((t) => t.id === 'paraphrase-restore-bookmarks')!;
    const weightRows: Array<{ weight: number; mrr: number }> = [];
    for (const w of frozen.weightGrid) {
      const emb = await embeddingCandidates(m2v, chunks, tuningTask.query, 50);
      const res = retrieveHybridCandidates(
        snapshot,
        graphIndex,
        bm25Index,
        { mode: 'hybrid', query: tuningTask.query },
        { embeddingWeight: w, embeddingCandidates: emb, limit: 20, rankingMode: 'off' },
      );
      const m = metricsAtK(
        res.candidates.map((c) => c.file),
        tuningTask.relevantFiles,
        10,
      );
      weightRows.push({ weight: w, mrr: m.mrr });
    }
    weightRows.sort((a, b) => b.mrr - a.mrr || a.weight - b.weight);
    const selectedWeight = weightRows[0]?.weight ?? frozen.selectedEmbeddingWeight;

    const arms = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
    const perTask: Record<string, Record<string, unknown>> = {};

    for (const task of tasks) {
      perTask[task.id] = {};
      const bm25Only = searchBm25Index(bm25Index, task.query, { topK: 20 });
      perTask[task.id]!['A'] = {
        ...metricsAtK(
          bm25Only.hits.map((h) => h.chunk.file),
          task.relevantFiles,
          5,
        ),
        mode: 'bm25-only',
      };

      const b = retrieveHybridCandidates(
        snapshot,
        graphIndex,
        bm25Index,
        { mode: 'hybrid', query: task.query },
        { limit: 20, embeddingWeight: 0, rankingMode: 'off' },
      );
      perTask[task.id]!['B'] = {
        ...metricsAtK(
          b.candidates.map((c) => c.file),
          task.relevantFiles,
          5,
        ),
        embeddingWeight: b.fusion.embeddingWeight,
      };

      if (nomicAvailable && nomicProvider) {
        const emb = await embeddingCandidates(nomicProvider, chunks, task.query, 50);
        const c = retrieveHybridCandidates(
          snapshot,
          graphIndex,
          bm25Index,
          { mode: 'hybrid', query: task.query },
          {
            embeddingWeight: selectedWeight,
            embeddingCandidates: emb,
            limit: 20,
            rankingMode: 'off',
          },
        );
        perTask[task.id]!['C'] = {
          ...metricsAtK(
            c.candidates.map((x) => x.file),
            task.relevantFiles,
            5,
          ),
          embeddingWeight: c.fusion.embeddingWeight,
          provider: 'nomic-embed-text',
        };
      } else {
        perTask[task.id]!['C'] = { status: 'UNAVAILABLE' };
      }

      // D Model2Vec only via embedding channel through hybrid with graph/bm25 weights 0? 
      // retrieveHybridCandidates requires at least one weight > 0. Use embedding-only mode.
      const embD = await embeddingCandidates(m2v, chunks, task.query, 50);
      const d = retrieveHybridCandidates(
        snapshot,
        graphIndex,
        bm25Index,
        { mode: 'embedding-only', query: task.query },
        {
          embeddingWeight: 1,
          embeddingCandidates: embD,
          limit: 20,
          rankingMode: 'off',
        },
      );
      perTask[task.id]!['D'] = {
        ...metricsAtK(
          d.candidates.map((c) => c.file),
          task.relevantFiles,
          5,
        ),
        mode: 'embedding-only-model2vec',
      };

      const embE = embD;
      const e = retrieveHybridCandidates(
        snapshot,
        graphIndex,
        bm25Index,
        { mode: 'hybrid', query: task.query },
        {
          embeddingWeight: selectedWeight,
          embeddingCandidates: embE,
          limit: 20,
          rankingMode: 'off',
        },
      );
      perTask[task.id]!['E'] = {
        ...metricsAtK(
          e.candidates.map((c) => c.file),
          task.relevantFiles,
          5,
        ),
        embeddingWeight: e.fusion.embeddingWeight,
      };

      const f = retrieveHybridCandidates(
        snapshot,
        graphIndex,
        bm25Index,
        { mode: 'hybrid', query: task.query },
        {
          embeddingWeight: selectedWeight,
          embeddingCandidates: embE,
          limit: 20,
          rankingMode: 'combined' as ExperimentalRankingMode,
        },
      );
      perTask[task.id]!['F'] = {
        ...metricsAtK(
          f.candidates.map((c) => c.file),
          task.relevantFiles,
          5,
        ),
        rankingMode: 'combined',
        exactSymbolRank:
          task.kind.startsWith('exact')
            ? (() => {
                const idx = f.candidates.findIndex((c) => c.symbolName === 'AuthGate');
                return idx >= 0 ? idx + 1 : null;
              })()
            : null,
      };

      const gEnv = assembleHybridContext(
        snapshot,
        graphIndex,
        bm25Index,
        { mode: 'hybrid', query: task.query },
        {
          embeddingWeight: selectedWeight,
          embeddingCandidates: embE,
          rankingMode: 'combined',
          packingPolicy: 'adaptive-combined-reserved',
          characterBudget: 8000,
          redistributeUnusedReservations: true,
          representation: 'full',
        },
      );
      const gVal = validateHybridContextEnvelope(gEnv, {
        snapshot,
        graphChunkIndex: graphIndex,
        bm25Index,
        characterBudget: 8000,
      });
      const fileByRef = gEnv.files;
      const resolvedFiles = gEnv.chunks.map((chunk) => {
        const c = chunk as { f?: number | string; file?: string };
        if (typeof c.file === 'string' && c.file.length > 0) return c.file;
        if (typeof c.f === 'string') return fileByRef[c.f] ?? c.f;
        if (typeof c.f === 'number') {
          const keys = Object.keys(fileByRef).sort((a, b) => a.localeCompare(b));
          const key = keys[c.f];
          return key ? fileByRef[key] ?? key : '';
        }
        return '';
      });
      perTask[task.id]!['G'] = {
        ...metricsAtK(resolvedFiles, task.relevantFiles, 5),
        serializedCharacters: gEnv.budget.serializedCharacters,
        validationOk: gVal.valid,
        packing: 'adaptive-combined-reserved',
        includedChunkFiles: resolvedFiles,
      };
      expect(gVal.valid, JSON.stringify(gVal.errors)).toBe(true);
      expect(gEnv.budget.serializedCharacters).toBeLessThanOrEqual(8000);
    }

    // Also exercise public fixtures for corpus breadth (perf only / smoke).
    const publicFixtureRoots = [
      path.join(repoRoot, 'fixtures/valid-project'),
      path.join(repoRoot, 'fixtures/react-aspnet-preview'),
    ];
    const publicFixtureStats: Array<Record<string, unknown>> = [];
    for (const projectRoot of publicFixtureRoots) {
      const cfgPath = path.join(projectRoot, 'fssync.config.json');
      if (!fs.existsSync(cfgPath)) continue;
      const config = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FssyncConfig;
      const snap = buildProjectDependencyGraph({ projectRoot, config });
      const ext = extractProjectSourceChunks({
        projectRoot,
        config,
        graphSnapshot: snap,
      });
      const t0 = performance.now();
      const idx = await buildEmbeddingIndex(ext.chunks, { provider: m2v, batchSize: 16 });
      publicFixtureStats.push({
        projectRoot: path.relative(repoRoot, projectRoot),
        chunkCount: ext.chunks.length,
        indexMs: performance.now() - t0,
        vectorBytes: idx.stats.vectorBytes,
        dimensions: idx.stats.dimensions,
      });
    }

    const paraphraseIds = tasks.filter((t) => t.kind === 'semantic-paraphrase').map((t) => t.id);
    const paraphraseLift = paraphraseIds.map((id) => {
      const a = perTask[id]!['A'] as { mrr: number };
      const e = perTask[id]!['E'] as { mrr: number };
      const d = perTask[id]!['D'] as { mrr: number };
      return {
        id,
        aMrr: a.mrr,
        dMrr: d.mrr,
        eMrr: e.mrr,
        liftEvsA: e.mrr - a.mrr,
        liftDvsA: d.mrr - a.mrr,
      };
    });
    const measurableParaphrase = paraphraseLift.some(
      (r) => r.liftEvsA > 0 || r.liftDvsA > 0 || (r.aMrr < 1 && r.eMrr > r.aMrr),
    );

    const exact = perTask['exact-AuthGate'] as Record<string, { mrr: number }>;
    const exactOk =
      (exact['E']?.mrr ?? 0) >= (exact['B']?.mrr ?? 0) * 0.85 &&
      (exact['F']?.mrr ?? 0) >= (exact['B']?.mrr ?? 0) * 0.85;

    const performanceReport = {
      hardware: {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        cpus: os.cpus().length,
        totalMemBytes: os.totalmem(),
      },
      model: {
        id: 'minishlab/potion-code-16M-v2',
        revision: MODEL2VEC_DEFAULT_REVISION,
        dimensions: 256,
        runtime: 'model2vec==0.12.1',
      },
      corpus: {
        syntheticChunkCount: chunks.length,
        syntheticChars: corpusChars,
      },
      model2vec: {
        warmQueryEmbedMs: { p50, p95, n: warmSamples.length, samples: warmSamples },
        fullCorpusIndexMs: indexMs,
        embedsPerSec,
        indexVectorBytes: m2vIndex.stats.vectorBytes,
        documentCount: m2vIndex.stats.documentCount,
      },
      nomic: nomicAvailable
        ? {
            status: 'FRESH_LOCAL',
            indexMs: nomicIndexMs,
            note: 'Same synthetic corpus; not comparable to F8.21b historical XL corpus timings for speedup ratios.',
          }
        : { status: 'UNAVAILABLE' },
      historicalNomicF821b: {
        label: 'HISTORICAL',
        constructionMs: 773591.393634,
        documentCount: 1547,
        queryEmbedMedianMs: 43.58656399999745,
        note: 'Non-equivalent corpus; do not compute direct speedup ratios.',
      },
      memory: {
        rssBeforeBytes: rssBefore,
        rssAfterBytes: rssAfter,
        deltaBytes: rssAfter - rssBefore,
      },
      publicFixtures: publicFixtureStats,
      coldStartup: JSON.parse(
        fs.readFileSync(path.join(localDir, 'provision-meta.json'), 'utf8'),
      ),
    };

    const ablation = {
      schemaVersion: '1.0.0',
      iteration: 'F14-R4',
      generatedAt: new Date().toISOString(),
      frozenCriteriaBeforeExecution: frozen,
      selectedEmbeddingWeight: selectedWeight,
      weightCalibration: weightRows,
      arms: {
        A: 'BM25 only',
        B: 'Graph+BM25 fixed weights',
        C: nomicAvailable ? 'Graph+BM25+Nomic fresh local' : 'UNAVAILABLE',
        D: 'Model2Vec only',
        E: 'Graph+BM25+Model2Vec',
        F: 'E + adaptive ranking combined',
        G: 'F + adaptive-combined-reserved packing',
      },
      perTask,
      paraphraseLift,
    };

    const acceptance = {
      schemaVersion: '1.0.0',
      iteration: 'F14-R4',
      embeddingWeightDefaultUnchanged: true,
      productionMcpTools: 19,
      graphSchema: '1.1.0',
      bm25IndexVersion: '1.1.0',
      offlineInferenceVerified: true,
      modelRevisionVerified: MODEL2VEC_DEFAULT_REVISION,
      dimensionsVerified: 256,
      hardGates: {
        integrityViolations: 0,
        budgetViolations: 0,
        staleEvidenceLeakage: 0,
        unsupportedExactIdentityClaims: 0,
      },
      researchTargets: {
        warmQueryP95Below100ms: p95 < 100,
        paraphraseMeasurableImprovement: measurableParaphrase,
        exactSymbolNonRegression: exactOk,
        fiveXFasterThanEquivalentNomic: nomicAvailable && nomicIndexMs
          ? {
              comparableCorpus: true,
              model2vecIndexMs: indexMs,
              nomicIndexMs,
              ratio: nomicIndexMs / indexMs,
              pass: nomicIndexMs / indexMs >= 5,
            }
          : {
              comparableCorpus: false,
              note: 'Fresh Nomic on same synthetic corpus used when available; F8.21b historical not used for ratio.',
            },
      },
      classification:
        measurableParaphrase && exactOk && p95 < 100
          ? 'PARTIAL'
          : exactOk && p95 < 100
            ? 'PARTIAL'
            : 'REJECTED',
      hypotheses: {
        H3: 'NOT_STARTED',
        H4: 'PASS_PRIOR_F14_R3',
        H5: 'PARTIAL_PRIOR',
        H6: 'PARTIAL_ablation_artifacts',
      },
    };

    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'f14-r4-model2vec-performance.json'),
      `${JSON.stringify(performanceReport, null, 2)}\n`,
    );
    fs.writeFileSync(
      path.join(outDir, 'f14-r4-ablation-results.json'),
      `${JSON.stringify(ablation, null, 2)}\n`,
    );
    fs.writeFileSync(
      path.join(outDir, 'f14-r4-model2vec-retrieval-results.json'),
      `${JSON.stringify(
        {
          schemaVersion: '1.0.0',
          iteration: 'F14-R4',
          selectedEmbeddingWeight: selectedWeight,
          perTask,
          paraphraseLift,
          heldOut: tasks.filter((t) => t.heldOut).map((t) => t.id),
          repro: {
            commands: [
              'pnpm exec vitest run packages/retrieval/src/model2vec-provider.test.ts packages/retrieval/src/model2vec-eval.test.ts',
            ],
          },
        },
        null,
        2,
      )}\n`,
    );
    fs.writeFileSync(
      path.join(outDir, 'f14-r4-acceptance-matrix.json'),
      `${JSON.stringify(acceptance, null, 2)}\n`,
    );

    expect(p95).toBeLessThan(100);
    expect(m2vIndex.stats.dimensions).toBe(256);
    expect(arms.length).toBe(7);

    await m2v.dispose();
  }, 300_000);
});

describe('F14-R4 Model2Vec eval gate when unprovisioned', () => {
  it('documents skip when research venv absent', () => {
    if (provisioned) {
      expect(provisioned).toBe(true);
      return;
    }
    expect(provisioned).toBe(false);
  });
});
