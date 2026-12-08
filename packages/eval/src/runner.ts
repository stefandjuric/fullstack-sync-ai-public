import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  createProjectSourceProvider,
  extractProjectSourceChunks,
  GRAPH_CHUNK_INDEX_VERSION,
  listFrontendFiles,
  loadConfig,
  type FssyncConfig,
  type ProjectGraphSnapshot,
  type SourceSnippetProvider,
} from '@fssync/core';
import {
  COMPACT_CONTEXT_VERSION,
  CONTEXT_VERSION,
  EXPERIMENTAL_CHUNK_CONTEXT_VERSION,
  type TaskOperationContract,
} from '@fssync/context';
import { parseOpenApi, type ApiContract } from '@fssync/openapi';
import { createGraphAssistedChunkStrategy } from './chunk-strategy.js';
import { validateEvalDataset, verifyDatasetCheckpoints } from './dataset.js';
import { aggregateRuns, computeLatencyStats, evaluateStrategyResult } from './metrics.js';
import {
  compactMetadataStrategy,
  compactSnippetsStrategy,
  legacyGraphImpactStrategy,
  taskContextStrategy,
} from './strategies.js';
import {
  DEFAULT_EVAL_BUDGETS,
  DEFAULT_EVAL_K_VALUES,
  EVAL_REPORT_VERSION,
  type CheckpointVerification,
  type EvalDataset,
  type EvalGraphChunkIndexAudit,
  type EvalReport,
  type EvalReportProvenance,
  type PayloadTokenizer,
  type RepoGitProvenance,
  type RetrievalStrategy,
  type StrategyResult,
  type TaskStrategyRun,
} from './types.js';
import { snapshotUnitSet } from './units.js';

export type EvalStrategyKey =
  | 'legacy'
  | 'v2'
  | 'compact-metadata'
  | 'compact-snippets'
  | 'experimental-graph-chunks';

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
  /** Optional dual local BPE tokenizers (`o200k_base` and `cl100k_base`) strictly for serialized payloads. */
  dualTokenizers?: {
    o200kBase: PayloadTokenizer;
    cl100kBase: PayloadTokenizer;
  };
  /** Optional per-call read-only source provider factory for snippet strategies. */
  createSourceProvider?: () => SourceSnippetProvider;
}

export interface RunProjectBenchmarkOptions {
  dataset: EvalDataset;
  projectRoot: string;
  configPath: string;
  strategies?: readonly RetrievalStrategy[];
  /**
   * Named strategy keys resolved against the benchmarked project (supports
   * `'experimental-graph-chunks'` in addition to `'legacy'`, `'v2'`,
   * `'compact-metadata'`, and `'compact-snippets'`).
   */
  strategyKeys?: readonly EvalStrategyKey[];
  budgets?: readonly number[];
  kValues?: readonly number[];
  warmupRuns?: number;
  measuredRuns?: number;
  tokenizer?: PayloadTokenizer;
  dualTokenizers?: {
    o200kBase: PayloadTokenizer;
    cl100kBase: PayloadTokenizer;
  };
  /** When true, throw if target Git status, config, OpenAPI, or analyzed frontend files change during the run. */
  failOnInputDrift?: boolean;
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
          {
            snapshot: options.snapshot,
            operations: options.operations,
            task,
            ...(options.createSourceProvider
              ? { createSourceProvider: options.createSourceProvider }
              : {}),
          },
          warmupRuns,
          measuredRuns,
        );
        const metrics = evaluateStrategyResult({
          task,
          result: measured.result,
          snapshotUnits,
          snapshot: options.snapshot,
          uncappedResult: measured.result,
          kValues,
          ...(options.tokenizer ? { tokenizer: options.tokenizer } : {}),
          ...(options.dualTokenizers ? { dualTokenizers: options.dualTokenizers } : {}),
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
          ...(options.createSourceProvider
            ? { createSourceProvider: options.createSourceProvider }
            : {}),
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
                  ...(options.createSourceProvider
                    ? { createSourceProvider: options.createSourceProvider }
                    : {}),
                },
                warmupRuns,
                measuredRuns,
              );
        const metrics = evaluateStrategyResult({
          task,
          result: measured.result,
          snapshotUnits,
          snapshot: options.snapshot,
          uncappedResult: uncappedMeasured.result,
          kValues,
          ...(options.tokenizer ? { tokenizer: options.tokenizer } : {}),
          ...(options.dualTokenizers ? { dualTokenizers: options.dualTokenizers } : {}),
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
      tokenizer: options.tokenizer
        ? options.tokenizer.metadata
        : options.dualTokenizers
          ? options.dualTokenizers.o200kBase.metadata
          : null,
      strategies: strategies.map((strategy) => ({
        id: strategy.id,
        label: strategy.label,
        supportsBudget: strategy.supportsBudget,
        note: strategyNote(strategy.id),
      })),
    },
    aggregates: aggregateRuns(runs),
    runs,
    recordedLiveEvidence: dataset.recordedLiveEvidence,
    limitations:
      options.tokenizer || options.dualTokenizers
        ? [
            ...EVAL_LIMITATIONS.filter((line) => !line.includes('No tokenizer is used')),
            ...(options.tokenizer ? [options.tokenizer.metadata.note] : []),
            ...(options.dualTokenizers
              ? [
                  `Dual local BPE token counts (${options.dualTokenizers.o200kBase.metadata.encoding} and ${options.dualTokenizers.cl100kBase.metadata.encoding}) measure serialized JSON payloads only and are strictly separate from live Cursor or provider-billed agent token consumption.`,
                ]
              : []),
          ]
        : [...EVAL_LIMITATIONS],
  };
}

