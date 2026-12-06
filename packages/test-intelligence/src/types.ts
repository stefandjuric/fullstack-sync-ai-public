import type {
  ConfidenceLevel,
  EvidenceReference,
  SourceSpanRef,
} from '@fssync/docs';
import type {
  COMPATIBLE_DOCUMENTATION_SCHEMA_VERSION,
  COMPATIBLE_GRAPH_SCHEMA_VERSION,
  COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
  TEST_INTELLIGENCE_SCHEMA_VERSION,
} from './schema-version.js';

export type { ConfidenceLevel, EvidenceReference, SourceSpanRef };

/** Framework ids recognized in the data model — not proof of analyzer support. */
export const TEST_FRAMEWORK_IDS = [
  'vitest',
  'jest',
  'react-testing-library',
  'xunit',
  'nunit',
  'mstest',
  'playwright',
  'unknown',
  'unsupported',
] as const;
export type TestFrameworkId = (typeof TEST_FRAMEWORK_IDS)[number];

/**
 * Analyzer/support status for a framework id present in the model.
 * Model support ≠ analyzer implementation.
 */
export const TEST_FRAMEWORK_SUPPORT_STATUSES = [
  'model-only',
  'partial-observation',
  'planned-adapter',
  'unsupported',
] as const;
export type TestFrameworkSupportStatus = (typeof TEST_FRAMEWORK_SUPPORT_STATUSES)[number];

export const TEST_DISCOVERY_STATUSES = [
  'manually-constructed',
  'observed-static',
  'partial',
  'ambiguous-identity',
  'unsupported-dynamic',
  'unresolved',
] as const;
export type TestDiscoveryStatus = (typeof TEST_DISCOVERY_STATUSES)[number];

export const TEST_ASSOCIATION_CLASSIFICATIONS = [
  'DIRECT_STATIC_EVIDENCE',
  'INDIRECT_STATIC_EVIDENCE',
  'INFERRED',
  'HUMAN_REVIEWED',
  'PROPOSED',
  'REJECTED',
  'STALE',
  'AMBIGUOUS',
  'UNRESOLVED',
] as const;
export type TestAssociationClassification = (typeof TEST_ASSOCIATION_CLASSIFICATIONS)[number];

export const TEST_ASSOCIATION_REVIEW_STATUSES = [
  'not-reviewed',
  'proposed',
  'accepted',
  'rejected',
  'stale',
  'unresolved',
] as const;
export type TestAssociationReviewStatus = (typeof TEST_ASSOCIATION_REVIEW_STATUSES)[number];

/**
 * F10.3 relationship dimension — orthogonal to classification / review / freshness.
 * Adapt to these rather than inventing parallel association records.
 */
export const TEST_RELATIONSHIP_TYPES = [
  'invokes-symbol',
  'renders-component',
  'renders-hook',
  'calls-api-operation',
  'asserts-observed-outcome',
  'related-to-business-rule',
  'related-to-feature',
  'related-to-requirement-revision',
  'indirect-dependency',
  'mock-interaction',
  'setup-only',
  'unresolved',
] as const;
export type TestRelationshipType = (typeof TEST_RELATIONSHIP_TYPES)[number];

/**
 * Role of a resolved invocation relative to the test — not every call is SUT.
 */
export const TEST_SUBJECT_ROLES = [
  'subject-under-test',
  'setup-helper',
  'fixture-factory',
  'mock-dependency',
  'assertion-helper',
  'cleanup',
  'unresolved',
] as const;
export type TestSubjectRole = (typeof TEST_SUBJECT_ROLES)[number];

/**
 * Behavioral evidence strength for assertion-level relationships.
 * Structural association alone must not be collapsed into verification.
 */
export const BEHAVIORAL_EVIDENCE_KINDS = [
  'structural-only',
  'assertion-outcome-supported',
  'potential-behavioral',
  'ambiguous',
  'unsupported-semantic',
] as const;
export type BehavioralEvidenceKind = (typeof BEHAVIORAL_EVIDENCE_KINDS)[number];

