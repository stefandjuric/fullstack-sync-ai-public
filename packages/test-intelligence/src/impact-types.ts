import type { ChangeImpact, ImpactRelation, ProjectGraphSnapshot } from '@fssync/core';
import type { DocumentationChangeSet, DriftFinding, EvidenceReference } from '@fssync/docs';
import type { TestAssociationRecord, TestIntelligenceSnapshot } from './types.js';
import type { TraceabilityGraphView, TraceabilitySourceCatalogEntry } from './traceability-types.js';

/** F10.4 Test Impact Analysis contract schema (additive; TI snapshot stays 1.0.0). */
export const TEST_IMPACT_SCHEMA_VERSION = '1.0.0' as const;

export const TEST_IMPACT_CLASSIFICATIONS = [
  'DIRECTLY_AFFECTED',
  'INDIRECTLY_AFFECTED',
  'POTENTIALLY_AFFECTED',
  'TEST_SOURCE_CHANGED',
  'HISTORICALLY_ASSOCIATED',
  'UNRESOLVED_IMPACT',
  'NO_IMPACT_IDENTIFIED',
] as const;
export type TestImpactClassification = (typeof TEST_IMPACT_CLASSIFICATIONS)[number];

export const TEST_IMPACT_REASONS = [
  'changed-subject-directly-associated',
  'changed-assertion',
  'changed-test-declaration',
  'changed-test-file',
  'changed-shared-test-fixture',
  'graph-dependent-subject-associated',
  'changed-api-operation',
  'changed-business-rule',
  'changed-feature',
  'changed-requirement-revision',
  'documentation-changeset',
  'documentation-drift',
  'deleted-subject-historically-associated',
  'renamed-subject-mapped',
  'added-subject-insufficient-associations',
  'formatting-only-no-behavioral-impact',
  'stale-traceability',
  'incomplete-analysis',
  'incompatible-snapshots',
  'cross-project-rejected',
  'ambiguous-symbol',
  'import-only-not-confirmed',
  'global-config-or-dependency-change',
  'mock-not-backend-verification',
  'removed-test-not-executable',
  'broader-verification-recommended',
] as const;
export type TestImpactReasonCode = (typeof TEST_IMPACT_REASONS)[number];

export const IMPACT_COMPATIBILITY_STATES = [
  'compatible',
  'partially-compatible',
  'stale',
  'incompatible',
  'incomplete',
  'unavailable',
] as const;
export type ImpactCompatibilityState = (typeof IMPACT_COMPATIBILITY_STATES)[number];

export const IMPACT_PATH_KINDS = [
  'direct-dependency',
  'indirect-dependency',
  'shared-dependency',
  'ambiguous-dependency',
  'unresolved-dependency',
  'test-source',
  'historical',
  'documentation',
  'requirement-revision',
] as const;
export type ImpactPathKind = (typeof IMPACT_PATH_KINDS)[number];

export const SELECTION_CATEGORIES = [
  'recommended-direct',
  'recommended-indirect',
  'potential-review',
  'changed-test-declaration',
  'broader-suite-verification',
  'historical-or-unavailable',
  'removed-test',
] as const;
export type TestSelectionCategory = (typeof SELECTION_CATEGORIES)[number];

/** Caller-supplied or `analyzeChangeImpact` result reused without re-walking. */
export interface PrecomputedGraphImpact {
  readonly seedNodeId: string;
  readonly impact: ChangeImpact;
}

export interface ChangedRequirementRevision {
  readonly requirementId: string;
  readonly revision: number;
  readonly previousRevision?: number;
}

export interface CanonicalRename {
  readonly fromCanonicalId: string;
  readonly toCanonicalId: string;
  /** Only high-confidence mappings from existing identity infrastructure are accepted. */
  readonly confidence: 'high';
}

/**
 * Supported change description. Prefer explicit caller-provided identities and
 * existing change-detection / graph-impact artifacts over git-only diffs.
 */
