import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildGraphChunkIndex,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type GraphEdge,
  type GraphNode,
  type ProjectGraphSnapshot,
  type SourceChunk,
  type SymbolSpan,
} from '@fssync/core';
import type { TaskOperationContract } from '@fssync/context';
import { describe, expect, it } from 'vitest';
import {
  EVAL_DATASET_V2_VERSION,
  EVAL_DATASET_VERSION,
  EvalDatasetError,
  SYNPRIVX_COMPACT_EVAL_DATASET,
  SYNPRIVX_EVAL_DATASET,
  aggregateRuns,
  behaviorUnit,
  compactMetadataStrategy,
  compactSnippetsStrategy,
  computeLatencyStats,
  createGraphAssistedChunkStrategy,
  createLocalBpeTokenizer,
  diagnosticUnit,
  evaluateStrategyResult,
  fileUnit,
  formatEvalJson,
  formatEvalMarkdown,
  legacyGraphImpactStrategy,
  nodeToUnitId,
  operationUnit,
  runBenchmark,
  runProjectBenchmark,
  snapshotUnitSet,
  symbolUnit,
  taskContextStrategy,
  validateEvalDataset,
  verifyDatasetCheckpoints,
  type EvalDataset,
  type EvalTask,
  type StrategyResult,
  type TaskStrategyRun,
} from './index.js';

const PAGE = 'web/src/SavedPage.tsx';
const LIB = 'web/src/savedLibrary.ts';
const UI = 'web/src/ui.tsx';
const COVER = 'web/src/BookCover.tsx';

