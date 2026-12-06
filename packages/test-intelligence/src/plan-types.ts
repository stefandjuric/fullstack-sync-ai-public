import type { EvidenceReference } from '@fssync/docs';
import type { TestGapReport } from './gap-types.js';
import type { TestImpactReport } from './impact-types.js';
import type {
  ConfidenceLevel,
  TestIntelligenceSnapshot,
  TestLevel,
  TestRiskDimension,
} from './types.js';

/** F10.6 Risk-based Test Planning contract schema (TI snapshot stays 1.0.0). */
export const TEST_PLAN_SCHEMA_VERSION = '1.0.0' as const;

/** Planning policy schema — versioned separately from plan reports. */
export const TEST_PLAN_POLICY_SCHEMA_VERSION = '1.0.0' as const;

export const TEST_PLAN_ACTIONS = [
  'RUN_EXISTING',
  'EXTEND_EXISTING',
  'ADD_PARAMETER_CASE',
  'CREATE_NEW_TEST',
  'REVIEW_EXPECTATION',
  'INVESTIGATE',
  'BROADER_VERIFICATION',
  'DEFER',
] as const;
export type TestPlanAction = (typeof TEST_PLAN_ACTIONS)[number];

export const TEST_PLAN_PRIORITIES = ['P0', 'P1', 'P2', 'P3', 'UNDETERMINED'] as const;
export type TestPlanPriority = (typeof TEST_PLAN_PRIORITIES)[number];

export const PLAN_COMPATIBILITY_STATES = [
  'compatible',
  'partially-compatible',
  'stale',
  'incompatible',
  'incomplete',
  'unavailable',
] as const;
export type PlanCompatibilityState = (typeof PLAN_COMPATIBILITY_STATES)[number];

export const PLAN_FRESHNESS_STATES = ['current', 'stale', 'historical', 'unknown', 'mixed'] as const;
export type PlanFreshness = (typeof PLAN_FRESHNESS_STATES)[number];

export const PLAN_CODE_CHANGE_KINDS = [
  'none',
  'execution-only',
  'human-review',
  'test-source-change',
  'investigation',
] as const;
export type PlanCodeChangeKind = (typeof PLAN_CODE_CHANGE_KINDS)[number];

export const GENERATION_READINESS_STATES = [
  'generation-ready',
  'generation-blocked',
  'not-applicable',
] as const;
export type GenerationReadinessState = (typeof GENERATION_READINESS_STATES)[number];

export const BUSINESS_CRITICALITY_LEVELS = [
  'critical',
  'high',
  'normal',
  'low',
  'unknown',
] as const;
export type BusinessCriticalityLevel = (typeof BUSINESS_CRITICALITY_LEVELS)[number];

export const TECHNICAL_IMPACT_LEVELS = [
  'direct',
  'indirect',
  'potential',
  'none-identified',
  'unknown',
] as const;
export type TechnicalImpactLevel = (typeof TECHNICAL_IMPACT_LEVELS)[number];

export const EVIDENCE_CONFIDENCE_LEVELS = [
  'high',
  'medium',
  'low',
  'insufficient',
  'unknown',
] as const;
export type EvidenceConfidenceLevel = (typeof EVIDENCE_CONFIDENCE_LEVELS)[number];

export const SCENARIO_ORIGIN_KINDS = [
  'approved-requirement-verification',
  'implementation-characterization',
  'api-contract-verification',
  'human-authored-test-scenario',
  'inferred-proposal-requiring-review',
  'impact-driven-execution',
  'unknown',
] as const;
export type ScenarioOriginKind = (typeof SCENARIO_ORIGIN_KINDS)[number];

export interface PlanCompatibilityReport {
  readonly state: PlanCompatibilityState;
  readonly notes: readonly string[];
  readonly blockers: readonly string[];
  readonly testIntelligence: PlanCompatibilityState;
  readonly documentation: PlanCompatibilityState;
  readonly gap: PlanCompatibilityState;
  readonly impact: PlanCompatibilityState;
}

