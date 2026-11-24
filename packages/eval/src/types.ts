import type {
  DiagnosticClassification,
  EdgeType,
  ImpactRelation,
  ProjectGraphSnapshot,
} from '@fssync/core';
import type {
  OperationSeed,
  SymbolSeed,
  TaskDirection,
  TaskOperationContract,
} from '@fssync/context';

export const EVAL_DATASET_VERSION = '1.0.0' as const;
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
  datasetVersion: typeof EVAL_DATASET_VERSION;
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
  };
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
  medianLatencyMs: number;
}

export interface EvalReport {
  reportVersion: typeof EVAL_REPORT_VERSION;
  datasetVersion: typeof EVAL_DATASET_VERSION;
  datasetId: string;
  checkpoints: CheckpointMetadata;
  verification: CheckpointVerification;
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
