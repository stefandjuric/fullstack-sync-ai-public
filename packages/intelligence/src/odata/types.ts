import type { EvidenceReference } from '@fssync/docs';
import type { ImportLimits } from '../limits.js';
import type {
  AnalysisCompleteness,
  ArtifactAvailability,
  FreshnessState,
  ProviderDiagnostic,
  ProviderInputArtifact,
} from '../types.js';

export const ODATA_PROVIDER_ID = 'sap-odata' as const;
/** Per-artifact snapshot contract version (unchanged for backward compatibility). */
export const ODATA_PROVIDER_VERSION = '0.1.0' as const;
export const ODATA_SCHEMA_VERSION = '1.0.0' as const;
/** Authoritative multi-artifact inventory (F15.1). */
export const ODATA_INVENTORY_SCHEMA_VERSION = '1.1.0' as const;
export const ODATA_INVENTORY_PROVIDER_VERSION = '0.2.0' as const;

export const ODATA_METADATA_VERSIONS = ['4.0', '4.01'] as const;
export type ODataMetadataVersion = (typeof ODATA_METADATA_VERSIONS)[number];

export const ODATA_DEFINITION_KINDS = [
  'schema',
  'entity-type',
  'complex-type',
  'enum-type',
  'entity-container',
  'entity-set',
  'singleton',
  'navigation-property',
  'action',
  'function',
  'action-import',
  'function-import',
  'other-unsupported',
] as const;
export type ODataDefinitionKind = (typeof ODATA_DEFINITION_KINDS)[number];

export const ODATA_RELATIONSHIP_TYPES = [
  'navigation',
  'navigation-binding',
  'exposes-entity-type',
] as const;
export type ODataRelationshipType = (typeof ODATA_RELATIONSHIP_TYPES)[number];

export interface ODataImportLimits extends ImportLimits {
  readonly maxDefinitions: number;
  readonly maxPropertiesPerType: number;
  readonly maxOperations: number;
  readonly maxNavigationProperties: number;
  readonly maxRelationships: number;
  readonly maxXmlDepth: number;
  readonly maxElementCount: number;
  readonly maxAttributeCount: number;
  readonly maxAttributeBytes: number;
  readonly maxTextBytes: number;
  readonly maxAnnotationValueBytes: number;
}

export const DEFAULT_ODATA_IMPORT_LIMITS: ODataImportLimits = {
  maxBytesPerFile: 8 * 1024 * 1024,
  maxRuns: 1,
  maxResults: 50_000,
  maxLocationsPerResult: 1,
  maxStringLength: 8_192,
  maxJsonDepth: 64,
  maxUriResolutionDepth: 8,
  maxMessageProjectionLength: 512,
  maxDefinitions: 10_000,
  maxPropertiesPerType: 512,
  maxOperations: 5_000,
  maxNavigationProperties: 5_000,
  maxRelationships: 20_000,
  maxXmlDepth: 64,
  maxElementCount: 100_000,
  maxAttributeCount: 50,
  maxAttributeBytes: 4_096,
  maxTextBytes: 16_384,
  maxAnnotationValueBytes: 2_048,
};

export interface ODataProperty {
  readonly name: string;
  readonly type: string;
  readonly nullable: boolean;
  readonly isCollection: boolean;
  readonly maxLength?: number;
  readonly precision?: number;
  readonly scale?: number;
  readonly isKey: boolean;
}

export interface ODataNavigationProperty {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly isCollection: boolean;
  readonly partner?: string;
  readonly containsTarget?: boolean;
  readonly targetResolution: 'resolved' | 'unresolved' | 'unsupported';
  readonly unresolvedReason?: string;
}

export interface ODataParameter {
  readonly name: string;
  readonly type: string;
  readonly nullable: boolean;
  readonly isCollection: boolean;
  readonly isBindingParameter: boolean;
}

export interface ODataOperation {
  readonly id: string;
  readonly name: string;
  readonly kind: 'action' | 'function';
  readonly isBound: boolean;
  readonly qualifiedName: string;
  readonly parameters: readonly ODataParameter[];
  readonly returnType?: string;
  readonly returnIsCollection?: boolean;
  /** Signature fragment distinguishing overloads. */
  readonly signature: string;
}

export interface ODataXmlLocation {
  readonly approximate: true;
  readonly note: string;
  readonly elementPath?: string;
}

export interface ODataDefinition {
  readonly id: string;
  readonly kind: ODataDefinitionKind;
  readonly name: string;
  readonly namespace: string;
  readonly qualifiedName: string;
  readonly properties: readonly ODataProperty[];
  readonly keyProperties: readonly string[];
  readonly navigationProperties: readonly ODataNavigationProperty[];
  readonly operations: readonly ODataOperation[];
  readonly entityType?: string;
  readonly baseType?: string;
  readonly isAbstract?: boolean;
  readonly containerName?: string;
  readonly xmlLocation?: ODataXmlLocation;
  readonly annotationKeys: readonly string[];
  readonly unsupportedNotes: readonly string[];
  /** F15.1 optional provenance when projected from a multi-artifact inventory. */
  readonly artifactId?: string;
  readonly artifactPath?: string;
}