export const TEST_SUBJECT_KINDS = [
  'function',
  'react-component',
  'react-hook',
  'api-operation',
  'aspnet-endpoint',
  'backend-service',
  'dto',
  'validation-rule',
  'authorization-rule',
  'ownership-restriction',
  'state-transition',
  'persistence-behavior',
  'business-rule',
  'feature',
  'approved-requirement',
  'graph-node',
  'other',
  'unresolved',
] as const;
export type TestSubjectKind = (typeof TEST_SUBJECT_KINDS)[number];

export const ASSERTION_CATEGORIES = [
  'equality',
  'truthiness',
  'exception',
  'http-status',
  'response-shape',
  'state',
  'side-effect',
  'mock-interaction',
  'ui-behavior',
  'authorization',
  'validation',
  'other',
  'unresolved',
  'unsupported',
] as const;
export type AssertionCategory = (typeof ASSERTION_CATEGORIES)[number];

export const ASSERTION_POLARITIES = ['positive', 'negative', 'unknown'] as const;
export type AssertionPolarity = (typeof ASSERTION_POLARITIES)[number];

export const ASSERTION_ANALYSIS_CLASSIFICATIONS = [
  'observed-source',
  'partially-resolved',
  'unresolved-semantics',
  'unsupported-framework',
  'manually-constructed',
] as const;
export type AssertionAnalysisClassification = (typeof ASSERTION_ANALYSIS_CLASSIFICATIONS)[number];

export const TEST_LEVELS = [
  'UNIT',
  'COMPONENT',
  'CONTRACT',
  'INTEGRATION',
  'END_TO_END',
  'UNKNOWN',
] as const;
export type TestLevel = (typeof TEST_LEVELS)[number];

export const TEST_RISK_DIMENSIONS = [
  'authorization',
  'ownership',
  'financial-correctness',
  'data-integrity',
  'state-transitions',
  'workflow-correctness',
  'api-compatibility',
  'persistence',
  'concurrency',
  'error-handling',
  'user-visible-behavior',
  'other',
  'unknown',
] as const;
export type TestRiskDimension = (typeof TEST_RISK_DIMENSIONS)[number];

export const TEST_SCENARIO_ORIGINS = [
  'human-approved-requirement',
  'observed-business-rule',
  'api-contract',
  'explicit-source-condition',
  'human-authored-test-plan',
  'future-risk-based-planning',
  'other',
] as const;
export type TestScenarioOrigin = (typeof TEST_SCENARIO_ORIGINS)[number];

export const TEST_SCENARIO_REVIEW_STATUSES = [
  'proposed',
  'accepted',
  'rejected',
  'deferred',
  'unresolved',
] as const;
export type TestScenarioReviewStatus = (typeof TEST_SCENARIO_REVIEW_STATUSES)[number];

/**
 * Execution outcome. Static discovery MUST NOT emit PASSED or FAILED.
 */
export const TEST_EXECUTION_STATUSES = [
  'NOT_EXECUTED',
  'PASSED',
  'FAILED',
  'SKIPPED',
  'ERROR',
  'UNKNOWN',
] as const;
export type TestExecutionStatus = (typeof TEST_EXECUTION_STATUSES)[number];

export const TEST_DIAGNOSTIC_SEVERITIES = ['info', 'warning', 'error'] as const;
export type TestDiagnosticSeverity = (typeof TEST_DIAGNOSTIC_SEVERITIES)[number];

/**
 * Coverage terminology buckets — never collapse into a single percentage claim.
 * Presence of associations is not requirement satisfaction or execution success.
 */
export const TEST_COVERAGE_FACETS = [
  'test-inventory',
  'static-associations',
  'assertion-evidence',
  'scenario-association',
  'requirement-traceability',
  'execution-results',
  'instrumented-code-coverage',
  'mutation-testing',
  'requirement-satisfaction',
] as const;
export type TestCoverageFacet = (typeof TEST_COVERAGE_FACETS)[number];

export interface TestFrameworkReference {
  readonly id: TestFrameworkId;
  readonly displayName: string;
  /** Model may list frameworks before adapters exist. */
  readonly supportStatus: TestFrameworkSupportStatus;
  readonly notes?: string;
}

