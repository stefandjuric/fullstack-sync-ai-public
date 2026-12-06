import type { TEST_EXECUTION_SCHEMA_VERSION } from './schema-version.js';

export const EXECUTION_MODES = ['TRUSTED_FIXTURE', 'DOCKER_ISOLATED'] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

export const NETWORK_POLICIES = ['disabled', 'unrestricted-not-permitted'] as const;
export type NetworkPolicy = (typeof NETWORK_POLICIES)[number];

export const EXECUTION_LIFECYCLE_STATES = [
  'NOT_REQUESTED',
  'NOT_AUTHORIZED',
  'BLOCKED',
  'PREPARING',
  'COMPILATION_FAILED',
  'READY',
  'RUNNING',
  'COMPLETED',
  'TIMED_OUT',
  'CANCELLED',
  'INFRASTRUCTURE_ERROR',
] as const;
export type ExecutionLifecycleState = (typeof EXECUTION_LIFECYCLE_STATES)[number];

export const TEST_OUTCOMES = [
  'PASSED',
  'FAILED',
  'SKIPPED',
  'NOT_EXECUTED',
  'ERROR',
  'UNKNOWN',
] as const;
export type TestOutcome = (typeof TEST_OUTCOMES)[number];

export const FAILURE_CLASSIFICATIONS = [
  'GENERATED_TEST_COMPILATION_ERROR',
  'APPLICATION_COMPILATION_ERROR',
  'ASSERTION_FAILURE',
  'EXPECTED_BEHAVIOR_DIVERGENCE',
  'TEST_SETUP_FAILURE',
  'MISSING_DEPENDENCY',
  'INFRASTRUCTURE_FAILURE',
  'TIMEOUT',
  'UNSUPPORTED_RUNNER',
  'ISOLATION_FAILURE',
  'NO_TESTS_EXECUTED',
  'BASELINE_FAILURE',
  'UNAUTHORIZED',
  'STALE_INPUT',
  'UNSAFE_PATH',
  'BUDGET_EXHAUSTED',
  'UNRESOLVED_FAILURE',
] as const;
export type FailureClassificationCode = (typeof FAILURE_CLASSIFICATIONS)[number];

export const MUTATION_OPERATORS = [
  'BOUNDARY_GTE_TO_GT',
  'BOUNDARY_GT_TO_GTE',
  'BOUNDARY_LTE_TO_LT',
  'BOUNDARY_LT_TO_LTE',
  'EQUALITY_TO_INEQUALITY',
  'INEQUALITY_TO_EQUALITY',
  'BOOLEAN_NEGATION',
  'BOOLEAN_LITERAL_FLIP',
  'LOGICAL_AND_OR_SWAP',
  'NUMERIC_LITERAL_PLUS_ONE',
  'NUMERIC_LITERAL_MINUS_ONE',
  'STATE_COMPARISON_FLIP',
] as const;
export type MutationOperator = (typeof MUTATION_OPERATORS)[number];

export const MUTATION_OUTCOMES = [
  'KILLED',
  'SURVIVED',
  'INVALID_MUTANT',
  'COMPILATION_FAILED',
  'TIMED_OUT',
  'NOT_EXECUTED',
  'BASELINE_FAILED',
  'POSSIBLY_EQUIVALENT',
  'UNRESOLVED',
] as const;
export type MutationOutcome = (typeof MUTATION_OUTCOMES)[number];

export const STABILITY_CLASSIFICATIONS = [
  'CONSISTENT_PASS',
  'CONSISTENT_FAILURE',
  'MIXED_OUTCOMES',
  'INFRASTRUCTURE_INSTABILITY',
  'INSUFFICIENT_ATTEMPTS',
] as const;
export type StabilityClassification = (typeof STABILITY_CLASSIFICATIONS)[number];

export const QUALITY_RECOMMENDATIONS = [
  'REVIEW_COMPILATION_FAILURE',
  'REVIEW_EXPECTATION_DIVERGENCE',
  'INVESTIGATE_SURVIVING_MUTATION',
  'INVESTIGATE_UNSTABLE_EXECUTION',
  'REVIEW_MOCK_BOUNDARY',
  'REVIEW_INSUFFICIENT_ASSERTION',
  'REVIEW_BASELINE_FAILURE',
  'REQUEST_BROADER_VERIFICATION',
  'RETAIN_PROPOSAL_FOR_REVIEW',
] as const;
export type QualityRecommendationCode = (typeof QUALITY_RECOMMENDATIONS)[number];

