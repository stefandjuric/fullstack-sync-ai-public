/**
 * Unified Application Intelligence artifact availability states (F11.3).
 * Aligned with MCP ArtifactAvailability plus BLOCKED for fail-closed recovery.
 */
export const ARTIFACT_AVAILABILITY_STATES = [
  'AVAILABLE_CURRENT',
  'AVAILABLE_STALE',
  'MISSING',
  'INCOMPATIBLE',
  'CORRUPT',
  'INCOMPLETE',
  'UNSUPPORTED',
  'BLOCKED',
] as const;

export type ArtifactAvailability = (typeof ARTIFACT_AVAILABILITY_STATES)[number];

export const ARTIFACT_KINDS = [
  'documentation',
  'test-intelligence',
  'associations',
  'lifecycle-manifest',
  'execution-report-passive',
] as const;

export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const INTELLIGENCE_STAGES = [
  'configuration',
  'source-inventory',
  'dependency-graph',
  'living-documentation',
  'test-intelligence-discovery',
  'test-intelligence-traceability',
  'persistence',
] as const;

export type IntelligenceStage = (typeof INTELLIGENCE_STAGES)[number];

export interface ArtifactStatusEntry {
  readonly kind: ArtifactKind;
  readonly path: string;
  readonly availability: ArtifactAvailability;
  readonly schemaVersion?: string;
  readonly projectId?: string;
  readonly sourceSnapshotId?: string;
  readonly sourceSnapshotContentHash?: string;
  readonly notes: readonly string[];
  readonly recoveryAction?: string;
}

export interface LifecycleStatusReport {
  readonly schemaVersion: '1.0.0';
  readonly projectRoot: string;
  readonly projectId: string;
  readonly configPath: string;
  readonly configOk: boolean;
  readonly stack: {
    readonly frontendRoot: string;
    readonly backendRoot?: string;
    readonly openApiPath: string;
    readonly csharpAnalyzer?: string;
  };
  readonly capabilities: {
    readonly contractScan: boolean;
    readonly dependencyGraph: boolean;
    readonly livingDocumentation: boolean;
    readonly testIntelligence: boolean;
    readonly passiveExecutionReports: boolean;
    readonly controlledExecution: 'DISABLED_FOR_PUBLIC_ALPHA';
    readonly mcpUsableWhenArtifactsCurrent: boolean;
  };
  readonly workingTreeInventoryHash?: string;
  readonly artifacts: readonly ArtifactStatusEntry[];
  readonly mcpUsability: {
    readonly documentationTools: ArtifactAvailability;
    readonly testIntelligenceTools: ArtifactAvailability;
    readonly note: string;
  };
  readonly recoveryActions: readonly string[];
  readonly analysisLimitations: readonly string[];
  readonly metrics: {
    readonly statusDurationMs: number;
    readonly analyzerInvocations: 0;
    readonly outputBytes: number;
  };
  readonly publicReleaseReadiness: 'NOT_READY';
}

export interface LifecycleRefreshMetrics {
  readonly refreshDurationMs: number;
  readonly analyzerInvocations: number;
  readonly artifactGenerationCount: number;
  readonly artifactReuseCount: number;
  readonly stagesCompleted: readonly IntelligenceStage[];
  readonly stagesFailed: readonly IntelligenceStage[];
}

export interface LifecycleRefreshResult {
  readonly schemaVersion: '1.0.0';
  readonly ok: boolean;
  readonly projectRoot: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash: string;
  readonly mode: 'NO_CHANGE' | 'FULL_REFRESH' | 'PARTIAL_FAILURE' | 'BLOCKED';
  readonly reason: string;
  readonly documentationPath?: string;
  readonly testIntelligencePath?: string;
  readonly associationsPath?: string;
  readonly manifestPath?: string;
  readonly preservedApprovedRequirements: number;
  readonly preservedReviewedAssociations: number;
  readonly preservedHumanFeatures: number;
  readonly diagnostics: readonly string[];
  readonly recoveryActions: readonly string[];
  readonly metrics: LifecycleRefreshMetrics;
  readonly controlledExecution: 'DISABLED_FOR_PUBLIC_ALPHA';
}

export interface LifecycleManifest {
  readonly schemaVersion: '1.0.0';
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash: string;
  readonly generatedAt: string;
  readonly documentationPath: string;
  readonly testIntelligencePath: string;
  readonly associationsPath?: string;
  readonly refreshMode: LifecycleRefreshResult['mode'];
  readonly analyzerInvocations: number;
  readonly stagesCompleted: readonly IntelligenceStage[];
}