export interface ParameterizedTestMetadata {
  readonly isParameterized: true;
  readonly theoryOrEachLabel?: string;
  readonly parameterNames?: readonly string[];
  /** Stable fingerprint of parameter shape — not runtime values. */
  readonly parameterShapeFingerprint?: string;
  readonly caseCountKnown?: number;
  readonly unresolvedReason?: string;
}

/**
 * Static declaration modifiers (F10.2). Never imply execution outcomes.
 * `skipped`/`todo` are source metadata, not SKIPPED/PASSED execution status.
 */
export interface TestStaticModifiers {
  readonly skipped?: boolean;
  readonly focused?: boolean;
  readonly todo?: boolean;
  readonly concurrent?: boolean;
}

export const TEST_LIFECYCLE_KINDS = [
  'beforeEach',
  'beforeAll',
  'afterEach',
  'afterAll',
  'constructor',
  'setup',
  'teardown',
  'fixture-interface',
  'other',
] as const;
export type TestLifecycleKind = (typeof TEST_LIFECYCLE_KINDS)[number];

export interface TestLifecycleObservation {
  readonly id: string;
  readonly kind: TestLifecycleKind;
  readonly suiteId?: string;
  readonly file: string;
  readonly symbolName?: string;
  readonly span?: SourceSpanRef;
  readonly evidenceIds: readonly string[];
  readonly limitations?: readonly string[];
}

export const TEST_INVOCATION_KINDS = [
  'render',
  'hook-render',
  'user-event',
  'mock-setup',
  'mock-return',
  'mock-verify',
  'function-call',
  'http-request',
  'service-call',
  'unresolved',
] as const;
export type TestInvocationKind = (typeof TEST_INVOCATION_KINDS)[number];

export interface TestInvocationObservation {
  readonly id: string;
  readonly testCaseId: string | null;
  readonly kind: TestInvocationKind;
  readonly expression: string;
  readonly file: string;
  readonly span?: SourceSpanRef;
  readonly evidenceIds: readonly string[];
  readonly limitations?: readonly string[];
}

/** Per-capability support reported separately from model framework ids. */
export interface TestFrameworkSupportMatrixEntry {
  readonly frameworkId: TestFrameworkId;
  readonly fileDiscovery: 'supported' | 'partial' | 'unsupported';
  readonly suiteDiscovery: 'supported' | 'partial' | 'unsupported';
  readonly testCaseDiscovery: 'supported' | 'partial' | 'unsupported';
  readonly parameterizedDeclarations: 'supported' | 'partial' | 'unsupported';
  readonly assertions: 'supported' | 'partial' | 'unsupported';
  readonly setupObservations: 'supported' | 'partial' | 'unsupported';
  readonly invocationObservations: 'supported' | 'partial' | 'unsupported';
  readonly mockInteractions: 'supported' | 'partial' | 'unsupported';
  readonly unsupportedDynamicBehavior: 'explicit' | 'partial' | 'unsupported';
  readonly notes?: string;
}

export interface TestSuiteRecord {
  readonly id: string;
  readonly revision: number;
  readonly name: string;
  readonly framework: TestFrameworkId;
  readonly projectId: string;
  readonly file?: string;
  readonly symbolName?: string;
  readonly parentSuiteId?: string;
  readonly testCaseIds: readonly string[];
  readonly analysisLimitations?: readonly string[];
}

/**
 * Stable logical test identity is independent of volatile line numbers when
 * framework + project + suite + name (+ parameterized fingerprint) are known.
 * Do not invent identity when evidence is insufficient — use ambiguous/unresolved discovery status.
 */
