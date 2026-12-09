/**
 * F14-R10.2 competitive deterministic run helpers.
 *
 * Orchestration that shells out to isolated competitor installs lives under
 * `.local/competitive-benchmark/` (gitignored). This module documents pins,
 * normalization policy, and merges measured artifacts into iteration docs.
 */
import { F14_R10_PRIMARY_CANDIDATE } from './f14-r10-competitive-prep.js';
import {
  assertProductionMcpUnchanged,
  benchmarkFeatureAccessMatrix,
  F14_R10_BENCHMARK_ADAPTER_VERSION,
} from './f14-r10-benchmark-mcp-adapter.js';

export const F14_R10_RUN_VERSION = '1.0.0' as const;

export const F14_R10_NORMALIZATION_POLICY = {
  primaryComparisonUnit: 'file-path' as const,
  nativeUnitsPreserved: true,
  policy: [
    'Semble native unit: source chunk (file + line range).',
    'CodeGraph native unit: symbol node.',
    'DevLens native unit: graph node.',
    'FSSync native unit: graph/BM25 unit id (symbol/file/operation).',
    'Cross-tool Precision/Recall/MRR use definition-file labels mapped from independent source inspection.',
    'File-level and chunk/symbol-level metrics remain distinguishable; native hit lists retained beside normalized scores.',
    'Lack of a specialized capability is not scored as failure in the common-capability ranking.',
  ],
};

export const F14_R10_RESEARCH_ROOT = '.local/competitive-benchmark';

export function competitiveArmCatalog() {
  return [
    { id: 'A', label: 'Agent without code-intel tools', deterministic: false, note: 'L2 live-agent only; no fabricated L0/L1 scores' },
    { id: 'B', label: 'Published FSSync v0.1.0-alpha.1', deterministic: true },
    { id: 'C', label: 'Current development production defaults', deterministic: true },
    { id: 'D', label: 'Frozen optimized candidate', deterministic: true, frozen: F14_R10_PRIMARY_CANDIDATE },
    { id: 'E', label: 'Semble v0.9.0', deterministic: true },
    { id: 'F', label: 'CodeGraph v1.6.7', deterministic: true },
    { id: 'G', label: 'DevLens v1.0.3 (AGPL-3.0 isolated)', deterministic: true },
  ] as const;
}

export function revisedLiveAgentBudgetFromMeasuredPayloads(options: {
  readonly meanPayloadTokensByArm: Readonly<Record<string, number>>;
  readonly pilotTasks?: number;
  readonly repeats?: number;
  /** Include Arm A baseline + B–G that are approved for L2. */
  readonly arms?: readonly string[];
}) {
  // Verified 2026-12-09 from OpenAI public pricing: gpt-5-mini
  const model = 'gpt-5-mini';
  const snapshot = 'verify-on-approval against https://developers.openai.com/api/docs/pricing';
  const usdPerMInput = 0.25;
  const usdPerMCachedInput = 0.025;
  const usdPerMOutput = 2.0;
  const usdPerMReasoning = 0; // gpt-5-mini: no separate reasoning token meter in standard pricing table
  const pilotTasks = options.pilotTasks ?? 5;
  const repeats = options.repeats ?? 3;
  const arms = options.arms ?? ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const avgOutputTokens = 2_500;
  // Conservative: assume 20% cached input after first repeat within an arm
  const cacheHitRateAfterFirst = 0.2;

  let inputTokens = 0;
  let cachedInputTokens = 0;
  let outputTokens = 0;
  for (const arm of arms) {
    const avgIn = options.meanPayloadTokensByArm[arm] ?? 8_000;
    for (let t = 0; t < pilotTasks; t += 1) {
      for (let r = 0; r < repeats; r += 1) {
        outputTokens += avgOutputTokens;
        if (r === 0) {
          inputTokens += avgIn + 2_000; // tool schemas / system overhead approx
        } else {
          const cached = Math.floor((avgIn + 2_000) * cacheHitRateAfterFirst);
          cachedInputTokens += cached;
          inputTokens += avgIn + 2_000 - cached;
        }
      }
    }
  }

  const estimatedUsd =
    (inputTokens / 1_000_000) * usdPerMInput +
    (cachedInputTokens / 1_000_000) * usdPerMCachedInput +
    (outputTokens / 1_000_000) * usdPerMOutput +
    (0 / 1_000_000) * usdPerMReasoning;

  const runs = pilotTasks * arms.length * repeats;
  return {
    model,
    pricingSnapshotNote: snapshot,
    pricingVerifiedAt: '2026-12-09',
    assumptions: {
      usdPerMInput,
      usdPerMCachedInput,
      usdPerMOutput,
      usdPerMReasoning,
      pilotTasks,
      pilotArms: arms.length,
      arms: [...arms],
      repeats,
      cacheHitRateAfterFirst,
      avgOutputTokens,
      meanPayloadTokensByArm: options.meanPayloadTokensByArm,
      note: 'No external inference executed in F14-R10.2. Ceiling includes 1.5x contingency.',
    },
    pilot: {
      runs,
      estimatedInputTokens: inputTokens,
      estimatedCachedInputTokens: cachedInputTokens,
      estimatedOutputTokens: outputTokens,
      estimatedReasoningTokens: 0,
      estimatedUsd: Number(estimatedUsd.toFixed(2)),
      hardSpendingCeilingUsd: Number(Math.max(15, estimatedUsd * 1.5).toFixed(2)),
      stopConditions: [
        'Stop if cumulative spend reaches hardSpendingCeilingUsd',
        'Stop on any private-data or credential exposure incident',
        'Stop if a competitor requires transmitting corpus to an external service',
        'Stop after pilotTasks complete for all arms; do not expand without new approval',
      ],
    },
  };
}

export function buildRunManifest(options: {
  readonly gitHead: string;
  readonly productionToolCount?: number;
}) {
  assertProductionMcpUnchanged(options.productionToolCount ?? 19);
  return {
    schemaVersion: F14_R10_RUN_VERSION,
    iteration: 'F14-R10.2',
    gitHead: options.gitHead,
    researchRoot: F14_R10_RESEARCH_ROOT,
    normalizationPolicy: F14_R10_NORMALIZATION_POLICY,
    arms: competitiveArmCatalog(),
    benchmarkAdapterVersion: F14_R10_BENCHMARK_ADAPTER_VERSION,
    featureAccess: benchmarkFeatureAccessMatrix(),
    primaryCandidate: F14_R10_PRIMARY_CANDIDATE,
  };
}
