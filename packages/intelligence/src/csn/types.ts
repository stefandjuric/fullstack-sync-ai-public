import type { EvidenceReference } from '@fssync/docs';
import type { ImportLimits } from '../limits.js';
import type {
  AnalysisCompleteness,
  ArtifactAvailability,
  FreshnessState,
  LocationConfidence,
  LocationFreshness,
  LocationOrigin,
  ProviderDiagnostic,
  ProviderInputArtifact,
  ResolvedSourceLocation,
  SourceInventory,
  SpanCompleteness,
} from '../types.js';

export const CSN_PROVIDER_ID = 'sap-csn' as const;
export const CSN_PROVIDER_VERSION = '0.1.0' as const;
export const CSN_SCHEMA_VERSION = '1.0.0' as const;

export const CSN_DEFINITION_KINDS = [
  'namespace',
  'entity',
  'type',
  'element',
  'association',
  'composition',
  'service',
  'projection',
  'action',
  'function',
  'aspect',
  'extend',
  'annotation-application',
  'other-unsupported',
] as const;
export type CsnDefinitionKind = (typeof CSN_DEFINITION_KINDS)[number];

export const CSN_RELATIONSHIP_TYPES = ['associates', 'composes'] as const;
export type CsnRelationshipType = (typeof CSN_RELATIONSHIP_TYPES)[number];

/** CSN-local semantic lineage (F15.4) — not dependency-graph edges. */
export const CSN_LINEAGE_KINDS = [
  'declared-in',
  'includes-aspect',
  'inherits-from',
  'contributed-by-extension',
  'uses-type',
  'projected-from',
  'renamed-from',
  'annotation-origin',
  'association-target',
  'redirected-to',
  'generated-origin',
] as const;
export type CsnLineageKind = (typeof CSN_LINEAGE_KINDS)[number];

export const CSN_LINEAGE_RESOLUTIONS = [
  'exact',
  'inferred',
  'ambiguous',
  'unresolved',
] as const;
export type CsnLineageResolution = (typeof CSN_LINEAGE_RESOLUTIONS)[number];

export const CSN_ELEMENT_ORIGIN_KINDS = [
  'direct',
  'inherited',
  'aspect-contributed',
  'extension-contributed',
  'type-reference',
  'projected',
  'renamed',
  'generated',
  'unknown',
] as const;
export type CsnElementOriginKind = (typeof CSN_ELEMENT_ORIGIN_KINDS)[number];

export interface CsnProjectionColumn {
  readonly name: string;
  readonly sourceName?: string;
  readonly sourcePath?: string;
  readonly wildcard?: boolean;
  readonly excluded?: boolean;
}

export interface CsnLineageEdge {
  readonly id: string;
  readonly kind: CsnLineageKind;
  readonly from: string;
  readonly to: string;
  readonly elementName?: string;
  readonly resolution: CsnLineageResolution;
  readonly confidence: 'high' | 'medium' | 'low';
  readonly freshness: 'current' | 'stale' | 'unknown';
  readonly claimClass: 'imported-tool-claim' | 'inferred';
  readonly reason: string;
  readonly evidenceIds: readonly string[];
  readonly candidates?: readonly string[];
  readonly note?: string;
}

export interface CsnElementOrigin {
  readonly elementName: string;
  readonly ownerQualifiedName: string;
  readonly originKind: CsnElementOriginKind;
  readonly originQualifiedName?: string;
  readonly originElementName?: string;
  readonly resolution: CsnLineageResolution;
  readonly confidence: 'high' | 'medium' | 'low';
  readonly reason: string;
  readonly evidenceIds: readonly string[];
  readonly candidates?: readonly string[];
}

export const DEFAULT_CSN_ANNOTATION_ALLOWLIST = [
  '@title',
  '@description',
  '@readonly',
  '@mandatory',
  '@assert.unique',
  '@assert.range',
  '@assert.format',
  '@Common.Label',
  '@Common.Text',
  '@Common.FieldControl',
  '@UI.LineItem',
  '@UI.SelectionFields',
  '@UI.HeaderInfo',
  '@UI.Identification',
  '@cds.persistence.skip',
  '@cds.persistence.exists',
  '@restrict',
  '@requires',
  '@impl',
] as const;

