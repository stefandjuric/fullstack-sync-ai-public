import type {
  ApprovedRequirement,
  BusinessRuleRecord,
  EvidenceReference,
  FeatureRecord,
} from '@fssync/docs';
import type { TestImpactReport } from './impact-types.js';
import type {
  TestAssertionRecord,
  TestAssociationRecord,
  TestCaseRecord,
  TestIntelligenceSnapshot,
  TestScenarioRecord,
} from './types.js';

/** F10.5 Test Gap Detection contract schema (TI snapshot stays 1.0.0). */
export const TEST_GAP_SCHEMA_VERSION = '1.0.0' as const;

/**
 * Scenario origins are not equivalent authority.
 * A/B approved expectations ≠ C observed implementation ≠ F test-authored scenarios.
 */
export const GAP_SCENARIO_ORIGINS = [
  'approved-structured-acceptance',
  'approved-natural-language-requirement',
  'observed-business-rule',
  'api-contract',
  'explicit-source-condition',
  'human-authored-test-scenario',
] as const;
export type GapScenarioOrigin = (typeof GAP_SCENARIO_ORIGINS)[number];

export const GAP_SCENARIO_AUTHORITIES = [
  'approved-expectation',
  'observed-implementation',
  'api-contract',
  'test-authored',
  'derived-non-normative',
] as const;
export type GapScenarioAuthority = (typeof GAP_SCENARIO_AUTHORITIES)[number];

export const TEST_GAP_CLASSIFICATIONS = [
  'MATCHING_STATIC_ASSERTION_EVIDENCE',
  'PARTIAL_SCENARIO_EVIDENCE',
  'STRUCTURAL_TEST_ASSOCIATION_ONLY',
  'POTENTIAL_TEST_GAP',
  'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE',
  'CONFLICTING_TEST_EXPECTATION',
  'INSUFFICIENT_TEST_DISCOVERY',
  'STALE_EVIDENCE',
  'AMBIGUOUS_ASSOCIATION',
  'UNSUPPORTED_SEMANTIC_COMPARISON',
  'UNRESOLVED_SCENARIO',
] as const;
export type TestGapClassification = (typeof TEST_GAP_CLASSIFICATIONS)[number];

export const GAP_EVIDENCE_DIMENSIONS = [
  'input',
  'outcome',
  'actor',
  'state',
  'http-status',
  'exception',
  'persistence',
  'backend-enforcement',
  'authorization',
  'mock-boundary',
  'parameter-row',
] as const;
export type GapEvidenceDimension = (typeof GAP_EVIDENCE_DIMENSIONS)[number];

export const GAP_COMPATIBILITY_STATES = [
  'compatible',
  'partially-compatible',
  'stale',
  'incompatible',
  'incomplete',
  'unavailable',
] as const;
export type GapCompatibilityState = (typeof GAP_COMPATIBILITY_STATES)[number];

export const GAP_DERIVATION_METHODS = [
  'structured-acceptance-criterion',
  'natural-language-requirement-unresolved',
  'business-rule-condition',
  'numeric-boundary',
  'enum-or-literal-state',
  'required-field',
  'boolean-guard',
  'compound-bounded',
  'api-contract-constraint',
  'explicit-source-condition',
  'human-authored-scenario',
  'unresolved-boundary',
  'unsupported-semantics',
] as const;
export type GapDerivationMethod = (typeof GAP_DERIVATION_METHODS)[number];

export const GAP_LAYER_KINDS = [
  'frontend',
  'backend',
  'api-contract',
  'mock-interaction',
  'persistence',
  'unknown',
] as const;
export type GapLayerKind = (typeof GAP_LAYER_KINDS)[number];

export interface GapCompatibilityReport {
  readonly state: GapCompatibilityState;
  readonly notes: readonly string[];
  readonly blockers: readonly string[];
  readonly testIntelligence: GapCompatibilityState;
  readonly documentation: GapCompatibilityState;
  readonly impact: GapCompatibilityState;
}

export interface TestGapOptions {
  readonly maxScenariosPerSource?: number;
  readonly maxCompoundCombinations?: number;
  readonly projectionLimit?: number;
  readonly includeHumanAuthoredScenarios?: boolean;
  readonly includeApiContractScenarios?: boolean;
  /** When true, attach volatile timings (never part of semantic equality). */
  readonly includeExecutionMetrics?: boolean;
}