export interface TestImpactChangeInput {
  readonly changeId: string;
  readonly changedFiles?: readonly string[];
  readonly changedCanonicalSymbols?: readonly string[];
  readonly changedApiOperations?: readonly string[];
  readonly changedBusinessRuleIds?: readonly string[];
  readonly changedFeatureIds?: readonly string[];
  readonly changedRequirementRevisions?: readonly ChangedRequirementRevision[];
  readonly changedTestFiles?: readonly string[];
  readonly changedTestCaseIds?: readonly string[];
  readonly changedAssertionIds?: readonly string[];
  readonly changedSharedTestFixtureIds?: readonly string[];
  readonly deletedCanonicalSymbols?: readonly string[];
  readonly renamedCanonicalSymbols?: readonly CanonicalRename[];
  readonly addedCanonicalSymbols?: readonly string[];
  readonly removedTestCaseIds?: readonly string[];
  /** Formatting-only paths — must not produce confirmed behavioral impact. */
  readonly formattingOnlyFiles?: readonly string[];
  readonly graphImpactResults?: readonly PrecomputedGraphImpact[];
  readonly documentationChangeSet?: DocumentationChangeSet;
  readonly driftFindings?: readonly DriftFinding[];
  readonly globalConfigChanged?: boolean;
  readonly unsupportedDependencyChange?: boolean;
  readonly incompleteCurrentAnalysis?: boolean;
  readonly notes?: readonly string[];
}

export interface TestImpactOptions {
  readonly maxGraphDepth?: number;
  readonly maxFanOut?: number;
  /** Defaults to `semantic` — IMPORTS alone never confirm impact. */
  readonly graphRelation?: ImpactRelation;
  readonly includeHistoricalAssociations?: boolean;
  readonly projectionLimit?: number;
}

export interface TestImpactRequest {
  readonly schemaVersion: typeof TEST_IMPACT_SCHEMA_VERSION;
  readonly projectId: string;
  readonly baselineSourceSnapshotId: string;
  readonly currentSourceSnapshotId: string;
  readonly change: TestImpactChangeInput;
  /** Current (or sole) Test Intelligence snapshot with F10.3 associations. */
  readonly testIntelligence: TestIntelligenceSnapshot;
  readonly baselineTestIntelligence?: TestIntelligenceSnapshot;
  /**
   * Existing project dependency graph. When present, `analyzeChangeImpact` is reused.
   * Do not invent a second graph store.
   */
  readonly graph?: ProjectGraphSnapshot;
  readonly baselineGraph?: ProjectGraphSnapshot;
  /**
   * Optional lightweight graph view (F10.3 fixture). Edges are reversed into a
   * temporary ProjectGraphSnapshot before calling `analyzeChangeImpact`.
   */
  readonly traceabilityGraph?: TraceabilityGraphView;
  readonly sourceCatalog?: readonly TraceabilitySourceCatalogEntry[];
  readonly documentationEvidence?: readonly EvidenceReference[];
  readonly options?: TestImpactOptions;
}

export interface ImpactCompatibilityReport {
  readonly state: ImpactCompatibilityState;
  readonly notes: readonly string[];
  readonly blockers: readonly string[];
  readonly graph: ImpactCompatibilityState;
  readonly testIntelligence: ImpactCompatibilityState;
  readonly documentation: ImpactCompatibilityState;
}

export interface TestImpactPath {
  readonly kind: ImpactPathKind;
  readonly steps: readonly string[];
  readonly edgeTypes?: readonly string[];
  readonly sharedInfrastructure?: boolean;
  readonly limitations?: readonly string[];
}

export interface AffectedAssertionReference {
  readonly assertionId: string;
  readonly testCaseId: string;
  readonly associationId?: string;
  readonly reasonCodes: readonly TestImpactReasonCode[];
  readonly behavioralEvidenceKind?: string;
  readonly limitations?: readonly string[];
}