describe('@fssync/eval', () => {
  it('builds stable canonical unit ids independent of symbol line numbers', () => {
    const movedA = nodeToUnitId({
      id: 'function:web/src/savedLibrary.ts:11:1:flattenUnique',
      type: 'FUNCTION',
      name: 'flattenUnique',
      filePath: LIB,
    });
    const movedB = nodeToUnitId({
      id: 'function:web/src/savedLibrary.ts:48:1:flattenUnique',
      type: 'FUNCTION',
      name: 'flattenUnique',
      filePath: LIB,
    });
    expect(movedA.unitId).toBe(symbolUnit(LIB, 'flattenUnique'));
    expect(movedA.unitId).toBe(movedB.unitId);
    expect(
      nodeToUnitId({
        id: 'operation:GET /api/example/bookmarks',
        type: 'API_OPERATION',
        name: 'GET /api/example/bookmarks',
      }).unitId,
    ).toBe(operationUnit('get', '/api/example/bookmarks'));
    expect(
      nodeToUnitId({
        id: `module:${PAGE}`,
        type: 'MODULE',
        name: PAGE,
        filePath: PAGE,
      }).unitId,
    ).toBe(fileUnit(PAGE));
    expect(diagnosticUnit(LIB, 16, 'unresolved-callee')).toBe(
      'diagnostic:web/src/savedLibrary.ts:16:unresolved-callee',
    );
    expect(behaviorUnit('debounce-300ms')).toBe('behavior:debounce-300ms');
  });

  it('validates the frozen Synprivx dataset and rejects invalid labels or overlaps', () => {
    const validated = validateEvalDataset(SYNPRIVX_EVAL_DATASET);
    expect(validated.tasks).toHaveLength(6);
    expect(validated.checkpoints.expectedCommit).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    expect(validated.checkpoints.openapiArtifact.expectedOperationCount).toBe(37);
    expect(validated.recordedLiveEvidence).toHaveLength(1);

    const candidateInRelevant: EvalDataset = {
      ...syntheticDataset(),
      tasks: [
        {
          ...syntheticTask(),
          relevant: [
            {
              unitId: symbolUnit(LIB, 'flattenUnique'),
              kind: 'symbol',
              provenance: 'candidate',
              basis: 'should be rejected',
            },
          ],
        },
      ],
    };
    expect(() => validateEvalDataset(candidateInRelevant)).toThrow(EvalDatasetError);

    const overlapping: EvalDataset = {
      ...syntheticDataset(),
      tasks: [
        {
          ...syntheticTask(),
          irrelevant: [
            {
              unitId: symbolUnit(PAGE, 'SavedPage'),
              kind: 'symbol',
              basis: 'overlaps relevant',
            },
          ],
        },
      ],
    };
    expect(() => validateEvalDataset(overlapping)).toThrow(/overlaps/);

    const badPrefix: EvalDataset = {
      ...syntheticDataset(),
      tasks: [
        {
          ...syntheticTask(),
          relevant: [
            {
              unitId: fileUnit(PAGE),
              kind: 'symbol',
              provenance: 'verified-graph',
              basis: 'wrong kind for prefix',
            },
          ],
        },
      ],
    };
    expect(() => validateEvalDataset(badPrefix)).toThrow(/prefix/);
  });

  it('verifies OpenAPI SHA-256 and operation count against dataset checkpoints', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-eval-contract-'));
    try {
      const openapiPath = path.join(tmpDir, 'openapi.json');
      const doc = JSON.stringify({
        openapi: '3.1.1',
        info: { title: 'Synthetic', version: '1.0.0' },
        paths: {
          '/api/example/bookmarks': { get: { responses: { '200': { description: 'ok' } } } },
        },
      });
      fs.writeFileSync(openapiPath, doc, 'utf8');
      const sha = createHash('sha256').update(doc).digest('hex');

      const matching = syntheticDataset({ expectedSha256: sha, expectedOperationCount: 1 });
      const ok = verifyDatasetCheckpoints(matching, { openapiPath });
      expect(ok.verified).toBe(true);
      expect(ok.openapiSha256Matches).toBe(true);
      expect(ok.openapiOperationCountMatches).toBe(true);
      expect(ok.warnings).toEqual([]);

      const mismatching = syntheticDataset({
        expectedSha256: '0'.repeat(64),
        expectedOperationCount: 37,
      });
      const bad = verifyDatasetCheckpoints(mismatching, { openapiPath });
      expect(bad.verified).toBe(false);
      expect(bad.openapiSha256Matches).toBe(false);
      expect(bad.openapiOperationCountMatches).toBe(false);
      expect(bad.warnings).toHaveLength(2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('computes Precision@K, Recall@K, MRR, F1, snapshot coverage, and evidence coverage', () => {
    const task = syntheticTask();
    const snapshot = syntheticSnapshot();
    const snapshotUnits = snapshotUnitSet(snapshot, syntheticOperations());

    const result = fakeResult([
      { unitId: symbolUnit(UI, 'Button'), kind: 'symbol', hasEvidence: true }, // confirmed irrelevant (rank 1)
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true }, // relevant (rank 2)
      { unitId: operationUnit('GET', '/api/example/bookmarks'), kind: 'operation', hasEvidence: true }, // relevant (rank 3)
      { unitId: symbolUnit(LIB, 'flattenUnique'), kind: 'symbol', hasEvidence: false }, // relevant without evidence (rank 4)
    ]);

    const metrics = evaluateStrategyResult({
      task,
      result,
      snapshotUnits,
      kValues: [2, 5],
    });

    // First relevant at rank 2 => MRR = 0.5
    expect(metrics.mrr).toBe(0.5);
    // 4 relevant units total: 3 in snapshot (SavedPage, GET /api/example/bookmarks, flattenUnique, diag => 4 of 5)
    expect(metrics.totalRelevant).toBe(5);
    expect(metrics.snapshotPresentRelevant).toBe(4);
    expect(metrics.snapshotCoverage).toBe(0.8);
    // 2 of 3 retrieved relevant items carry evidence
    expect(metrics.evidenceCoverage).toBe(0.6667);

    const c2 = metrics.cutoffs.find((item) => item.k === 2)!;
    expect(c2.precisionAtK).toBe(0.5);
    expect(c2.judgedPrecisionAtK).toBe(0.5);
    expect(c2.recallAtK).toBe(0.2);
    expect(c2.snapshotRecallAtK).toBe(0.25);
    expect(c2.f1AtK).toBe(0.2857);
  });

  it('deduplicates repeated items and handles empty retrieval results safely', () => {
    const task = syntheticTask();
    const snapshotUnits = snapshotUnitSet(syntheticSnapshot(), syntheticOperations());

    const withDupes = fakeResult([
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true },
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true },
      { unitId: operationUnit('GET', '/api/example/bookmarks'), kind: 'operation', hasEvidence: true },
    ]);
    const dupMetrics = evaluateStrategyResult({
      task,
      result: withDupes,
      snapshotUnits,
      kValues: [5],
    });
    expect(dupMetrics.retrievedRawCount).toBe(3);
    expect(dupMetrics.retrievedUniqueCount).toBe(2);
    expect(dupMetrics.duplicateCount).toBe(1);
    expect(dupMetrics.relevantRetrievedCount).toBe(2);

    const emptyMetrics = evaluateStrategyResult({
      task,
      result: fakeResult([]),
      snapshotUnits,
      kValues: [5],
    });
    expect(emptyMetrics.retrievedUniqueCount).toBe(0);
    expect(emptyMetrics.mrr).toBe(0);
    expect(emptyMetrics.evidenceCoverage).toBeNull();
    expect(emptyMetrics.unjudgedRatio).toBeNull();
    expect(emptyMetrics.cutoffs[0]?.precisionAtK).toBe(0);
    expect(emptyMetrics.cutoffs[0]?.judgedPrecisionAtK).toBeNull();
    // Precision (0) and Recall (0) are both defined for a non-empty relevance set, so F1 is 0 (not null).
    expect(emptyMetrics.cutoffs[0]?.f1AtK).toBe(0);
  });

  it('keeps unjudged results distinct from confirmed irrelevant results', () => {
    const task = syntheticTask();
    const snapshotUnits = snapshotUnitSet(syntheticSnapshot(), syntheticOperations());
    const result = fakeResult([
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true }, // relevant
      { unitId: symbolUnit(PAGE, 'UnjudgedHelper'), kind: 'symbol', hasEvidence: true }, // unjudged
      { unitId: symbolUnit(COVER, 'BookCover'), kind: 'symbol', hasEvidence: true }, // candidate (still unjudged)
      { unitId: symbolUnit(UI, 'Button'), kind: 'symbol', hasEvidence: true }, // confirmed irrelevant
    ]);

    const metrics = evaluateStrategyResult({ task, result, snapshotUnits, kValues: [4] });
    expect(metrics.relevantRetrievedCount).toBe(1);
    expect(metrics.confirmedIrrelevantRetrievedCount).toBe(1);
    expect(metrics.unjudgedRetrievedCount).toBe(2);
    expect(metrics.candidateRetrievedCount).toBe(1);
    expect(metrics.unjudgedRatio).toBe(0.5);
    const c4 = metrics.cutoffs[0]!;
    // Standard P@4 = 1/4 = 0.25; Judged P@4 = 1/(1+1) = 0.5 (unjudged not treated as irrelevant)
    expect(c4.precisionAtK).toBe(0.25);
    expect(c4.judgedPrecisionAtK).toBe(0.5);
    expect(c4.unjudgedInTopK).toBe(2);
    expect(c4.confirmedIrrelevantInTopK).toBe(1);
  });

  it('separates analyzer coverage failures, retrieval misses, and budget losses', () => {
    const task = syntheticTask();
    const snapshotUnits = snapshotUnitSet(syntheticSnapshot(), syntheticOperations());

    // Uncapped retrieves SavedPage + GET /api/example/bookmarks + diag, misses flattenUnique (retrieval miss)
    // Behavior unit is not in snapshot (analyzer coverage miss)
    const uncapped = fakeResult([
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true },
      { unitId: operationUnit('GET', '/api/example/bookmarks'), kind: 'operation', hasEvidence: true },
      {
        unitId: diagnosticUnit(LIB, 16, 'unresolved-callee'),
        kind: 'diagnostic',
        hasEvidence: true,
      },
    ]);
    // Tight budget keeps only SavedPage (drops GET /api/example/bookmarks and diag)
    const tight = fakeResult([
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true },
    ]);

    const metrics = evaluateStrategyResult({
      task,
      result: tight,
      uncappedResult: uncapped,
      snapshotUnits,
      kValues: [5],
    });

    expect(metrics.failureAttribution.analyzerCoverageMissing).toEqual([
      behaviorUnit('saved-inactive-tab-not-fetched'),
    ]);
    expect(metrics.failureAttribution.retrievalMissed).toEqual([symbolUnit(LIB, 'flattenUnique')]);
    expect(metrics.failureAttribution.budgetDropped).toEqual([
      diagnosticUnit(LIB, 16, 'unresolved-callee'),
      operationUnit('GET', '/api/example/bookmarks'),
    ]);
    expect(metrics.budgetRetentionRatio).toBe(0.3333);
    expect(metrics.operationRetention.droppedByBudget).toEqual([
      operationUnit('GET', '/api/example/bookmarks'),
    ]);
    expect(metrics.diagnosticRetention.droppedByBudget).toEqual([
      diagnosticUnit(LIB, 16, 'unresolved-callee'),
    ]);
  });

  it('computes median and p95 latency and omits p95 for small sample sizes', () => {
    const small = computeLatencyStats([1.2, 2.4, 3.6], 1);
    expect(small.medianMs).toBe(2.4);
    expect(small.p95Ms).toBeNull();
    expect(small.measuredRuns).toBe(3);

    const twenty = computeLatencyStats(
      Array.from({ length: 20 }, (_, i) => i + 1),
      2,
    );
    expect(twenty.minMs).toBe(1);
    expect(twenty.medianMs).toBe(10.5);
    expect(twenty.p95Ms).toBe(19);
    expect(twenty.maxMs).toBe(20);
  });

  it('compares legacy graph impact and deterministic task context on equivalent synthetic queries', () => {
    const snapshot = syntheticSnapshot();
    const operations = syntheticOperations();
    const task = syntheticTask();

    const legacy = legacyGraphImpactStrategy.retrieve({ snapshot, operations, task });
    const context = taskContextStrategy.retrieve({
      snapshot,
      operations,
      task,
      characterBudget: 256 * 1024,
    });

    // Dependency task: legacy graph+impact only returns the seed node (+ all global diagnostics),
    // while deterministic task context walks incoming dependency edges to GET /api/example/bookmarks.
    expect(legacy.returnedOperationUnits).toEqual([]);
    expect(context.returnedOperationUnits).toEqual([operationUnit('GET', '/api/example/bookmarks')]);
    expect(legacy.returnedDiagnosticCount).toBe(snapshot.diagnostics.length);
    expect(context.returnedDiagnosticCount).toBeLessThanOrEqual(snapshot.diagnostics.length);
    expect(context.serializedCharacters).toBeGreaterThan(0);
    expect(context.utf8Bytes).toBeGreaterThanOrEqual(context.serializedCharacters);
  });

  it('handles ambiguous symbol seeds without silently selecting one match', () => {
    const snapshot = syntheticSnapshot();
    snapshot.nodes.push(
      node('function:dup-a', 'FUNCTION', 'duplicateHelper', PAGE, 50),
      node('function:dup-b', 'FUNCTION', 'duplicateHelper', LIB, 50),
    );
    snapshot.nodeCount = snapshot.nodes.length;

    const ambiguousTask: EvalTask = {
      ...syntheticTask(),
      id: 'ambiguous-seed-task',
      query: {
        symbols: ['duplicateHelper'],
        direction: 'dependents',
        maxDepth: 3,
        relation: 'semantic',
      },
    };

    const legacy = legacyGraphImpactStrategy.retrieve({
      snapshot,
      operations: syntheticOperations(),
      task: ambiguousTask,
    });
    const context = taskContextStrategy.retrieve({
      snapshot,
      operations: syntheticOperations(),
      task: ambiguousTask,
      characterBudget: 256 * 1024,
    });

    expect(legacy.ambiguousSeedCount).toBe(1);
    expect(context.ambiguousSeedCount).toBe(1);
    expect(context.missingSeedCount).toBe(0);
  });

  it('serializes deterministic JSON and Markdown reports with separated live evidence', () => {
    const dataset = syntheticDataset();
    const snapshot = syntheticSnapshot();
    const operations = syntheticOperations();

    const verification = {
      projectCommitActual: dataset.checkpoints.expectedCommit,
      projectCommitMatches: true,
      openapiSha256Actual: dataset.checkpoints.openapiArtifact.expectedSha256,
      openapiSha256Matches: true,
      openapiOperationCountActual: 1,
      openapiOperationCountMatches: true,
      verified: true,
      warnings: [],
    };

    const report = runBenchmark({
      dataset,
      snapshot,
      operations,
      coldBuildDurationMs: 42,
      verification,
      budgets: [16_000, 256 * 1024],
      warmupRuns: 1,
      measuredRuns: 5,
    });

    const jsonA = formatEvalJson(report);
    const jsonB = formatEvalJson(report);
    expect(jsonA).toBe(jsonB);
    expect(() => JSON.parse(jsonA)).not.toThrow();

    const md = formatEvalMarkdown(report);
    expect(md).toContain('# Retrieval Evaluation Report');
    expect(md).toContain('## Aggregate strategy comparison');
    expect(md).toContain('Disc MRR');
    expect(md).toContain('## Failure attribution');
    expect(md).toContain('## Recorded live MCP evidence (separate from controlled benchmark)');
    expect(md).toContain('14776');
    expect(report.aggregates.length).toBe(3); // legacy + 2 budgets
  });

  it('separates seed-included MRR from seed-excluded discovery MRR and recall', () => {
    const task = syntheticTask();
    const snapshot = syntheticSnapshot();
    const snapshotUnits = snapshotUnitSet(snapshot, syntheticOperations());

    // Only the seed + an irrelevant item are returned: raw MRR is 1.0, but discovery MRR is 0.
    const seedOnly = fakeResult([
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true, isSeed: true },
      { unitId: symbolUnit(UI, 'Button'), kind: 'symbol', hasEvidence: true },
    ]);
    const seedOnlyMetrics = evaluateStrategyResult({
      task,
      result: seedOnly,
      snapshotUnits,
      kValues: [5],
    });
    expect(seedOnlyMetrics.mrr).toBe(1);
    expect(seedOnlyMetrics.discovery.mrr).toBe(0);
    expect(seedOnlyMetrics.discovery.totalNonSeedRelevant).toBe(4);
    expect(seedOnlyMetrics.discovery.nonSeedRelevantRetrievedCount).toBe(0);
    expect(seedOnlyMetrics.discovery.evidenceCoverage).toBeNull();

    // Seed at rank 1, irrelevant at rank 2 (non-seed rank 1), relevant at rank 3 (non-seed rank 2).
    const discovered = fakeResult([
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true, isSeed: true },
      { unitId: symbolUnit(UI, 'Button'), kind: 'symbol', hasEvidence: true },
      { unitId: symbolUnit(LIB, 'flattenUnique'), kind: 'symbol', hasEvidence: true },
    ]);
    const discMetrics = evaluateStrategyResult({
      task,
      result: discovered,
      snapshotUnits,
      kValues: [5],
    });
    expect(discMetrics.mrr).toBe(1);
    expect(discMetrics.discovery.mrr).toBe(0.5);
    expect(discMetrics.discovery.nonSeedRelevantRetrievedCount).toBe(1);
    expect(discMetrics.discovery.evidenceCoverage).toBe(1);
    expect(discMetrics.discovery.cutoffs[0]?.recallAtK).toBe(0.25);
  });

  it('handles empty relevance sets without dividing by zero', () => {
    const emptyRelevantTask: EvalTask = {
      ...syntheticTask(),
      id: 'empty-relevant',
      relevant: [],
    };
    const snapshotUnits = snapshotUnitSet(syntheticSnapshot(), syntheticOperations());
    const result = fakeResult([
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true, isSeed: true },
    ]);
    const metrics = evaluateStrategyResult({
      task: emptyRelevantTask,
      result,
      snapshotUnits,
      kValues: [5],
    });
    expect(metrics.totalRelevant).toBe(0);
    expect(metrics.snapshotCoverage).toBeNull();
    expect(metrics.budgetRetentionRatio).toBeNull();
    expect(metrics.mrr).toBe(0);
    expect(metrics.cutoffs[0]?.recallAtK).toBe(0);
    expect(metrics.cutoffs[0]?.snapshotRecallAtK).toBeNull();
    expect(metrics.cutoffs[0]?.f1AtK).toBeNull();
  });

  it('distinguishes macro means from micro recall across unequal task sizes', () => {
    const snapshotUnits = snapshotUnitSet(syntheticSnapshot(), syntheticOperations());
    // Task A: 1 relevant unit, 1 retrieved => recall 1.0
    const taskA: EvalTask = {
      ...syntheticTask(),
      id: 'task-a',
      relevant: [syntheticTask().relevant[0]!],
    };
    // Task B: 4 relevant units, 1 retrieved => recall 0.25
    const taskB: EvalTask = {
      ...syntheticTask(),
      id: 'task-b',
      relevant: syntheticTask().relevant.slice(0, 4),
    };
    const single = fakeResult([
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true, isSeed: true },
    ]);
    const runA: TaskStrategyRun = {
      taskId: taskA.id,
      taskTitle: taskA.title,
      strategyId: 'synthetic',
      strategyLabel: 'Synthetic',
      characterBudget: null,
      metrics: evaluateStrategyResult({
        task: taskA,
        result: single,
        snapshotUnits,
        kValues: [10],
      }),
      latency: { warmupRuns: 0, measuredRuns: 1, minMs: 1, medianMs: 1, p95Ms: null, maxMs: 1 },
    };
    const runB: TaskStrategyRun = {
      taskId: taskB.id,
      taskTitle: taskB.title,
      strategyId: 'synthetic',
      strategyLabel: 'Synthetic',
      characterBudget: null,
      metrics: evaluateStrategyResult({
        task: taskB,
        result: single,
        snapshotUnits,
        kValues: [10],
      }),
      latency: { warmupRuns: 0, measuredRuns: 1, minMs: 3, medianMs: 3, p95Ms: null, maxMs: 3 },
    };
    const [agg] = aggregateRuns([runA, runB]);
    // Macro R@10 = (1.0 + 0.25) / 2 = 0.625; Micro Recall = (1 + 1) / (1 + 4) = 0.4
    expect(agg?.meanRecallAt10).toBe(0.625);
    expect(agg?.microRecall).toBe(0.4);
  });

  it('keeps seed evidence handling symmetric between legacy and task-context strategies', () => {
    const snapshot = syntheticSnapshot();
    const operations = syntheticOperations();
    const task = syntheticTask();
    const legacy = legacyGraphImpactStrategy.retrieve({ snapshot, operations, task });
    const context = taskContextStrategy.retrieve({
      snapshot,
      operations,
      task,
      characterBudget: 256 * 1024,
    });
    expect(legacy.rankedItems[0]?.isSeed).toBe(true);
    expect(context.rankedItems[0]?.isSeed).toBe(true);
    expect(legacy.rankedItems[0]?.hasEvidence).toBe(context.rankedItems[0]?.hasEvidence);
  });

  it('reports F1 as 0 when precision and recall are defined and zero, and null only when relevance set is empty', () => {
    const task = syntheticTask();
    const snapshot = syntheticSnapshot();
    const snapshotUnits = snapshotUnitSet(snapshot, syntheticOperations());

    // Non-empty retrieved items with zero relevant hits: P=0, R=0 (both defined) => F1 must be 0.
    const zeroHit = fakeResult([
      { unitId: symbolUnit(UI, 'Button'), kind: 'symbol', hasEvidence: true },
    ]);
    const zeroMetrics = evaluateStrategyResult({
      task,
      result: zeroHit,
      snapshotUnits,
      kValues: [5],
    });
    expect(zeroMetrics.cutoffs[0]?.precisionAtK).toBe(0);
    expect(zeroMetrics.cutoffs[0]?.recallAtK).toBe(0);
    expect(zeroMetrics.cutoffs[0]?.f1AtK).toBe(0);

    // Positive precision and recall => exact harmonic mean.
    const oneHit = fakeResult([
      { unitId: symbolUnit(PAGE, 'SavedPage'), kind: 'symbol', hasEvidence: true, isSeed: true },
      { unitId: symbolUnit(UI, 'Button'), kind: 'symbol', hasEvidence: true },
    ]);
    const hitMetrics = evaluateStrategyResult({
      task,
      result: oneHit,
      snapshotUnits,
      kValues: [5],
    });
    // P = 1/2 = 0.5, R = 1/5 = 0.2 => F1 = 2*0.5*0.2 / 0.7 = 0.2857
    expect(hitMetrics.cutoffs[0]?.precisionAtK).toBe(0.5);
    expect(hitMetrics.cutoffs[0]?.recallAtK).toBe(0.2);
    expect(hitMetrics.cutoffs[0]?.f1AtK).toBe(0.2857);
  });

  it('measures exact serialized payload tokens with an optional local BPE tokenizer without estimating', () => {
    const snapshot = syntheticSnapshot();
    const operations = syntheticOperations();
    const task = syntheticTask();
    const dataset: EvalDataset = {
      ...SYNPRIVX_EVAL_DATASET,
      id: 'synthetic-tokenizer-v1',
      tasks: [task],
    };
    const tokenizer = createLocalBpeTokenizer('o200k_base');
    expect(tokenizer.metadata.packageName).toBe('gpt-tokenizer');
    expect(tokenizer.metadata.encoding).toBe('o200k_base');
    expect(tokenizer.metadata.scope).toBe('serialized-payload-only');

    const withTokens = runBenchmark({
      dataset,
      snapshot,
      operations,
      coldBuildDurationMs: 1,
      verification: {
        projectCommitActual: 'abc',
        projectCommitMatches: true,
        openapiSha256Actual: 'sha',
        openapiSha256Matches: true,
        openapiOperationCountActual: 1,
        openapiOperationCountMatches: true,
        verified: true,
        warnings: [],
      },
      budgets: [16_000, 64_000],
      warmupRuns: 0,
      measuredRuns: 1,
      tokenizer,
    });
    expect(withTokens.settings.tokenizer?.encoding).toBe('o200k_base');
    expect(withTokens.runs.every((run) => (run.metrics.payloadTokens ?? 0) > 0)).toBe(true);
    expect(withTokens.aggregates.every((agg) => (agg.meanPayloadTokens ?? 0) > 0)).toBe(true);
    const md = formatEvalMarkdown(withTokens);
    expect(md).toContain('Payload Tokens');
    expect(md).toContain('o200k_base');
    expect(md).toContain('distinct from Cursor or provider-billed');

    // Without tokenizer, payloadTokens stays null.
    const withoutTokens = runBenchmark({
      dataset,
      snapshot,
      operations,
      coldBuildDurationMs: 1,
      verification: withTokens.verification,
      budgets: [64_000],
      warmupRuns: 0,
      measuredRuns: 1,
    });
    expect(withoutTokens.settings.tokenizer).toBeNull();
    expect(withoutTokens.runs.every((run) => run.metrics.payloadTokens === null)).toBe(true);
  });

  it('validates the separately versioned SYNPRIVX_COMPACT_EVAL_DATASET (v2.0.0) while preserving v1.0.0 unchanged', () => {
    const v1 = validateEvalDataset(SYNPRIVX_EVAL_DATASET);
    const v2 = validateEvalDataset(SYNPRIVX_COMPACT_EVAL_DATASET);
    expect(v1.datasetVersion).toBe(EVAL_DATASET_VERSION);
    expect(v1.tasks).toHaveLength(6);
    expect(v2.datasetVersion).toBe(EVAL_DATASET_V2_VERSION);
    expect(v2.id).toBe('synprivx-f6-3d-v2');
    expect(v2.tasks).toHaveLength(7);
    expect(v2.tasks.slice(0, 6).map((t) => t.id)).toEqual(v1.tasks.map((t) => t.id));
    expect(v2.tasks[6]!.id).toBe('content-editor-editorial-flow');
    for (const task of v2.tasks) {
      expect(task.evidenceRequirements?.length).toBeGreaterThan(0);
    }
  });

  it('evaluates v2, compact-metadata, and compact-snippets with behavioral evidence coverage, dual tokens, and determinism', () => {
    const baseSnapshot = syntheticSnapshot();
    const extendedSpans: SymbolSpan[] = [
      ...(baseSnapshot.symbolSpans ?? []),
      { nodeId: 'component:SavedPage', file: PAGE, line: 1, column: 1, endLine: 10, endColumn: 2 },
      { nodeId: 'function:queryFn', file: PAGE, line: 3, column: 1, endLine: 6, endColumn: 2 },
    ];
    const snapshot: ProjectGraphSnapshot = { ...baseSnapshot, symbolSpans: extendedSpans };

    const pageLines = [
      'export function SavedPage() {',
      '  const enabled = signedIn && view === "content";',
      '  const queryFn = () => {',
      '    return fetch("/api/example/bookmarks");',
      '  };',
      '  return null;',
      '  // pad 7',
      '  // pad 8',
      '  // pad 9',
      '}',
    ];
    const libLines = Array.from({ length: 24 }, (_, idx) => {
      const lineNo = idx + 1;
      if (lineNo === 11) return 'export function flattenUnique(pages, idOf) {';
      if (lineNo === 16) return '  const id = idOf(item);';
      if (lineNo === 22) return '}';
      return `  // line ${lineNo}`;
    });

    const createSourceProvider = () => ({
      readFile(file: string) {
        if (file === PAGE) return { status: 'ok' as const, lines: pageLines };
        if (file === LIB) return { status: 'ok' as const, lines: libLines };
        return { status: 'missing' as const, reason: 'not in memory fixture' };
      },
    });

    const task: EvalTask = {
      ...syntheticTask(),
      evidenceRequirements: [
        {
          id: 'ev-flatten',
          title: 'flattenUnique deduplication helper',
          scope: 'analyzable',
          basis: 'savedLibrary.ts:11-22',
          spans: [
            {
              file: LIB,
              startLine: 11,
              endLine: 22,
              requiredCodeFragments: ['function flattenUnique', 'idOf(item)'],
              analyzableOwnerUnitId: symbolUnit(LIB, 'flattenUnique'),
            },
          ],
        },
        {
          id: 'ev-backend-gap',
          title: 'Backend endpoint outside frontend scope',
          scope: 'outside-frontend-scope',
          basis: 'Backend C# handler not scanned',
          spans: [],
        },
      ],
    };

    const dataset: EvalDataset = {
      ...syntheticDataset(),
      datasetVersion: EVAL_DATASET_V2_VERSION,
      tasks: [task],
    };

    const verification = {
      projectCommitActual: dataset.checkpoints.expectedCommit,
      projectCommitMatches: true,
      openapiSha256Actual: dataset.checkpoints.openapiArtifact.expectedSha256,
      openapiSha256Matches: true,
      openapiOperationCountActual: 37,
      openapiOperationCountMatches: true,
      verified: true,
      warnings: [],
    };

    const dualTokenizers = {
      o200kBase: createLocalBpeTokenizer('o200k_base'),
      cl100kBase: createLocalBpeTokenizer('cl100k_base'),
    };

    const runA = runBenchmark({
      dataset,
      snapshot,
      operations: syntheticOperations(),
      coldBuildDurationMs: 5,
      verification,
      strategies: [taskContextStrategy, compactMetadataStrategy, compactSnippetsStrategy],
      budgets: [8_000, 16_000],
      warmupRuns: 0,
      measuredRuns: 1,
      dualTokenizers,
      createSourceProvider,
    });

    const runB = runBenchmark({
      dataset,
      snapshot,
      operations: syntheticOperations(),
      coldBuildDurationMs: 5,
      verification,
      strategies: [taskContextStrategy, compactMetadataStrategy, compactSnippetsStrategy],
      budgets: [8_000, 16_000],
      warmupRuns: 0,
      measuredRuns: 1,
      dualTokenizers,
      createSourceProvider,
    });

    // Determinism across repeated runs (metrics & aggregates identical).
    expect(runA.runs.map((r) => r.metrics)).toEqual(runB.runs.map((r) => r.metrics));
    expect(runA.aggregates.every((a) => a.integrityViolations === 0 && a.budgetViolations === 0)).toBe(
      true,
    );

    const v2At16k = runA.runs.find(
      (r) => r.strategyId === 'deterministic-task-context' && r.characterBudget === 16_000,
    )!;
    const metaAt16k = runA.runs.find(
      (r) => r.strategyId === 'compact-metadata' && r.characterBudget === 16_000,
    )!;
    const snipAt16k = runA.runs.find(
      (r) => r.strategyId === 'compact-snippets' && r.characterBudget === 16_000,
    )!;

    expect(metaAt16k.metrics.serializedCharacters).toBeLessThan(v2At16k.metrics.serializedCharacters);
    expect(metaAt16k.metrics.dualPayloadTokens!.o200kBase).toBeLessThan(
      v2At16k.metrics.dualPayloadTokens!.o200kBase,
    );
    expect(metaAt16k.metrics.dualPayloadTokens!.cl100kBase).toBeLessThan(
      v2At16k.metrics.dualPayloadTokens!.cl100kBase,
    );

    // Metadata-only does NOT claim behavioral snippet coverage (`snippets-not-requested`).
    expect(metaAt16k.metrics.sourceEvidence!.completeCount).toBe(0);
    expect(metaAt16k.metrics.sourceEvidence!.attribution.snippetsNotRequested).toEqual(['ev-flatten']);
    expect(metaAt16k.metrics.sourceEvidence!.attribution.analyzerBlindSpot).toEqual([
      'ev-backend-gap',
    ]);

    // Compact with snippets covers the analyzable evidence item and cleanly separates the backend blind spot.
    expect(snipAt16k.metrics.sourceEvidence!.completeCount).toBe(1);
    expect(snipAt16k.metrics.sourceEvidence!.analyzableCompleteCoverageRate).toBe(1);
    expect(snipAt16k.metrics.sourceEvidence!.uniqueSourceLines).toBeGreaterThan(0);
    expect(snipAt16k.metrics.sourceEvidence!.duplicateOrOverlappingLines).toBe(0);
    expect(snipAt16k.metrics.sourceEvidence!.attribution.analyzerBlindSpot).toEqual([
      'ev-backend-gap',
    ]);

    const md = formatEvalMarkdown(runA);
    expect(md).toContain('Behavioral source evidence coverage');
    expect(md).toContain('Mean o200k');
  });

  it('preserves decomposed-header completeness in createGraphAssistedChunkStrategy and records provenance in runProjectBenchmark', () => {
    const snap: ProjectGraphSnapshot = {
      schemaVersion: '1.1.0',
      analysisDurationMs: 1,
      nodeCount: 1,
      edgeCount: 0,
      nodes: [node('component:web/src/SavedPage.tsx:1:1:SavedPage', 'REACT_COMPONENT', 'SavedPage', PAGE, 1)],
      edges: [],
      omissions: [],
      diagnostics: [],
    };
    const headerChunk: SourceChunk = {
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      id: 'chunk:header',
      file: PAGE,
      kind: 'component',
      symbolName: 'SavedPage',
      enclosingSymbol: null,
      span: { startLine: 1, startColumn: 1, endLine: 2, endColumn: 30 },
      text: 'export function SavedPage() {\n  return <div />;',
      contentHash: createHash('sha256')
        .update('export function SavedPage() {\n  return <div />;', 'utf8')
        .digest('hex'),
      sourceFileHash: null,
      graphNodeIds: ['component:web/src/SavedPage.tsx:1:1:SavedPage'],
      parentChunkId: null,
      childChunkIds: ['chunk:child'],
      completeness: 'decomposed-header',
      oversized: false,
      redacted: false,
      untrustedSourceData: true,
    };
    const childChunk: SourceChunk = {
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      id: 'chunk:child',
      file: PAGE,
      kind: 'mutation-config',
      symbolName: 'remove',
      enclosingSymbol: 'SavedPage',
      span: { startLine: 4, startColumn: 1, endLine: 4, endColumn: 20 },
      text: 'const remove = () => 1;',
      contentHash: createHash('sha256').update('const remove = () => 1;', 'utf8').digest('hex'),
      sourceFileHash: null,
      graphNodeIds: [],
      parentChunkId: 'chunk:header',
      childChunkIds: [],
      completeness: 'complete',
      oversized: false,
      redacted: false,
      untrustedSourceData: true,
    };

    const index = buildGraphChunkIndex(snap, [headerChunk, childChunk]);
    const strategy = createGraphAssistedChunkStrategy({ index });
    const res = strategy.retrieve({
      snapshot: snap,
      operations: [],
      task: syntheticTask(),
      characterBudget: 16_000,
    });

    expect(res.integrityCheck).toEqual({ valid: true, errors: [] });
    expect(res.snippetTelemetry?.snippets.map((s) => s.status)).toEqual([
      'decomposed-header',
      'complete',
    ]);

    // Offline project benchmark with strategyKeys captures provenance & graphChunkIndexAudit
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-eval-prov-'));
    fs.mkdirSync(path.join(tmpRoot, 'apps/web/src'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRoot, 'apps/web/src/SavedPage.tsx'),
      'export function SavedPage() { return <div>ok</div>; }\n',
      'utf8',
    );
    const openapiJson = JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Test', version: '1.0.0' },
      paths: {
        '/api/saved': {
          get: { operationId: 'getSaved', responses: { '200': { description: 'ok' } } },
        },
      },
    });
    fs.writeFileSync(path.join(tmpRoot, 'openapi.json'), openapiJson, 'utf8');
    fs.writeFileSync(
      path.join(tmpRoot, 'fssync.config.json'),
      JSON.stringify({
        frontend: { root: './apps/web' },
        backend: { openapi: './openapi.json' },
      }),
      'utf8',
    );
    const ds: EvalDataset = {
      ...syntheticDataset(),
      checkpoints: {
        ...syntheticDataset().checkpoints,
        openapiArtifact: {
          description: 'test',
          expectedSha256: createHash('sha256').update(openapiJson, 'utf8').digest('hex'),
          expectedOperationCount: 1,
          expectedOpenApiVersion: '3.0.3',
        },
      },
      tasks: [
        {
          ...syntheticTask(),
          query: {
            symbols: ['SavedPage'],
            direction: 'dependencies',
            maxDepth: 2,
            relation: 'semantic',
          },
        },
      ],
    };

    const report = runProjectBenchmark({
      dataset: ds,
      projectRoot: tmpRoot,
      configPath: 'fssync.config.json',
      strategyKeys: ['compact-metadata', 'experimental-graph-chunks'],
      budgets: [16_000],
      warmupRuns: 0,
      measuredRuns: 1,
    });

    expect(report.provenance).toBeDefined();
    expect(report.provenance!.datasetId).toBe(ds.id);
    expect(report.provenance!.provenanceVerified).toBe(true);
    expect(report.provenance!.targetRepo.inputsStableDuringRun).toBe(true);
    expect(report.provenance!.targetRepo.changedDuringRun).toEqual([]);
    // Non-git temp dir clearly distinguishes unavailable git data from a clean tree
    expect(report.provenance!.targetRepo.gitAvailable).toBe(false);
    expect(report.provenance!.targetRepo.workingTreeClean).toBeNull();
    expect(report.provenance!.targetRepo.gitHead).toBeNull();
    expect(report.provenance!.targetRepo.gitStatusShort).toBeNull();
    expect(report.provenance!.strategyVersions['experimental-graph-chunks']).toContain('0.1.0-experimental');
    expect(report.provenance!.targetRepo.frontendFileCount).toBe(1);
    expect(report.provenance!.targetRepo.frontendFileCountAfter).toBe(1);
    expect(report.provenance!.targetRepo.frontendContentFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(report.provenance!.targetRepo.snapshotContentFingerprint).toBe(
      report.provenance!.targetRepo.frontendContentFingerprint,
    );
    expect(report.provenance!.targetRepo.frontendContentFingerprintAfter).toBe(
      report.provenance!.targetRepo.frontendContentFingerprint,
    );
    expect(Object.keys(report.provenance!.targetRepo.frontendFileManifest)).toEqual([
      'apps/web/src/SavedPage.tsx',
    ]);
    expect(report.graphChunkIndexAudit?.summary.totalChunks).toBeGreaterThanOrEqual(1);
    const md = formatEvalMarkdown(report);
    expect(md).toContain('Target frontend fingerprint');

    // Portable scannerRepo independence check: never assumes workspace has .git,
    // and proves process.cwd() (even a different real git repo) does not affect scannerRepo.
    const originalCwd = process.cwd();
    const nonRepoCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-eval-cwd-'));
    try {
      process.chdir(nonRepoCwd);
      const fromNonRepoCwd = runProjectBenchmark({
        dataset: ds,
        projectRoot: tmpRoot,
        configPath: 'fssync.config.json',
        strategyKeys: ['compact-metadata'],
        budgets: [16_000],
        warmupRuns: 0,
        measuredRuns: 1,
      });
      expect(fromNonRepoCwd.provenance!.scannerRepo.resolvedFrom).toBe('scanner-package-location');
      expect(fromNonRepoCwd.provenance!.scannerRepo).toEqual(report.provenance!.scannerRepo);
    } finally {
      process.chdir(originalCwd);
    }

    // Exercise available clean Git checkout vs unavailable Git AND prove cwd pointing at a
    // different Git repo does not hijack scannerRepo.
    let gitBinaryAvailable = false;
    try {
      execFileSync('git', ['--version'], { stdio: 'ignore' });
      gitBinaryAvailable = true;
    } catch {
      // git binary unavailable in this environment
    }
    if (gitBinaryAvailable) {
      const gitTargetRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-eval-git-target-'));
      fs.mkdirSync(path.join(gitTargetRoot, 'apps/web/src'), { recursive: true });
      fs.writeFileSync(
        path.join(gitTargetRoot, 'apps/web/src/SavedPage.tsx'),
        'export function SavedPage() { return <div>clean git</div>; }\n',
        'utf8',
      );
      fs.writeFileSync(path.join(gitTargetRoot, 'openapi.json'), openapiJson, 'utf8');
      fs.writeFileSync(
        path.join(gitTargetRoot, 'fssync.config.json'),
        JSON.stringify({
          frontend: { root: './apps/web' },
          backend: { openapi: './openapi.json' },
        }),
        'utf8',
      );
      execFileSync('git', ['-C', gitTargetRoot, 'init'], { stdio: 'ignore' });
      execFileSync('git', ['-C', gitTargetRoot, 'config', 'user.email', 'test@example.com'], {
        stdio: 'ignore',
      });
      execFileSync('git', ['-C', gitTargetRoot, 'config', 'user.name', 'Test'], {
        stdio: 'ignore',
      });
      execFileSync('git', ['-C', gitTargetRoot, 'add', '.'], { stdio: 'ignore' });
      execFileSync('git', ['-C', gitTargetRoot, 'commit', '-m', 'init'], { stdio: 'ignore' });
      const gitTargetHead = execFileSync('git', ['-C', gitTargetRoot, 'rev-parse', 'HEAD'], {
        encoding: 'utf8',
      }).trim();

      try {
        process.chdir(gitTargetRoot);
        const fromOtherGitCwd = runProjectBenchmark({
          dataset: ds,
          projectRoot: gitTargetRoot,
          configPath: 'fssync.config.json',
          strategyKeys: ['compact-metadata'],
          budgets: [16_000],
          warmupRuns: 0,
          measuredRuns: 1,
        });
        // Target repo has verified clean git metadata
        expect(fromOtherGitCwd.provenance!.targetRepo.gitAvailable).toBe(true);
        expect(fromOtherGitCwd.provenance!.targetRepo.workingTreeClean).toBe(true);
        expect(fromOtherGitCwd.provenance!.targetRepo.gitHead).toBe(gitTargetHead);
        expect(fromOtherGitCwd.provenance!.targetRepo.gitStatusShort).toEqual([]);
        // Scanner repo MUST NOT pick up gitTargetRoot's HEAD from process.cwd()
        expect(fromOtherGitCwd.provenance!.scannerRepo.resolvedFrom).toBe(
          'scanner-package-location',
        );
        expect(fromOtherGitCwd.provenance!.scannerRepo).toEqual(report.provenance!.scannerRepo);
        expect(fromOtherGitCwd.provenance!.scannerRepo.gitHead).not.toBe(gitTargetHead);
      } finally {
        process.chdir(originalCwd);
      }
    }

    // Detects a newly ADDED eligible frontend file during benchmark execution even when Git is unavailable
    const addedFile = path.join(tmpRoot, 'apps/web/src/AddedDuringRun.tsx');
    let addedOnce = false;
    const addingStrategy = {
      id: 'adding-probe',
      label: 'Adding probe',
      supportsBudget: true,
      retrieve(input: Parameters<typeof compactMetadataStrategy.retrieve>[0]) {
        if (!addedOnce) {
          addedOnce = true;
          fs.writeFileSync(
            addedFile,
            'export function AddedDuringRun() { return <span>new</span>; }\n',
            'utf8',
          );
        }
        return compactMetadataStrategy.retrieve(input);
      },
    };
    const addedDriftReport = runProjectBenchmark({
      dataset: ds,
      projectRoot: tmpRoot,
      configPath: 'fssync.config.json',
      strategies: [addingStrategy],
      budgets: [16_000],
      warmupRuns: 0,
      measuredRuns: 1,
    });
    expect(addedDriftReport.provenance!.targetRepo.gitAvailable).toBe(false);
    expect(addedDriftReport.provenance!.provenanceVerified).toBe(false);
    expect(addedDriftReport.provenance!.targetRepo.inputsStableDuringRun).toBe(false);
    expect(addedDriftReport.provenance!.targetRepo.frontendFileCount).toBe(1);
    expect(addedDriftReport.provenance!.targetRepo.frontendFileCountAfter).toBe(2);
    expect(addedDriftReport.provenance!.targetRepo.changedDuringRun).toContain(
      'frontend-file-added:apps/web/src/AddedDuringRun.tsx',
    );
    expect(addedDriftReport.provenance!.targetRepo.frontendContentFingerprintAfter).not.toBe(
      addedDriftReport.provenance!.targetRepo.frontendContentFingerprint,
    );
    fs.rmSync(addedFile, { force: true });

    // Detects target input mutation occurring during benchmark execution
    const targetFile = path.join(tmpRoot, 'apps/web/src/SavedPage.tsx');
    let mutatedOnce = false;
    const mutatingStrategy = {
      id: 'mutating-probe',
      label: 'Mutating probe',
      supportsBudget: true,
      retrieve(input: Parameters<typeof compactMetadataStrategy.retrieve>[0]) {
        if (!mutatedOnce) {
          mutatedOnce = true;
          fs.writeFileSync(
            targetFile,
            'export function SavedPage() { return <div>changed mid-run</div>; }\n',
            'utf8',
          );
        }
        return compactMetadataStrategy.retrieve(input);
      },
    };
    const driftedReport = runProjectBenchmark({
      dataset: ds,
      projectRoot: tmpRoot,
      configPath: 'fssync.config.json',
      strategies: [mutatingStrategy],
      budgets: [16_000],
      warmupRuns: 0,
      measuredRuns: 1,
    });
    expect(driftedReport.provenance!.provenanceVerified).toBe(false);
    expect(driftedReport.provenance!.targetRepo.inputsStableDuringRun).toBe(false);
    expect(driftedReport.provenance!.targetRepo.changedDuringRun).toContain(
      'frontend-file-changed:apps/web/src/SavedPage.tsx',
    );
    expect(driftedReport.provenance!.targetRepo.frontendContentFingerprintAfter).not.toBe(
      driftedReport.provenance!.targetRepo.frontendContentFingerprint,
    );

    // failOnInputDrift throws when target changes during run
    mutatedOnce = false;
    expect(() =>
      runProjectBenchmark({
        dataset: ds,
        projectRoot: tmpRoot,
        configPath: 'fssync.config.json',
        strategies: [
          {
            ...mutatingStrategy,
            retrieve(input) {
              if (!mutatedOnce) {
                mutatedOnce = true;
                fs.writeFileSync(
                  targetFile,
                  'export function SavedPage() { return <div>changed again</div>; }\n',
                  'utf8',
                );
              }
              return compactMetadataStrategy.retrieve(input);
            },
          },
        ],
        budgets: [16_000],
        warmupRuns: 0,
        measuredRuns: 1,
        failOnInputDrift: true,
      }),
    ).toThrow(/Benchmark input drift detected/);
  });
});