export interface TestPlanPolicy {
  readonly schemaVersion: typeof TEST_PLAN_POLICY_SCHEMA_VERSION;
  readonly policyId: string;
  readonly policyKind: 'default-conservative' | 'caller-defined';
  readonly criticalRequirementIds: readonly string[];
  readonly criticalFeatureIds: readonly string[];
  readonly criticalBusinessRuleIds: readonly string[];
  readonly preferredTestLevels: readonly TestLevel[];
  readonly supportedFrameworks: readonly string[];
  readonly existingTestConventions?: {
    readonly preferredUnitDirs?: readonly string[];
    readonly preferredComponentDirs?: readonly string[];
    readonly preferredIntegrationDirs?: readonly string[];
    readonly preferredContractDirs?: readonly string[];
    readonly preferredE2EDirs?: readonly string[];
    readonly notes?: readonly string[];
  };
  readonly maxPlanItems?: number;
  readonly maxCandidateActions?: number;
  readonly maxEvidencePerItem?: number;
  readonly executionConstraints?: readonly string[];
  readonly infrastructureConstraints?: readonly string[];
  readonly notes?: readonly string[];
}

export interface TestPlanOptions {
  readonly projectionLimit?: number;
  readonly maxPlanItems?: number;
  readonly maxCandidateActions?: number;
  readonly maxEvidencePerItem?: number;
  readonly includeExecutionMetrics?: boolean;
  readonly includeDeferred?: boolean;
}

export interface TestPlanScope {
  readonly businessRuleIds?: readonly string[];
  readonly featureIds?: readonly string[];
  readonly apiOperations?: readonly string[];
  readonly requirementKeys?: readonly string[];
  readonly scenarioIds?: readonly string[];
  readonly testCaseIds?: readonly string[];
  readonly actionTypes?: readonly TestPlanAction[];
  readonly priorities?: readonly TestPlanPriority[];
}

export interface TestPlanRequest {
  readonly schemaVersion: typeof TEST_PLAN_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly testIntelligence: TestIntelligenceSnapshot;
  readonly gapReport: TestGapReport;
  readonly impactReport?: TestImpactReport;
  readonly documentationSnapshotId?: string;
  readonly documentationEvidence?: readonly EvidenceReference[];
  readonly policy?: TestPlanPolicy;
  readonly scope?: TestPlanScope;
  readonly options?: TestPlanOptions;
  readonly incompleteTestDiscovery?: boolean;
  readonly unsupportedFrameworkPresent?: boolean;
  readonly notes?: readonly string[];
}

export interface TestRiskFactor {
  readonly dimension: TestRiskDimension;
  readonly level: BusinessCriticalityLevel | TechnicalImpactLevel | EvidenceConfidenceLevel | 'present' | 'absent' | 'unknown';
  readonly rationale: string;
  readonly evidenceIds: readonly string[];
  readonly policyProvenance?: string;
  readonly inventedFromKeyword: false;
}

export interface TestRiskAssessment {
  readonly businessCriticality: BusinessCriticalityLevel;
  readonly technicalImpact: TechnicalImpactLevel;
  readonly changeExposure: 'direct' | 'indirect' | 'potential' | 'none-identified' | 'unknown';
  readonly evidenceConfidence: EvidenceConfidenceLevel;
  readonly analysisCompleteness: 'complete' | 'partial' | 'incomplete' | 'blocked' | 'unknown';
  readonly existingAssertionEvidence:
    | 'matching'
    | 'partial'
    | 'conflicting'
    | 'structural-only'
    | 'missing'
    | 'unknown';
  readonly planningUrgency: TestPlanPriority;
  readonly factors: readonly TestRiskFactor[];
  readonly unknownBusinessCriticality: boolean;
  readonly limitations: readonly string[];
}

