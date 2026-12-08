import type { EvalReport, TaskStrategyRun } from './types.js';

export function formatEvalJson(report: EvalReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function formatEvalMarkdown(report: EvalReport): string {
  const lines: string[] = [];
  lines.push(`# Retrieval Evaluation Report — ${report.datasetId}`);
  lines.push('');
  lines.push(
    `Dataset version \`${report.datasetVersion}\`, report version \`${report.reportVersion}\`, graph schema \`${report.snapshotSummary.schemaVersion}\`.`,
  );
  lines.push('');
  lines.push('## Checkpoints and snapshot');
  lines.push('');
  lines.push(`- Target project: \`${report.checkpoints.projectName}\``);
  lines.push(
    `- Expected project commit: \`${report.checkpoints.expectedCommit}\` (actual: \`${report.verification.projectCommitActual ?? 'not checked'}\`, match: ${String(report.verification.projectCommitMatches ?? 'n/a')})`,
  );
  lines.push(`- Scanner base commit: \`${report.checkpoints.scannerBaseCommit}\``);
  lines.push(
    `- OpenAPI SHA-256: \`${report.verification.openapiSha256Actual}\` (match: ${String(report.verification.openapiSha256Matches)})`,
  );
  lines.push(
    `- OpenAPI operations: ${report.verification.openapiOperationCountActual} (expected: ${report.checkpoints.openapiArtifact.expectedOperationCount})`,
  );
  lines.push(
    `- Cold snapshot build: ${report.snapshotSummary.coldBuildDurationMs} ms (${report.snapshotSummary.nodeCount} nodes, ${report.snapshotSummary.edgeCount} edges, ${report.snapshotSummary.diagnosticCount} diagnostics, ${report.snapshotSummary.symbolSpansCount} spans)`,
  );
  lines.push(
    `- Cached timing settings: ${report.settings.warmupRuns} warm-up runs, ${report.settings.measuredRuns} measured runs`,
  );
  if (report.settings.tokenizer) {
    lines.push(
      `- Payload tokenizer (eval-only): \`${report.settings.tokenizer.packageName}@${report.settings.tokenizer.packageVersion}\` (\`${report.settings.tokenizer.encoding}\`, scope: \`${report.settings.tokenizer.scope}\`)`,
    );
  }
  for (const strategy of report.settings.strategies) {
    lines.push(`- Strategy \`${strategy.id}\`: ${strategy.note}`);
  }
  if (report.provenance) {
    const p = report.provenance;
    lines.push(`- Generated at: \`${p.generatedAt}\``);
    lines.push(
      `- Provenance verified (inputs stable before/after run): ${String(p.provenanceVerified)} (changes detected: ${p.targetRepo.changedDuringRun.length})`,
    );
    lines.push(
      `- Target repo git status: available=${String(p.targetRepo.gitAvailable)}, HEAD \`${p.targetRepo.gitHead ?? 'unavailable'}\`, clean=${p.targetRepo.gitAvailable ? String(p.targetRepo.workingTreeClean) : 'unavailable (null)'}, entries=${p.targetRepo.gitStatusShort ? p.targetRepo.gitStatusShort.length : 'unavailable'}`,
    );
    lines.push(
      `- Target frontend fingerprint (\`${p.targetRepo.frontendRoot}\`, ${p.targetRepo.frontendFileCount} files): before=\`${p.targetRepo.frontendContentFingerprint}\`, after=\`${p.targetRepo.frontendContentFingerprintAfter}\``,
    );
    lines.push(
      `- Scanner repo git status (from ${p.scannerRepo.resolvedFrom}): available=${String(p.scannerRepo.gitAvailable)}, HEAD \`${p.scannerRepo.gitHead ?? 'unavailable'}\`, clean=${p.scannerRepo.gitAvailable ? String(p.scannerRepo.workingTreeClean) : 'unavailable (null)'}`,
    );
  }
  lines.push('');

  const hasDualTokens = report.aggregates.some(
    (row) => row.meanO200kTokens !== undefined && row.meanO200kTokens !== null,
  );
  const hasTokens = report.settings.tokenizer !== null && !hasDualTokens;
  const hasSourceEvidence = report.aggregates.some((row) => row.sourceEvidenceSummary !== undefined);

  lines.push('## Aggregate strategy comparison (macro means + micro recall/counts)');
  lines.push('');
  lines.push(
    `| Strategy | Budget | MRR | Disc MRR | P@5 | P@10 | Disc P@10 | R@10 | Disc R@10 | Micro R | Micro Snap R | Disc Evid | Budget Ret | Ops Kept | Diags Kept | Chars | UTF-8 Bytes |${hasDualTokens ? ' Mean o200k | Mean cl100k | Sum o200k | Sum cl100k |' : hasTokens ? ' Payload Tokens |' : ''} Median ms |`,
  );
  lines.push(
    `| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |${hasDualTokens ? ' ---: | ---: | ---: | ---: |' : hasTokens ? ' ---: |' : ''} ---: |`,
  );
  for (const row of report.aggregates) {
    const tokenCols = hasDualTokens
      ? ` ${row.meanO200kTokens ?? 'n/a'} | ${row.meanCl100kTokens ?? 'n/a'} | ${row.totalO200kTokens ?? 'n/a'} | ${row.totalCl100kTokens ?? 'n/a'} |`
      : hasTokens
        ? ` ${row.meanPayloadTokens ?? 'n/a'} |`
        : '';
    lines.push(
      `| ${row.strategyLabel} | ${formatBudget(row.characterBudget)} | ${fmtNum(row.meanMrr)} | ${fmtNum(row.meanDiscoveryMrr)} | ${fmtNum(row.meanPrecisionAt5)} | ${fmtNum(row.meanPrecisionAt10)} | ${fmtNum(row.meanDiscoveryPrecisionAt10)} | ${fmtNum(row.meanRecallAt10)} | ${fmtNum(row.meanDiscoveryRecallAt10)} | ${fmtNum(row.microRecall)} | ${fmtNullable(row.microSnapshotRecall)} | ${fmtNullable(row.meanDiscoveryEvidenceCoverage)} | ${fmtNullable(row.meanBudgetRetentionRatio)} | ${row.totalRelevantOperationsRetained}/${row.totalRelevantOperationsExpected} | ${row.totalRelevantDiagnosticsRetained}/${row.totalRelevantDiagnosticsExpected} | ${row.meanSerializedCharacters} | ${row.meanUtf8Bytes} |${tokenCols} ${row.medianLatencyMs} |`,
    );
  }
  lines.push('');

  if (hasSourceEvidence) {
    lines.push('## Behavioral source evidence coverage (separate from graph retrieval coverage)');
    lines.push('');
    lines.push(
      '| Strategy | Budget | Complete | Partial | Missing | Complete Rate | Analyzable Complete | Spans Complete/Partial/Total | Unique Lines | Dup/Overlap Lines | Snips Kept | Budget Omitted | Missing/Stale/Rej/Redacted | Blind Spot | Retr Miss | Extract Gap | Budget Miss |',
    );
    lines.push(
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |',
    );
    for (const row of report.aggregates) {
      const ev = row.sourceEvidenceSummary;
      if (!ev) continue;
      lines.push(
        `| ${row.strategyLabel} | ${formatBudget(row.characterBudget)} | ${ev.completeCount}/${ev.totalRequirements} | ${ev.partialCount} | ${ev.missingCount} | ${fmtNullable(ev.completeCoverageRate)} | ${fmtNullable(ev.analyzableCompleteCoverageRate)} | ${ev.retainedCompleteSpans}/${ev.retainedPartialSpans}/${ev.totalRequiredSpans} | ${ev.totalUniqueSourceLines} | ${ev.totalDuplicateOrOverlappingLines} | ${ev.totalSnippetsRetained} | ${ev.totalSnippetsBudgetOmitted} | ${ev.totalSnippetsMissing}/${ev.totalSnippetsStale}/${ev.totalSnippetsRejected}/${ev.totalSnippetsRedacted} | ${ev.attributionCounts.analyzerBlindSpot} | ${ev.attributionCounts.retrievalMiss} | ${ev.attributionCounts.snippetExtractionGap} | ${ev.attributionCounts.budgetOmitted} |`,
      );
    }
    lines.push('');
  }

  lines.push('## Failure attribution (aggregate counts)');
  lines.push('');
  lines.push(
    '| Strategy | Budget | Analyzer coverage missing | Retrieval missed | Budget dropped |',
  );
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  for (const row of report.aggregates) {
    lines.push(
      `| ${row.strategyLabel} | ${formatBudget(row.characterBudget)} | ${row.totalAnalyzerCoverageMissing} | ${row.totalRetrievalMissed} | ${row.totalBudgetDropped} |`,
    );
  }
  lines.push('');

  lines.push('## Per-task results');
  lines.push('');
  lines.push(
    '| Task | Strategy | Budget | MRR | Disc MRR | P@10 | Judged P@10 | R@10 | Disc R@10 | Snap Cov | Ops Kept | Diags Kept | Analyzer Miss | Retr Miss | Budget Drop | Unjudged | Chars | Med ms | p95 ms |',
  );
  lines.push(
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  );
  for (const run of report.runs) {
    lines.push(formatRunRow(run));
  }
  lines.push('');

  if (report.recordedLiveEvidence.length > 0) {
    lines.push('## Recorded live MCP evidence (separate from controlled benchmark)');
    lines.push('');
    for (const item of report.recordedLiveEvidence) {
      lines.push(
        `- \`${item.taskId}\` on \`${item.server}\` (${item.recordedAt}): ${item.seedInput}, ${item.direction}/${item.relation}, maxDepth ${item.maxDepth}, budget ${item.characterBudget} -> ${item.serializedCharacters} chars, ${item.returnedNodes} nodes (${item.budgetOmittedNodes} omitted), ${item.returnedDiagnostics}/${item.taskScopedDiagnostics} task diagnostics (${item.globalDiagnostics} global), ${item.returnedOperations} operations, ${item.nodesBeyondDepth} beyond depth, \`descriptionUsedForRetrieval: ${String(item.descriptionUsedForRetrieval)}\`.`,
      );
    }
    lines.push('');
  }

  lines.push('## Limitations');
  lines.push('');
  for (const line of report.limitations) {
    lines.push(`- ${line}`);
  }
  lines.push('');

  return lines.join('\n');
}

function formatRunRow(run: TaskStrategyRun): string {
  const c10 = run.metrics.cutoffs.find((item) => item.k === 10);
  const d10 = run.metrics.discovery.cutoffs.find((item) => item.k === 10);
  return `| ${run.taskId} | ${run.strategyId} | ${formatBudget(run.characterBudget)} | ${fmtNum(run.metrics.mrr)} | ${fmtNum(run.metrics.discovery.mrr)} | ${fmtNum(c10?.precisionAtK ?? 0)} | ${fmtNullable(c10?.judgedPrecisionAtK ?? null)} | ${fmtNum(c10?.recallAtK ?? 0)} | ${fmtNum(d10?.recallAtK ?? 0)} | ${fmtNullable(run.metrics.snapshotCoverage)} | ${run.metrics.operationRetention.retainedAtBudget}/${run.metrics.operationRetention.relevantOperations} | ${run.metrics.diagnosticRetention.retainedAtBudget}/${run.metrics.diagnosticRetention.relevantDiagnostics} | ${run.metrics.failureAttribution.analyzerCoverageMissing.length} | ${run.metrics.failureAttribution.retrievalMissed.length} | ${run.metrics.failureAttribution.budgetDropped.length} | ${run.metrics.unjudgedRetrievedCount} | ${run.metrics.serializedCharacters} | ${run.latency.medianMs} | ${run.latency.p95Ms === null ? 'n/a' : String(run.latency.p95Ms)} |`;
}

function formatBudget(budget: number | null): string {
  return budget === null ? 'uncapped' : String(budget);
}

function fmtNum(value: number): string {
  return value.toFixed(3);
}

function fmtNullable(value: number | null): string {
  return value === null ? 'n/a' : value.toFixed(3);
}
