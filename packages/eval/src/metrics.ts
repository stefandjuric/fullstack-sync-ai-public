import type { ProjectGraphSnapshot } from '@fssync/core';
import { evaluateLayeredEvidence } from './layered-evidence.js';
import {
  DEFAULT_EVAL_K_VALUES,
  type AggregateStrategySummary,
  type BehavioralEvidenceRequirement,
  type CanonicalUnitId,
  type CutoffMetrics,
  type DiscoveryMetrics,
  type DualTokenCounts,
  type EvalTask,
  type EvidenceCoverageStatus,
  type EvidenceFailureReason,
  type EvidenceItemEvaluation,
  type LatencyStats,
  type PayloadTokenizer,
  type RetrievedItem,
  type ReturnedSourceSnippet,
  type SourceEvidenceMetrics,
  type SourceEvidenceSpan,
  type StrategyResult,
  type TaskEvaluationMetrics,
  type TaskStrategyRun,
} from './types.js';

export interface EvaluateRunOptions {
  task: EvalTask;
  result: StrategyResult;
  snapshotUnits: ReadonlySet<CanonicalUnitId>;
  /** Optional full snapshot enabling layered metadata-vs-source evidence scoring. */
  snapshot?: ProjectGraphSnapshot;
  /** Uncapped result from the same strategy to separate retrieval misses from budget losses. */
  uncappedResult?: StrategyResult;
  kValues?: readonly number[];
  /** Optional local tokenizer used strictly inside evaluation to count exact serialized payload tokens. */
  tokenizer?: PayloadTokenizer;
  /** Optional dual local BPE tokenizers (`o200k_base` and `cl100k_base`) strictly for serialized payloads. */
  dualTokenizers?: {
    o200kBase: PayloadTokenizer;
    cl100kBase: PayloadTokenizer;
  };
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

  const serializedPayload = result.serializedPayload ?? JSON.stringify(result.rawPayload);
  const dualPayloadTokens: DualTokenCounts | undefined = options.dualTokenizers
    ? {
        o200kBase: options.dualTokenizers.o200kBase.countTokens(serializedPayload),
        cl100kBase: options.dualTokenizers.cl100kBase.countTokens(serializedPayload),
      }
    : undefined;

  const integrityValid = result.integrityCheck ? result.integrityCheck.valid : true;
  const budgetValid =
    result.characterBudget === null || result.serializedCharacters <= result.characterBudget;

  const sourceEvidence =
    task.evidenceRequirements && task.evidenceRequirements.length > 0
      ? evaluateSourceEvidence(
          task.evidenceRequirements,
          result,
          options.uncappedResult ?? result,
          snapshotUnits,
          uncappedSet,
        )
      : undefined;

  const layeredEvidence = options.snapshot
    ? evaluateLayeredEvidence({
        task,
        result,
        snapshot: options.snapshot,
        snapshotUnits,
      })
    : undefined;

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
    payloadTokens: options.tokenizer ? options.tokenizer.countTokens(serializedPayload) : null,
    ...(dualPayloadTokens ? { dualPayloadTokens } : {}),
    integrityValid,
    budgetValid,
    ...(sourceEvidence ? { sourceEvidence } : {}),
    ...(layeredEvidence ? { layeredEvidence } : {}),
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

    const totalSerializedCharacters = group.reduce(
      (sum, run) => sum + run.metrics.serializedCharacters,
      0,
    );
    const dualO200k = group
      .map((run) => run.metrics.dualPayloadTokens?.o200kBase ?? null)
      .filter((value): value is number => value !== null);
    const dualCl100k = group
      .map((run) => run.metrics.dualPayloadTokens?.cl100kBase ?? null)
      .filter((value): value is number => value !== null);
    const totalO200kTokens =
      dualO200k.length === n ? dualO200k.reduce((sum, v) => sum + v, 0) : null;
    const totalCl100kTokens =
      dualCl100k.length === n ? dualCl100k.reduce((sum, v) => sum + v, 0) : null;
    const meanO200kTokens = totalO200kTokens === null ? null : Math.round(totalO200kTokens / n);
    const meanCl100kTokens = totalCl100kTokens === null ? null : Math.round(totalCl100kTokens / n);