export interface TestImpactFinding {
  readonly id: string;
  readonly classification: TestImpactClassification;
  readonly testCaseId?: string;
  readonly testName?: string;
  readonly subjectCanonicalId?: string;
  readonly associationId?: string;
  readonly assertionIds: readonly string[];
  readonly apiOperationIds: readonly string[];
  readonly businessRuleIds: readonly string[];
  readonly featureIds: readonly string[];
  readonly requirementKeys: readonly string[];
  readonly reasonCodes: readonly TestImpactReasonCode[];
  readonly reasons: readonly string[];
  readonly paths: readonly TestImpactPath[];
  readonly evidenceIds: readonly string[];
  readonly freshness: 'current' | 'stale' | 'historical' | 'unknown';
  readonly originalSourceSnapshotId?: string;
  readonly satisfactionClaim: 'unverified';
  readonly executionStatusClaim: null;
  readonly limitations: readonly string[];
}

export interface TestSelectionRecommendation {
  readonly testCaseId: string;
  readonly testName?: string;
  readonly category: TestSelectionCategory;
  readonly classification: TestImpactClassification;
  readonly reasonCodes: readonly TestImpactReasonCode[];
  readonly reasons: readonly string[];
  readonly findingIds: readonly string[];
  readonly executable: boolean;
  readonly limitations: readonly string[];
}

export interface ImpactAnalysisCoverage {
  readonly changedSubjectsResolved: number;
  readonly changedSubjectsUnresolved: number;
  readonly findingsCount: number;
  readonly directlyAffectedTests: number;
  readonly indirectlyAffectedTests: number;
  readonly potentiallyAffectedTests: number;
  readonly unresolvedPaths: number;
  readonly recommendedTests: number;
  readonly removedTestsReported: number;
  readonly broaderVerificationRecommended: boolean;
  readonly analysisComplete: boolean;
  readonly notes: readonly string[];
}

export interface ImpactAnalysisDiagnostic {
  readonly code: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
  readonly relatedIds?: readonly string[];
}

/** Volatile timings — never mixed into deterministic semantic report identity. */
export interface TestImpactExecutionMetrics {
  readonly changeNormalizationMs?: number;
  readonly graphImpactMs?: number;
  readonly traceabilityLookupMs?: number;
  readonly documentationLookupMs?: number;
  readonly reportAssemblyMs?: number;
  readonly totalAnalysisMs?: number;
  readonly traversedNodes?: number;
  readonly traversedEdges?: number;
  readonly candidateTests?: number;
  readonly selectedTests?: number;
  readonly serializedReportBytes?: number;
}

export interface TestImpactReport {
  readonly schemaVersion: typeof TEST_IMPACT_SCHEMA_VERSION;
  readonly projectId: string;
  readonly changeId: string;
  readonly baselineSourceSnapshotId: string;
  readonly currentSourceSnapshotId: string;
  readonly testIntelligenceSnapshotId: string;
  readonly compatibility: ImpactCompatibilityReport;
  readonly completeness: 'complete' | 'partial' | 'blocked' | 'incomplete';
  readonly note: string;
  readonly findings: readonly TestImpactFinding[];
  readonly recommendations: readonly TestSelectionRecommendation[];
  readonly affectedAssertions: readonly AffectedAssertionReference[];
  readonly unresolvedPaths: readonly TestImpactPath[];
  readonly coverage: ImpactAnalysisCoverage;
  readonly diagnostics: readonly ImpactAnalysisDiagnostic[];
  readonly associationsConsulted: readonly Pick<
    TestAssociationRecord,
    'id' | 'testCaseId' | 'subjectRefId' | 'freshness' | 'originalSourceSnapshotId'
  >[];
  /** Present only when caller asks; never part of semantic equality. */
  readonly executionMetrics?: TestImpactExecutionMetrics;
}

export interface BoundedImpactProjection<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
  readonly omittedCount: number;
  readonly nextOffset: number | null;
  readonly snapshotIdentity: {
    readonly projectId: string;
    readonly changeId: string;
    readonly testIntelligenceSourceSnapshotId: string;
  };
  readonly completeness: TestImpactReport['completeness'];
}
