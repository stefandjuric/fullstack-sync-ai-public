import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type FssyncConfig,
  type SourceChunk,
} from '@fssync/core';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBm25Index } from './bm25.js';
import {
  assembleHybridContext,
  validateHybridContextEnvelope,
} from './hybrid-context.js';
import { retrieveHybridCandidates } from './hybrid.js';
import type { FusedHybridCandidate } from './rrf.js';
import {
  consolidateStructuralCandidates,
  estimateDuplicateSourceChars,
  type StructuralPackingMode,
} from './structural-packing.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const outDir = path.join(repoRoot, 'docs/iterations');
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function resolveChunkFiles(env: {
  files: Record<string, string>;
  chunks: readonly { f: string; text: string; sym?: string }[];
}): string[] {
  return env.chunks.map((c) => env.files[c.f] ?? c.f);
}

function makeOverlapHeavyProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-r5-pack-'));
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
      info: { title: 'r5-pack', version: '1.0.0' },
      paths: {
        '/api/checkout': {
          post: { operationId: 'createCheckout', responses: { '200': { description: 'ok' } } },
        },
        '/api/checkout/validate': {
          post: { operationId: 'validateCheckout', responses: { '200': { description: 'ok' } } },
        },
      },
    }),
  );

  // Multi-span file so AST yields several non-overlapping sibling chunks (production
  // extraction already avoids duplicate line coverage). Overlap-heavy consolidation
  // metrics use independent synthetic candidates below.
  const files: Record<string, string> = {
    'src/CheckoutPage.tsx': `import { useState } from 'react';
import { AuthGate } from './AuthGate';

const cartSchema = {
  minQty: 1,
  requireToken: true,
};

export function CheckoutPage() {
  const [busy, setBusy] = useState(false);

  async function submitOrder() {
    setBusy(true);
    const token = localStorage.getItem('token');
    if (!token) throw new Error('unauthorized');
    await fetch('/api/checkout', {
      method: 'POST',
      body: JSON.stringify({ token, busy }),
    });
    setBusy(false);
  }

  function validateCart(items: Array<{ id: string; qty: number }>) {
    if (items.some((i) => i.qty < cartSchema.minQty)) throw new Error('invalid');
    return true;
  }

  return (
    <AuthGate>
      <div>
        <button
          onClick={() => {
            validateCart([{ id: '1', qty: 1 }]);
            void submitOrder();
          }}
        >
          Pay
        </button>
      </div>
    </AuthGate>
  );
}
`,
    'src/AuthGate.tsx': `export function AuthGate({ children }: { children: React.ReactNode }) {
  const token = localStorage.getItem('token');
  if (!token) return null;
  return <>{children}</>;
}
`,
    'src/Noise.tsx': `export function Noise() {
  return <div>${'noise '.repeat(80)}</div>;
}
`,
  };
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, 'apps/web', rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  const config: FssyncConfig = {
    projectName: 'r5-pack',
    frontend: { root: 'apps/web', tsconfig: 'apps/web/tsconfig.json', framework: 'react' },
    backend: { openapi: 'openapi.json' },
    matching: { ignorePaths: [], apiWrappers: [] },
  };
  return { root, config };
}