export interface TestLevelRecommendation {
  readonly selectedLevel: TestLevel;
  readonly minimumAdequateLevel: TestLevel;
  readonly acceptableHigherLevels: readonly TestLevel[];
  readonly inadequateLevels: readonly TestLevel[];
  readonly intendedBehavior: string;
  readonly requiredVerificationBoundary: string;
  readonly whyAdequate: string;
  readonly whyLowerInsufficient?: string;
  readonly higherWouldBeRedundant?: string;
  readonly frameworkEvidence?: string;
  readonly alternativeLevelsWhenIncomplete: readonly TestLevel[];
  readonly evidenceIds: readonly string[];
  readonly limitations: readonly string[];
}

export interface TestReuseRecommendation {
  readonly reuseKind:
    | 'run-existing'
    | 'extend-existing'
    | 'add-parameter-case'
    | 'no-adequate-reuse'
    | 'review-before-reuse'
    | 'removed-not-reusable';
  readonly testCaseId?: string;
  readonly assertionIds: readonly string[];
  readonly rationale: string;
  readonly compatibleSetup: boolean | 'unknown';
  readonly compatibleBoundary: boolean | 'unknown';
  readonly compatibleScenarioContext: boolean | 'unknown';
  readonly parameterizedDeclarationKnown: boolean;
  readonly dynamicParametersUnresolved: boolean;
  readonly staticModifiersRequireReview: boolean;
  readonly limitations: readonly string[];
}

export interface GenerationHandoff {
  readonly readiness: GenerationReadinessState;
  readonly targetTestLevel: TestLevel;
  readonly framework?: string;
  readonly candidateTargetFile?: string;
  readonly existingTestCaseId?: string;
  readonly scenarioOrigin: ScenarioOriginKind;
  readonly requirementRevision?: number;
  readonly relatedRequirementIds: readonly string[];
  readonly relatedBusinessRuleIds: readonly string[];
  readonly sourceSymbolIds: readonly string[];
  readonly preconditions: readonly string[];
  readonly inputs: readonly string[];
  readonly expectedOutcomes: readonly string[];
  readonly requiredAssertions: readonly string[];
  readonly mockBoundaries: readonly string[];
  readonly existingTestConventions: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly blockingUncertainties: readonly string[];
  readonly humanReviewRequired: boolean;
  readonly characterizationOnly: boolean;
  readonly normativeStatus: 'not-a-requirement';
  readonly satisfactionClaim: 'unverified';
  readonly executionStatusClaim: null;
}

export interface TestPlanDependency {
  readonly id: string;
  readonly fromItemId: string;
  readonly toItemId: string;
  readonly kind:
    | 'review-before-generate'
    | 'resolve-parameters-before-extend'
    | 'confirm-framework-before-create'
    | 'confirm-infrastructure-before-integration'
    | 'resolve-stale-before-current-target'
    | 'investigate-before-plan'
    | 'other';
  readonly rationale: string;
}

export interface TestPlanDiagnostic {
  readonly id: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly relatedItemIds?: readonly string[];
}

export interface TestPlanItem {
  readonly id: string;
  readonly action: TestPlanAction;
  readonly priority: TestPlanPriority;
  readonly priorityRationale: string;
  readonly title: string;
  readonly rationale: string;
  readonly scenarioIds: readonly string[];
  readonly gapFindingIds: readonly string[];
  readonly impactFindingIds: readonly string[];
  readonly relatedBusinessRuleIds: readonly string[];
  readonly relatedRequirementIds: readonly string[];
  readonly relatedRequirementRevision?: number;
  readonly relatedFeatureIds: readonly string[];
  readonly relatedApiOperations: readonly string[];
  readonly existingTestCaseIds: readonly string[];
  readonly existingAssertionIds: readonly string[];
  readonly risk: TestRiskAssessment;
  readonly testLevel: TestLevelRecommendation;
  readonly reuse: TestReuseRecommendation;
  readonly generation: GenerationHandoff;
  readonly codeChangeKind: PlanCodeChangeKind;
  readonly humanReviewRequired: boolean;
  readonly preconditions: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly freshness: PlanFreshness;
  readonly originalSourceSnapshotIds: readonly string[];
  readonly dependencyIds: readonly string[];
  readonly deferred: boolean;
  readonly omittedDueToBudget: boolean;
  readonly redundantWithItemIds: readonly string[];
  readonly limitations: readonly string[];
  readonly satisfactionClaim: 'unverified';
  readonly executionStatusClaim: null;
  readonly approvedRequirementMutated: false;
  readonly testCodeGenerated: false;
  readonly targetTestExecuted: false;
}