    const integrityViolations = group.filter((run) => run.metrics.integrityValid === false).length;
    const budgetViolations = group.filter((run) => run.metrics.budgetValid === false).length;

    const evidenceRuns = group
      .map((run) => run.metrics.sourceEvidence)
      .filter((ev): ev is SourceEvidenceMetrics => ev !== undefined);
    const sourceEvidenceSummary =
      evidenceRuns.length > 0 ? aggregateSourceEvidence(evidenceRuns) : undefined;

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
      meanSerializedCharacters: Math.round(totalSerializedCharacters / n),
      meanUtf8Bytes: Math.round(group.reduce((sum, run) => sum + run.metrics.utf8Bytes, 0) / n),
      meanPayloadTokens,
      totalSerializedCharacters,
      totalO200kTokens,
      totalCl100kTokens,
      meanO200kTokens,
      meanCl100kTokens,
      integrityViolations,
      budgetViolations,
      ...(sourceEvidenceSummary ? { sourceEvidenceSummary } : {}),
      medianLatencyMs,
    });
  }

  return summaries;
}

function evaluateSpanCoverage(
  span: SourceEvidenceSpan,
  snippets: readonly ReturnedSourceSnippet[],
): EvidenceCoverageStatus {
  const matching = snippets.filter(
    (snip) =>
      snip.file === span.file && snip.startLine <= span.endLine && snip.endLine >= span.startLine,
  );
  if (matching.length === 0) return 'missing';

  // Build line coverage set and concatenated overlapping snippet text for fragment verification.
  const coveredLines = new Set<number>();
  for (const snip of matching) {
    const lo = Math.max(span.startLine, snip.startLine);
    const hi = Math.min(span.endLine, snip.endLine);
    for (let line = lo; line <= hi; line += 1) coveredLines.add(line);
  }
  const combinedCode = matching.map((snip) => snip.code).join('\n');
  const matchedFragments = span.requiredCodeFragments.filter((frag) => combinedCode.includes(frag));

  const requiredLineCount = span.endLine - span.startLine + 1;
  const allLinesCovered = coveredLines.size >= requiredLineCount;
  const allFragmentsPresent = matchedFragments.length === span.requiredCodeFragments.length;

  // Complete requires BOTH full span line coverage AND every required behavioral code fragment.
  // Partial requires at least one required code fragment or partial span line overlap.
  if (allLinesCovered && allFragmentsPresent) return 'complete';
  if (matchedFragments.length > 0 || coveredLines.size > 0) return 'partial';
  return 'missing';
}

function evaluateRequirementStatus(
  req: BehavioralEvidenceRequirement,
  snippets: readonly ReturnedSourceSnippet[],
): { status: EvidenceCoverageStatus; completeSpans: number; partialSpans: number } {
  if (req.scope === 'outside-frontend-scope' || req.spans.length === 0) {
    return { status: 'missing', completeSpans: 0, partialSpans: 0 };
  }
  let completeSpans = 0;
  let partialSpans = 0;
  for (const span of req.spans) {
    const spanStatus = evaluateSpanCoverage(span, snippets);
    if (spanStatus === 'complete') completeSpans += 1;
    else if (spanStatus === 'partial') partialSpans += 1;
  }
  if (completeSpans === req.spans.length) {
    return { status: 'complete', completeSpans, partialSpans };
  }
  if (completeSpans > 0 || partialSpans > 0) {
    return { status: 'partial', completeSpans, partialSpans };
  }
  return { status: 'missing', completeSpans: 0, partialSpans: 0 };
}

