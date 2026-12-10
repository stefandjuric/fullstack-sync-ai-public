import type { CsnDefinition, CsnImportSnapshot } from '../csn/types.js';
import type { NormalizedFinding, ProviderDiagnostic, SarifImportSnapshot } from '../types.js';
import { correlationRecordId, localName, normalizePath, spansOverlap } from './identity.js';
import type { CorrelationLimits, CorrelationRecord } from './types.js';

function defsWithLocation(definitions: readonly CsnDefinition[]): CsnDefinition[] {
  return definitions.filter((d) => d.location?.resolution === 'resolved' && d.location.resolvedPath);
}

/**
 * Correlate CSN definitions with SARIF findings.
 * File-level multi-entity ownership stays ambiguous/unresolved — never exact for every entity.
 */
export function matchCsnSarif(
  projectId: string,
  csn: CsnImportSnapshot,
  sarif: SarifImportSnapshot,
  limits: CorrelationLimits,
): { readonly records: CorrelationRecord[]; readonly diagnostics: ProviderDiagnostic[] } {
  const records: CorrelationRecord[] = [];
  const diagnostics: ProviderDiagnostic[] = [];
  const located = defsWithLocation(csn.definitions);
  const byFile = new Map<string, CsnDefinition[]>();
  for (const def of located) {
    const file = normalizePath(def.location!.resolvedPath!);
    const list = byFile.get(file) ?? [];
    list.push(def);
    byFile.set(file, list);
  }

  for (const finding of sarif.findings) {
    if (records.length >= limits.maxCorrelations) break;
    const primary = finding.primaryLocation ?? finding.locations[0];
    if (!primary || primary.resolution !== 'resolved' || !primary.resolvedPath) {
      records.push(
        makeUnresolved(
          projectId,
          csn,
          sarif,
          finding,
          'missing-sarif-location',
          'source-range',
        ),
      );
      continue;
    }

    const file = normalizePath(primary.resolvedPath);
    const candidates = byFile.get(file) ?? [];
    if (candidates.length === 0) {
      // Try unqualified path suffix match only when unique inventory file — still unresolved if no CSN loc.
      records.push(
        makeUnresolved(
          projectId,
          csn,
          sarif,
          finding,
          'no-csn-definition-at-file',
          'file-candidate',
        ),
      );
      continue;
    }

    if (primary.span) {
      const overlapping = candidates.filter((d) => {
        const span = d.location?.span;
        if (!span) return false;
        return spansOverlap(primary.span!, span);
      });
      if (overlapping.length === 1) {
        const def = overlapping[0]!;
        records.push(
          makeRecord({
            projectId,
            csn,
            sarif,
            finding,
            def,
            resolution: 'exact',
            matchMechanism: 'source-range',
            reason: 'unique-source-range-overlap',
            confidence: 'high',
            claimClass: 'imported-tool-claim',
          }),
        );
        continue;
      }
      if (overlapping.length > 1) {
        records.push(
          makeAmbiguous({
            projectId,
            csn,
            sarif,
            finding,
            candidates: overlapping,
            matchMechanism: 'source-range',
            reason: 'multiple-definitions-overlap-span',
          }),
        );
        continue;
      }
    }

    // No span overlap: file-level with multiple entities must not auto-assign.
    if (candidates.length === 1) {
      const def = candidates[0]!;
      // Unique file ownership without span → inferred candidate, not exact fact.
      records.push(
        makeRecord({
          projectId,
          csn,
          sarif,
          finding,
          def,
          resolution: 'inferred',
          matchMechanism: 'file-candidate',
          reason: 'unique-definition-in-file-without-span-proof',
          confidence: 'low',
          claimClass: 'inferred',
        }),
      );
      continue;
    }

    records.push(
      makeAmbiguous({
        projectId,
        csn,
        sarif,
        finding,
        candidates: candidates.slice(0, limits.maxCandidatesPerSource),
        matchMechanism: 'file-candidate',
        reason: 'multiple-definitions-in-file',
      }),
    );
  }

  // Also flag CSN defs missing locations when SARIF exists for potential future correlation.
  for (const def of csn.definitions) {
    if (def.location?.resolution === 'resolved') continue;
    if (localName(def.qualifiedName).length === 0) continue;
    diagnostics.push({
      code: 'correlation-csn-location-missing',
      severity: 'info',
      message: `CSN definition ${def.id} missing resolved source location for SARIF correlation`,
      stage: 'correlate',
    });
  }

  records.sort((a, b) => a.id.localeCompare(b.id));
  return { records, diagnostics };
}