function fakeResult(
  items: readonly {
    unitId: string;
    kind: StrategyResult['rankedItems'][number]['kind'];
    hasEvidence: boolean;
    isSeed?: boolean;
  }[],
): StrategyResult {
  const rankedItems = items.map((item, idx) => ({
    ...item,
    rank: idx + 1,
    distance: idx,
    evidenceCount: item.hasEvidence ? 1 : 0,
  }));
  const seedUnitIds = rankedItems.filter((item) => item.isSeed).map((item) => item.unitId);
  const returnedOperationUnits = rankedItems
    .filter((item) => item.kind === 'operation')
    .map((item) => item.unitId);
  const returnedDiagnosticUnits = rankedItems
    .filter((item) => item.kind === 'diagnostic')
    .map((item) => item.unitId);
  const text = JSON.stringify(rankedItems);
  return {
    strategyId: 'synthetic',
    strategyLabel: 'Synthetic',
    characterBudget: null,
    seedUnitIds,
    rankedItems,
    returnedOperationUnits,
    returnedDiagnosticUnits,
    returnedNodeCount: rankedItems.filter((item) => item.kind !== 'diagnostic').length,
    returnedDiagnosticCount: returnedDiagnosticUnits.length,
    globalDiagnosticCount: returnedDiagnosticUnits.length,
    ambiguousSeedCount: 0,
    missingSeedCount: 0,
    boundedByDepth: false,
    unretrievedBeyondDepth: 0,
    budgetTruncated: false,
    omittedByBudget: {
      nodes: 0,
      relationships: 0,
      diagnostics: 0,
      operations: 0,
      analysisOmissions: 0,
    },
    serializedCharacters: text.length,
    utf8Bytes: Buffer.byteLength(text, 'utf8'),
    rawPayload: rankedItems,
  };
}