export interface TestCaseRecord {
  readonly id: string;
  readonly revision: number;
  readonly logicalKey: string;
  readonly name: string;
  readonly framework: TestFrameworkId;
  readonly projectId: string;
  readonly suiteId?: string;
  readonly file: string;
  readonly symbolName: string;
  readonly span?: SourceSpanRef;
  readonly contentHash?: string;
  readonly sourceSnapshotId: string;
  readonly parameterized?: ParameterizedTestMetadata;
  /** F10.2 additive static modifiers — not execution results. */
  readonly staticModifiers?: TestStaticModifiers;
  readonly discoveryStatus: TestDiscoveryStatus;
  readonly assertionIds: readonly string[];
  readonly subjectRefIds: readonly string[];
  readonly evidenceIds: readonly string[];
  /** Optional graph TEST or FUNCTION(role=test) node id. */
  readonly graphNodeId?: string;
  /**
   * Always discovered-only at the docs bridge. Never claim full coverage or satisfaction.
   */
  readonly coverageClaim: 'discovered-only';
  readonly proposedTestLevel?: TestLevel;
  readonly analysisLimitations?: readonly string[];
}

export interface TestAssertionRecord {
  readonly id: string;
  readonly testCaseId: string;
  readonly category: AssertionCategory;
  readonly polarity: AssertionPolarity;
  readonly target?: string;
  readonly expectedValueOrCondition?: string;
  readonly actualExpression?: string;
  readonly expectedException?: string;
  readonly expectedHttpStatus?: number;
  readonly expectedResponseShape?: string;
  readonly expectedState?: string;
  readonly expectedSideEffect?: string;
  readonly expectedMockInteraction?: string;
  readonly expectedUiBehavior?: string;
  readonly evidenceIds: readonly string[];
  readonly analysisClassification: AssertionAnalysisClassification;
  readonly unresolvedReason?: string;
  readonly analysisLimitations?: readonly string[];
}

/**
 * Potential tested subject. Reuses canonical graph / docs identities via opaque ids.
 * A test may have zero or many subjects; subjects need not have feature membership.
 */
export interface TestSubjectReference {
  readonly id: string;
  readonly kind: TestSubjectKind;
  /** Canonical id: graph node, rule:, feat:, req:, operation:METHOD path, etc. */
  readonly canonicalId: string;
  readonly displayName?: string;
  readonly graphNodeId?: string;
  readonly featureId?: string;
  readonly businessRuleId?: string;
  readonly requirementId?: string;
  readonly apiOperation?: string;
  readonly unresolvedReason?: string;
}

/**
 * Pointer into Living Documentation `EvidenceReference` store (by id).
 * Prefer docs evidence over duplicating large snippets.
 */
export interface TestEvidenceReference {
  readonly id: string;
  readonly evidenceId: string;
  readonly role: 'assertion' | 'subject' | 'setup' | 'identity' | 'execution' | 'other';
  readonly note?: string;
}

/**
 * Association between a test and a subject.
 * Never proof that all subject behavior is tested, nor that a requirement is satisfied.
 *
 * F10.3 additive optional fields deepen evidence-backed traceability without a schema bump.
 */
export interface TestAssociationRecord {
  readonly id: string;
  readonly testCaseId: string;
  readonly subjectRefId: string;
  readonly classification: TestAssociationClassification;
  readonly reviewStatus: TestAssociationReviewStatus;
  readonly reason: string;
  readonly evidenceIds: readonly string[];
  /**
   * Containing Test Intelligence snapshot's sourceSnapshotId (referential integrity).
   * When a preserved historical association is merged into a newer snapshot, this is
   * rewritten to the current containing snapshot id. See `originalSourceSnapshotId`.
   */
  readonly sourceSnapshotId: string;
  /**
   * F10.4 additive: original association/source snapshot identity when
   * `sourceSnapshotId` was normalized to the containing snapshot for validation.
   * Evidence record identities (`evidenceIds`) are never rewritten.
   */
  readonly originalSourceSnapshotId?: string;
  readonly reviewedBy?: string;
  readonly reviewedAt?: string;
  readonly freshness: 'current' | 'stale' | 'historical' | 'unknown';
  readonly analysisLimitations?: readonly string[];
  /**
   * Explicit non-claim: associations never assert requirement satisfaction.
   */
  readonly satisfactionClaim: 'unverified';
  /** F10.3: relationship dimension (invokes / renders / rule / feature / …). */
  readonly relationshipType?: TestRelationshipType;
  /** F10.3: assertion-level ownership when the link is assertion-scoped. */
  readonly assertionId?: string;
  /** F10.3: role of the subject relative to the test body. */
  readonly subjectRole?: TestSubjectRole;
  /** F10.3: behavioral comparison strength when assertion evidence is present. */
  readonly behavioralEvidenceKind?: BehavioralEvidenceKind;
  /** F10.3: approved requirement revision when relating to a requirement. */
  readonly requirementRevision?: number;
  /** F10.3: bounded indirect path of canonical / graph ids (direct → … → subject). */
  readonly relationshipPath?: readonly string[];
  /** F10.3: unresolved / ambiguous candidate canonical ids preserved for review. */
  readonly candidateCanonicalIds?: readonly string[];
}

