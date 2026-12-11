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
  'annotation-application',
  'other-unsupported',
] as const;
export type CsnDefinitionKind = (typeof CSN_DEFINITION_KINDS)[number];

export const CSN_RELATIONSHIP_TYPES = ['associates', 'composes'] as const;
export type CsnRelationshipType = (typeof CSN_RELATIONSHIP_TYPES)[number];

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
  readonly serviceExposedEntities: readonly string[];
  readonly annotations: readonly CsnAnnotationValue[];
  readonly location?: ResolvedSourceLocation;
  readonly rawKind?: string;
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
  readonly unsupportedCount: number;
  readonly annotationOmissionCount: number;
  readonly namespaces: readonly string[];
  readonly definitions: readonly CsnDefinitionProjection[];
  readonly relationships: readonly CsnRelationshipProjection[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly notes: readonly string[];
  readonly untrustedSourceData: true;
}

export interface LoadCsnResult {
  readonly availability: ArtifactAvailability;
  readonly snapshot: CsnImportSnapshot | null;
  readonly reason?: string;
}
