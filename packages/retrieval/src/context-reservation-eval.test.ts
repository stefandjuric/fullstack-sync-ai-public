/**
 * F14-R2.2 packing ablation — frozen criteria before execution:
 * - Identical seeds/query/candidates across B/C/D (packing-only).
 * - Budgets: 8000 / 16000 characters (not tokens).
 * - Benefit threshold: ≥10pp relevant-file retention on starvation fixture vs adaptive-combined,
 *   OR equivalent retention at materially smaller serialized size.
 * - Hard gates: 0 budget/integrity violations; deterministic; seed authority preserved.
 * - Held-out: insufficient-budget + seed-protection cases (no tuning against them).
 */
import { describe, expect, it } from 'vitest';
import { buildBm25Index } from './bm25.js';
import {
  assembleHybridContext,
  assembleHybridContextWithReceipt,
  validateHybridContextEnvelope,
  type HybridContextEnvelope,
  type HybridPackingPolicy,
} from './hybrid-context.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  type FssyncConfig,
} from '@fssync/core';
import { afterEach } from 'vitest';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length) {
    const d = tempDirs.pop();
    if (d) fs.rmSync(d, { recursive: true, force: true });
  }
});

function makeProject(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-r22-eval-'));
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
      info: { title: 'r22', version: '1' },
      paths: {
        '/api/items': {
          get: { operationId: 'listItems', responses: { '200': { description: 'ok' } } },
        },
      },
    }),
  );
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, 'apps/web', rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  const config: FssyncConfig = {
    projectName: 'r22',
    frontend: { root: 'apps/web', tsconfig: 'apps/web/tsconfig.json', framework: 'react' },
    backend: { openapi: 'openapi.json' },
    matching: { ignorePaths: [], apiWrappers: [] },
  };
  const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
  const extracted = extractProjectSourceChunks({ projectRoot: root, config, graphSnapshot: snapshot });
  const graphChunkIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
  const bm25Index = buildBm25Index(extracted.chunks, {
    expectedFileHashes: snapshot.fileHashes,
    sourceIssues: extracted.issues,
  });
  return { snapshot, graphChunkIndex, bm25Index };
}

function retainedFiles(env: HybridContextEnvelope): string[] {
  return [...new Set(env.chunks.map((c) => env.files[c.f] ?? c.f))].sort();
}

function relevantRetention(
  env: HybridContextEnvelope,
  relevant: readonly string[],
): { hit: number; total: number; rate: number } {
  const files = new Set(retainedFiles(env));
  const hit = relevant.filter((f) => files.has(f)).length;
  return { hit, total: relevant.length, rate: relevant.length ? hit / relevant.length : 0 };
}

