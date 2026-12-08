import type { EvidenceReference } from '@fssync/docs';
import type { TestPlan, TestPlanAction, TestPlanItem, GenerationHandoff } from './plan-types.js';
import type {
  ConfidenceLevel,
  TestFrameworkId,
  TestIntelligenceSnapshot,
  TestLevel,
} from './types.js';

/** F10.7 Hybrid Test Generation contract schema (TI snapshot stays 1.0.0). */
export const TEST_GENERATION_SCHEMA_VERSION = '1.0.0' as const;

export const TEST_GENERATION_MODES = ['DETERMINISTIC', 'AGENT_ASSISTED', 'NONE'] as const;
export type TestGenerationMode = (typeof TEST_GENERATION_MODES)[number];

export const TEST_GENERATION_STATUSES = [
  'GENERATED_PROPOSAL',
  'AGENT_CONTEXT_READY',
  'BLOCKED',
  'UNSUPPORTED',
  'STALE_INPUT',
  'INCOMPATIBLE_INPUT',
  'NOT_APPLICABLE',
  'STATIC_VALIDATION_FAILED',
] as const;
export type TestGenerationStatus = (typeof TEST_GENERATION_STATUSES)[number];

export const TEST_GENERATION_PROPOSAL_OPERATIONS = [
  'CREATE_FILE_PROPOSAL',
  'ADD_TEST_PROPOSAL',
  'EXTEND_TEST_PROPOSAL',
  'ADD_PARAMETER_CASE_PROPOSAL',
] as const;
export type TestGenerationProposalOperation =
  (typeof TEST_GENERATION_PROPOSAL_OPERATIONS)[number];

export const TEST_GENERATION_LIFECYCLE_STATES = [
  'PROPOSED',
  'REVIEW_REQUIRED',
  'BLOCKED',
  'REJECTED',
  'STALE',
] as const;
export type TestGenerationLifecycleState = (typeof TEST_GENERATION_LIFECYCLE_STATES)[number];

export const GENERATION_COMPATIBILITY_STATES = [
  'compatible',
  'partially-compatible',
  'stale',
  'incompatible',
  'incomplete',
  'unavailable',
] as const;
export type GenerationCompatibilityState = (typeof GENERATION_COMPATIBILITY_STATES)[number];

export const GENERATING_PLAN_ACTIONS = [
  'CREATE_NEW_TEST',
  'EXTEND_EXISTING',
  'ADD_PARAMETER_CASE',
] as const;
export type GeneratingPlanAction = (typeof GENERATING_PLAN_ACTIONS)[number];

export interface GenerationCompatibilityReport {
  readonly state: GenerationCompatibilityState;
  readonly notes: readonly string[];
  readonly blockers: readonly string[];
  readonly testIntelligence: GenerationCompatibilityState;
  readonly plan: GenerationCompatibilityState;
  readonly documentation: GenerationCompatibilityState;
}

export interface FrameworkGenerationCapability {
  readonly frameworkId: TestFrameworkId;
  readonly discovered: boolean;
  readonly staticallyUnderstood: boolean;
  readonly deterministicGeneration: 'supported' | 'partial' | 'unsupported';
  readonly agentAssistedGeneration: 'supported' | 'partial' | 'unsupported';
  readonly existingTestExtension: 'supported' | 'partial' | 'unsupported';
  readonly parameterizedCaseExtension: 'supported' | 'partial' | 'unsupported';
  readonly staticSyntaxValidation: 'supported' | 'partial' | 'unsupported';
  readonly semanticCompilationVerification: 'unavailable';
  readonly runtimeExecution: 'not-performed';
  readonly supportedDeterministicPatterns: readonly string[];
  readonly notes: readonly string[];
}

/** Caller-supplied semantics required for deterministic generation — never invented. */
export interface GenerationSemantics {
  readonly planItemId: string;
  readonly targetSymbol?: string;
  readonly invocationForm?: string;
  readonly importOrNamespace?: string;
  readonly inputValues?: readonly string[];
  readonly expectedOutcome?: string;
  readonly assertionKind?:
    | 'toBe'
    | 'toEqual'
    | 'toStrictEqual'
    | 'toThrow'
    | 'resolves'
    | 'rejects'
    | 'csharpEqual'
    | 'csharpThrow'
    | 'csharpAsync';
  readonly polarity?: 'positive' | 'negative';
  readonly asyncBehavior?: 'sync' | 'async-resolve' | 'async-reject';
  readonly exceptionType?: string;
  readonly parameterRow?: readonly string[];
  readonly existingParameterRows?: readonly (readonly string[])[];
  readonly baseFileContent?: string;
  readonly baseFileHash?: string;
  readonly insertionMarker?: string;
  readonly candidateTargetPath?: string;
  readonly sourceSnippets?: readonly {
    readonly id: string;
    readonly label: string;
    readonly content: string;
    readonly untrusted: true;
  }[];
  readonly forbiddenShortcuts?: readonly string[];
  readonly mockBoundaries?: readonly string[];
  readonly realDependencies?: readonly string[];
  readonly notes?: readonly string[];
}

