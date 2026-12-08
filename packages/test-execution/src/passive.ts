/**
 * Passive F10.8 execution-report boundary for MCP and other non-executing consumers.
 *
 * This module must only load, validate, and project previously persisted reports.
 * It must never import process adapters, workspace preparation, or executeAuthorizedTests.
 *
 * Dependency direction:
 *   @fssync/mcp-server → @fssync/test-execution/passive  (read-only)
 *   @fssync/mcp-server ↛ @fssync/test-execution (main) execute APIs
 *   @fssync/test-intelligence ↛ @fssync/test-execution
 */
import fs from 'node:fs';
import path from 'node:path';
import { TEST_EXECUTION_SCHEMA_VERSION } from './schema-version.js';
import type { TestExecutionRun } from './types.js';
import {
  projectAuthorizationIsolationStatus,
  projectCompilationResults,
  projectEvidenceReferences,
  projectExecutionSummary,
  projectFailureClassifications,
  projectMutationSummary,
  projectQualityFindings,
  projectStabilityObservations,
  projectTestOutcomes,
} from './projections.js';

export {
  projectAuthorizationIsolationStatus,
  projectCompilationResults,
  projectEvidenceReferences,
  projectExecutionSummary,
  projectFailureClassifications,
  projectMutationSummary,
  projectQualityFindings,
  projectStabilityObservations,
  projectTestOutcomes,
};

export type {
  ExecutionEvidenceReference,
  ExecutionLifecycleState,
  MutationExecutionResult,
  MutationOutcome,
  StabilityEvaluationResult,
  TestExecutionRun,
  TestFailureClassification,
  TestOutcome,
  TestQualityReport,
  RuntimeTestResult,
} from './types.js';

export { TEST_EXECUTION_SCHEMA_VERSION } from './schema-version.js';

export class PassiveExecutionReportError extends Error {
  override readonly name = 'PassiveExecutionReportError';
  readonly code:
    | 'MISSING'
    | 'CORRUPT'
    | 'INCOMPATIBLE'
    | 'PATH_ESCAPE'
    | 'OVERSIZE'
    | 'CROSS_PROJECT';

  constructor(
    code: PassiveExecutionReportError['code'],
    message: string,
  ) {
    super(message);
    this.code = code;
  }
}

const MAX_REPORT_BYTES = 32 * 1024 * 1024;

/**
 * Load and validate a persisted TestExecutionRun JSON file.
 * Does not invoke runners, prepare workspaces, or mutate target projects.
 */
