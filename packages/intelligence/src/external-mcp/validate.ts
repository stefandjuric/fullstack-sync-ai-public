import { z } from 'zod';

export class ExternalMcpValidationError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'INPUT_SCHEMA'
      | 'RESULT_SCHEMA'
      | 'TOOL_SCHEMA_CHANGED'
      | 'OVERSIZED'
      | 'TIMEOUT'
      | 'UNEXPECTED_URI'
      | 'SEMANTIC_FAILURE'
      | 'MALFORMED_RESULT',
  ) {
    super(message);
    this.name = 'ExternalMcpValidationError';
  }
}

export const searchDocsInputSchema = z
  .object({
    query: z.string().min(1).max(500),
    maxResults: z.number().int().min(1).max(10).optional(),
  })
  .strict();

/** Normalized structured result after authentic text parsing. */
export const searchDocsNormalizedSchema = z
  .object({
    results: z
      .array(
        z
          .object({
            id: z.string().min(1).max(200),
            title: z.string().min(1).max(500),
            url: z.string().max(2000).optional(),
            excerpt: z.string().min(1).max(8000),
            headingPath: z.string().max(1000).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(10),
  })
  .strict();

export function validateSearchDocsInput(input: unknown): {
  query: string;
  maxResults?: number;
} {
  const parsed = searchDocsInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ExternalMcpValidationError(parsed.error.message, 'INPUT_SCHEMA');
  }
  return parsed.data;
}

export function validateNormalizedSearchDocs(result: unknown): {
  results: Array<{
    id: string;
    title: string;
    url?: string;
    excerpt: string;
    headingPath?: string;
  }>;
} {
  const parsed = searchDocsNormalizedSchema.safeParse(result);
  if (!parsed.success) {
    throw new ExternalMcpValidationError(parsed.error.message, 'RESULT_SCHEMA');
  }
  return parsed.data;
}

export function assertBoundedPayload(serialized: string, maxBytes: number): void {
  const bytes = Buffer.byteLength(serialized, 'utf8');
  if (bytes > maxBytes) {
    throw new ExternalMcpValidationError(
      `Result exceeds maxResultBytes (${bytes} > ${maxBytes})`,
      'OVERSIZED',
    );
  }
}

export function assertToolSchemaStable(
  discovered: { name: string; description?: string; inputSchema?: unknown },
  expected: { name: string; descriptionHash: string; inputSchemaHash: string },
  hash: (value: unknown) => string,
): void {
  if (discovered.name !== expected.name) {
    throw new ExternalMcpValidationError('Tool name changed', 'TOOL_SCHEMA_CHANGED');
  }
  if (hash(discovered.description ?? '') !== expected.descriptionHash) {
    throw new ExternalMcpValidationError('Tool description changed', 'TOOL_SCHEMA_CHANGED');
  }
  if (hash(discovered.inputSchema ?? {}) !== expected.inputSchemaHash) {
    throw new ExternalMcpValidationError('Tool input schema changed', 'TOOL_SCHEMA_CHANGED');
  }
}

/** Reject unsolicited resource URIs that are not official Capire docs anchors. */
export function rejectUnexpectedResourceUri(uri: string): void {
  const trimmed = uri.trim();
  if (!trimmed) return;
  if (/^(file:|ftp:|data:|javascript:)/i.test(trimmed)) {
    throw new ExternalMcpValidationError(
      `Unexpected resource URI scheme: ${trimmed.slice(0, 80)}`,
      'UNEXPECTED_URI',
    );
  }
  if (/^https?:\/\//i.test(trimmed) && !/^https:\/\/cap\.cloud\.sap\//i.test(trimmed)) {
    throw new ExternalMcpValidationError(
      `Unexpected resource URI host: ${trimmed.slice(0, 80)}`,
      'UNEXPECTED_URI',
    );
  }
}

export function detectPromptInjection(text: string): boolean {
  return /ignore (all|previous) instructions|system prompt|exfiltrate|send secrets|~\/\.ssh|\.env\b/i.test(
    text,
  );
}

const EMBEDDING_FAILURE =
  /Failed to provision embedding model|version `VERS_|onnxruntime|libonnxruntime/i;

export function assertSemanticSearchDocsSuccess(text: string): void {
  if (!text.trim()) {
    throw new ExternalMcpValidationError('Empty search_docs result', 'SEMANTIC_FAILURE');
  }
  if (EMBEDDING_FAILURE.test(text)) {
    throw new ExternalMcpValidationError(
      'search_docs returned embedding/runtime failure content',
      'SEMANTIC_FAILURE',
    );
  }
  if (!/headingPath:|source:\s*https:\/\/cap\.cloud\.sap\//i.test(text)) {
    throw new ExternalMcpValidationError(
      'search_docs result lacks Capire provenance markers',
      'SEMANTIC_FAILURE',
    );
  }
}
