import type {
  CorrelateProvidersRequest,
  CorrelationSnapshot,
} from '../correlation/types.js';
import type {
  ArtifactCandidate,
  LifecycleProviderId,
  ProviderLifecycleConfig,
  ProviderLifecyclePlan,
  ProviderLifecycleStatus,
} from '../lifecycle/types.js';
import type { ProviderDiagnostic } from '../types.js';

export const ORCHESTRATION_SCHEMA_VERSION = '1.0.0' as const;
export const ORCHESTRATION_ARTIFACT_ID = 'incremental-intelligence-refresh' as const;
export const ORCHESTRATION_ARTIFACT_VERSION = '0.1.0' as const;

/**
 * Executed (or skipped) refresh actions.
 * Distinct from LifecyclePlanAction — plans never execute.
 */
export const REFRESH_ACTIONS = [
  'no-change',
  'reuse',
  'reimport',
  'recorrelate',
  'blocked',
  'unsupported',
  'skipped',
] as const;
export type RefreshAction = (typeof REFRESH_ACTIONS)[number];

export const REFRESH_EXECUTION_STATUSES = [
  'pending',
  'executed',
  'reused',
  'skipped',
  'blocked',
  'failed',
  'unsupported',
] as const;
export type RefreshExecutionStatus = (typeof REFRESH_EXECUTION_STATUSES)[number];

export const GENERATION_CONSISTENCY = [
  'coherent',
  'partial',
  'incomplete',
  'failed',
] as const;
export type GenerationConsistency = (typeof GENERATION_CONSISTENCY)[number];

export const DEPENDENCY_REQUIREMENTS = ['required', 'optional'] as const;
export type DependencyRequirement = (typeof DEPENDENCY_REQUIREMENTS)[number];

export interface ProviderDependencyEdge {
  readonly from: LifecycleProviderId | 'correlation';
  readonly to: LifecycleProviderId | 'openapi' | 'documentation' | 'test-intelligence' | 'source-inventory';
  readonly requirement: DependencyRequirement;
  readonly reason: string;
}

export interface RefreshInvocationCounts {
  readonly lifecycleAssessments: number;
  readonly sarifImports: number;
  readonly csnImports: number;
  readonly odataImports: number;
  readonly correlationRuns: number;
  readonly providerPersists: number;
  readonly correlationPersists: number;
  readonly lifecyclePersists: number;
  /** Filesystem/hash validation work still occurs on NO_CHANGE. */
  readonly fingerprintValidations: number;
}

export interface ProviderRefreshActionResult {
  readonly providerId: LifecycleProviderId | 'correlation';
  readonly plannedAction: string;
  readonly action: RefreshAction;
  readonly status: RefreshExecutionStatus;
  readonly reason: string;
  readonly candidateId?: string;
  readonly artifactPath?: string;
  readonly previousCacheKey?: string;
  readonly resultCacheKey?: string;
  readonly completeness?: string;
  readonly diagnostics: readonly ProviderDiagnostic[];
}

export interface IncrementalRefreshRequest {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly config?: ProviderLifecycleConfig;
  readonly enableAutomaticDiscovery?: boolean;
  /**
   * Explicit artifact path overrides (project-relative).
   * Prefer over silent multi-candidate selection.
   */
  readonly selectedArtifacts?: {
    readonly sarif?: readonly string[];
    readonly 'sap-csn'?: string;
    /** F15.1: one path or many explicitly selected OData metadata artifacts. */
    readonly 'sap-odata'?: string | readonly string[];
  };
  /** When true, assess + plan only — do not import, correlate, or persist. */
  readonly dryRun?: boolean;
  /** Persist successful snapshots (default true when not dryRun). */
  readonly persist?: boolean;
  /** Persist post-refresh lifecycle status (default true when persist). */
  readonly persistLifecycle?: boolean;
  /** Force reimport even when fingerprints match (testing / recovery). */
  readonly forceReimport?: readonly LifecycleProviderId[];
  /** Force correlation recomputation even when plan says none. */
  readonly forceRecorrelate?: boolean;
  /** Skip correlation even when plan requires it. */
  readonly skipCorrelation?: boolean;
  readonly openApiOperations?: CorrelateProvidersRequest['openApiOperations'];
  readonly handlerCandidates?: CorrelateProvidersRequest['handlerCandidates'];
  readonly documentationTargets?: CorrelateProvidersRequest['documentationTargets'];
  readonly testSubjects?: CorrelateProvidersRequest['testSubjects'];
  readonly nowIso?: string;
}

export interface IncrementalRefreshResult {
  readonly schemaVersion: typeof ORCHESTRATION_SCHEMA_VERSION;
  readonly artifactId: typeof ORCHESTRATION_ARTIFACT_ID;
  readonly artifactVersion: typeof ORCHESTRATION_ARTIFACT_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly refreshedAt: string;
  readonly dryRun: boolean;
  /** Authoritative F14.5 plan used as required-work projection. */
  readonly plan: ProviderLifecyclePlan;
  readonly preLifecycle: ProviderLifecycleStatus;
  readonly postLifecycle?: ProviderLifecycleStatus;
  readonly actions: readonly ProviderRefreshActionResult[];
  readonly invocations: RefreshInvocationCounts;
  readonly generationConsistency: GenerationConsistency;
  readonly correlationSnapshot?: CorrelationSnapshot;
  readonly participatingCacheKeys: Readonly<Record<string, string>>;
  readonly skippedWork: readonly string[];
  readonly blockedWork: readonly string[];
  readonly unsupportedWork: readonly string[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly cacheKey: string;
  /**
   * Orchestration completes its own stages only.
   * Never claims scanner/cds/analyzer analysis completed.
   */
  readonly analysisCompleted: false;
  readonly analyzerIncrementalClaim: false;
}

export interface IncrementalRefreshProjection {
  readonly schemaVersion: typeof ORCHESTRATION_SCHEMA_VERSION;
  readonly artifactId: typeof ORCHESTRATION_ARTIFACT_ID;
  readonly projectId: string;
  readonly dryRun: boolean;
  readonly generationConsistency: GenerationConsistency;
  readonly actionSummaries: readonly {
    readonly providerId: string;
    readonly action: RefreshAction;
    readonly status: RefreshExecutionStatus;
    readonly reason: string;
  }[];
  readonly invocations: RefreshInvocationCounts;
  readonly planSummary: {
    readonly requiredPassiveImports: readonly string[];
    readonly requiredCorrelationRecomputation: boolean;
    readonly executed: false;
  };
  readonly skippedWork: readonly string[];
  readonly blockedWork: readonly string[];
  readonly unsupportedWork: readonly string[];
  readonly notes: readonly string[];
  readonly untrustedSourceData: true;
  readonly analysisCompleted: false;
  readonly analyzerIncrementalClaim: false;
}

export type CandidateResolver = (
  providerId: LifecycleProviderId,
  candidates: readonly ArtifactCandidate[],
  request: IncrementalRefreshRequest,
) => { readonly path: string; readonly candidateId?: string } | { readonly error: string };
