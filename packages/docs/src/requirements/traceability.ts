import type {
  AssociationReviewStatus,
  DocumentationSnapshot,
  RequirementAssociationRecord,
  TraceabilityReport,
  TraceabilityRequirementReport,
} from '../types.js';
import type { RequirementStore } from './lifecycle.js';

/**
 * Deterministic traceability report.
 * Does not compute a single coverage percentage.
 * Does not claim requirement satisfaction or complete verification.
 */
export function buildTraceabilityReport(
  snapshot: DocumentationSnapshot,
  store: RequirementStore,
): TraceabilityReport {
  const associations = store.associations;
  const evidenceById = new Map(snapshot.evidence.map((e) => [e.id, e]));
  const reports: TraceabilityRequirementReport[] = [];

  for (const req of [...snapshot.requirements].sort((a, b) => a.id.localeCompare(b.id))) {
    const related = associations.filter(
      (a) => a.requirementId === req.id || a.requirementId.startsWith(`${req.id}@`),
    );
    const featureIds = unique([
      ...req.featureIds,
      ...related.filter((a) => a.kind === 'requirement-feature' && a.reviewStatus !== 'rejected').map((a) => a.targetId),
    ]);
    const ruleLinks = related.filter((a) => a.kind === 'requirement-rule' && a.reviewStatus !== 'rejected');
    const testLinks = related.filter((a) => a.kind === 'requirement-test' && a.reviewStatus !== 'rejected');
    const implLinks = related.filter(
      (a) =>
        (a.kind === 'requirement-symbol' ||
          a.kind === 'requirement-operation' ||
          a.kind === 'requirement-evidence' ||
          a.kind === 'requirement-rule') &&
        a.reviewStatus !== 'rejected',
    );

    const staleEvidenceIds = collectEvidence(related, evidenceById, (ev) => ev.freshness === 'stale');
    const ambiguousEvidenceIds = collectEvidence(
      related,
      evidenceById,
      (ev) => ev.directness === 'unresolved' || ev.confidence === 'low',
    );

    const unresolvedAcceptanceCriteria = (req.nonMachineComparableCriteriaIndexes ?? []).map(
      (idx) => req.acceptanceCriteria[idx] ?? `(missing criterion #${idx})`,
    );

    const notes = [
      'Traceability coverage is not requirement satisfaction.',
      'Test association is not complete acceptance-criteria verification.',
      ...(related.some((a) => a.reviewStatus === 'rejected')
        ? ['One or more associations were explicitly rejected and preserved.']
        : []),
      ...(staleEvidenceIds.length > 0 ? ['Some linked evidence is stale after source refresh.'] : []),
    ];

    reports.push({
      requirementId: req.id,
      revision: req.revision,
      status: req.status,
      associatedFeatureIds: featureIds,
      implementationEvidenceAvailable: implLinks.length > 0 || req.businessRuleIds.length > 0,
      ruleAssociationAvailable: ruleLinks.length > 0 || req.businessRuleIds.length > 0,
      testAssociationAvailable: testLinks.length > 0 || req.testIds.length > 0,
      associationReviewStatuses: uniqueStatuses(related.map((a) => a.reviewStatus)),
      staleEvidenceIds,
      ambiguousEvidenceIds,
      unresolvedAcceptanceCriteria,
      notes,
      satisfactionClaim: 'unverified',
      verificationClaim: 'unverified',
    });
  }

  return {
    generatedForSourceSnapshotId: snapshot.identity.sourceSnapshotId,
    requirements: reports,
    totals: {
      requirementCount: reports.length,
      withFeature: reports.filter((r) => r.associatedFeatureIds.length > 0).length,
      withImplementationEvidence: reports.filter((r) => r.implementationEvidenceAvailable).length,
      withRuleAssociation: reports.filter((r) => r.ruleAssociationAvailable).length,
      withTestAssociation: reports.filter((r) => r.testAssociationAvailable).length,
      withAcceptedReview: reports.filter((r) => r.associationReviewStatuses.includes('accepted')).length,
      withStaleEvidence: reports.filter((r) => r.staleEvidenceIds.length > 0).length,
      withAmbiguousEvidence: reports.filter((r) => r.ambiguousEvidenceIds.length > 0).length,
    },
    analysisLimitations: [
      'No single requirement coverage percentage is computed.',
      'satisfactionClaim and verificationClaim remain unverified unless independently established.',
      'Local approval provenance is not cryptographic human identity verification.',
      ...snapshot.analysisLimitations.filter((l) => /F9\.4|satisfaction|approval/.test(l)).slice(0, 4),
    ],
  };
}