export function runProjectBenchmark(options: RunProjectBenchmarkOptions): EvalReport {
  const dataset = validateEvalDataset(options.dataset);
  const projectRoot = path.resolve(options.projectRoot);
  const configPath = path.resolve(projectRoot, options.configPath);

  // Capture target Git state, config/OpenAPI hashes, and eligible frontend file manifest BEFORE graph build.
  const targetGitBefore = captureRepoProvenance(projectRoot);
  const configSha256Before = hashFileIfExists(configPath) ?? '';
  const config = loadConfig(configPath);
  const openapiPath = path.resolve(projectRoot, config.backend.openapi);
  const openapiSha256Before = hashFileIfExists(openapiPath) ?? '';
  const frontendBefore = captureEligibleFrontendManifest(projectRoot, config);

  const verification = verifyDatasetCheckpoints(dataset, { projectRoot, openapiPath });
  const contract = parseOpenApi(fs.readFileSync(openapiPath, 'utf8'));
  const operations = contractToTaskOperations(contract);

  const coldStart = performance.now();
  const snapshot = buildProjectDependencyGraph({ projectRoot, config });
  const coldBuildDurationMs = Math.round(performance.now() - coldStart);

  let graphChunkIndexAudit: EvalGraphChunkIndexAudit | undefined;
  let resolvedStrategies = options.strategies;

  if (!resolvedStrategies && options.strategyKeys && options.strategyKeys.length > 0) {
    const wantsExperimentalChunks = options.strategyKeys.includes('experimental-graph-chunks');
    let experimentalChunkStrategy: RetrievalStrategy | undefined;
    if (wantsExperimentalChunks) {
      const chunkStart = performance.now();
      const chunkRes = extractProjectSourceChunks({
        projectRoot,
        config,
        graphSnapshot: snapshot,
      });
      const chunkExtractionMs = Math.round((performance.now() - chunkStart) * 100) / 100;

      const idxStart = performance.now();
      const chunkIndex = buildGraphChunkIndex(snapshot, chunkRes.chunks);
      const graphChunkIndexBuildMs = Math.round((performance.now() - idxStart) * 100) / 100;

      graphChunkIndexAudit = {
        indexVersion: chunkIndex.version,
        chunkExtractionMs,
        graphChunkIndexBuildMs,
        summary: chunkIndex.summary,
        sourceExtractionIssuesCount: chunkRes.issues.length,
      };
      experimentalChunkStrategy = createGraphAssistedChunkStrategy({
        index: chunkIndex,
        sourceIssues: chunkRes.issues,
      });
    }

    const built: RetrievalStrategy[] = [];
    for (const key of options.strategyKeys) {
      if (key === 'legacy') built.push(legacyGraphImpactStrategy);
      else if (key === 'v2') built.push(taskContextStrategy);
      else if (key === 'compact-metadata') built.push(compactMetadataStrategy);
      else if (key === 'compact-snippets') built.push(compactSnippetsStrategy);
      else if (key === 'experimental-graph-chunks' && experimentalChunkStrategy) {
        built.push(experimentalChunkStrategy);
      }
    }
    resolvedStrategies = built;
  }

  const report = runBenchmark({
    dataset,
    snapshot,
    operations,
    coldBuildDurationMs,
    verification,
    ...(resolvedStrategies ? { strategies: resolvedStrategies } : {}),
    ...(options.budgets ? { budgets: options.budgets } : {}),
    ...(options.kValues ? { kValues: options.kValues } : {}),
    ...(options.warmupRuns !== undefined ? { warmupRuns: options.warmupRuns } : {}),
    ...(options.measuredRuns !== undefined ? { measuredRuns: options.measuredRuns } : {}),
    ...(options.tokenizer ? { tokenizer: options.tokenizer } : {}),
    ...(options.dualTokenizers ? { dualTokenizers: options.dualTokenizers } : {}),
    createSourceProvider: () =>
      createProjectSourceProvider({
        projectRoot,
        ...(snapshot.fileHashes ? { fileHashes: snapshot.fileHashes } : {}),
      }),
  });

  // Capture target Git state, config/OpenAPI hashes, and eligible frontend file manifest AFTER the run.
  const targetGitAfter = captureRepoProvenance(projectRoot);
  const configSha256After = hashFileIfExists(configPath);
  const openapiSha256After = hashFileIfExists(openapiPath);
  const snapshotManifest = computeFrontendManifest(snapshot.fileHashes);
  const frontendAfter = captureEligibleFrontendManifest(projectRoot, config);

  const changedDuringRun: string[] = [];
  if (targetGitBefore.gitAvailable !== targetGitAfter.gitAvailable) {
    changedDuringRun.push('git-availability-changed');
  }
  if (targetGitBefore.gitHead !== targetGitAfter.gitHead) {
    changedDuringRun.push('git-head-changed');
  }
  if (
    JSON.stringify(targetGitBefore.gitStatusShort) !==
    JSON.stringify(targetGitAfter.gitStatusShort)
  ) {
    changedDuringRun.push('git-status-changed');
  }
  if (configSha256Before !== configSha256After) {
    changedDuringRun.push('config-changed');
  }
  if (openapiSha256Before !== openapiSha256After) {
    changedDuringRun.push('openapi-changed');
  }

  // Verify graph snapshot fileHashes against pre-run eligible frontend manifest
  for (const diff of diffManifests(frontendBefore.manifest, snapshotManifest.manifest, 'snapshot')) {
    changedDuringRun.push(diff);
  }
  // Verify post-run eligible frontend manifest against pre-run baseline (catches added, removed, and changed files)
  for (const diff of diffManifests(frontendBefore.manifest, frontendAfter.manifest, 'frontend-file')) {
    changedDuringRun.push(diff);
  }

  const inputsStableDuringRun = changedDuringRun.length === 0;
  const provenanceWarnings: string[] = [];
  if (!inputsStableDuringRun) {
    provenanceWarnings.push(
      `Target benchmark inputs changed during execution: ${changedDuringRun.join(', ')}.`,
    );
  }
  if (!targetGitBefore.gitAvailable || !targetGitAfter.gitAvailable) {
    provenanceWarnings.push(
      'Target project Git metadata is unavailable (not a Git checkout or git unavailable); workingTreeClean is null rather than clean.',
    );
  }

  if (options.failOnInputDrift && !inputsStableDuringRun) {
    throw new Error(
      `Benchmark input drift detected during execution: ${changedDuringRun.join(', ')}.`,
    );
  }

  const strategyVersions: Record<string, string> = {};
  for (const s of report.settings.strategies) {
    strategyVersions[s.id] = strategyVersionOf(s.id);
  }
  const scannerRepoDir = resolveScannerRepoDir();
  const provenance: EvalReportProvenance = {
    generatedAt: new Date().toISOString(),
    datasetId: dataset.id,
    datasetVersion: dataset.datasetVersion,
    strategyVersions,
    provenanceVerified: inputsStableDuringRun,
    provenanceWarnings,
    targetRepo: {
      ...targetGitBefore,
      gitBefore: targetGitBefore,
      gitAfter: targetGitAfter,
      frontendRoot: config.frontend.root,
      frontendFileCount: frontendBefore.fileCount,
      frontendFileCountAfter: frontendAfter.fileCount,
      frontendContentFingerprint: frontendBefore.fingerprint,
      snapshotContentFingerprint: snapshotManifest.fingerprint,
      frontendContentFingerprintAfter: frontendAfter.fingerprint,
      frontendFileManifest: frontendBefore.manifest,
      configSha256Before,
      configSha256After,
      openapiSha256Before,
      openapiSha256After,
      inputsStableDuringRun,
      changedDuringRun,
    },
    scannerRepo: {
      ...captureRepoProvenance(scannerRepoDir),
      resolvedFrom: 'scanner-package-location',
    },
  };

  return {
    ...report,
    provenance,
    ...(graphChunkIndexAudit ? { graphChunkIndexAudit } : {}),
  };
}

