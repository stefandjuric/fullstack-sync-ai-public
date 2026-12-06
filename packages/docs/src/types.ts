import type {
  COMPATIBLE_GRAPH_SCHEMA_VERSION,
  COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
  DOCUMENTATION_SCHEMA_VERSION,
} from './schema-version.js';

/** Descriptive observation classification — never implies approval. */
export const OBSERVATION_CLASSIFICATIONS = [
  'observed',
  'inferred',
  'unknown',
  'unresolved',
] as const;
export type ObservationClassification = (typeof OBSERVATION_CLASSIFICATIONS)[number];

export const REQUIREMENT_STATUSES = [
  'draft',
  'approved',
  'deprecated',
  'superseded',
] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];

export const BUSINESS_RULE_CATEGORIES = [
  'validation',
  'authorization',
  'ownership',
  'state-transition',
  'business-invariant',
  'calculation',
  'eligibility',
  'workflow-prerequisite',
  'persistence-constraint',
  'error-handling',
  'side-effect',
  'other',
  'unresolved',
] as const;
export type BusinessRuleCategory = (typeof BUSINESS_RULE_CATEGORIES)[number];

export const EVIDENCE_KINDS = [
  'graph-node',
  'source-chunk',
  'file-span',
  'symbol',
  'operation',
  'test',
  'external-approved',
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_DIRECTNESS = ['direct', 'indirect', 'unresolved'] as const;
export type EvidenceDirectness = (typeof EVIDENCE_DIRECTNESS)[number];

export const RELATIONSHIP_KINDS = [
  'feature-contains-rule',
  'feature-references-operation',
  'feature-references-symbol',
  'rule-supported-by-evidence',
  'requirement-associated-with-feature',
  'observed-rule-associated-with-requirement',
  'test-associated-with-feature',
  'test-associated-with-rule',
  'test-associated-with-requirement',
  'feature-parent-of',
  'feature-shares-dependency',
  'feature-ambiguous-membership',
] as const;
export type DocumentationRelationshipKind = (typeof RELATIONSHIP_KINDS)[number];

/** F9.3: documentation relevance — separate from confidence and approval. */
export const OBSERVATION_RELEVANCE_KINDS = [
  'domain-business-rule',
  'workflow-prerequisite',
  'authorization-ownership',
  'input-validation',
  'state-transition',
  'technical-interaction-restriction',
  'technical-implementation-guard',
  'declarative-constraint',
  'persistence-observation',
  'error-handling',
  'side-effect',
  'unresolved-observation',
] as const;
export type ObservationRelevanceKind = (typeof OBSERVATION_RELEVANCE_KINDS)[number];

export const FEATURE_CANDIDATE_STATUSES = [
  'discovered-candidate',
  'human-defined',
] as const;
export type FeatureCandidateStatus = (typeof FEATURE_CANDIDATE_STATUSES)[number];

export const FEATURE_KINDS = [
  'feature',
  'feature-group',
  'subfeature',
  'shared-capability',
] as const;
export type FeatureKind = (typeof FEATURE_KINDS)[number];

export const FEATURE_MEMBERSHIP_KINDS = [
  'direct',
  'indirect',
  'shared',
  'ambiguous',
  'unassigned',
] as const;
export type FeatureMembershipKind = (typeof FEATURE_MEMBERSHIP_KINDS)[number];

export const RELATIONSHIP_ORIGINS = [
  'source-backed',
  'inferred',
  'human-approved',
  'unresolved',
] as const;
export type RelationshipOrigin = (typeof RELATIONSHIP_ORIGINS)[number];

export const CONFIDENCE_LEVELS = ['high', 'medium', 'low', 'unknown'] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export const EVIDENCE_FRESHNESS = ['current', 'stale', 'unknown'] as const;
export type EvidenceFreshness = (typeof EVIDENCE_FRESHNESS)[number];

export interface SourceSpanRef {
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

export interface EvidenceReference {
  readonly id: string;
  readonly kind: EvidenceKind;
  readonly directness: EvidenceDirectness;
  readonly confidence: ConfidenceLevel;
  readonly freshness: EvidenceFreshness;
  /** Canonical graph node id when known. */
  readonly graphNodeId?: string;
  /** Existing SourceChunk id — do not embed large snippets here. */
  readonly sourceChunkId?: string;
  readonly file?: string;
  readonly symbolName?: string;
  readonly span?: SourceSpanRef;
  readonly contentHash?: string;
  readonly sourceFileHash?: string;
  readonly sourceSnapshotId: string;
  readonly note?: string;
  readonly unresolvedReason?: string;
  /** Always true when any source text is attached; text is untrusted data. */
  readonly untrustedSourceData?: true;
  /** Optional redacted excerpt; prefer chunk/graph refs over inline text. */
  readonly redactedExcerpt?: string;
  readonly redacted?: boolean;
}

export interface TestReference {
  readonly id: string;
  readonly framework: string;
  readonly file: string;
  readonly symbolName: string;
  readonly featureIds: readonly string[];
  readonly ruleIds: readonly string[];
  readonly requirementIds: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly confidence: ConfidenceLevel;
  readonly assertionNotes?: readonly string[];
  /**
   * Discovery does not prove the test currently passes or covers the requirement fully.
   */
  readonly coverageClaim: 'discovered-only';
}

export interface StructuredCondition {
  readonly kind: 'equals' | 'not-equals' | 'truthy' | 'falsy' | 'custom';
  readonly subject?: string;
  readonly value?: string;
  readonly raw?: string;
}

export interface BusinessRuleRecord {
  readonly id: string;
  /** Content revision; identity stays stable across non-semantic edits when possible. */
  readonly revision: number;
  readonly category: BusinessRuleCategory;
  readonly description: string;
  readonly trigger?: string;
  readonly preconditions?: readonly string[];
  readonly condition?: StructuredCondition | { readonly kind: 'opaque'; readonly evidenceIds: readonly string[] };
  readonly observedOutcome?: string;
  readonly rejectionOutcome?: string;
  readonly actor?: string;
  readonly featureIds: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly observationClassification: ObservationClassification;
  readonly confidence: ConfidenceLevel;
  /**
   * F9.3 additive: documentation relevance. Independent of confidence and approval.
   * Strong evidence may still be low relevance for a business-oriented summary.
   */
  readonly relevance?: ObservationRelevanceKind;
  readonly analysisLimitations?: readonly string[];
  /**
   * Must never be `approved`. Approval lives only on ApprovedRequirement.
   */
  readonly approvalStatus: 'not-applicable';
}

export interface FeatureRecord {
  readonly id: string;
  readonly revision: number;
  readonly name: string;
  readonly description: string;
  readonly domain?: string;
  readonly module?: string;
  readonly scope?: string;
  readonly actors?: readonly string[];
  readonly entryPoints?: readonly string[];
  readonly frontendSymbolRefs?: readonly string[];
  readonly apiOperations?: readonly string[];
  readonly backendSymbolRefs?: readonly string[];
  readonly dtoRefs?: readonly string[];
  readonly persistenceRefs?: readonly string[];
  readonly businessRuleIds: readonly string[];
  readonly requirementIds: readonly string[];
  readonly testIds: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly confidence: ConfidenceLevel;
  readonly observationClassification: ObservationClassification;
  /** F9.3 additive: discovered candidate vs explicitly human-defined. */
  readonly candidateStatus?: FeatureCandidateStatus;
  /** F9.3 additive: feature / group / subfeature / shared capability. */
  readonly featureKind?: FeatureKind;
  /** F9.3 additive: parent feature-group id when this is a subfeature. */
  readonly parentFeatureId?: string;
  /** F9.3 additive: discovery anchor node ids / operation keys. */
  readonly discoveryAnchorIds?: readonly string[];
  /** F9.3 additive: why anchors were selected (deterministic notes). */
  readonly discoveryReasons?: readonly string[];
  /** F9.3 additive: shared infrastructure refs that must not imply merge. */
  readonly sharedDependencyRefs?: readonly string[];
  /** F9.3 additive: unresolved cross-layer notes for this feature. */
  readonly unresolvedRelationshipNotes?: readonly string[];
  /** F9.4: explicit exclusions from human-defined scope. */
  readonly exclusions?: readonly string[];
  /** F9.4: linked discovered candidate feature ids (not auto-replaced). */
  readonly linkedCandidateFeatureIds?: readonly string[];
  /** F9.4: human provenance note when candidateStatus is human-defined. */
  readonly humanProvenance?: {
    readonly definedBy: string;
    readonly definedAt: string;
    readonly note?: string;
  };
}

export interface RequirementApprovalProvenance {
  readonly approvedBy: string;
  readonly approvedAt: string;
  readonly source: 'human' | 'imported-approved-source';
  readonly note?: string;
}

export interface ApprovedRequirement {
  readonly id: string;
  readonly revision: number;
  readonly statement: string;
  readonly acceptanceCriteria: readonly string[];
  readonly status: RequirementStatus;
  readonly approval?: RequirementApprovalProvenance;
  readonly featureIds: readonly string[];
  readonly businessRuleIds: readonly string[];
  readonly testIds: readonly string[];
  readonly supersedesRequirementId?: string;
  readonly supersededByRequirementId?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** F9.4 additive optional fields — preserve original human-authored text in statement. */
  readonly title?: string;
  readonly businessRationale?: string;
  readonly actors?: readonly string[];
  readonly preconditions?: readonly string[];
  readonly trigger?: string;
  readonly expectedBehavior?: string;
  readonly rejectedBehavior?: string;
  readonly priority?: 'critical' | 'high' | 'medium' | 'low';
  /** Criteria that cannot be machine-compared; listed by index into acceptanceCriteria. */
  readonly nonMachineComparableCriteriaIndexes?: readonly number[];
  readonly structuredAcceptance?: readonly StructuredCondition[];
  readonly revisionHistoryIds?: readonly string[];
}

export const ASSOCIATION_REVIEW_STATUSES = [
  'proposed',
  'accepted',
  'rejected',
  'stale',
  'unresolved',
] as const;
export type AssociationReviewStatus = (typeof ASSOCIATION_REVIEW_STATUSES)[number];

export const REQUIREMENT_ASSOCIATION_KINDS = [
  'requirement-feature',
  'requirement-rule',
  'requirement-operation',
  'requirement-symbol',
  'requirement-evidence',
  'requirement-test',
  'human-feature-candidate',
] as const;
export type RequirementAssociationKind = (typeof REQUIREMENT_ASSOCIATION_KINDS)[number];

export const REQUIREMENT_ASSOCIATION_ORIGINS = [
  'human-approved',
  'source-backed',
  'suggested',
  'indirect',
  'ambiguous',
  'rejected',
  'unresolved',
] as const;
export type RequirementAssociationOrigin = (typeof REQUIREMENT_ASSOCIATION_ORIGINS)[number];

/**
 * Typed requirement↔implementation association with independent review status.
 * Association is never proof of requirement satisfaction.
 */
export interface RequirementAssociationRecord {
  readonly id: string;
  readonly kind: RequirementAssociationKind;
  readonly requirementId: string;
  readonly requirementRevision: number;
  readonly targetId: string;
  readonly origin: RequirementAssociationOrigin;
  readonly reviewStatus: AssociationReviewStatus;
  readonly confidence: ConfidenceLevel;
  readonly evidenceIds?: readonly string[];
  readonly suggestionReasons?: readonly string[];
  readonly reviewedBy?: string;
  readonly reviewedAt?: string;
  readonly note?: string;
  /** Always false unless an independent process sets claimsSatisfaction with human origin. */
  readonly claimsRequirementSatisfaction: false;
}

export interface HumanDefinedFeatureInput {
  readonly id?: string;
  readonly name: string;
  readonly description: string;
  readonly domain?: string;
  readonly module?: string;
  readonly scope?: string;
  readonly actors?: readonly string[];
  readonly entryPoints?: readonly string[];
  readonly apiOperations?: readonly string[];
  readonly exclusions?: readonly string[];
  readonly relatedWorkflowIds?: readonly string[];
  readonly linkedCandidateFeatureIds?: readonly string[];
}

export interface TraceabilityRequirementReport {
  readonly requirementId: string;
  readonly revision: number;
  readonly status: RequirementStatus;
  readonly associatedFeatureIds: readonly string[];
  readonly implementationEvidenceAvailable: boolean;
  readonly ruleAssociationAvailable: boolean;
  readonly testAssociationAvailable: boolean;
  readonly associationReviewStatuses: readonly AssociationReviewStatus[];
  readonly staleEvidenceIds: readonly string[];
  readonly ambiguousEvidenceIds: readonly string[];
  readonly unresolvedAcceptanceCriteria: readonly string[];
  readonly notes: readonly string[];
  /**
   * Explicit non-claims — traceability ≠ satisfaction / verification.
   */
  readonly satisfactionClaim: 'unverified';
  readonly verificationClaim: 'unverified';
}

export interface TraceabilityReport {
  readonly generatedForSourceSnapshotId: string;
  readonly requirements: readonly TraceabilityRequirementReport[];
  readonly totals: {
    readonly requirementCount: number;
    readonly withFeature: number;
    readonly withImplementationEvidence: number;
    readonly withRuleAssociation: number;
    readonly withTestAssociation: number;
    readonly withAcceptedReview: number;
    readonly withStaleEvidence: number;
    readonly withAmbiguousEvidence: number;
  };
  readonly analysisLimitations: readonly string[];
}

export interface DocumentationRelationship {
  readonly id: string;
  readonly kind: DocumentationRelationshipKind;
  readonly fromId: string;
  readonly toId: string;
  readonly origin: RelationshipOrigin;
  readonly confidence: ConfidenceLevel;
  readonly evidenceIds?: readonly string[];
  readonly note?: string;
  /**
   * True only when a human/import explicitly asserts satisfaction; never inferred
   * solely from co-occurrence of an observed rule and a requirement.
   */
  readonly claimsRequirementSatisfaction?: boolean;
}

export interface DocumentationDiagnostic {
  readonly code: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
  readonly relatedIds?: readonly string[];
}

export interface DocumentationSnapshotIdentity {
  readonly projectId: string;
  readonly projectName: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly graphSchemaVersion: typeof COMPATIBLE_GRAPH_SCHEMA_VERSION | string;
  readonly sourceChunkSchemaVersion?: typeof COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION | string;
  readonly analyzerVersions?: Readonly<Record<string, string>>;
}

/**
 * Deterministic document content. Volatile execution metadata belongs in
 * DocumentationExecutionMetadata, not here.
 */
export interface DocumentationSnapshot {
  readonly schemaVersion: typeof DOCUMENTATION_SCHEMA_VERSION;
  readonly identity: DocumentationSnapshotIdentity;
  readonly documentationRevision: number;
  readonly createdAt: string;
  readonly features: readonly FeatureRecord[];
  readonly businessRules: readonly BusinessRuleRecord[];
  readonly requirements: readonly ApprovedRequirement[];
  readonly evidence: readonly EvidenceReference[];
  readonly tests: readonly TestReference[];
  readonly relationships: readonly DocumentationRelationship[];
  readonly diagnostics: readonly DocumentationDiagnostic[];
  readonly unresolvedNotes: readonly string[];
  readonly analysisLimitations: readonly string[];
}

/** Non-deterministic / session-scoped metadata kept outside document hashing. */
export interface DocumentationExecutionMetadata {
  readonly generatedAt?: string;
  readonly generator?: string;
  readonly wallClockMs?: number;
  readonly hostHints?: Readonly<Record<string, string>>;
}

export interface DocumentationArtifact {
  readonly snapshot: DocumentationSnapshot;
  readonly execution?: DocumentationExecutionMetadata;
}

/** F9.5: comparable revision pair for deterministic drift detection. */
export interface DocumentationRevisionPair {
  readonly baseline: DocumentationSnapshot;
  readonly candidate: DocumentationSnapshot;
  /** Optional requirement-association stores (lifecycle); not auto-edited by drift. */
  readonly baselineAssociations?: readonly RequirementAssociationRecord[];
  readonly candidateAssociations?: readonly RequirementAssociationRecord[];
}

export const DRIFT_CATEGORY_HINTS = [
  'changed-implementation-behavior',
  'missing-implementation-evidence',
  'new-undocumented-behavior',
  'stale-source-reference',
  'requirement-implementation-divergence',
  'changed-api-contract',
  'changed-authorization-behavior',
  'changed-validation-condition',
  'missing-or-stale-test-relationship',
] as const;
export type DriftCategoryHint = (typeof DRIFT_CATEGORY_HINTS)[number];

/** F9.5 drift categories — descriptive; not automatic requirement edits. */
export const DRIFT_CATEGORIES = [
  'new-observed-business-rule',
  'removed-observed-business-rule',
  'changed-condition',
  'changed-outcome',
  'changed-validation-constraint',
  'changed-authorization-metadata',
  'changed-ownership-condition',
  'changed-state-transition',
  'changed-workflow-prerequisite',
  'changed-api-contract',
  'changed-persistence-observation',
  'changed-calculation',
  'changed-side-effect-observation',
  'stale-evidence-reference',
  'missing-implementation-evidence',
  'changed-feature-association',
  'changed-test-association',
  'potential-requirement-divergence',
  'confirmed-static-contradiction',
  'unresolved-comparison',
] as const;
export type DriftCategory = (typeof DRIFT_CATEGORIES)[number];

export const DRIFT_SEVERITIES = ['info', 'low', 'medium', 'high', 'critical'] as const;
export type DriftSeverity = (typeof DRIFT_SEVERITIES)[number];

export const DRIFT_CLASSIFICATIONS = [
  'confirmed-static-change',
  'potential-requirement-violation',
  'equivalent-within-supported-semantics',
  'strengthened',
  'weakened',
  'changed-not-directionally-comparable',
  'contradictory-within-supported-semantics',
  'unresolved',
  'non-semantic-change',
] as const;
export type DriftClassification = (typeof DRIFT_CLASSIFICATIONS)[number];

export const DRIFT_EVIDENCE_STRENGTHS = ['high', 'medium', 'low', 'unknown'] as const;
export type DriftEvidenceStrength = (typeof DRIFT_EVIDENCE_STRENGTHS)[number];

export const SNAPSHOT_COMPARABILITY = [
  'comparable',
  'partially-comparable',
  'incompatible',
] as const;
export type SnapshotComparability = (typeof SNAPSHOT_COMPARABILITY)[number];

export const CONDITION_COMPARISON_RESULTS = [
  'equivalent',
  'strengthened',
  'weakened',
  'changed-not-directionally-comparable',
  'contradictory',
  'unresolved',
] as const;
export type ConditionComparisonResult = (typeof CONDITION_COMPARISON_RESULTS)[number];

export interface EvidenceComparison {
  readonly previousEvidenceIds: readonly string[];
  readonly currentEvidenceIds: readonly string[];
  readonly previousContentHashes: readonly string[];
  readonly currentContentHashes: readonly string[];
  readonly freshnessDelta?: string;
  readonly note?: string;
}

export interface RequirementImpact {
  readonly requirementId: string;
  readonly requirementRevision: number;
  readonly impactKind:
    | 'potential-divergence'
    | 'confirmed-contradiction'
    | 'stale-association'
    | 'missing-evidence'
    | 'unchanged-association'
    | 'unresolved';
  readonly associationIds: readonly string[];
  readonly note?: string;
}

export interface FeatureImpact {
  readonly featureId: string;
  readonly impactKind:
    | 'new-feature'
    | 'removed-feature'
    | 'changed-scope'
    | 'changed-rule-set'
    | 'unchanged'
    | 'unresolved';
  readonly note?: string;
}

export interface AnalysisCoverage {
  readonly baselineRuleCount: number;
  readonly candidateRuleCount: number;
  readonly matchedRuleCount: number;
  readonly addedRuleCount: number;
  readonly removedRuleCount: number;
  readonly changedRuleCount: number;
  readonly unresolvedMatchCount: number;
  readonly requirementCountCompared: number;
  readonly featureCountCompared: number;
}

export interface UnresolvedComparison {
  readonly id: string;
  readonly reason: string;
  readonly relatedIds?: readonly string[];
}

export interface DriftFinding {
  readonly id: string;
  readonly category: DriftCategory;
  readonly previousSourceSnapshotId: string;
  readonly currentSourceSnapshotId: string;
  readonly featureId?: string;
  readonly ruleIdPrevious?: string;
  readonly ruleIdCurrent?: string;
  readonly requirementId?: string;
  readonly requirementRevision?: number;
  readonly previousEvidence?: EvidenceComparison;
  readonly currentEvidence?: EvidenceComparison;
  readonly explanation: string;
  readonly classification: DriftClassification;
  readonly severity: DriftSeverity;
  /** Evidence strength — not calibrated probability. */
  readonly evidenceStrength: DriftEvidenceStrength;
  readonly analysisLimitations: readonly string[];
  readonly recommendedReviewAction: string;
}

export interface DriftReport {
  readonly schemaVersion: '1.0.0';
  readonly comparability: SnapshotComparability;
  readonly baselineIdentity: DocumentationSnapshotIdentity;
  readonly candidateIdentity: DocumentationSnapshotIdentity;
  readonly compatibilityNotes: readonly string[];
  readonly findings: readonly DriftFinding[];
  readonly analysisCoverage: AnalysisCoverage;
  readonly unresolvedComparisons: readonly UnresolvedComparison[];
  readonly requirementImpacts: readonly RequirementImpact[];
  readonly featureImpacts: readonly FeatureImpact[];
  readonly analysisLimitations: readonly string[];
  /**
   * Explicit: drift findings never mutate approved requirements.
   */
  readonly mutatesApprovedRequirements: false;
}

/** F9.3: rule ↔ feature association without duplicating BusinessRuleRecord. */
export interface RuleFeatureAssociation {
  readonly ruleId: string;
  readonly featureId: string | null;
  readonly membership: FeatureMembershipKind;
  readonly evidenceIds: readonly string[];
  readonly note?: string;
}

export interface ObservationInventoryReconciliation {
  readonly inputRuleCount: number;
  readonly outputRuleCount: number;
  /** Rules with at least one direct|indirect|shared association. */
  readonly assignedRuleCount: number;
  /** Rules with only unassigned / collapsed file-fallback records (no featureId). */
  readonly unassignedRuleCount: number;
  /**
   * Rules whose strongest membership is ambiguous-with-featureId and that are
   * not also assigned. Explains assigned+unassigned gaps vs inputRuleCount.
   */
  readonly ambiguousOnlyRuleCount: number;
  readonly sharedAssociationCount: number;
  readonly ambiguousAssociationCount: number;
  readonly associationCount: number;
  readonly missingRuleIds: readonly string[];
  readonly extraRuleIds: readonly string[];
  /** True when every input rule is in exactly one of assigned / ambiguous-only / unassigned. */
  readonly reconciled: boolean;
  readonly partitionSum: number;
}

export interface FeatureDiscoveryAnchor {
  readonly id: string;
  readonly kind: 'api-operation' | 'react-page' | 'react-action' | 'backend-endpoint' | 'module-boundary';
  readonly graphNodeId?: string;
  readonly label: string;
  readonly reason: string;
}

/** F9.7 prep: structured projection for one feature (no new MCP tool in F9.3). */
export interface FeatureContextProjection {
  readonly featureId: string;
  readonly view: 'summary' | 'detailed';
  readonly feature: FeatureRecord;
  readonly graphNodeIds: readonly string[];
  readonly apiOperations: readonly string[];
  readonly businessOrientedRuleIds: readonly string[];
  readonly technicalObservationIds: readonly string[];
  readonly requirementIds: readonly string[];
  readonly testIds: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly unresolvedRelationshipNotes: readonly string[];
  readonly omitted: {
    readonly businessRuleCount: number;
    readonly technicalObservationCount: number;
    readonly byRelevance: Readonly<Record<string, number>>;
  };
  readonly provenanceNotes: readonly string[];
}
