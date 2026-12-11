/**
 * External MCP provider foundation contracts (F15-R2).
 * SNAPSHOT acquisition only; LIVE_OPT_IN is rejected until a later iteration.
 */

export const EXTERNAL_MCP_SCHEMA_VERSION = '1.0.0' as const;
export const SAP_CAP_DOCS_PROVIDER_ID = 'sap-cap-docs' as const;
export const SAP_CAP_DOCS_PROVIDER_VERSION = '0.1.0' as const;
export const SAP_CAP_DOCS_ARTIFACT_ID = 'sap-cap-docs-snapshot' as const;

export const EXECUTION_MODES = ['DISABLED', 'SNAPSHOT', 'LIVE_OPT_IN'] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

export const EXTERNAL_CLAIM_CLASS = 'imported-tool-claim' as const;

export const TRUST_CLASSES = [
  'untrusted-external',
  'reviewed-snapshot',
  'rejected',
] as const;
export type TrustClass = (typeof TRUST_CLASSES)[number];

export const CORRELATION_OUTCOMES = ['exact', 'inferred', 'ambiguous', 'unresolved'] as const;
export type ExternalCorrelationOutcome = (typeof CORRELATION_OUTCOMES)[number];

/** Approved transport for F15-R2: stdio argv array only. */
export const APPROVED_TRANSPORTS = ['stdio'] as const;
export type ApprovedTransport = (typeof APPROVED_TRANSPORTS)[number];

export interface ProviderPin {
  readonly providerId: string;
  readonly displayName: string;
  readonly expectedServerName?: string;
  readonly expectedVersion?: string;
  readonly allowedTools: readonly string[];
  readonly deniedTools?: readonly string[];
  readonly maxResultBytes: number;
  readonly timeoutMs: number;
  readonly maxConcurrency: number;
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

export interface StdioProviderLaunch {
  readonly transport: 'stdio';
  /** Absolute path to node or another reviewed executable. */
  readonly command: string;
  /** Argv array only — never a shell string. */
  readonly args: readonly string[];
  readonly cwd: string;
  /** Isolated env map — no ambient credential inheritance. */
  readonly env: Readonly<Record<string, string>>;
}

export interface ExternalDocChunk {
  readonly id: string;
  readonly title: string;
  readonly sourceUrl?: string;
  readonly excerpt: string;
  readonly headingPath?: string;
}

export interface ExternalEvidenceProjection {
  readonly id: string;
  readonly claimClass: typeof EXTERNAL_CLAIM_CLASS;
  readonly providerId: string;
  readonly providerVersion: string;
  readonly externalToolName: string;
  readonly externalEvidenceId: string;
  readonly projectId: string;
  readonly queryId?: string;
  readonly queryText?: string;
  readonly sourceReference?: string;
  readonly headingPath?: string;
  readonly artifactFingerprint: string;
  readonly acquisitionTimestamp: string;
  readonly analysisTimestamp?: string;
  readonly freshness: 'current' | 'stale' | 'unknown';
  readonly trustClassification: TrustClass;
  readonly untrustedSourceData: true;
  readonly technicalReferenceOnly: true;
  readonly notARequirement: true;
  readonly redactedExcerpt?: string;
  readonly correlation: ExternalCorrelationOutcome;
  readonly diagnostics: readonly string[];
  readonly serializedChars: number;
}

export interface SapCapDocsQueryRecord {
  readonly queryId: string;
  readonly query: string;
  readonly maxResults: number;
  readonly latencyMs: number;
  readonly chunks: readonly ExternalDocChunk[];
  readonly diagnostics: readonly string[];
}

export interface SapCapDocsImportSnapshot {
  readonly schemaVersion: typeof EXTERNAL_MCP_SCHEMA_VERSION;
  readonly artifactId: typeof SAP_CAP_DOCS_ARTIFACT_ID;
  readonly providerId: typeof SAP_CAP_DOCS_PROVIDER_ID;
  readonly providerVersion: typeof SAP_CAP_DOCS_PROVIDER_VERSION;
  readonly projectId: string;
  readonly cacheKey: string;
  readonly acquisitionTimestamp: string;
  readonly freshness: 'current' | 'stale' | 'unknown';
  readonly claimClass: typeof EXTERNAL_CLAIM_CLASS;
  readonly untrustedSourceData: true;
  readonly technicalReferenceOnly: true;
  readonly notARequirement: true;
  readonly serverName: string;
  readonly serverVersion: string;
  readonly providerPackage: string;
  readonly onnxOverride?: string;
  readonly queries: readonly SapCapDocsQueryRecord[];
  readonly projections: readonly ExternalEvidenceProjection[];
  readonly diagnostics: readonly string[];
}

export interface LoadSapCapDocsResult {
  readonly availability:
    | 'AVAILABLE_CURRENT'
    | 'AVAILABLE_STALE'
    | 'MISSING'
    | 'CORRUPT'
    | 'INCOMPATIBLE'
    | 'BLOCKED';
  readonly snapshot: SapCapDocsImportSnapshot | null;
  readonly reason?: string;
}

export interface ExternalMcpToolDescriptor {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema?: unknown;
}

export interface ExternalMcpClientPort {
  getServerVersion(): { name?: string; version?: string } | undefined;
  listTools(): Promise<{ tools: readonly ExternalMcpToolDescriptor[] }>;
  callTool(input: {
    name: string;
    arguments: Record<string, unknown>;
  }): Promise<{
    content: Array<{ type: string; text?: string }>;
    isError?: boolean;
  }>;
  close(): Promise<void>;
}

export interface SapCapDocsAcquireRequest {
  readonly authz: AcquisitionAuthorization;
  readonly launch: StdioProviderLaunch;
  readonly queries: readonly { queryId: string; query: string; maxResults?: number }[];
  readonly providerPackage?: string;
  readonly onnxOverride?: string;
  /** Injected client for unit tests; production uses stdio launch. */
  readonly clientFactory?: (launch: StdioProviderLaunch) => Promise<ExternalMcpClientPort>;
  readonly signal?: AbortSignal;
}

export interface SapCapDocsAcquireResult {
  readonly ok: boolean;
  readonly snapshot?: SapCapDocsImportSnapshot;
  readonly persistedPath?: string;
  readonly diagnostics: readonly string[];
  readonly errorCode?: string;
  readonly errorMessage?: string;
}
