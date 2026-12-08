import {
  analyzeTestGaps,
  analyzeTestImpact,
  generateTests,
  getAssociationsForTest,
  getTestsForApiOperation,
  getTestsForBusinessRule,
  getTestsForFeature,
  getTestsForRequirementRevision,
  getTestsForSourceSymbol,
  getUnassignedTests,
  getUnresolvedAssociations,
  planTests,
  projectAgentAssistedPackages,
  projectBlockedGenerationActions,
  projectBlockedGenerationItems,
  projectDeterministicProposals,
  projectGapFindingsForApiOperation,
  projectGapFindingsForBusinessRule,
  projectGapFindingsForFeature,
  projectGapFindingsForRequirementRevision,
  projectGapSummary,
  projectGenerationReadyActions,
  projectGenerationSummary,
  projectImpactedTests,
  projectImpactSummary,
  projectNewTestRecommendations,
  projectPlanSummary,
  projectUnresolvedImpactPaths,
  TEST_GENERATION_SCHEMA_VERSION,
  TEST_GAP_SCHEMA_VERSION,
  TEST_IMPACT_SCHEMA_VERSION,
  TEST_PLAN_SCHEMA_VERSION,
  type GenerationSemantics,
  type TestGapReport,
  type TestGenerationItemResult,
  type TestGenerationRequest,
  type TestGenerationResult,
  type TestImpactChangeInput,
  type TestImpactReport,
  type TestIntelligenceSnapshot,
  type TestPlan,
} from '@fssync/test-intelligence';
import { projectPassiveQualityView } from '@fssync/test-execution/passive';
import { TestIntelligenceToolError } from './errors.js';
import {
  identityOf,
  loadOptionalExecutionRun,
  loadOptionalGapReport,
  loadOptionalGenerationResult,
  loadOptionalImpactReport,
  loadOptionalPlan,
  loadTestIntelligenceBundle,
  safetyBanner,
  type ResolveTiPathsInput,
} from './load.js';
import { packTestIntelligencePayload, TI_DEFAULT_CHARACTER_BUDGET } from './pack.js';

export interface TiToolCommonInput extends ResolveTiPathsInput {
  readonly characterBudget?: number;
  readonly offset?: number;
  readonly limit?: number;
}

function pack(
  payload: Record<string, unknown>,
  characterBudget: number | undefined,
  shrinkableArrays: readonly string[],
): Record<string, unknown> {
  return packTestIntelligencePayload(payload, {
    characterBudget: characterBudget ?? TI_DEFAULT_CHARACTER_BUDGET,
    shrinkableArrays,
  }).payload;
}

function pageBounds(input: { offset?: number; limit?: number }): { offset: number; limit: number } {
  return {
    offset: Math.max(0, input.offset ?? 0),
    limit: Math.min(100, Math.max(1, input.limit ?? 50)),
  };
}

function slicePage<T>(items: readonly T[], offset: number, limit: number): {
  items: T[];
  total: number;
  returned: number;
  omittedCount: number;
  nextOffset: number | null;
  truncated: boolean;
} {
  const page = items.slice(offset, offset + limit);
  const omittedCount = Math.max(0, items.length - offset - page.length);
  return {
    items: page,
    total: items.length,
    returned: page.length,
    omittedCount,
    nextOffset: omittedCount > 0 ? offset + page.length : null,
    truncated: omittedCount > 0,
  };
}

function rejectExecutionAttempt(input: object): void {
  const record = input as Record<string, unknown>;
  const bannedKeys = [
    'execute',
    'runTests',
    'run_tests',
    'executeTests',
    'execute_tests',
    'runMutations',
    'run_mutations',
    'authorization',
    'runnerArgs',
    'executable',
    'command',
    'env',
    'apply',
    'applyProposal',
    'writeFiles',
  ];
  for (const key of bannedKeys) {
    if (key in record && record[key] !== undefined && record[key] !== false && record[key] !== null) {
      throw new TestIntelligenceToolError(
        'EXECUTION_NOT_AUTHORIZED',
        `Argument "${key}" is rejected. Test Intelligence MCP tools never authorize target execution, mutation, or proposal application.`,
      );
    }
  }
}

