import type {
  ArtifactAvailability,
  FreshnessState,
  LifecycleStage,
  ProviderDiagnostic,
  ProviderKind,
  ProviderReadinessFlag,
} from '../types.js';

export const LIFECYCLE_SCHEMA_VERSION = '1.0.0' as const;
export const LIFECYCLE_ARTIFACT_ID = 'provider-lifecycle' as const;
export const LIFECYCLE_ARTIFACT_VERSION = '0.1.0' as const;

/** Catalog providers in scope for F14.5 discovery/lifecycle. */
export const LIFECYCLE_PROVIDER_IDS = [
  'sarif',
  'sap-csn',
  'cross-provider-correlation',
  'sap-odata',
  'openapi-cap',
  'sap-fiori',
] as const;
export type LifecycleProviderId = (typeof LIFECYCLE_PROVIDER_IDS)[number];

export const IMPLEMENTATION_STATUSES = [
  'implemented',
  'discovery-only',
  'hook-only',
  'planned',
  'unsupported',
] as const;
export type ImplementationStatus = (typeof IMPLEMENTATION_STATUSES)[number];

export const CONFIGURATION_STATUSES = [
  'unconfigured',
  'configured',
  'unsupported-configuration',
  'not-applicable',
] as const;
export type ConfigurationStatus = (typeof CONFIGURATION_STATUSES)[number];

/**
 * Distinct provider lifecycle classifications.
 * Do not collapse unsuccessful outcomes into a generic error.
 */
export const PROVIDER_LIFECYCLE_STATES = [
  'available-unconfigured',
  'configured-artifact-missing',
  'artifact-candidate-unvalidated',
  'artifact-invalid',
  'provider-unsupported',
  'provider-hook-only',
  'snapshot-missing',
  'snapshot-available-current',
  'snapshot-available-stale',
  'snapshot-incompatible',
  'snapshot-corrupt',
  'snapshot-incomplete',
  'provider-blocked',
  'multiple-candidates',
] as const;
export type ProviderLifecycleState = (typeof PROVIDER_LIFECYCLE_STATES)[number];

export const ARTIFACT_CANDIDATE_KINDS = [
  'sarif',
  'csn-json',
  'odata-metadata',
  'openapi-json',
  'openapi-yaml',
  'correlation-snapshot',
  'unknown',
] as const;
export type ArtifactCandidateKind = (typeof ARTIFACT_CANDIDATE_KINDS)[number];

export const DETECTION_CONFIDENCES = ['high', 'medium', 'low', 'rejected'] as const;
export type DetectionConfidence = (typeof DETECTION_CONFIDENCES)[number];

export const CANDIDATE_ORIGINS = ['explicit-config', 'automatic-discovery'] as const;
export type CandidateOrigin = (typeof CANDIDATE_ORIGINS)[number];

export const LIFECYCLE_PLAN_ACTIONS = [
  'none',
  'configure-provider',
  'resolve-multiple-candidates',
  'passive-import',
  'recompute-correlation',
  'replace-corrupt-snapshot',
  'unsupported-work',
  'blocked',
  'await-importer',
] as const;
export type LifecyclePlanAction = (typeof LIFECYCLE_PLAN_ACTIONS)[number];

export const STAGE_SIGNAL_STATUSES = [
  'not-started',
  'ready',
  'required',
  'blocked',
  'unsupported',
  'completed-externally',
] as const;
export type StageSignalStatus = (typeof STAGE_SIGNAL_STATUSES)[number];

export interface DiscoveryLimits {
  readonly maxDepth: number;
  readonly maxExaminedPaths: number;
  readonly maxCandidates: number;
  readonly maxBytesPerFile: number;
  readonly maxAggregateBytes: number;
}

export const DEFAULT_DISCOVERY_LIMITS: DiscoveryLimits = {
  maxDepth: 8,
  maxExaminedPaths: 5_000,
  maxCandidates: 64,
  maxBytesPerFile: 8 * 1024 * 1024,
  maxAggregateBytes: 32 * 1024 * 1024,
};

/**
 * Optional, non-mandatory provider configuration.
 * Prefer explicit paths over heuristic discovery.
 */
export interface ProviderLifecycleConfig {
  readonly providers?: {
    readonly sarif?: {
      readonly artifactPaths?: readonly string[];
    };
    readonly 'sap-csn'?: {
      readonly artifactPath?: string;
      readonly artifactPaths?: readonly string[];
    };
    readonly 'sap-odata'?: {
      readonly artifactPaths?: readonly string[];
    };
    readonly 'openapi-cap'?: {
      readonly artifactPaths?: readonly string[];
    };
  };
  /** Extra project-relative roots searched after defaults (still bounded). */
  readonly discoveryRoots?: readonly string[];
  readonly limits?: Partial<DiscoveryLimits>;
}

export interface ArtifactCandidate {
  readonly id: string;
  readonly providerId: LifecycleProviderId;
  readonly kind: ArtifactCandidateKind;
  readonly relativePath: string;
  readonly origin: CandidateOrigin;
  readonly detectionConfidence: DetectionConfidence;
  readonly byteLength?: number;
  readonly contentFingerprint?: string;
  /** Filename/hint detection only — never implies validated import. */
  readonly validated: false;
  readonly diagnostics: readonly ProviderDiagnostic[];
}

export interface ProviderSnapshotStatus {
  readonly availability: ArtifactAvailability;
  readonly freshness: FreshnessState;
  readonly cacheKey?: string;
  readonly sourceSnapshotId?: string;
  readonly sourceSnapshotContentHash?: string;
  readonly artifactFingerprints: readonly string[];
  readonly reason?: string;
}