export interface CsnImportLimits extends ImportLimits {
  readonly maxDefinitions: number;
  readonly maxElementsPerDefinition: number;
  readonly maxRelationships: number;
  readonly maxAnnotationValueBytes: number;
  readonly maxAnnotationDepth: number;
}

export interface CsnCardinality {
  readonly min?: number;
  readonly max?: number | '*';
}

export interface CsnAnnotationValue {
  readonly key: string;
  readonly valueKind: 'scalar' | 'object' | 'array' | 'redacted' | 'omitted-oversized';
  /** Redacted/bounded JSON-compatible scalar or structure. */
  readonly value: unknown;
}

export interface CsnElement {
  readonly name: string;
  readonly id: string;
  readonly declaredType?: string;
  readonly key?: boolean;
  readonly notNull?: boolean;
  readonly length?: number;
  readonly precision?: number;
  readonly scale?: number;
  readonly defaultValue?: unknown;
  readonly associationTarget?: string;
  readonly compositionTarget?: string;
  readonly cardinality?: CsnCardinality;
  readonly structuredElements?: readonly CsnElement[];
  readonly annotations: readonly CsnAnnotationValue[];
  readonly location?: ResolvedSourceLocation;
}

export interface CsnParameter {
  readonly name: string;
  readonly declaredType?: string;
  readonly notNull?: boolean;
}

export interface CsnOperation {
  readonly name: string;
  readonly id: string;
  readonly kind: 'action' | 'function';
  readonly bound: boolean;
  readonly parentQualifiedName: string;
  readonly parameters: readonly CsnParameter[];
  readonly returnsType?: string;
  readonly annotations: readonly CsnAnnotationValue[];
  readonly location?: ResolvedSourceLocation;
}

export interface CsnDefinition {
  readonly id: string;
  readonly qualifiedName: string;
  readonly kind: CsnDefinitionKind;
  readonly localName: string;
  readonly namespace?: string;
  readonly elements: readonly CsnElement[];
  readonly operations: readonly CsnOperation[];
  readonly projectionSource?: string;
  /** Selected / aliased projection columns when present in CSN. */
  readonly projectionColumns?: readonly CsnProjectionColumn[];
  /** CSN `includes` aspect/entity references (order preserved, bounded). */
  readonly includes?: readonly string[];
  /** For `type` aliases: underlying type FQN or cds.* name. */
  readonly typeRef?: string;
  /** For `extend` definitions: target being extended. */
  readonly extendTarget?: string;
  readonly serviceExposedEntities: readonly string[];
  readonly annotations: readonly CsnAnnotationValue[];
  readonly location?: ResolvedSourceLocation;
  readonly rawKind?: string;
  /** Effective element origin classifications (F15.4). */
  readonly elementOrigins?: readonly CsnElementOrigin[];
}

export interface CsnRelationship {
  readonly id: string;
  readonly type: CsnRelationshipType;
  readonly from: string;
  readonly to: string;
  readonly elementName?: string;
  readonly cardinality?: CsnCardinality;
  readonly onCondition?: string;
  readonly targetResolved: boolean;
}

export interface CsnUnsupportedEntry {
  readonly qualifiedName: string;
  readonly reason: string;
}

export interface CsnModelIdentity {
  readonly namespaces: readonly string[];
  readonly definitionCount: number;
  readonly contentHash: string;
}

