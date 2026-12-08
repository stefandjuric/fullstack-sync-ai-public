import type {
  DocumentationDiagnostic,
  DocumentationSnapshot,
  DocumentationSnapshotIdentity,
  DriftReport,
  RequirementAssociationRecord,
} from '../types.js';

/** F9.6 incremental update contract schema (additive; docs schema remains 1.0.0). */
export const DOCUMENTATION_UPDATE_SCHEMA_VERSION = '1.0.0' as const;

export const INVALIDATION_REASONS = [
  'source-content-changed',
  'source-file-added',
  'source-file-deleted',
  'source-file-renamed',
  'openapi-changed',
  'project-config-changed',
  'analysis-config-changed',
  'analyzer-version-changed',
  'extraction-settings-changed',
  'graph-schema-changed',
  'documentation-schema-changed',
  'requirement-revision-changed',
  'dependency-impact',
  'shared-helper-impact',
  'evidence-freshness-failed',
  'cache-incompatible',
  'analysis-incomplete',
  'impact-unbounded',
  'source-identity-ambiguous',
  'graph-unavailable',
] as const;
export type InvalidationReason = (typeof INVALIDATION_REASONS)[number];

export const DOCUMENTATION_UPDATE_MODES = [
  'NO_CHANGE',
  'REQUIREMENT_ONLY_UPDATE',
  'DOCUMENTATION_ONLY_UPDATE',
  'SCOPED_REANALYSIS',
  'FULL_ANALYSIS_FALLBACK',
  'BLOCKED_INCOMPATIBLE_INPUT',
] as const;
export type DocumentationUpdateMode = (typeof DOCUMENTATION_UPDATE_MODES)[number];

export const UPDATE_COMPLETENESS = [
  'complete',
  'partial',
  'blocked',
  'no-change',
] as const;
export type UpdateCompleteness = (typeof UPDATE_COMPLETENESS)[number];

export const ANALYZER_EXECUTION_SCOPES = [
  'none',
  'full-project',
  'scoped-unsupported',
] as const;
export type AnalyzerExecutionScope = (typeof ANALYZER_EXECUTION_SCOPES)[number];

export const DOCUMENTATION_REGENERATION_KINDS = [
  'none',
  'requirement-merge-only',
  'documentation-merge-only',
  'full-source-analysis-incremental-documentation-merge',
  'full-documentation-regeneration',
  'scoped-observation-merge-without-analyzer',
] as const;
export type DocumentationRegenerationKind = (typeof DOCUMENTATION_REGENERATION_KINDS)[number];

export interface SourceFileFingerprint {
  readonly path: string;
  readonly contentHash: string;
  readonly kind:
    | 'frontend-source'
    | 'backend-source'
    | 'test-source'
    | 'openapi'
    | 'project-config'
    | 'analysis-config'
    | 'other';
}

export interface SourceInventory {
  readonly projectRoot: string;
  readonly sourceSnapshotId: string;
  readonly files: readonly SourceFileFingerprint[];
  /** SHA-256 over sorted path+hash pairs — inventory identity, not mtime. */
  readonly inventoryContentHash: string;
}

export interface RenamedSourceFile {
  readonly fromPath: string;
  readonly toPath: string;
  readonly contentHash: string;
  readonly confidence: 'high';
}

export interface DocumentationChangeSet {
  readonly schemaVersion: typeof DOCUMENTATION_UPDATE_SCHEMA_VERSION;
  readonly previousSourceSnapshotId: string;
  readonly currentSourceSnapshotId: string;
  readonly previousInventoryContentHash?: string;
  readonly currentInventoryContentHash: string;
  readonly addedFiles: readonly string[];
  readonly modifiedFiles: readonly string[];
  readonly deletedFiles: readonly string[];
  readonly renames: readonly RenamedSourceFile[];
  readonly changedOpenApi: boolean;
  readonly changedProjectConfig: boolean;
  readonly changedAnalysisConfig: boolean;
  readonly changedAnalyzerVersions: boolean;
  readonly changedExtractionSettings: boolean;
  readonly changedRequirementRevisions: boolean;
  readonly changedFrameworkCompatibility: boolean;
  readonly reasons: readonly InvalidationReason[];
}

