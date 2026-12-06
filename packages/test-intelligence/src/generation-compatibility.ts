import type {
  GenerationCompatibilityReport,
  GenerationCompatibilityState,
  TestGenerationRequest,
} from './generation-types.js';

/**
 * Validate snapshot / project compatibility for hybrid test generation.
 * Rejects cross-project evidence. Does not silently relabel historical evidence.
 */
export function assessTestGenerationCompatibility(
  request: TestGenerationRequest,
): GenerationCompatibilityReport {
  const notes: string[] = [];
  const blockers: string[] = [];

  if (request.projectId !== request.testIntelligence.identity.projectId) {
    blockers.push(
      `Project identity mismatch: request ${request.projectId} vs test intelligence ${request.testIntelligence.identity.projectId}`,
    );
  }
  if (request.plan.projectId !== request.projectId) {
    blockers.push(`Plan project mismatch: ${request.plan.projectId}`);
  }

  const tiState = assessTi(request, notes);
  const planState = assessPlan(request, notes, blockers);
  const docState = assessDocs(request, notes);

  if (request.testIntelligence.identity.sourceSnapshotId !== request.sourceSnapshotId) {
    notes.push(
      `Test Intelligence sourceSnapshotId ${request.testIntelligence.identity.sourceSnapshotId} differs from request ${request.sourceSnapshotId}.`,
    );
  }
  if (request.plan.sourceSnapshotId !== request.sourceSnapshotId) {
    notes.push(
      `Plan sourceSnapshotId ${request.plan.sourceSnapshotId} differs from request ${request.sourceSnapshotId}.`,
    );
  }

  let state: GenerationCompatibilityState = 'compatible';
  if (blockers.length > 0) {
    state = 'incompatible';
  } else if (tiState === 'stale' || planState === 'stale' || docState === 'stale') {
    state = 'stale';
  } else if (tiState === 'incomplete' || planState === 'incomplete') {
    state = 'incomplete';
  } else if (
    tiState === 'partially-compatible' ||
    planState === 'partially-compatible' ||
    docState === 'partially-compatible' ||
    docState === 'unavailable' ||
    notes.length > 0
  ) {
    state = 'partially-compatible';
  }

  return {
    state,
    notes,
    blockers,
    testIntelligence: tiState,
    plan: planState,
    documentation: docState,
  };
}

function assessTi(
  request: TestGenerationRequest,
  notes: string[],
): GenerationCompatibilityState {
  if (request.testIntelligence.testCases.length === 0) {
    notes.push('Test Intelligence inventory is empty.');
    return 'incomplete';
  }
  return 'compatible';
}

function assessPlan(
  request: TestGenerationRequest,
  notes: string[],
  blockers: string[],
): GenerationCompatibilityState {
  if (request.plan.completeness === 'blocked' || request.plan.compatibility.state === 'incompatible') {
    blockers.push('Plan is blocked or incompatible.');
    return 'incompatible';
  }
  if (request.plan.completeness === 'incomplete' || request.plan.completeness === 'partial') {
    notes.push('Plan completeness is incomplete/partial.');
    return 'incomplete';
  }
  if (request.plan.testIntelligenceSnapshotId !== request.testIntelligence.identity.sourceSnapshotId) {
    notes.push('Plan Test Intelligence snapshot identity differs from request snapshot.');
    return 'partially-compatible';
  }
  return 'compatible';
}

function assessDocs(
  request: TestGenerationRequest,
  notes: string[],
): GenerationCompatibilityState {
  if (!request.documentationSnapshotId && !(request.documentationEvidence?.length ?? 0)) {
    notes.push('No documentation snapshot id or evidence supplied to generation.');
    return 'unavailable';
  }
  return 'compatible';
}