function compactTestCase(snapshot: TestIntelligenceSnapshot, testCaseId: string) {
  const testCase = snapshot.testCases.find((t) => t.id === testCaseId);
  if (!testCase) return null;
  const assertions = snapshot.assertions.filter((a) => testCase.assertionIds.includes(a.id));
  const subjects = snapshot.subjects.filter((s) => testCase.subjectRefIds.includes(s.id));
  const associations = getAssociationsForTest(snapshot, testCaseId, { limit: 50 }).items;
  const scenarios = snapshot.scenarios.filter((s) => s.associatedTestCaseIds.includes(testCaseId));
  const executionRefs = snapshot.executionReferences.filter((e) => e.testCaseId === testCaseId);
  return {
    testCase: {
      id: testCase.id,
      name: testCase.name,
      framework: testCase.framework,
      file: testCase.file,
      symbolName: testCase.symbolName,
      proposedTestLevel: testCase.proposedTestLevel,
      discoveryStatus: testCase.discoveryStatus,
      parameterized: testCase.parameterized,
      staticModifiers: testCase.staticModifiers,
    },
    assertions: assertions.map((a) => ({
      id: a.id,
      category: a.category,
      polarity: a.polarity,
      classification: a.analysisClassification,
      expectedValueOrCondition: a.expectedValueOrCondition,
      evidenceIds: a.evidenceIds,
    })),
    subjects,
    associations: associations.map((h) => ({
      associationId: h.association.id,
      classification: h.association.classification,
      relationshipType: h.association.relationshipType,
      reviewStatus: h.association.reviewStatus,
      freshness: h.association.freshness,
      satisfactionClaim: h.association.satisfactionClaim,
      subject: h.subject
        ? {
            id: h.subject.id,
            kind: h.subject.kind,
            canonicalId: h.subject.canonicalId,
            apiOperation: h.subject.apiOperation,
            businessRuleId: h.subject.businessRuleId,
            featureId: h.subject.featureId,
            requirementId: h.subject.requirementId,
          }
        : undefined,
    })),
    scenarios: scenarios.map((s) => ({
      id: s.id,
      title: s.title,
      origin: s.origin,
      reviewStatus: s.reviewStatus,
      normativeStatus: s.normativeStatus,
    })),
    historicalExecutionReferences: executionRefs.map((e) => ({
      id: e.id,
      status: e.status,
      freshness: 'historical' as const,
      note: 'Historical execution reference only; not current pass/fail evidence.',
    })),
  };
}

