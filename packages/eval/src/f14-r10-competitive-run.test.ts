import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assertProductionMcpUnchanged,
  benchmarkAdapterAssemblyOptions,
  benchmarkFeatureAccessMatrix,
  F14_R10_BENCHMARK_ADAPTER_VERSION,
} from './f14-r10-benchmark-mcp-adapter.js';
import { F14_R10_PRIMARY_CANDIDATE } from './f14-r10-competitive-prep.js';
import { shouldSkipCanonicalCompetitivePrepWrites } from './f14-r10-competitive-prep.js';
import {
  buildRunManifest,
  competitiveArmCatalog,
  F14_R10_NORMALIZATION_POLICY,
  revisedLiveAgentBudgetFromMeasuredPayloads,
} from './f14-r10-competitive-run.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const outDir = path.join(repoRoot, 'docs/iterations');

function gitHead(): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

describe('F14-R10.2 competitive run harness', () => {
  it('preserves Arm D freeze and production MCP invariants', () => {
    expect(F14_R10_PRIMARY_CANDIDATE.packingPolicy).toBe('adaptive-combined');
    expect(F14_R10_PRIMARY_CANDIDATE.representation).toBe('compact');
    expect(F14_R10_PRIMARY_CANDIDATE.embeddingWeight).toBe(0);
    expect(F14_R10_PRIMARY_CANDIDATE.rankingMode).toBe('off');
    assertProductionMcpUnchanged(19);
    expect(() => assertProductionMcpUnchanged(18)).toThrow(/19/);
  });

  it('documents feature access channels without claiming library-only as product', () => {
    const rows = benchmarkFeatureAccessMatrix();
    expect(rows.length).toBeGreaterThan(5);
    const optimized = rows.find((r) => r.feature.includes('optimized reference'));
    expect(optimized?.liveAgentClaimAllowed).toBe(false);
    expect(optimized?.channels).toContain('library-harness-only');
    const opts = benchmarkAdapterAssemblyOptions({ optimizedRefs: true, simulatedSessionAck: true });
    expect(opts.representation).toBe('compact');
    expect(opts.optimizedRefs).toBe(true);
    expect(opts.simulatedSessionAck).toBe(true);
    expect(F14_R10_BENCHMARK_ADAPTER_VERSION).toBe('1.0.0');
  });

  it('revises live-agent budget for seven arms with verified gpt-5-mini rates', () => {
    const budget = revisedLiveAgentBudgetFromMeasuredPayloads({
      meanPayloadTokensByArm: {
        A: 1500,
        B: 1531,
        C: 1531,
        D: 1132,
        E: 6000,
        F: 4000,
        G: 5000,
      },
    });
    expect(budget.model).toBe('gpt-5-mini');
    expect(budget.assumptions.pilotArms).toBe(7);
    expect(budget.pilot.runs).toBe(105);
    expect(budget.assumptions.usdPerMInput).toBe(0.25);
    expect(budget.assumptions.usdPerMCachedInput).toBe(0.025);
    expect(budget.assumptions.usdPerMOutput).toBe(2.0);
    expect(budget.pilot.hardSpendingCeilingUsd).toBeGreaterThanOrEqual(15);
    expect(budget.pilot.stopConditions.length).toBeGreaterThanOrEqual(3);
  });

  it('writes run manifest shape and verifies iteration deliverables exist', () => {
    const head = gitHead();
    const manifest = buildRunManifest({ gitHead: head, productionToolCount: 19 });
    expect(manifest.arms.map((a) => a.id)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
    expect(competitiveArmCatalog().find((a) => a.id === 'A')?.deterministic).toBe(false);
    expect(F14_R10_NORMALIZATION_POLICY.primaryComparisonUnit).toBe('file-path');

    const required = [
      'f14-r10-provisioning-report.md',
      'f14-r10-reference-inventory.json',
      'f14-r10-capability-matrix.json',
      'f14-r10-task-dataset.json',
      'f14-r10-l0-correctness-results.json',
      'f14-r10-l1-retrieval-results.json',
      'f14-r10-performance-results.json',
      'f14-r10-optimization-ablation-results.json',
      'f14-r10-competitive-benchmark-report.md',
      'f14-r10-acceptance-matrix.json',
      'f14-r10-live-agent-pilot-approval.md',
    ];
    for (const name of required) {
      expect(fs.existsSync(path.join(outDir, name)), name).toBe(true);
    }

    const acceptance = JSON.parse(
      fs.readFileSync(path.join(outDir, 'f14-r10-acceptance-matrix.json'), 'utf8'),
    ) as {
      verdict: string;
      deterministicVerdict?: string;
      dataset: { fixtureTasks: number; publicTasks: number };
    };
    // Tip verdict advances across R10.2 → R10.3 → R11 → R12; deterministic closure remains recorded.
    const deterministicOk =
      acceptance.verdict === 'F14_R10_DETERMINISTIC_BENCHMARK_COMPLETE' ||
      acceptance.deterministicVerdict === 'F14_R10_DETERMINISTIC_BENCHMARK_COMPLETE' ||
      acceptance.verdict === 'F14_R10_LIVE_AGENT_PILOT_BLOCKED' ||
      acceptance.verdict === 'F14_R11_CONSOLIDATION_COMPLETE' ||
      acceptance.verdict === 'F14_R12_DEVELOP_INTEGRATION_COMPLETE' ||
      acceptance.verdict === 'F14_R12_DEVELOP_INTEGRATION_PARTIAL';
    expect(deterministicOk).toBe(true);
    expect(acceptance.dataset.fixtureTasks).toBeGreaterThanOrEqual(50);
    expect(acceptance.dataset.publicTasks).toBeGreaterThanOrEqual(50);

    const dataset = JSON.parse(
      fs.readFileSync(path.join(outDir, 'f14-r10-task-dataset.json'), 'utf8'),
    ) as { taskCount: number; heldOutFrozenBeforeFinalComparison: boolean };
    expect(dataset.taskCount).toBeGreaterThanOrEqual(100);
    expect(dataset.heldOutFrozenBeforeFinalComparison).toBe(true);
  });

  it('does not authorize canonical prep writes after frozen R10/R11/R12 acceptance tips', () => {
    expect(
      shouldSkipCanonicalCompetitivePrepWrites({
        verdict: 'F14_R10_DETERMINISTIC_BENCHMARK_COMPLETE',
      }),
    ).toBe(true);
    expect(
      shouldSkipCanonicalCompetitivePrepWrites({
        deterministicVerdict: 'F14_R10_DETERMINISTIC_BENCHMARK_COMPLETE',
        verdict: 'F14_R11_CONSOLIDATION_COMPLETE',
      }),
    ).toBe(true);
    expect(
      shouldSkipCanonicalCompetitivePrepWrites({
        verdict: 'F14_R12_DEVELOP_INTEGRATION_PARTIAL',
      }),
    ).toBe(true);
    expect(
      shouldSkipCanonicalCompetitivePrepWrites({
        verdict: 'F14_R10_BENCHMARK_READY_FOR_PROVISIONING',
      }),
    ).toBe(false);
  });
});
