import type {
  BoundedGapProjection,
  ScenarioEvidenceAssessment,
  TestGapFinding,
  TestGapReport,
  TestGapSummary,
} from './gap-types.js';

export interface GapProjectionBounds {
  readonly limit?: number;
  readonly offset?: number;
}

function applyBounds<T>(
  items: readonly T[],
  report: TestGapReport,
  bounds?: GapProjectionBounds,
): BoundedGapProjection<T> {
  const offset = Math.max(0, bounds?.offset ?? 0);
  const limit = bounds?.limit;
  const sliced =
    limit === undefined ? items.slice(offset) : items.slice(offset, offset + Math.max(0, limit));
  const omittedCount = Math.max(0, items.length - offset - sliced.length);
  return {
    items: sliced,
    totalCount: items.length,
    omittedCount,
    nextOffset: omittedCount > 0 ? offset + sliced.length : null,
    snapshotIdentity: {
      projectId: report.projectId,
      sourceSnapshotId: report.sourceSnapshotId,
      testIntelligenceSourceSnapshotId: report.testIntelligenceSnapshotId,
    },
    completeness: report.completeness,
  };
}

export function projectGapSummary(report: TestGapReport): TestGapSummary {
  return report.summary;
}

export function projectGapFindingsForBusinessRule(
  report: TestGapReport,
  businessRuleId: string,
  bounds?: GapProjectionBounds,
): BoundedGapProjection<TestGapFinding> {
  return applyBounds(
    report.findings.filter((f) => f.relatedBusinessRuleIds.includes(businessRuleId)),
    report,
    bounds,
  );
}

export function projectGapFindingsForFeature(
  report: TestGapReport,
  featureId: string,
  bounds?: GapProjectionBounds,
): BoundedGapProjection<TestGapFinding> {
  return applyBounds(
    report.findings.filter((f) => f.relatedFeatureIds.includes(featureId)),
    report,
    bounds,
  );
}

export function projectGapFindingsForApiOperation(
  report: TestGapReport,
  apiOperation: string,
  bounds?: GapProjectionBounds,
): BoundedGapProjection<TestGapFinding> {
  return applyBounds(
    report.findings.filter((f) => f.relatedApiOperations.includes(apiOperation)),
    report,
    bounds,
  );
}

export function projectGapFindingsForRequirementRevision(
  report: TestGapReport,
  requirementId: string,
  revision?: number,
  bounds?: GapProjectionBounds,
): BoundedGapProjection<TestGapFinding> {
  return applyBounds(
    report.findings.filter(
      (f) =>
        f.relatedRequirementIds.includes(requirementId) &&
        (revision === undefined || f.relatedRequirementRevision === revision),
    ),
    report,
    bounds,
  );
}

export function projectMatchingAssertionEvidence(
  report: TestGapReport,
  scenarioId: string,
  bounds?: GapProjectionBounds,
): BoundedGapProjection<ScenarioEvidenceAssessment> {
  return applyBounds(
    report.evidenceAssessments.filter(
      (a) =>
        a.scenarioId === scenarioId &&
        a.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE',
    ),
    report,
    bounds,
  );
}

export function projectPartialScenarioEvidence(
  report: TestGapReport,
  bounds?: GapProjectionBounds,
): BoundedGapProjection<TestGapFinding> {
  return applyBounds(
    report.findings.filter((f) => f.classification === 'PARTIAL_SCENARIO_EVIDENCE'),
    report,
    bounds,
  );
}

export function projectConflictingTestExpectations(
  report: TestGapReport,
  bounds?: GapProjectionBounds,
): BoundedGapProjection<TestGapFinding> {
  return applyBounds(
    report.findings.filter((f) => f.classification === 'CONFLICTING_TEST_EXPECTATION'),
    report,
    bounds,
  );
}

export function projectUnresolvedScenarios(
  report: TestGapReport,
  bounds?: GapProjectionBounds,
): BoundedGapProjection<TestGapFinding> {
  return applyBounds(
    report.findings.filter(
      (f) =>
        f.classification === 'UNRESOLVED_SCENARIO' ||
        f.classification === 'UNSUPPORTED_SEMANTIC_COMPARISON',
    ),
    report,
    bounds,
  );
}

export function projectGapAnalysisCompleteness(report: TestGapReport) {
  return {
    completeness: report.completeness,
    compatibility: report.compatibility,
    coverage: report.coverage,
    diagnostics: report.derivationDiagnostics,
    limitations: report.note,
  };
}
