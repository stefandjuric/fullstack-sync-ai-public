import type {
  DiagnosticClassification,
  EdgeType,
  GraphChunkIndexSummary,
  ImpactRelation,
  ProjectGraphSnapshot,
  SourceSnippetProvider,
} from '@fssync/core';
import type {
  OperationSeed,
  SnippetCompleteness,
  SymbolSeed,
  TaskDirection,
  TaskOperationContract,
} from '@fssync/context';

export const EVAL_DATASET_VERSION = '1.0.0' as const;
export const EVAL_DATASET_V2_VERSION = '2.0.0' as const;
export type EvalDatasetVersion = typeof EVAL_DATASET_VERSION | typeof EVAL_DATASET_V2_VERSION;
export const EVAL_REPORT_VERSION = '1.0.0' as const;
export const DEFAULT_EVAL_BUDGETS = [8_000, 16_000, 32_000, 256 * 1024] as const;
export const DEFAULT_EVAL_K_VALUES = [5, 10, 20] as const;

export const LABEL_PROVENANCE_KINDS = ['verified-graph', 'verified-behavior', 'candidate'] as const;

export type LabelProvenance = (typeof LABEL_PROVENANCE_KINDS)[number];

export const RELEVANCE_UNIT_KINDS = [
  'symbol',
  'operation',
  'file',
  'diagnostic',
  'behavior',
] as const;

export type RelevanceUnitKind = (typeof RELEVANCE_UNIT_KINDS)[number];

/**
 * Canonical identifier for one evaluable unit:
 * - `symbol:<relative-file>#<name>`
 * - `operation:<METHOD> <path>`
 * - `file:<relative-file>`
 * - `diagnostic:<relative-file>:<line>:<reason>`
 * - `behavior:<slug>`
 */
export type CanonicalUnitId = string;

export interface LabeledUnit {
  unitId: CanonicalUnitId;
  kind: RelevanceUnitKind;
  provenance: LabelProvenance;
  /** Independent source justification (source file, test file, or contract), never retrieval output. */
  basis: string;
}

export interface IrrelevantUnit {
  unitId: CanonicalUnitId;
  kind: RelevanceUnitKind;
  basis: string;
}

export interface EvalTaskQuery {
  description?: string;
  nodeIds?: readonly string[];
  symbols?: readonly (string | SymbolSeed)[];
  files?: readonly string[];
  operations?: readonly (string | OperationSeed)[];
  direction: TaskDirection;
  maxDepth: number;
  relation: ImpactRelation;
  edgeType?: EdgeType;
  classifications?: readonly DiagnosticClassification[];
}

export interface SourceEvidenceSpan {
  /** Project-relative POSIX file path in the frozen target repository. */
  file: string;
  /** 1-based inclusive start line of the required behavioral evidence. */
  startLine: number;
  /** 1-based inclusive end line of the required behavioral evidence. */
  endLine: number;
  /**
   * Exact code substrings from the frozen source that must appear in returned snippet code
   * covering this span to count as complete behavioral evidence (symbol presence alone is never sufficient).
   */
  requiredCodeFragments: readonly string[];
  /**
   * Canonical unit id of the enclosing frontend symbol in the static graph, or `null`
   * when outside static frontend symbol ownership (e.g. backend C# or module-level code).
   */
  analyzableOwnerUnitId: CanonicalUnitId | null;
}

export interface BehavioralEvidenceRequirement {
  id: string;
  title: string;
  /** Optional linked behavior unit id from `task.relevant`. */
  behaviorUnitId?: CanonicalUnitId;
  /**
   * Whether the frozen frontend snapshot can theoretically extract source snippets for this item:
   * - `'analyzable'`: exists in scanned frontend `.ts`/`.tsx` source
   * - `'outside-frontend-scope'`: lives in backend code, tests, or unscanned files (analyzer blind spot)
   */
  scope: 'analyzable' | 'outside-frontend-scope';
  /** Independent frozen-source justification (file:lines). */
  basis: string;
  spans: readonly SourceEvidenceSpan[];
}

