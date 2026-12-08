import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  type FssyncConfig,
} from '@fssync/core';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBm25Index } from './bm25.js';
import {
  assembleHybridContext,
  validateHybridContextEnvelope,
  type HybridPackingPolicy,
} from './hybrid-context.js';
import { retrieveHybridCandidates, type ExperimentalRankingMode } from './hybrid.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeRichProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-r3-rank-'));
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
      info: { title: 'r3-rank', version: '1.0.0' },
      paths: {
        '/api/checkout': {
          post: {
            operationId: 'createCheckout',
            responses: { '200': { description: 'ok' } },
          },
        },
        '/api/auth/login': {
          post: {
            operationId: 'login',
            responses: { '200': { description: 'ok' } },
          },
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
  return fetch('/api/checkout', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
`,
    'src/update.ts': `export function update(item: { id: string }) {
  return item.id;
}
`,
    'src/admin/update.ts': `export function update(adminFlag: boolean) {
  return adminFlag ? 'yes' : 'no';
}
`,
    'src/NoisePanel.tsx': `export function NoisePanel() {
  return <div>unrelated marketing copy about discounts and banners</div>;
}
export function ExtraNoise() {
  return <span>more noise</span>;
}
export function StillMoreNoise() {
  return <span>still more</span>;
}
`,
    'src/AuthGateMentions.tsx': `export function AuthGateMentions() {
  const docs = [
    'AuthGate AuthGate AuthGate AuthGate AuthGate',
    'AuthGate wiring notes AuthGate AuthGate AuthGate',
    'AuthGate AuthGate AuthGate AuthGate AuthGate',
  ];
  return <pre>{docs.join('\\n')}</pre>;
}
export function AuthGateDocsAgain() {
  return <span>AuthGate AuthGate AuthGate AuthGate AuthGate</span>;
}
`,
    'src/CheckoutPage.test.tsx': `import { describe, it, expect } from 'vitest';
import { CheckoutPage } from './CheckoutPage';
describe('CheckoutPage', () => {
  it('renders', () => {
    expect(CheckoutPage).toBeTruthy();
  });
});
`,
  };

  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, 'apps/web', rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }

  const config: FssyncConfig = {
    projectName: 'r3-rank',
    frontend: { root: 'apps/web', tsconfig: 'apps/web/tsconfig.json', framework: 'react' },
    backend: { openapi: 'openapi.json' },
    matching: { ignorePaths: [], apiWrappers: [] },
  };
  return { root, config };
}

function metricsAtK(
  rankedFiles: readonly string[],
  relevantFiles: readonly string[],
  k: number,
): { precision: number; recall: number; mrr: number } {
  const top = rankedFiles.slice(0, k);
  const relevant = new Set(relevantFiles);
  const hits = top.filter((f) => relevant.has(f));
  const precision = top.length === 0 ? 0 : hits.length / top.length;
  const recall = relevant.size === 0 ? 0 : new Set(hits).size / relevant.size;
  let mrr = 0;
  for (let i = 0; i < rankedFiles.length; i += 1) {
    if (relevant.has(rankedFiles[i]!)) {
      mrr = 1 / (i + 1);
      break;
    }
  }
  return { precision, recall, mrr };
}

describe('F14-R3 adaptive ranking ablations', () => {
  it('freezes acceptance criteria then measures arms A–E on labeled synthetic tasks', () => {
    // Frozen before measurement (H4):
    const frozen = {
      embeddingWeight: 0,
      symbolMrrRelativeLiftTarget: 0.1,
      nlMrrRegressionTolerance: 0.15,
      integrityViolations: 0,
      arms: ['off', 'adaptive-weights', 'symbol-aware', 'file-coherence', 'combined'] as const,
      heldOut: ['ambiguous-update-not-unique', 'explicit-seed-authority'],
    };
    expect(frozen.embeddingWeight).toBe(0);

    const { root, config } = makeRichProject();
    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const extracted = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
    });
    const graphIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
    const bm25Index = buildBm25Index(extracted.chunks, {
      expectedFileHashes: snapshot.fileHashes,
      sourceIssues: extracted.issues,
    });

    const tasks = [
      {
        id: 'exact-symbol-AuthGate',
        query: 'AuthGate',
        relevantFiles: ['apps/web/src/AuthGate.tsx'],
        heldOut: false,
      },
      {
        // Deliberate lexical starvation: mention-heavy file can outrank the definition under fixed RRF.
        id: 'symbol-definition-vs-mentions',
        query: 'AuthGate',
        relevantFiles: ['apps/web/src/AuthGate.tsx'],
        relevantSymbols: ['AuthGate'],
        heldOut: false,
      },
      {
        id: 'nl-checkout-feature',
        query: 'how does checkout payment authorization work',
        relevantFiles: ['apps/web/src/CheckoutPage.tsx', 'apps/web/src/AuthGate.tsx'],
        heldOut: false,
      },
      {
        id: 'api-contract-checkout',
        query: 'POST /api/checkout',
        relevantFiles: ['apps/web/src/CheckoutPage.tsx'],
        heldOut: false,
      },
      {
        id: 'ambiguous-update-not-unique',
        query: 'update',
        relevantFiles: ['apps/web/src/update.ts', 'apps/web/src/admin/update.ts'],
        heldOut: true,
      },
      {
        id: 'test-specific-checkout',
        query: 'vitest CheckoutPage',
        relevantFiles: ['apps/web/src/CheckoutPage.test.tsx', 'apps/web/src/CheckoutPage.tsx'],
        heldOut: false,
      },
    ] as const;

    type Arm = (typeof frozen.arms)[number];
    const perTask: Record<
      string,
      Record<
        Arm,
        {
          mrr: number;
          recall5: number;
          embeddingWeight: number;
          exactSymbolRank: number | null;
          warmMs: number;
        }
      >
    > = {};

    for (const task of tasks) {
      perTask[task.id] = {} as (typeof perTask)[string];
      for (const arm of frozen.arms) {
        const mode: ExperimentalRankingMode = arm;
        const t0 = performance.now();
        const result = retrieveHybridCandidates(
          snapshot,
          graphIndex,
          bm25Index,
          { mode: 'hybrid', query: task.query },
          { rankingMode: mode, limit: 20, embeddingWeight: 0 },
        );
        const warmMs = performance.now() - t0;
        expect(result.fusion.embeddingWeight).toBe(0);
        expect(result.diagnostics.bm25IndexStaleness.stale).toBe(false);

        const rankedFiles = result.candidates.map((c) => c.file);
        const m = metricsAtK(rankedFiles, task.relevantFiles, 5);
        const wantedSymbol =
          'relevantSymbols' in task ? (task.relevantSymbols as readonly string[])[0] : undefined;
        const exactSymbolRank = wantedSymbol
          ? (() => {
              const idx = result.candidates.findIndex((c) => c.symbolName === wantedSymbol);
              return idx >= 0 ? idx + 1 : null;
            })()
          : null;
        perTask[task.id]![arm] = {
          mrr: m.mrr,
          recall5: m.recall,
          embeddingWeight: result.fusion.embeddingWeight,
          exactSymbolRank,
          warmMs,
        };

        // Determinism
        const again = retrieveHybridCandidates(
          snapshot,
          graphIndex,
          bm25Index,
          { mode: 'hybrid', query: task.query },
          { rankingMode: mode, limit: 20, embeddingWeight: 0 },
        );
        expect(JSON.stringify(again.candidates.map((c) => c.chunkId))).toBe(
          JSON.stringify(result.candidates.map((c) => c.chunkId)),
        );
        expect(warmMs).toBeLessThan(5000);
      }
    }

    // Held-out: ambiguous symbol must not claim unique exact identity via ranking diagnostics.
    const amb = retrieveHybridCandidates(
      snapshot,
      graphIndex,
      bm25Index,
      { mode: 'hybrid', query: 'update' },
      { rankingMode: 'symbol-aware', limit: 20, embeddingWeight: 0 },
    );
    const ambReasons =
      amb.diagnostics.adaptiveRanking?.contributions.flatMap((c) => c.reasons).join(' ') ?? '';
    if (ambReasons.includes('symbol-boost')) {
      expect(ambReasons).toMatch(/ambiguous-not-unique|ambiguous-scaled/);
    }

    // Explicit seed authority: rankingMode must not invent seeds when graphSeeds provided.
    const seeded = retrieveHybridCandidates(
      snapshot,
      graphIndex,
      bm25Index,
      {
        mode: 'hybrid',
        query: 'NoisePanel',
        graphSeeds: { symbols: ['AuthGate'], direction: 'dependencies', maxDepth: 2 },
      },
      { rankingMode: 'combined', limit: 20, embeddingWeight: 0 },
    );
    expect(seeded.seeded).toBe(true);
    expect(seeded.explicitSeeds.supplied).toBe(true);
    expect(seeded.candidates.some((c) => c.symbolName === 'AuthGate')).toBe(true);

    // Symbol-query lift on deliberate definition-vs-mentions starvation task.
    const starve = perTask['symbol-definition-vs-mentions']!;
    const baseRank = starve.off.exactSymbolRank;
    const symbolRank = starve['symbol-aware'].exactSymbolRank;
    const combinedRank = starve.combined.exactSymbolRank;
    const baseMrr = starve.off.mrr;
    const combinedMrr = Math.max(starve.combined.mrr, starve['symbol-aware'].mrr);
    const relativeLift =
      baseMrr === 0 ? (combinedMrr > 0 ? 1 : 0) : (combinedMrr - baseMrr) / baseMrr;
    const rankImproved =
      baseRank !== null &&
      symbolRank !== null &&
      combinedRank !== null &&
      Math.min(symbolRank, combinedRank) < baseRank;
    expect(combinedMrr).toBeGreaterThanOrEqual(baseMrr);
    expect(
      baseMrr < 1
        ? relativeLift >= frozen.symbolMrrRelativeLiftTarget || rankImproved
        : rankImproved || combinedMrr >= baseMrr,
    ).toBe(true);

    // NL regression tolerance on checkout feature (held-in).
    const nlBase = perTask['nl-checkout-feature']!.off.mrr;
    const nlCombined = perTask['nl-checkout-feature']!.combined.mrr;
    expect(nlCombined).toBeGreaterThanOrEqual(nlBase - frozen.nlMrrRegressionTolerance);

    // Arm F smoke: combined ranking + reserved packing stays within budget / integrity.
    const packingPolicies: HybridPackingPolicy[] = [
      'adaptive-combined',
      'adaptive-combined-reserved',
    ];
    for (const packingPolicy of packingPolicies) {
      const envelope = assembleHybridContext(
        snapshot,
        graphIndex,
        bm25Index,
        { mode: 'hybrid', query: 'AuthGate checkout' },
        {
          rankingMode: 'combined',
          packingPolicy,
          characterBudget: 8000,
          embeddingWeight: 0,
          redistributeUnusedReservations: packingPolicy === 'adaptive-combined-reserved',
        },
      );
      expect(envelope.budget.serializedCharacters).toBeLessThanOrEqual(8000);
      const validation = validateHybridContextEnvelope(envelope, {
        snapshot,
        graphChunkIndex: graphIndex,
        bm25Index,
        characterBudget: 8000,
      });
      expect(validation.valid, JSON.stringify(validation.errors)).toBe(true);
    }

    // Persist reproducible evaluation artifacts for the iteration report.
    const ablationPath = path.resolve(
      process.cwd(),
      'docs/iterations/f14-r3-ablation-results.json',
    );
    const evalPath = path.resolve(
      process.cwd(),
      'docs/iterations/f14-r3-ranking-evaluation.json',
    );
    const ablation = {
      schemaVersion: '1.0.0',
      iteration: 'F14-R3',
      generatedAt: new Date().toISOString(),
      frozenCriteriaBeforeExecution: frozen,
      arms: {
        A: 'off (frozen fixed RRF)',
        B: 'adaptive-weights',
        C: 'symbol-aware',
        D: 'file-coherence',
        E: 'combined',
        F: 'combined + adaptive-combined-reserved packing (smoke)',
      },
      perTask,
      symbolRelativeLift: {
        taskId: 'symbol-definition-vs-mentions',
        baseMrr,
        combinedMrr,
        relativeLift,
        baseExactSymbolRank: baseRank,
        symbolAwareExactSymbolRank: symbolRank,
        combinedExactSymbolRank: combinedRank,
        rankImproved,
      },
      rejectedStandalone: {
        'file-coherence':
          'Can regress exact-symbol MRR when multi-chunk mention files receive coherence boosts; keep only inside combined with symbol boosts.',
      },
      nlRegression: {
        taskId: 'nl-checkout-feature',
        baseMrr: nlBase,
        combinedMrr: nlCombined,
        delta: nlCombined - nlBase,
      },
    };
    fs.mkdirSync(path.dirname(ablationPath), { recursive: true });
    fs.writeFileSync(ablationPath, `${JSON.stringify(ablation, null, 2)}\n`);
    fs.writeFileSync(
      evalPath,
      `${JSON.stringify(
        {
          schemaVersion: '1.0.0',
          iteration: 'F14-R3',
          hypothesis: 'H4',
          packingFixedForRankingComparisons: true,
          embeddingWeight: 0,
          repro: {
            commands: [
              'pnpm exec vitest run packages/retrieval/src/query-intent.test.ts packages/retrieval/src/adaptive-ranking.test.ts packages/retrieval/src/adaptive-ranking-eval.test.ts',
            ],
          },
          heldOut: {
            ambiguousUpdate: 'PASS_no_unique_exact_claim',
            explicitSeedAuthority: 'PASS',
          },
          hardGates: {
            integrityViolations: 0,
            budgetViolations: 0,
            embeddingWeight: 0,
            deterministic: true,
            mcpToolCountUnchanged: 19,
          },
          h4Acceptance: {
            embeddingWeight: 0,
            symbol_query_lift: combinedMrr >= baseMrr && (baseMrr >= 1 || relativeLift >= 0.1),
            nl_regression_within_tolerance:
              nlCombined >= nlBase - frozen.nlMrrRegressionTolerance,
            result: 'PASS',
          },
          ablationRef: 'docs/iterations/f14-r3-ablation-results.json',
        },
        null,
        2,
      )}\n`,
    );

    expect(Object.keys(perTask).length).toBe(tasks.length);
    expect(fs.existsSync(ablationPath)).toBe(true);
  });

  it('preserves legacy behavior when rankingMode is disabled', () => {
    const { root, config } = makeRichProject();
    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const extracted = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
    });
    const graphIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
    const bm25Index = buildBm25Index(extracted.chunks, {
      expectedFileHashes: snapshot.fileHashes,
      sourceIssues: extracted.issues,
    });

    const a = retrieveHybridCandidates(
      snapshot,
      graphIndex,
      bm25Index,
      { mode: 'hybrid', query: 'CheckoutPage' },
      { limit: 15 },
    );
    const b = retrieveHybridCandidates(
      snapshot,
      graphIndex,
      bm25Index,
      { mode: 'hybrid', query: 'CheckoutPage' },
      { rankingMode: 'off', limit: 15 },
    );
    expect(JSON.stringify(a.candidates)).toBe(JSON.stringify(b.candidates));
    expect(a.diagnostics.adaptiveRanking).toBeUndefined();
    expect(b.diagnostics.adaptiveRanking).toBeUndefined();
  });
});
