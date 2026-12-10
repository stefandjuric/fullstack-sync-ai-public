import type { CorrelationProjection, CorrelationSnapshot } from './types.js';
import { CORRELATION_PROVIDER_ID, CORRELATION_SCHEMA_VERSION } from './types.js';

export function projectCorrelation(snapshot: CorrelationSnapshot): CorrelationProjection {
  const notes = [
    'Correlations are evidence-backed relationships, not dependency-graph edges.',
    'Exact resolutions require explicit hooks, qualified identities, or unique source-range proof.',
    'Documentation proposals never auto-approve; test proposals keep satisfactionClaim unverified.',
    'Fiori entries are identity hooks only until a Fiori importer exists.',
  ];
  if (snapshot.freshness === 'stale') {
    notes.push('Snapshot freshness is stale — do not present as current working-tree truth.');
  }
  if (snapshot.unsupportedCapabilities.length > 0) {
    notes.push(`Unsupported/hook-only: ${snapshot.unsupportedCapabilities.join(', ')}`);
  }

  return {
    schemaVersion: CORRELATION_SCHEMA_VERSION,
    providerId: CORRELATION_PROVIDER_ID,
    completeness: snapshot.completeness,
    freshness: snapshot.freshness,
    statistics: snapshot.statistics,
    correlations: snapshot.correlations.map((c) => ({
      id: c.id,
      relationshipType: c.relationshipType,
      resolution: c.resolution,
      matchMechanism: c.matchMechanism,
      sourceEvidenceId: c.sourceEvidenceId,
      targetEvidenceId: c.targetEvidenceId,
      reason: c.reason,
      claimClass: c.claimClass,
    })),
    diagnostics: snapshot.diagnostics,
    unsupportedCapabilities: snapshot.unsupportedCapabilities,
    fioriHookCount: snapshot.fioriHooks.length,
    notes,
    untrustedSourceData: true,
  };
}

export function formatCorrelationProjectionReport(projection: CorrelationProjection): string {
  const s = projection.statistics;
  const lines = [
    `# Cross-provider correlation (${projection.providerId})`,
    `- completeness: ${projection.completeness}`,
    `- freshness: ${projection.freshness}`,
    `- total: ${s.total} (exact=${s.exact}, inferred=${s.inferred}, ambiguous=${s.ambiguous}, unresolved=${s.unresolved})`,
    `- fiori hooks: ${projection.fioriHookCount}`,
    '',
    '## Notes',
    ...projection.notes.map((n) => `- ${n}`),
  ];
  return `${lines.join('\n')}\n`;
}
