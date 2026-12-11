import type { EvidenceReference } from '@fssync/docs';
import type { ImportLimits } from './limits.js';

export const INTELLIGENCE_SCHEMA_VERSION = '1.0.0' as const;
export const SARIF_PROVIDER_ID = 'sarif' as const;
export const SARIF_PROVIDER_VERSION = '0.1.0' as const;

export const PROVIDER_KINDS = [
  'native-analyzer',
  'artifact-importer',
  'managed-external-tool',
  'external-system-connector',
] as const;
export type ProviderKind = (typeof PROVIDER_KINDS)[number];

export const LIFECYCLE_STAGES = [
  'discover',
  'plan',
  'collect',
  'validate',
  'normalize',
  'correlate',
  'persist',
  'project',
] as const;
export type LifecycleStage = (typeof LIFECYCLE_STAGES)[number];

export const ANALYSIS_COMPLETENESS = [
  'complete',
  'partial',
  'failed',
  'unsupported',
] as const;
export type AnalysisCompleteness = (typeof ANALYSIS_COMPLETENESS)[number];

export const FRESHNESS_STATES = [
  'current',
  'stale',
  'historical',
  'unknown',
] as const;
export type FreshnessState = (typeof FRESHNESS_STATES)[number];

export const CLAIM_CLASSES = [
  'native-observed',
  'imported-tool-claim',
  'human-approved',
  'inferred',
  'contradiction',
] as const;
export type ClaimClass = (typeof CLAIM_CLASSES)[number];

export const CORRELATION_OUTCOMES = [
  'exact',
  'inferred',
  'ambiguous',
  'unresolved',
] as const;
export type CorrelationOutcome = (typeof CORRELATION_OUTCOMES)[number];

export const ARTIFACT_AVAILABILITY = [
  'AVAILABLE_CURRENT',
  'AVAILABLE_STALE',
  'MISSING',
  'INCOMPATIBLE',
  'CORRUPT',
  'INCOMPLETE',
  'UNSUPPORTED',
  'BLOCKED',
] as const;
export type ArtifactAvailability = (typeof ARTIFACT_AVAILABILITY)[number];

export const PROVIDER_READINESS_FLAGS = [
  'technology-detected',
  'provider-available',
  'provider-configured',
  'artifact-available',
  'analysis-completed',
  'partial-analysis',
  'missing-evidence',
  'unsupported-input',
  'failed-provider',
  'import-completed',
  'import-partial',
  'input-malformed',
  'analysis-source-unknown',
] as const;
export type ProviderReadinessFlag = (typeof PROVIDER_READINESS_FLAGS)[number];

export const PRODUCER_SEVERITIES = ['error', 'warning', 'note', 'none', 'unknown'] as const;
export type ProducerSeverity = (typeof PRODUCER_SEVERITIES)[number];

export const NORMALIZED_SEVERITIES = [
  'error',
  'warning',
  'note',
  'none',
  'unknown',
] as const;
export type NormalizedSeverity = (typeof NORMALIZED_SEVERITIES)[number];

export const RESULT_KINDS = [
  'fail',
  'pass',
  'review',
  'open',
  'notApplicable',
  'informational',
  'unknown',
] as const;
export type ResultKind = (typeof RESULT_KINDS)[number];

export interface ProviderIdentity {
  readonly id: string;
  readonly version: string;
  readonly kind: ProviderKind;
  readonly displayName: string;
}

export interface ProviderCapability {
  readonly identity: ProviderIdentity;
  readonly supportedInputFormats: readonly string[];
  readonly network: 'deny' | 'allow-explicit';
  readonly childProcess: 'deny' | 'allow-explicit';
  readonly summary: string;
}

export interface ProviderDiagnostic {
  readonly code: string;
  readonly severity: 'info' | 'warning' | 'error';
  readonly message: string;
  readonly stage: LifecycleStage;
  readonly runIndex?: number;
  readonly detail?: string;
}

export interface ProviderInputArtifact {
  readonly path: string;
  readonly sha256: string;
  readonly byteLength: number;
}

export interface SourceSpan {
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine: number;
  readonly endColumn: number;
}

