import type { CsnImportSnapshot } from '../csn/types.js';
import type { ProviderDiagnostic } from '../types.js';
import { correlationRecordId, localName } from './identity.js';
import type {
  CorrelationLimits,
  CorrelationRecord,
  DocumentationTargetRef,
  TestSubjectHint,
} from './types.js';

/**
 * Documentation association proposals — never auto-approve; never claim requirement satisfaction.
 */
export function matchCsnDocumentation(
  projectId: string,
  csn: CsnImportSnapshot,
  targets: readonly DocumentationTargetRef[],
  limits: CorrelationLimits,
): { readonly records: CorrelationRecord[]; readonly diagnostics: ProviderDiagnostic[] } {
  const records: CorrelationRecord[] = [];
  const diagnostics: ProviderDiagnostic[] = [];
  const limited = targets.slice(0, limits.maxDocumentationTargets);

  for (const def of csn.definitions.filter((d) => d.kind === 'entity' || d.kind === 'service')) {
    if (records.length >= limits.maxCorrelations) break;
    const name = localName(def.qualifiedName).toLowerCase();
    const hits = limited.filter((t) => {
      const display = (t.displayName ?? t.id).toLowerCase();
      return display.includes(name) || t.id.toLowerCase().includes(name);
    });

    if (hits.length === 0) continue;

    // Preserve approved knowledge: emit proposal only; do not rewrite reviewStatus.
    for (const hit of hits.slice(0, limits.maxCandidatesPerSource)) {
      if (hit.reviewStatus === 'approved') {
        diagnostics.push({
          code: 'correlation-docs-approved-preserved',
          severity: 'info',
          message: `Approved documentation target ${hit.id} preserved; proposal is non-mutating`,
          stage: 'correlate',
        });
      }
      const resolution = hits.length === 1 ? 'inferred' : 'ambiguous';
      records.push({
        id: correlationRecordId({
          projectId,
          relationshipType: 'csn-documentation-proposal',
          sourceEvidenceId: def.id,
          targetEvidenceId: hit.id,
          resolution,
          matchMechanism: 'name-hint',
        }),
        projectId,
        relationshipType: 'csn-documentation-proposal',
        resolution,
        matchMechanism: 'name-hint',
        sourceProviderId: 'sap-csn',
        sourceEvidenceId: def.id,
        targetProviderId: 'living-documentation',
        targetEvidenceId: hit.id,
        supportingEvidenceIds: hit.evidenceIds ?? [],
        reason:
          hits.length === 1
            ? 'documentation-association-proposal-not-approval'
            : 'ambiguous-documentation-targets',
        confidence: 'low',
        claimClass: 'inferred',
        sourceSnapshotId: csn.sourceSnapshotId,
        freshness: csn.freshness,
        candidateTargetIds: hits.length > 1 ? hits.map((h) => h.id).sort() : undefined,
        proposal: {
          reviewStatus: 'suggested',
          claimsRequirementSatisfaction: false,
        },
        evidence: [],
      });
      if (hits.length > 1) break; // one ambiguous record covering candidates
    }
  }

  records.sort((a, b) => a.id.localeCompare(b.id));
  return { records, diagnostics };
}

/**
 * Test Intelligence subject proposals — satisfactionClaim always unverified.
 */
