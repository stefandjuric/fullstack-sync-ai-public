import type { EvidenceReference } from '@fssync/docs';
import type { CsnImportSnapshot } from '../csn/types.js';
import type { ODataImportSnapshot } from '../odata/types.js';
import type {
  AnalysisCompleteness,
  ArtifactAvailability,
  CorrelationOutcome,
  FreshnessState,
  ProviderDiagnostic,
  SarifImportSnapshot,
} from '../types.js';

export const CORRELATION_PROVIDER_ID = 'cross-provider-correlation' as const;
export const CORRELATION_PROVIDER_VERSION = '0.1.0' as const;
export const CORRELATION_SCHEMA_VERSION = '1.0.0' as const;

export const CORRELATION_RELATIONSHIP_TYPES = [
  'csn-openapi-operation',
  'csn-sarif-finding',
  'csn-handler-candidate',
  'csn-documentation-proposal',
  'csn-test-subject-proposal',
  'csn-fiori-annotation-hook',
  'csn-odata-entity-set',
  'csn-odata-entity-type',
  'csn-odata-operation',
  'csn-odata-navigation',
] as const;
export type CorrelationRelationshipType = (typeof CORRELATION_RELATIONSHIP_TYPES)[number];

export const CORRELATION_MATCH_MECHANISMS = [
  'explicit-hook',
  'qualified-identity',
  'source-range',
  'unique-symbol',
  'path-method-heuristic',
  'name-hint',
  'file-candidate',
  'identity-hook-only',
] as const;
export type CorrelationMatchMechanism = (typeof CORRELATION_MATCH_MECHANISMS)[number];

export interface OpenApiOperationRef {
  /** Canonical id, typically `operation:METHOD /path` or `operationId:<id>`. */
  readonly id: string;
  readonly method: string;
  readonly path: string;
  readonly operationId?: string;
}

export interface HandlerSymbolCandidate {
  readonly id: string;
  readonly symbolName: string;
  readonly file?: string;
  readonly graphNodeId?: string;
  readonly kind?: 'service-handler' | 'entity-handler' | 'action-handler' | 'function-handler' | 'other';
}

export interface DocumentationTargetRef {
  readonly id: string;
  readonly kind: 'feature' | 'business-rule' | 'requirement';
  readonly displayName?: string;
  readonly reviewStatus?: 'approved' | 'suggested' | 'rejected' | 'deferred';
  readonly evidenceIds?: readonly string[];
}

export interface TestSubjectHint {
  readonly id: string;
  readonly canonicalId: string;
  readonly kind?: string;
  readonly displayName?: string;
  readonly testCaseId?: string;
}

export interface CorrelationLimits {
  readonly maxCorrelations: number;
  readonly maxCandidatesPerSource: number;
  readonly maxOpenApiOperations: number;
  readonly maxHandlerCandidates: number;
  readonly maxDocumentationTargets: number;
  readonly maxTestSubjects: number;
  readonly maxInputBytes: number;
}

export const DEFAULT_CORRELATION_LIMITS: CorrelationLimits = {
  maxCorrelations: 50_000,
  maxCandidatesPerSource: 32,
  maxOpenApiOperations: 10_000,
  maxHandlerCandidates: 10_000,
  maxDocumentationTargets: 10_000,
  maxTestSubjects: 10_000,
  maxInputBytes: 32 * 1024 * 1024,
};

export interface ProviderSnapshotRef {
  readonly providerId: string;
  readonly cacheKey?: string;
  readonly sourceSnapshotId?: string;
  readonly sourceSnapshotContentHash?: string;
  readonly freshness: FreshnessState;
  readonly availability: ArtifactAvailability;
  readonly artifactFingerprints: readonly string[];
}