export function handleGetTestContext(
  input: TiToolCommonInput & {
    readonly testCaseId?: string;
    readonly sourceSymbolId?: string;
    readonly file?: string;
    readonly apiOperation?: string;
    readonly businessRuleId?: string;
    readonly featureId?: string;
    readonly requirementId?: string;
    readonly requirementRevision?: number;
    readonly framework?: string;
    readonly associationClassification?: string;
  },
): Record<string, unknown> {
  rejectExecutionAttempt(input);
  const loaded = loadTestIntelligenceBundle(input);
  const { offset, limit } = pageBounds(input);
  const snapshot = loaded.snapshot;

  const selectorCount = [
    input.testCaseId,
    input.sourceSymbolId,
    input.file,
    input.apiOperation,
    input.businessRuleId,
    input.featureId,
    input.requirementId,
  ].filter(Boolean).length;

  if (selectorCount === 0) {
    throw new TestIntelligenceToolError(
      'INVALID_CONFIGURATION',
      'get_test_context requires at least one grounded selector (testCaseId, sourceSymbolId, file, apiOperation, businessRuleId, featureId, or requirementId).',
    );
  }

  let matchedIds: string[] = [];
  const diagnostics: Array<Record<string, unknown>> = [];

  if (input.testCaseId) {
    if (!snapshot.testCases.some((t) => t.id === input.testCaseId)) {
      throw new TestIntelligenceToolError('UNKNOWN_SELECTOR', `Unknown testCaseId: ${input.testCaseId}`);
    }
    matchedIds = [input.testCaseId];
  } else if (input.sourceSymbolId) {
    const hits = getTestsForSourceSymbol(snapshot, input.sourceSymbolId).items;
    matchedIds = hits.map((h) => h.testCase.id);
    if (matchedIds.length === 0) {
      const ambiguous = snapshot.subjects.filter(
        (s) =>
          s.displayName === input.sourceSymbolId ||
          s.canonicalId.endsWith(`:${input.sourceSymbolId}`) ||
          s.canonicalId.includes(input.sourceSymbolId!),
      );
      if (ambiguous.length > 1) {
        throw new TestIntelligenceToolError(
          'AMBIGUOUS_SELECTOR',
          `Ambiguous sourceSymbolId ${input.sourceSymbolId}; candidates: ${ambiguous
            .map((s) => s.canonicalId)
            .slice(0, 8)
            .join(', ')}`,
        );
      }
      diagnostics.push({
        code: 'NO_TESTS_FOR_SOURCE',
        severity: 'info',
        message: `No associated tests for source symbol ${input.sourceSymbolId}.`,
      });
    }
  } else if (input.file) {
    if (input.file.startsWith('/') || input.file.includes('..')) {
      throw new TestIntelligenceToolError(
        'PATH_ESCAPE',
        'file must be a project-relative path without traversal.',
      );
    }
    matchedIds = snapshot.testCases
      .filter((t) => t.file === input.file || t.file.endsWith('/' + input.file))
      .map((t) => t.id);
  } else if (input.apiOperation) {
    matchedIds = getTestsForApiOperation(snapshot, input.apiOperation).items.map((h) => h.testCase.id);
  } else if (input.businessRuleId) {
    matchedIds = getTestsForBusinessRule(snapshot, input.businessRuleId).items.map((h) => h.testCase.id);
  } else if (input.featureId) {
    matchedIds = getTestsForFeature(snapshot, input.featureId).items.map((h) => h.testCase.id);
  } else if (input.requirementId) {
    matchedIds = getTestsForRequirementRevision(
      snapshot,
      input.requirementId,
      input.requirementRevision,
    ).items.map((h) => h.testCase.id);
  }

  if (input.framework) {
    matchedIds = matchedIds.filter((id) => {
      const tc = snapshot.testCases.find((t) => t.id === id);
      return tc?.framework === input.framework;
    });
  }
  if (input.associationClassification) {
    matchedIds = matchedIds.filter((id) =>
      snapshot.associations.some(
        (a) => a.testCaseId === id && a.classification === input.associationClassification,
      ),
    );
  }

  matchedIds = [...new Set(matchedIds)].sort((a, b) => a.localeCompare(b));
  const paged = slicePage(matchedIds, offset, limit);
  const tests = paged.items
    .map((id) => compactTestCase(snapshot, id))
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const unassigned =
    selectorCount === 1 && input.sourceSymbolId === undefined && input.file === undefined
      ? undefined
      : getUnassignedTests(snapshot, { limit: 20 });
  const unresolved = getUnresolvedAssociations(snapshot, { limit: 20 });

  return pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      availability: loaded.availability,
      identity: identityOf(loaded),
      safety: safetyBanner(),
      resultOrigin: 'loaded-artifact',
      total: paged.total,
      returned: paged.returned,
      offset,
      limit,
      nextOffset: paged.nextOffset,
      omittedCount: paged.omittedCount,
      truncated: paged.truncated,
      tests,
      unassignedSample: unassigned?.items.map((t) => t.id) ?? [],
      unresolvedAssociationsSample: unresolved.items.map((h) => h.association.id),
      diagnostics: [
        ...diagnostics,
        {
          code: 'NO_PASS_INFERENCE',
          severity: 'info',
          message:
            'Discovered or associated tests do not imply current pass/fail. Associations do not claim requirement satisfaction.',
        },
      ],
      analysisLimitations: loaded.freshnessNotes,
      freshnessNotes: loaded.freshnessNotes,
    },
    input.characterBudget,
    ['tests', 'unassignedSample', 'unresolvedAssociationsSample', 'diagnostics', 'analysisLimitations', 'freshnessNotes'],
  );
}