export function matchCsnTestSubjects(
  projectId: string,
  csn: CsnImportSnapshot,
  subjects: readonly TestSubjectHint[],
  limits: CorrelationLimits,
): { readonly records: CorrelationRecord[]; readonly diagnostics: ProviderDiagnostic[] } {
  const records: CorrelationRecord[] = [];
  const diagnostics: ProviderDiagnostic[] = [];
  const limited = subjects.slice(0, limits.maxTestSubjects);

  for (const def of csn.definitions.filter((d) => d.kind === 'entity' || d.kind === 'service' || d.kind === 'projection')) {
    if (records.length >= limits.maxCorrelations) break;
    const q = def.qualifiedName.toLowerCase();
    const short = localName(def.qualifiedName).toLowerCase();
    const hits = limited.filter((s) => {
      const c = s.canonicalId.toLowerCase();
      const d = (s.displayName ?? '').toLowerCase();
      return c.includes(q) || c.includes(short) || d.includes(short) || c === def.id.toLowerCase();
    });
    if (hits.length === 0) continue;

    if (hits.length === 1) {
      const hit = hits[0]!;
      records.push({
        id: correlationRecordId({
          projectId,
          relationshipType: 'csn-test-subject-proposal',
          sourceEvidenceId: def.id,
          targetEvidenceId: hit.canonicalId,
          resolution: 'inferred',
          matchMechanism: 'name-hint',
        }),
        projectId,
        relationshipType: 'csn-test-subject-proposal',
        resolution: 'inferred',
        matchMechanism: 'name-hint',
        sourceProviderId: 'sap-csn',
        sourceEvidenceId: def.id,
        targetProviderId: 'test-intelligence',
        targetEvidenceId: hit.canonicalId,
        supportingEvidenceIds: [hit.id],
        reason: 'test-subject-proposal-unverified-satisfaction',
        confidence: 'low',
        claimClass: 'inferred',
        sourceSnapshotId: csn.sourceSnapshotId,
        freshness: csn.freshness,
        proposal: {
          reviewStatus: 'suggested',
          satisfactionClaim: 'unverified',
          claimsRequirementSatisfaction: false,
        },
        evidence: [],
      });
      continue;
    }

    const ids = hits.map((h) => h.canonicalId).sort().slice(0, limits.maxCandidatesPerSource);
    records.push({
      id: correlationRecordId({
        projectId,
        relationshipType: 'csn-test-subject-proposal',
        sourceEvidenceId: def.id,
        targetEvidenceId: ids.join('|'),
        resolution: 'ambiguous',
        matchMechanism: 'name-hint',
      }),
      projectId,
      relationshipType: 'csn-test-subject-proposal',
      resolution: 'ambiguous',
      matchMechanism: 'name-hint',
      sourceProviderId: 'sap-csn',
      sourceEvidenceId: def.id,
      targetProviderId: 'test-intelligence',
      targetEvidenceId: ids[0]!,
      supportingEvidenceIds: [],
      reason: 'ambiguous-test-subject-candidates',
      confidence: 'none',
      claimClass: 'inferred',
      sourceSnapshotId: csn.sourceSnapshotId,
      freshness: csn.freshness,
      candidateTargetIds: ids,
      proposal: {
        reviewStatus: 'suggested',
        satisfactionClaim: 'unverified',
        claimsRequirementSatisfaction: false,
      },
      evidence: [],
    });
  }

  if (limited.length === 0) {
    diagnostics.push({
      code: 'correlation-test-subjects-absent',
      severity: 'info',
      message: 'No test subjects supplied; CSN↔Test Intelligence pair unavailable for this run',
      stage: 'correlate',
    });
  }

  records.sort((a, b) => a.id.localeCompare(b.id));
  return { records, diagnostics };
}

/** Fiori identity hooks only — no importer. */
export function emitFioriHooks(
  projectId: string,
  csn: CsnImportSnapshot,
): { readonly records: CorrelationRecord[]; readonly hooks: readonly string[] } {
  const hooks = [...csn.correlationHooks.fioriAnnotationTargets].sort();
  const records: CorrelationRecord[] = hooks.map((target) => ({
    id: correlationRecordId({
      projectId,
      relationshipType: 'csn-fiori-annotation-hook',
      sourceEvidenceId: `csn:${target}`,
      targetEvidenceId: `fiori-hook:${target}`,
      resolution: 'unresolved',
      matchMechanism: 'identity-hook-only',
    }),
    projectId,
    relationshipType: 'csn-fiori-annotation-hook' as const,
    resolution: 'unresolved' as const,
    matchMechanism: 'identity-hook-only' as const,
    sourceProviderId: 'sap-csn',
    sourceEvidenceId: target.startsWith('csn:') ? target : `csn:${target}`,
    targetProviderId: 'sap-fiori',
    targetEvidenceId: `fiori-hook:${target}`,
    supportingEvidenceIds: [],
    reason: 'fiori-importer-not-implemented-hook-only',
    confidence: 'none' as const,
    claimClass: 'inferred' as const,
    sourceSnapshotId: csn.sourceSnapshotId,
    freshness: csn.freshness,
    evidence: [],
  }));
  records.sort((a, b) => a.id.localeCompare(b.id));
  return { records, hooks };
}