export interface CorrelationRecord {
  readonly id: string;
  readonly projectId: string;
  readonly relationshipType: CorrelationRelationshipType;
  readonly resolution: CorrelationOutcome;
  readonly matchMechanism: CorrelationMatchMechanism;
  readonly sourceProviderId: string;
  readonly sourceEvidenceId: string;
  readonly targetProviderId: string;
  readonly targetEvidenceId: string;
  readonly supportingEvidenceIds: readonly string[];
  readonly reason: string;
  readonly confidence: 'high' | 'medium' | 'low' | 'none';
  readonly claimClass: 'imported-tool-claim' | 'inferred';
  readonly sourceSnapshotId: string;
  readonly targetSnapshotId?: string;
  readonly freshness: FreshnessState;
  readonly candidateTargetIds?: readonly string[];
  /** Docs/test proposals never auto-approve; satisfaction always unverified for tests. */
  readonly proposal?: {
    readonly reviewStatus: 'suggested';
    readonly satisfactionClaim?: 'unverified';
    readonly claimsRequirementSatisfaction?: false;
  };
  readonly evidence: readonly EvidenceReference[];
}

export interface CorrelationStatistics {
  readonly total: number;
  readonly exact: number;
  readonly inferred: number;
  readonly ambiguous: number;
  readonly unresolved: number;
  readonly byRelationshipType: Readonly<Record<string, number>>;
}

export interface CorrelationSnapshot {
  readonly schemaVersion: typeof CORRELATION_SCHEMA_VERSION;
  readonly providerId: typeof CORRELATION_PROVIDER_ID;
  readonly providerVersion: typeof CORRELATION_PROVIDER_VERSION;
  readonly projectId: string;
  readonly correlatedAt: string;
  readonly engineConfigHash: string;
  readonly cacheKey: string;
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly participatingProviders: readonly ProviderSnapshotRef[];
  readonly correlations: readonly CorrelationRecord[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly statistics: CorrelationStatistics;
  readonly fioriHooks: readonly string[];
  readonly unsupportedCapabilities: readonly string[];
  readonly claimClass: 'imported-tool-claim';
  readonly evidence: readonly EvidenceReference[];
}

export interface CorrelateProvidersRequest {
  readonly projectRoot: string;
  readonly projectId: string;
  /** When true (default), load `.fssync/intelligence/providers/{sap-csn,sarif,sap-odata}/current.json`. */
  readonly loadPersistedProviders?: boolean;
  readonly csnSnapshot?: CsnImportSnapshot;
  readonly sarifSnapshot?: SarifImportSnapshot;
  /** Single OData snapshot (legacy). Prefer odataSnapshots when multiple artifacts exist. */
  readonly odataSnapshot?: ODataImportSnapshot;
  /** F15.1: correlate against multiple independent OData artifact snapshots. */
  readonly odataSnapshots?: readonly ODataImportSnapshot[];
  readonly openApiOperations?: readonly OpenApiOperationRef[];
  readonly handlerCandidates?: readonly HandlerSymbolCandidate[];
  readonly documentationTargets?: readonly DocumentationTargetRef[];
  readonly testSubjects?: readonly TestSubjectHint[];
  readonly expectedProjectId?: string;
  readonly expectedSourceSnapshotContentHash?: string;
  readonly limits?: Partial<CorrelationLimits>;
  readonly nowIso?: string;
}

export interface CorrelationProjection {
  readonly schemaVersion: typeof CORRELATION_SCHEMA_VERSION;
  readonly providerId: typeof CORRELATION_PROVIDER_ID;
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly statistics: CorrelationStatistics;
  readonly correlations: readonly {
    readonly id: string;
    readonly relationshipType: CorrelationRelationshipType;
    readonly resolution: CorrelationOutcome;
    readonly matchMechanism: CorrelationMatchMechanism;
    readonly sourceEvidenceId: string;
    readonly targetEvidenceId: string;
    readonly reason: string;
    readonly claimClass: CorrelationRecord['claimClass'];
  }[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly unsupportedCapabilities: readonly string[];
  readonly fioriHookCount: number;
  readonly notes: readonly string[];
  readonly untrustedSourceData: true;
}

export interface LoadCorrelationResult {
  readonly availability: ArtifactAvailability;
  readonly snapshot: CorrelationSnapshot | null;
  readonly reason?: string;
}
