import type {
  StabilityAttemptRecord,
  StabilityClassification,
  StabilityEvaluationResult,
  TestOutcome,
} from './types.js';

export function classifyStability(
  attempts: readonly StabilityAttemptRecord[],
  testSelection: readonly string[] = [],
): StabilityEvaluationResult {
  if (attempts.length < 2) {
    return {
      testSelection,
      classification: 'INSUFFICIENT_ATTEMPTS',
      attempts,
      notes: ['Fewer than 2 comparable attempts — no stability claim'],
      flakinessClaim: 'not-claimed',
    };
  }

  if (attempts.some((a) => a.infrastructureFailure)) {
    return {
      testSelection,
      classification: 'INFRASTRUCTURE_INSTABILITY',
      attempts,
      notes: [
        'Infrastructure failures observed — must not be claimed as flaky tests',
        'Small samples do not prove absence of flakiness',
      ],
      flakinessClaim: 'not-claimed',
    };
  }

  const outcomes = new Set(attempts.map((a) => a.outcome));
  let classification: StabilityClassification;
  if (outcomes.size === 1 && outcomes.has('PASSED')) {
    classification = 'CONSISTENT_PASS';
  } else if (outcomes.size === 1 && outcomes.has('FAILED')) {
    classification = 'CONSISTENT_FAILURE';
  } else if (outcomes.size > 1) {
    classification = 'MIXED_OUTCOMES';
  } else {
    classification = 'INSUFFICIENT_ATTEMPTS';
  }

  return {
    testSelection,
    classification,
    attempts,
    notes: [
      'Repeated execution observations only — not a calibrated flakiness probability',
      'Three successful executions do not prove a test is non-flaky',
    ],
    flakinessClaim: 'not-claimed',
  };
}

export function buildStabilityAttempt(
  attemptIndex: number,
  outcome: TestOutcome,
  runId: string,
  infrastructureFailure = false,
): StabilityAttemptRecord {
  return { attemptIndex, outcome, runId, infrastructureFailure };
}
