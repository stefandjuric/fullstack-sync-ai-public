import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  analyzeTestGaps,
  analyzeTestImpact,
  buildPlanningEvaluationFixture,
  generateTests,
  planTests,
  writeTestIntelligenceArtifactFile,
  PLAN_PROJECT_ID,
  PLAN_SOURCE_SNAPSHOT_ID,
  TEST_GAP_SCHEMA_VERSION,
  TEST_GENERATION_SCHEMA_VERSION,
  TEST_IMPACT_SCHEMA_VERSION,
  TEST_PLAN_SCHEMA_VERSION,
  type TestGenerationResult,
  type TestImpactReport,
  type TestGapReport,
  type TestPlan,
} from '@fssync/test-intelligence';
import {
  TEST_EXECUTION_SCHEMA_VERSION,
  type TestExecutionRun,
} from '@fssync/test-execution/passive';
import { writeExecutionRunFile } from '@fssync/test-execution';
import {
  DEFAULT_EXECUTION_RELATIVE_PATH,
  DEFAULT_GAP_RELATIVE_PATH,
  DEFAULT_GENERATION_RELATIVE_PATH,
  DEFAULT_IMPACT_RELATIVE_PATH,
  DEFAULT_PLAN_RELATIVE_PATH,
  DEFAULT_TI_RELATIVE_PATH,
} from './load.js';

/**
 * Disposable MCP Test Intelligence fixture with persisted TI, impact, gap, plan,
 * generation, and synthetic/historical execution reports. Does not execute target apps.
 */
