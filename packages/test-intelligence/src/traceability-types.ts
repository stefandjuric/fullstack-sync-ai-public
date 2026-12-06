import type {
  ApprovedRequirement,
  BusinessRuleRecord,
  EvidenceReference,
  FeatureRecord,
  RequirementAssociationRecord,
  StructuredCondition,
} from '@fssync/docs';
import type {
  TestAssociationRecord,
  TestIntelligenceSnapshot,
  TestSubjectKind,
  TestSubjectReference,
} from './types.js';

/**
 * Canonical source catalog entry for resolution without inventing graph nodes.
 * Graph membership is optional — source-backed associations remain valid without it.
 */
export interface TraceabilitySourceCatalogEntry {
  readonly canonicalId: string;
  readonly kind: TestSubjectKind;
  readonly displayName: string;
  readonly file?: string;
  readonly symbolName?: string;
  readonly exportNames?: readonly string[];
  readonly aliases?: readonly string[];
  readonly graphNodeId?: string;
  readonly apiOperation?: string;
  readonly featureId?: string;
  readonly businessRuleId?: string;
  readonly requirementId?: string;
  /** Marks shared infrastructure that must not merge unrelated features. */
  readonly sharedInfrastructure?: boolean;
  /** Default role when this symbol is invoked from a test. */
  readonly defaultRole?:
    | 'subject-under-test'
    | 'setup-helper'
    | 'fixture-factory'
    | 'mock-dependency'
    | 'assertion-helper'
    | 'cleanup';
}

/** Minimal graph view for bounded indirect walks (no second graph store). */
export interface TraceabilityGraphEdge {
  readonly source: string;
  readonly target: string;
  readonly type: string;
}

export interface TraceabilityGraphNode {
  readonly id: string;
  readonly type: string;
  readonly name?: string;
  readonly file?: string;
  readonly sharedInfrastructure?: boolean;
}

export interface TraceabilityGraphView {
  readonly nodes: readonly TraceabilityGraphNode[];
  readonly edges: readonly TraceabilityGraphEdge[];
}

export interface TraceabilityOptions {
  readonly maxIndirectDepth?: number;
  readonly maxIndirectFanOut?: number;
  /** Edge types allowed for indirect relevance (defaults to semantic subset). */
  readonly indirectEdgeTypes?: readonly string[];
}

export interface TraceabilityInput {
  readonly snapshot: TestIntelligenceSnapshot;
  /** Existing Living Documentation evidence may be merged into the result. */
  readonly documentationEvidence?: readonly EvidenceReference[];
  readonly sourceCatalog?: readonly TraceabilitySourceCatalogEntry[];
  readonly graph?: TraceabilityGraphView;
  readonly businessRules?: readonly BusinessRuleRecord[];
  readonly features?: readonly FeatureRecord[];
  readonly requirements?: readonly ApprovedRequirement[];
  readonly requirementAssociations?: readonly RequirementAssociationRecord[];
  /**
   * Prior associations (reviewed / rejected / historical).
   * Incomplete analyzer output must not silently drop accepted/rejected history.
   */
  readonly previousAssociations?: readonly TestAssociationRecord[];
  readonly previousSubjects?: readonly TestSubjectReference[];
  readonly options?: TraceabilityOptions;
}

export interface TraceabilityResult {
  readonly snapshot: TestIntelligenceSnapshot;
  readonly subjects: readonly TestSubjectReference[];
  readonly associations: readonly TestAssociationRecord[];
  readonly diagnostics: readonly {
    readonly code: string;
    readonly message: string;
    readonly testCaseId?: string;
  }[];
  readonly preservedHistoricalAssociationCount: number;
  readonly newlyProposedAssociationCount: number;
}

export interface TraceabilityProjectionBounds {
  readonly limit?: number;
  readonly offset?: number;
}

export interface TraceabilityAssociationHit {
  readonly association: TestAssociationRecord;
  readonly subject: TestSubjectReference | undefined;
  readonly testCaseId: string;
}

export interface BoundedTraceabilityProjection<T> {
  readonly items: readonly T[];
  readonly totalCount: number;
  readonly omittedCount: number;
  readonly nextOffset: number | null;
}

/** Structured acceptance criterion used for bounded behavioral comparison. */
export type ComparableStructuredCondition = StructuredCondition;