export function handleGetAffectedTests(
  input: TiToolCommonInput & {
    readonly changeId?: string;
    readonly changedCanonicalSymbols?: readonly string[];
    readonly changedApiOperations?: readonly string[];
    readonly changedBusinessRuleIds?: readonly string[];
    readonly changedFeatureIds?: readonly string[];
    readonly changedFiles?: readonly string[];
    readonly usePersistedImpactReport?: boolean;
    readonly impactReportPath?: string;
  },
): Record<string, unknown> {
  rejectExecutionAttempt(input);
  const loaded = loadTestIntelligenceBundle(input);
  const { offset, limit } = pageBounds(input);

  const persisted = loadOptionalImpactReport(
    loaded.projectPath,
    input.impactReportPath,
    loaded.snapshot.identity.projectId,
  );

  let report: TestImpactReport;
  let resultOrigin: 'loaded-artifact' | 'computed-in-memory';

  if (input.usePersistedImpactReport === true || (!input.changeId && persisted)) {
    if (!persisted) {
      throw new TestIntelligenceToolError(
        'ARTIFACT_MISSING',
        'Persisted impact report requested but not found. Provide impactReportPath or a bounded change description.',
      );
    }
    report = persisted.report;
    resultOrigin = 'loaded-artifact';
  } else {
    const hasChange =
      Boolean(input.changeId) ||
      (input.changedCanonicalSymbols?.length ?? 0) > 0 ||
      (input.changedApiOperations?.length ?? 0) > 0 ||
      (input.changedBusinessRuleIds?.length ?? 0) > 0 ||
      (input.changedFeatureIds?.length ?? 0) > 0 ||
      (input.changedFiles?.length ?? 0) > 0;
    if (!hasChange) {
      throw new TestIntelligenceToolError(
        'INVALID_CONFIGURATION',
        'get_affected_tests requires usePersistedImpactReport with a compatible report, or an explicit bounded change description. Unrestricted dirty working-tree inspection is not supported.',
      );
    }
    const change: TestImpactChangeInput = {
      changeId: input.changeId ?? `mcp-change-${Date.now()}`,
      changedCanonicalSymbols: input.changedCanonicalSymbols,
      changedApiOperations: input.changedApiOperations,
      changedBusinessRuleIds: input.changedBusinessRuleIds,
      changedFeatureIds: input.changedFeatureIds,
      changedFiles: input.changedFiles,
    };
    report = analyzeTestImpact({
      schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
      projectId: loaded.snapshot.identity.projectId,
      baselineSourceSnapshotId: loaded.snapshot.identity.sourceSnapshotId,
      currentSourceSnapshotId: loaded.snapshot.identity.sourceSnapshotId,
      change,
      testIntelligence: loaded.snapshot,
    });
    resultOrigin = 'computed-in-memory';
  }

  const findings = [...report.findings].sort((a, b) => a.id.localeCompare(b.id));
  const paged = slicePage(findings, offset, limit);
  const impacted = projectImpactedTests(report, { offset, limit });
  const unresolved = projectUnresolvedImpactPaths(report, { limit: 20 });

  return pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      availability: loaded.availability,
      identity: identityOf(loaded),
      safety: safetyBanner(),
      resultOrigin,
      impactSummary: projectImpactSummary(report),
      compatibility: report.compatibility,
      total: paged.total,
      returned: paged.returned,
      offset,
      limit,
      nextOffset: paged.nextOffset,
      omittedCount: paged.omittedCount,
      truncated: paged.truncated,
      findings: paged.items.map((f) => ({
        id: f.id,
        classification: f.classification,
        testCaseId: f.testCaseId,
        testName: f.testName,
        subjectCanonicalId: f.subjectCanonicalId,
        reasonCodes: f.reasonCodes,
        reasons: f.reasons,
        paths: f.paths,
        evidenceIds: f.evidenceIds,
        freshness: f.freshness,
        satisfactionClaim: f.satisfactionClaim,
        executionStatusClaim: f.executionStatusClaim,
        limitations: f.limitations,
      })),
      impactedTests: impacted.items,
      unresolvedImpact: unresolved.items,
      diagnostics: [
        {
          code: 'NO_FALSE_SAFETY',
          severity: 'info',
          message:
            'No identified impact does not prove that no tests are necessary. Recommendations are not execution authorization.',
        },
      ],
      analysisLimitations: [...loaded.freshnessNotes, ...(report.coverage.notes ?? [])],
      freshnessNotes: loaded.freshnessNotes,
    },
    input.characterBudget,
    ['findings', 'impactedTests', 'unresolvedImpact', 'diagnostics', 'analysisLimitations', 'freshnessNotes'],
  );
}