export interface AffectedDocumentationScope {
  readonly graphEntityIds: readonly string[];
  readonly ruleIds: readonly string[];
  readonly featureIds: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly testIds: readonly string[];
  readonly relationshipIds: readonly string[];
  readonly filePaths: readonly string[];
  readonly invalidations: readonly {
    readonly id: string;
    readonly kind: 'graph-entity' | 'rule' | 'feature' | 'evidence' | 'test' | 'relationship' | 'file';
    readonly reasons: readonly InvalidationReason[];
  }[];
  readonly impactBounded: boolean;
  readonly unboundedReasons: readonly string[];
}

export interface ReusedRecord {
  readonly id: string;
  readonly kind: 'rule' | 'feature' | 'evidence' | 'test' | 'relationship' | 'requirement';
  readonly freshnessVerified: true;
  readonly previousSourceSnapshotId: string;
  readonly currentSourceSnapshotId: string;
  readonly note?: string;
}

export interface UpdateDiagnostic {
  readonly code: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
  readonly relatedIds?: readonly string[];
}

/** Volatile timings — never mixed into deterministic artifact content. */
export interface UpdateExecutionMetrics {
  changeDetectionMs?: number;
  impactPlanningMs?: number;
  graphRefreshMs?: number;
  frontendAnalysisMs?: number;
  backendAnalysisMs?: number;
  documentationExtractionMs?: number;
  mergeValidationMs?: number;
  driftDetectionMs?: number;
  persistenceMs?: number;
  totalUpdateMs?: number;
  fullRegenerationMs?: number;
  filesAnalyzed?: number;
  recordsRegenerated?: number;
  recordsReused?: number;
  cacheHits?: number;
  cacheMisses?: number;
}

export interface DocumentationUpdatePlan {
  readonly schemaVersion: typeof DOCUMENTATION_UPDATE_SCHEMA_VERSION;
  readonly mode: DocumentationUpdateMode;
  readonly modeReasons: readonly string[];
  readonly changeSet: DocumentationChangeSet;
  readonly affectedScope: AffectedDocumentationScope;
  readonly reusableRecordIds: readonly string[];
  readonly requiredReanalysis: boolean;
  readonly requiredGraphRefresh: boolean;
  readonly requiredEvidenceRefresh: boolean;
  readonly expectedFallbackBehavior: string;
  readonly analyzerExecutionScope: AnalyzerExecutionScope;
  readonly regenerationKind: DocumentationRegenerationKind;
  readonly dryRun: boolean;
  readonly expectedBaseDocumentationRevision: number;
  readonly previousIdentity: DocumentationSnapshotIdentity;
  readonly plannedCurrentSourceSnapshotId: string;
}

export interface DocumentationUpdateResult {
  readonly schemaVersion: typeof DOCUMENTATION_UPDATE_SCHEMA_VERSION;
  readonly plan: DocumentationUpdatePlan;
  readonly completeness: UpdateCompleteness;
  readonly persisted: boolean;
  readonly blockedReason?: string;
  readonly snapshot?: DocumentationSnapshot;
  readonly driftReport?: DriftReport;
  readonly reusedRecords: readonly ReusedRecord[];
  readonly regeneratedRecordIds: readonly string[];
  readonly invalidatedRecordIds: readonly string[];
  readonly diagnostics: readonly UpdateDiagnostic[];
  readonly documentationDiagnostics: readonly DocumentationDiagnostic[];
  readonly associations?: readonly RequirementAssociationRecord[];
  readonly equivalence?: IncrementalEquivalenceReport;
  readonly metrics: UpdateExecutionMetrics;
  /**
   * Explicit: approved requirements are never auto-modified.
   */
  readonly mutatesApprovedRequirements: false;
  readonly analyzerExecutionScope: AnalyzerExecutionScope;
  readonly regenerationKind: DocumentationRegenerationKind;
}

export interface IncrementalEquivalenceReport {
  readonly compared: boolean;
  readonly equivalent: boolean;
  readonly mismatches: readonly string[];
  readonly note?: string;
}