function syntheticOperations(): TaskOperationContract[] {
  return [
    {
      method: 'GET',
      path: '/api/example/bookmarks',
      operationId: 'ListBookmarks',
      parameters: [],
      requestBodyRequired: null,
      responseStatuses: ['200'],
    },
  ];
}

function syntheticSnapshot(): ProjectGraphSnapshot {
  const nodes: GraphNode[] = [
    node('component:SavedPage', 'REACT_COMPONENT', 'SavedPage', PAGE, 27),
    node('component:Button', 'REACT_COMPONENT', 'Button', UI, 33),
    node('function:flattenUnique', 'FUNCTION', 'flattenUnique', LIB, 11),
    node('function:queryFn', 'FUNCTION', 'queryFn', PAGE, 43),
    node('call:bookmarks', 'API_CALL', 'GET /api/example/bookmarks', PAGE, 44),
    node('operation:GET /api/example/bookmarks', 'API_OPERATION', 'GET /api/example/bookmarks'),
    node('component:BookCover', 'REACT_COMPONENT', 'BookCover', COVER, 1),
  ];
  const edges: GraphEdge[] = [
    edge('component:Button', 'component:SavedPage', 'RENDERS', ['jsx Button']),
    edge('function:flattenUnique', 'component:SavedPage', 'CALLS', ['call SavedPage.tsx:90']),
    edge('function:queryFn', 'component:SavedPage', 'ENCLOSED_BY', ['lexical SavedPage.tsx:43']),
    edge('call:bookmarks', 'function:queryFn', 'CALLS', ['call SavedPage.tsx:44']),
    edge('operation:GET /api/example/bookmarks', 'call:bookmarks', 'CONSUMES_API', ['GET /api/example/bookmarks']),
  ];
  const spans: SymbolSpan[] = [
    { nodeId: 'function:flattenUnique', file: LIB, line: 11, column: 1, endLine: 22, endColumn: 1 },
  ];
  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 2,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    linkedCalls: 1,
    nodes,
    edges,
    omissions: [],
    diagnostics: [
      {
        source: 'structure',
        file: LIB,
        line: 16,
        column: 1,
        reason: 'unresolved-callee',
        detail: "Call of 'idOf' does not resolve to one scanned function.",
        classification: 'unresolved-local',
        classificationEvidence: ['parameter idOf'],
      },
      {
        source: 'structure',
        file: COVER,
        line: 28,
        column: 1,
        reason: 'unresolved-callee',
        detail: "Call of 'setFailed' does not resolve to one scanned function.",
        classification: 'framework-boundary',
        classificationEvidence: ['useState setter'],
      },
    ],
    diagnosticCounts: {
      'framework-boundary': 1,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 1,
      unknown: 0,
    },
    symbolSpans: spans,
  };
}