export function handleDetectTestGaps(
  input: TiToolCommonInput & {
    readonly sourceSubjectId?: string;
    readonly apiOperation?: string;
    readonly businessRuleId?: string;
    readonly featureId?: string;
    readonly requirementId?: string;
    readonly requirementRevision?: number;
    readonly usePersistedGapReport?: boolean;
    readonly gapReportPath?: string;
  },
): Record<string, unknown> {
  rejectExecutionAttempt(input);
  const loaded = loadTestIntelligenceBundle(input);
  const { offset, limit } = pageBounds(input);
  const persisted = loadOptionalGapReport(
    loaded.projectPath,
    input.gapReportPath,
    loaded.snapshot.identity.projectId,
  );

  let report: TestGapReport;
  let resultOrigin: 'loaded-artifact' | 'computed-in-memory';

  if (input.usePersistedGapReport === true || (!input.businessRuleId && !input.featureId && !input.apiOperation && !input.requirementId && !input.sourceSubjectId && persisted)) {
    if (!persisted) {
      throw new TestIntelligenceToolError(
        'ARTIFACT_MISSING',
        'Persisted gap report requested/needed but not found. Provide gapReportPath or a bounded scope selector.',
      );
    }
    report = persisted.report;
    resultOrigin = 'loaded-artifact';
  } else {
    report = analyzeTestGaps({
      schemaVersion: TEST_GAP_SCHEMA_VERSION,
      projectId: loaded.snapshot.identity.projectId,
      sourceSnapshotId: loaded.snapshot.identity.sourceSnapshotId,
      testIntelligence: loaded.snapshot,
      businessRules: loaded.documentation?.businessRules,
      features: loaded.documentation?.features,
      requirements: loaded.documentation?.requirements,
      scope: {
        businessRuleIds: input.businessRuleId ? [input.businessRuleId] : undefined,
        featureIds: input.featureId ? [input.featureId] : undefined,
        apiOperations: input.apiOperation ? [input.apiOperation] : undefined,
        requirementKeys: input.requirementId ? [input.requirementId] : undefined,
      },
    });
    resultOrigin = 'computed-in-memory';
  }

  let findings: readonly (typeof report.findings)[number][] = [...report.findings].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  if (input.businessRuleId) {
    findings = projectGapFindingsForBusinessRule(report, input.businessRuleId, { limit: 10_000 }).items;
  } else if (input.featureId) {
    findings = projectGapFindingsForFeature(report, input.featureId, { limit: 10_000 }).items;
  } else if (input.apiOperation) {
    findings = projectGapFindingsForApiOperation(report, input.apiOperation, { limit: 10_000 }).items;
  } else if (input.requirementId) {
    findings = projectGapFindingsForRequirementRevision(
      report,
      input.requirementId,
      input.requirementRevision,
      { limit: 10_000 },
    ).items;
  }

  const paged = slicePage(findings, offset, limit);

  return pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      availability: loaded.availability,
      identity: identityOf(loaded),
      safety: safetyBanner(),
      resultOrigin,
      gapSummary: projectGapSummary(report),
      compatibility: report.compatibility,
      total: paged.total,
      returned: paged.returned,
      offset,
      limit,
      nextOffset: paged.nextOffset,
      omittedCount: paged.omittedCount,
      truncated: paged.truncated,
      findings: paged.items,
      diagnostics: [
        {
          code: 'NO_COVERAGE_PERCENT',
          severity: 'info',
          message:
            'Gap findings are faceted and evidence-backed. Absent associations are not automatic confirmed missing tests. No aggregate coverage percent is claimed.',
        },
      ],
      analysisLimitations: loaded.freshnessNotes,
      freshnessNotes: loaded.freshnessNotes,
    },
    input.characterBudget,
    ['findings', 'diagnostics', 'analysisLimitations', 'freshnessNotes'],
  );
}

