import { describe, expect, it } from 'vitest';
import {
  evaluatePlanningResults,
  evaluatePlanningScenario,
  type PlanningScenarioResult,
} from './plan-evaluation.js';
import {
  FROZEN_PLANNING_EXPECTATIONS,
  type FrozenPlanningScenarioId,
} from './frozen-planning-expectations.js';
import { planTests } from './plan.js';
import {
  buildPlanningEvaluationFixture,
  PLAN_DOCS_SNAPSHOT_ID,
  PLAN_PROJECT_ID,
  PLAN_SOURCE_SNAPSHOT_ID,
} from './plan-fixture.js';
import {
  projectActionsByPriority,
  projectGenerationReadyActions,
  projectPlanSummary,
} from './plan-projections.js';
import { defaultTestPlanPolicy, mergeTestPlanPolicy } from './plan-policy.js';
import type { TestPlan, TestPlanRequest } from './plan-types.js';
import { TEST_PLAN_SCHEMA_VERSION } from './plan-types.js';

function baseRequest(overrides?: Partial<TestPlanRequest>): TestPlanRequest {
  const fixture = buildPlanningEvaluationFixture();
  return {
    schemaVersion: TEST_PLAN_SCHEMA_VERSION,
    projectId: PLAN_PROJECT_ID,
    sourceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
    testIntelligence: fixture.snapshot,
    gapReport: fixture.gapReport,
    impactReport: fixture.impactReport,
    documentationSnapshotId: PLAN_DOCS_SNAPSHOT_ID,
    documentationEvidence: fixture.evidence,
    options: { includeExecutionMetrics: true },
    ...overrides,
  };
}

function runScenario(id: FrozenPlanningScenarioId): { plan: TestPlan; result: PlanningScenarioResult } {
  const expectation = FROZEN_PLANNING_EXPECTATIONS.scenarios[id];
  let request = baseRequest();

  if ('scopeScenarioIds' in expectation && expectation.scopeScenarioIds) {
    request = {
      ...request,
      scope: { scenarioIds: [...expectation.scopeScenarioIds] },
    };
  }

  if ('policyCriticalRequirementIds' in expectation && expectation.policyCriticalRequirementIds) {
    request = {
      ...request,
      policy: mergeTestPlanPolicy({
        policyKind: 'caller-defined',
        policyId: `policy:${id}`,
        criticalRequirementIds: [...expectation.policyCriticalRequirementIds],
      }),
    };
  }

  if ('incompleteTestDiscovery' in expectation && expectation.incompleteTestDiscovery) {
    request = { ...request, incompleteTestDiscovery: true };
  }

  if ('crossProject' in expectation && expectation.crossProject) {
    request = { ...request, projectId: 'other-project' };
  }

  if ('maxPlanItems' in expectation && expectation.maxPlanItems) {
    request = {
      ...request,
      options: { ...request.options, maxPlanItems: expectation.maxPlanItems },
      policy: mergeTestPlanPolicy({
        ...(request.policy ?? defaultTestPlanPolicy()),
        maxPlanItems: expectation.maxPlanItems,
        // Force many critical items via policy so budget pressure is real
        criticalRequirementIds: ['req:independent', 'req:critical-authz', 'req:status-policy'],
        criticalFeatureIds: ['feat:critical', 'feat:workflow'],
        criticalBusinessRuleIds: [
          'rule:independent-business',
          'rule:title-min-length',
          'rule:admin-critical',
          'rule:orphan-editorial-guard',
          'rule:misc',
        ],
      }),
    };
  }

  const plan = planTests(request);
  const result = evaluatePlanningScenario({
    id,
    title: expectation.title,
    plan,
  });
  return { plan, result };
}

describe('F10.6 evidence-backed risk-based test planning', () => {
  const plans: TestPlan[] = [];
  const scenarioResults: PlanningScenarioResult[] = [];

  for (const id of Object.keys(FROZEN_PLANNING_EXPECTATIONS.scenarios) as FrozenPlanningScenarioId[]) {
    it(`${id}: ${FROZEN_PLANNING_EXPECTATIONS.scenarios[id].title}`, () => {
      const { plan, result } = runScenario(id);
      plans.push(plan);
      scenarioResults.push(result);
      expect(result.passed, result.notes.join('; ')).toBe(true);
      expect(plan.schemaVersion).toBe(TEST_PLAN_SCHEMA_VERSION);
      expect(plan.items.every((i) => i.satisfactionClaim === 'unverified')).toBe(true);
      expect(plan.items.every((i) => i.executionStatusClaim === null)).toBe(true);
      expect(plan.items.every((i) => i.testCodeGenerated === false)).toBe(true);
      expect(plan.items.every((i) => i.targetTestExecuted === false)).toBe(true);
      expect(plan.items.every((i) => i.approvedRequirementMutated === false)).toBe(true);
    });
  }

  it('aggregate evaluation meets synthetic targets and critical negatives', () => {
    const freshPlans: TestPlan[] = [];
    const freshResults: PlanningScenarioResult[] = [];
    for (const id of Object.keys(FROZEN_PLANNING_EXPECTATIONS.scenarios) as FrozenPlanningScenarioId[]) {
      const { plan, result } = runScenario(id);
      freshPlans.push(plan);
      freshResults.push(result);
    }
    const report = evaluatePlanningResults({
      scenarioResults: freshResults,
      plans: freshPlans,
    });
    expect(report.scenariosPassed).toBe(report.scenariosTotal);
    expect(report.criticalNegativesPassed).toBe(report.criticalNegativesTotal);
    expect(report.gates.targetsMet).toBe(true);
    expect(report.gates.zeroFabricatedExecution).toBe(true);
    expect(report.gates.zeroSatisfactionClaims).toBe(true);
    expect(report.gates.zeroApprovedRequirementMutations).toBe(true);
    expect(report.gates.zeroCriticalFalseGenerationReady).toBe(true);
    expect(report.gates.zeroTestCodeGeneratedOrExecuted).toBe(true);
  });

  it('projections and default policy are deterministic', () => {
    const plan = planTests(baseRequest());
    const summary = projectPlanSummary(plan);
    expect(summary.projectId).toBe(PLAN_PROJECT_ID);
    const p0 = projectActionsByPriority(plan, 'P0');
    expect(p0.totalCount).toBeGreaterThanOrEqual(0);
    const ready = projectGenerationReadyActions(plan);
    expect(ready.items.every((i) => i.generation.readiness === 'generation-ready')).toBe(true);
    const again = planTests(baseRequest());
    expect(JSON.stringify(plan.items.map((i) => i.id))).toBe(
      JSON.stringify(again.items.map((i) => i.id)),
    );
    expect(defaultTestPlanPolicy().policyKind).toBe('default-conservative');
  });

  it('does not invent suite execution commands or mutate requirements', () => {
    const plan = planTests(baseRequest());
    const serialized = JSON.stringify(plan);
    expect(serialized).not.toMatch(/npm test|dotnet test|vitest run --/);
    expect(plan.items.every((i) => i.generation.satisfactionClaim === 'unverified')).toBe(true);
  });
});
