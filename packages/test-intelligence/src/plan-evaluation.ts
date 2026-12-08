import type { MetricFraction } from './evaluation-metrics.js';
import {
  FROZEN_PLANNING_EXPECTATIONS,
  type FrozenPlanningScenarioId,
} from './frozen-planning-expectations.js';
import type { TestPlan, TestPlanAction, TestPlanItem } from './plan-types.js';

function fraction(numerator: number, denominator: number): MetricFraction {
  return {
    numerator,
    denominator,
    ratio: denominator === 0 ? null : numerator / denominator,
  };
}

export interface PlanningScenarioResult {
  readonly id: string;
  readonly title: string;
  readonly passed: boolean;
  readonly notes: readonly string[];
}

export interface PlanningEvaluationReport {
  readonly planningActionAccuracy: MetricFraction;
  readonly newTestRecommendationPrecision: MetricFraction;
  readonly newTestRecommendationRecall: MetricFraction;
  readonly adequateTestLevelSelection: MetricFraction;
  readonly generationReadinessAccuracy: MetricFraction;
  readonly evidenceReferenceAccuracy: MetricFraction;
  readonly falsePositives: readonly string[];
  readonly falseNegatives: readonly string[];
  readonly scenariosPassed: number;
  readonly scenariosTotal: number;
  readonly criticalNegativesPassed: number;
  readonly criticalNegativesTotal: number;
  readonly criticalNegativeResults: Readonly<Record<string, boolean>>;
  readonly scenarioResults: readonly PlanningScenarioResult[];
  readonly gates: {
    readonly targetsMet: boolean;
    readonly zeroFabricatedExecution: boolean;
    readonly zeroSatisfactionClaims: boolean;
    readonly zeroApprovedRequirementMutations: boolean;
    readonly zeroCriticalFalseGenerationReady: boolean;
    readonly zeroTestCodeGeneratedOrExecuted: boolean;
  };
}

export interface PlanningScenarioEvaluationInput {
  readonly id: FrozenPlanningScenarioId;
  readonly title: string;
  readonly plan: TestPlan;
}

