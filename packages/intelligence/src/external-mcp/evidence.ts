import type { EvidenceReference } from '@fssync/docs';
import type { ExternalEvidenceProjection, SapCapDocsImportSnapshot } from './types.js';

/**
 * Bridge external MCP projections into existing EvidenceReference contracts.
 * Documentation remains imported-tool-claim / untrusted reference data — never requirements.
 */
export function toEvidenceReferencesFromProjections(
  projections: readonly ExternalEvidenceProjection[],
  sourceSnapshotId: string,
): EvidenceReference[] {
  return projections.map((p) => ({
    id: `ev:${p.id}`,
    // Closest existing EvidenceKind; not a local SourceChunk and never approved.
    kind: 'source-chunk' as const,
    directness: 'indirect' as const,
    confidence: 'low' as const,
    freshness:
      p.freshness === 'current' ? 'current' : p.freshness === 'stale' ? 'stale' : 'unknown',
    sourceSnapshotId,
    contentHash: p.artifactFingerprint,
    note: [
      `external-mcp:${p.providerId}:${p.externalToolName}`,
      p.sourceReference ? `source=${p.sourceReference}` : undefined,
      p.headingPath ? `heading=${p.headingPath}` : undefined,
      'technicalReferenceOnly',
      'notARequirement',
      `claimClass=${p.claimClass}`,
    ]
      .filter(Boolean)
      .join('; '),
    unresolvedReason: 'external-documentation-reference',
    untrustedSourceData: true,
    redactedExcerpt: p.redactedExcerpt,
    redacted: true,
  }));
}

export function toEvidenceReferencesFromSapCapDocsSnapshot(
  snapshot: SapCapDocsImportSnapshot,
): EvidenceReference[] {
  return toEvidenceReferencesFromProjections(
    snapshot.projections,
    `sap-cap-docs:${snapshot.cacheKey}`,
  );
}