export interface EvalTask {
  id: string;
  title: string;
  summary: string;
  query: EvalTaskQuery;
  /** Independently verified relevant units (`verified-graph` and `verified-behavior`). */
  relevant: readonly LabeledUnit[];
  /** Unverified candidate units tracked separately and excluded from ground-truth relevant sets. */
  candidates: readonly LabeledUnit[];
  /** Explicitly judged non-relevant units. Unlisted units are unjudged, never assumed irrelevant. */
  irrelevant: readonly IrrelevantUnit[];
  /** Optional frozen-source behavioral evidence requirements evaluated against returned source snippets. */
  evidenceRequirements?: readonly BehavioralEvidenceRequirement[];
  /** Explicit statement of known label incompleteness for this task. */
  incompleteLabelsNote: string;
}

export interface CheckpointMetadata {
  projectName: string;
  expectedCommit: string;
  scannerBaseCommit: string;
  openapiArtifact: {
    description: string;
    expectedSha256: string;
    expectedOperationCount: number;
    expectedOpenApiVersion: string;
  };
}

export interface RecordedLiveMcpObservation {
  recordedAt: string;
  server: string;
  taskId: string;
  seedInput: string;
  direction: TaskDirection;
  relation: ImpactRelation;
  maxDepth: number;
  characterBudget: number;
  serializedCharacters: number;
  returnedNodes: number;
  budgetOmittedNodes: number;
  budgetOmittedRelationships: number;
  globalDiagnostics: number;
  taskScopedDiagnostics: number;
  returnedDiagnostics: number;
  returnedOperations: number;
  nodesBeyondDepth: number;
  descriptionUsedForRetrieval: false;
  note: string;
}

export interface EvalDataset {
  datasetVersion: EvalDatasetVersion;
  id: string;
  description: string;
  checkpoints: CheckpointMetadata;
  tasks: readonly EvalTask[];
  recordedLiveEvidence: readonly RecordedLiveMcpObservation[];
}

export interface CheckpointVerification {
  projectCommitActual: string | null;
  projectCommitMatches: boolean | null;
  openapiSha256Actual: string;
  openapiSha256Matches: boolean;
  openapiOperationCountActual: number;
  openapiOperationCountMatches: boolean;
  verified: boolean;
  warnings: readonly string[];
}

export interface RetrievedItem {
  unitId: CanonicalUnitId;
  kind: RelevanceUnitKind;
  rank: number;
  distance: number | null;
  isSeed?: boolean;
  hasEvidence: boolean;
  evidenceCount: number;
  nodeId?: string;
}

export interface StrategyInput {
  snapshot: ProjectGraphSnapshot;
  operations: readonly TaskOperationContract[];
  task: EvalTask;
  characterBudget?: number;
  /** Optional read-only source provider factory (invoked per strategy call to avoid cross-run byte-cap bleed). */
  createSourceProvider?: () => SourceSnippetProvider;
  /** Optional direct read-only source provider for unit tests. */
  sourceProvider?: SourceSnippetProvider;
}

export type EvalSnippetCompleteness = SnippetCompleteness | 'decomposed-header';

export interface ReturnedSourceSnippet {
  file: string;
  startLine: number;
  endLine: number;
  status: EvalSnippetCompleteness;
  redacted: boolean;
  code: string;
}

export interface StrategySnippetTelemetry {
  requested: boolean;
  candidates: number;
  retained: number;
  omittedByBudget: number;
  omittedByOverlap: number;
  unavailable: number;
  stale: number;
  rejected: number;
  redacted: number;
  missing: number;
  snippets: readonly ReturnedSourceSnippet[];
}

export interface DualTokenCounts {
  o200kBase: number;
  cl100kBase: number;
}

export type EvidenceCoverageStatus = 'complete' | 'partial' | 'missing';

export type EvidenceFailureReason =
  | 'covered'
  | 'analyzer-blind-spot'
  | 'retrieval-miss'
  | 'snippet-extraction-gap'
  | 'budget-omitted'
  | 'snippets-not-requested';