export interface TestPlanCoverage {
  readonly candidateActionCount: number;
  readonly finalItemCount: number;
  readonly omittedItemCount: number;
  readonly deferredItemCount: number;
  readonly runExistingCount: number;
  readonly extendExistingCount: number;
  readonly addParameterCaseCount: number;
  readonly createNewTestCount: number;
  readonly reviewExpectationCount: number;
  readonly investigateCount: number;
  readonly broaderVerificationCount: number;
  readonly generationReadyCount: number;
  readonly generationBlockedCount: number;
  readonly criticalItemsExceedBudget: boolean;
  readonly analysisComplete: boolean;
  readonly notes: readonly string[];
}

export interface TestPlanSummary {
  readonly schemaVersion: typeof TEST_PLAN_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly testIntelligenceSnapshotId: string;
  readonly documentationSnapshotId?: string;
  readonly gapReportIdentity: string;
  readonly impactReportIdentity?: string;
  readonly completeness: 'complete' | 'partial' | 'blocked' | 'incomplete';
  readonly coverage: TestPlanCoverage;
  readonly actionCounts: Readonly<Record<TestPlanAction, number>>;
  readonly priorityCounts: Readonly<Record<TestPlanPriority, number>>;
  readonly note: string;
}

/** Volatile timings — never mixed into deterministic semantic plan identity. */
export interface TestPlanExecutionMetrics {
  readonly candidateConstructionMs?: number;
  readonly riskAssessmentMs?: number;
  readonly testLevelSelectionMs?: number;
  readonly reuseAssessmentMs?: number;
  readonly deduplicationMs?: number;
  readonly prioritizationMs?: number;
  readonly reportAssemblyMs?: number;
  readonly totalPlanningMs?: number;
  readonly candidateActionCount?: number;
  readonly finalPlanItemCount?: number;
  readonly existingTestReuseCount?: number;
  readonly proposedNewTestCount?: number;
  readonly investigationAndReviewCount?: number;
  readonly serializedReportBytes?: number;
  readonly naiveOneNewTestPerGapCount?: number;
}

export interface TestPlan {
  readonly schemaVersion: typeof TEST_PLAN_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly testIntelligenceSnapshotId: string;
  readonly documentationSnapshotId?: string;
  readonly gapReportIdentity: {
    readonly projectId: string;
    readonly sourceSnapshotId: string;
    readonly testIntelligenceSnapshotId: string;
  };
  readonly impactReportIdentity?: {
    readonly projectId: string;
    readonly changeId: string;
    readonly currentSourceSnapshotId: string;
  };
  readonly policy: TestPlanPolicy;
  readonly compatibility: PlanCompatibilityReport;
  readonly completeness: 'complete' | 'partial' | 'blocked' | 'incomplete';
  readonly note: string;
  readonly items: readonly TestPlanItem[];
  readonly deferredItems: readonly TestPlanItem[];
  readonly omittedItems: readonly TestPlanItem[];
  readonly dependencies: readonly TestPlanDependency[];
  readonly diagnostics: readonly TestPlanDiagnostic[];
  readonly coverage: TestPlanCoverage;
  readonly summary: TestPlanSummary;
  readonly confidence: ConfidenceLevel;
  readonly executionMetrics?: TestPlanExecutionMetrics;
}

export interface BoundedPlanProjection<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
  readonly omittedCount: number;
  readonly nextOffset: number | null;
  readonly snapshotIdentity: {
    readonly projectId: string;
    readonly sourceSnapshotId: string;
    readonly testIntelligenceSourceSnapshotId: string;
  };
  readonly completeness: TestPlan['completeness'];
}