export function prepareTestIntelligenceMcpFixture(): {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly tiPath: string;
  readonly impactPath: string;
  readonly gapPath: string;
  readonly planPath: string;
  readonly generationPath: string;
  readonly executionLatestPath: string;
  readonly executionVitestPath: string;
  readonly executionXunitBlockedPath: string;
  readonly executionMutationPath: string;
  readonly executionHistoricalPath: string;
  readonly corruptPath: string;
  readonly foreignProjectPath: string;
  readonly incompatibleDocsPath: string;
  readonly plan: TestPlan;
  readonly impact: TestImpactReport;
  readonly gaps: TestGapReport;
  readonly generation: TestGenerationResult;
  readonly sampleTestCaseId: string;
  readonly sampleApiOperation: string;
  readonly sampleBusinessRuleId: string;
  readonly sampleSourceSymbolId: string;
  readonly sampleRequirementId: string;
  readonly sampleRequirementRevision: number;
  readonly unassignedTestCaseId: string;
  readonly generationReadyItemId: string | undefined;
} {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f109-'));
  const fixture = buildPlanningEvaluationFixture();
  const snapshot = fixture.snapshot;
  const projectId = PLAN_PROJECT_ID;
  const sourceSnapshotId = PLAN_SOURCE_SNAPSHOT_ID;

  const tiDir = path.join(projectRoot, '.fssync/test-intelligence');
  const execDir = path.join(projectRoot, '.fssync/test-execution');
  const docsDir = path.join(projectRoot, '.fssync/documentation');
  fs.mkdirSync(tiDir, { recursive: true });
  fs.mkdirSync(execDir, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });

  const tiPath = path.join(projectRoot, DEFAULT_TI_RELATIVE_PATH);
  // Planning fixture intentionally keeps a sparse evidence array for in-memory tests.
  // Persist a referentially complete copy for MCP artifact loading/validation.
  const evidenceIds = new Set(snapshot.evidence.map((e) => e.id));
  const neededEvidenceIds = new Set<string>();
  for (const tc of snapshot.testCases) for (const id of tc.evidenceIds) neededEvidenceIds.add(id);
  for (const a of snapshot.assertions) for (const id of a.evidenceIds) neededEvidenceIds.add(id);
  for (const a of snapshot.associations) for (const id of a.evidenceIds) neededEvidenceIds.add(id);
  const patchedEvidence = [
    ...snapshot.evidence,
    ...[...neededEvidenceIds]
      .filter((id) => !evidenceIds.has(id))
      .map((id) => ({
        id,
        kind: 'test' as const,
        directness: 'direct' as const,
        confidence: 'medium' as const,
        freshness: 'current' as const,
        sourceSnapshotId,
        note: 'MCP fixture synthesized evidence for referential integrity',
      })),
  ];
  // F10.10 Phase A: enrich fixture for deferred M04/M06 scenarios.
  const sampleRequirementId = 'req:status-policy';
  const sampleRequirementRevision = 2;
  const unassignedTestCaseId = 'tc:unassigned-smoke';
  const requirementSubjectId = 'subj:req-status-policy';
  const enrichedSubjects = [
    ...snapshot.subjects,
    {
      id: requirementSubjectId,
      kind: 'approved-requirement' as const,
      canonicalId: `${sampleRequirementId}@${sampleRequirementRevision}`,
      requirementId: sampleRequirementId,
      displayName: 'Status policy requirement r2',
    },
  ];
  const enrichedTestCases = [
    ...snapshot.testCases,
    {
      ...snapshot.testCases[0]!,
      id: unassignedTestCaseId,
      name: 'unassigned smoke',
      file: 'tests/unassigned-smoke.test.ts',
      symbolName: 'unassigned smoke',
      assertionIds: [],
      subjectRefIds: [],
      evidenceIds: ['ev:plan-run'],
    },
  ];
  const enrichedAssociations = [
    ...snapshot.associations,
    {
      id: 'tassoc:req-status-r2',
      testCaseId: 'tc:conflict',
      subjectRefId: requirementSubjectId,
      classification: 'DIRECT_STATIC_EVIDENCE' as const,
      reason: 'Approved requirement revision association for MCP M04',
      evidenceIds: ['ev:plan-conflict'],
      relationshipType: 'related-to-requirement-revision' as const,
      requirementRevision: sampleRequirementRevision,
      reviewStatus: 'not-reviewed' as const,
      sourceSnapshotId,
      satisfactionClaim: 'unverified' as const,
      freshness: 'current' as const,
    },
  ];
  const enrichedSnapshot = {
    ...snapshot,
    evidence: patchedEvidence,
    subjects: enrichedSubjects,
    testCases: enrichedTestCases,
    associations: enrichedAssociations,
    summary: {
      ...snapshot.summary,
      testCaseCount: enrichedTestCases.length,
      associationCount: enrichedAssociations.length,
      unassignedTestCount: 1,
      manuallyConstructedRecordCount: enrichedTestCases.length,
      notes: [...(snapshot.summary.notes ?? []), 'F10.10 MCP fixture enrichment for M04/M06'],
    },
  };

  writeTestIntelligenceArtifactFile(
    tiPath,
    {
      snapshot: enrichedSnapshot,
      executionMetadata: {
        analyzedAt: '2026-12-05T21:00:00.000Z',
        durationMs: 0,
        host: 'f10.9-mcp-fixture',
      },
    },
    { rootDir: projectRoot },
  );

  const impact =
    fixture.impactReport ??
    analyzeTestImpact({
      schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
      projectId,
      baselineSourceSnapshotId: sourceSnapshotId,
      currentSourceSnapshotId: sourceSnapshotId,
      change: {
        changeId: 'mcp-fixture-change-1',
        changedCanonicalSymbols: ['calc:add'],
        changedBusinessRuleIds: ['rule:title-min-length'],
      },
      testIntelligence: snapshot,
    });
  const impactPath = path.join(projectRoot, DEFAULT_IMPACT_RELATIVE_PATH);
  fs.writeFileSync(impactPath, `${JSON.stringify(impact, null, 2)}\n`, 'utf8');

  const gaps =
    fixture.gapReport ??
    analyzeTestGaps({
      schemaVersion: TEST_GAP_SCHEMA_VERSION,
      projectId,
      sourceSnapshotId,
      testIntelligence: snapshot,
      impactReport: impact,
    });
  const gapPath = path.join(projectRoot, DEFAULT_GAP_RELATIVE_PATH);
  fs.writeFileSync(gapPath, `${JSON.stringify(gaps, null, 2)}\n`, 'utf8');

  const plan = planTests({
    schemaVersion: TEST_PLAN_SCHEMA_VERSION,
    projectId,
    sourceSnapshotId,
    testIntelligence: snapshot,
    impactReport: impact,
    gapReport: gaps,
  });
  const planPath = path.join(projectRoot, DEFAULT_PLAN_RELATIVE_PATH);
  fs.writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');

  const generationReadyItemId = plan.items.find(
    (i) => i.generation.readiness === 'generation-ready',
  )?.id;

  const generation = generateTests({
    schemaVersion: TEST_GENERATION_SCHEMA_VERSION,
    projectId,
    sourceSnapshotId,
    testIntelligence: snapshot,
    plan,
    options: generationReadyItemId ? { planItemIds: [generationReadyItemId] } : undefined,
  });
  const generationPath = path.join(projectRoot, DEFAULT_GENERATION_RELATIVE_PATH);
  fs.writeFileSync(generationPath, `${JSON.stringify(generation, null, 2)}\n`, 'utf8');

  const incompatibleDocsPath = path.join(docsDir, 'incompatible.json');
  fs.writeFileSync(
    incompatibleDocsPath,
    `${JSON.stringify({
      snapshot: {
        schemaVersion: '0.0.0-incompatible',
        identity: { projectId, sourceSnapshotId },
      },
    }, null, 2)}\n`,
    'utf8',
  );

  const executionVitestPath = path.join(execDir, 'vitest-trusted.json');
  const executionXunitBlockedPath = path.join(execDir, 'xunit-blocked.json');
  const executionMutationPath = path.join(execDir, 'mutation-paired.json');
  const executionHistoricalPath = path.join(execDir, 'historical.json');
  const executionLatestPath = path.join(projectRoot, DEFAULT_EXECUTION_RELATIVE_PATH);

  const vitestRun = buildSyntheticRun({
    runId: 'run:vitest-trusted-1',
    projectId,
    sourceSnapshotId,
    framework: 'vitest',
    lifecycle: 'COMPLETED',
    isolationClassification: 'trusted-fixture',
    evidenceIsolation: 'trusted-fixture',
    tests: [
      {
        runtimeName: 'quantity boundary',
        staticTestCaseId: snapshot.testCases[0]?.id,
        mappingStatus: 'mapped',
        outcome: 'PASSED',
      },
    ],
    limitations: ['TRUSTED_FIXTURE only — not general untrusted-code isolation.'],
  });
  writeExecutionRunFile(executionVitestPath, vitestRun, { rootDir: projectRoot });
  writeExecutionRunFile(executionLatestPath, vitestRun, { rootDir: projectRoot });

  const xunitBlocked = buildSyntheticRun({
    runId: 'run:xunit-blocked-1',
    projectId,
    sourceSnapshotId,
    framework: 'xunit',
    lifecycle: 'BLOCKED',
    isolationClassification: 'blocked',
    evidenceIsolation: 'blocked',
    tests: [],
    limitations: ['BLOCKED_DEPENDENCY: NuGet packages not restored. TRX ingest is separate.'],
    failureClassifications: [
      {
        code: 'MISSING_DEPENDENCY',
        observed: 'dotnet restore packages missing',
        unresolvedCausality: false,
        evidenceIds: ['ev:xunit-blocked'],
      },
    ],
  });
  writeExecutionRunFile(executionXunitBlockedPath, xunitBlocked, { rootDir: projectRoot });

  const mutationRun = buildSyntheticRun({
    runId: 'run:mutation-paired-1',
    projectId,
    sourceSnapshotId,
    framework: 'vitest',
    lifecycle: 'COMPLETED',
    isolationClassification: 'trusted-fixture',
    evidenceIsolation: 'trusted-fixture',
    tests: [{ runtimeName: 'existing only', mappingStatus: 'mapped', outcome: 'PASSED' }],
    mutationResults: [
      {
        candidateId: 'mut:qty-gte-to-gt',
        outcome: 'SURVIVED',
        baselinePassed: true,
        mutantCompiled: true,
        relevantFailureObserved: false,
        notes: ['existing-only population'],
      },
      {
        candidateId: 'mut:qty-gte-to-gt-with-generated',
        outcome: 'KILLED',
        baselinePassed: true,
        mutantCompiled: true,
        relevantFailureObserved: true,
        notes: ['existing + generated boundary'],
      },
    ],
    limitations: ['Paired mutation comparison on trusted fixture; not general isolation.'],
  });
  writeExecutionRunFile(executionMutationPath, mutationRun, { rootDir: projectRoot });

  const historical = buildSyntheticRun({
    runId: 'run:historical-1',
    projectId,
    sourceSnapshotId: 'snap:historical-old',
    framework: 'vitest',
    lifecycle: 'COMPLETED',
    isolationClassification: 'trusted-fixture',
    evidenceIsolation: 'historical',
    tests: [{ runtimeName: 'old run', mappingStatus: 'mapped', outcome: 'PASSED' }],
    originalSourceSnapshotId: 'snap:historical-old',
    limitations: ['Historical evidence — must not be relabeled as current.'],
  });
  writeExecutionRunFile(executionHistoricalPath, historical, { rootDir: projectRoot });

  const corruptPath = path.join(execDir, 'corrupt.json');
  fs.writeFileSync(corruptPath, '{not-json', 'utf8');

  const foreignProjectPath = path.join(execDir, 'foreign-project.json');
  writeExecutionRunFile(
    foreignProjectPath,
    buildSyntheticRun({
      runId: 'run:foreign',
      projectId: 'other-project',
      sourceSnapshotId,
      framework: 'vitest',
      lifecycle: 'COMPLETED',
      isolationClassification: 'trusted-fixture',
      evidenceIsolation: 'trusted-fixture',
      tests: [],
      limitations: [],
    }),
    { rootDir: projectRoot },
  );

  fs.writeFileSync(path.join(projectRoot, 'fssync.config.json'), '{}\n', 'utf8');

  const sampleTestCaseId = snapshot.testCases[0]!.id;
  const sampleApiOperation =
    snapshot.subjects.find((s) => s.kind === 'api-operation')?.apiOperation ??
    snapshot.subjects.find((s) => s.kind === 'api-operation')?.canonicalId ??
    'POST /api/items';
  const sampleBusinessRuleId =
    snapshot.subjects.find((s) => s.businessRuleId)?.businessRuleId ?? 'rule:title-min-length';
  const sampleSourceSymbolId =
    snapshot.subjects.find((s) => s.kind === 'function')?.canonicalId ?? 'calc:add';

  return {
    projectRoot,
    projectId,
    sourceSnapshotId,
    tiPath,
    impactPath,
    gapPath,
    planPath,
    generationPath,
    executionLatestPath,
    executionVitestPath,
    executionXunitBlockedPath,
    executionMutationPath,
    executionHistoricalPath,
    corruptPath,
    foreignProjectPath,
    incompatibleDocsPath,
    plan,
    impact,
    gaps,
    generation,
    sampleTestCaseId,
    sampleApiOperation,
    sampleBusinessRuleId,
    sampleSourceSymbolId,
    sampleRequirementId,
    sampleRequirementRevision,
    unassignedTestCaseId,
    generationReadyItemId,
  };
}

