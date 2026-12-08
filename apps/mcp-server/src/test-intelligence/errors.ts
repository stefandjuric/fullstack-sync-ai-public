export const TEST_INTELLIGENCE_ERROR_CODES = [
  'TEST_INTELLIGENCE_UNAVAILABLE',
  'TEST_INTELLIGENCE_STALE',
  'TEST_INTELLIGENCE_INCOMPATIBLE',
  'TEST_INTELLIGENCE_CORRUPT',
  'TEST_INTELLIGENCE_INCOMPLETE',
  'DOCUMENTATION_INCOMPATIBLE',
  'ARTIFACT_MISSING',
  'ARTIFACT_STALE',
  'ARTIFACT_INCOMPATIBLE',
  'ARTIFACT_CORRUPT',
  'CROSS_PROJECT_ARTIFACT',
  'AMBIGUOUS_SELECTOR',
  'UNKNOWN_SELECTOR',
  'UNSUPPORTED_REQUEST',
  'EXECUTION_NOT_AUTHORIZED',
  'APPLY_NOT_SUPPORTED',
  'INVALID_CONFIGURATION',
  'INSUFFICIENT_CONTEXT_BUDGET',
  'PATH_ESCAPE',
  'INVALID_ARTIFACT',
] as const;

export type TestIntelligenceErrorCode = (typeof TEST_INTELLIGENCE_ERROR_CODES)[number];

export class TestIntelligenceToolError extends Error {
  override readonly name = 'TestIntelligenceToolError';
  readonly code: TestIntelligenceErrorCode;

  constructor(code: TestIntelligenceErrorCode, message: string) {
    super(`[${code}] ${message}`);
    this.code = code;
  }
}