function captureEligibleFrontendManifest(
  projectRoot: string,
  config: FssyncConfig,
): { fingerprint: string; manifest: Record<string, string>; fileCount: number } {
  const projectReal = fs.realpathSync(projectRoot);
  const frontendRoot = path.resolve(projectRoot, config.frontend.root);
  const files = listFrontendFiles(frontendRoot, config.frontend.include, config.frontend.exclude);
  const rawHashes: Record<string, string> = {};
  for (const absRealFile of files) {
    const relPosix = path.relative(projectReal, absRealFile).split(path.sep).join('/');
    const digest = hashFileIfExists(absRealFile);
    if (digest !== null) {
      rawHashes[relPosix] = digest;
    }
  }
  return computeFrontendManifest(rawHashes);
}

function diffManifests(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
  prefix: 'frontend-file' | 'snapshot',
): string[] {
  const diffs: string[] = [];
  const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const sorted = [...allKeys].sort((a, b) => a.localeCompare(b));
  for (const file of sorted) {
    const b = before[file];
    const a = after[file];
    if (b === undefined && a !== undefined) {
      diffs.push(`${prefix}-added:${file}`);
    } else if (b !== undefined && a === undefined) {
      diffs.push(`${prefix}-removed:${file}`);
    } else if (b !== a) {
      diffs.push(`${prefix}-changed:${file}`);
    }
  }
  return diffs;
}