export interface ODataRelationship {
  readonly id: string;
  readonly type: ODataRelationshipType;
  readonly from: string;
  readonly to: string;
  readonly name?: string;
  readonly resolution: 'resolved' | 'unresolved' | 'unsupported';
  readonly reason?: string;
}

export interface ODataUnsupportedEntry {
  readonly construct: string;
  readonly detail: string;
  readonly namespace?: string;
}

export interface ODataImportSnapshot {
  readonly schemaVersion: typeof ODATA_SCHEMA_VERSION;
  readonly providerId: typeof ODATA_PROVIDER_ID;
  readonly providerVersion: typeof ODATA_PROVIDER_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly artifactHashes: readonly ProviderInputArtifact[];
  readonly metadataVersion?: ODataMetadataVersion | 'unsupported' | 'unknown';
  readonly namespaces: readonly string[];
  readonly namespaceAliases: Readonly<Record<string, string>>;
  readonly definitions: readonly ODataDefinition[];
  readonly relationships: readonly ODataRelationship[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly claimClass: 'imported-tool-claim';
  readonly unsupported: readonly ODataUnsupportedEntry[];
  readonly annotationOmissionCount: number;
  readonly importedAt: string;
  readonly cacheKey: string;
  readonly evidence: readonly EvidenceReference[];
  /**
   * Declared metadata only — never proves runtime OData availability,
   * deployed endpoints, CAP execution, or authorization enforcement.
   */
  readonly runtimeProven: false;
}

export interface ODataImportRequest {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly artifactPath: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly maxBytes?: number;
  readonly limits?: Partial<ODataImportLimits>;
  readonly nowIso?: string;
}

export interface ODataProjection {
  readonly schemaVersion: typeof ODATA_SCHEMA_VERSION;
  readonly providerId: typeof ODATA_PROVIDER_ID;
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly metadataVersion?: ODataImportSnapshot['metadataVersion'];
  readonly definitionCount: number;
  readonly entityTypeCount: number;
  readonly entitySetCount: number;
  readonly operationCount: number;
  readonly relationshipCount: number;
  readonly unsupportedCount: number;
  readonly diagnosticCount: number;
  readonly runtimeProven: false;
  readonly notes: readonly string[];
  readonly untrustedSourceData: true;
}

export interface LoadODataResult {
  readonly availability: ArtifactAvailability;
  readonly snapshot: ODataImportSnapshot | null;
  readonly reason?: string;
  /** When inventory-backed, number of current artifact snapshots considered. */
  readonly artifactCount?: number;
}

export const ODATA_ARTIFACT_ENTRY_STATES = [
  'current',
  'stale',
  'missing',
  'corrupt',
  'incompatible',
  'failed',
  'deselected',
] as const;
export type ODataArtifactEntryState = (typeof ODATA_ARTIFACT_ENTRY_STATES)[number];

export interface ODataArtifactInventoryEntry {
  readonly artifactId: string;
  readonly relativePath: string;
  readonly contentFingerprint: string;
  readonly byteLength: number;
  readonly cacheKey: string;
  readonly snapshotRelativePath: string;
  readonly namespaces: readonly string[];
  readonly metadataVersion?: ODataImportSnapshot['metadataVersion'];
  readonly definitionCount: number;
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly state: ODataArtifactEntryState;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly importedAt: string;
  readonly diagnostics: readonly ProviderDiagnostic[];
}

export interface ODataArtifactInventory {
  readonly schemaVersion: typeof ODATA_INVENTORY_SCHEMA_VERSION;
  readonly providerId: typeof ODATA_PROVIDER_ID;
  readonly providerVersion: typeof ODATA_INVENTORY_PROVIDER_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly generationId: string;
  readonly publishedAt: string;
  readonly entries: readonly ODataArtifactInventoryEntry[];
  readonly aggregateFreshness: FreshnessState;
  readonly aggregateCompleteness: AnalysisCompleteness;
  readonly inventoryCacheKey: string;
  readonly legacySingleArtifactCompatible: boolean;
  readonly notes: readonly string[];
}

export interface LoadODataInventoryResult {
  readonly availability: ArtifactAvailability;
  readonly inventory: ODataArtifactInventory | null;
  readonly snapshots: readonly ODataImportSnapshot[];
  readonly reason?: string;
}

export interface ODataMultiImportRequest {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly artifactPaths: readonly string[];
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly maxBytes?: number;
  readonly limits?: Partial<ODataImportLimits>;
  readonly nowIso?: string;
  /** When true, inventory entries not in artifactPaths are marked deselected/removed. */
  readonly replaceInventorySelection?: boolean;
}

export interface ODataMultiImportResult {
  readonly inventory: ODataArtifactInventory;
  readonly imported: readonly ODataImportSnapshot[];
  readonly failedPaths: readonly { readonly path: string; readonly reason: string }[];
  readonly reusedPaths: readonly string[];
}
