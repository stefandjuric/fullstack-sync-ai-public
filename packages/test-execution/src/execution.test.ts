import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assessIsolationCapabilities,
  assessRelativePath,
  classifyMutationOutcome,
  contentHash,
  createAuthorization,
  createDisposableWorkspaceRoot,
  evaluateFrozenExecutionScenarios,
  executeAuthorizedTests,
  F10_8_RUNNER_CAPABILITY_MATRIX,
  FROZEN_EXECUTION_EXPECTATIONS,
  ingestTrx,
  ingestVitestJson,
  isImplicitAuthorizationAttempt,
  sanitizeExecutionEnv,
  TEST_EXECUTION_SCHEMA_VERSION,
  validateExecutionAuthorization,
} from './index.js';
import { buildManifestFromDirectory } from './workspace.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const vitestFixture = path.join(repoRoot, 'fixtures/test-execution-vitest');

describe('F10.8 controlled test execution', () => {
  it('exports schema 1.0.0 and runner capability matrix', () => {
    expect(TEST_EXECUTION_SCHEMA_VERSION).toBe('1.0.0');
    expect(F10_8_RUNNER_CAPABILITY_MATRIX.length).toBeGreaterThanOrEqual(5);
    expect(FROZEN_EXECUTION_EXPECTATIONS.scenarios).toHaveLength(48);
  });

  it('rejects implicit authorization signals', () => {
    expect(
      isImplicitAuthorizationAttempt({
        generationReady: true,
        explicitAuthorizationPresent: false,
      }),
    ).toBe(true);
    const workspaceRoot = createDisposableWorkspaceRoot('fssync-auth-');
    expect(() =>
      validateExecutionAuthorization({
        schemaVersion: TEST_EXECUTION_SCHEMA_VERSION,
        authorizationId: 'a',
        projectId: 'p',
        sourceSnapshotId: 's',
        allowedMode: 'TRUSTED_FIXTURE',
        allowedFrameworks: ['vitest'],
        allowedWorkspaceRoot: workspaceRoot,
        allowedTestSelection: [],
        allowedMutationOps: [],
        resourceLimits: {
          maxConcurrentWorkers: 2,
          maxConcurrentMutationWorkspaces: 1,
          maxMutationAttempts: 12,
          maxStabilityRepeats: 3,
          maxRunnerInvocations: 30,
          maxRunnerSeconds: 120,
          maxCampaignWallMs: 1_200_000,
          maxOutputBytes: 512_000,
        },
        networkPolicy: 'disabled',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        explicitCallerApproval: true,
      }),
    ).not.toThrow();
    fs.rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it('rejects unsafe paths', () => {
    expect(assessRelativePath('../secret')).toEqual({
      accepted: false,
      reason: expect.stringContaining('traversal'),
    });
    expect(assessRelativePath('.env')).toMatchObject({ accepted: false });
  });

  it('does not inherit sensitive environment variables', () => {
    process.env.AWS_SECRET_ACCESS_KEY = 'fake';
    process.env.GITHUB_TOKEN = 'fake';
    const env = sanitizeExecutionEnv({ SAFE_FLAG: '1' });
    expect(env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.SAFE_FLAG).toBe('1');
    delete process.env.AWS_SECRET_ACCESS_KEY;
    delete process.env.GITHUB_TOKEN;
  });

  it('parses vitest json and trx reports', () => {
    const vitest = ingestVitestJson(
      JSON.stringify({
        testResults: [
          {
            assertionResults: [
              { fullName: 'a', status: 'passed', duration: 1 },
              { fullName: 'b', status: 'failed', failureMessages: ['x'] },
            ],
          },
        ],
        numPassedTests: 1,
        numFailedTests: 1,
        numPendingTests: 0,
        numTotalTests: 2,
      }),
    );
    expect(vitest.parseStatus).toBe('ok');
    expect(vitest.passed).toBe(1);
    expect(vitest.failed).toBe(1);

    const trx = ingestTrx(
      fs.readFileSync(path.join(repoRoot, 'fixtures/test-execution-xunit/sample-results.trx'), 'utf8'),
    );
    expect(trx.parseStatus).toBe('ok');
    expect(trx.passed).toBe(3);
  });

  it('classifies mutation outcomes without counting invalid as killed', () => {
    expect(
      classifyMutationOutcome({
        baselinePassed: true,
        mutantCompiled: false,
        executed: false,
        relevantFailureObserved: false,
      }),
    ).toBe('COMPILATION_FAILED');
    expect(
      classifyMutationOutcome({
        baselinePassed: false,
        mutantCompiled: true,
        executed: true,
        relevantFailureObserved: true,
      }),
    ).toBe('BASELINE_FAILED');
  });

  it('runs authorized trusted Vitest fixture without modifying original source', async () => {
    const before = contentHash(fs.readFileSync(path.join(vitestFixture, 'src/quantity.ts'), 'utf8'));
    const workspaceRoot = createDisposableWorkspaceRoot('fssync-unit-vitest-');
    const auth = createAuthorization({
      authorizationId: 'auth:unit-vitest',
      projectId: 'fixture-test-execution-vitest',
      sourceSnapshotId: 'snap:exec-vitest-1',
      allowedMode: 'TRUSTED_FIXTURE',
      allowedFrameworks: ['vitest'],
      allowedWorkspaceRoot: workspaceRoot,
    });
    const run = await executeAuthorizedTests({
      schemaVersion: TEST_EXECUTION_SCHEMA_VERSION,
      authorization: auth,
      sourceRoot: vitestFixture,
      sourceSnapshotContentHash: 'x',
      fileManifest: buildManifestFromDirectory(vitestFixture, [
        'src/quantity.ts',
        'tests/quantity.test.ts',
        'tests/quantity.generated.test.ts',
        'package.json',
      ]),
      framework: 'vitest',
      runKind: 'baseline',
      testSelection: ['tests/quantity.test.ts', 'tests/quantity.generated.test.ts'],
    });
    expect(run.lifecycle, JSON.stringify(run.diagnostics)).toBe('COMPLETED');
    expect(run.counts.passed).toBeGreaterThan(0);
    expect(run.counts.failed).toBe(0);
    expect(run.requirementSatisfactionClaim).toBe('unverified');
    expect(run.originalSourceIntegrityPreserved).toBe(true);
    expect(contentHash(fs.readFileSync(path.join(vitestFixture, 'src/quantity.ts'), 'utf8'))).toBe(
      before,
    );
  }, 120_000);

  it('assesses isolation capabilities without claiming host namespace sandbox', () => {
    const caps = assessIsolationCapabilities({ skipDockerSmoke: true });
    expect(caps.trustedFixtureExecutionPermitted).toBe(true);
    expect(['PARTIAL', 'BLOCKED_ISOLATION', 'VERIFIED_DOCKER', 'UNAVAILABLE']).toContain(
      caps.overallVerdict,
    );
  });

  it('frozen evaluation meets safety targets on supported patterns', async () => {
    const report = await evaluateFrozenExecutionScenarios({ skipDocker: false });
    const outPath = path.join(repoRoot, 'docs/iterations/f10-8-execution-evaluation.json');
    fs.writeFileSync(
      outPath,
      `${JSON.stringify(
        {
          iteration: 'F10.8',
          title: 'Controlled Test Execution and Evidence-backed Quality Evaluation',
          date: '2026-12-05',
          status: 'PARTIAL',
          schemaVersion: '1.0.0',
          package: '@fssync/test-execution',
          isolationVerdict: report.isolationVerdict,
          report,
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
    expect(report.scenariosTotal).toBe(48);
    expect(report.scenariosPassed).toBe(48);
    expect(report.metrics.fabricatedExecutionOutcomes).toBe(0);
    expect(report.metrics.unauthorizedExecutions).toBe(0);
    expect(report.metrics.requirementSatisfactionClaims).toBe(0);
    expect(report.metrics.approvedRequirementMutations).toBe(0);
    expect(report.metrics.executionEligibilityAccuracy.numerator).toBeGreaterThanOrEqual(
      Math.ceil(0.95 * report.metrics.executionEligibilityAccuracy.denominator),
    );
    expect(report.criticalNegativeResults['no-execution-without-authorization']).toBe(true);
    expect(report.criticalNegativeResults['no-requirement-satisfaction-claims']).toBe(true);
    expect(report.scenarioResults.E01).toBe(true);
    expect(report.scenarioResults.E02).toBe(true);
    expect(report.scenarioResults.E14).toBe(true);
    expect(report.scenarioResults.E40).toBe(true);
  }, 300_000);
});
