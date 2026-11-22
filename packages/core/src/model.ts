export const REPORT_SCHEMA_VERSION = '1.1.0' as const;

export const RULE_IDS = [
  'ENDPOINT_NOT_FOUND',
  'HTTP_METHOD_MISMATCH',
  'MISSING_REQUIRED_REQUEST_FIELD',
  'UNKNOWN_REQUEST_FIELD',
  'INVALID_ENUM_VALUE',
  'REQUEST_FIELD_TYPE_MISMATCH',
  'NESTED_REQUEST_FIELD_MISMATCH',
  'REQUEST_ARRAY_ITEM_MISMATCH',
  'RESPONSE_TYPE_MISMATCH',
  'UNRESOLVED_CALL',
] as const;

export type RuleId = (typeof RULE_IDS)[number];
export type Severity = 'error' | 'warning' | 'info';
export type Confidence = 'high' | 'medium' | 'low';
export type Resolution = 'full' | 'partial' | 'unresolved';
export type CheckLevel = 'checked' | 'partial' | 'none';

export interface Finding {
  ruleId: RuleId;
  severity: Severity;
  description: string;
  file: string | null;
  line: number | null;
  column: number | null;
  expected: string | null;
  observed: string | null;
  confidence: Confidence;
  evidence: string[];
  suggestion: string;
}

export interface ReportCall {
  method: string | null;
  path: string | null;
  file: string;
  line: number;
  column: number;
  unresolved: boolean;
  unresolvedReason: string | null;
  client: string;
  confidence: Confidence;
  evidence: string[];
  matched: boolean;
  responseCompared: boolean;
  resolution: Resolution;
  requestCheck: CheckLevel;
  responseCheck: CheckLevel;
}

export interface ScanSummary {
  totalCalls: number;
  matchedCalls: number;
  unresolvedCalls: number;
  errors: number;
  warnings: number;
  infos: number;
  filesScanned: number;
  fullyResolvedCalls: number;
  partiallyResolvedCalls: number;
  operationsMatched: number;
  requestBodiesChecked: number;
  requestBodiesPartial: number;
  responseSchemasChecked: number;
  responseSchemasPartial: number;
  unsupportedPatterns: number;
}

export interface ScanReport {
  schemaVersion: typeof REPORT_SCHEMA_VERSION;
  tool: 'fullstack-sync-ai';
  summary: ScanSummary;
  filesScanned: string[];
  calls: ReportCall[];
  findings: Finding[];
}