export interface CorrelationFreshnessStatus {
  readonly availability: ArtifactAvailability;
  readonly freshness: FreshnessState;
  readonly cacheKey?: string;
  readonly inputFingerprints: readonly string[];
  readonly recomputationRequired: boolean;
  readonly reason?: string;
  readonly invalidatedBy?: readonly string[];
}

export interface ProviderReadinessRecord {
  readonly providerId: LifecycleProviderId;
  readonly displayName: string;
  readonly kind: ProviderKind;
  readonly implementationStatus: ImplementationStatus;
  readonly configurationStatus: ConfigurationStatus;
  readonly lifecycleState: ProviderLifecycleState;
  readonly artifactDiscoverySupport: boolean;
  readonly passiveImportSupport: boolean;
  readonly requiredArtifactTypes: readonly ArtifactCandidateKind[];
  readonly optionalDependencies: readonly string[];
  readonly existingArtifactPresence: 'none' | 'single' | 'multiple' | 'configured-missing';
  readonly snapshotAvailability: ArtifactAvailability;
  readonly snapshotFreshness: FreshnessState;
  readonly correlationSupport: 'full' | 'hooks-only' | 'none';
  readonly knownLimitations: readonly string[];
  readonly readinessFlags: readonly ProviderReadinessFlag[];
  readonly candidateIds: readonly string[];
  readonly snapshot?: ProviderSnapshotStatus;
  readonly stageSignals: Readonly<Partial<Record<LifecycleStage, StageSignalStatus>>>;
  readonly diagnostics: readonly ProviderDiagnostic[];
}

export interface LifecyclePlanItem {
  readonly providerId: LifecycleProviderId | 'correlation' | 'system';
  readonly action: LifecyclePlanAction;
  readonly reason: string;
  readonly blocking: boolean;
  readonly relatedCandidateIds?: readonly string[];
}

export interface ProviderLifecyclePlan {
  readonly items: readonly LifecyclePlanItem[];
  readonly requiredPassiveImports: readonly LifecycleProviderId[];
  readonly requiredCorrelationRecomputation: boolean;
  readonly unsupportedWork: readonly string[];
  readonly blockedOperations: readonly string[];
  /** Plans are projections of required work — never executed operations. */
  readonly executed: false;
}

export interface DiscoveryStats {
  readonly examinedPaths: number;
  readonly candidateCount: number;
  readonly rejectedUnsafePaths: number;
  readonly rejectedOversized: number;
  readonly truncatedByDepth: boolean;
  readonly truncatedByPathBudget: boolean;
  readonly truncatedByCandidateBudget: boolean;
  readonly aggregateBytesInspected: number;
}

export interface ProviderLifecycleStatus {
  readonly schemaVersion: typeof LIFECYCLE_SCHEMA_VERSION;
  readonly artifactId: typeof LIFECYCLE_ARTIFACT_ID;
  readonly artifactVersion: typeof LIFECYCLE_ARTIFACT_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId?: string;
  readonly sourceSnapshotContentHash?: string;
  readonly discoveredAt: string;
  readonly providers: readonly ProviderReadinessRecord[];
  readonly candidates: readonly ArtifactCandidate[];
  readonly correlation: CorrelationFreshnessStatus;
  readonly plan: ProviderLifecyclePlan;
  readonly discovery: DiscoveryStats;
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly cacheKey: string;
  /**
   * Explicit: discovery/lifecycle never completes provider analysis.
   * Finding an artifact is not import, correlate, or project completion.
   */
  readonly analysisCompleted: false;
}

export interface ProviderLifecycleProjection {
  readonly schemaVersion: typeof LIFECYCLE_SCHEMA_VERSION;
  readonly artifactId: typeof LIFECYCLE_ARTIFACT_ID;
  readonly projectId: string;
  readonly analysisCompleted: false;
  readonly providers: readonly {
    readonly providerId: LifecycleProviderId;
    readonly implementationStatus: ImplementationStatus;
    readonly configurationStatus: ConfigurationStatus;
    readonly lifecycleState: ProviderLifecycleState;
    readonly snapshotAvailability: ArtifactAvailability;
    readonly snapshotFreshness: FreshnessState;
    readonly passiveImportSupport: boolean;
    readonly artifactDiscoverySupport: boolean;
    readonly candidateCount: number;
    readonly knownLimitations: readonly string[];
  }[];
  readonly candidateSummaries: readonly {
    readonly providerId: LifecycleProviderId;
    readonly kind: ArtifactCandidateKind;
    readonly relativePath: string;
    readonly origin: CandidateOrigin;
    readonly detectionConfidence: DetectionConfidence;
    readonly validated: false;
  }[];
  readonly correlation: {
    readonly availability: ArtifactAvailability;
    readonly freshness: FreshnessState;
    readonly recomputationRequired: boolean;
    readonly reason?: string;
  };
  readonly planSummary: {
    readonly itemCount: number;
    readonly requiredPassiveImports: readonly LifecycleProviderId[];
    readonly requiredCorrelationRecomputation: boolean;
    readonly blockedCount: number;
    readonly executed: false;
  };
  readonly discovery: DiscoveryStats;
  readonly notes: readonly string[];
  readonly untrustedSourceData: true;
}

export interface AssessProviderLifecycleRequest {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly sourceSnapshotId?: string;
  readonly sourceSnapshotContentHash?: string;
  readonly config?: ProviderLifecycleConfig;
  readonly nowIso?: string;
  /** When false, skip filesystem discovery roots (explicit config only). Default true. */
  readonly enableAutomaticDiscovery?: boolean;
}

export interface LoadLifecycleResult {
  readonly availability: ArtifactAvailability;
  readonly status: ProviderLifecycleStatus | null;
  readonly reason?: string;
}