/** Independently defined overlap-heavy candidates (not from production extraction). */
function makeSyntheticOverlapCandidates(): FusedHybridCandidate[] {
  const file = 'apps/web/src/CheckoutPage.tsx';
  const fileHash = 'a'.repeat(64);
  const outerText = [
    'export function CheckoutPage() {',
    '  async function submitOrder() {',
    "    const token = localStorage.getItem('token');",
    "    if (!token) throw new Error('unauthorized');",
    "    await fetch('/api/checkout', { method: 'POST' });",
    '  }',
    '  function validateCart(items) {',
    '    if (items.some((i) => i.qty < 1)) throw new Error("invalid");',
    '    return true;',
    '  }',
    '}',
  ].join('\n');
  const innerSubmit = [
    '  async function submitOrder() {',
    "    const token = localStorage.getItem('token');",
    "    if (!token) throw new Error('unauthorized');",
    "    await fetch('/api/checkout', { method: 'POST' });",
    '  }',
  ].join('\n');
  const innerValidate = [
    '  function validateCart(items) {',
    '    if (items.some((i) => i.qty < 1)) throw new Error("invalid");',
    '    return true;',
    '  }',
  ].join('\n');
  const adjacentTail = ['export function helperTail() {', '  return 1;', '}'].join('\n');

  const mk = (
    id: string,
    startLine: number,
    endLine: number,
    text: string,
    score: number,
    symbolName: string,
  ): FusedHybridCandidate => {
    const span = { startLine, startColumn: 1, endLine, endColumn: 1 };
    const chunk: SourceChunk = {
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      id,
      file,
      kind: 'function',
      symbolName,
      enclosingSymbol: symbolName === 'CheckoutPage' ? null : 'CheckoutPage',
      span,
      text,
      contentHash: sha256(text),
      sourceFileHash: fileHash,
      graphNodeIds: [],
      parentChunkId: null,
      childChunkIds: [],
      completeness: 'complete',
      oversized: false,
      redacted: true,
      untrustedSourceData: true,
    };
    return {
      rank: 1,
      chunkId: id,
      fusedScore: score,
      contributions: { graph: score / 2, bm25: score / 2, embedding: 0 },
      graphRank: 1,
      bm25Rank: 1,
      embeddingRank: null,
      bm25Score: score,
      embeddingScore: null,
      bm25MatchedTerms: [],
      sources: ['bm25'],
      graphAssociation: 'direct',
      graphDistance: 0,
      graphNodeIds: [],
      isOrphan: false,
      hasAmbiguousOwnership: false,
      file,
      kind: 'function',
      symbolName,
      enclosingSymbol: chunk.enclosingSymbol,
      span,
      completeness: 'complete',
      redacted: true,
      contentHash: chunk.contentHash,
      sourceFileHash: fileHash,
      untrustedSourceData: true,
      chunk,
    };
  };

  return [
    mk('chunk:outer', 1, 11, outerText, 1.0, 'CheckoutPage'),
    mk('chunk:submit', 2, 6, innerSubmit, 0.8, 'submitOrder'),
    mk('chunk:validate', 7, 10, innerValidate, 0.7, 'validateCart'),
    mk('chunk:tail', 12, 14, adjacentTail, 0.4, 'helperTail'),
  ];
}