function buildSyntheticRun(input: {
  readonly runId: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly framework: 'vitest' | 'xunit';
  readonly lifecycle: TestExecutionRun['lifecycle'];
  readonly isolationClassification: 'trusted-fixture' | 'docker-isolated' | 'blocked';
  readonly evidenceIsolation: 'trusted-fixture' | 'docker-isolated' | 'blocked' | 'historical';
  readonly tests: TestExecutionRun['tests'];
  readonly limitations: readonly string[];
  readonly failureClassifications?: TestExecutionRun['failureClassifications'];
  readonly mutationResults?: TestExecutionRun['mutationResults'];
  readonly originalSourceSnapshotId?: string;
}): TestExecutionRun {
  const passed = input.tests.filter((t) => t.outcome === 'PASSED').length;
  const failed = input.tests.filter((t) => t.outcome === 'FAILED').length;
  const skipped = input.tests.filter((t) => t.outcome === 'SKIPPED').length;
  return {
    schemaVersion: TEST_EXECUTION_SCHEMA_VERSION,
    runId: input.runId,
    projectId: input.projectId,
    sourceSnapshotId: input.sourceSnapshotId,
    authorizationId: 'auth:fixture-synthetic',
    lifecycle: input.lifecycle,
    mode: 'TRUSTED_FIXTURE',
    framework: input.framework,
    runKind: 'baseline',
    environment: {
      mode: 'TRUSTED_FIXTURE',
      isolationClassification: input.isolationClassification,
      runnerIdentity: `${input.framework}@fixture`,
      workingDirectoryRelative: '.',
      networkPolicy: 'disabled',
      resourceLimits: {
        maxConcurrentWorkers: 1,
        maxConcurrentMutationWorkspaces: 1,
        maxMutationAttempts: 2,
        maxStabilityRepeats: 1,
        maxRunnerInvocations: 2,
        maxRunnerSeconds: 30,
        maxCampaignWallMs: 60_000,
        maxOutputBytes: 64_000,
      },
      environmentRedacted: true,
    },
    compilation: {
      attempted: false,
      syntaxValidated: false,
      typeValidated: false,
      buildSucceeded: 'not-attempted',
      diagnostics: [],
    },
    attempts: [],
    tests: input.tests,
    failureClassifications: input.failureClassifications ?? [],
    mutationResults: input.mutationResults ?? [],
    mutationSummary: input.mutationResults
      ? {
          generatedCandidates: input.mutationResults.length,
          validExecutableMutants: input.mutationResults.length,
          executedMutants: input.mutationResults.length,
          killed: input.mutationResults.filter((m) => m.outcome === 'KILLED').length,
          survived: input.mutationResults.filter((m) => m.outcome === 'SURVIVED').length,
          invalid: 0,
          compilationFailures: 0,
          timeouts: 0,
          possiblyEquivalent: 0,
          unresolved: 0,
          effectiveness: null,
          denominator: input.mutationResults.length,
          excludedReasons: [],
        }
      : undefined,
    quality: {
      schemaVersion: TEST_EXECUTION_SCHEMA_VERSION,
      projectId: input.projectId,
      sourceSnapshotId: input.sourceSnapshotId,
      dimensions: [],
      recommendations: [
        {
          code: 'RETAIN_PROPOSAL_FOR_REVIEW',
          rationale: 'Synthetic fixture recommendation',
          evidenceIds: [],
        },
      ],
      requirementSatisfactionClaim: 'unverified',
      notes: ['Synthetic quality report for MCP passive inspection.'],
    },
    evidence: [
      {
        id: `ev:${input.runId}`,
        testRunId: input.runId,
        testCaseId: input.tests[0]?.staticTestCaseId ?? 'tc:unknown',
        sourceSnapshotId: input.sourceSnapshotId,
        originalSourceSnapshotId: input.originalSourceSnapshotId,
        framework: input.framework,
        environmentId: 'env:fixture',
        status: input.tests[0]?.outcome ?? 'NOT_EXECUTED',
        selectionScope: ['fixture'],
        executedAt: '2026-12-05T20:00:00.000Z',
        isolationClassification: input.evidenceIsolation,
        provenance: 'synthetic-mcp-fixture',
      },
    ],
    diagnostics: [],
    budget: {
      runnerInvocations: 0,
      mutationAttempts: input.mutationResults?.length ?? 0,
      stabilityAttempts: 0,
      wallTimeMs: 0,
      exhausted: false,
    },
    originalSourceIntegrityPreserved: true,
    requirementSatisfactionClaim: 'unverified',
    approvedRequirementsMutated: false,
    automaticRepairPerformed: false,
    limitations: [...input.limitations],
    counts: {
      passed,
      failed,
      skipped,
      notExecuted: input.tests.filter((t) => t.outcome === 'NOT_EXECUTED').length,
    },
  };
}