/**
 * Future-compatible scenario. An inferred/proposed scenario is NOT an approved requirement.
 */
export interface TestScenarioRecord {
  readonly id: string;
  readonly revision: number;
  readonly title: string;
  readonly origin: TestScenarioOrigin;
  readonly relatedBusinessRuleIds: readonly string[];
  readonly relatedRequirementIds: readonly string[];
  readonly relatedImplementationEvidenceIds: readonly string[];
  readonly preconditions?: readonly string[];
  readonly actor?: string;
  readonly input?: string;
  readonly trigger?: string;
  readonly expectedOutcome?: string;
  readonly rejectedOutcome?: string;
  readonly boundaryConditions?: readonly string[];
  readonly riskDimensions: readonly TestRiskDimension[];
  readonly proposedTestLevel: TestLevel;
  readonly associatedTestCaseIds: readonly string[];
  readonly reviewStatus: TestScenarioReviewStatus;
  readonly analysisLimitations?: readonly string[];
  /** Distinguishes from ApprovedRequirement — never auto-promoted. */
  readonly normativeStatus: 'not-a-requirement';
}

/**
 * Historical or future execution evidence. Static discovery must leave status NOT_EXECUTED
 * or omit execution refs entirely. PASSED/FAILED require an authorized runner (not F10.1).
 */
export interface TestExecutionReference {
  readonly id: string;
  readonly testRunId: string;
  readonly testCaseId: string;
  readonly sourceSnapshotId: string;
  readonly framework: TestFrameworkId;
  readonly selection?: string;
  readonly environment?: string;
  readonly status: TestExecutionStatus;
  readonly durationMs?: number;
  readonly failureEvidenceIds?: readonly string[];
  readonly executedAt?: string;
  readonly runnerProvenance?: string;
  readonly executionLimitations?: readonly string[];
  /** True when this record was authored for foundation tests, not produced by a runner. */
  readonly manuallyConstructed?: true;
}

export interface TestAnalysisDiagnostic {
  readonly id: string;
  readonly severity: TestDiagnosticSeverity;
  readonly code: string;
  readonly message: string;
  readonly testCaseId?: string;
  readonly subjectRefId?: string;
  readonly associationId?: string;
  readonly analysisLimitations?: readonly string[];
}

/**
 * Faceted completeness — never a single aggregate coverage percentage.
 */
export interface TestAnalysisCoverage {
  readonly facets: Readonly<Partial<Record<TestCoverageFacet, {
    readonly present: boolean;
    readonly count?: number;
    readonly notes?: string;
  }>>>;
  /**
   * Forbidden claims stay explicit so validators can reject fabricated coverage language.
   */
  readonly forbiddenClaims: {
    readonly featureFullyTested: false;
    readonly requirementSatisfied: false;
    readonly businessRuleCompletelyCovered: false;
    readonly associatedTestPasses: false;
    readonly aggregateCoveragePercent: null;
  };
}

export interface TestIntelligenceSummary {
  readonly suiteCount: number;
  readonly testCaseCount: number;
  readonly assertionCount: number;
  readonly associationCount: number;
  readonly unassignedTestCount: number;
  readonly ambiguousAssociationCount: number;
  readonly scenarioCount: number;
  readonly executionReferenceCount: number;
  readonly manuallyConstructedRecordCount: number;
  readonly frameworkIds: readonly TestFrameworkId[];
  readonly notes?: readonly string[];
}

