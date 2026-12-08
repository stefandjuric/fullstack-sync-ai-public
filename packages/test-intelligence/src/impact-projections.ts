import type {
  AffectedAssertionReference,
  BoundedImpactProjection,
  TestImpactFinding,
  TestImpactPath,
  TestImpactReport,
  TestSelectionRecommendation,
} from './impact-types.js';

export interface ImpactProjectionBounds {
  readonly limit?: number;
  readonly offset?: number;
}

function applyBounds<T>(
  items: readonly T[],
  report: TestImpactReport,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<T> {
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
      changeId: report.changeId,
      testIntelligenceSourceSnapshotId: report.testIntelligenceSnapshotId,
    },
    completeness: report.completeness,
  };
}

/** Full impact summary projection. */
export function projectImpactSummary(report: TestImpactReport) {
  return {
    schemaVersion: report.schemaVersion,
    projectId: report.projectId,
    changeId: report.changeId,
    completeness: report.completeness,
    compatibility: report.compatibility.state,
    coverage: report.coverage,
    findingCount: report.findings.length,
    recommendationCount: report.recommendations.length,
    unresolvedPathCount: report.unresolvedPaths.length,
    note: report.note,
    diagnostics: report.diagnostics,
  };
}

export function projectImpactedTests(
  report: TestImpactReport,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<TestSelectionRecommendation> {
  const items = report.recommendations.filter(
    (r) => r.category !== 'broader-suite-verification',
  );
  return applyBounds(items, report, bounds);
}

export function projectImpactReasonsForTest(
  report: TestImpactReport,
  testCaseId: string,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<TestImpactFinding> {
  const items = report.findings.filter((f) => f.testCaseId === testCaseId);
  return applyBounds(items, report, bounds);
}

export function projectRelevantAssertions(
  report: TestImpactReport,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<AffectedAssertionReference> {
  return applyBounds(report.affectedAssertions, report, bounds);
}

export function projectImpactedTestsByApiOperation(
  report: TestImpactReport,
  apiOperation: string,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<TestImpactFinding> {
  const needle = apiOperation.startsWith('operation:')
    ? apiOperation.slice('operation:'.length)
    : apiOperation;
  const items = report.findings.filter(
    (f) =>
      f.apiOperationIds.some((id) => id === apiOperation || id === needle || id.endsWith(needle)),
  );
  return applyBounds(items, report, bounds);
}

export function projectImpactedTestsByBusinessRule(
  report: TestImpactReport,
  ruleId: string,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<TestImpactFinding> {
  const items = report.findings.filter((f) => f.businessRuleIds.includes(ruleId));
  return applyBounds(items, report, bounds);
}

export function projectImpactedTestsByFeature(
  report: TestImpactReport,
  featureId: string,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<TestImpactFinding> {
  const items = report.findings.filter((f) => f.featureIds.includes(featureId));
  return applyBounds(items, report, bounds);
}

export function projectImpactedTestsByRequirementRevision(
  report: TestImpactReport,
  requirementId: string,
  revision?: number,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<TestImpactFinding> {
  const items = report.findings.filter((f) =>
    f.requirementKeys.some((k) => {
      if (revision === undefined) return k.startsWith(`${requirementId}@`);
      return k === `${requirementId}@${revision}`;
    }),
  );
  return applyBounds(items, report, bounds);
}

export function projectUnresolvedImpactPaths(
  report: TestImpactReport,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<TestImpactPath> {
  return applyBounds(report.unresolvedPaths, report, bounds);
}

export function projectBroaderVerificationRecommendations(
  report: TestImpactReport,
  bounds?: ImpactProjectionBounds,
): BoundedImpactProjection<TestSelectionRecommendation> {
  const items = report.recommendations.filter(
    (r) => r.category === 'broader-suite-verification',
  );
  return applyBounds(items, report, bounds);
}
