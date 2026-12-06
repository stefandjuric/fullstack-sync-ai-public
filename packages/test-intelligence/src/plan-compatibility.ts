import type {
  PlanCompatibilityReport,
  PlanCompatibilityState,
  TestPlanRequest,
} from './plan-types.js';

/**
 * Validate snapshot / project compatibility for risk-based test planning.
 * Rejects cross-project evidence. Does not silently relabel historical evidence as current.
 */
export function assessTestPlanCompatibility(request: TestPlanRequest): PlanCompatibilityReport {
  const notes: string[] = [];
  const blockers: string[] = [];

  if (request.projectId !== request.testIntelligence.identity.projectId) {
    blockers.push(
      `Project identity mismatch: request ${request.projectId} vs test intelligence ${request.testIntelligence.identity.projectId}`,
    );
  }

  if (request.gapReport.projectId !== request.projectId) {
    blockers.push(`Gap report project mismatch: ${request.gapReport.projectId}`);
  }

  if (request.impactReport && request.impactReport.projectId !== request.projectId) {
    blockers.push(`Impact report project mismatch: ${request.impactReport.projectId}`);
  }

  const tiState = assessTestIntelligenceState(request, notes);
  const docState = assessDocumentationState(request, notes);
  const gapState = assessGapState(request, notes, blockers);
  const impactState = assessImpactState(request, notes);

  if (request.incompleteTestDiscovery) {
    notes.push('Caller marked test discovery incomplete.');
  }
  if (request.unsupportedFrameworkPresent) {
    notes.push('Unsupported test framework present in analyzed scope.');
  }

  if (request.testIntelligence.identity.sourceSnapshotId !== request.sourceSnapshotId) {
    notes.push(
      `Test Intelligence sourceSnapshotId ${request.testIntelligence.identity.sourceSnapshotId} differs from request sourceSnapshotId ${request.sourceSnapshotId}.`,
    );
  }

  let state: PlanCompatibilityState = 'compatible';
  if (blockers.length > 0) {
    state = 'incompatible';
  } else if (
    tiState === 'stale' ||
    gapState === 'stale' ||
    impactState === 'stale' ||
    docState === 'stale'
  ) {
    state = 'stale';
  } else if (
    tiState === 'incomplete' ||
    gapState === 'incomplete' ||
    request.incompleteTestDiscovery
  ) {
    state = 'incomplete';
  } else if (
    tiState === 'partially-compatible' ||
    gapState === 'partially-compatible' ||
    impactState === 'partially-compatible' ||
    docState === 'partially-compatible' ||
    docState === 'unavailable' ||
    impactState === 'unavailable' ||
    notes.length > 0
  ) {
    state = 'partially-compatible';
  }

  return {
    state,
    notes,
    blockers,
    testIntelligence: tiState,
    documentation: docState,
    gap: gapState,
    impact: impactState,
  };
}

function assessTestIntelligenceState(
  request: TestPlanRequest,
  notes: string[],
): PlanCompatibilityState {
  const snap = request.testIntelligence;
  if (snap.testCases.length === 0) {
    notes.push('Test Intelligence inventory is empty.');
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
  request: TestPlanRequest,
  notes: string[],
): PlanCompatibilityState {
  if (!request.documentationSnapshotId && !(request.documentationEvidence?.length ?? 0)) {
    notes.push('No documentation snapshot id or evidence supplied to planning.');
    return 'unavailable';
  }
  return 'compatible';
}

function assessGapState(
  request: TestPlanRequest,
  notes: string[],
  blockers: string[],
): PlanCompatibilityState {
  const gap = request.gapReport;
  if (gap.completeness === 'blocked' || gap.compatibility.state === 'incompatible') {
    blockers.push('Gap report is blocked or incompatible.');
    return 'incompatible';
  }
  if (gap.sourceSnapshotId !== request.sourceSnapshotId) {
    notes.push(
      `Gap report sourceSnapshotId ${gap.sourceSnapshotId} differs from planning request.`,
    );
    return 'stale';
  }
  if (gap.testIntelligenceSnapshotId !== request.testIntelligence.identity.sourceSnapshotId) {
    notes.push('Gap report Test Intelligence snapshot identity differs from request snapshot.');
    return 'partially-compatible';
  }
  if (gap.completeness === 'incomplete' || gap.completeness === 'partial') {
    notes.push('Gap report completeness is incomplete/partial.');
    return 'incomplete';
  }
  return 'compatible';
}

function assessImpactState(
  request: TestPlanRequest,
  notes: string[],
): PlanCompatibilityState {
  if (!request.impactReport) return 'unavailable';
  const impact = request.impactReport;
  if (impact.completeness === 'blocked' || impact.compatibility.state === 'incompatible') {
    notes.push('Supplied impact report is blocked/incompatible.');
    return 'incompatible';
  }
  if (
    impact.currentSourceSnapshotId !== request.sourceSnapshotId &&
    impact.baselineSourceSnapshotId !== request.sourceSnapshotId
  ) {
    notes.push('Impact report snapshot ids differ from planning request sourceSnapshotId.');
    return 'stale';
  }
  if (impact.completeness === 'incomplete' || impact.completeness === 'partial') {
    notes.push('Supplied impact report is incomplete/partial.');
    return 'partially-compatible';
  }
  return 'compatible';
}