export function loadExecutionRunFile(
  filePath: string,
  options?: {
    readonly rootDir?: string;
    readonly expectedProjectId?: string;
  },
): TestExecutionRun {
  const absolute = path.resolve(filePath);
  if (options?.rootDir) {
    const root = path.resolve(options.rootDir);
    if (absolute !== root && !absolute.startsWith(root + path.sep)) {
      throw new PassiveExecutionReportError(
        'PATH_ESCAPE',
        `Refusing to read execution report outside rootDir: ${absolute}`,
      );
    }
  }

  if (!fs.existsSync(absolute)) {
    throw new PassiveExecutionReportError('MISSING', `Execution report not found: ${absolute}`);
  }

  let stat: fs.Stats;
  try {
    stat = fs.statSync(absolute);
  } catch (error) {
    throw new PassiveExecutionReportError(
      'CORRUPT',
      `Unable to stat execution report: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!stat.isFile()) {
    throw new PassiveExecutionReportError('CORRUPT', `Execution report path is not a file: ${absolute}`);
  }
  if (stat.size > MAX_REPORT_BYTES) {
    throw new PassiveExecutionReportError(
      'OVERSIZE',
      `Execution report exceeds the ${MAX_REPORT_BYTES} byte read limit.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(absolute, 'utf8')) as unknown;
  } catch (error) {
    throw new PassiveExecutionReportError(
      'CORRUPT',
      `Execution report is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const run = validatePassiveExecutionRun(parsed);
  if (options?.expectedProjectId && run.projectId !== options.expectedProjectId) {
    throw new PassiveExecutionReportError(
      'CROSS_PROJECT',
      `Execution report projectId ${run.projectId} does not match expected ${options.expectedProjectId}.`,
    );
  }
  return run;
}

export function validatePassiveExecutionRun(value: unknown): TestExecutionRun {
  if (!value || typeof value !== 'object') {
    throw new PassiveExecutionReportError('CORRUPT', 'Execution report must be a JSON object.');
  }
  const run = value as TestExecutionRun;
  if (run.schemaVersion !== TEST_EXECUTION_SCHEMA_VERSION) {
    throw new PassiveExecutionReportError(
      'INCOMPATIBLE',
      `Execution schema ${String(run.schemaVersion)} is incompatible with ${TEST_EXECUTION_SCHEMA_VERSION}.`,
    );
  }
  if (typeof run.runId !== 'string' || run.runId.length === 0) {
    throw new PassiveExecutionReportError('CORRUPT', 'Execution report missing runId.');
  }
  if (typeof run.projectId !== 'string' || run.projectId.length === 0) {
    throw new PassiveExecutionReportError('CORRUPT', 'Execution report missing projectId.');
  }
  if (typeof run.sourceSnapshotId !== 'string' || run.sourceSnapshotId.length === 0) {
    throw new PassiveExecutionReportError('CORRUPT', 'Execution report missing sourceSnapshotId.');
  }
  if (!Array.isArray(run.tests) || !Array.isArray(run.evidence) || !Array.isArray(run.diagnostics)) {
    throw new PassiveExecutionReportError('CORRUPT', 'Execution report missing required arrays.');
  }
  if (run.requirementSatisfactionClaim !== 'unverified') {
    throw new PassiveExecutionReportError(
      'CORRUPT',
      'Execution report must keep requirementSatisfactionClaim=unverified.',
    );
  }
  return run;
}

/** Project a bounded passive quality view for MCP. Never invents execution results. */
export function projectPassiveQualityView(
  run: TestExecutionRun,
  options?: {
    readonly testCaseId?: string;
    readonly proposalId?: string;
    readonly mutationId?: string;
    readonly qualityFindingCategory?: string;
  },
): Record<string, unknown> {
  const summary = projectExecutionSummary(run);
  const outcomes = projectTestOutcomes(run);
  const mutations = projectMutationSummary(run);
  const quality = projectQualityFindings(run);
  const evidence = projectEvidenceReferences(run);

  let tests = run.tests;
  if (options?.testCaseId) {
    tests = tests.filter(
      (t) => t.staticTestCaseId === options.testCaseId || t.runtimeName === options.testCaseId,
    );
  }

  let mutationResults = mutations.summary
    ? [...mutations.killed, ...mutations.survived, ...mutations.invalidOrUnresolved]
    : run.mutationResults;
  if (options?.mutationId) {
    mutationResults = mutationResults.filter((m) => m.candidateId === options.mutationId);
  }

  let recommendations = quality?.recommendations ?? [];
  if (options?.qualityFindingCategory) {
    recommendations = recommendations.filter((r) => r.code === options.qualityFindingCategory);
  }

  const isolation = projectAuthorizationIsolationStatus(run);
  const isTrustedFixture = run.environment.isolationClassification === 'trusted-fixture';
  const isBlocked = run.lifecycle === 'BLOCKED' || isolation.isolationClassification === 'blocked';

  return {
    ok: true,
    status: 'ok',
    passive: true,
    executionInvoked: false,
    summary,
    compilation: projectCompilationResults(run),
    outcomes,
    tests,
    failureClassifications: projectFailureClassifications(run),
    mutations: {
      summary: mutations.summary,
      results: mutationResults,
    },
    stability: projectStabilityObservations(run),
    quality: quality
      ? {
          ...quality,
          recommendations,
          ...(options?.proposalId && quality.proposalId && quality.proposalId !== options.proposalId
            ? { proposalFilterMiss: true }
            : {}),
        }
      : null,
    authorizationIsolation: isolation,
    evidence,
    environment: {
      isolationClassification: run.environment.isolationClassification,
      networkPolicy: run.environment.networkPolicy,
      mode: run.mode,
      framework: run.framework,
      trustedFixtureOnly: isTrustedFixture,
      verifiedGeneralIsolation: false,
      xUnitLiveExecutionSupported: false,
      mcpTriggeredExecutionSupported: false,
    },
    provenance: {
      runId: run.runId,
      projectId: run.projectId,
      sourceSnapshotId: run.sourceSnapshotId,
      historical:
        run.evidence.some((e) => e.isolationClassification === 'historical') ||
        run.evidence.some((e) => Boolean(e.originalSourceSnapshotId)),
      requirementSatisfactionClaim: 'unverified' as const,
    },
    limitations: [
      ...run.limitations,
      'Passive MCP inspection does not authorize or perform target execution.',
      ...(isTrustedFixture
        ? ['TRUSTED_FIXTURE evidence is not a verified general untrusted-code isolation claim.']
        : []),
      ...(isBlocked ? ['Execution lifecycle or isolation is blocked; do not infer runner success.'] : []),
      'TRX ingest capability does not imply live xUnit execution support.',
      'F10.8 readiness remains PARTIAL for general untrusted-code execution.',
    ],
  };
}
