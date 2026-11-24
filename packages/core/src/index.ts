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
export { loadConfig, configSchema, reportFormatSchema } from './config.js';
export type { FssyncConfig, ReportFormat } from './config.js';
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
export { redactText } from './redact.js';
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
export { buildProjectDependencyGraph, projectGraphFingerprint } from './project-graph.js';
export type { ProjectGraphDiagnostic, ProjectGraphSnapshot, SymbolSpan } from './project-graph.js';
export { DIAGNOSTIC_CLASSIFICATIONS } from '@fssync/react-analyzer';
export type { DiagnosticClassification } from '@fssync/react-analyzer';
export { scanProject, resolveScanLayout } from './scan.js';
export type { ScanLayout, ScanProjectOptions } from './scan.js';
