import type {
  FailureClassificationCode,
  StructuredRunnerReport,
  TestCompilationResult,
  TestFailureClassification,
  ExecutionLifecycleState,
} from './types.js';

export function classifyExecutionFailures(input: {
  readonly lifecycle: ExecutionLifecycleState;
  readonly compilation: TestCompilationResult;
  readonly runnerReport?: StructuredRunnerReport;
  readonly timedOut?: boolean;
  readonly isolationFailed?: boolean;
  readonly unauthorized?: boolean;
  readonly stale?: boolean;
  readonly unsafePath?: boolean;
  readonly budgetExhausted?: boolean;
  readonly missingDependency?: boolean;
  readonly unsupportedRunner?: boolean;
  readonly baselineFailed?: boolean;
  readonly zeroTestsWithSuccessExit?: boolean;
  readonly evidenceIds?: readonly string[];
}): readonly TestFailureClassification[] {
  const evidenceIds = input.evidenceIds ?? [];
  const out: TestFailureClassification[] = [];

  const push = (
    code: FailureClassificationCode,
    observed: string,
    suspectedCause: string | undefined,
    unresolvedCausality: boolean,
  ) => {
    out.push({ code, observed, suspectedCause, unresolvedCausality, evidenceIds });
  };

  if (input.unauthorized) {
    push('UNAUTHORIZED', 'Execution rejected without valid authorization', 'missing-or-invalid-authorization', false);
  }
  if (input.stale) {
    push('STALE_INPUT', 'Stale proposal or snapshot rejected', 'hash-or-snapshot-mismatch', false);
  }
  if (input.unsafePath) {
    push('UNSAFE_PATH', 'Unsafe workspace or proposal path rejected', 'path-safety', false);
  }
  if (input.budgetExhausted) {
    push('BUDGET_EXHAUSTED', 'Execution budget exhausted', 'resource-limits', false);
  }
  if (input.isolationFailed) {
    push('ISOLATION_FAILURE', 'Required isolation unavailable or failed', 'isolation-capability', false);
  }
  if (input.missingDependency) {
    push('MISSING_DEPENDENCY', 'Required runner dependency unavailable', 'blocked-dependency', false);
  }
  if (input.unsupportedRunner) {
    push('UNSUPPORTED_RUNNER', 'Framework execution unsupported', 'capability-matrix', false);
  }
  if (input.timedOut || input.lifecycle === 'TIMED_OUT') {
    push('TIMEOUT', 'Runner invocation timed out', 'timeout', false);
  }
  if (input.baselineFailed) {
    push('BASELINE_FAILURE', 'Baseline execution failed before proposal/mutation scoring', 'pre-existing-failure', false);
  }

  if (input.compilation.attempted && input.compilation.buildSucceeded === false) {
    const generated = input.compilation.diagnostics.some(
      (d) => d.projectRelativePath?.includes('generated') || d.projectRelativePath?.includes('.test.'),
    );
    push(
      generated ? 'GENERATED_TEST_COMPILATION_ERROR' : 'APPLICATION_COMPILATION_ERROR',
      'Compilation validation failed',
      generated ? 'generated-test' : 'application-or-shared',
      true,
    );
  }

  if (input.zeroTestsWithSuccessExit) {
    push(
      'NO_TESTS_EXECUTED',
      'Runner exited successfully but executed zero tests',
      'selection-or-discovery',
      false,
    );
  }

  if (input.runnerReport?.parseStatus === 'malformed') {
    push('UNRESOLVED_FAILURE', 'Structured runner report malformed', 'report-ingest', true);
  }

  if (input.runnerReport) {
    for (const t of input.runnerReport.tests) {
      if (t.outcome === 'FAILED') {
        push(
          'ASSERTION_FAILURE',
          `Test failed: ${t.runtimeName}`,
          undefined,
          true, // assertion failure does not establish which side is defective
        );
      }
    }
  }

  if (input.lifecycle === 'INFRASTRUCTURE_ERROR') {
    push('INFRASTRUCTURE_FAILURE', 'Infrastructure error during execution', 'runner-or-host', false);
  }

  if (out.length === 0 && (input.lifecycle === 'BLOCKED' || input.lifecycle === 'NOT_AUTHORIZED')) {
    push('UNRESOLVED_FAILURE', `Lifecycle ${input.lifecycle}`, undefined, true);
  }

  return out;
}
