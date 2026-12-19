export { AnalyzerError } from './errors.js';
export { analyzeFrontend } from './analyze.js';
export { listFrontendFiles, listFrontendTestFiles } from './files.js';
export {
  FRONTEND_FRAMEWORK_IDENTITY_KINDS,
  FRONTEND_TEST_FRAMEWORK_IDS,
  extractFrontendTestObservations,
} from './frontend-test-observations.js';
export type {
  FrontendAssertionObservation,
  FrontendFrameworkIdentityKind,
  FrontendInvocationObservation,
  FrontendLifecycleObservation,
  FrontendSuiteObservation,
  FrontendTestCaseObservation,
  FrontendTestDiagnosticObservation,
  FrontendTestFileObservation,
  FrontendTestFrameworkId,
  FrontendTestObservationResult,
  FrontendTestSpan,
} from './frontend-test-observations.js';
export {
  buildChunkId,
  compareChunkDescriptors,
  DEFAULT_MAX_CHUNK_CHARS,
  DEFAULT_MAX_CHUNK_LINES,
  extractAstChunksFromProject,
  extractAstChunksFromSourceFile,
  SOURCE_CHUNK_COMPLETENESS,
  SOURCE_CHUNK_KINDS,
  SOURCE_CHUNK_SCHEMA_VERSION,
} from './chunks.js';
export type {
  AstChunkDescriptor,
  AstChunkExtractionOptions,
  ProjectAstChunksResult,
  SourceChunkCompleteness,
  SourceChunkKind,
  SourceChunkSpan,
} from './chunks.js';
export {
  analyzeStructure,
  countDiagnosticClassifications,
  DIAGNOSTIC_CLASSIFICATIONS,
} from './structure.js';
export type {
  AnalyzeStructureExtraOptions,
  DiagnosticClassification,
  DiagnosticClassificationCounts,
  StructureAnalysis,
  StructureDiagnostic,
  StructureDiagnosticReason,
  StructureEdge,
  StructureEdgeType,
  StructureNode,
  StructureNodeKind,
} from './structure.js';
export { ROUTE_EXPANSION_LIMIT } from './resolve-url.js';
export {
  analyzeNestJsBackend,
  canonicalizeNestPath,
  joinNestPaths,
} from './nestjs.js';
export type {
  AnalyzeNestOptions,
  NestAnalysisResult,
  NestControllerInfo,
  NestDiagnostic,
  NestDtoField,
  NestDtoInfo,
  NestEndpoint,
  NestModuleInfo,
  NestProvenance,
  NestServiceInfo,
} from './nestjs.js';
export {
  analyzeTanStackQuery,
  matchQueryKeyPrefix,
} from './tanstack-query.js';
export {
  FRONTEND_RULE_OBSERVATION_KINDS,
  extractFrontendRuleObservations,
} from './frontend-rule-observations.js';
export type {
  FrontendRuleObservation,
  FrontendRuleObservationKind,
  FrontendRuleObservationResult,
} from './frontend-rule-observations.js';
export type {
  CacheEffectKind,
  ResolvedQueryKey,
  TanStackCacheEffect,
  TanStackDiagnostic,
  TanStackInvalidationLink,
  TanStackMutationHook,
  TanStackProvenance,
  TanStackQueryAnalysis,
  TanStackQueryFactory,
  TanStackQueryHook,
} from './tanstack-query.js';
export type {
  AnalysisResult,
  AnalyzeOptions,
  CallClient,
  Confidence,
  DetectedCall,
  HttpMethod,
  InferredTypeShape,
  QueryArgument,
  RequestBodyInfo,
  RequestProperty,
  ResponseTypeInfo,
} from './types.js';
export {
  CAP_HANDLER_OBSERVATION_SCHEMA_VERSION,
  CAP_HANDLER_PHASES,
  DEFAULT_CAP_HANDLER_OBSERVATION_LIMITS,
  extractCapHandlerObservations,
  listCapHandlerFiles,
} from './cap-handlers.js';
export type {
  CapBaseClassEvidence,
  CapCallbackBodyEvidence,
  CapCallbackForm,
  CapCallbackObservation,
  CapHandlerDiagnosticObservation,
  CapHandlerFileObservation,
  CapHandlerObservationLimits,
  CapHandlerObservationOptions,
  CapHandlerObservationResult,
  CapHandlerPhase,
  CapHandlerRegistrationObservation,
  CapImplScopeObservation,
  CapReceiverKind,
  CapScopeExportForm,
  CapScopeKind,
  CapSelectorForm,
  CapSelectorObservation,
  CapSourceSpan,
} from './cap-handlers.js';