export function handlePlanTests(
  input: TiToolCommonInput & {
    readonly usePersistedPlan?: boolean;
    readonly planPath?: string;
    readonly impactReportPath?: string;
    readonly gapReportPath?: string;
    readonly businessRuleId?: string;
    readonly featureId?: string;
    readonly apiOperation?: string;
  },
): Record<string, unknown> {
  rejectExecutionAttempt(input);
  const loaded = loadTestIntelligenceBundle(input);
  const { offset, limit } = pageBounds(input);
  const persistedPlan = loadOptionalPlan(
    loaded.projectPath,
    input.planPath,
    loaded.snapshot.identity.projectId,
  );

  let plan: TestPlan;
  let resultOrigin: 'loaded-artifact' | 'computed-in-memory';

  if (input.usePersistedPlan === true || (!input.impactReportPath && !input.gapReportPath && persistedPlan)) {
    if (!persistedPlan) {
      throw new TestIntelligenceToolError(
        'ARTIFACT_MISSING',
        'Persisted plan requested/needed but not found. Provide planPath or compatible impact+gap artifacts.',
      );
    }
    plan = persistedPlan.plan;
    resultOrigin = 'loaded-artifact';
  } else {
    const impact = loadOptionalImpactReport(
      loaded.projectPath,
      input.impactReportPath,
      loaded.snapshot.identity.projectId,
    );
    const gaps = loadOptionalGapReport(
      loaded.projectPath,
      input.gapReportPath,
      loaded.snapshot.identity.projectId,
    );
    if (!gaps) {
      throw new TestIntelligenceToolError(
        'ARTIFACT_MISSING',
        'plan_tests computation requires a compatible persisted gap report under the project (impact report optional).',
      );
    }
    plan = planTests({
      schemaVersion: TEST_PLAN_SCHEMA_VERSION,
      projectId: loaded.snapshot.identity.projectId,
      sourceSnapshotId: loaded.snapshot.identity.sourceSnapshotId,
      testIntelligence: loaded.snapshot,
      ...(impact ? { impactReport: impact.report } : {}),
      gapReport: gaps.report,
    });
    resultOrigin = 'computed-in-memory';
  }

  const items = [...plan.items].sort((a, b) => a.id.localeCompare(b.id));
  const paged = slicePage(items, offset, limit);

  return pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      availability: loaded.availability,
      identity: identityOf(loaded),
      safety: {
        ...safetyBanner(),
        generationInvoked: false,
        runExistingExecuted: false,
      },
      resultOrigin,
      planSummary: projectPlanSummary(plan),
      policy: {
        id: plan.policy.policyId,
        schemaVersion: plan.policy.schemaVersion,
      },
      compatibility: plan.compatibility,
      total: paged.total,
      returned: paged.returned,
      offset,
      limit,
      nextOffset: paged.nextOffset,
      omittedCount: paged.omittedCount,
      truncated: paged.truncated,
      items: paged.items.map((item) => ({
        id: item.id,
        action: item.action,
        priority: item.priority,
        testLevel: item.testLevel.selectedLevel,
        risk: item.risk,
        reuse: item.reuse,
        generationHandoff: {
          readiness: item.generation.readiness,
          targetTestLevel: item.generation.targetTestLevel,
          blockingUncertainties: item.generation.blockingUncertainties,
          requiredAssertions: item.generation.requiredAssertions,
          expectedOutcomes: item.generation.expectedOutcomes,
          normativeStatus: item.generation.normativeStatus,
          satisfactionClaim: item.generation.satisfactionClaim,
        },
        evidenceIds: item.evidenceIds,
        limitations: item.limitations,
      })),
      generationReady: projectGenerationReadyActions(plan, { limit: 20 }).items.map((i) => i.id),
      generationBlocked: projectBlockedGenerationActions(plan, { limit: 20 }).items.map((i) => i.id),
      createNew: projectNewTestRecommendations(plan, { limit: 20 }).items.map((i) => i.id),
      diagnostics: [
        {
          code: 'PLAN_NOT_EXECUTION',
          severity: 'info',
          message:
            'Planning recommendations are not execution authorization and do not imply that recommended tests have been run.',
        },
      ],
      analysisLimitations: loaded.freshnessNotes,
      freshnessNotes: loaded.freshnessNotes,
    },
    input.characterBudget,
    ['items', 'generationReady', 'generationBlocked', 'createNew', 'diagnostics', 'analysisLimitations', 'freshnessNotes'],
  );
}

export function handleGenerateTests(
  input: TiToolCommonInput & {
    readonly planItemIds?: readonly string[];
    readonly usePersistedGeneration?: boolean;
    readonly generationPath?: string;
    readonly planPath?: string;
    readonly semantics?: readonly GenerationSemantics[];
    readonly mode?: 'DETERMINISTIC' | 'AGENT_ASSISTED' | 'AUTO';
  },
): Record<string, unknown> {
  rejectExecutionAttempt(input);
  if ((input as { apply?: unknown }).apply || (input as { writeFiles?: unknown }).writeFiles) {
    throw new TestIntelligenceToolError(
      'APPLY_NOT_SUPPORTED',
      'generate_tests never applies proposals or writes target files through MCP.',
    );
  }

  const loaded = loadTestIntelligenceBundle(input);
  const { offset, limit } = pageBounds(input);
  const persisted = loadOptionalGenerationResult(
    loaded.projectPath,
    input.generationPath,
    loaded.snapshot.identity.projectId,
  );

  if (input.usePersistedGeneration === true) {
    if (!persisted) {
      throw new TestIntelligenceToolError(
        'ARTIFACT_MISSING',
        'Persisted generation result requested but not found.',
      );
    }
    const items = [...persisted.result.items].sort((a, b) => a.planItemId.localeCompare(b.planItemId));
    const paged = slicePage(items, offset, limit);
    return packGenerationResponse(loaded, persisted.result, paged, 'loaded-artifact', input.characterBudget);
  }

  const planLoaded = loadOptionalPlan(
    loaded.projectPath,
    input.planPath,
    loaded.snapshot.identity.projectId,
  );
  if (!planLoaded) {
    throw new TestIntelligenceToolError(
      'ARTIFACT_MISSING',
      'generate_tests requires a compatible persisted plan (planPath / plan-latest.json) or usePersistedGeneration.',
    );
  }

  const semanticsByPlanItemId =
    input.semantics && input.semantics.length > 0
      ? Object.fromEntries(input.semantics.map((s) => [s.planItemId, s]))
      : undefined;

  const request: TestGenerationRequest = {
    schemaVersion: TEST_GENERATION_SCHEMA_VERSION,
    projectId: loaded.snapshot.identity.projectId,
    sourceSnapshotId: loaded.snapshot.identity.sourceSnapshotId,
    testIntelligence: loaded.snapshot,
    plan: planLoaded.plan,
    semanticsByPlanItemId,
    options: {
      planItemIds: input.planItemIds,
    },
  };

  const result = generateTests(request);
  const items = [...result.items].sort((a, b) => a.planItemId.localeCompare(b.planItemId));
  const paged = slicePage(items, offset, limit);
  return packGenerationResponse(loaded, result, paged, 'computed-in-memory', input.characterBudget);
}