function resolveScannerRepoDir(): string {
  // Always resolve relative to this module's location (`packages/eval/src` or `packages/eval/dist`),
  // never `process.cwd()`, which may point to a target project or a non-repository directory.
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  let cursor = moduleDir;
  for (let i = 0; i < 6; i += 1) {
    if (fs.existsSync(path.join(cursor, '.git'))) {
      return cursor;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return path.resolve(moduleDir, '..', '..', '..');
}

function hashFileIfExists(filePath: string): string | null {
  try {
    const content = fs.readFileSync(filePath);
    return createHash('sha256').update(content).digest('hex');
  } catch {
    return null;
  }
}

function captureRepoProvenance(repoDir: string): RepoGitProvenance {
  try {
    const gitHead = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const rawStatus = execFileSync('git', ['-C', repoDir, 'status', '--short'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const gitStatusShort = rawStatus
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.length > 0);
    return {
      gitAvailable: true,
      gitHead: gitHead.length > 0 ? gitHead : null,
      workingTreeClean: gitStatusShort.length === 0,
      gitStatusShort,
    };
  } catch {
    return {
      gitAvailable: false,
      gitHead: null,
      workingTreeClean: null,
      gitStatusShort: null,
    };
  }
}

function computeFrontendManifest(
  fileHashes: Readonly<Record<string, string>> | undefined,
): { fingerprint: string; manifest: Record<string, string>; fileCount: number } {
  const sortedKeys = Object.keys(fileHashes ?? {}).sort((a, b) => a.localeCompare(b));
  const manifest: Record<string, string> = {};
  const hasher = createHash('sha256');
  for (const file of sortedKeys) {
    const hash = fileHashes![file]!;
    manifest[file] = hash;
    hasher.update(`${file}\0${hash}\n`, 'utf8');
  }
  return {
    fingerprint: hasher.digest('hex'),
    manifest,
    fileCount: sortedKeys.length,
  };
}

function strategyVersionOf(strategyId: string): string {
  if (strategyId === legacyGraphImpactStrategy.id) return 'legacy-1.0.0';
  if (strategyId === taskContextStrategy.id) return `v2-${CONTEXT_VERSION}`;
  if (strategyId === compactMetadataStrategy.id) return `compact-${COMPACT_CONTEXT_VERSION}`;
  if (strategyId === compactSnippetsStrategy.id) return `compact-snippets-${COMPACT_CONTEXT_VERSION}`;
  if (strategyId === 'experimental-graph-chunks') {
    return `${EXPERIMENTAL_CHUNK_CONTEXT_VERSION} (index ${GRAPH_CHUNK_INDEX_VERSION})`;
  }
  return 'custom';
}

function strategyNote(strategyId: string): string {
  if (strategyId === legacyGraphImpactStrategy.id) {
    return 'Uses get_dependency_graph seed lookup + analyzeChangeImpact (dependents only) + project-wide diagnostics. Cannot walk incoming dependency edges; asymmetric on dependency tasks.';
  }
  if (strategyId === compactMetadataStrategy.id) {
    return 'Uses assembleTaskContext with format="compact" and includeSnippets=false: file-grouped symbols, first-class API operations with callsites, grouped diagnostics, and adaptive budget fitting.';
  }
  if (strategyId === compactSnippetsStrategy.id) {
    return 'Uses assembleTaskContext with format="compact" and includeSnippets=true: compact metadata plus freshness-verified, redacted, bounded AST source snippets.';
  }
  if (strategyId === 'experimental-graph-chunks') {
    return 'Experimental offline graph-assisted AST chunk retrieval (F6.4a.3): bidirectional GraphChunkIndex + bounded parent/child expansion + exact serialized budget fitting without silent truncation.';
  }
  return 'Uses deterministic assembleTaskContext (v2) with explicit direction, semantic relation default, task-scoped diagnostics, and character/UTF-8 budget fitting.';
}

function measureStrategy(
  strategy: RetrievalStrategy,
  input: {
    snapshot: ProjectGraphSnapshot;
    operations: readonly TaskOperationContract[];
    task: EvalDataset['tasks'][number];
    characterBudget?: number;
    createSourceProvider?: () => SourceSnippetProvider;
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
