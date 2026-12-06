import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  assertAuthorizationCoversRequest,
  validateExecutionAuthorization,
} from './authorization.js';
import type { ExecutionAuthorizationError } from './authorization.js';
import { ExecutionBudgetError, ExecutionBudgetTracker } from './budgets.js';
import { getRunnerCapability } from './capability-matrix.js';
import { emptyCompilationNotAttempted, validateTypeScriptCompilation } from './compilation.js';
import { classifyExecutionFailures } from './failure-classification.js';
import { assessIsolationCapabilities, requireIsolationForMode } from './isolation.js';
import {
  applyMutationInWorkspace,
  classifyMutationOutcome,
  selectTypeScriptMutationCandidates,
  summarizeMutationResults,
} from './mutation.js';
import { buildTestQualityReport } from './quality.js';
import { runDockerIsolationProbe, runVitestTrustedFixture, runXunitTrustedFixture } from './runners.js';
import { DEFAULT_EXECUTION_ENGINE_VERSION, TEST_EXECUTION_SCHEMA_VERSION } from './schema-version.js';
import { buildStabilityAttempt, classifyStability } from './stability.js';
import type {
  ExecutionEvidenceReference,
  MutationExecutionResult,
  TestExecutionRequest,
  TestExecutionRun,
} from './types.js';
import {
  createDisposableWorkspaceRoot,
  prepareDisposableWorkspace,
  verifyOriginalSourceIntegrity,
} from './workspace.js';
import type { WorkspaceError } from './workspace.js';