export interface CsnImportSnapshot {
  readonly schemaVersion: typeof CSN_SCHEMA_VERSION;
  readonly providerId: typeof CSN_PROVIDER_ID;
  readonly providerVersion: typeof CSN_PROVIDER_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly inventoryContentHash?: string;
  readonly artifactHashes: readonly ProviderInputArtifact[];
  readonly modelIdentity: CsnModelIdentity;
  readonly definitions: readonly CsnDefinition[];
  readonly relationships: readonly CsnRelationship[];
  /** CSN-local semantic lineage edges (F15.4). Not dependency-graph edges. */
  readonly lineage?: readonly CsnLineageEdge[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly claimClass: 'imported-tool-claim';
  readonly unsupported: readonly CsnUnsupportedEntry[];
  readonly annotationOmissionCount: number;
  readonly correlationHooks: CsnCorrelationHooks;
  readonly importedAt: string;
  readonly cacheKey: string;
  readonly evidence: readonly EvidenceReference[];
}

export interface CsnCorrelationHooks {
  readonly odataEntitySetKeys: readonly string[];
  readonly openApiOperationHints: readonly string[];
  readonly fioriAnnotationTargets: readonly string[];
  readonly handlerQualifiedNames: readonly string[];
  readonly note: string;
}

export interface CsnImportRequest {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly artifactPath: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly inventory?: SourceInventory;
  readonly maxBytes?: number;
  readonly annotationAllowlist?: readonly string[];
  readonly limits?: Partial<CsnImportLimits>;
  /** Fixed clock for deterministic tests. */
  readonly nowIso?: string;
}

export interface CsnLocationCandidateProjection {
  readonly file: string;
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly spanCompleteness?: SpanCompleteness;
  readonly kind?: string;
  readonly qualifiedName?: string;
  readonly reason: string;
}

export interface CsnLineageEdgeProjection {
  readonly id: string;
  readonly kind: CsnLineageKind;
  readonly from: string;
  readonly to: string;
  readonly elementName?: string;
  readonly resolution: CsnLineageResolution;
  readonly confidence: 'high' | 'medium' | 'low';
  readonly freshness: 'current' | 'stale' | 'unknown';
  readonly reason: string;
  readonly candidates?: readonly string[];
}

export interface CsnElementOriginProjection {
  readonly elementName: string;
  readonly originKind: CsnElementOriginKind;
  readonly originQualifiedName?: string;
  readonly originElementName?: string;
  readonly resolution: CsnLineageResolution;
  readonly confidence: 'high' | 'medium' | 'low';
  readonly reason: string;
}

export interface CsnDefinitionProjection {
  readonly id: string;
  readonly qualifiedName: string;
  readonly kind: CsnDefinitionKind;
  readonly elementCount: number;
  readonly operationCount: number;
  readonly annotationKeys: readonly string[];
  readonly locationResolution?: ResolvedSourceLocation['resolution'];
  /** Project-relative CDS file for the definition location, when known. */
  readonly file?: string;
  readonly startLine?: number;
  readonly startColumn?: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly spanCompleteness?: SpanCompleteness;
  readonly origin?: LocationOrigin;
  readonly freshness?: LocationFreshness;
  readonly confidence?: LocationConfidence;
  readonly nameTokenEndLine?: number;
  readonly nameTokenEndColumn?: number;
  readonly candidates?: readonly CsnLocationCandidateProjection[];
  readonly projectionSource?: string;
  readonly includes?: readonly string[];
  readonly typeRef?: string;
  readonly extendTarget?: string;
  readonly elementOrigins?: readonly CsnElementOriginProjection[];
  readonly lineage?: readonly CsnLineageEdgeProjection[];
}

export interface CsnRelationshipProjection {
  readonly id: string;
  readonly type: CsnRelationshipType;
  readonly from: string;
  readonly to: string;
  readonly targetResolved: boolean;
}

export interface CsnProjection {
  readonly schemaVersion: typeof CSN_SCHEMA_VERSION;
  readonly providerId: typeof CSN_PROVIDER_ID;
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly definitionCount: number;
  readonly relationshipCount: number;
  readonly lineageCount: number;
  readonly unsupportedCount: number;
  readonly annotationOmissionCount: number;
  readonly namespaces: readonly string[];
  readonly definitions: readonly CsnDefinitionProjection[];
  readonly relationships: readonly CsnRelationshipProjection[];
  readonly lineage: readonly CsnLineageEdgeProjection[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly notes: readonly string[];
  readonly untrustedSourceData: true;
}

export interface LoadCsnResult {
  readonly availability: ArtifactAvailability;
  readonly snapshot: CsnImportSnapshot | null;
  readonly reason?: string;
}