function makeRecord(input: {
  projectId: string;
  csn: CsnImportSnapshot;
  sarif: SarifImportSnapshot;
  finding: NormalizedFinding;
  def: CsnDefinition;
  resolution: CorrelationRecord['resolution'];
  matchMechanism: CorrelationRecord['matchMechanism'];
  reason: string;
  confidence: CorrelationRecord['confidence'];
  claimClass: CorrelationRecord['claimClass'];
}): CorrelationRecord {
  const id = correlationRecordId({
    projectId: input.projectId,
    relationshipType: 'csn-sarif-finding',
    sourceEvidenceId: input.def.id,
    targetEvidenceId: input.finding.logicalId,
    resolution: input.resolution,
    matchMechanism: input.matchMechanism,
  });
  return {
    id,
    projectId: input.projectId,
    relationshipType: 'csn-sarif-finding',
    resolution: input.resolution,
    matchMechanism: input.matchMechanism,
    sourceProviderId: 'sap-csn',
    sourceEvidenceId: input.def.id,
    targetProviderId: 'sarif',
    targetEvidenceId: input.finding.logicalId,
    supportingEvidenceIds: [
      ...input.finding.evidence.map((e) => e.id),
      ...input.csn.evidence.map((e) => e.id),
    ].slice(0, 8),
    reason: input.reason,
    confidence: input.confidence,
    claimClass: input.claimClass,
    sourceSnapshotId: input.csn.sourceSnapshotId,
    targetSnapshotId: input.sarif.sourceSnapshotId,
    freshness:
      input.csn.freshness === 'current' && input.sarif.freshness === 'current'
        ? 'current'
        : input.csn.freshness === 'stale' || input.sarif.freshness === 'stale'
          ? 'stale'
          : 'unknown',
    evidence: [],
  };
}

function makeAmbiguous(input: {
  projectId: string;
  csn: CsnImportSnapshot;
  sarif: SarifImportSnapshot;
  finding: NormalizedFinding;
  candidates: readonly CsnDefinition[];
  matchMechanism: CorrelationRecord['matchMechanism'];
  reason: string;
}): CorrelationRecord {
  const candidateIds = input.candidates.map((c) => c.id).sort();
  const id = correlationRecordId({
    projectId: input.projectId,
    relationshipType: 'csn-sarif-finding',
    sourceEvidenceId: candidateIds.join('|'),
    targetEvidenceId: input.finding.logicalId,
    resolution: 'ambiguous',
    matchMechanism: input.matchMechanism,
  });
  return {
    id,
    projectId: input.projectId,
    relationshipType: 'csn-sarif-finding',
    resolution: 'ambiguous',
    matchMechanism: input.matchMechanism,
    sourceProviderId: 'sap-csn',
    sourceEvidenceId: candidateIds[0] ?? 'csn:ambiguous',
    targetProviderId: 'sarif',
    targetEvidenceId: input.finding.logicalId,
    supportingEvidenceIds: [],
    reason: input.reason,
    confidence: 'none',
    claimClass: 'inferred',
    sourceSnapshotId: input.csn.sourceSnapshotId,
    targetSnapshotId: input.sarif.sourceSnapshotId,
    freshness: 'unknown',
    candidateTargetIds: candidateIds,
    evidence: [],
  };
}

function makeUnresolved(
  projectId: string,
  csn: CsnImportSnapshot,
  sarif: SarifImportSnapshot,
  finding: NormalizedFinding,
  reason: string,
  matchMechanism: CorrelationRecord['matchMechanism'],
): CorrelationRecord {
  const id = correlationRecordId({
    projectId,
    relationshipType: 'csn-sarif-finding',
    sourceEvidenceId: 'csn:none',
    targetEvidenceId: finding.logicalId,
    resolution: 'unresolved',
    matchMechanism,
  });
  return {
    id,
    projectId,
    relationshipType: 'csn-sarif-finding',
    resolution: 'unresolved',
    matchMechanism,
    sourceProviderId: 'sap-csn',
    sourceEvidenceId: 'csn:none',
    targetProviderId: 'sarif',
    targetEvidenceId: finding.logicalId,
    supportingEvidenceIds: [],
    reason,
    confidence: 'none',
    claimClass: 'inferred',
    sourceSnapshotId: csn.sourceSnapshotId,
    targetSnapshotId: sarif.sourceSnapshotId,
    freshness: 'unknown',
    evidence: [],
  };
}
