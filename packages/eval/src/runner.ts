import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { buildProjectDependencyGraph, loadConfig, type ProjectGraphSnapshot } from '@fssync/core';
import type { TaskOperationContract } from '@fssync/context';
import { parseOpenApi, type ApiContract } from '@fssync/openapi';
import { validateEvalDataset, verifyDatasetCheckpoints } from './dataset.js';
import { aggregateRuns, computeLatencyStats, evaluateStrategyResult } from './metrics.js';
import { legacyGraphImpactStrategy, taskContextStrategy } from './strategies.js';
import {
  DEFAULT_EVAL_BUDGETS,
  DEFAULT_EVAL_K_VALUES,
  EVAL_REPORT_VERSION,
  type CheckpointVerification,
  type EvalDataset,
  type EvalReport,
  type PayloadTokenizer,
  type RetrievalStrategy,
  type StrategyResult,
  type TaskStrategyRun,
} from './types.js';
import { snapshotUnitSet } from './units.js';

export interface RunBenchmarkOptions {
  dataset: EvalDataset;
  snapshot: ProjectGraphSnapshot;
  operations: readonly TaskOperationContract[];
  coldBuildDurationMs: number;
  verification: CheckpointVerification;
  strategies?: readonly RetrievalStrategy[];
  budgets?: readonly number[];
  kValues?: readonly number[];
  warmupRuns?: number;
  measuredRuns?: number;
  /** Optional local tokenizer used strictly for reporting serialized payload token counts. */
  tokenizer?: PayloadTokenizer;
}

export interface RunProjectBenchmarkOptions {
  dataset: EvalDataset;
  projectRoot: string;
  configPath: string;
  budgets?: readonly number[];
  kValues?: readonly number[];
  warmupRuns?: number;
  measuredRuns?: number;
  tokenizer?: PayloadTokenizer;
}

const EVAL_LIMITATIONS = [
  'This harness evaluates static retrieval over one frozen snapshot. It does not measure downstream coding accuracy or LLM answer quality.',
  'Sizes are reported in serialized JSON characters and UTF-8 bytes. No tokenizer is used, and no token savings are claimed.',
  'Relevance labels are incomplete: unlisted items returned by a strategy are counted as unjudged, never as confirmed irrelevant.',
  'Unverified candidate labels are tracked separately and excluded from Precision, Recall, and MRR denominators.',
  'Analyzer coverage gaps (behavior labels, TanStack cache keys, callback dataflow, tests, backend handlers) are separated from retrieval misses and budget losses.',
  'Recorded live Cursor MCP observations are stored separately from controlled in-process benchmark measurements.',
] as const;

export function contractToTaskOperations(contract: ApiContract): TaskOperationContract[] {
  return contract.operations.map((operation) => ({
    method: operation.method,
    path: operation.path,
    operationId: operation.operationId,
    parameters: operation.parameters.map((parameter) => ({
      name: parameter.name,
      in: parameter.in,
      required: parameter.required,
      schemaKind: parameter.schema.kind,
    })),
    requestBodyRequired: operation.requestBody?.required ?? null,
    responseStatuses: operation.responses.map((response) => response.status),
  }));
}