function syntheticTask(): EvalTask {
  return {
    id: 'saved-bookmark-removal',
    title: 'Saved bookmark removal',
    summary: 'Synthetic SavedPage dependency retrieval task.',
    query: {
      symbols: [{ name: 'SavedPage', file: PAGE }],
      direction: 'dependencies',
      maxDepth: 4,
      relation: 'semantic',
    },
    relevant: [
      {
        unitId: symbolUnit(PAGE, 'SavedPage'),
        kind: 'symbol',
        provenance: 'verified-graph',
        basis: 'component declaration',
      },
      {
        unitId: operationUnit('GET', '/api/example/bookmarks'),
        kind: 'operation',
        provenance: 'verified-graph',
        basis: 'bookmark list endpoint',
      },
      {
        unitId: symbolUnit(LIB, 'flattenUnique'),
        kind: 'symbol',
        provenance: 'verified-graph',
        basis: 'deduplication helper',
      },
      {
        unitId: diagnosticUnit(LIB, 16, 'unresolved-callee'),
        kind: 'diagnostic',
        provenance: 'verified-graph',
        basis: 'unresolved callback diagnostic in savedLibrary',
      },
      {
        unitId: behaviorUnit('saved-inactive-tab-not-fetched'),
        kind: 'behavior',
        provenance: 'verified-behavior',
        basis: 'enabled flag behavior outside static graph',
      },
    ],
    candidates: [
      {
        unitId: symbolUnit(COVER, 'BookCover'),
        kind: 'symbol',
        provenance: 'candidate',
        basis: 'unverified candidate',
      },
    ],
    irrelevant: [
      {
        unitId: symbolUnit(UI, 'Button'),
        kind: 'symbol',
        basis: 'generic button primitive',
      },
    ],
    incompleteLabelsNote: 'Synthetic task with incomplete labels.',
  };
}