export interface EvidenceItemEvaluation {
  id: string;
  title: string;
  scope: 'analyzable' | 'outside-frontend-scope';
  status: EvidenceCoverageStatus;
  failureReason: EvidenceFailureReason;
  totalSpans: number;
  completeSpans: number;
  partialSpans: number;
}

export interface RetentionCount {
  readonly retained: number;
  readonly expected: number;
  readonly retainedUnitIds: readonly CanonicalUnitId[];
  readonly missingUnitIds: readonly CanonicalUnitId[];
}

/**
 * Separates graph/metadata retention from source-implementation evidence.
 * A symbol name or graph node is never treated as equivalent to its source body.
 */
export interface LayeredEvidenceMetrics {
  readonly symbolDiscovery: RetentionCount;
  readonly graphRelationshipRetention: RetentionCount;
  readonly exactSourceFragmentRetention: RetentionCount;
  readonly completeImplementationEvidence: RetentionCount;
  readonly apiContractRetention: RetentionCount;
  readonly businessRuleEvidence: RetentionCount;
  readonly testEvidence: RetentionCount;
  readonly frontendSourceRetention: RetentionCount;
  readonly backendSourceRetention: RetentionCount;
  readonly metadataOnlySymbolCount: number;
  readonly sourceOnlySymbolCount: number;
}

export interface SourceEvidenceMetrics {
  /** Total behavioral evidence items defined for this task. */
  totalRequirements: number;
  /** Behavioral evidence items in analyzable frontend source scope. */
  analyzableRequirements: number;
  /** Behavioral evidence items outside frontend static analysis scope (analyzer blind spots). */
  outsideScopeRequirements: number;
  completeCount: number;
  partialCount: number;
  missingCount: number;
  /** Fraction of all requirements completely covered (`completeCount / totalRequirements`). */
  completeCoverageRate: number | null;
  /** Fraction of all requirements at least partially covered (`(complete + partial) / total`). */
  anyCoverageRate: number | null;
  /** Fraction of analyzable requirements completely covered. */
  analyzableCompleteCoverageRate: number | null;
  totalRequiredSpans: number;
  retainedCompleteSpans: number;
  retainedPartialSpans: number;
  /** Unique 1-based (file, line) source lines returned across all snippets. */
  uniqueSourceLines: number;
  /** Duplicate or overlapping (file, line) source lines across returned snippets. */
  duplicateOrOverlappingLines: number;
  snippetCounts: {
    requested: boolean;
    candidates: number;
    retained: number;
    missing: number;
    stale: number;
    rejected: number;
    redacted: number;
    unavailable: number;
    omittedByBudget: number;
    omittedByOverlap: number;
  };
  attribution: {
    analyzerBlindSpot: readonly string[];
    retrievalMiss: readonly string[];
    snippetExtractionGap: readonly string[];
    budgetOmitted: readonly string[];
    snippetsNotRequested: readonly string[];
  };
  items: readonly EvidenceItemEvaluation[];
}

export type TokenizerEncoding = 'o200k_base' | 'cl100k_base';

export interface TokenizerMetadata {
  packageName: string;
  packageVersion: string;
  encoding: TokenizerEncoding;
  scope: 'serialized-payload-only';
  note: string;
}

export interface PayloadTokenizer {
  readonly metadata: TokenizerMetadata;
  countTokens(serializedPayload: string): number;
}

export interface StrategyResult {
  strategyId: string;
  strategyLabel: string;
  characterBudget: number | null;
  seedUnitIds?: readonly CanonicalUnitId[];
  rankedItems: readonly RetrievedItem[];
  returnedOperationUnits: readonly CanonicalUnitId[];
  returnedDiagnosticUnits: readonly CanonicalUnitId[];
  returnedNodeCount: number;
  returnedDiagnosticCount: number;
  globalDiagnosticCount: number;
  ambiguousSeedCount: number;
  missingSeedCount: number;
  boundedByDepth: boolean;
  unretrievedBeyondDepth: number;
  budgetTruncated: boolean;
  omittedByBudget: {
    nodes: number;
    relationships: number;
    diagnostics: number;
    operations: number;
    analysisOmissions: number;
    snippets?: number;
  };
  /** Optional structural integrity validation result (`validateEnvelopeIntegrity` / `validateCompactEnvelopeIntegrity`). */
  integrityCheck?: {
    valid: boolean;
    errors: readonly string[];
  };
  /** Optional source snippet telemetry returned by compact snippet strategies. */
  snippetTelemetry?: StrategySnippetTelemetry;
  serializedCharacters: number;
  utf8Bytes: number;
  /** Exact serialized JSON string, used by optional eval-only tokenizer without re-serializing. */
  serializedPayload?: string;
  rawPayload: unknown;
}

