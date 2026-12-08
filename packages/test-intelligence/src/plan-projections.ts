import type {
  BoundedPlanProjection,
  TestPlan,
  TestPlanItem,
  TestPlanSummary,
  TestPlanAction,
  TestPlanPriority,
  TestLevelRecommendation,
} from './plan-types.js';
import type { TestLevel } from './types.js';

export interface PlanProjectionBounds {
  readonly limit?: number;
  readonly offset?: number;
}

function applyBounds<T>(
  items: readonly T[],
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<T> {
  const offset = Math.max(0, bounds?.offset ?? 0);
  const limit = bounds?.limit;
  const sliced =
    limit === undefined ? items.slice(offset) : items.slice(offset, offset + Math.max(0, limit));
  const omittedCount = Math.max(0, items.length - offset - sliced.length);
  return {
    items: sliced,
    totalCount: items.length,
    omittedCount,
    nextOffset: omittedCount > 0 ? offset + sliced.length : null,
    snapshotIdentity: {
      projectId: plan.projectId,
      sourceSnapshotId: plan.sourceSnapshotId,
      testIntelligenceSourceSnapshotId: plan.testIntelligenceSnapshotId,
    },
    completeness: plan.completeness,
  };
}

export function projectPlanSummary(plan: TestPlan): TestPlanSummary {
  return plan.summary;
}

export function projectActionsByPriority(
  plan: TestPlan,
  priority: TestPlanPriority,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds(
    plan.items.filter((i) => i.priority === priority),
    plan,
    bounds,
  );
}

export function projectActionsByTestLevel(
  plan: TestPlan,
  level: TestLevel,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds(
    plan.items.filter((i) => i.testLevel.selectedLevel === level),
    plan,
    bounds,
  );
}

export function projectActionsByType(
  plan: TestPlan,
  action: TestPlanAction,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds(
    plan.items.filter((i) => i.action === action),
    plan,
    bounds,
  );
}

export function projectExistingTestExecutionRecommendations(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return projectActionsByType(plan, 'RUN_EXISTING', bounds);
}

export function projectExtensionRecommendations(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return projectActionsByType(plan, 'EXTEND_EXISTING', bounds);
}

export function projectParameterizedCaseRecommendations(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return projectActionsByType(plan, 'ADD_PARAMETER_CASE', bounds);
}

export function projectNewTestRecommendations(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return projectActionsByType(plan, 'CREATE_NEW_TEST', bounds);
}

export function projectExpectationReviewActions(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return projectActionsByType(plan, 'REVIEW_EXPECTATION', bounds);
}

export function projectInvestigationActions(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return projectActionsByType(plan, 'INVESTIGATE', bounds);
}

export function projectGenerationReadyActions(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds(
    plan.items.filter((i) => i.generation.readiness === 'generation-ready'),
    plan,
    bounds,
  );
}

export function projectBlockedGenerationActions(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds(
    plan.items.filter((i) => i.generation.readiness === 'generation-blocked'),
    plan,
    bounds,
  );
}

export function projectDeferredAndOmittedActions(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds([...plan.deferredItems, ...plan.omittedItems], plan, bounds);
}

export function projectActionsForBusinessRule(
  plan: TestPlan,
  businessRuleId: string,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds(
    plan.items.filter((i) => i.relatedBusinessRuleIds.includes(businessRuleId)),
    plan,
    bounds,
  );
}

export function projectActionsForFeature(
  plan: TestPlan,
  featureId: string,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds(
    plan.items.filter((i) => i.relatedFeatureIds.includes(featureId)),
    plan,
    bounds,
  );
}

export function projectActionsForApiOperation(
  plan: TestPlan,
  apiOperation: string,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds(
    plan.items.filter((i) => i.relatedApiOperations.includes(apiOperation)),
    plan,
    bounds,
  );
}

export function projectActionsForRequirementRevision(
  plan: TestPlan,
  requirementId: string,
  revision?: number,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<TestPlanItem> {
  return applyBounds(
    plan.items.filter(
      (i) =>
        i.relatedRequirementIds.includes(requirementId) &&
        (revision === undefined || i.relatedRequirementRevision === revision),
    ),
    plan,
    bounds,
  );
}

export function projectTestLevelRecommendations(
  plan: TestPlan,
  bounds?: PlanProjectionBounds,
): BoundedPlanProjection<{ itemId: string; recommendation: TestLevelRecommendation }> {
  return applyBounds(
    plan.items.map((i) => ({ itemId: i.id, recommendation: i.testLevel })),
    plan,
    bounds,
  );
}
