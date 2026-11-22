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
export { scanProject } from './scan.js';
export type { ScanProjectOptions } from './scan.js';