export const ISOLATION_CONTROL_STATUSES = [
  'verified',
  'available-unverified',
  'unavailable',
  'not-applicable',
  'failed',
] as const;
export type IsolationControlStatus = (typeof ISOLATION_CONTROL_STATUSES)[number];

export const EXECUTION_FRAMEWORKS = ['vitest', 'xunit', 'jest', 'nunit', 'mstest'] as const;
export type ExecutionFrameworkId = (typeof EXECUTION_FRAMEWORKS)[number];

export interface ExecutionResourceLimits {
  readonly maxConcurrentWorkers: number;
  readonly maxConcurrentMutationWorkspaces: number;
  readonly maxMutationAttempts: number;
  readonly maxStabilityRepeats: number;
  readonly maxRunnerInvocations: number;
  readonly maxRunnerSeconds: number;
  readonly maxCampaignWallMs: number;
  readonly maxOutputBytes: number;
}

export const DEFAULT_EXECUTION_RESOURCE_LIMITS: ExecutionResourceLimits = {
  maxConcurrentWorkers: 2,
  maxConcurrentMutationWorkspaces: 1,
  maxMutationAttempts: 12,
  maxStabilityRepeats: 3,
  maxRunnerInvocations: 30,
  maxRunnerSeconds: 120,
  maxCampaignWallMs: 20 * 60 * 1000,
  maxOutputBytes: 512_000,
};

export interface TestExecutionAuthorization {
  readonly schemaVersion: typeof TEST_EXECUTION_SCHEMA_VERSION;
  readonly authorizationId: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly proposalId?: string;
  readonly proposalContentHash?: string;
  readonly allowedMode: ExecutionMode;
  readonly allowedFrameworks: readonly ExecutionFrameworkId[];
  /** Absolute path of the disposable workspace root that may be written. */
  readonly allowedWorkspaceRoot: string;
  readonly allowedTestSelection: readonly string[];
  readonly allowedMutationOps: readonly MutationOperator[];
  readonly resourceLimits: ExecutionResourceLimits;
  readonly networkPolicy: NetworkPolicy;
  readonly expiresAt: string;
  /** Application-level explicit approval flag — not proof of authenticated human identity. */
  readonly explicitCallerApproval: true;
  readonly notes?: readonly string[];
}

export interface ProposedExecutionChange {
  readonly id: string;
  readonly projectRelativePath: string;
  readonly operation: 'CREATE_FILE' | 'REPLACE_FILE' | 'APPEND_FRAGMENT';
  readonly baseFileHash?: string;
  readonly proposedContent: string;
  readonly contentHash: string;
  readonly modifiesApplicationSource: boolean;
}

export interface WorkspaceFileManifestEntry {
  readonly projectRelativePath: string;
  readonly contentHash: string;
  readonly role: 'source' | 'test' | 'config' | 'report' | 'other';
}

export interface TestExecutionRequest {
  readonly schemaVersion: typeof TEST_EXECUTION_SCHEMA_VERSION;
  readonly authorization: TestExecutionAuthorization;
  readonly sourceRoot: string;
  readonly sourceSnapshotContentHash: string;
  readonly fileManifest: readonly WorkspaceFileManifestEntry[];
  readonly proposal?: ProposedExecutionChange;
  readonly framework: ExecutionFrameworkId;
  readonly runKind:
    | 'baseline'
    | 'proposal'
    | 'mutation'
    | 'stability'
    | 'isolation-probe'
    | 'compilation-only';
  readonly testSelection: readonly string[];
  readonly mutation?: MutationCandidate;
  readonly stabilityRepeatCount?: number;
  readonly engineVersion?: string;
  readonly notes?: readonly string[];
}

export interface IsolationControlAssessment {
  readonly id: string;
  readonly label: string;
  readonly status: IsolationControlStatus;
  readonly evidence: string;
}

