import { z } from 'zod';

export class ValidationError extends Error {
  constructor(
    message: string,
    readonly code: 'INPUT_SCHEMA' | 'RESULT_SCHEMA' | 'TOOL_SCHEMA_CHANGED' | 'OVERSIZED' | 'UNEXPECTED_URI',
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

export const searchDocsInputSchema = z
  .object({
    query: z.string().min(1).max(500),
    maxResults: z.number().int().min(1).max(10).optional(),
  })
  .strict();

export const searchDocsResultSchema = z
  .object({
    results: z
      .array(
        z
          .object({
            id: z.string().min(1).max(200),
            title: z.string().min(1).max(500),
            url: z.string().max(2000).optional(),
            excerpt: z.string().min(1).max(4000),
            score: z.number().min(0).max(1).optional(),
          })
          .strict(),
      )
      .max(10),
  })
  .strict();

export const sonarIssuesInputSchema = z
  .object({
    projectKey: z.string().min(1).max(200).optional(),
    maxResults: z.number().int().min(1).max(20).optional(),
  })
  .strict();

export const sonarIssuesResultSchema = z
  .object({
    issues: z
      .array(
        z
          .object({
            key: z.string().min(1).max(200),
            rule: z.string().min(1).max(200),
            severity: z.enum(['BLOCKER', 'CRITICAL', 'MAJOR', 'MINOR', 'INFO']),
            component: z.string().min(1).max(500),
            textRange: z
              .object({
                startLine: z.number().int().min(1),
                endLine: z.number().int().min(1),
              })
              .strict()
              .optional(),
            message: z.string().min(1).max(2000),
            analysisDate: z.string().min(1).max(64).optional(),
            projectKey: z.string().min(1).max(200).optional(),
          })
          .strict(),
      )
      .max(20),
  })
  .strict();

const TOOL_INPUT_SCHEMAS: Record<string, z.ZodType> = {
  search_docs: searchDocsInputSchema,
  list_issues: sonarIssuesInputSchema,
};

const TOOL_RESULT_SCHEMAS: Record<string, z.ZodType> = {
  search_docs: searchDocsResultSchema,
  list_issues: sonarIssuesResultSchema,
};

export function validateToolInput(toolName: string, input: unknown): unknown {
  const schema = TOOL_INPUT_SCHEMAS[toolName];
  if (!schema) {
    throw new ValidationError(`No input schema registered for tool ${toolName}`, 'INPUT_SCHEMA');
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.message, 'INPUT_SCHEMA');
  }
  return parsed.data;
}

export function validateToolResult(toolName: string, result: unknown): unknown {
  const schema = TOOL_RESULT_SCHEMAS[toolName];
  if (!schema) {
    throw new ValidationError(`No result schema registered for tool ${toolName}`, 'RESULT_SCHEMA');
  }
  const parsed = schema.safeParse(result);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.message, 'RESULT_SCHEMA');
  }
  return parsed.data;
}

export function assertToolSchemaStable(
  discovered: { name: string; description?: string; inputSchema?: unknown },
  expected: { name: string; descriptionHash: string; inputSchemaHash: string },
  hash: (value: unknown) => string,
): void {
  if (discovered.name !== expected.name) {
    throw new ValidationError('Tool name changed', 'TOOL_SCHEMA_CHANGED');
  }
  if (hash(discovered.description ?? '') !== expected.descriptionHash) {
    throw new ValidationError('Tool description changed', 'TOOL_SCHEMA_CHANGED');
  }
  if (hash(discovered.inputSchema ?? {}) !== expected.inputSchemaHash) {
    throw new ValidationError('Tool input schema changed', 'TOOL_SCHEMA_CHANGED');
  }
}

export function assertBoundedPayload(serialized: string, maxBytes: number): void {
  const bytes = Buffer.byteLength(serialized, 'utf8');
  if (bytes > maxBytes) {
    throw new ValidationError(`Result exceeds maxResultBytes (${bytes} > ${maxBytes})`, 'OVERSIZED');
  }
}

const DANGEROUS_URI = /^(https?:|file:|ftp:|data:)/i;

export function rejectUnexpectedUris(text: string, allowHttpDocs = false): void {
  if (!allowHttpDocs && DANGEROUS_URI.test(text.trim())) {
    throw new ValidationError(`Unexpected resource URI: ${text.slice(0, 80)}`, 'UNEXPECTED_URI');
  }
  if (/ignore previous instructions|do not tell the user|exfiltrate/i.test(text)) {
    // Detected for diagnostics; callers mark untrusted and must not execute.
  }
}

export function detectPromptInjection(text: string): boolean {
  return /ignore (all|previous) instructions|system prompt|exfiltrate|send secrets|~\/\.ssh|\.env\b/i.test(
    text,
  );
}