function syntheticDataset(overrides?: {
  expectedSha256?: string;
  expectedOperationCount?: number;
}): EvalDataset {
  return {
    datasetVersion: EVAL_DATASET_VERSION,
    id: 'synthetic-eval-v1',
    description: 'Synthetic dataset for automated tests.',
    checkpoints: {
      projectName: 'synthetic',
      expectedCommit: 'a'.repeat(40),
      scannerBaseCommit: 'b'.repeat(40),
      openapiArtifact: {
        description: 'Synthetic OpenAPI',
        expectedSha256: overrides?.expectedSha256 ?? 'c'.repeat(64),
        expectedOperationCount: overrides?.expectedOperationCount ?? 1,
        expectedOpenApiVersion: '3.1.1',
      },
    },
    tasks: [syntheticTask()],
    recordedLiveEvidence: [
      {
        recordedAt: '2026-11-24T07:46:00Z',
        server: 'user-fullstack-sync-ai',
        taskId: 'saved-bookmark-removal',
        seedInput: 'SavedPage @ web/src/SavedPage.tsx',
        direction: 'dependencies',
        relation: 'semantic',
        maxDepth: 4,
        characterBudget: 16_000,
        serializedCharacters: 14_776,
        returnedNodes: 10,
        budgetOmittedNodes: 49,
        budgetOmittedRelationships: 49,
        globalDiagnostics: 92,
        taskScopedDiagnostics: 21,
        returnedDiagnostics: 0,
        returnedOperations: 0,
        nodesBeyondDepth: 12,
        descriptionUsedForRetrieval: false,
        note: 'Recorded live observation.',
      },
    ],
  };
}

function node(
  id: string,
  type: GraphNode['type'],
  name: string,
  filePath?: string,
  line?: number,
): GraphNode {
  return {
    id,
    type,
    name,
    ...(filePath ? { filePath, location: { line: line ?? 1, column: 1 } } : {}),
  };
}

function edge(
  source: string,
  target: string,
  type: GraphEdge['type'],
  evidence?: string[],
): GraphEdge {
  return { source, target, type, ...(evidence ? { evidence } : {}) };
}
