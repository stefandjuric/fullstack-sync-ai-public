export { EDGE_TYPES, GRAPH_SCHEMA_VERSION, NODE_TYPES } from '@fssync/graph';
export type { EdgeType, GraphEdge, GraphNode, JsonValue, NodeType } from '@fssync/graph';
export { buildDependencyGraph } from './api-graph.js';
export type { ApiGraphOmission, ApiGraphOmissionReason, ApiGraphResult } from './api-graph.js';
export { addStructureToGraph, buildCodeDependencyGraph, linkApiCalls } from './structure-graph.js';
export type {
  ApiLinkDiagnostic,
  ApiLinkReason,
  ApiLinkResult,
  CodeGraphResult,
} from './structure-graph.js';
export { evaluateCalls, compareContract, sortFindings } from './compare.js';
export type { EvaluatedCall } from './compare.js';
export {
  loadConfig,
  configSchema,
  backendFrameworkSchema,
  csharpAnalyzerSchema,
  mcpConfigSchema,
  mcpModeSchema,
  reportFormatSchema,
  FSSYNC_CONFIG_JSON_SCHEMA,
} from './config.js';
export type {
  BackendFrameworkConfig,
  CsharpAnalyzerConfig,
  FssyncConfig,
  McpConfig,
  McpConfigMode,
  ReportFormat,
} from './config.js';
export { discoverProject } from './discovery.js';
export type {
  BackendCandidate,
  BackendContextMarker,
  DiscoveryConfidence,
  DiscoveryStatus,
  FrontendCandidate,
  InvalidOpenApiCandidate,
  OpenApiCandidate,
  ProjectDiscoveryResult,
  UnsupportedFrameworkSignal,
} from './discovery.js';
export { runDoctor } from './doctor.js';
export type {
  DoctorCheck,
  DoctorFrameworkSummary,
  DoctorReport,
  DoctorSeverity,
  DoctorStatus,
  RunDoctorOptions,
} from './doctor.js';
export { ConfigError, ScanError, formatError } from './errors.js';
export { REPORT_SCHEMA_VERSION, RULE_IDS } from './model.js';
export type {
  Confidence,
  Finding,
  ReportCall,
  RuleId,
  ScanReport,
  ScanSummary,
  Severity,
} from './model.js';
export { pathsMatch, pathSpecificity, splitSegments } from './paths.js';
export { redactSourceLines, redactSourcePath, redactSourceText, redactText } from './redact.js';
export {
  buildChunkId,
  DEFAULT_MAX_CHUNK_CHARS,
  DEFAULT_MAX_CHUNK_LINES,
  SOURCE_CHUNK_COMPLETENESS,
  SOURCE_CHUNK_KINDS,
  SOURCE_CHUNK_SCHEMA_VERSION,
} from '@fssync/react-analyzer';
export type {
  AstChunkDescriptor,
  AstChunkExtractionOptions,
  SourceChunkCompleteness,
  SourceChunkKind,
  SourceChunkSpan,
} from '@fssync/react-analyzer';
export { extractProjectSourceChunks, materializeSourceChunks } from './chunks.js';
export type {
  ExtractProjectSourceChunksOptions,
  MaterializeSourceChunksOptions,
  SourceChunk,
  SourceChunkExtractionResult,
  SourceChunkIssue,
  SourceChunkSummary,
} from './chunks.js';
export {
  buildGraphChunkIndex,
  GRAPH_CHUNK_INDEX_VERSION,
} from './chunk-graph-index.js';
export type {
  AmbiguousChunkOwnership,
  ChunkGraphOwnershipKind,
  ChunkNodeLookup,
  ChunkOperationLink,
  GraphChunkIndex,
  GraphChunkIndexDiagnostics,
  GraphChunkIndexSummary,
  InvalidChunkReference,
  InvalidChunkReferenceReason,
  NodeChunkLookupEntry,
} from './chunk-graph-index.js';
export {
  analyzeChangeImpact,
  DEFAULT_IMPACT_DEPTH,
  DEFAULT_IMPACT_LIMIT,
  DEFAULT_IMPACT_RELATION,
  edgesForRelation,
  impactRelationNote,
  IMPACT_NOTE,
  IMPACT_RELATIONS,
  MAX_IMPACT_DEPTH,
  MAX_IMPACT_LIMIT,
  MAX_IMPACT_OFFSET,
} from './impact.js';
export type { ChangeImpact, ImpactedNode, ImpactQuery, ImpactRelation } from './impact.js';
export {
  buildProjectDependencyGraph,
  detectConfiguredBackendFramework,
  projectGraphFingerprint,
} from './project-graph.js';
export type {
  FrameworkCoverageSummary,
  ProjectGraphDiagnostic,
  ProjectGraphSnapshot,
  SymbolSpan,
} from './project-graph.js';
export {
  addAspNetCoreToGraph,
  addNestJsToGraph,
  addTanStackQueryToGraph,
  analyzeAspNetCore,
  analyzeAspNetCoreSubset,
  BACKEND_CONTRACT_RULE_IDS,
  createFrameworkEdge,
  createFrameworkNode,
  createRoslynRequest,
  detectDotnetInstallation,
  FRAMEWORK_CAPABILITIES,
  getRoslynAvailability,
  invokeRoslynAnalyzer,
  provenanceEvidence,
  resolveRoslynAnalyzerPath,
  ROSLYN_PROTOCOL_VERSION,
  roslynAnalyzerResponseSchema,
  stripCSharpCommentsPreservingLines,
  scoreOperationSets,
  validateAspNetAgainstContract,
  validateNestJsAgainstContract,
} from './frameworks/index.js';
export type {
  AdapterDiagnostic,
  AdapterGraphContribution,
  AnalyzeAspNetCoreOptions,
  AspNetAnalysisResult,
  AspNetContractValidationResult,
  AspNetDiRegistration,
  AspNetFieldRelationshipScore,
  AspNetRoslynExtras,
  AspNetServiceDependency,
  AspNetUnifiedAnalysis,
  CsharpAnalyzerMode,
  DotnetInstallation,
  RoslynAnalyzerRequest,
  RoslynAnalyzerResponse,
  RoslynBridgeResult,
  BackendContractFinding,
  BackendContractMatch,
  BackendContractRuleId,
  BackendContractValidationResult,
  CrossLayerContributionSummary,
  ExtractedBackendRoute,
  ExtractedRouteDto,
  ExtractedRouteDtoField,
  FrameworkAnalyzerAdapter,
  FrameworkCapability,
  FrameworkDetectionResult,
  FrameworkId,
  FrameworkLayer,
  RelationshipProvenance,
  SupportLevel,
} from './frameworks/index.js';
export {
  analyzeNestJsBackend,
  analyzeTanStackQuery,
  canonicalizeNestPath,
  joinNestPaths,
  matchQueryKeyPrefix,
} from '@fssync/react-analyzer';
export type {
  AnalyzeNestOptions,
  CacheEffectKind,
  NestAnalysisResult,
  NestControllerInfo,
  NestDiagnostic,
  NestDtoField,
  NestDtoInfo,
  NestEndpoint,
  NestModuleInfo,
  NestProvenance,
  NestServiceInfo,
  ResolvedQueryKey,
  TanStackCacheEffect,
  TanStackDiagnostic,
  TanStackInvalidationLink,
  TanStackMutationHook,
  TanStackProvenance,
  TanStackQueryAnalysis,
  TanStackQueryFactory,
  TanStackQueryHook,
} from '@fssync/react-analyzer';
export {
  createProjectSourceProvider,
  DEFAULT_MAX_SOURCE_FILE_BYTES,
  DEFAULT_MAX_TOTAL_SOURCE_BYTES,
} from './source-provider.js';
export type {
  ProjectSourceProviderOptions,
  SourceFileReadResult,
  SourceReadStatus,
  SourceSnippetProvider,
} from './source-provider.js';
export { DIAGNOSTIC_CLASSIFICATIONS, listFrontendFiles } from '@fssync/react-analyzer';
export type { DiagnosticClassification } from '@fssync/react-analyzer';
export { scanProject, resolveScanLayout } from './scan.js';
export type { ScanLayout, ScanProjectOptions } from './scan.js';
