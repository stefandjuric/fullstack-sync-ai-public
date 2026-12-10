import { redactSourcePath, redactText } from '@fssync/core';
import type {
  ProviderLifecycleProjection,
  ProviderLifecycleStatus,
} from './types.js';

function redactRelativePath(relativePath: string): string {
  // Keep project-relative paths; strip any accidental absolute segments.
  if (relativePath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(relativePath)) {
    return redactSourcePath(relativePath);
  }
  return relativePath.replace(/\\/g, '/');
}

/**
 * Redacted readiness/lifecycle projection for future agent/MCP integration.
 * No credentials, absolute machine paths, or raw private artifact content.
 */
export function projectProviderLifecycle(
  status: ProviderLifecycleStatus,
): ProviderLifecycleProjection {
  const notes: string[] = [
    'Detection never implies completed analysis.',
    'Lifecycle plans are not executed operations.',
    'OData and CAP OpenAPI remain discovery-only in F14.5.',
    'Fiori remains hook-only.',
  ];

  if (status.correlation.recomputationRequired) {
    notes.push(
      redactText(
        status.correlation.reason ?? 'Correlation recomputation required.',
      ),
    );
  }

  for (const d of status.diagnostics) {
    if (d.severity === 'error' || d.severity === 'warning') {
      notes.push(redactText(`${d.code}: ${d.message}`));
    }
  }

  return {
    schemaVersion: status.schemaVersion,
    artifactId: status.artifactId,
    projectId: status.projectId,
    analysisCompleted: false,
    providers: status.providers.map((p) => ({
      providerId: p.providerId,
      implementationStatus: p.implementationStatus,
      configurationStatus: p.configurationStatus,
      lifecycleState: p.lifecycleState,
      snapshotAvailability: p.snapshotAvailability,
      snapshotFreshness: p.snapshotFreshness,
      passiveImportSupport: p.passiveImportSupport,
      artifactDiscoverySupport: p.artifactDiscoverySupport,
      candidateCount: p.candidateIds.length,
      knownLimitations: p.knownLimitations,
    })),
    candidateSummaries: status.candidates.map((c) => ({
      providerId: c.providerId,
      kind: c.kind,
      relativePath: redactRelativePath(c.relativePath),
      origin: c.origin,
      detectionConfidence: c.detectionConfidence,
      validated: false as const,
    })),
    correlation: {
      availability: status.correlation.availability,
      freshness: status.correlation.freshness,
      recomputationRequired: status.correlation.recomputationRequired,
      reason: status.correlation.reason
        ? redactText(status.correlation.reason)
        : undefined,
    },
    planSummary: {
      itemCount: status.plan.items.length,
      requiredPassiveImports: status.plan.requiredPassiveImports,
      requiredCorrelationRecomputation: status.plan.requiredCorrelationRecomputation,
      blockedCount: status.plan.blockedOperations.length,
      executed: false,
    },
    discovery: status.discovery,
    notes: [...new Set(notes)],
    untrustedSourceData: true,
  };
}

export function formatLifecycleProjectionReport(
  projection: ProviderLifecycleProjection,
): string {
  const lines: string[] = [
    `Provider lifecycle projection (${projection.schemaVersion})`,
    `projectId=${projection.projectId}`,
    `analysisCompleted=${projection.analysisCompleted}`,
    `candidates=${projection.candidateSummaries.length}`,
    `correlation=${projection.correlation.availability}/${projection.correlation.freshness}` +
      ` recompute=${projection.correlation.recomputationRequired}`,
    `plan items=${projection.planSummary.itemCount} blocked=${projection.planSummary.blockedCount}`,
    '',
    'Providers:',
  ];
  for (const p of projection.providers) {
    lines.push(
      `- ${p.providerId}: ${p.implementationStatus} / ${p.lifecycleState}` +
        ` snapshot=${p.snapshotAvailability} candidates=${p.candidateCount}`,
    );
  }
  if (projection.notes.length > 0) {
    lines.push('', 'Notes:');
    for (const note of projection.notes) {
      lines.push(`- ${note}`);
    }
  }
  return `${lines.join('\n')}\n`;
}