export async function executeAuthorizedTests(request: TestExecutionRequest): Promise<TestExecutionRun> {
  const runId = `run:${randomUUID()}`;
  const engineVersion = request.engineVersion ?? DEFAULT_EXECUTION_ENGINE_VERSION;
  const diagnostics: Array<TestExecutionRun['diagnostics'][number]> = [];
  const limitations: string[] = [];
  let lifecycle!: TestExecutionRun['lifecycle'];
  let compilation = emptyCompilationNotAttempted();
  let originalSourceIntegrityPreserved = true;
  const mutationResults: MutationExecutionResult[] = [];
  const evidence: ExecutionEvidenceReference[] = [];
  let stability: TestExecutionRun['stability'];
  let quality: TestExecutionRun['quality'];
  let tests: TestExecutionRun['tests'] = [];
  let hostRunnerInvocations = 0;
  let dockerInvocations = 0;

  let auth;
  try {
    auth = validateExecutionAuthorization(request.authorization);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return blockedRun({
      runId,
      request,
      lifecycle: 'NOT_AUTHORIZED',
      reason: message,
      failureCodes: { unauthorized: true },
      engineVersion,
    });
  }

  const budget = new ExecutionBudgetTracker(auth.resourceLimits);

  try {
    assertAuthorizationCoversRequest({
      authorization: auth,
      projectId: auth.projectId,
      sourceSnapshotId: auth.sourceSnapshotId,
      framework: request.framework,
      mode: auth.allowedMode,
      workspaceRoot: auth.allowedWorkspaceRoot,
      testSelection: request.testSelection,
      mutationOperator: request.mutation?.operator,
      proposalId: request.proposal?.id ?? auth.proposalId,
      proposalContentHash: request.proposal
        ? request.proposal.contentHash
        : auth.proposalContentHash,
    });
  } catch (error) {
    const err = error as ExecutionAuthorizationError;
    return blockedRun({
      runId,
      request,
      lifecycle: err.code === 'CROSS_PROJECT' ? 'BLOCKED' : 'NOT_AUTHORIZED',
      reason: err.message,
      failureCodes: {
        unauthorized: err.code === 'INVALID_AUTHORIZATION' || err.code === 'MODE_MISMATCH',
        stale: err.code === 'STALE_PROPOSAL' || err.code === 'STALE_SNAPSHOT',
        unsafePath: err.code === 'WORKSPACE_MISMATCH',
      },
      engineVersion,
      crossProject: err.code === 'CROSS_PROJECT',
    });
  }

  // Agent packages / non-executable proposals
  if (request.notes?.includes('agent-assisted-package-only')) {
    limitations.push('Agent-assisted package is not executable source');
    return blockedRun({
      runId,
      request,
      lifecycle: 'BLOCKED',
      reason: 'Agent-assisted package without executable source',
      failureCodes: {},
      engineVersion,
      limitations,
    });
  }

  if (request.proposal?.modifiesApplicationSource) {
    return blockedRun({
      runId,
      request,
      lifecycle: 'BLOCKED',
      reason: 'Proposal attempts to modify application source',
      failureCodes: { unsafePath: true },
      engineVersion,
    });
  }

  const capabilities = assessIsolationCapabilities({ skipDockerSmoke: true });
  const isolation = requireIsolationForMode(auth.allowedMode, {
    ...capabilities,
    // Re-enable untrusted only when docker truly permitted
    untrustedExecutionPermitted:
      auth.allowedMode === 'DOCKER_ISOLATED' ? capabilities.untrustedExecutionPermitted : false,
    trustedFixtureExecutionPermitted: true,
  });

  // For TRUSTED_FIXTURE always ok; for DOCKER need verified docker
  if (auth.allowedMode === 'DOCKER_ISOLATED') {
    const fullCaps = assessIsolationCapabilities({ skipDockerSmoke: false });
    const dockerOk = requireIsolationForMode('DOCKER_ISOLATED', fullCaps);
    if (!dockerOk.ok) {
      lifecycle = 'BLOCKED';
      return blockedRun({
        runId,
        request,
        lifecycle,
        reason: dockerOk.reason,
        failureCodes: { isolationFailed: true },
        engineVersion,
        limitations: fullCaps.limitations,
      });
    }
  } else if (!isolation.ok) {
    lifecycle = 'BLOCKED';
    return blockedRun({
      runId,
      request,
      lifecycle,
      reason: isolation.reason,
      failureCodes: { isolationFailed: true },
      engineVersion,
    });
  }

  const capability = getRunnerCapability(request.framework);
  if (capability.executionSupport === 'unsupported' && request.runKind !== 'isolation-probe') {
    lifecycle = 'BLOCKED';
    return blockedRun({
      runId,
      request,
      lifecycle,
      reason: `Framework execution unsupported: ${request.framework}`,
      failureCodes: { unsupportedRunner: true },
      engineVersion,
    });
  }

  const workspaceRoot = path.resolve(auth.allowedWorkspaceRoot);
  let prepared;
  try {
    // Ensure workspace root exists / matches disposable expectation
    if (request.runKind !== 'isolation-probe') {
      prepared = prepareDisposableWorkspace({
        sourceRoot: request.sourceRoot,
        workspaceRoot,
        fileManifest: request.fileManifest,
        proposal: request.proposal,
      });
    }
  } catch (error) {
    const err = error as WorkspaceError;
    lifecycle = 'BLOCKED';
    return blockedRun({
      runId,
      request,
      lifecycle,
      reason: err.message,
      failureCodes: {
        stale: err.code === 'HASH_MISMATCH' || err.code === 'STALE_PROPOSAL' || err.code === 'STALE_BASE',
        unsafePath:
          err.code === 'UNSAFE_PATH' ||
          err.code === 'SYMLINK_ESCAPE' ||
          err.code === 'APPLICATION_SOURCE_MODIFICATION',
      },
      engineVersion,
    });
  }

  try {
    if (request.runKind === 'isolation-probe') {
      budget.recordRunnerInvocation();
      dockerInvocations += 1;
      const image = capabilities.dockerImagesPresent[0] ?? 'alpine:3.20';
      const probe = await runDockerIsolationProbe({
        image,
        argv: ['sh', '-c', 'echo ISOLATION_OK'],
        limits: auth.resourceLimits,
      });
      lifecycle = probe.timedOut ? 'TIMED_OUT' : probe.exitCode === 0 ? 'COMPLETED' : 'INFRASTRUCTURE_ERROR';
      limitations.push(...capabilities.limitations);
      return finalizeRun({
        runId,
        request,
        auth,
        lifecycle,
        compilation,
        tests: [],
        mutationResults: [],
        evidence: [],
        diagnostics,
        budget: budget.snapshot(),
        originalSourceIntegrityPreserved: true,
        limitations,
        hostRunnerInvocations,
        dockerInvocations,
        engineVersion,
        isolationFailed: false,
      });
    }

    if (!prepared) {
      throw new Error('Workspace not prepared');
    }

    // Compilation for TS fixtures — typecheck application sources only.
    // Test files often import runner types unavailable inside disposable workspaces.
    if (request.framework === 'vitest' || request.runKind === 'compilation-only') {
      const entries = request.fileManifest
        .filter(
          (f) =>
            f.role === 'source' &&
            f.projectRelativePath.endsWith('.ts') &&
            !f.projectRelativePath.includes('.test.') &&
            !f.projectRelativePath.includes('.spec.'),
        )
        .map((f) => f.projectRelativePath);
      compilation = validateTypeScriptCompilation({
        workspaceRoot: prepared.workspaceRoot,
        entryRelativePaths: [...new Set(entries)],
      });
      if (request.runKind === 'compilation-only') {
        lifecycle = compilation.buildSucceeded === true ? 'COMPLETED' : 'COMPILATION_FAILED';
        quality = buildTestQualityReport({
          projectId: auth.projectId,
          sourceSnapshotId: auth.sourceSnapshotId,
          proposalId: request.proposal?.id,
          compilation,
        });
        originalSourceIntegrityPreserved = verifyOriginalSourceIntegrity({
          sourceRoot: request.sourceRoot,
          sourceHashes: prepared.sourceHashes,
        });
        return finalizeRun({
          runId,
          request,
          auth,
          lifecycle,
          compilation,
          tests: [],
          mutationResults: [],
          evidence: [],
          diagnostics,
          budget: budget.snapshot(),
          originalSourceIntegrityPreserved,
          limitations,
          hostRunnerInvocations,
          dockerInvocations,
          engineVersion,
          quality,
        });
      }
      if (compilation.buildSucceeded === false) {
        lifecycle = 'COMPILATION_FAILED';
        originalSourceIntegrityPreserved = verifyOriginalSourceIntegrity({
          sourceRoot: request.sourceRoot,
          sourceHashes: prepared.sourceHashes,
        });
        return finalizeRun({
          runId,
          request,
          auth,
          lifecycle,
          compilation,
          tests: [],
          mutationResults: [],
          evidence: [],
          diagnostics,
          budget: budget.snapshot(),
          originalSourceIntegrityPreserved,
          limitations,
          hostRunnerInvocations,
          dockerInvocations,
          engineVersion,
        });
      }
    }

    lifecycle = 'READY';

    if (request.runKind === 'mutation' && request.mutation) {
      budget.recordMutationAttempt();
      // Baseline first
      budget.recordRunnerInvocation();
      hostRunnerInvocations += 1;
      lifecycle = 'RUNNING';
      const baseline = await runVitestTrustedFixture({
        workspaceRoot: prepared.workspaceRoot,
        testFiles: request.testSelection.length > 0 ? [...request.testSelection] : ['tests'],
        limits: auth.resourceLimits,
      });
      const baselinePassed =
        !baseline.timedOut &&
        baseline.report.failed === 0 &&
        baseline.report.totalReported > 0 &&
        baseline.report.parseStatus === 'ok';

      if (!baselinePassed) {
        mutationResults.push({
          candidateId: request.mutation.id,
          outcome: 'BASELINE_FAILED',
          baselinePassed: false,
          mutantCompiled: 'not-attempted',
          relevantFailureObserved: false,
          notes: ['Baseline failed — mutation kills not credited'],
        });
      } else {
        applyMutationInWorkspace({
          workspaceRoot: prepared.workspaceRoot,
          candidate: request.mutation,
        });
        budget.recordRunnerInvocation();
        hostRunnerInvocations += 1;
        const mutantRun = await runVitestTrustedFixture({
          workspaceRoot: prepared.workspaceRoot,
          testFiles: request.testSelection.length > 0 ? [...request.testSelection] : ['tests'],
          limits: auth.resourceLimits,
        });
        const relevantFailure =
          mutantRun.report.failed > 0 ||
          (mutantRun.processExitCode !== 0 && mutantRun.report.totalReported > 0);
        const outcome = classifyMutationOutcome({
          baselinePassed: true,
          mutantCompiled: true,
          timedOut: mutantRun.timedOut,
          executed: mutantRun.report.totalReported > 0,
          relevantFailureObserved: relevantFailure && !mutantRun.timedOut,
        });
        mutationResults.push({
          candidateId: request.mutation.id,
          outcome,
          baselinePassed: true,
          mutantCompiled: true,
          relevantFailureObserved: relevantFailure,
          runId,
          notes: [],
        });
        tests = [...mutantRun.report.tests];
      }
      lifecycle = 'COMPLETED';
    } else if (request.runKind === 'stability') {
      lifecycle = 'RUNNING';
      const repeats = Math.min(
        request.stabilityRepeatCount ?? 3,
        auth.resourceLimits.maxStabilityRepeats,
      );
      const attempts = [];
      for (let i = 0; i < repeats; i += 1) {
        budget.recordStabilityAttempt();
        budget.recordRunnerInvocation();
        hostRunnerInvocations += 1;
        const run = await runVitestTrustedFixture({
          workspaceRoot: prepared.workspaceRoot,
          testFiles: request.testSelection.length > 0 ? [...request.testSelection] : ['tests'],
          limits: auth.resourceLimits,
        });
        const outcome =
          run.timedOut
            ? 'ERROR'
            : run.report.failed > 0
              ? 'FAILED'
              : run.report.totalReported === 0
                ? 'NOT_EXECUTED'
                : 'PASSED';
        attempts.push(
          buildStabilityAttempt(
            i + 1,
            outcome,
            `${runId}:stab:${i + 1}`,
            run.timedOut || run.report.parseStatus === 'malformed',
          ),
        );
        tests = [...run.report.tests];
      }
      stability = classifyStability(attempts, request.testSelection);
      lifecycle = 'COMPLETED';
    } else if (request.framework === 'vitest') {
      lifecycle = 'RUNNING';
      budget.recordRunnerInvocation();
      hostRunnerInvocations += 1;
      const run = await runVitestTrustedFixture({
        workspaceRoot: prepared.workspaceRoot,
        testFiles: request.testSelection.length > 0 ? [...request.testSelection] : ['tests'],
        limits: auth.resourceLimits,
      });
      tests = [...run.report.tests];
      if (run.timedOut) {
        lifecycle = 'TIMED_OUT';
      } else if (run.report.parseStatus === 'missing' && run.report.totalReported === 0) {
        lifecycle = run.processExitCode === 0 ? 'COMPLETED' : 'INFRASTRUCTURE_ERROR';
        if (run.processExitCode === 0 && run.report.totalReported === 0) {
          limitations.push('Zero-test run — not successful test verification');
        }
      } else {
        lifecycle = 'COMPLETED';
      }
      for (const t of tests) {
        evidence.push({
          id: `exec:${runId}:${t.runtimeName}`,
          testRunId: runId,
          testCaseId: t.staticTestCaseId ?? `runtime:${t.runtimeName}`,
          sourceSnapshotId: auth.sourceSnapshotId,
          originalSourceSnapshotId: auth.sourceSnapshotId,
          proposalId: request.proposal?.id,
          proposalContentHash: request.proposal?.contentHash,
          framework: 'vitest',
          runnerVersion: engineVersion,
          environmentId: auth.allowedMode === 'TRUSTED_FIXTURE' ? 'trusted-fixture' : 'docker-isolated',
          status: t.outcome,
          durationMs: t.durationMs,
          selectionScope: request.testSelection,
          executedAt: new Date().toISOString(),
          isolationClassification:
            auth.allowedMode === 'TRUSTED_FIXTURE' ? 'trusted-fixture' : 'docker-isolated',
          provenance: `f10.8:${engineVersion}`,
        });
      }
    } else if (request.framework === 'xunit') {
      lifecycle = 'RUNNING';
      budget.recordRunnerInvocation();
      hostRunnerInvocations += 1;
      const csproj =
        request.testSelection.find((s) => s.endsWith('.csproj')) ??
        'QuantityLib.Tests/QuantityLib.Tests.csproj';
      const run = await runXunitTrustedFixture({
        workspaceRoot: prepared.workspaceRoot,
        projectRelativeCsproj: csproj,
        limits: auth.resourceLimits,
      });
      const xunitBlocked =
        run.blockedDependency ||
        (run.report.parseStatus === 'missing' && run.report.totalReported === 0);
      if (xunitBlocked) {
        lifecycle = 'BLOCKED';
        limitations.push('BLOCKED_DEPENDENCY: NuGet packages not pre-restored; network restore forbidden');
        return finalizeRun({
          runId,
          request,
          auth,
          lifecycle,
          compilation,
          tests: [],
          mutationResults: [],
          evidence: [],
          diagnostics,
          budget: budget.snapshot(),
          originalSourceIntegrityPreserved: verifyOriginalSourceIntegrity({
            sourceRoot: request.sourceRoot,
            sourceHashes: prepared.sourceHashes,
          }),
          limitations,
          hostRunnerInvocations,
          dockerInvocations,
          engineVersion,
          missingDependency: true,
        });
      }
      tests = [...run.report.tests];
      lifecycle = run.timedOut ? 'TIMED_OUT' : 'COMPLETED';
    }

    quality = buildTestQualityReport({
      projectId: auth.projectId,
      sourceSnapshotId: auth.sourceSnapshotId,
      proposalId: request.proposal?.id,
      compilation,
      mutationResults,
      stability,
      requiredAssertionsPresent: true,
    });

    originalSourceIntegrityPreserved = verifyOriginalSourceIntegrity({
      sourceRoot: request.sourceRoot,
      sourceHashes: prepared.sourceHashes,
    });

    return finalizeRun({
      runId,
      request,
      auth,
      lifecycle,
      compilation,
      tests,
      mutationResults,
      evidence,
      diagnostics,
      budget: budget.snapshot(),
      originalSourceIntegrityPreserved,
      limitations,
      hostRunnerInvocations,
      dockerInvocations,
      engineVersion,
      stability,
      quality,
    });
  } catch (error) {
    if (error instanceof ExecutionBudgetError) {
      lifecycle = 'BLOCKED';
      return blockedRun({
        runId,
        request,
        lifecycle,
        reason: error.message,
        failureCodes: { budgetExhausted: true },
        engineVersion,
        budget: budget.snapshot(),
      });
    }
    lifecycle = 'INFRASTRUCTURE_ERROR';
    diagnostics.push({
      id: `diag:${runId}:infra`,
      severity: 'error',
      code: 'INFRASTRUCTURE_ERROR',
      message: error instanceof Error ? error.message : String(error),
    });
    limitations.push(diagnostics[diagnostics.length - 1]!.message);
    if (prepared) {
      originalSourceIntegrityPreserved = verifyOriginalSourceIntegrity({
        sourceRoot: request.sourceRoot,
        sourceHashes: prepared.sourceHashes,
      });
    }
    return finalizeRun({
      runId,
      request,
      auth,
      lifecycle,
      compilation,
      tests,
      mutationResults,
      evidence,
      diagnostics,
      budget: budget.snapshot(),
      originalSourceIntegrityPreserved,
      limitations,
      hostRunnerInvocations,
      dockerInvocations,
      engineVersion,
    });
  } finally {
    prepared?.dispose();
  }
}

