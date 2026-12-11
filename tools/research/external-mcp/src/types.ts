export const EXECUTION_MODES = ['DISABLED', 'SNAPSHOT', 'LIVE_OPT_IN'] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

export const CLAIM_CLASS = 'imported-tool-claim' as const;

export const CORRELATION_OUTCOMES = ['exact', 'inferred', 'ambiguous', 'unresolved'] as const;
export type CorrelationOutcome = (typeof CORRELATION_OUTCOMES)[number];

export const TRUST_CLASSES = [
  'untrusted-external',
  'reviewed-snapshot',
  'rejected',
] as const;
export type TrustClass = (typeof TRUST_CLASSES)[number];

export interface ProviderPin {
  readonly providerId: string;
  readonly displayName: string;
  readonly expectedServerName?: string;
  readonly expectedVersion?: string;
  readonly allowedTools: readonly string[];
  readonly deniedTools?: readonly string[];
  readonly maxResultBytes: number;
  readonly timeoutMs: number;
}

export interface AcquisitionAuthorization {
  readonly mode: ExecutionMode;
  readonly projectId: string;
  readonly projectRoot: string;
  readonly providerIds: readonly string[];
  readonly toolNames: readonly string[];
  readonly callerId: string;
  readonly authorizedAt: string;
}

export interface ExternalEvidenceProjection {
  readonly id: string;
  readonly claimClass: typeof CLAIM_CLASS;
  readonly providerId: string;
  readonly providerVersion: string;
  readonly externalToolName: string;
  readonly externalEvidenceId: string;
  readonly projectId: string;
  readonly branchOrCommit?: string;
  readonly file?: string;
  readonly symbolName?: string;
  readonly sourceReference?: string;
  readonly artifactFingerprint: string;
  readonly acquisitionTimestamp: string;
  readonly analysisTimestamp?: string;
  readonly freshness: 'current' | 'stale' | 'unknown';
  readonly trustClassification: TrustClass;
  readonly untrustedSourceData: true;
  readonly redactedExcerpt?: string;
  readonly correlation: CorrelationOutcome;
  readonly correlatedTargetId?: string;
  readonly diagnostics: readonly string[];
  readonly serializedChars: number;
}

export interface NativeContextItem {
  readonly id: string;
  readonly kind: 'source' | 'requirement' | 'graph' | 'sarif';
  readonly text: string;
  readonly priority: number;
}

export interface EnrichmentComparison {
  readonly profile: 'native-only' | 'native-plus-raw-external' | 'native-plus-normalized-budgeted';
  readonly retainedNativeIds: readonly string[];
  readonly retainedExternalIds: readonly string[];
  readonly duplicateCount: number;
  readonly falseAssociationCount: number;
  readonly provenancePreserved: boolean;
  readonly budgetChars: number;
  readonly usedChars: number;
  readonly budgetCompliant: boolean;
  readonly invalidEvidenceRefs: number;
}