/** How much of a declaration the coordinates actually cover. */
export const SPAN_COMPLETENESS = ['start-only', 'name-token', 'declaration-verified'] as const;
export type SpanCompleteness = (typeof SPAN_COMPLETENESS)[number];

/** Where a source coordinate came from. */
export const LOCATION_ORIGINS = [
  'compiler-declared',
  'source-verified',
  'inferred',
  'ambiguous',
  'unresolved',
] as const;
export type LocationOrigin = (typeof LOCATION_ORIGINS)[number];

/** Whether the coordinate still matches the CDS file it names. */
export const LOCATION_FRESHNESS = ['current', 'stale', 'missing-source', 'unknown'] as const;
export type LocationFreshness = (typeof LOCATION_FRESHNESS)[number];

export const LOCATION_CONFIDENCE = ['high', 'medium', 'low'] as const;
export type LocationConfidence = (typeof LOCATION_CONFIDENCE)[number];

/**
 * Bounded alternate source hit when resolution is ambiguous or when
 * compiler metadata conflicts with indexed declarations.
 */
export interface SourceLocationCandidate {
  readonly file: string;
  readonly startLine: number;
  readonly startColumn: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly spanCompleteness?: SpanCompleteness;
  readonly kind?: string;
  readonly qualifiedName?: string;
  readonly localName?: string;
  readonly owningScope?: string;
  readonly reason: string;
}

export interface ResolvedSourceLocation {
  readonly originalUri?: string;
  readonly resolvedPath?: string;
  readonly span?: SourceSpan;
  readonly resolution: 'resolved' | 'unresolved' | 'rejected';
  readonly rejectionReason?: string;
  readonly artifactIndex?: number;
  /** 1-based start line of the declaration name token when known. */
  readonly startLine?: number;
  /** 1-based start column. Present whenever startLine is known. */
  readonly startColumn?: number;
  /**
   * `start-only` is a point coordinate (end equals start).
   * `name-token` is the compiler end of the declaration name.
   * `declaration-verified` is an independently checked declaration extent.
   */
  readonly spanCompleteness?: SpanCompleteness;
  /**
   * Preserves the compiler name-token end when `span` is upgraded to a
   * declaration-verified body extent.
   */
  readonly nameTokenSpan?: SourceSpan;
  readonly locationOrigin?: LocationOrigin;
  /** SHA-256 of the CDS file bytes used for verification, when the file was read. */
  readonly sourceFingerprint?: string;
  readonly locationFreshness?: LocationFreshness;
  readonly confidence?: LocationConfidence;
  /** Deterministically ordered alternate candidates (ambiguous / conflicting). */
  readonly candidates?: readonly SourceLocationCandidate[];
}

export interface SymbolSpanRef {
  readonly file: string;
  readonly symbolName: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly graphNodeId?: string;
  readonly kind?: string;
}

export interface SourceInventory {
  /** Project-relative POSIX paths present in the snapshot inventory. */
  readonly files: ReadonlySet<string> | readonly string[];
  /** Optional symbol spans for symbol-level correlation. */
  readonly symbols?: readonly SymbolSpanRef[];
  readonly inventoryContentHash?: string;
}

export interface EntityCorrelationResult {
  readonly outcome: CorrelationOutcome;
  readonly level: 'file' | 'symbol' | 'none';
  readonly file?: string;
  readonly graphNodeIds?: readonly string[];
  readonly symbolNames?: readonly string[];
  readonly reason: string;
}

export interface FindingSuppression {
  readonly status?: string;
  readonly kind?: string;
  readonly justification?: string;
}