export interface TestGapScope {
  readonly businessRuleIds?: readonly string[];
  readonly featureIds?: readonly string[];
  readonly apiOperations?: readonly string[];
  readonly requirementKeys?: readonly string[];
  readonly scenarioIds?: readonly string[];
  /** Reuse F10.4 impacted subjects / rules / assertions when present. */
  readonly impactAware?: boolean;
}

export interface TestGapRequest {
  readonly schemaVersion: typeof TEST_GAP_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly testIntelligence: TestIntelligenceSnapshot;
  readonly businessRules?: readonly BusinessRuleRecord[];
  readonly features?: readonly FeatureRecord[];
  readonly requirements?: readonly ApprovedRequirement[];
  readonly documentationEvidence?: readonly EvidenceReference[];
  readonly documentationSnapshotId?: string;
  /** Optional F10.4 impact report for scoped / freshness-aware analysis. */
  readonly impactReport?: TestImpactReport;
  readonly existingScenarios?: readonly TestScenarioRecord[];
  readonly scope?: TestGapScope;
  readonly options?: TestGapOptions;
  readonly incompleteTestDiscovery?: boolean;
  readonly unsupportedFrameworkPresent?: boolean;
  readonly notes?: readonly string[];
}

export interface DerivedGapScenario {
  readonly id: string;
  readonly title: string;
  readonly origin: GapScenarioOrigin;
  readonly authority: GapScenarioAuthority;
  readonly derivationMethod: GapDerivationMethod;
  readonly relatedBusinessRuleIds: readonly string[];
  readonly relatedRequirementIds: readonly string[];
  readonly relatedRequirementRevision?: number;
  readonly relatedFeatureIds: readonly string[];
  readonly relatedApiOperations: readonly string[];
  readonly actor?: string;
  readonly preconditions: readonly string[];
  readonly input?: string;
  readonly trigger?: string;
  readonly expectedOrObservedOutcome?: string;
  readonly rejectedOutcome?: string;
  readonly conditionSubject?: string;
  readonly conditionKind?: string;
  readonly conditionValue?: string;
  readonly conditionRaw?: string;
  readonly boundaryKind?:
    | 'min-inclusive'
    | 'min-exclusive'
    | 'max-inclusive'
    | 'max-exclusive'
    | 'exact'
    | 'null-vs-non-null'
    | 'empty-vs-non-empty'
    | 'enum-member'
    | 'unresolved';
  readonly layer: GapLayerKind;
  readonly complementaryInvented: false;
  readonly derivationConfidence: 'high' | 'medium' | 'low' | 'unresolved';
  readonly evidenceIds: readonly string[];
  readonly analysisLimitations: readonly string[];
  /** Distinguishes from ApprovedRequirement — never auto-promoted. */
  readonly normativeStatus: 'not-a-requirement';
  readonly satisfactionClaim: 'unverified';
}

export interface ScenarioAssertionMatch {
  readonly assertionId: string;
  readonly testCaseId: string;
  readonly associationId?: string;
  readonly matchedDimensions: readonly GapEvidenceDimension[];
  readonly missingDimensions: readonly GapEvidenceDimension[];
  readonly inputSupported: boolean;
  readonly outcomeSupported: boolean;
  readonly conflictDetected: boolean;
  readonly conflictKind?:
    | 'approved-vs-test'
    | 'observed-vs-test'
    | 'potential-incomplete'
    | 'unsupported-comparison';
  readonly notes: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly freshness: 'current' | 'stale' | 'historical' | 'unknown';
  readonly originalSourceSnapshotId?: string;
  readonly layer: GapLayerKind;
  readonly parameterizedRowKnown?: boolean;
  readonly mockOnly?: boolean;
  readonly structuralOnly?: boolean;
}

export interface ScenarioEvidenceAssessment {
  readonly scenarioId: string;
  readonly classification: TestGapClassification;
  readonly candidateTestCaseIds: readonly string[];
  readonly candidateAssociationIds: readonly string[];
  readonly assertionMatches: readonly ScenarioAssertionMatch[];
  readonly matchingAssertionIds: readonly string[];
  readonly partialAssertionIds: readonly string[];
  readonly conflictingAssertionIds: readonly string[];
  readonly missingEvidenceDimensions: readonly GapEvidenceDimension[];
  readonly reasons: readonly string[];
  readonly limitations: readonly string[];
  readonly freshness: 'current' | 'stale' | 'historical' | 'unknown' | 'mixed';
  readonly satisfactionClaim: 'unverified';
  readonly executionStatusClaim: null;
}

export interface ScenarioDerivationDiagnostic {
  readonly code: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
  readonly relatedIds?: readonly string[];
}