export interface RetrievalStrategy {
  readonly id: string;
  readonly label: string;
  readonly supportsBudget: boolean;
  retrieve(input: StrategyInput): StrategyResult;
}

export interface LatencyStats {
  warmupRuns: number;
  measuredRuns: number;
  minMs: number;
  medianMs: number;
  p95Ms: number | null;
  maxMs: number;
}

export interface CutoffMetrics {
  k: number;
  precisionAtK: number;
  /** Precision computed only over judged items in top-K (`null` if no judged items in top-K). */
  judgedPrecisionAtK: number | null;
  recallAtK: number;
  /** Recall computed only over judged relevant units that exist in the snapshot (`null` if 0). */
  snapshotRecallAtK: number | null;
  f1AtK: number | null;
  relevantInTopK: number;
  confirmedIrrelevantInTopK: number;
  unjudgedInTopK: number;
}

export interface FailureAttribution {
  /** Relevant units absent from the snapshot altogether (analyzer coverage gap). */
  analyzerCoverageMissing: readonly CanonicalUnitId[];
  /** Relevant units present in the snapshot, but missed even without budget truncation. */
  retrievalMissed: readonly CanonicalUnitId[];
  /** Relevant units retrieved in the uncapped run, but dropped at this tighter budget. */
  budgetDropped: readonly CanonicalUnitId[];
}

export interface DiscoveryMetrics {
  /** Number of judged relevant units excluding explicitly supplied seed units. */
  totalNonSeedRelevant: number;
  snapshotPresentNonSeedRelevant: number;
  nonSeedRetrievedUniqueCount: number;
  nonSeedRelevantRetrievedCount: number;
  /** MRR computed after excluding seed units from both the ranked list and relevant set. */
  mrr: number;
  /** Evidence coverage computed only over non-seed retrieved relevant items. */
  evidenceCoverage: number | null;
  cutoffs: readonly CutoffMetrics[];
}

export interface TaskEvaluationMetrics {
  totalRelevant: number;
  verifiedGraphRelevant: number;
  verifiedBehaviorRelevant: number;
  candidateCount: number;
  confirmedIrrelevantLabeled: number;
  snapshotPresentRelevant: number;
  snapshotCoverage: number | null;
  retrievedRawCount: number;
  retrievedUniqueCount: number;
  duplicateCount: number;
  relevantRetrievedCount: number;
  confirmedIrrelevantRetrievedCount: number;
  unjudgedRetrievedCount: number;
  unjudgedRatio: number | null;
  candidateRetrievedCount: number;
  mrr: number;
  cutoffs: readonly CutoffMetrics[];
  /** Seed-excluded discovery metrics measuring non-seed retrieval quality. */
  discovery: DiscoveryMetrics;
  evidenceCoverage: number | null;
  /** Fraction of uncapped relevant items retained at this budget (`1` for uncapped, `null` if 0 uncapped). */
  budgetRetentionRatio: number | null;
  operationRetention: {
    relevantOperations: number;
    uncappedRetained: number;
    retainedAtBudget: number;
    retainedUnits: readonly CanonicalUnitId[];
    droppedByBudget: readonly CanonicalUnitId[];
  };
  diagnosticRetention: {
    relevantDiagnostics: number;
    uncappedRetained: number;
    retainedAtBudget: number;
    retainedUnits: readonly CanonicalUnitId[];
    droppedByBudget: readonly CanonicalUnitId[];
  };
  failureAttribution: FailureAttribution;
  serializedCharacters: number;
  utf8Bytes: number;
  /** Optional local BPE token count of the exact serialized payload (`null` when no tokenizer is enabled). */
  payloadTokens: number | null;
  /** Optional dual local BPE counts (`o200k_base` and `cl100k_base`) strictly for serialized payloads. */
  dualPayloadTokens?: DualTokenCounts;
  /** True when the envelope passed structural reference integrity validation (or strategy has no validator). */
  integrityValid?: boolean;
  /** True when serialized size strictly respects `characterBudget` (or strategy is uncapped). */
  budgetValid?: boolean;
  /** Behavioral source evidence coverage metrics (distinct from graph retrieval coverage). */
  sourceEvidence?: SourceEvidenceMetrics;
  /**
   * Separates graph/metadata retention from source-implementation retention.
   * Present when the evaluator receives a snapshot with symbol span information.
   */
  layeredEvidence?: LayeredEvidenceMetrics;
  ambiguousSeedCount: number;
  missingSeedCount: number;
  boundedByDepth: boolean;
  unretrievedBeyondDepth: number;
  budgetTruncated: boolean;
  omittedByBudget: StrategyResult['omittedByBudget'];
}