export interface ExecutionIsolationCapabilities {
  readonly assessedAt: string;
  readonly dockerAvailable: boolean;
  readonly dockerImagesPresent: readonly string[];
  readonly hostNamespaceSandboxAvailable: boolean;
  readonly bubblewrapUsable: boolean;
  readonly unshareNetAvailable: boolean;
  readonly trustedFixtureExecutionPermitted: boolean;
  readonly untrustedExecutionPermitted: boolean;
  readonly controls: readonly IsolationControlAssessment[];
  readonly overallVerdict: 'PARTIAL' | 'BLOCKED_ISOLATION' | 'VERIFIED_DOCKER' | 'UNAVAILABLE';
  readonly limitations: readonly string[];
}

export interface ExecutionEnvironmentDescriptor {
  readonly mode: ExecutionMode;
  readonly isolationClassification: 'trusted-fixture' | 'docker-isolated' | 'blocked';
  readonly runnerIdentity: string;
  readonly workingDirectoryRelative: string;
  readonly networkPolicy: NetworkPolicy;
  readonly resourceLimits: ExecutionResourceLimits;
  readonly environmentRedacted: true;
}

export interface ProcessExecutionResult {
  readonly executable: string;
  readonly argv: readonly string[];
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly timedOut: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly truncated: boolean;
  readonly durationMs: number;
  readonly startedAt: string;
  readonly completedAt: string;
}

export interface TestCompilationDiagnostic {
  readonly code?: string;
  readonly message: string;
  readonly projectRelativePath?: string;
  readonly line?: number;
  readonly column?: number;
  readonly category: 'syntax' | 'type' | 'build' | 'other';
}

export interface TestCompilationResult {
  readonly attempted: boolean;
  readonly syntaxValidated: boolean;
  readonly typeValidated: boolean;
  readonly buildSucceeded: boolean | 'not-attempted';
  readonly baselineCompiles?: boolean;
  readonly proposalIntroducesFailure?: boolean;
  readonly diagnostics: readonly TestCompilationDiagnostic[];
}

export interface RuntimeTestResult {
  readonly runtimeName: string;
  readonly staticTestCaseId?: string;
  readonly mappingStatus: 'mapped' | 'ambiguous' | 'unresolved' | 'not-applicable';
  readonly outcome: TestOutcome;
  readonly durationMs?: number;
  readonly failureMessage?: string;
  readonly raw?: string;
}

export interface StructuredRunnerReport {
  readonly framework: ExecutionFrameworkId;
  readonly format: 'vitest-json' | 'trx' | 'none' | 'malformed';
  readonly parseStatus: 'ok' | 'missing' | 'malformed' | 'partial';
  readonly tests: readonly RuntimeTestResult[];
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
  readonly totalReported: number;
}

export interface TestFailureClassification {
  readonly code: FailureClassificationCode;
  readonly observed: string;
  readonly suspectedCause?: string;
  readonly unresolvedCausality: boolean;
  readonly evidenceIds: readonly string[];
}

export interface MutationCandidate {
  readonly id: string;
  readonly projectRelativePath: string;
  readonly operator: MutationOperator;
  readonly originalExpression: string;
  readonly mutatedExpression: string;
  readonly originalSourceHash: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly relatedSymbol?: string;
  readonly relatedBusinessRuleId?: string;
  readonly relatedScenarioId?: string;
  readonly selectedTests: readonly string[];
  readonly provenance: string;
}

export interface MutationExecutionResult {
  readonly candidateId: string;
  readonly outcome: MutationOutcome;
  readonly baselinePassed: boolean | 'not-run';
  readonly mutantCompiled: boolean | 'not-attempted';
  readonly relevantFailureObserved: boolean;
  readonly runId?: string;
  readonly notes: readonly string[];
}

export interface MutationEffectivenessSummary {
  readonly generatedCandidates: number;
  readonly validExecutableMutants: number;
  readonly executedMutants: number;
  readonly killed: number;
  readonly survived: number;
  readonly invalid: number;
  readonly compilationFailures: number;
  readonly timeouts: number;
  readonly possiblyEquivalent: number;
  readonly unresolved: number;
  /** killed / (killed + survived); null when denominator is 0. */
  readonly effectiveness: number | null;
  readonly denominator: number;
  readonly excludedReasons: readonly string[];
}

export interface StabilityAttemptRecord {
  readonly attemptIndex: number;
  readonly outcome: TestOutcome;
  readonly runId: string;
  readonly infrastructureFailure: boolean;
}