function evaluateSourceEvidence(
  requirements: readonly BehavioralEvidenceRequirement[],
  result: StrategyResult,
  uncappedResult: StrategyResult,
  snapshotUnits: ReadonlySet<CanonicalUnitId>,
  uncappedRetrievedUnits: ReadonlySet<CanonicalUnitId>,
): SourceEvidenceMetrics {
  const telemetry = result.snippetTelemetry;
  const snippets = telemetry?.snippets ?? [];
  const uncappedSnippets = uncappedResult.snippetTelemetry?.snippets ?? [];
  const requested = telemetry?.requested === true;

  // Count unique vs duplicate/overlapping source lines returned across all snippets.
  const seenLines = new Set<string>();
  let totalReturnedLines = 0;
  for (const snip of snippets) {
    for (let line = snip.startLine; line <= snip.endLine; line += 1) {
      totalReturnedLines += 1;
      seenLines.add(`${snip.file}:${line}`);
    }
  }
  const uniqueSourceLines = seenLines.size;
  const duplicateOrOverlappingLines = Math.max(0, totalReturnedLines - uniqueSourceLines);

  const analyzerBlindSpot: string[] = [];
  const retrievalMiss: string[] = [];
  const snippetExtractionGap: string[] = [];
  const budgetOmitted: string[] = [];
  const snippetsNotRequested: string[] = [];

  let analyzableRequirements = 0;
  let outsideScopeRequirements = 0;
  let completeCount = 0;
  let partialCount = 0;
  let missingCount = 0;
  let analyzableCompleteCount = 0;
  let totalRequiredSpans = 0;
  let retainedCompleteSpans = 0;
  let retainedPartialSpans = 0;

  const items: EvidenceItemEvaluation[] = [];

  for (const req of requirements) {
    if (req.scope === 'analyzable') analyzableRequirements += 1;
    else outsideScopeRequirements += 1;
    totalRequiredSpans += req.spans.length;

    const current = evaluateRequirementStatus(req, snippets);
    const uncapped = evaluateRequirementStatus(req, uncappedSnippets);
    retainedCompleteSpans += current.completeSpans;
    retainedPartialSpans += current.partialSpans;

    if (current.status === 'complete') {
      completeCount += 1;
      if (req.scope === 'analyzable') analyzableCompleteCount += 1;
    } else if (current.status === 'partial') {
      partialCount += 1;
    } else {
      missingCount += 1;
    }

    let failureReason: EvidenceFailureReason;
    if (current.status === 'complete') {
      failureReason = 'covered';
    } else if (
      req.scope === 'outside-frontend-scope' ||
      req.spans.some(
        (span) => span.analyzableOwnerUnitId !== null && !snapshotUnits.has(span.analyzableOwnerUnitId),
      )
    ) {
      failureReason = 'analyzer-blind-spot';
      analyzerBlindSpot.push(req.id);
    } else if (!requested) {
      failureReason = 'snippets-not-requested';
      snippetsNotRequested.push(req.id);
    } else if (
      uncapped.status === 'complete' ||
      (uncapped.status === 'partial' && current.status === 'missing')
    ) {
      failureReason = 'budget-omitted';
      budgetOmitted.push(req.id);
    } else if (
      req.spans.some(
        (span) =>
          span.analyzableOwnerUnitId !== null &&
          !uncappedRetrievedUnits.has(span.analyzableOwnerUnitId),
      )
    ) {
      failureReason = 'retrieval-miss';
      retrievalMiss.push(req.id);
    } else {
      failureReason = 'snippet-extraction-gap';
      snippetExtractionGap.push(req.id);
    }

    items.push({
      id: req.id,
      title: req.title,
      scope: req.scope,
      status: current.status,
      failureReason,
      totalSpans: req.spans.length,
      completeSpans: current.completeSpans,
      partialSpans: current.partialSpans,
    });
  }

  const totalRequirements = requirements.length;
  return {
    totalRequirements,
    analyzableRequirements,
    outsideScopeRequirements,
    completeCount,
    partialCount,
    missingCount,
    completeCoverageRate: totalRequirements === 0 ? null : round4(completeCount / totalRequirements),
    anyCoverageRate:
      totalRequirements === 0 ? null : round4((completeCount + partialCount) / totalRequirements),
    analyzableCompleteCoverageRate:
      analyzableRequirements === 0 ? null : round4(analyzableCompleteCount / analyzableRequirements),
    totalRequiredSpans,
    retainedCompleteSpans,
    retainedPartialSpans,
    uniqueSourceLines,
    duplicateOrOverlappingLines,
    snippetCounts: {
      requested,
      candidates: telemetry?.candidates ?? 0,
      retained: telemetry?.retained ?? 0,
      missing: telemetry?.missing ?? 0,
      stale: telemetry?.stale ?? 0,
      rejected: telemetry?.rejected ?? 0,
      redacted: telemetry?.redacted ?? 0,
      unavailable: telemetry?.unavailable ?? 0,
      omittedByBudget: telemetry?.omittedByBudget ?? 0,
      omittedByOverlap: telemetry?.omittedByOverlap ?? 0,
    },
    attribution: {
      analyzerBlindSpot,
      retrievalMiss,
      snippetExtractionGap,
      budgetOmitted,
      snippetsNotRequested,
    },
    items,
  };
}