export function runBenchmark(options: RunBenchmarkOptions): EvalReport {
  const dataset = validateEvalDataset(options.dataset);
  const strategies = options.strategies ?? [legacyGraphImpactStrategy, taskContextStrategy];
  const budgets = [...(options.budgets ?? DEFAULT_EVAL_BUDGETS)].sort((a, b) => a - b);
  const kValues = [...(options.kValues ?? DEFAULT_EVAL_K_VALUES)].sort((a, b) => a - b);
  const warmupRuns = options.warmupRuns ?? 3;
  const measuredRuns = options.measuredRuns ?? 15;
  const snapshotUnits = snapshotUnitSet(options.snapshot, options.operations);
  const maxBudget = budgets[budgets.length - 1] ?? 256 * 1024;

  const runs: TaskStrategyRun[] = [];

  for (const task of dataset.tasks) {
    for (const strategy of strategies) {
      if (!strategy.supportsBudget) {
        const measured = measureStrategy(
          strategy,
          { snapshot: options.snapshot, operations: options.operations, task },
          warmupRuns,
          measuredRuns,
        );
        const metrics = evaluateStrategyResult({
          task,
          result: measured.result,
          snapshotUnits,
          uncappedResult: measured.result,
          kValues,
          ...(options.tokenizer ? { tokenizer: options.tokenizer } : {}),
        });
        runs.push({
          taskId: task.id,
          taskTitle: task.title,
          strategyId: strategy.id,
          strategyLabel: strategy.label,
          characterBudget: null,
          metrics,
          latency: measured.latency,
        });
        continue;
      }

      // Compute uncapped/max-budget baseline first so tighter budgets can isolate budget drops.
      const uncappedMeasured = measureStrategy(
        strategy,
        {
          snapshot: options.snapshot,
          operations: options.operations,
          task,
          characterBudget: maxBudget,
        },
        warmupRuns,
        measuredRuns,
      );

      for (const budget of budgets) {
        const measured =
          budget === maxBudget
            ? uncappedMeasured
            : measureStrategy(
                strategy,
                {
                  snapshot: options.snapshot,
                  operations: options.operations,
                  task,
                  characterBudget: budget,
                },
                warmupRuns,
                measuredRuns,
              );
        const metrics = evaluateStrategyResult({
          task,
          result: measured.result,
          snapshotUnits,
          uncappedResult: uncappedMeasured.result,
          kValues,
          ...(options.tokenizer ? { tokenizer: options.tokenizer } : {}),
        });
        runs.push({
          taskId: task.id,
          taskTitle: task.title,
          strategyId: strategy.id,
          strategyLabel: strategy.label,
          characterBudget: budget,
          metrics,
          latency: measured.latency,
        });
      }
    }
  }

  return {
    reportVersion: EVAL_REPORT_VERSION,
    datasetVersion: dataset.datasetVersion,
    datasetId: dataset.id,
    checkpoints: dataset.checkpoints,
    verification: options.verification,
    snapshotSummary: {
      schemaVersion: options.snapshot.schemaVersion,
      coldBuildDurationMs: options.coldBuildDurationMs,
      nodeCount: options.snapshot.nodeCount,
      edgeCount: options.snapshot.edgeCount,
      diagnosticCount: options.snapshot.diagnostics.length,
      symbolSpansCount: options.snapshot.symbolSpans?.length ?? 0,
    },
    settings: {
      budgets,
      kValues,
      warmupRuns,
      measuredRuns,
      tokenizer: options.tokenizer ? options.tokenizer.metadata : null,
      strategies: strategies.map((strategy) => ({
        id: strategy.id,
        label: strategy.label,
        supportsBudget: strategy.supportsBudget,
        note:
          strategy.id === 'legacy-graph-impact'
            ? 'Uses get_dependency_graph seed lookup + analyzeChangeImpact (dependents only) + project-wide diagnostics. Cannot walk incoming dependency edges; asymmetric on dependency tasks.'
            : 'Uses deterministic assembleTaskContext with explicit direction, semantic relation default, task-scoped diagnostics, and character/UTF-8 budget fitting.',
      })),
    },
    aggregates: aggregateRuns(runs),
    runs,
    recordedLiveEvidence: dataset.recordedLiveEvidence,
    limitations: options.tokenizer
      ? [
          ...EVAL_LIMITATIONS.filter((line) => !line.includes('No tokenizer is used')),
          options.tokenizer.metadata.note,
        ]
      : [...EVAL_LIMITATIONS],
  };
}

export function runProjectBenchmark(options: RunProjectBenchmarkOptions): EvalReport {
  const dataset = validateEvalDataset(options.dataset);
  const projectRoot = path.resolve(options.projectRoot);
  const configPath = path.resolve(projectRoot, options.configPath);
  const config = loadConfig(configPath);
  const openapiPath = path.resolve(projectRoot, config.backend.openapi);

  const verification = verifyDatasetCheckpoints(dataset, { projectRoot, openapiPath });
  const contract = parseOpenApi(fs.readFileSync(openapiPath, 'utf8'));
  const operations = contractToTaskOperations(contract);

  const coldStart = performance.now();
  const snapshot = buildProjectDependencyGraph({ projectRoot, config });
  const coldBuildDurationMs = Math.round(performance.now() - coldStart);

  return runBenchmark({
    dataset,
    snapshot,
    operations,
    coldBuildDurationMs,
    verification,
    ...(options.budgets ? { budgets: options.budgets } : {}),
    ...(options.kValues ? { kValues: options.kValues } : {}),
    ...(options.warmupRuns !== undefined ? { warmupRuns: options.warmupRuns } : {}),
    ...(options.measuredRuns !== undefined ? { measuredRuns: options.measuredRuns } : {}),
    ...(options.tokenizer ? { tokenizer: options.tokenizer } : {}),
  });
}

function measureStrategy(
  strategy: RetrievalStrategy,
  input: {
    snapshot: ProjectGraphSnapshot;
    operations: readonly TaskOperationContract[];
    task: EvalDataset['tasks'][number];
    characterBudget?: number;
  },
  warmupRuns: number,
  measuredRuns: number,
): { result: StrategyResult; latency: ReturnType<typeof computeLatencyStats> } {
  for (let i = 0; i < warmupRuns; i += 1) {
    strategy.retrieve(input);
  }
  const samples: number[] = [];
  let lastResult: StrategyResult | null = null;
  const total = Math.max(1, measuredRuns);
  for (let i = 0; i < total; i += 1) {
    const start = performance.now();
    lastResult = strategy.retrieve(input);
    samples.push(performance.now() - start);
  }
  return {
    result: lastResult!,
    latency: computeLatencyStats(samples, warmupRuns),
  };
}