export interface TestGenerationOptions {
  readonly characterBudget?: 8000 | 16000 | 32000;
  readonly maxProposals?: number;
  readonly includeExecutionMetrics?: boolean;
  readonly planItemIds?: readonly string[];
}

export interface TestGenerationRequest {
  readonly schemaVersion: typeof TEST_GENERATION_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly testIntelligence: TestIntelligenceSnapshot;
  readonly plan: TestPlan;
  readonly documentationSnapshotId?: string;
  readonly documentationEvidence?: readonly EvidenceReference[];
  /** Per-item semantics keyed by plan item id. Required for deterministic generation. */
  readonly semanticsByPlanItemId?: Readonly<Record<string, GenerationSemantics>>;
  readonly options?: TestGenerationOptions;
  readonly generatorVersion?: string;
  readonly notes?: readonly string[];
}

export interface StaticValidationFinding {
  readonly code: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
  readonly category:
    | 'schema'
    | 'syntax'
    | 'structural'
    | 'semantic-type'
    | 'compilation'
    | 'runtime'
    | 'quality'
    | 'path-safety';
  readonly relatedProposalId?: string;
}

export interface StaticValidationResult {
  readonly schemaValid: boolean;
  readonly syntaxValid: boolean | 'not-applicable';
  readonly structuralValid: boolean;
  readonly semanticTypeValidated: false;
  readonly compilationValidated: false;
  readonly runtimeExecuted: false;
  readonly findings: readonly StaticValidationFinding[];
  readonly passed: boolean;
}

export interface ProposedFileChange {
  readonly id: string;
  readonly operation: TestGenerationProposalOperation;
  readonly projectRelativePath?: string;
  readonly pathRejectedReason?: string;
  readonly baseFileHash?: string;
  readonly proposedContent?: string;
  readonly structuredEdit?: {
    readonly kind: 'append-assertion' | 'append-parameter-row' | 'insert-test';
    readonly marker?: string;
    readonly fragment: string;
  };
  readonly unifiedDiff?: string;
  readonly evidenceIds: readonly string[];
  readonly reviewRequired: boolean;
  readonly staticValidation: StaticValidationResult;
  readonly applied: false;
  readonly targetApplicationModified: false;
}

export interface TestGenerationEvidence {
  readonly evidenceIds: readonly string[];
  readonly scenarioIds: readonly string[];
  readonly requirementIds: readonly string[];
  readonly requirementRevision?: number;
  readonly sourceSymbolIds: readonly string[];
  readonly originalSourceSnapshotIds: readonly string[];
  readonly freshness: 'current' | 'stale' | 'historical' | 'unknown' | 'mixed';
}

export interface AgentGenerationPackage {
  readonly id: string;
  readonly planItemId: string;
  readonly planningAction: TestPlanAction;
  readonly scenarioIds: readonly string[];
  readonly scenarioAuthority: string;
  readonly requirementRevision?: number;
  readonly relatedRequirementIds: readonly string[];
  readonly relatedBusinessRuleIds: readonly string[];
  readonly sourceSymbolIds: readonly string[];
  readonly apiOperations: readonly string[];
  readonly framework?: string;
  readonly recommendedTestLevel: TestLevel;
  readonly existingTestConventions: readonly string[];
  readonly existingRelevantTests: readonly string[];
  readonly requiredSetup: readonly string[];
  readonly knownInputs: readonly string[];
  readonly expectedOutcomes: readonly string[];
  readonly requiredAssertions: readonly string[];
  readonly forbiddenShortcuts: readonly string[];
  readonly mockBoundaries: readonly string[];
  readonly realDependencies: readonly string[];
  readonly sourceSnippets: readonly {
    readonly id: string;
    readonly label: string;
    readonly content: string;
    readonly untrusted: true;
  }[];
  readonly existingTestPreservationConstraints: readonly string[];
  readonly missingInformation: readonly string[];
  readonly reviewRequirements: readonly string[];
  readonly staticValidationRequirements: readonly string[];
  readonly renderedInstructions: string;
  readonly contextCharacterCount: number;
  readonly contextUtf8Bytes: number;
  readonly omittedEvidence: readonly string[];
  readonly missingRequiredEvidence: readonly string[];
  readonly truncated: boolean;
  readonly contextComplete: boolean;
  readonly isGeneratedExecutableTestCode: false;
}

export interface TestGenerationProposal {
  readonly id: string;
  readonly planItemId: string;
  readonly planningAction: GeneratingPlanAction;
  readonly mode: 'DETERMINISTIC';
  readonly status: 'GENERATED_PROPOSAL' | 'STATIC_VALIDATION_FAILED';
  readonly framework: TestFrameworkId;
  readonly testLevel: TestLevel;
  readonly lifecycle: TestGenerationLifecycleState;
  readonly fileChanges: readonly ProposedFileChange[];
  readonly requiredAssertions: readonly string[];
  readonly assertionIntents: readonly {
    readonly subject: string;
    readonly input?: string;
    readonly expected: string;
    readonly kind: string;
    readonly polarity: 'positive' | 'negative';
    readonly evidenceIds: readonly string[];
  }[];
  readonly evidence: TestGenerationEvidence;
  readonly staticValidation: StaticValidationResult;
  readonly reviewRequirements: readonly string[];
  readonly blockingUncertainties: readonly string[];
  readonly limitations: readonly string[];
  readonly characterizationOnly: boolean;
  readonly normativeStatus: 'not-a-requirement';
  readonly satisfactionClaim: 'unverified';
  readonly executionStatusClaim: null;
  readonly applied: false;
  readonly executed: false;
}