export interface TestGapFinding {
  readonly id: string;
  readonly classification: TestGapClassification;
  readonly scenarioId: string;
  readonly scenarioOrigin: GapScenarioOrigin;
  readonly scenarioAuthority: GapScenarioAuthority;
  readonly relatedBusinessRuleIds: readonly string[];
  readonly relatedRequirementIds: readonly string[];
  readonly relatedRequirementRevision?: number;
  readonly relatedFeatureIds: readonly string[];
  readonly relatedApiOperations: readonly string[];
  readonly candidateTestCaseIds: readonly string[];
  readonly relevantAssertionIds: readonly string[];
  readonly missingEvidenceDimensions: readonly GapEvidenceDimension[];
  readonly evidenceIds: readonly string[];
  readonly reasons: readonly string[];
  readonly freshness: ScenarioEvidenceAssessment['freshness'];
  readonly originalSourceSnapshotIds: readonly string[];
  readonly layer: GapLayerKind;
  readonly satisfactionClaim: 'unverified';
  readonly executionStatusClaim: null;
  readonly limitations: readonly string[];
  /** Impact-aware annotation when an F10.4 report was supplied. */
  readonly impactContext?:
    | 'existing-potential-gap'
    | 'changed-scenario'
    | 'stale-after-change'
    | 'assertion-requires-review'
    | 'unaffected-scope';
}

export interface TestGapAnalysisCoverage {
  readonly derivedScenarioCount: number;
  readonly omittedScenarioCount: number;
  readonly truncatedDerivation: boolean;
  readonly unsupportedCombinationCount: number;
  readonly findingsCount: number;
  readonly matchingEvidenceCount: number;
  readonly partialEvidenceCount: number;
  readonly potentialGapCount: number;
  readonly conflictingExpectationCount: number;
  readonly unresolvedScenarioCount: number;
  readonly analysisComplete: boolean;
  readonly notes: readonly string[];
}

export interface TestGapSummary {
  readonly schemaVersion: typeof TEST_GAP_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly testIntelligenceSnapshotId: string;
  readonly documentationSnapshotId?: string;
  readonly completeness: 'complete' | 'partial' | 'blocked' | 'incomplete';
  readonly coverage: TestGapAnalysisCoverage;
  readonly classificationCounts: Readonly<Record<TestGapClassification, number>>;
  readonly note: string;
}

/** Volatile timings — never mixed into deterministic semantic report identity. */
export interface TestGapExecutionMetrics {
  readonly scenarioDerivationMs?: number;
  readonly candidateLookupMs?: number;
  readonly assertionComparisonMs?: number;
  readonly reportAssemblyMs?: number;
  readonly totalAnalysisMs?: number;
  readonly derivedScenarios?: number;
  readonly candidateTests?: number;
  readonly assertionComparisons?: number;
  readonly serializedReportBytes?: number;
}

export interface TestGapReport {
  readonly schemaVersion: typeof TEST_GAP_SCHEMA_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly testIntelligenceSnapshotId: string;
  readonly documentationSnapshotId?: string;
  readonly compatibility: GapCompatibilityReport;
  readonly completeness: 'complete' | 'partial' | 'blocked' | 'incomplete';
  readonly note: string;
  readonly derivedScenarios: readonly DerivedGapScenario[];
  readonly evidenceAssessments: readonly ScenarioEvidenceAssessment[];
  readonly findings: readonly TestGapFinding[];
  readonly derivationDiagnostics: readonly ScenarioDerivationDiagnostic[];
  readonly coverage: TestGapAnalysisCoverage;
  readonly summary: TestGapSummary;
  readonly associationsConsulted: readonly Pick<
    TestAssociationRecord,
    'id' | 'testCaseId' | 'subjectRefId' | 'freshness' | 'originalSourceSnapshotId'
  >[];
  readonly assertionsConsulted: readonly Pick<
    TestAssertionRecord,
    'id' | 'testCaseId' | 'category' | 'polarity'
  >[];
  readonly testsConsulted: readonly Pick<TestCaseRecord, 'id' | 'name' | 'discoveryStatus'>[];
  readonly executionMetrics?: TestGapExecutionMetrics;
}

export interface BoundedGapProjection<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
  readonly omittedCount: number;
  readonly nextOffset: number | null;
  readonly snapshotIdentity: {
    readonly projectId: string;
    readonly sourceSnapshotId: string;
    readonly testIntelligenceSourceSnapshotId: string;
  };
  readonly completeness: TestGapReport['completeness'];
}