export interface TaskStrategyRun {
  taskId: string;
  taskTitle: string;
  strategyId: string;
  strategyLabel: string;
  characterBudget: number | null;
  metrics: TaskEvaluationMetrics;
  latency: LatencyStats;
}

export interface AggregateStrategySummary {
  strategyId: string;
  strategyLabel: string;
  characterBudget: number | null;
  taskCount: number;
  /** Macro-averaged seed-included MRR across tasks. */
  meanMrr: number;
  /** Macro-averaged seed-excluded discovery MRR across tasks. */
  meanDiscoveryMrr: number;
  /** Macro-averaged P@5 (denominator = min(5, unique retrieved)). */
  meanPrecisionAt5: number;
  /** Macro-averaged P@10 (denominator = min(10, unique retrieved)). */
  meanPrecisionAt10: number;
  /** Macro-averaged seed-excluded discovery P@10. */
  meanDiscoveryPrecisionAt10: number;
  /** Macro-averaged R@10 across tasks. */
  meanRecallAt10: number;
  /** Macro-averaged seed-excluded discovery R@10 across tasks. */
  meanDiscoveryRecallAt10: number;
  meanSnapshotRecallAt10: number | null;
  /** Micro-averaged recall: sum(relevantRetrieved) / sum(totalRelevant). */
  microRecall: number;
  /** Micro-averaged snapshot recall: sum(relevantRetrieved) / sum(snapshotPresentRelevant). */
  microSnapshotRecall: number | null;
  meanSnapshotCoverage: number | null;
  meanEvidenceCoverage: number | null;
  meanDiscoveryEvidenceCoverage: number | null;
  meanBudgetRetentionRatio: number | null;
  totalAnalyzerCoverageMissing: number;
  totalRetrievalMissed: number;
  totalBudgetDropped: number;
  totalRelevantOperationsRetained: number;
  totalRelevantOperationsExpected: number;
  totalRelevantDiagnosticsRetained: number;
  totalRelevantDiagnosticsExpected: number;
  meanSerializedCharacters: number;
  meanUtf8Bytes: number;
  meanPayloadTokens: number | null;
  totalSerializedCharacters?: number;
  totalO200kTokens?: number | null;
  totalCl100kTokens?: number | null;
  meanO200kTokens?: number | null;
  meanCl100kTokens?: number | null;
  integrityViolations?: number;
  budgetViolations?: number;
  sourceEvidenceSummary?: {
    totalRequirements: number;
    analyzableRequirements: number;
    outsideScopeRequirements: number;
    completeCount: number;
    partialCount: number;
    missingCount: number;
    completeCoverageRate: number | null;
    anyCoverageRate: number | null;
    analyzableCompleteCoverageRate: number | null;
    totalRequiredSpans: number;
    retainedCompleteSpans: number;
    retainedPartialSpans: number;
    totalUniqueSourceLines: number;
    totalDuplicateOrOverlappingLines: number;
    totalSnippetsRetained: number;
    totalSnippetsMissing: number;
    totalSnippetsStale: number;
    totalSnippetsRejected: number;
    totalSnippetsRedacted: number;
    totalSnippetsUnavailable: number;
    totalSnippetsBudgetOmitted: number;
    totalSnippetsOverlapOmitted: number;
    attributionCounts: {
      analyzerBlindSpot: number;
      retrievalMiss: number;
      snippetExtractionGap: number;
      budgetOmitted: number;
      snippetsNotRequested: number;
    };
  };
  medianLatencyMs: number;
}