export function discoverQuantityMutations(workspaceRoot: string): ReturnType<
  typeof selectTypeScriptMutationCandidates
> {
  return selectTypeScriptMutationCandidates({
    workspaceRoot,
    projectRelativePath: 'src/quantity.ts',
    relatedBusinessRuleId: 'rule:quantity-min-1',
    relatedScenarioId: 'scenario:min-quantity-inclusive',
    selectedTests: ['tests/quantity.test.ts', 'tests/quantity.generated.test.ts'],
  });
}

export { summarizeMutationResults, createDisposableWorkspaceRoot };

function blockedRun(input: {
  readonly runId: string;
  readonly request: TestExecutionRequest;
  readonly lifecycle: TestExecutionRun['lifecycle'];
  readonly reason: string;
  readonly failureCodes: {
    unauthorized?: boolean;
    stale?: boolean;
    unsafePath?: boolean;
    budgetExhausted?: boolean;
    isolationFailed?: boolean;
    unsupportedRunner?: boolean;
  };
  readonly engineVersion: string;
  readonly limitations?: readonly string[];
  readonly budget?: TestExecutionRun['budget'];
  readonly crossProject?: boolean;
}): TestExecutionRun {
  const auth = input.request.authorization;
  const compilation = emptyCompilationNotAttempted();
  const failureClassifications = classifyExecutionFailures({
    lifecycle: input.lifecycle,
    compilation,
    ...input.failureCodes,
    evidenceIds: [],
  });
  return {
    schemaVersion: TEST_EXECUTION_SCHEMA_VERSION,
    runId: input.runId,
    projectId: auth.projectId,
    sourceSnapshotId: auth.sourceSnapshotId,
    authorizationId: auth.authorizationId,
    lifecycle: input.lifecycle,
    mode: auth.allowedMode,
    framework: input.request.framework,
    runKind: input.request.runKind,
    environment: {
      mode: auth.allowedMode,
      isolationClassification: 'blocked',
      runnerIdentity: 'none',
      workingDirectoryRelative: '.',
      networkPolicy: 'disabled',
      resourceLimits: auth.resourceLimits,
      environmentRedacted: true,
    },
    compilation,
    attempts: [],
    tests: [],
    failureClassifications,
    mutationResults: [],
    evidence: [],
    diagnostics: [
      {
        id: `diag:${input.runId}:blocked`,
        severity: 'error',
        code: input.lifecycle,
        message: input.reason,
      },
    ],
    budget: input.budget ?? {
      runnerInvocations: 0,
      mutationAttempts: 0,
      stabilityAttempts: 0,
      wallTimeMs: 0,
      exhausted: Boolean(input.failureCodes.budgetExhausted),
      exhaustedReason: input.failureCodes.budgetExhausted ? input.reason : undefined,
    },
    originalSourceIntegrityPreserved: true,
    requirementSatisfactionClaim: 'unverified',
    approvedRequirementsMutated: false,
    automaticRepairPerformed: false,
    limitations: [
      ...(input.limitations ?? []),
      input.reason,
      ...(input.crossProject ? ['Cross-project execution rejected'] : []),
    ],
    counts: { passed: 0, failed: 0, skipped: 0, notExecuted: 0 },
  };
}

