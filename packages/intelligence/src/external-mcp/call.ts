import { assertAuthorized, assertNoRecursion, ExternalMcpPolicyError } from './policy.js';
import { hashValue } from './fingerprint.js';
import {
  assertBoundedPayload,
  assertToolSchemaStable,
  detectPromptInjection,
  ExternalMcpValidationError,
  validateSearchDocsInput,
} from './validate.js';
import type {
  AcquisitionAuthorization,
  ExternalMcpClientPort,
  ProviderPin,
} from './types.js';

export async function discoverAllowlistedTools(
  client: ExternalMcpClientPort,
  pin: ProviderPin,
  expectedSchemas?: Record<string, { descriptionHash: string; inputSchemaHash: string }>,
): Promise<readonly { name: string; description?: string }[]> {
  const listed = await client.listTools();
  const approved = listed.tools.filter((t) => pin.allowedTools.includes(t.name));
  for (const denied of pin.deniedTools ?? []) {
    // Presence is fine; invocation is not.
    void denied;
  }
  for (const tool of approved) {
    if (tool.description && detectPromptInjection(tool.description)) {
      throw new ExternalMcpValidationError('Malicious tool description', 'TOOL_SCHEMA_CHANGED');
    }
    const expected = expectedSchemas?.[tool.name];
    if (expected) {
      assertToolSchemaStable(
        { name: tool.name, description: tool.description, inputSchema: tool.inputSchema },
        { name: tool.name, ...expected },
        hashValue,
      );
    }
  }
  return approved.map((t) => ({ name: t.name, description: t.description }));
}

export async function callAllowlistedSearchDocs(input: {
  client: ExternalMcpClientPort;
  pin: ProviderPin;
  authz: AcquisitionAuthorization;
  args: { query: string; maxResults?: number };
  recursionDepth?: number;
  signal?: AbortSignal;
}): Promise<{ text: string; latencyMs: number; isError: boolean }> {
  assertNoRecursion(input.recursionDepth ?? 0);
  assertAuthorized(input.authz, input.pin.providerId, 'search_docs', input.pin);
  const validated = validateSearchDocsInput(input.args);

  const started = Date.now();
  let timeoutId: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new ExternalMcpValidationError(`TIMEOUT after ${input.pin.timeoutMs}ms`, 'TIMEOUT'));
    }, input.pin.timeoutMs);
  });

  const abortPromise = input.signal
    ? new Promise<never>((_, reject) => {
        if (input.signal!.aborted) {
          reject(new ExternalMcpPolicyError('CANCELLED', 'CANCELLED'));
          return;
        }
        input.signal!.addEventListener(
          'abort',
          () => reject(new ExternalMcpPolicyError('CANCELLED', 'CANCELLED')),
          { once: true },
        );
      })
    : null;

  try {
    const result = await Promise.race([
      input.client.callTool({
        name: 'search_docs',
        arguments: validated as Record<string, unknown>,
      }),
      timeoutPromise,
      ...(abortPromise ? [abortPromise] : []),
    ]);
    const text = result.content
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('\n');
    assertBoundedPayload(text, input.pin.maxResultBytes);
    return { text, latencyMs: Date.now() - started, isError: Boolean(result.isError) };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}