export interface TestIntelligenceSnapshotIdentity {
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
}

export interface TestIntelligenceCompatibility {
  readonly graphSchemaVersion: typeof COMPATIBLE_GRAPH_SCHEMA_VERSION | string;
  readonly documentationSchemaVersion: typeof COMPATIBLE_DOCUMENTATION_SCHEMA_VERSION | string;
  readonly sourceChunkSchemaVersion?: typeof COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION | string;
  readonly analyzerCompatibilityNotes?: readonly string[];
}

export interface TestAnalysisConfiguration {
  readonly includeManuallyConstructed: boolean;
  readonly frameworks: readonly TestFrameworkReference[];
  readonly notes?: readonly string[];
}

export interface TestAnalysisCompleteness {
  readonly staticDiscovery: 'none' | 'partial' | 'fixture-only' | 'full';
  readonly assertionExtraction: 'none' | 'partial' | 'fixture-only';
  readonly associations: 'none' | 'partial' | 'fixture-only';
  readonly execution: 'none' | 'historical-refs-only';
  readonly limitations: readonly string[];
}

/**
 * Versioned Test Intelligence snapshot.
 * Observed assertions, approved requirements, proposed scenarios, and execution
 * results remain separate populations.
 */
export interface TestIntelligenceSnapshot {
  readonly schemaVersion: typeof TEST_INTELLIGENCE_SCHEMA_VERSION;
  readonly identity: TestIntelligenceSnapshotIdentity;
  readonly compatibility: TestIntelligenceCompatibility;
  readonly configuration: TestAnalysisConfiguration;
  readonly completeness: TestAnalysisCompleteness;
  readonly frameworks: readonly TestFrameworkReference[];
  readonly suites: readonly TestSuiteRecord[];
  readonly testCases: readonly TestCaseRecord[];
  readonly assertions: readonly TestAssertionRecord[];
  readonly subjects: readonly TestSubjectReference[];
  readonly evidenceLinks: readonly TestEvidenceReference[];
  /** Reused Living Documentation evidence records (by id). */
  readonly evidence: readonly EvidenceReference[];
  readonly associations: readonly TestAssociationRecord[];
  readonly scenarios: readonly TestScenarioRecord[];
  readonly executionReferences: readonly TestExecutionReference[];
  readonly diagnostics: readonly TestAnalysisDiagnostic[];
  /** F10.2 additive lifecycle observations (declaration-only). */
  readonly lifecycleObservations?: readonly TestLifecycleObservation[];
  /** F10.2 additive invocation / arrange-act observations. */
  readonly invocationObservations?: readonly TestInvocationObservation[];
  /** F10.2 framework capability matrix (separate from model framework ids). */
  readonly frameworkSupportMatrix?: readonly TestFrameworkSupportMatrixEntry[];
  readonly coverage: TestAnalysisCoverage;
  readonly summary: TestIntelligenceSummary;
  /**
   * Optional embedded approved requirement statements for fixture contrast only.
   * Authoritative store remains `@fssync/docs`. Never mutated by test analysis.
   */
  readonly approvedRequirementSnapshots?: readonly {
    readonly id: string;
    readonly revision: number;
    readonly statement: string;
    readonly acceptanceCriteria: readonly string[];
    readonly status: 'approved';
  }[];
  /**
   * Optional observed implementation rules for fixture contrast (not approved).
   */
  readonly observedImplementationRules?: readonly {
    readonly id: string;
    readonly description: string;
    readonly observationClassification: 'observed' | 'inferred' | 'unknown' | 'unresolved';
    readonly approvalStatus: 'not-applicable';
  }[];
}

/** Volatile timings kept outside deterministic semantic content. */
export interface TestIntelligenceExecutionMetadata {
  readonly analyzedAt: string;
  readonly durationMs?: number;
  readonly host?: string;
}

export interface TestIntelligenceArtifact {
  readonly snapshot: TestIntelligenceSnapshot;
  readonly executionMetadata?: TestIntelligenceExecutionMetadata;
}