export interface RepoGitProvenance {
  /** Explicitly distinguishes verified Git inspection from unavailable Git data. */
  gitAvailable: boolean;
  gitHead: string | null;
  workingTreeClean: boolean | null;
  gitStatusShort: readonly string[] | null;
}

export interface EvalReportProvenance {
  generatedAt: string;
  datasetId: string;
  datasetVersion: EvalDatasetVersion;
  strategyVersions: Readonly<Record<string, string>>;
  /** True only when target Git status, config, OpenAPI, and analyzed frontend files did not change during the run. */
  provenanceVerified: boolean;
  provenanceWarnings: readonly string[];
  targetRepo: RepoGitProvenance & {
    /** Target Git state captured immediately before graph construction and benchmark execution. */
    gitBefore: RepoGitProvenance;
    /** Target Git state captured immediately after benchmark execution completes. */
    gitAfter: RepoGitProvenance;
    frontendRoot: string;
    frontendFileCount: number;
    frontendFileCountAfter: number;
    /** SHA-256 over sorted `(projectRelativePath, sha256)` pairs of eligible frontend files captured BEFORE graph construction. */
    frontendContentFingerprint: string;
    /** SHA-256 over sorted `(projectRelativePath, sha256)` pairs from `snapshot.fileHashes`. */
    snapshotContentFingerprint: string;
    /** SHA-256 over sorted `(projectRelativePath, sha256)` pairs of eligible frontend files captured AFTER benchmark execution. */
    frontendContentFingerprintAfter: string;
    frontendFileManifest: Readonly<Record<string, string>>;
    configSha256Before: string;
    configSha256After: string | null;
    openapiSha256Before: string;
    openapiSha256After: string | null;
    inputsStableDuringRun: boolean;
    changedDuringRun: readonly string[];
  };
  scannerRepo: RepoGitProvenance & {
    /** Provenance resolution source (always derived from the scanner installation/repository, never `process.cwd()`). */
    resolvedFrom: 'scanner-package-location';
  };
}

export interface EvalGraphChunkIndexAudit {
  indexVersion: string;
  chunkExtractionMs: number;
  graphChunkIndexBuildMs: number;
  summary: GraphChunkIndexSummary;
  sourceExtractionIssuesCount: number;
}

export interface EvalReport {
  reportVersion: typeof EVAL_REPORT_VERSION;
  datasetVersion: EvalDatasetVersion;
  datasetId: string;
  checkpoints: CheckpointMetadata;
  verification: CheckpointVerification;
  provenance?: EvalReportProvenance;
  graphChunkIndexAudit?: EvalGraphChunkIndexAudit;
  snapshotSummary: {
    schemaVersion: string;
    coldBuildDurationMs: number;
    nodeCount: number;
    edgeCount: number;
    diagnosticCount: number;
    symbolSpansCount: number;
  };
  settings: {
    budgets: readonly number[];
    kValues: readonly number[];
    warmupRuns: number;
    measuredRuns: number;
    tokenizer: TokenizerMetadata | null;
    strategies: readonly {
      id: string;
      label: string;
      supportsBudget: boolean;
      note: string;
    }[];
  };
  aggregates: readonly AggregateStrategySummary[];
  runs: readonly TaskStrategyRun[];
  recordedLiveEvidence: readonly RecordedLiveMcpObservation[];
  limitations: readonly string[];
}