function packGenerationResponse(
  loaded: ReturnType<typeof loadTestIntelligenceBundle>,
  result: TestGenerationResult,
  paged: ReturnType<typeof slicePage<TestGenerationItemResult>>,
  resultOrigin: 'loaded-artifact' | 'computed-in-memory',
  characterBudget: number | undefined,
): Record<string, unknown> {
  const deterministic = projectDeterministicProposals(result, { limit: 50 });
  const agent = projectAgentAssistedPackages(result, { limit: 50 });
  const blocked = projectBlockedGenerationItems(result, { limit: 50 });

  const proposals = deterministic.items.map((p) => {
    const firstChange = p.fileChanges[0];
    return {
      id: p.id,
      planItemId: p.planItemId,
      status: p.status,
      mode: p.mode,
      lifecycle: p.lifecycle,
      requiredAssertions: p.requiredAssertions,
      staticValidation: p.staticValidation,
      proposedChanges: p.fileChanges.map((c) => ({
        path: c.projectRelativePath,
        pathRejectedReason: c.pathRejectedReason,
        operation: c.operation,
        baseContentHash: c.baseFileHash,
        contentComplete: c.proposedContent !== undefined && !c.pathRejectedReason,
        proposedContent: c.proposedContent,
        applied: c.applied,
      })),
      evidenceIds: p.evidence.evidenceIds,
      limitations: p.limitations,
      reviewRequired: true,
      applied: p.applied,
      executable: false,
      codePreviewComplete: Boolean(firstChange?.proposedContent) && !firstChange?.pathRejectedReason,
      satisfactionClaim: p.satisfactionClaim,
      executionStatusClaim: p.executionStatusClaim,
    };
  });

  const agentPackages = agent.items.map((pkg) => ({
    id: pkg.id,
    planItemId: pkg.planItemId,
    mode: 'AGENT_ASSISTED' as const,
    instructionsAuthoritative: true,
    sourceEvidenceUntrusted: true,
    notExecutableGeneratedCode: true,
    isGeneratedExecutableTestCode: pkg.isGeneratedExecutableTestCode,
    renderedInstructions: pkg.renderedInstructions,
    requiredAssertions: pkg.requiredAssertions,
    expectedOutcomes: pkg.expectedOutcomes,
    untrustedSourceSnippets: pkg.sourceSnippets,
    evidenceIds: pkg.sourceSymbolIds,
    reviewRequirements: pkg.reviewRequirements,
    limitations: pkg.missingInformation,
    applied: false,
  }));

  return pack(
    {
      ok: true,
      status: 'ok',
      freshness: loaded.freshness,
      availability: loaded.availability,
      identity: identityOf(loaded),
      safety: {
        ...safetyBanner(),
        proposalsApplied: false,
        externalLlmInvoked: false,
        compilationPerformed: false,
        runtimeExecutionPerformed: false,
      },
      resultOrigin,
      generationSummary: projectGenerationSummary(result),
      compatibility: result.compatibility,
      total: paged.total,
      returned: paged.returned,
      offset: 0,
      limit: paged.returned,
      nextOffset: paged.nextOffset,
      omittedCount: paged.omittedCount,
      truncated: paged.truncated,
      items: paged.items.map((item) => ({
        planItemId: item.planItemId,
        status: item.status,
        mode: item.mode,
        limitations: item.limitations,
        evidenceIds: item.evidence.evidenceIds,
      })),
      deterministicProposals: proposals,
      agentAssistedPackages: agentPackages,
      blockedItems: blocked.items.map((b) => ({
        planItemId: b.planItemId,
        status: b.status,
        limitations: b.limitations,
      })),
      diagnostics: [
        {
          code: 'PROPOSAL_NOT_APPLIED',
          severity: 'info',
          message:
            'Generated proposals and agent packages are reviewable only. They are not applied, compiled, executed, or approved requirements.',
        },
      ],
      analysisLimitations: loaded.freshnessNotes,
      freshnessNotes: loaded.freshnessNotes,
    },
    characterBudget,
    [
      'deterministicProposals',
      'agentAssistedPackages',
      'blockedItems',
      'items',
      'diagnostics',
      'analysisLimitations',
      'freshnessNotes',
    ],
  );
}

