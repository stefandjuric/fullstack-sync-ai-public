export {
  createFrameworkEdge,
  createFrameworkNode,
  FRAMEWORK_CAPABILITIES,
  provenanceEvidence,
} from './adapter.js';
export type {
  AdapterDiagnostic,
  AdapterGraphContribution,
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
} from './adapter.js';
export {
  analyzeAspNetCoreSubset,
  stripCSharpCommentsPreservingLines,
} from './aspnet-adapter.js';
export type {
  AspNetAnalysisResult,
  AspNetDiRegistration,
  AspNetServiceDependency,
} from './aspnet-adapter.js';
export {
  addAspNetCoreToGraph,
  addNestJsToGraph,
  addTanStackQueryToGraph,
} from './cross-layer-graph.js';
export type { CrossLayerContributionSummary } from './cross-layer-graph.js';
export {
  BACKEND_CONTRACT_RULE_IDS,
  validateNestJsAgainstContract,
} from './nestjs-contract.js';
export {
  scoreOperationSets,
  validateAspNetAgainstContract,
} from './aspnet-contract.js';
export type {
  AspNetContractValidationResult,
  AspNetFieldRelationshipScore,
  OperationRef,
  OperationSetScore,
} from './aspnet-contract.js';
export type {
  BackendContractFinding,
  BackendContractMatch,
  BackendContractRuleId,
  BackendContractValidationResult,
} from './nestjs-contract.js';
export {
  analyzeAspNetCore,
  getRoslynAvailability,
} from './roslyn-aspnet-adapter.js';
export { mapRoslynChunksToDescriptors } from './roslyn-chunks.js';
export type {
  AnalyzeAspNetCoreOptions,
  AspNetRoslynExtras,
  AspNetUnifiedAnalysis,
} from './roslyn-aspnet-adapter.js';
export {
  createRoslynRequest,
  detectDotnetInstallation,
  invokeRoslynAnalyzer,
  resolveRoslynAnalyzerPath,
} from './roslyn-bridge.js';
export type {
  CsharpAnalyzerMode,
  DotnetInstallation,
  RoslynBridgeResult,
} from './roslyn-bridge.js';
export {
  ROSLYN_PROTOCOL_VERSION,
  roslynAnalyzerResponseSchema,
} from './roslyn-protocol.js';
export type {
  RoslynAnalyzerRequest,
  RoslynAnalyzerResponse,
} from './roslyn-protocol.js';