export interface StabilityEvaluationResult {
  readonly testSelection: readonly string[];
  readonly classification: StabilityClassification;
  readonly attempts: readonly StabilityAttemptRecord[];
  readonly notes: readonly string[];
  /** Explicitly not a calibrated flakiness probability. */
  readonly flakinessClaim: 'not-claimed';
}

export interface QualityDimensionObservation {
  readonly dimension:
    | 'required-assertion-presence'
    | 'assertion-semantic-fidelity'
    | 'subject-invocation'
    | 'baseline-execution'
    | 'mutation-detection'
    | 'observed-stability'
    | 'test-level-adequacy'
    | 'mock-boundary-adequacy'
    | 'scenario-evidence-completeness';
  readonly observation: string;
  readonly evidenceIds: readonly string[];
}

export interface QualityRecommendation {
  readonly code: QualityRecommendationCode;
  readonly rationale: string;
  readonly evidenceIds: readonly string[];
}

export interface TestQualityReport {
  readonly schemaVersion: typeof TEST_EXECUTION_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly proposalId?: string;
  readonly dimensions: readonly QualityDimensionObservation[];
  readonly recommendations: readonly QualityRecommendation[];
  readonly requirementSatisfactionClaim: 'unverified';
  readonly notes: readonly string[];
}

export interface ExecutionEvidenceReference {
  readonly id: string;
  readonly testRunId: string;
  readonly testCaseId: string;
  readonly sourceSnapshotId: string;
  readonly originalSourceSnapshotId?: string;
  readonly proposalId?: string;
  readonly proposalContentHash?: string;
  readonly framework: ExecutionFrameworkId;
  readonly runnerVersion?: string;
  readonly environmentId: string;
  readonly status: TestOutcome;
  readonly durationMs?: number;
  readonly failureEvidenceIds?: readonly string[];
  readonly selectionScope: readonly string[];
  readonly executedAt: string;
  readonly isolationClassification: 'trusted-fixture' | 'docker-isolated' | 'blocked' | 'historical';
  readonly provenance: string;
}

export interface ExecutionDiagnostic {
  readonly id: string;
  readonly severity: 'info' | 'warning' | 'error';
  readonly code: string;
  readonly message: string;
}

export interface ExecutionBudgetUsage {
  readonly runnerInvocations: number;
  readonly mutationAttempts: number;
  readonly stabilityAttempts: number;
  readonly wallTimeMs: number;
  readonly exhausted: boolean;
  readonly exhaustedReason?: string;
}

export interface TestExecutionAttempt {
  readonly attemptId: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly process?: ProcessExecutionResult;
  readonly compilation?: TestCompilationResult;
  readonly runnerReport?: StructuredRunnerReport;
}

export interface TestExecutionRun {
  readonly schemaVersion: typeof TEST_EXECUTION_SCHEMA_VERSION;
  readonly runId: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly authorizationId: string;
  readonly lifecycle: ExecutionLifecycleState;
  readonly mode: ExecutionMode;
  readonly framework: ExecutionFrameworkId;
  readonly runKind: TestExecutionRequest['runKind'];
  readonly environment: ExecutionEnvironmentDescriptor;
  readonly compilation: TestCompilationResult;
  readonly attempts: readonly TestExecutionAttempt[];
  readonly tests: readonly RuntimeTestResult[];
  readonly failureClassifications: readonly TestFailureClassification[];
  readonly mutationResults: readonly MutationExecutionResult[];
  readonly mutationSummary?: MutationEffectivenessSummary;
  readonly stability?: StabilityEvaluationResult;
  readonly quality?: TestQualityReport;
  readonly evidence: readonly ExecutionEvidenceReference[];
  readonly diagnostics: readonly ExecutionDiagnostic[];
  readonly budget: ExecutionBudgetUsage;
  readonly originalSourceIntegrityPreserved: boolean;
  readonly requirementSatisfactionClaim: 'unverified';
  readonly approvedRequirementsMutated: false;
  readonly automaticRepairPerformed: false;
  readonly limitations: readonly string[];
  readonly counts: {
    readonly passed: number;
    readonly failed: number;
    readonly skipped: number;
    readonly notExecuted: number;
  };
  readonly volatileTelemetry?: {
    readonly hostRunnerInvocations: number;
    readonly dockerInvocations: number;
  };
}