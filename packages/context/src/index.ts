export { assembleTaskContext } from './assemble.js';
export {
  buildIntelligenceSectionForRequest,
  reserveIntelligenceBudget,
  resolveIntelligenceContribution,
} from './intelligence/attach.js';
export {
  currencyFromAvailability,
  deriveGenerationConsistencyRef,
  isCurrentCurrency,
} from './intelligence/gate.js';
export { loadPassiveIntelligenceContribution } from './intelligence/load.js';
export { packIntelligenceSection } from './intelligence/pack.js';
export { selectTaskRelevantIntelligence } from './intelligence/select.js';
export {
  DEFAULT_INTELLIGENCE_BUDGET_CAP,
  DEFAULT_INTELLIGENCE_BUDGET_FLOOR,
  DEFAULT_INTELLIGENCE_BUDGET_SHARE,
  DEFAULT_INTELLIGENCE_SELECTION_LIMITS,
  DEFAULT_MAX_CAP_HANDLERS,
  EVIDENCE_CURRENCY,
  GENERATION_CONSISTENCY_REFS,
  INTELLIGENCE_CONTEXT_SECTION_VERSION,
} from './intelligence/types.js';
export type {
  EvidenceCurrency,
  GenerationConsistencyRef,
  IntelligenceCapHandlerItem,
  IntelligenceContextSection,
  IntelligenceCorrelationItem,
  IntelligenceCsnItem,
  IntelligenceDiagnostic,
  IntelligenceODataItem,
  IntelligenceODataOperationItem,
  IntelligenceProviderAvailability,
  IntelligenceSapDocItem,
  IntelligenceSarifItem,
  IntelligenceSelectionLimits,
  PassiveIntelligenceContribution,
} from './intelligence/types.js';
export type { IntelligenceSelectionSeeds } from './intelligence/select.js';
export type { LoadPassiveIntelligenceOptions } from './intelligence/load.js';
export {
  EXPERIMENTAL_CHUNK_CONTEXT_VERSION,
  EXPERIMENTAL_CHUNK_RANKING_POLICY,
  retrieveGraphAssistedChunks,
  selectGraphChunkCandidates,
  validateExperimentalChunkEnvelope,
} from './chunk-retrieval.js';
export type {
  ChunkSelectionAssociation,
  ExperimentalCompactDiagnosticTuple,
  ExperimentalChunkRetrievalOptions,
  GraphChunkCandidateEntry,
  GraphChunkCandidateOptions,
  GraphChunkCandidateResult,
  ValidateExperimentalChunkEnvelopeOptions,
  ExperimentalContextEdgeTuple,
  ExperimentalContextNodeTuple,
  ExperimentalGraphChunkEnvelope,
  ExperimentalRetrievedChunk,
} from './chunk-retrieval.js';
export { diagnosticKey, operationKey, scoreBudgetRetention } from './budget-retention.js';
export type { BudgetRetention, TaskRelevance } from './budget-retention.js';
export { TaskContextError } from './errors.js';
export {
  expandCompactEdges,
  reconstructCompactNodeId,
  reconstructCompactOperationNodeId,
  resolveDiagnosticEvidence,
  resolveNodeProvenance,
  resolveRelationship,
  resolveRelationshipEvidence,
  validateCompactEnvelopeIntegrity,
  validateEnvelopeIntegrity,
} from './resolve.js';
export { MAX_SNIPPET_CHARS, MAX_SNIPPET_LINES } from './snippets.js';
export {
  COMPACT_CONTEXT_VERSION,
  COMPACT_EDGE_DIRECTION,
  COMPACT_SYMBOL_KINDS,
  CONTEXT_FORMATS,
  CONTEXT_NOTE,
  CONTEXT_VERSION,
  RANKING_POLICY,
  TASK_DIRECTIONS,
} from './types.js';
export type {
  AmbiguousMatch,
  AmbiguousSeed,
  CompactAmbiguousMatch,
  CompactAmbiguousSeed,
  CompactCallsiteTuple,
  CompactDiagnosticGroup,
  CompactEdgesByRelation,
  CompactFileGroup,
  CompactOperation,
  CompactResolvedSeed,
  CompactSnippetIssue,
  CompactSnippetSummary,
  CompactSourceSnippet,
  CompactSymbolKind,
  CompactSymbolTuple,
  CompactTaskContextEnvelope,
  ContextAnalysisOmission,
  ContextDiagnostic,
  ContextFormat,
  ContextNode,
  ContextPathEdge,
  ContextPathNode,
  ContextProvenance,
  ContextRelationship,
  EnvelopeIntegrityResult,
  MissingSeed,
  OperationSeed,
  ResolvedProvenance,
  ResolvedSeed,
  SnippetCompleteness,
  SourceFileReadResult,
  SourceReadStatus,
  SourceSnippetProvider,
  SymbolSeed,
  TaskContextEnvelope,
  TaskContextOptions,
  TaskContextRequest,
  TaskContextResult,
  TaskContextTiming,
  TaskDirection,
  TaskOperationContract,
  WalkDirection,
} from './types.js';