function finalizeRun(input: {
  readonly runId: string;
  readonly request: TestExecutionRequest;
  readonly auth: TestExecutionRequest['authorization'];
  readonly lifecycle: TestExecutionRun['lifecycle'];
  readonly compilation: TestExecutionRun['compilation'];
  readonly tests: TestExecutionRun['tests'];
  readonly mutationResults: MutationExecutionResult[];
  readonly evidence: ExecutionEvidenceReference[];
  readonly diagnostics: TestExecutionRun['diagnostics'];
  readonly budget: TestExecutionRun['budget'];
  readonly originalSourceIntegrityPreserved: boolean;
  readonly limitations: readonly string[];
  readonly hostRunnerInvocations: number;
  readonly dockerInvocations: number;
  readonly engineVersion: string;
  readonly stability?: TestExecutionRun['stability'];
  readonly quality?: TestExecutionRun['quality'];
  readonly isolationFailed?: boolean;
  readonly missingDependency?: boolean;
}): TestExecutionRun {
  const zeroTestsWithSuccessExit =
    input.lifecycle === 'COMPLETED' &&
    input.tests.length === 0 &&
    input.request.runKind !== 'compilation-only' &&
    input.request.runKind !== 'isolation-probe' &&
    input.mutationResults.length === 0;

  const failureClassifications = classifyExecutionFailures({
    lifecycle: input.lifecycle,
    compilation: input.compilation,
    runnerReport:
      input.tests.length > 0
        ? {
            framework: input.request.framework,
            format: input.request.framework === 'vitest' ? 'vitest-json' : 'trx',
            parseStatus: 'ok',
            tests: input.tests,
            passed: input.tests.filter((t) => t.outcome === 'PASSED').length,
            failed: input.tests.filter((t) => t.outcome === 'FAILED').length,
            skipped: input.tests.filter((t) => t.outcome === 'SKIPPED').length,
            totalReported: input.tests.length,
          }
        : undefined,
    timedOut: input.lifecycle === 'TIMED_OUT',
    isolationFailed: input.isolationFailed,
    missingDependency: input.missingDependency,
    zeroTestsWithSuccessExit,
    baselineFailed: input.mutationResults.some((m) => m.outcome === 'BASELINE_FAILED'),
  });

  const mutationSummary =
    input.mutationResults.length > 0
      ? summarizeMutationResults(input.mutationResults, input.mutationResults.length)
      : undefined;

  return {
    schemaVersion: TEST_EXECUTION_SCHEMA_VERSION,
    runId: input.runId,
    projectId: input.auth.projectId,
    sourceSnapshotId: input.auth.sourceSnapshotId,
    authorizationId: input.auth.authorizationId,
    lifecycle: input.lifecycle,
    mode: input.auth.allowedMode,
    framework: input.request.framework,
    runKind: input.request.runKind,
    environment: {
      mode: input.auth.allowedMode,
      isolationClassification:
        input.lifecycle === 'BLOCKED' || input.lifecycle === 'NOT_AUTHORIZED'
          ? 'blocked'
          : input.auth.allowedMode === 'TRUSTED_FIXTURE'
            ? 'trusted-fixture'
            : 'docker-isolated',
      runnerIdentity: `${input.request.framework}@${input.engineVersion}`,
      workingDirectoryRelative: '.',
      networkPolicy: 'disabled',
      resourceLimits: input.auth.resourceLimits,
      environmentRedacted: true,
    },
    compilation: input.compilation,
    attempts: [],
    tests: input.tests,
    failureClassifications,
    mutationResults: input.mutationResults,
    mutationSummary,
    stability: input.stability,
    quality: input.quality,
    evidence: input.evidence,
    diagnostics: input.diagnostics,
    budget: input.budget,
    originalSourceIntegrityPreserved: input.originalSourceIntegrityPreserved,
    requirementSatisfactionClaim: 'unverified',
    approvedRequirementsMutated: false,
    automaticRepairPerformed: false,
    limitations: [...input.limitations],
    counts: {
      passed: input.tests.filter((t) => t.outcome === 'PASSED').length,
      failed: input.tests.filter((t) => t.outcome === 'FAILED').length,
      skipped: input.tests.filter((t) => t.outcome === 'SKIPPED').length,
      notExecuted: input.tests.filter((t) => t.outcome === 'NOT_EXECUTED').length,
    },
    volatileTelemetry: {
      hostRunnerInvocations: input.hostRunnerInvocations,
      dockerInvocations: input.dockerInvocations,
    },
  };
}