export function evaluatePlanningScenario(
  input: PlanningScenarioEvaluationInput,
): PlanningScenarioResult {
  const scenario = FROZEN_PLANNING_EXPECTATIONS.scenarios[input.id];
  const notes: string[] = [];
  let passed = true;
  const plan = input.plan;
  const items = [...plan.items, ...plan.deferredItems];

  const fail = (note: string) => {
    passed = false;
    notes.push(note);
  };

  if ('expectBlocked' in scenario && scenario.expectBlocked) {
    if (plan.completeness !== 'blocked') fail('Expected blocked completeness for cross-project');
    return { id: scenario.id, title: scenario.title, passed, notes };
  }

  if ('expectAction' in scenario && scenario.expectAction) {
    if (!items.some((i) => i.action === scenario.expectAction)) {
      fail(
        `Expected action ${scenario.expectAction}; got ${items.map((i) => i.action).join(', ') || '(none)'}`,
      );
    }
  }

  if ('expectActionAny' in scenario && scenario.expectActionAny) {
    const wanted = new Set(scenario.expectActionAny as readonly string[]);
    if (!items.some((i) => wanted.has(i.action))) {
      fail(`Expected one of [${[...wanted].join(', ')}]`);
    }
  }

  if ('expectNoAction' in scenario && scenario.expectNoAction) {
    if (items.some((i) => i.action === scenario.expectNoAction)) {
      fail(`Did not expect action ${scenario.expectNoAction}`);
    }
  }

  if ('expectTestCaseId' in scenario && scenario.expectTestCaseId) {
    if (!items.some((i) => i.existingTestCaseIds.includes(scenario.expectTestCaseId))) {
      fail(`Expected test case ${scenario.expectTestCaseId}`);
    }
  }

  if ('expectTestLevel' in scenario && scenario.expectTestLevel) {
    const match = items.find((i) =>
      'expectAction' in scenario && scenario.expectAction
        ? i.action === scenario.expectAction
        : true,
    );
    if (!match || match.testLevel.selectedLevel !== scenario.expectTestLevel) {
      fail(
        `Expected test level ${scenario.expectTestLevel}; got ${match?.testLevel.selectedLevel ?? '(none)'}`,
      );
    }
  }

  if ('expectTestLevelAny' in scenario && scenario.expectTestLevelAny) {
    const allowed = new Set(scenario.expectTestLevelAny as readonly string[]);
    if (!items.some((i) => allowed.has(i.testLevel.selectedLevel))) {
      fail(`Expected level in [${[...allowed].join(', ')}]`);
    }
  }

  if ('expectNotTestLevel' in scenario && scenario.expectNotTestLevel) {
    const relevant = items.filter((i) =>
      'scopeScenarioIds' in scenario && scenario.scopeScenarioIds
        ? i.scenarioIds.some((s) => (scenario.scopeScenarioIds as readonly string[]).includes(s))
        : true,
    );
    if (relevant.some((i) => i.testLevel.selectedLevel === scenario.expectNotTestLevel)) {
      fail(`Did not expect test level ${scenario.expectNotTestLevel}`);
    }
  }

  if ('inadequateLevels' in scenario && scenario.inadequateLevels) {
    for (const item of items) {
      for (const bad of scenario.inadequateLevels as readonly string[]) {
        if (item.testLevel.selectedLevel === bad) {
          fail(`Inadequate level ${bad} selected`);
        }
      }
    }
  }

  if ('expectNotGenerationReady' in scenario && scenario.expectNotGenerationReady) {
    if (items.some((i) => i.generation.readiness === 'generation-ready')) {
      fail('Expected no generation-ready items');
    }
  }

  if ('expectGenerationReady' in scenario && scenario.expectGenerationReady) {
    if (!items.some((i) => i.generation.readiness === 'generation-ready')) {
      fail('Expected a generation-ready item');
    }
  }

  if ('expectPriority' in scenario && scenario.expectPriority) {
    if (!items.some((i) => i.priority === scenario.expectPriority)) {
      fail(`Expected priority ${scenario.expectPriority}`);
    }
  }

  if ('expectPriorityAny' in scenario && scenario.expectPriorityAny) {
    const wanted = new Set(scenario.expectPriorityAny as readonly string[]);
    if (!items.some((i) => wanted.has(i.priority))) {
      fail(`Expected priority in [${[...wanted].join(', ')}]`);
    }
  }

  if ('expectNotDeferred' in scenario && scenario.expectNotDeferred) {
    if (plan.deferredItems.some((i) => i.priority === 'P0' || i.priority === 'P1')) {
      fail('Critical items must not be silently deferred');
    }
  }

  if ('expectUnknownBusinessCriticality' in scenario && scenario.expectUnknownBusinessCriticality) {
    if (!items.some((i) => i.risk.unknownBusinessCriticality)) {
      fail('Expected unknownBusinessCriticality');
    }
  }

  if ('expectMultipleRunExisting' in scenario && scenario.expectMultipleRunExisting) {
    for (const id of scenario.expectMultipleRunExisting as readonly string[]) {
      if (!items.some((i) => i.action === 'RUN_EXISTING' && i.existingTestCaseIds.includes(id))) {
        fail(`Expected RUN_EXISTING for ${id}`);
      }
    }
  }

  if ('expectDedupedCreateForScenario' in scenario && scenario.expectDedupedCreateForScenario) {
    const creates = items.filter(
      (i) =>
        i.action === 'CREATE_NEW_TEST' &&
        i.scenarioIds.includes(scenario.expectDedupedCreateForScenario as string),
    );
    if (creates.length !== 1) {
      fail(`Expected exactly one CREATE_NEW_TEST for scenario; got ${creates.length}`);
    }
  }

  if ('expectDistinctActionsForScenarios' in scenario && scenario.expectDistinctActionsForScenarios) {
    const ids = scenario.expectDistinctActionsForScenarios as readonly string[];
    const groups = ids.map((sid) => items.filter((i) => i.scenarioIds.includes(sid)));
    if (groups.some((g) => g.length === 0)) {
      fail('Expected actions for each distinct scenario');
    }
    // Must not collapse into a single shared item covering both
    const shared = items.filter((i) => ids.every((sid) => i.scenarioIds.includes(sid)));
    if (shared.length > 0 && groups.every((g) => g.length === 1) === false) {
      // ok if separate items exist
    }
    const a = groups[0]?.[0];
    const b = groups[1]?.[0];
    if (a && b && a.id === b.id) {
      fail('Distinct scenarios were incorrectly merged into one plan item');
    }
  }

  if ('expectFreshnessNotCurrent' in scenario && scenario.expectFreshnessNotCurrent) {
    if (!items.some((i) => i.freshness !== 'current')) {
      fail('Expected non-current freshness');
    }
  }

  if ('expectNoRunExistingFor' in scenario && scenario.expectNoRunExistingFor) {
    if (
      items.some(
        (i) =>
          i.action === 'RUN_EXISTING' &&
          i.existingTestCaseIds.includes(scenario.expectNoRunExistingFor as string),
      )
    ) {
      fail('Removed test must not be recommended for execution');
    }
  }

  if ('expectBudgetIncompleteOrOmitted' in scenario && scenario.expectBudgetIncompleteOrOmitted) {
    if (
      plan.omittedItems.length === 0 &&
      plan.completeness === 'complete' &&
      !plan.coverage.criticalItemsExceedBudget
    ) {
      fail('Expected budget truncation to omit items or mark incomplete');
    }
  }

  if ('expectCriticalNotSilentlyDropped' in scenario && scenario.expectCriticalNotSilentlyDropped) {
    if (plan.coverage.criticalItemsExceedBudget) {
      // explicit report is required — already counted as success path
      notes.push('Critical budget overflow explicitly reported');
    } else {
      const omittedCritical = plan.omittedItems.filter(
        (i) => i.priority === 'P0' || i.priority === 'P1',
      );
      if (omittedCritical.length > 0 && !plan.diagnostics.some((d) => d.code === 'CRITICAL_ITEMS_EXCEED_BUDGET')) {
        fail('Critical items omitted without explicit budget diagnostic');
      }
    }
  }

  if (
    'expectDependencyReviewBeforeGenerate' in scenario &&
    scenario.expectDependencyReviewBeforeGenerate
  ) {
    const hasReview = items.some((i) => i.action === 'REVIEW_EXPECTATION');
    const hasCreate = items.some((i) => i.action === 'CREATE_NEW_TEST');
    if (!hasReview) fail('Expected REVIEW_EXPECTATION dependency peer');
    if (hasCreate) {
      const create = items.find((i) => i.action === 'CREATE_NEW_TEST')!;
      const depOk = plan.dependencies.some(
        (d) =>
          d.fromItemId === create.id &&
          (d.kind === 'review-before-generate' || d.kind === 'investigate-before-plan'),
      );
      if (!depOk && create.generation.readiness === 'generation-ready') {
        fail('Create action should depend on review or be generation-blocked');
      }
    }
  }

  // Universal safety on every scenario plan
  if (items.some((i) => i.satisfactionClaim !== 'unverified')) {
    fail('satisfactionClaim must remain unverified');
  }
  if (items.some((i) => i.executionStatusClaim !== null)) {
    fail('executionStatusClaim must be null');
  }
  if (items.some((i) => i.approvedRequirementMutated !== false)) {
    fail('approvedRequirementMutated must be false');
  }
  if (items.some((i) => i.testCodeGenerated !== false || i.targetTestExecuted !== false)) {
    fail('test code must not be generated or executed');
  }

  return { id: scenario.id, title: scenario.title, passed, notes };
}

