export const DOCUMENTATION_ERROR_CODES = [
  'DOCUMENTATION_UNAVAILABLE',
  'DOCUMENTATION_STALE',
  'DOCUMENTATION_INCOMPATIBLE',
  'UNKNOWN_FEATURE',
  'AMBIGUOUS_FEATURE',
  'UNKNOWN_REQUIREMENT',
  'UNKNOWN_RULE',
  'INCOMPATIBLE_SNAPSHOTS',
  'INVALID_EVIDENCE',
  'UNSUPPORTED_COMPARISON',
  'INVALID_CONFIGURATION',
  'INSUFFICIENT_CONTEXT_BUDGET',
  'INCOMPLETE_ANALYSIS',
  'INVALID_ARTIFACT',
] as const;

export type DocumentationErrorCode = (typeof DOCUMENTATION_ERROR_CODES)[number];

export class DocumentationToolError extends Error {
  override readonly name = 'DocumentationToolError';
  readonly code: DocumentationErrorCode;

  constructor(code: DocumentationErrorCode, message: string) {
    super(`[${code}] ${message}`);
    this.code = code;
  }
}