function aggregateSourceEvidence(
  runs: readonly SourceEvidenceMetrics[],
): NonNullable<AggregateStrategySummary['sourceEvidenceSummary']> {
  const totalRequirements = runs.reduce((s, r) => s + r.totalRequirements, 0);
  const analyzableRequirements = runs.reduce((s, r) => s + r.analyzableRequirements, 0);
  const outsideScopeRequirements = runs.reduce((s, r) => s + r.outsideScopeRequirements, 0);
  const completeCount = runs.reduce((s, r) => s + r.completeCount, 0);
  const partialCount = runs.reduce((s, r) => s + r.partialCount, 0);
  const missingCount = runs.reduce((s, r) => s + r.missingCount, 0);
  const analyzableCompleteCount = runs.reduce(
    (s, r) => s + r.items.filter((i) => i.scope === 'analyzable' && i.status === 'complete').length,
    0,
  );
  return {
    totalRequirements,
    analyzableRequirements,
    outsideScopeRequirements,
    completeCount,
    partialCount,
    missingCount,
    completeCoverageRate: totalRequirements === 0 ? null : round4(completeCount / totalRequirements),
    anyCoverageRate:
      totalRequirements === 0 ? null : round4((completeCount + partialCount) / totalRequirements),
    analyzableCompleteCoverageRate:
      analyzableRequirements === 0 ? null : round4(analyzableCompleteCount / analyzableRequirements),
    totalRequiredSpans: runs.reduce((s, r) => s + r.totalRequiredSpans, 0),
    retainedCompleteSpans: runs.reduce((s, r) => s + r.retainedCompleteSpans, 0),
    retainedPartialSpans: runs.reduce((s, r) => s + r.retainedPartialSpans, 0),
    totalUniqueSourceLines: runs.reduce((s, r) => s + r.uniqueSourceLines, 0),
    totalDuplicateOrOverlappingLines: runs.reduce((s, r) => s + r.duplicateOrOverlappingLines, 0),
    totalSnippetsRetained: runs.reduce((s, r) => s + r.snippetCounts.retained, 0),
    totalSnippetsMissing: runs.reduce((s, r) => s + r.snippetCounts.missing, 0),
    totalSnippetsStale: runs.reduce((s, r) => s + r.snippetCounts.stale, 0),
    totalSnippetsRejected: runs.reduce((s, r) => s + r.snippetCounts.rejected, 0),
    totalSnippetsRedacted: runs.reduce((s, r) => s + r.snippetCounts.redacted, 0),
    totalSnippetsUnavailable: runs.reduce((s, r) => s + r.snippetCounts.unavailable, 0),
    totalSnippetsBudgetOmitted: runs.reduce((s, r) => s + r.snippetCounts.omittedByBudget, 0),
    totalSnippetsOverlapOmitted: runs.reduce((s, r) => s + r.snippetCounts.omittedByOverlap, 0),
    attributionCounts: {
      analyzerBlindSpot: runs.reduce((s, r) => s + r.attribution.analyzerBlindSpot.length, 0),
      retrievalMiss: runs.reduce((s, r) => s + r.attribution.retrievalMiss.length, 0),
      snippetExtractionGap: runs.reduce((s, r) => s + r.attribution.snippetExtractionGap.length, 0),
      budgetOmitted: runs.reduce((s, r) => s + r.attribution.budgetOmitted.length, 0),
      snippetsNotRequested: runs.reduce((s, r) => s + r.attribution.snippetsNotRequested.length, 0),
    },
  };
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