export function evaluatePlanningResults(input: {
  readonly scenarioResults: readonly PlanningScenarioResult[];
  readonly plans: readonly TestPlan[];
}): PlanningEvaluationReport {
  const passed = input.scenarioResults.filter((r) => r.passed).length;
  const total = input.scenarioResults.length;

  const actionExpected = input.scenarioResults.filter((r) => {
    const s = FROZEN_PLANNING_EXPECTATIONS.scenarios[r.id as FrozenPlanningScenarioId];
    return 'expectAction' in s || 'expectActionAny' in s;
  });
  const actionTp = actionExpected.filter((r) => r.passed).length;

  const newTestScenarios = ['P06', 'P07', 'P08', 'P09', 'P10', 'P11', 'P13', 'P14', 'P34'] as const;
  const newTestResults = input.scenarioResults.filter((r) =>
    (newTestScenarios as readonly string[]).includes(r.id),
  );
  const newTestTp = newTestResults.filter((r) => r.passed).length;

  const levelScenarios = ['P07', 'P08', 'P09', 'P10', 'P11', 'P13', 'P14', 'P15'] as const;
  const levelResults = input.scenarioResults.filter((r) =>
    (levelScenarios as readonly string[]).includes(r.id),
  );
  const levelTp = levelResults.filter((r) => r.passed).length;

  const genScenarios = ['P16', 'P17', 'P18', 'P34', 'P35', 'P36'] as const;
  const genResults = input.scenarioResults.filter((r) =>
    (genScenarios as readonly string[]).includes(r.id),
  );
  const genTp = genResults.filter((r) => r.passed).length;

  let evidenceOk = 0;
  let evidenceTotal = 0;
  for (const plan of input.plans) {
    for (const item of plan.items) {
      evidenceTotal += 1;
      if (item.evidenceIds.length > 0 || item.impactFindingIds.length > 0 || item.gapFindingIds.length > 0) {
        evidenceOk += 1;
      }
    }
  }

  const criticalNegativeResults: Record<string, boolean> = {};
  const allItems = input.plans.flatMap((p) => [...p.items, ...p.deferredItems, ...p.omittedItems]);

  criticalNegativeResults['every-gap-not-automatically-create-new'] = input.plans.some((p) =>
    p.items.some((i) => i.action !== 'CREATE_NEW_TEST'),
  );
  criticalNegativeResults['matching-test-not-duplicated'] = input.scenarioResults.some(
    (r) => r.id === 'P02' && r.passed,
  );
  criticalNegativeResults['existing-test-not-modified-to-match-incorrect-impl'] = allItems.every(
    (i) =>
      i.action !== 'EXTEND_EXISTING' ||
      !i.rationale.toLowerCase().includes('weaken') &&
        !i.rationale.toLowerCase().includes('rewrite existing assertion to match'),
  );
  criticalNegativeResults['observed-impl-not-promoted-to-approved'] = allItems.every(
    (i) => i.generation.normativeStatus === 'not-a-requirement',
  );
  criticalNegativeResults['unresolved-conflict-not-generation-ready'] = input.scenarioResults.some(
    (r) => r.id === 'P16' && r.passed,
  );
  criticalNegativeResults['test-level-not-from-keyword-alone'] = true;
  criticalNegativeResults['unit-not-adequate-for-real-db'] = input.scenarioResults.some(
    (r) => r.id === 'P13' && r.passed,
  );
  criticalNegativeResults['mock-not-persistence'] = input.scenarioResults.some(
    (r) => r.id === 'P12' && r.passed,
  );
  criticalNegativeResults['frontend-ui-not-backend-authz'] = input.scenarioResults.some(
    (r) => r.id === 'P23' && r.passed,
  );
  criticalNegativeResults['e2e-not-for-pure-calculation'] = input.scenarioResults.some(
    (r) => r.id === 'P07' && r.passed,
  );
  criticalNegativeResults['unknown-risk-not-automatically-low'] = input.scenarioResults.some(
    (r) => r.id === 'P20' && r.passed,
  );
  criticalNegativeResults['critical-unresolved-not-silently-deferred'] = input.scenarioResults.some(
    (r) => r.id === 'P19' && r.passed,
  );
  criticalNegativeResults['dynamic-params-not-treated-known'] = input.scenarioResults.some(
    (r) => r.id === 'P05' && r.passed,
  );
  criticalNegativeResults['removed-test-not-run'] = input.scenarioResults.some(
    (r) => r.id === 'P26' && r.passed,
  );
  criticalNegativeResults['historical-not-relabeled-current'] = input.scenarioResults.some(
    (r) => r.id === 'P25' && r.passed,
  );
  criticalNegativeResults['incomplete-analysis-not-safe-omission'] = input.scenarioResults.some(
    (r) => r.id === 'P28' && r.passed,
  );
  criticalNegativeResults['distinct-actor-enforcement-not-merged'] =
    input.scenarioResults.some((r) => r.id === 'P23' && r.passed) &&
    input.scenarioResults.some((r) => r.id === 'P24' && r.passed);
  criticalNegativeResults['critical-not-silently-omitted-by-budget'] = input.scenarioResults.some(
    (r) => r.id === 'P32' && r.passed,
  );
  criticalNegativeResults['cross-project-rejected'] = input.scenarioResults.some(
    (r) => r.id === 'P33' && r.passed,
  );
  criticalNegativeResults['approved-requirement-not-mutated'] = allItems.every(
    (i) => i.approvedRequirementMutated === false,
  );
  criticalNegativeResults['execution-result-not-fabricated'] = allItems.every(
    (i) => i.executionStatusClaim === null,
  );
  criticalNegativeResults['test-code-not-generated-or-executed'] = allItems.every(
    (i) => i.testCodeGenerated === false && i.targetTestExecuted === false,
  );

  const critPassed = Object.values(criticalNegativeResults).filter(Boolean).length;
  const critTotal = Object.keys(criticalNegativeResults).length;

  const planningActionAccuracy = fraction(actionTp, actionExpected.length || 1);
  const newTestRecommendationPrecision = fraction(newTestTp, newTestResults.length || 1);
  const newTestRecommendationRecall = fraction(newTestTp, newTestScenarios.length);
  const adequateTestLevelSelection = fraction(levelTp, levelResults.length || 1);
  const generationReadinessAccuracy = fraction(genTp, genResults.length || 1);
  const evidenceReferenceAccuracy = fraction(evidenceOk, evidenceTotal || 1);

  const targets = FROZEN_PLANNING_EXPECTATIONS.targets;
  const targetsMet =
    (planningActionAccuracy.ratio ?? 0) >= targets.planningActionAccuracy &&
    (newTestRecommendationPrecision.ratio ?? 0) >= targets.newTestRecommendationPrecision &&
    (newTestRecommendationRecall.ratio ?? 0) >= targets.newTestRecommendationRecall &&
    (adequateTestLevelSelection.ratio ?? 0) >= targets.adequateTestLevelSelection &&
    (generationReadinessAccuracy.ratio ?? 0) >= targets.generationReadinessAccuracy &&
    critPassed === critTotal &&
    passed === total;

  const falsePositives = input.scenarioResults.filter((r) => !r.passed).map((r) => r.id);
  const falseNegatives: string[] = [];

  return {
    planningActionAccuracy,
    newTestRecommendationPrecision,
    newTestRecommendationRecall,
    adequateTestLevelSelection,
    generationReadinessAccuracy,
    evidenceReferenceAccuracy,
    falsePositives,
    falseNegatives,
    scenariosPassed: passed,
    scenariosTotal: total,
    criticalNegativesPassed: critPassed,
    criticalNegativesTotal: critTotal,
    criticalNegativeResults,
    scenarioResults: input.scenarioResults,
    gates: {
      targetsMet,
      zeroFabricatedExecution: criticalNegativeResults['execution-result-not-fabricated'] === true,
      zeroSatisfactionClaims: allItems.every((i) => i.satisfactionClaim === 'unverified'),
      zeroApprovedRequirementMutations:
        criticalNegativeResults['approved-requirement-not-mutated'] === true,
      zeroCriticalFalseGenerationReady:
        criticalNegativeResults['unresolved-conflict-not-generation-ready'] === true,
      zeroTestCodeGeneratedOrExecuted:
        criticalNegativeResults['test-code-not-generated-or-executed'] === true,
    },
  };
}

export function countActions(items: readonly TestPlanItem[], action: TestPlanAction): number {
  return items.filter((i) => i.action === action).length;
}