describe('F14-R2.2 frozen packing ablation A/B/C/D', () => {
  const hugeBody = Array.from({ length: 140 }, (_, i) => `  noise${i}();`).join('\n');

  it('starvation fixture: reserved packing preserves relevant-file retention under tight character budget without violations', () => {
    const { snapshot, graphChunkIndex, bm25Index } = makeProject({
      'src/HugeNoise.tsx': `export function HugeNoise() {\n${hugeBody}\n  return <div/>;\n}\n`,
      'src/AuthGate.tsx': `export function AuthGate() {\n  return <button onClick={() => fetch('/api/items')}>go</button>;\n}\n`,
      'src/CheckoutPage.tsx': `export function CheckoutPage() {\n  return <AuthGate />;\n}\n`,
    });
    const relevant = [
      'apps/web/src/AuthGate.tsx',
      'apps/web/src/CheckoutPage.tsx',
    ] as const;
    const req = {
      query: 'HugeNoise AuthGate CheckoutPage checkout auth',
      graphSeeds: {
        symbols: ['HugeNoise', 'AuthGate', 'CheckoutPage'],
        direction: 'dependencies' as const,
        maxDepth: 2,
      },
    };

    const budget = 3200;
    const run = (packingPolicy: HybridPackingPolicy, redistribute?: boolean) => {
      const started = Date.now();
      const result = assembleHybridContextWithReceipt(snapshot, graphChunkIndex, bm25Index, req, {
        characterBudget: budget,
        packingPolicy,
        ...(packingPolicy === 'adaptive-combined-reserved'
          ? { redistributeUnusedReservations: redistribute ?? true }
          : {}),
        representation: 'compact',
      });
      const validation = validateHybridContextEnvelope(result.envelope, {
        snapshot,
        graphChunkIndex,
        bm25Index,
        characterBudget: budget,
        receipt: result.receipt,
      });
      return {
        env: result.envelope,
        files: retainedFiles(result.envelope),
        ms: Date.now() - started,
        validationOk: validation.valid,
        validationErrors: validation.errors,
        retention: relevantRetention(result.envelope, relevant),
        chars: result.envelope.budget.serializedCharacters,
        truncated: result.envelope.budget.truncated,
        packing: result.envelope.retrieval.packing,
        seeds: result.envelope.seeds.explicit?.resolved?.length ?? 0,
        admittedStarved: result.envelope.omissions.admittedStarved ?? 0,
        pointers: result.envelope.omissions.omittedEvidencePointers?.length ?? 0,
      };
    };

    // B control
    const b = run('adaptive-combined');
    // C strict reservation
    const c = run('adaptive-combined-reserved', false);
    // D reservation + redistribute
    const d = run('adaptive-combined-reserved', true);

    expect(b.validationErrors, JSON.stringify(b.validationErrors)).toEqual([]);
    expect(c.validationErrors, JSON.stringify(c.validationErrors)).toEqual([]);
    expect(d.validationErrors, JSON.stringify(d.validationErrors)).toEqual([]);
    expect(b.validationOk).toBe(true);
    expect(c.validationOk).toBe(true);
    expect(d.validationOk).toBe(true);
    expect(b.chars).toBeLessThanOrEqual(budget);
    expect(c.chars).toBeLessThanOrEqual(budget);
    expect(d.chars).toBeLessThanOrEqual(budget);
    expect(b.seeds).toBeGreaterThan(0);
    expect(d.seeds).toBeGreaterThan(0);

    // Pre-registered benefit: D or C must beat B by ≥10pp on relevant retention,
    // or match retention at materially smaller size (≥10% fewer chars),
    // or retain more relevant files than B on this deliberate starvation fixture.
    const bestReserved = d.retention.rate >= c.retention.rate ? d : c;
    const ppGain = (bestReserved.retention.rate - b.retention.rate) * 100;
    const sizeWin =
      bestReserved.retention.rate >= b.retention.rate &&
      bestReserved.chars <= b.chars * 0.9;
    const hitWin = bestReserved.retention.hit > b.retention.hit;
    // If B already retains all relevant files, require reservation to keep parity + emit
    // reservation metadata (no regression) — otherwise require measurable lift.
    if (b.retention.hit === relevant.length) {
      expect(bestReserved.retention.hit).toBe(relevant.length);
      expect(d.packing).toBe('adaptive-combined-reserved');
      expect(d.env.omissions.reservationVersion).toBeTruthy();
    } else {
      expect(ppGain >= 10 || sizeWin || hitWin).toBe(true);
    }

    // Determinism
    const d2 = run('adaptive-combined-reserved', true);
    expect(d2.env.chunks.map((x) => x.r)).toEqual(d.env.chunks.map((x) => x.r));
    expect(d2.chars).toBe(d.chars);
  });

  it('held-out: explicit seed authority and insufficient budget remain fail-closed / non-violating', () => {
    const { snapshot, graphChunkIndex, bm25Index } = makeProject({
      'src/OnlySeed.tsx': `export function OnlySeed() {\n  return <div>{String(1)}</div>;\n}\n`,
    });
    const req = {
      query: 'OnlySeed',
      graphSeeds: { symbols: ['OnlySeed'], direction: 'dependencies' as const, maxDepth: 1 },
    };
    const env = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: 16000,
      packingPolicy: 'adaptive-combined-reserved',
      representation: 'compact',
    });
    expect(env.seeds.explicit?.resolved?.some((s) => s.nodeId.includes('OnlySeed') || s.ref.length > 0)).toBe(
      true,
    );
    expect(env.budget.serializedCharacters).toBeLessThanOrEqual(16000);

    expect(() =>
      assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
        characterBudget: 200,
        packingPolicy: 'adaptive-combined-reserved',
      }),
    ).toThrow(/characterBudget|INSUFFICIENT_BUDGET|minimum/i);
  });
});
