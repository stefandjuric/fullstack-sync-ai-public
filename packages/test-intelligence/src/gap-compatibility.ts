import type {
  GapCompatibilityReport,
  GapCompatibilityState,
  TestGapRequest,
} from './gap-types.js';

/**
 * Validate snapshot / project compatibility for test gap analysis.
 * Rejects cross-project evidence. Does not silently relabel historical evidence.
 */
export function assessTestGapCompatibility(request: TestGapRequest): GapCompatibilityReport {
  const notes: string[] = [];
  const blockers: string[] = [];

  if (request.projectId !== request.testIntelligence.identity.projectId) {
    blockers.push(
      `Project identity mismatch: request ${request.projectId} vs test intelligence ${request.testIntelligence.identity.projectId}`,
    );
  }

  if (
    request.impactReport &&
    request.impactReport.projectId !== request.projectId
  ) {
    blockers.push(
      `Impact report project mismatch: ${request.impactReport.projectId}`,
    );
  }

  const tiState = assessTestIntelligenceState(request, notes);
  const docState = assessDocumentationState(request, notes);
  const impactState = assessImpactState(request, notes);

  if (request.incompleteTestDiscovery) {
    notes.push('Caller marked test discovery incomplete.');
  }
  if (request.unsupportedFrameworkPresent) {
    notes.push('Unsupported test framework present in analyzed scope.');
  }

  if (
    request.testIntelligence.identity.sourceSnapshotId !== request.sourceSnapshotId
  ) {
    notes.push(
      `Test Intelligence sourceSnapshotId ${request.testIntelligence.identity.sourceSnapshotId} differs from request sourceSnapshotId ${request.sourceSnapshotId}.`,
    );
  }

  let state: GapCompatibilityState = 'compatible';
  if (blockers.length > 0) {
    state = 'incompatible';
  } else if (
    tiState === 'stale' ||
    docState === 'stale' ||
    impactState === 'stale' ||
    request.incompleteTestDiscovery
  ) {
    state =
      tiState === 'stale' || docState === 'stale' || impactState === 'stale'
        ? 'stale'
        : 'incomplete';
  } else if (
    tiState === 'incomplete' ||
    docState === 'unavailable' ||
    docState === 'partially-compatible' ||
    impactState === 'partially-compatible' ||
    notes.length > 0
  ) {
    state =
      tiState === 'incomplete' || request.incompleteTestDiscovery
        ? 'incomplete'
        : 'partially-compatible';
  }

  return {
    state,
    notes,
    blockers,
    testIntelligence: tiState,
    documentation: docState,
    impact: impactState,
  };
}

function assessTestIntelligenceState(
  request: TestGapRequest,
  notes: string[],
): GapCompatibilityState {
  const snap = request.testIntelligence;
  if (snap.testCases.length === 0) {
    notes.push('Test Intelligence inventory is empty.');
    return 'incomplete';
  }
  if (snap.completeness.assertionExtraction === 'none' && snap.assertions.length === 0) {
    notes.push('No assertion inventory available.');
    return 'incomplete';
  }
  if (snap.completeness.associations === 'none' || snap.associations.length === 0) {
    notes.push('No associations available — candidate selection limited.');
    return 'incomplete';
  }
  const historical = snap.associations.filter(
    (a) => a.freshness === 'historical' || a.freshness === 'stale',
  );
  if (historical.length > 0 && historical.length === snap.associations.length) {
    notes.push('All associations are historical/stale.');
    return 'stale';
  }
  if (historical.length > 0) {
    notes.push(`${historical.length} historical/stale associations present.`);
    return 'partially-compatible';
  }
  return 'compatible';
}

function assessDocumentationState(
  request: TestGapRequest,
  notes: string[],
): GapCompatibilityState {
  const hasRules = (request.businessRules?.length ?? 0) > 0;
  const hasReqs = (request.requirements?.length ?? 0) > 0;
  if (!hasRules && !hasReqs && (request.existingScenarios?.length ?? 0) === 0) {
    notes.push('No business rules, requirements, or existing scenarios supplied.');
    return 'unavailable';
  }
  if (!hasRules && hasReqs) {
    notes.push('Requirements present without business-rule observations.');
    return 'partially-compatible';
  }
  return 'compatible';
}

function assessImpactState(
  request: TestGapRequest,
  notes: string[],
): GapCompatibilityState {
  if (!request.impactReport) return 'unavailable';
  if (request.impactReport.completeness === 'blocked') {
    notes.push('Supplied impact report is blocked.');
    return 'incompatible';
  }
  if (
    request.impactReport.completeness === 'incomplete' ||
    request.impactReport.completeness === 'partial'
  ) {
    notes.push('Supplied impact report is incomplete/partial.');
    return 'partially-compatible';
  }
  if (
    request.impactReport.currentSourceSnapshotId !== request.sourceSnapshotId &&
    request.impactReport.baselineSourceSnapshotId !== request.sourceSnapshotId
  ) {
    notes.push('Impact report snapshot ids differ from gap request sourceSnapshotId.');
    return 'stale';
  }
  return 'compatible';
}