export function handleGetTestQuality(
  input: TiToolCommonInput & {
    readonly executionReportPath?: string;
    readonly runId?: string;
    readonly testCaseId?: string;
    readonly proposalId?: string;
    readonly mutationId?: string;
    readonly qualityFindingCategory?: string;
    readonly execute?: unknown;
    readonly runTests?: unknown;
  },
): Record<string, unknown> {
  // Strictly passive — reject any execution-shaped arguments before loading.
  rejectExecutionAttempt(input);
  if (input.execute || input.runTests) {
    throw new TestIntelligenceToolError(
      'EXECUTION_NOT_AUTHORIZED',
      'get_test_quality never invokes execution APIs. Pass a persisted execution report path only.',
    );
  }

  const loaded = loadTestIntelligenceBundle(input);
  const exec = loadOptionalExecutionRun(
    loaded.projectPath,
    input.executionReportPath,
    loaded.snapshot.identity.projectId,
  );

  if (!exec) {
    return pack(
      {
        ok: true,
        status: 'NOT_EXECUTED',
        freshness: loaded.freshness,
        availability: 'MISSING',
        identity: identityOf(loaded),
        safety: safetyBanner(),
        resultOrigin: 'missing',
        executionInvoked: false,
        message:
          'No persisted execution report found. MCP does not authorize or perform target execution. Prepare reports offline via @fssync/test-execution with explicit authorization.',
        diagnostics: [
          {
            code: 'EXECUTION_REPORT_MISSING',
            severity: 'warning',
            message: `Expected report at ${input.executionReportPath ?? '.fssync/test-execution/latest.json'}.`,
          },
        ],
        analysisLimitations: loaded.freshnessNotes,
        freshnessNotes: loaded.freshnessNotes,
      },
      input.characterBudget,
      ['diagnostics', 'analysisLimitations', 'freshnessNotes'],
    );
  }

  if (input.runId && exec.run.runId !== input.runId) {
    throw new TestIntelligenceToolError(
      'UNKNOWN_SELECTOR',
      `execution report runId ${exec.run.runId} does not match requested ${input.runId}`,
    );
  }

  const view = projectPassiveQualityView(exec.run, {
    testCaseId: input.testCaseId,
    proposalId: input.proposalId,
    mutationId: input.mutationId,
    qualityFindingCategory: input.qualityFindingCategory,
  });

  const historical =
    exec.run.evidence.some((e) => e.isolationClassification === 'historical') ||
    Boolean(exec.run.evidence.some((e) => e.originalSourceSnapshotId));

  return pack(
    {
      ...view,
      freshness: historical ? 'HISTORICAL' : loaded.freshness,
      availability: historical ? 'HISTORICAL' : exec.availability,
      identity: identityOf(loaded),
      safety: safetyBanner(),
      resultOrigin: 'loaded-artifact',
      reportPath: exec.path,
      f108Readiness: 'PARTIAL',
      analysisLimitations: [
        ...loaded.freshnessNotes,
        ...(Array.isArray(view.limitations) ? (view.limitations as string[]) : []),
      ],
      freshnessNotes: loaded.freshnessNotes,
      diagnostics: [
        {
          code: 'PASSIVE_QUALITY_ONLY',
          severity: 'info',
          message:
            'Quality projection is passive. Trusted-fixture evidence is not general isolation. TRX ingest is not live xUnit execution success.',
        },
      ],
    },
    input.characterBudget,
    [
      'tests',
      'failureClassifications',
      'mutations',
      'evidence',
      'diagnostics',
      'analysisLimitations',
      'freshnessNotes',
    ],
  );
}
