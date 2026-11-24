import {
  DEFAULT_EVAL_K_VALUES,
  type AggregateStrategySummary,
  type CanonicalUnitId,
  type CutoffMetrics,
  type DiscoveryMetrics,
  type EvalTask,
  type LatencyStats,
  type PayloadTokenizer,
  type RetrievedItem,
  type StrategyResult,
  type TaskEvaluationMetrics,
  type TaskStrategyRun,
} from './types.js';

export interface EvaluateRunOptions {
  task: EvalTask;
  result: StrategyResult;
  snapshotUnits: ReadonlySet<CanonicalUnitId>;
  /** Uncapped result from the same strategy to separate retrieval misses from budget losses. */
  uncappedResult?: StrategyResult;
  kValues?: readonly number[];
  /** Optional local tokenizer used strictly inside evaluation to count exact serialized payload tokens. */
  tokenizer?: PayloadTokenizer;
}

export function deduplicateItems(items: readonly RetrievedItem[]): {
  unique: RetrievedItem[];
  duplicateCount: number;
} {
  const seen = new Set<CanonicalUnitId>();
  const unique: RetrievedItem[] = [];
  let duplicateCount = 0;
  for (const item of items) {
    if (seen.has(item.unitId)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(item.unitId);
    unique.push(item);
  }
  return { unique, duplicateCount };
}

export function evaluateStrategyResult(options: EvaluateRunOptions): TaskEvaluationMetrics {
  const { task, result, snapshotUnits } = options;
  const kValues = options.kValues ?? DEFAULT_EVAL_K_VALUES;

  const relevantSet = new Set(task.relevant.map((item) => item.unitId));
  const candidateSet = new Set(task.candidates.map((item) => item.unitId));
  const irrelevantSet = new Set(task.irrelevant.map((item) => item.unitId));

  const verifiedGraphRelevant = task.relevant.filter(
    (item) => item.provenance === 'verified-graph',
  ).length;
  const verifiedBehaviorRelevant = task.relevant.filter(
    (item) => item.provenance === 'verified-behavior',
  ).length;

  const snapshotPresentSet = new Set(
    task.relevant.filter((item) => snapshotUnits.has(item.unitId)).map((item) => item.unitId),
  );

  const { unique, duplicateCount } = deduplicateItems(result.rankedItems);
  const retrievedSet = new Set(unique.map((item) => item.unitId));

  const uncappedUnique = options.uncappedResult
    ? deduplicateItems(options.uncappedResult.rankedItems).unique
    : unique;
  const uncappedSet = new Set(uncappedUnique.map((item) => item.unitId));

  let relevantRetrievedCount = 0;
  let confirmedIrrelevantRetrievedCount = 0;
  let unjudgedRetrievedCount = 0;
  let candidateRetrievedCount = 0;
  let relevantWithEvidence = 0;
  let firstRelevantRank: number | null = null;

  for (let index = 0; index < unique.length; index += 1) {
    const item = unique[index]!;
    if (relevantSet.has(item.unitId)) {
      relevantRetrievedCount += 1;
      if (item.hasEvidence) relevantWithEvidence += 1;
      if (firstRelevantRank === null) firstRelevantRank = index + 1;
    } else if (irrelevantSet.has(item.unitId)) {
      confirmedIrrelevantRetrievedCount += 1;
    } else {
      unjudgedRetrievedCount += 1;
      if (candidateSet.has(item.unitId)) candidateRetrievedCount += 1;
    }
  }

  const mrr = firstRelevantRank === null ? 0 : round4(1 / firstRelevantRank);

  const cutoffs = computeCutoffs(unique, relevantSet, irrelevantSet, snapshotPresentSet, kValues);

  // Seed-excluded discovery evaluation: excludes explicitly supplied seeds from both
  // the ranked list and the relevant denominator so MRR/Recall measure actual discovery.
  const seedUnitSet = new Set<CanonicalUnitId>(result.seedUnitIds ?? []);
  for (const item of unique) {
    if (item.isSeed) seedUnitSet.add(item.unitId);
  }
  const nonSeedRelevantSet = new Set([...relevantSet].filter((unitId) => !seedUnitSet.has(unitId)));
  const nonSeedSnapshotSet = new Set(
    [...snapshotPresentSet].filter((unitId) => !seedUnitSet.has(unitId)),
  );
  const nonSeedUnique = unique.filter((item) => !seedUnitSet.has(item.unitId));

  let nonSeedRelevantRetrievedCount = 0;
  let nonSeedRelevantWithEvidence = 0;
  let firstNonSeedRelevantRank: number | null = null;
  for (let index = 0; index < nonSeedUnique.length; index += 1) {
    const item = nonSeedUnique[index]!;
    if (nonSeedRelevantSet.has(item.unitId)) {
      nonSeedRelevantRetrievedCount += 1;
      if (item.hasEvidence) nonSeedRelevantWithEvidence += 1;
      if (firstNonSeedRelevantRank === null) firstNonSeedRelevantRank = index + 1;
    }
  }
  const discovery: DiscoveryMetrics = {
    totalNonSeedRelevant: nonSeedRelevantSet.size,
    snapshotPresentNonSeedRelevant: nonSeedSnapshotSet.size,
    nonSeedRetrievedUniqueCount: nonSeedUnique.length,
    nonSeedRelevantRetrievedCount,
    mrr: firstNonSeedRelevantRank === null ? 0 : round4(1 / firstNonSeedRelevantRank),
    evidenceCoverage:
      nonSeedRelevantRetrievedCount === 0
        ? null
        : round4(nonSeedRelevantWithEvidence / nonSeedRelevantRetrievedCount),
    cutoffs: computeCutoffs(
      nonSeedUnique,
      nonSeedRelevantSet,
      irrelevantSet,
      nonSeedSnapshotSet,
      kValues,
    ),
  };

  // Failure attribution: disjoint partition of missed relevant units
  const analyzerCoverageMissing = task.relevant
    .map((item) => item.unitId)
    .filter((unitId) => !snapshotUnits.has(unitId))
    .sort((a, b) => a.localeCompare(b));

  const retrievalMissed = task.relevant
    .map((item) => item.unitId)
    .filter((unitId) => snapshotUnits.has(unitId) && !uncappedSet.has(unitId))
    .sort((a, b) => a.localeCompare(b));

  const budgetDropped = task.relevant
    .map((item) => item.unitId)
    .filter(
      (unitId) => snapshotUnits.has(unitId) && uncappedSet.has(unitId) && !retrievedSet.has(unitId),
    )
    .sort((a, b) => a.localeCompare(b));

  const uncappedRelevantCount = task.relevant.filter((item) => uncappedSet.has(item.unitId)).length;
  const budgetRetentionRatio =
    uncappedRelevantCount === 0 ? null : round4(relevantRetrievedCount / uncappedRelevantCount);

  const relevantOps = task.relevant
    .filter((item) => item.kind === 'operation')
    .map((item) => item.unitId);
  const returnedOpSet = new Set(result.returnedOperationUnits);
  const uncappedOpSet = new Set((options.uncappedResult ?? result).returnedOperationUnits);
  const retainedOps = relevantOps.filter((unitId) => returnedOpSet.has(unitId));
  const uncappedOps = relevantOps.filter((unitId) => uncappedOpSet.has(unitId));
  const droppedOps = uncappedOps.filter((unitId) => !returnedOpSet.has(unitId));

  const relevantDiags = task.relevant
    .filter((item) => item.kind === 'diagnostic')
    .map((item) => item.unitId);
  const returnedDiagSet = new Set(result.returnedDiagnosticUnits);
  const uncappedDiagSet = new Set((options.uncappedResult ?? result).returnedDiagnosticUnits);
  const retainedDiags = relevantDiags.filter((unitId) => returnedDiagSet.has(unitId));
  const uncappedDiags = relevantDiags.filter((unitId) => uncappedDiagSet.has(unitId));
  const droppedDiags = uncappedDiags.filter((unitId) => !returnedDiagSet.has(unitId));

  return {
    totalRelevant: relevantSet.size,
    verifiedGraphRelevant,
    verifiedBehaviorRelevant,
    candidateCount: candidateSet.size,
    confirmedIrrelevantLabeled: irrelevantSet.size,
    snapshotPresentRelevant: snapshotPresentSet.size,
    snapshotCoverage:
      relevantSet.size === 0 ? null : round4(snapshotPresentSet.size / relevantSet.size),
    retrievedRawCount: result.rankedItems.length,
    retrievedUniqueCount: unique.length,
    duplicateCount,
    relevantRetrievedCount,
    confirmedIrrelevantRetrievedCount,
    unjudgedRetrievedCount,
    unjudgedRatio: unique.length === 0 ? null : round4(unjudgedRetrievedCount / unique.length),
    candidateRetrievedCount,
    mrr,
    cutoffs,
    discovery,
    evidenceCoverage:
      relevantRetrievedCount === 0 ? null : round4(relevantWithEvidence / relevantRetrievedCount),
    budgetRetentionRatio,
    operationRetention: {
      relevantOperations: relevantOps.length,
      uncappedRetained: uncappedOps.length,
      retainedAtBudget: retainedOps.length,
      retainedUnits: retainedOps,
      droppedByBudget: droppedOps,
    },
    diagnosticRetention: {
      relevantDiagnostics: relevantDiags.length,
      uncappedRetained: uncappedDiags.length,
      retainedAtBudget: retainedDiags.length,
      retainedUnits: retainedDiags,
      droppedByBudget: droppedDiags,
    },
    failureAttribution: {
      analyzerCoverageMissing,
      retrievalMissed,
      budgetDropped,
    },
    serializedCharacters: result.serializedCharacters,
    utf8Bytes: result.utf8Bytes,
    payloadTokens: options.tokenizer
      ? options.tokenizer.countTokens(result.serializedPayload ?? JSON.stringify(result.rawPayload))
      : null,
    ambiguousSeedCount: result.ambiguousSeedCount,
    missingSeedCount: result.missingSeedCount,
    boundedByDepth: result.boundedByDepth,
    unretrievedBeyondDepth: result.unretrievedBeyondDepth,
    budgetTruncated: result.budgetTruncated,
    omittedByBudget: { ...result.omittedByBudget },
  };
}

export function computeLatencyStats(
  samplesMs: readonly number[],
  warmupRuns: number,
): LatencyStats {
  if (samplesMs.length === 0) {
    return {
      warmupRuns,
      measuredRuns: 0,
      minMs: 0,
      medianMs: 0,
      p95Ms: null,
      maxMs: 0,
    };
  }
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const p95Index = Math.ceil(0.95 * sorted.length) - 1;
  const p95 =
    sorted.length >= 5 ? round3(sorted[Math.min(sorted.length - 1, Math.max(0, p95Index))]!) : null;
  return {
    warmupRuns,
    measuredRuns: sorted.length,
    minMs: round3(sorted[0]!),
    medianMs: round3(median),
    p95Ms: p95,
    maxMs: round3(sorted[sorted.length - 1]!),
  };
}

export function aggregateRuns(runs: readonly TaskStrategyRun[]): AggregateStrategySummary[] {
  const groups = new Map<string, TaskStrategyRun[]>();
  for (const run of runs) {
    const key = `${run.strategyId}\0${run.characterBudget ?? 'none'}`;
    const list = groups.get(key) ?? [];
    list.push(run);
    groups.set(key, list);
  }

  const summaries: AggregateStrategySummary[] = [];
  for (const group of groups.values()) {
    const first = group[0];
    if (!first) continue;
    const n = group.length;
    const cutoffValue = (run: TaskStrategyRun, k: number) =>
      run.metrics.cutoffs.find((c) => c.k === k);

    const mean = (values: readonly number[]) =>
      values.length === 0 ? 0 : round4(values.reduce((sum, v) => sum + v, 0) / values.length);
    const meanNullable = (values: readonly (number | null)[]) => {
      const present = values.filter((v): v is number => v !== null);
      return present.length === 0 ? null : mean(present);
    };

    const medians = group.map((run) => run.latency.medianMs).sort((a, b) => a - b);
    const mid = Math.floor(medians.length / 2);
    const medianLatencyMs =
      medians.length === 0
        ? 0
        : round3(
            medians.length % 2 === 1 ? medians[mid]! : (medians[mid - 1]! + medians[mid]!) / 2,
          );

    const discoveryCutoffValue = (run: TaskStrategyRun, k: number) =>
      run.metrics.discovery.cutoffs.find((c) => c.k === k);

    const totalRelevantAll = group.reduce((sum, run) => sum + run.metrics.totalRelevant, 0);
    const totalRelevantRetrievedAll = group.reduce(
      (sum, run) => sum + run.metrics.relevantRetrievedCount,
      0,
    );
    const totalSnapshotPresentAll = group.reduce(
      (sum, run) => sum + run.metrics.snapshotPresentRelevant,
      0,
    );

    const tokenValues = group
      .map((run) => run.metrics.payloadTokens)
      .filter((value): value is number => value !== null);
    const meanPayloadTokens =
      tokenValues.length === n
        ? Math.round(tokenValues.reduce((sum, value) => sum + value, 0) / n)
        : null;

    summaries.push({
      strategyId: first.strategyId,
      strategyLabel: first.strategyLabel,
      characterBudget: first.characterBudget,
      taskCount: n,
      meanMrr: mean(group.map((run) => run.metrics.mrr)),
      meanDiscoveryMrr: mean(group.map((run) => run.metrics.discovery.mrr)),
      meanPrecisionAt5: mean(group.map((run) => cutoffValue(run, 5)?.precisionAtK ?? 0)),
      meanPrecisionAt10: mean(group.map((run) => cutoffValue(run, 10)?.precisionAtK ?? 0)),
      meanDiscoveryPrecisionAt10: mean(
        group.map((run) => discoveryCutoffValue(run, 10)?.precisionAtK ?? 0),
      ),
      meanRecallAt10: mean(group.map((run) => cutoffValue(run, 10)?.recallAtK ?? 0)),
      meanDiscoveryRecallAt10: mean(
        group.map((run) => discoveryCutoffValue(run, 10)?.recallAtK ?? 0),
      ),
      meanSnapshotRecallAt10: meanNullable(
        group.map((run) => cutoffValue(run, 10)?.snapshotRecallAtK ?? null),
      ),
      microRecall:
        totalRelevantAll === 0 ? 0 : round4(totalRelevantRetrievedAll / totalRelevantAll),
      microSnapshotRecall:
        totalSnapshotPresentAll === 0
          ? null
          : round4(totalRelevantRetrievedAll / totalSnapshotPresentAll),
      meanSnapshotCoverage: meanNullable(group.map((run) => run.metrics.snapshotCoverage)),
      meanEvidenceCoverage: meanNullable(group.map((run) => run.metrics.evidenceCoverage)),
      meanDiscoveryEvidenceCoverage: meanNullable(
        group.map((run) => run.metrics.discovery.evidenceCoverage),
      ),
      meanBudgetRetentionRatio: meanNullable(group.map((run) => run.metrics.budgetRetentionRatio)),
      totalAnalyzerCoverageMissing: group.reduce(
        (sum, run) => sum + run.metrics.failureAttribution.analyzerCoverageMissing.length,
        0,
      ),
      totalRetrievalMissed: group.reduce(
        (sum, run) => sum + run.metrics.failureAttribution.retrievalMissed.length,
        0,
      ),
      totalBudgetDropped: group.reduce(
        (sum, run) => sum + run.metrics.failureAttribution.budgetDropped.length,
        0,
      ),
      totalRelevantOperationsRetained: group.reduce(
        (sum, run) => sum + run.metrics.operationRetention.retainedAtBudget,
        0,
      ),
      totalRelevantOperationsExpected: group.reduce(
        (sum, run) => sum + run.metrics.operationRetention.relevantOperations,
        0,
      ),
      totalRelevantDiagnosticsRetained: group.reduce(
        (sum, run) => sum + run.metrics.diagnosticRetention.retainedAtBudget,
        0,
      ),
      totalRelevantDiagnosticsExpected: group.reduce(
        (sum, run) => sum + run.metrics.diagnosticRetention.relevantDiagnostics,
        0,
      ),
      meanSerializedCharacters: Math.round(
        group.reduce((sum, run) => sum + run.metrics.serializedCharacters, 0) / n,
      ),
      meanUtf8Bytes: Math.round(group.reduce((sum, run) => sum + run.metrics.utf8Bytes, 0) / n),
      meanPayloadTokens,
      medianLatencyMs,
    });
  }

  return summaries;
}

function computeCutoffs(
  unique: readonly RetrievedItem[],
  relevantSet: ReadonlySet<CanonicalUnitId>,
  irrelevantSet: ReadonlySet<CanonicalUnitId>,
  snapshotPresentSet: ReadonlySet<CanonicalUnitId>,
  kValues: readonly number[],
): CutoffMetrics[] {
  return kValues.map((k) => {
    const slice = unique.slice(0, k);
    let relevantInTopK = 0;
    let confirmedIrrelevantInTopK = 0;
    let unjudgedInTopK = 0;
    for (const item of slice) {
      if (relevantSet.has(item.unitId)) relevantInTopK += 1;
      else if (irrelevantSet.has(item.unitId)) confirmedIrrelevantInTopK += 1;
      else unjudgedInTopK += 1;
    }
    const denom = slice.length;
    const precisionAtK = denom === 0 ? 0 : round4(relevantInTopK / denom);
    const judgedDenom = relevantInTopK + confirmedIrrelevantInTopK;
    const judgedPrecisionAtK = judgedDenom === 0 ? null : round4(relevantInTopK / judgedDenom);
    const recallAtK = relevantSet.size === 0 ? 0 : round4(relevantInTopK / relevantSet.size);
    const snapshotRecallAtK =
      snapshotPresentSet.size === 0 ? null : round4(relevantInTopK / snapshotPresentSet.size);
    const f1AtK =
      relevantSet.size === 0
        ? null
        : precisionAtK === 0 || recallAtK === 0
          ? 0
          : round4((2 * precisionAtK * recallAtK) / (precisionAtK + recallAtK));
    return {
      k,
      precisionAtK,
      judgedPrecisionAtK,
      recallAtK,
      snapshotRecallAtK,
      f1AtK,
      relevantInTopK,
      confirmedIrrelevantInTopK,
      unjudgedInTopK,
    };
  });
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round3(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}