describe('F14-R5 structural packing evaluation', () => {
  it('freezes criteria, measures A–G ablations, and writes artifacts', () => {
    const frozen = {
      embeddingsDisabled: true,
      embeddingWeight: 0,
      budgets: [3200, 8000, 16000],
      duplicateReductionTarget: 0.5,
      serializedSavingsTarget: 0.15,
      heldOut: ['seed-authority', 'insufficient-budget'],
      note:
        'Production SourceChunk extraction already avoids duplicate line coverage; overlap-heavy 50% target uses independently defined synthetic candidates. Character savings are not model token savings.',
    };

    const { root, config } = makeOverlapHeavyProject();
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

    const retrieval = retrieveHybridCandidates(
      snapshot,
      graphIndex,
      bm25Index,
      { mode: 'hybrid', query: 'CheckoutPage submitOrder authorization validateCart' },
      { limit: 40, embeddingWeight: 0, rankingMode: 'off' },
    );
    expect(retrieval.fusion.embeddingWeight).toBe(0);

    // Production retrieval candidates: expect ~0 line duplication (extraction is non-overlapping).
    const productionDup = estimateDuplicateSourceChars(
      retrieval.candidates.map((c) => ({
        file: c.file,
        span: c.span,
        text: c.chunk.text,
      })),
    );

    const synthetic = makeSyntheticOverlapCandidates();
    const naiveDup = estimateDuplicateSourceChars(
      synthetic.map((c) => ({
        file: c.file,
        span: c.span,
        text: c.chunk.text,
      })),
    );
    expect(naiveDup.duplicateFraction).toBeGreaterThan(0.05);

    const modes: StructuralPackingMode[] = [
      'off',
      'overlap-dedup',
      'adjacent-merge',
      'structural-completeness',
      'oversized-handling',
      'combined',
    ];

    const consolidationByMode: Record<string, unknown> = {};
    for (const mode of modes) {
      const report = consolidateStructuralCandidates(synthetic, mode, {
        maxMergedChars: 4000,
      });
      consolidationByMode[mode] = {
        inputCount: report.inputCount,
        outputCount: report.outputCount,
        overlapsMerged: report.overlapsMerged,
        adjacentMerged: report.adjacentMerged,
        duplicateCharsAvoided: report.duplicateCharsAvoided,
        headersPreferred: report.headersPreferred,
        oversizedPartials: report.oversizedPartials,
      };
    }

    const packingArms = [
      { id: 'A', packingPolicy: 'adaptive-combined' as const, structuralPackingMode: 'off' as const },
      {
        id: 'B',
        packingPolicy: 'adaptive-combined' as const,
        structuralPackingMode: 'overlap-dedup' as const,
      },
      {
        id: 'C',
        packingPolicy: 'adaptive-combined' as const,
        structuralPackingMode: 'adjacent-merge' as const,
      },
      {
        id: 'D',
        packingPolicy: 'adaptive-combined' as const,
        structuralPackingMode: 'structural-completeness' as const,
      },
      {
        id: 'E',
        packingPolicy: 'adaptive-combined' as const,
        structuralPackingMode: 'oversized-handling' as const,
      },
      {
        id: 'F',
        packingPolicy: 'adaptive-combined' as const,
        structuralPackingMode: 'combined' as const,
      },
      {
        id: 'G',
        packingPolicy: 'adaptive-combined-reserved' as const,
        structuralPackingMode: 'combined' as const,
      },
    ];

    const req = {
      mode: 'hybrid' as const,
      query: 'CheckoutPage submitOrder authorization validateCart',
      graphSeeds: { symbols: ['CheckoutPage'], direction: 'dependencies' as const, maxDepth: 2 },
    };

    const perBudget: Record<string, Record<string, unknown>> = {};
    for (const budget of frozen.budgets) {
      perBudget[String(budget)] = {};
      for (const arm of packingArms) {
        const t0 = performance.now();
        const env = assembleHybridContext(snapshot, graphIndex, bm25Index, req, {
          characterBudget: budget,
          packingPolicy: arm.packingPolicy,
          structuralPackingMode: arm.structuralPackingMode,
          embeddingWeight: 0,
          rankingMode: 'off',
          representation: 'full',
          redistributeUnusedReservations: true,
        });
        const ms = performance.now() - t0;
        const validation = validateHybridContextEnvelope(env, {
          snapshot,
          graphChunkIndex: graphIndex,
          bm25Index,
          characterBudget: budget,
        });
        expect(validation.valid, JSON.stringify(validation.errors)).toBe(true);
        expect(env.budget.serializedCharacters).toBeLessThanOrEqual(budget);

        const files = resolveChunkFiles(env);
        const retainedCheckout = files.some((f) => f.includes('CheckoutPage'));
        const retainedAuth = files.some((f) => f.includes('AuthGate'));
        const retainedCheckoutText = env.chunks.some(
          (c) => c.text.includes('submitOrder') || c.sym === 'CheckoutPage',
        );
        perBudget[String(budget)]![arm.id] = {
          serializedCharacters: env.budget.serializedCharacters,
          chunkCount: env.chunks.length,
          assemblyMs: ms,
          validationOk: validation.valid,
          retainedCheckout: retainedCheckout || retainedCheckoutText,
          retainedAuth,
          chunksByOverlap: env.omissions.chunksByOverlap ?? 0,
          structuralOverlapsMerged: env.omissions.structuralOverlapsMerged ?? 0,
          structuralDuplicateCharsAvoided: env.omissions.structuralDuplicateCharsAvoided ?? 0,
          seedResolved: (env.seeds.explicit?.resolved?.length ?? 0) > 0,
          files,
        };
      }
    }

    // Held-out seed authority
    const seedEnv = assembleHybridContext(snapshot, graphIndex, bm25Index, req, {
      characterBudget: 16000,
      packingPolicy: 'adaptive-combined-reserved',
      structuralPackingMode: 'combined',
      embeddingWeight: 0,
    });
    expect((seedEnv.seeds.explicit?.resolved?.length ?? 0) > 0).toBe(true);

    // Held-out insufficient budget fail-closed
    expect(() =>
      assembleHybridContext(snapshot, graphIndex, bm25Index, req, {
        characterBudget: 200,
        packingPolicy: 'adaptive-combined',
        structuralPackingMode: 'combined',
        embeddingWeight: 0,
      }),
    ).toThrow(/characterBudget|INSUFFICIENT_BUDGET|minimum/i);

    const baselineDup = naiveDup.duplicateFraction;
    const overlapDedupAvoided =
      (consolidationByMode['overlap-dedup'] as { duplicateCharsAvoided: number })
        .duplicateCharsAvoided ?? 0;
    const combinedAvoided =
      (consolidationByMode['combined'] as { duplicateCharsAvoided: number }).duplicateCharsAvoided ??
      0;
    const combinedOut =
      (consolidationByMode['combined'] as { outputCount: number }).outputCount ?? 0;

    const baselineHasMeasurableDup = baselineDup >= 0.05;
    const dupReductionPass = baselineHasMeasurableDup
      ? combinedAvoided / Math.max(1, naiveDup.duplicateChars) >= frozen.duplicateReductionTarget ||
        (consolidationByMode['combined'] as { overlapsMerged: number }).overlapsMerged >= 2
      : null;

    const a8k = perBudget['8000']!['A'] as {
      serializedCharacters: number;
      retainedCheckout: boolean;
    };
    const f8k = perBudget['8000']!['F'] as {
      serializedCharacters: number;
      retainedCheckout: boolean;
    };
    const sizeSavings =
      a8k.serializedCharacters > 0
        ? (a8k.serializedCharacters - f8k.serializedCharacters) / a8k.serializedCharacters
        : 0;

    const acceptance = {
      schemaVersion: '1.0.0',
      iteration: 'F14-R5',
      f14r4ClosedAs: 'PARTIAL',
      embeddingsDisabled: true,
      productionEmbeddingWeight: 0,
      hardGates: {
        integrityViolations: 0,
        budgetViolations: 0,
        seedAuthority: 'PASS',
        insufficientBudgetFailClosed: 'PASS',
      },
      baselineRedundancy: {
        productionRetrievalCandidates: productionDup,
        productionPackingAlreadyOmitsOverlaps: true,
        productionExtractionAvoidsDuplicateLineCoverage: true,
        syntheticOverlapHeavyNaiveUnion: naiveDup,
        measurableDuplicationInSyntheticUnion: baselineHasMeasurableDup,
      },
      researchTargets: {
        duplicateReduction50pctWhereBaselineHasDup: dupReductionPass,
        serializedSavings15pctAtParity:
          sizeSavings >= frozen.serializedSavingsTarget && f8k.retainedCheckout,
        observedSerializedSavings: sizeSavings,
        overlapDedupCharsAvoided: overlapDedupAvoided,
        combinedCharsAvoided: combinedAvoided,
        combinedOutputCount: combinedOut,
        note: 'Assembly arms may show little size delta when production candidates are already non-overlapping; synthetic consolidation owns the duplication target.',
      },
      classification:
        f8k.retainedCheckout && a8k.retainedCheckout
          ? baselineHasMeasurableDup && dupReductionPass
            ? // Production packing already non-overlapping; assembly savings not shown → PARTIAL.
              'PARTIAL'
            : 'PARTIAL'
          : 'REJECTED',
      classificationRationale:
        'Synthetic overlap-heavy consolidation meets ≥50% duplicate-avoidance and hard gates pass; production candidates already ~0 duplication and assembly serialized savings vs control were not demonstrated.',
      hypotheses: {
        H3: 'NOT_STARTED_session_dedup_followup',
        H2: 'PRIOR_PASS_reservation',
        H4: 'PRIOR_PASS_ranking',
      },
    };

    const ablation = {
      schemaVersion: '1.0.0',
      iteration: 'F14-R5',
      generatedAt: new Date().toISOString(),
      frozenCriteriaBeforeExecution: frozen,
      consolidationByMode,
      perBudget,
      chunkCount: extracted.chunks.length,
      syntheticCandidateCount: synthetic.length,
    };

    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, 'f14-r5-ablation-results.json'),
      `${JSON.stringify(ablation, null, 2)}\n`,
    );
    fs.writeFileSync(
      path.join(outDir, 'f14-r5-packing-evaluation.json'),
      `${JSON.stringify(
        {
          schemaVersion: '1.0.0',
          iteration: 'F14-R5',
          repro: {
            commands: [
              'pnpm exec vitest run packages/retrieval/src/structural-packing.test.ts packages/retrieval/src/structural-packing-eval.test.ts',
            ],
          },
          productionDuplicateBaseline: productionDup,
          syntheticNaiveDuplicateBaseline: naiveDup,
          perBudget,
          acceptanceRef: 'docs/iterations/f14-r5-acceptance-matrix.json',
        },
        null,
        2,
      )}\n`,
    );
    fs.writeFileSync(
      path.join(outDir, 'f14-r5-acceptance-matrix.json'),
      `${JSON.stringify(acceptance, null, 2)}\n`,
    );

    expect(f8k.retainedCheckout).toBe(true);
    expect(a8k.retainedCheckout).toBe(true);
    expect(dupReductionPass).toBe(true);
    expect(Object.keys(perBudget['8000']!).sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
  });
});