export interface NormalizedFinding {
  readonly id: string;
  readonly occurrenceId: string;
  readonly logicalId: string;
  readonly runId: string;
  readonly toolKey: string;
  readonly ruleId: string;
  readonly ruleIndex?: number;
  readonly producerSeverity: ProducerSeverity;
  readonly normalizedSeverity: NormalizedSeverity;
  readonly resultKind: ResultKind;
  readonly message: string;
  readonly messageRedacted: boolean;
  readonly locations: readonly ResolvedSourceLocation[];
  readonly primaryLocation?: ResolvedSourceLocation;
  readonly fingerprints: Readonly<Record<string, string>>;
  readonly partialFingerprints: Readonly<Record<string, string>>;
  readonly suppressions: readonly FindingSuppression[];
  readonly baselineState?: string;
  readonly correlations: readonly EntityCorrelationResult[];
  readonly evidence: readonly EvidenceReference[];
  readonly claimClass: 'imported-tool-claim';
  readonly isConfirmedDefect: false;
  readonly freshness: FreshnessState;
}

export interface SarifTool {
  readonly toolKey: string;
  readonly name: string;
  readonly version?: string;
  readonly organization?: string;
  readonly informationUri?: string;
}

export interface SarifRule {
  readonly ruleKey: string;
  readonly toolKey: string;
  readonly ruleId: string;
  readonly name?: string;
  readonly shortDescription?: string;
  readonly fullDescription?: string;
  readonly helpUri?: string;
  readonly defaultLevel?: ProducerSeverity;
}

export interface ExternalAnalysisRun {
  readonly runId: string;
  readonly runIndex: number;
  readonly toolKey: string;
  readonly invocationComplete?: boolean;
  readonly executionSuccessful?: boolean;
  readonly resultsPresent: boolean;
  readonly resultCount: number;
  readonly unsupportedConstructs: readonly string[];
}

export interface SarifImportSnapshot {
  readonly schemaVersion: typeof INTELLIGENCE_SCHEMA_VERSION;
  readonly providerId: typeof SARIF_PROVIDER_ID;
  readonly providerVersion: typeof SARIF_PROVIDER_VERSION;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly inventoryContentHash?: string;
  readonly artifactHashes: readonly ProviderInputArtifact[];
  readonly tools: readonly SarifTool[];
  readonly rules: readonly SarifRule[];
  readonly runs: readonly ExternalAnalysisRun[];
  readonly findings: readonly NormalizedFinding[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly claimClass: 'imported-tool-claim';
  readonly omittedResultCount: number;
  readonly unsupportedConstructs: readonly string[];
  readonly importedAt: string;
  readonly cacheKey: string;
}

export interface SarifImportRequest {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly artifactPaths: readonly string[];
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly inventory?: SourceInventory;
  readonly uriBaseOverrides?: Readonly<Record<string, string>>;
  readonly limits?: Partial<ImportLimits>;
}

export interface ProviderReadiness {
  readonly flags: readonly ProviderReadinessFlag[];
  readonly technologyDetected: boolean;
  readonly providerAvailable: boolean;
  readonly providerConfigured: boolean;
  readonly notes: readonly string[];
}

export interface SarifFindingProjection {
  readonly findingId: string;
  readonly logicalId: string;
  readonly toolKey: string;
  readonly ruleId: string;
  readonly producerSeverity: ProducerSeverity;
  readonly normalizedSeverity: NormalizedSeverity;
  readonly resultKind: ResultKind;
  readonly message: string;
  readonly suppressed: boolean;
  readonly file?: string;
  readonly span?: SourceSpan;
  readonly correlationOutcome: CorrelationOutcome;
  readonly freshness: FreshnessState;
  readonly untrustedSourceData: true;
}

export interface SarifProjection {
  readonly schemaVersion: typeof INTELLIGENCE_SCHEMA_VERSION;
  readonly providerId: typeof SARIF_PROVIDER_ID;
  readonly completeness: AnalysisCompleteness;
  readonly freshness: FreshnessState;
  readonly countsBySeverity: Readonly<Record<NormalizedSeverity, number>>;
  readonly findingCount: number;
  readonly suppressedCount: number;
  readonly resolvedLocationCount: number;
  readonly unresolvedLocationCount: number;
  readonly diagnosticCount: number;
  readonly findings: readonly SarifFindingProjection[];
  readonly diagnostics: readonly ProviderDiagnostic[];
  readonly notes: readonly string[];
}

export interface LoadSarifResult {
  readonly availability: ArtifactAvailability;
  readonly snapshot: SarifImportSnapshot | null;
  readonly reason?: string;
}