export function renderTraceabilityReportMarkdown(report: TraceabilityReport): string {
  const lines: string[] = [
    '# Requirement Traceability Report',
    '',
    `- **Source snapshot:** \`${report.generatedForSourceSnapshotId}\``,
    `- **Requirements:** ${report.totals.requirementCount}`,
    `- **With feature:** ${report.totals.withFeature}`,
    `- **With implementation evidence:** ${report.totals.withImplementationEvidence}`,
    `- **With rule association:** ${report.totals.withRuleAssociation}`,
    `- **With test association:** ${report.totals.withTestAssociation}`,
    `- **With accepted review:** ${report.totals.withAcceptedReview}`,
    `- **With stale evidence:** ${report.totals.withStaleEvidence}`,
    `- **With ambiguous evidence:** ${report.totals.withAmbiguousEvidence}`,
    '',
    '> Traceability ≠ satisfaction. Test association ≠ complete verification.',
    '',
  ];

  for (const req of report.requirements) {
    lines.push(`## ${req.requirementId} (rev ${req.revision})`);
    lines.push('');
    lines.push(`- **Status:** ${req.status}`);
    lines.push(`- **Features:** ${req.associatedFeatureIds.join(', ') || '_(none)_'}`);
    lines.push(`- **Implementation evidence available:** ${req.implementationEvidenceAvailable}`);
    lines.push(`- **Rule association available:** ${req.ruleAssociationAvailable}`);
    lines.push(`- **Test association available:** ${req.testAssociationAvailable}`);
    lines.push(`- **Review statuses:** ${req.associationReviewStatuses.join(', ') || '_(none)_'}`);
    lines.push(`- **Stale evidence:** ${req.staleEvidenceIds.join(', ') || '_(none)_'}`);
    lines.push(`- **Ambiguous evidence:** ${req.ambiguousEvidenceIds.join(', ') || '_(none)_'}`);
    lines.push(`- **Non-machine-comparable criteria:** ${req.unresolvedAcceptanceCriteria.join(' | ') || '_(none)_'}`);
    lines.push(`- **Satisfaction claim:** ${req.satisfactionClaim}`);
    lines.push(`- **Verification claim:** ${req.verificationClaim}`);
    lines.push('- **Notes:**');
    for (const note of req.notes) lines.push(`  - ${note}`);
    lines.push('');
  }

  lines.push('## Analysis limitations', '');
  for (const lim of report.analysisLimitations) lines.push(`- ${lim}`);
  lines.push('');
  return lines.join('\n');
}

function collectEvidence(
  related: readonly RequirementAssociationRecord[],
  evidenceById: ReadonlyMap<string, DocumentationSnapshot['evidence'][number]>,
  pred: (ev: DocumentationSnapshot['evidence'][number]) => boolean,
): string[] {
  const ids: string[] = [];
  for (const a of related) {
    for (const eid of a.evidenceIds ?? []) {
      const ev = evidenceById.get(eid);
      if (!ev) {
        ids.push(eid);
        continue;
      }
      if (pred(ev)) ids.push(eid);
    }
  }
  return unique(ids);
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function uniqueStatuses(values: readonly AssociationReviewStatus[]): AssociationReviewStatus[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}
