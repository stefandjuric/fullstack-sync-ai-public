import { z } from 'zod';
import { TEST_LEVELS } from './types.js';
import {
  TEST_PLAN_POLICY_SCHEMA_VERSION,
  type TestPlanPolicy,
} from './plan-types.js';

const policySchema = z.object({
  schemaVersion: z.literal(TEST_PLAN_POLICY_SCHEMA_VERSION),
  policyId: z.string().min(1),
  policyKind: z.enum(['default-conservative', 'caller-defined']),
  criticalRequirementIds: z.array(z.string()),
  criticalFeatureIds: z.array(z.string()),
  criticalBusinessRuleIds: z.array(z.string()),
  preferredTestLevels: z.array(z.enum(TEST_LEVELS)),
  supportedFrameworks: z.array(z.string()),
  existingTestConventions: z
    .object({
      preferredUnitDirs: z.array(z.string()).optional(),
      preferredComponentDirs: z.array(z.string()).optional(),
      preferredIntegrationDirs: z.array(z.string()).optional(),
      preferredContractDirs: z.array(z.string()).optional(),
      preferredE2EDirs: z.array(z.string()).optional(),
      notes: z.array(z.string()).optional(),
    })
    .optional(),
  maxPlanItems: z.number().int().positive().optional(),
  maxCandidateActions: z.number().int().positive().optional(),
  maxEvidencePerItem: z.number().int().positive().optional(),
  executionConstraints: z.array(z.string()).optional(),
  infrastructureConstraints: z.array(z.string()).optional(),
  notes: z.array(z.string()).optional(),
});

/**
 * Conservative default planning policy.
 * Does not hardcode product-specific business priorities.
 */
export function defaultTestPlanPolicy(): TestPlanPolicy {
  return {
    schemaVersion: TEST_PLAN_POLICY_SCHEMA_VERSION,
    policyId: 'default-conservative',
    policyKind: 'default-conservative',
    criticalRequirementIds: [],
    criticalFeatureIds: [],
    criticalBusinessRuleIds: [],
    preferredTestLevels: ['UNIT', 'COMPONENT', 'CONTRACT', 'INTEGRATION', 'END_TO_END'],
    supportedFrameworks: [],
    maxPlanItems: 200,
    maxCandidateActions: 500,
    maxEvidencePerItem: 12,
    notes: [
      'Default policy uses evidence-backed heuristics only.',
      'Caller-defined critical ids override default criticality when supplied.',
      'Unknown business criticality remains explicit.',
    ],
  };
}

export function validateTestPlanPolicy(input: unknown): TestPlanPolicy {
  const parsed = policySchema.parse(input);
  return parsed;
}

export function mergeTestPlanPolicy(
  override?: Partial<TestPlanPolicy> | TestPlanPolicy,
): TestPlanPolicy {
  const base = defaultTestPlanPolicy();
  if (!override) return base;
  const merged: TestPlanPolicy = {
    ...base,
    ...override,
    schemaVersion: TEST_PLAN_POLICY_SCHEMA_VERSION,
    criticalRequirementIds: override.criticalRequirementIds ?? base.criticalRequirementIds,
    criticalFeatureIds: override.criticalFeatureIds ?? base.criticalFeatureIds,
    criticalBusinessRuleIds: override.criticalBusinessRuleIds ?? base.criticalBusinessRuleIds,
    preferredTestLevels: override.preferredTestLevels ?? base.preferredTestLevels,
    supportedFrameworks: override.supportedFrameworks ?? base.supportedFrameworks,
    existingTestConventions:
      override.existingTestConventions ?? base.existingTestConventions,
    executionConstraints: override.executionConstraints ?? base.executionConstraints,
    infrastructureConstraints:
      override.infrastructureConstraints ?? base.infrastructureConstraints,
    notes: [...(base.notes ?? []), ...(override.notes ?? [])],
  };
  return validateTestPlanPolicy(merged);
}
