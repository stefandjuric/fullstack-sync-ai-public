import type {
  IncrementalRefreshProjection,
  IncrementalRefreshResult,
} from './types.js';

/**
 * Redacted projection for reports — omits absolute paths and large payloads.
 */
export function projectIncrementalRefresh(
  result: IncrementalRefreshResult,
): IncrementalRefreshProjection {
  return {
    schemaVersion: result.schemaVersion,
    artifactId: result.artifactId,
    projectId: result.projectId,
    dryRun: result.dryRun,
    generationConsistency: result.generationConsistency,
    actionSummaries: result.actions.map((a) => ({
      providerId: String(a.providerId),
      action: a.action,
      status: a.status,
      reason: a.reason,
    })),
    invocations: result.invocations,
    planSummary: {
      requiredPassiveImports: result.plan.requiredPassiveImports,
      requiredCorrelationRecomputation: result.plan.requiredCorrelationRecomputation,
      executed: false,
    },
    skippedWork: result.skippedWork,
    blockedWork: result.blockedWork,
    unsupportedWork: result.unsupportedWork,
    notes: [
      'Passive provider orchestration only — not analyzer-level incremental execution.',
      'Lifecycle plans remain non-executing projections (executed:false).',
      'Correlation recomputation is monolithic when required.',
      'imported-tool-claim evidence does not prove runtime enforcement.',
    ],
    untrustedSourceData: true,
    analysisCompleted: false,
    analyzerIncrementalClaim: false,
  };
}

export function formatIncrementalRefreshReport(result: IncrementalRefreshResult): string {
  const p = projectIncrementalRefresh(result);
  const lines = [
    `Incremental intelligence refresh (${p.schemaVersion})`,
    `projectId=${p.projectId} dryRun=${p.dryRun} generationConsistency=${p.generationConsistency}`,
    `imports: sarif=${p.invocations.sarifImports} csn=${p.invocations.csnImports} odata=${p.invocations.odataImports} correlation=${p.invocations.correlationRuns}`,
    `plan: imports=[${p.planSummary.requiredPassiveImports.join(',')}] correlate=${p.planSummary.requiredCorrelationRecomputation}`,
    ...p.actionSummaries.map(
      (a) => `  - ${a.providerId}: ${a.action}/${a.status} — ${a.reason}`,
    ),
  ];
  return `${lines.join('\n')}\n`;
}
