import type { CsnImportSnapshot } from '../csn/types.js';
import type { ProviderDiagnostic } from '../types.js';
import { correlationRecordId, localName } from './identity.js';
import type {
  CorrelationLimits,
  CorrelationRecord,
  HandlerSymbolCandidate,
} from './types.js';

/**
 * Name-hint only CAP handler candidates. Never claims event registration.
 */
export function matchCsnHandlers(
  projectId: string,
  csn: CsnImportSnapshot,
  handlers: readonly HandlerSymbolCandidate[],
  limits: CorrelationLimits,
): { readonly records: CorrelationRecord[]; readonly diagnostics: ProviderDiagnostic[] } {
  const records: CorrelationRecord[] = [];
  const diagnostics: ProviderDiagnostic[] = [];
  const limited = handlers.slice(0, limits.maxHandlerCandidates);
  if (handlers.length > limits.maxHandlerCandidates) {
    diagnostics.push({
      code: 'correlation-handlers-truncated',
      severity: 'warning',
      message: `Handler candidates truncated to ${limits.maxHandlerCandidates}`,
      stage: 'correlate',
    });
  }

  const serviceDefs = csn.definitions.filter((d) => d.kind === 'service');
  const allOps = csn.definitions.flatMap((d) =>
    d.operations.map((op) => ({ def: d, op })),
  );

  const targets = [
    ...serviceDefs.map((d) => ({ id: d.id, name: localName(d.qualifiedName), kind: 'service' as const })),
    ...allOps.map(({ def, op }) => ({
      id: op.id,
      name: op.name,
      kind: op.kind === 'action' ? ('action' as const) : ('function' as const),
      parent: localName(def.qualifiedName),
    })),
  ];

  for (const target of targets) {
    if (records.length >= limits.maxCorrelations) break;
    const hits = limited.filter((h) => {
      const sym = h.symbolName.toLowerCase();
      const name = target.name.toLowerCase();
      return (
        sym === name ||
        sym === `on${name}` ||
        sym.endsWith(`.${name}`) ||
        sym.includes(name)
      );
    });

    if (hits.length === 0) {
      records.push({
        id: correlationRecordId({
          projectId,
          relationshipType: 'csn-handler-candidate',
          sourceEvidenceId: target.id,
          targetEvidenceId: 'handler:none',
          resolution: 'unresolved',
          matchMechanism: 'name-hint',
        }),
        projectId,
        relationshipType: 'csn-handler-candidate',
        resolution: 'unresolved',
        matchMechanism: 'name-hint',
        sourceProviderId: 'sap-csn',
        sourceEvidenceId: target.id,
        targetProviderId: 'source-symbols',
        targetEvidenceId: 'handler:none',
        supportingEvidenceIds: [],
        reason: 'unresolved-handler-name-hint',
        confidence: 'none',
        claimClass: 'inferred',
        sourceSnapshotId: csn.sourceSnapshotId,
        freshness: csn.freshness,
        evidence: [],
      });
      continue;
    }

    if (hits.length === 1) {
      const h = hits[0]!;
      records.push({
        id: correlationRecordId({
          projectId,
          relationshipType: 'csn-handler-candidate',
          sourceEvidenceId: target.id,
          targetEvidenceId: h.id,
          resolution: 'inferred',
          matchMechanism: 'name-hint',
        }),
        projectId,
        relationshipType: 'csn-handler-candidate',
        resolution: 'inferred',
        matchMechanism: 'name-hint',
        sourceProviderId: 'sap-csn',
        sourceEvidenceId: target.id,
        targetProviderId: 'source-symbols',
        targetEvidenceId: h.id,
        supportingEvidenceIds: [],
        reason: 'handler-name-hint-not-registration-proof',
        confidence: 'low',
        claimClass: 'inferred',
        sourceSnapshotId: csn.sourceSnapshotId,
        freshness: csn.freshness,
        evidence: [],
      });
      continue;
    }

    const ids = hits.map((h) => h.id).sort().slice(0, limits.maxCandidatesPerSource);
    records.push({
      id: correlationRecordId({
        projectId,
        relationshipType: 'csn-handler-candidate',
        sourceEvidenceId: target.id,
        targetEvidenceId: ids.join('|'),
        resolution: 'ambiguous',
        matchMechanism: 'name-hint',
      }),
      projectId,
      relationshipType: 'csn-handler-candidate',
      resolution: 'ambiguous',
      matchMechanism: 'name-hint',
      sourceProviderId: 'sap-csn',
      sourceEvidenceId: target.id,
      targetProviderId: 'source-symbols',
      targetEvidenceId: ids[0]!,
      supportingEvidenceIds: [],
      reason: 'handler-name-ambiguity',
      confidence: 'none',
      claimClass: 'inferred',
      sourceSnapshotId: csn.sourceSnapshotId,
      freshness: csn.freshness,
      candidateTargetIds: ids,
      evidence: [],
    });
  }

  records.sort((a, b) => a.id.localeCompare(b.id));
  return { records, diagnostics };
}