export interface TestGenerationItemResult {
  readonly id: string;
  readonly planItemId: string;
  readonly planningAction: TestPlanAction;
  readonly mode: TestGenerationMode;
  readonly status: TestGenerationStatus;
  readonly readinessRevalidated: boolean;
  readonly readinessAccepted: boolean;
  readonly handoffSnapshot: GenerationHandoff;
  readonly capabilityNotes: readonly string[];
  readonly proposal?: TestGenerationProposal;
  readonly agentPackage?: AgentGenerationPackage;
  readonly diagnostics: readonly StaticValidationFinding[];
  readonly evidence: TestGenerationEvidence;
  readonly reviewRequirements: readonly string[];
  readonly limitations: readonly string[];
  readonly satisfactionClaim: 'unverified';
  readonly executionStatusClaim: null;
  readonly approvedRequirementMutated: false;
  readonly targetApplicationModified: false;
  readonly generatedTestExecuted: false;
  readonly externalAiInvoked: false;
}

export interface TestGenerationCoverage {
  readonly planItemsConsidered: number;
  readonly deterministicProposalCount: number;
  readonly agentAssistedPackageCount: number;
  readonly blockedCount: number;
  readonly unsupportedCount: number;
  readonly staleOrIncompatibleCount: number;
  readonly notApplicableCount: number;
  readonly staticValidationFailedCount: number;
  readonly analysisComplete: boolean;
  readonly notes: readonly string[];
}

export interface TestGenerationSummary {
  readonly schemaVersion: typeof TEST_GENERATION_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly testIntelligenceSnapshotId: string;
  readonly planIdentity: string;
  readonly completeness: 'complete' | 'partial' | 'blocked' | 'incomplete';
  readonly coverage: TestGenerationCoverage;
  readonly modeCounts: Readonly<Record<TestGenerationMode, number>>;
  readonly statusCounts: Readonly<Record<TestGenerationStatus, number>>;
  readonly note: string;
}

export interface TestGenerationExecutionMetrics {
  readonly inputValidationMs?: number;
  readonly capabilityAssessmentMs?: number;
  readonly deterministicGenerationMs?: number;
  readonly staticValidationMs?: number;
  readonly agentContextAssemblyMs?: number;
  readonly totalGenerationMs?: number;
  readonly generatedProposalCount?: number;
  readonly agentAssistedPackageCount?: number;
  readonly blockedItemCount?: number;
  readonly serializedResultBytes?: number;
  readonly agentContextCharacters?: number;
  readonly agentContextUtf8Bytes?: number;
  readonly omittedEvidenceCount?: number;
}

export interface TestGenerationResult {
  readonly schemaVersion: typeof TEST_GENERATION_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly testIntelligenceSnapshotId: string;
  readonly documentationSnapshotId?: string;
  readonly planIdentity: {
    readonly projectId: string;
    readonly sourceSnapshotId: string;
    readonly testIntelligenceSnapshotId: string;
  };
  readonly generatorVersion: string;
  readonly compatibility: GenerationCompatibilityReport;
  readonly completeness: 'complete' | 'partial' | 'blocked' | 'incomplete';
  readonly note: string;
  readonly frameworkCapabilities: readonly FrameworkGenerationCapability[];
  readonly items: readonly TestGenerationItemResult[];
  readonly coverage: TestGenerationCoverage;
  readonly summary: TestGenerationSummary;
  readonly diagnostics: readonly StaticValidationFinding[];
  readonly confidence: ConfidenceLevel;
  readonly executionMetrics?: TestGenerationExecutionMetrics;
}

export interface BoundedGenerationProjection<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
  readonly omittedCount: number;
  readonly nextOffset: number | null;
  readonly snapshotIdentity: {
    readonly projectId: string;
    readonly sourceSnapshotId: string;
    readonly testIntelligenceSourceSnapshotId: string;
  };
  readonly completeness: TestGenerationResult['completeness'];
}

export function isGeneratingPlanAction(action: TestPlanAction): action is GeneratingPlanAction {
  return (GENERATING_PLAN_ACTIONS as readonly string[]).includes(action);
}

export function planItemFromPlan(plan: TestPlan, planItemId: string): TestPlanItem | undefined {
  return (
    plan.items.find((i) => i.id === planItemId) ??
    plan.deferredItems.find((i) => i.id === planItemId) ??
    plan.omittedItems.find((i) => i.id === planItemId)
  );
}
