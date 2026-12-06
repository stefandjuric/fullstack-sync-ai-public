import type {
  MutationExecutionResult,
  TestExecutionRun,
  TestFailureClassification,
  TestQualityReport,
} from './types.js';

export function projectExecutionSummary(run: TestExecutionRun): {
  readonly runId: string;
  readonly lifecycle: TestExecutionRun['lifecycle'];
  readonly mode: TestExecutionRun['mode'];
  readonly framework: TestExecutionRun['framework'];
  readonly counts: TestExecutionRun['counts'];
  readonly isolationClassification: TestExecutionRun['environment']['isolationClassification'];
  readonly originalSourceIntegrityPreserved: boolean;
  readonly requirementSatisfactionClaim: 'unverified';
  readonly budget: TestExecutionRun['budget'];
} {
  return {
    runId: run.runId,
    lifecycle: run.lifecycle,
    mode: run.mode,
    framework: run.framework,
    counts: run.counts,
    isolationClassification: run.environment.isolationClassification,
    originalSourceIntegrityPreserved: run.originalSourceIntegrityPreserved,
    requirementSatisfactionClaim: 'unverified',
    budget: run.budget,
  };
}

export function projectCompilationResults(run: TestExecutionRun): TestExecutionRun['compilation'] {
  return run.compilation;
}

export function projectTestOutcomes(run: TestExecutionRun): {
  readonly passed: readonly string[];
  readonly failed: readonly string[];
  readonly skipped: readonly string[];
  readonly unresolvedRuntimeIdentities: readonly string[];
} {
  return {
    passed: run.tests.filter((t) => t.outcome === 'PASSED').map((t) => t.runtimeName),
    failed: run.tests.filter((t) => t.outcome === 'FAILED').map((t) => t.runtimeName),
    skipped: run.tests.filter((t) => t.outcome === 'SKIPPED').map((t) => t.runtimeName),
    unresolvedRuntimeIdentities: run.tests
      .filter((t) => t.mappingStatus === 'unresolved' || t.mappingStatus === 'ambiguous')
      .map((t) => t.runtimeName),
  };
}

export function projectFailureClassifications(
  run: TestExecutionRun,
): readonly TestFailureClassification[] {
  return run.failureClassifications;
}

export function projectMutationSummary(run: TestExecutionRun): {
  readonly summary: TestExecutionRun['mutationSummary'];
  readonly killed: readonly MutationExecutionResult[];
  readonly survived: readonly MutationExecutionResult[];
  readonly invalidOrUnresolved: readonly MutationExecutionResult[];
} {
  return {
    summary: run.mutationSummary,
    killed: run.mutationResults.filter((m) => m.outcome === 'KILLED'),
    survived: run.mutationResults.filter((m) => m.outcome === 'SURVIVED'),
    invalidOrUnresolved: run.mutationResults.filter(
      (m) =>
        m.outcome === 'INVALID_MUTANT' ||
        m.outcome === 'UNRESOLVED' ||
        m.outcome === 'COMPILATION_FAILED' ||
        m.outcome === 'BASELINE_FAILED',
    ),
  };
}

export function projectStabilityObservations(
  run: TestExecutionRun,
): TestExecutionRun['stability'] | undefined {
  return run.stability;
}

export function projectQualityFindings(run: TestExecutionRun): TestQualityReport | undefined {
  return run.quality;
}

export function projectAuthorizationIsolationStatus(run: TestExecutionRun): {
  readonly authorizationId: string;
  readonly lifecycle: TestExecutionRun['lifecycle'];
  readonly isolationClassification: TestExecutionRun['environment']['isolationClassification'];
  readonly networkPolicy: TestExecutionRun['environment']['networkPolicy'];
  readonly limitations: readonly string[];
} {
  return {
    authorizationId: run.authorizationId,
    lifecycle: run.lifecycle,
    isolationClassification: run.environment.isolationClassification,
    networkPolicy: run.environment.networkPolicy,
    limitations: run.limitations,
  };
}

export function projectEvidenceReferences(
  run: TestExecutionRun,
): TestExecutionRun['evidence'] {
  return run.evidence;
}
