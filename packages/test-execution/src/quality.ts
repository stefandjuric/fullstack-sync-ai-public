import type {
  MutationExecutionResult,
  QualityDimensionObservation,
  QualityRecommendation,
  StabilityEvaluationResult,
  TestCompilationResult,
  TestQualityReport,
} from './types.js';
import { TEST_EXECUTION_SCHEMA_VERSION } from './schema-version.js';

export function buildTestQualityReport(input: {
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly proposalId?: string;
  readonly compilation?: TestCompilationResult;
  readonly mutationResults?: readonly MutationExecutionResult[];
  readonly stability?: StabilityEvaluationResult;
  readonly requiredAssertionsPresent?: boolean;
  readonly mockBoundaryConcern?: boolean;
  readonly evidenceIds?: readonly string[];
}): TestQualityReport {
  const evidenceIds = input.evidenceIds ?? [];
  const dimensions: QualityDimensionObservation[] = [];
  const recommendations: QualityRecommendation[] = [];

  if (input.requiredAssertionsPresent !== undefined) {
    dimensions.push({
      dimension: 'required-assertion-presence',
      observation: input.requiredAssertionsPresent
        ? 'Required assertions present in proposal'
        : 'Required assertions missing or incomplete',
      evidenceIds,
    });
    if (!input.requiredAssertionsPresent) {
      recommendations.push({
        code: 'REVIEW_INSUFFICIENT_ASSERTION',
        rationale: 'Static or execution evidence indicates missing required assertions',
        evidenceIds,
      });
    }
  }

  if (input.compilation?.attempted && input.compilation.buildSucceeded === false) {
    dimensions.push({
      dimension: 'baseline-execution',
      observation: 'Compilation validation failed',
      evidenceIds,
    });
    recommendations.push({
      code: 'REVIEW_COMPILATION_FAILURE',
      rationale: 'Compilation diagnostics require human review — no automatic repair',
      evidenceIds,
    });
  }

  const survived = (input.mutationResults ?? []).filter((m) => m.outcome === 'SURVIVED');
  if (survived.length > 0) {
    dimensions.push({
      dimension: 'mutation-detection',
      observation: `${survived.length} surviving mutant(s) observed`,
      evidenceIds,
    });
    recommendations.push({
      code: 'INVESTIGATE_SURVIVING_MUTATION',
      rationale:
        'Surviving mutants are not automatically defects; review for missing tests or equivalent mutants',
      evidenceIds,
    });
  }

  const killed = (input.mutationResults ?? []).filter((m) => m.outcome === 'KILLED');
  if (killed.length > 0) {
    dimensions.push({
      dimension: 'mutation-detection',
      observation: `${killed.length} mutant(s) killed by selected tests`,
      evidenceIds,
    });
  }

  if (input.stability?.classification === 'MIXED_OUTCOMES') {
    dimensions.push({
      dimension: 'observed-stability',
      observation: 'Mixed outcomes across comparable attempts',
      evidenceIds,
    });
    recommendations.push({
      code: 'INVESTIGATE_UNSTABLE_EXECUTION',
      rationale: 'Mixed outcomes observed — not a calibrated flakiness probability',
      evidenceIds,
    });
  }

  if (input.mockBoundaryConcern) {
    dimensions.push({
      dimension: 'mock-boundary-adequacy',
      observation: 'Mock boundary may be insufficient for claimed verification depth',
      evidenceIds,
    });
    recommendations.push({
      code: 'REVIEW_MOCK_BOUNDARY',
      rationale: 'Passing mocked tests do not establish real persistence or authorization enforcement',
      evidenceIds,
    });
  }

  recommendations.push({
    code: 'RETAIN_PROPOSAL_FOR_REVIEW',
    rationale: 'Execution evidence is advisory; proposals remain reviewable and are not auto-applied',
    evidenceIds,
  });

  recommendations.push({
    code: 'REQUEST_BROADER_VERIFICATION',
    rationale: 'Passing selected tests do not establish requirement satisfaction',
    evidenceIds,
  });

  return {
    schemaVersion: TEST_EXECUTION_SCHEMA_VERSION,
    projectId: input.projectId,
    sourceSnapshotId: input.sourceSnapshotId,
    proposalId: input.proposalId,
    dimensions,
    recommendations,
    requirementSatisfactionClaim: 'unverified',
    notes: [
      'Quality dimensions are reported separately — no aggregate quality score',
      'One killed mutant does not establish full business-rule verification',
      'Approved requirements are never mutated by execution evaluation',
    ],
  };
}
