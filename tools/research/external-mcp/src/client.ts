import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/client';
import type { McpServer } from '@modelcontextprotocol/server';
import { assertAuthorized, assertNoRecursion, PolicyError } from './policy.js';
import { hashValue, projectCapDocResult, projectSonarIssue } from './normalize.js';
import type {
  AcquisitionAuthorization,
  ExternalEvidenceProjection,
  ProviderPin,
} from './types.js';
import {
  assertBoundedPayload,
  assertToolSchemaStable,
  detectPromptInjection,
  validateToolInput,
  validateToolResult,
  ValidationError,
} from './validate.js';
import { correlateExternalToTargets, type CorrelationTarget } from './correlate.js';

export interface ConnectedProvider {
  readonly providerId: string;
  readonly client: Client;
  readonly pin: ProviderPin;
  readonly serverVersion: string;
  close(): Promise<void>;
}

export async function connectInMemoryProvider(input: {
  providerId: string;
  pin: ProviderPin;
  server: McpServer;
}): Promise<ConnectedProvider> {
  const client = new Client({ name: 'fssync-external-mcp-research', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(clientTransport), input.server.connect(serverTransport)]);
  const init = client.getServerVersion() ?? { name: 'unknown', version: 'unknown' };
  const serverName = init.name ?? 'unknown';
  const serverVersion = init.version ?? 'unknown';

  if (input.pin.expectedServerName && serverName !== input.pin.expectedServerName) {
    await client.close();
    throw new PolicyError(
      `Provider impersonation/mismatch: expected ${input.pin.expectedServerName}, got ${serverName}`,
      'UNAUTHORIZED_PROVIDER',
    );
  }
  if (input.pin.expectedVersion && serverVersion !== input.pin.expectedVersion) {
    await client.close();
    throw new PolicyError(
      `Unknown/unsupported provider version: ${serverVersion}`,
      'UNAUTHORIZED_PROVIDER',
    );
  }

  return {
    providerId: input.providerId,
    client,
    pin: input.pin,
    serverVersion,
    async close() {
      await client.close();
    },
  };
}

export async function discoverApprovedTools(
  connected: ConnectedProvider,
  expectedSchemas: Record<string, { descriptionHash: string; inputSchemaHash: string }>,
): Promise<readonly { name: string; description?: string }[]> {
  const listed = await connected.client.listTools();
  const approved = listed.tools.filter((t) => connected.pin.allowedTools.includes(t.name));
  for (const tool of approved) {
    const expected = expectedSchemas[tool.name];
    if (!expected) continue;
    assertToolSchemaStable(
      { name: tool.name, description: tool.description, inputSchema: tool.inputSchema },
      { name: tool.name, ...expected },
      hashValue,
    );
    if (tool.description && detectPromptInjection(tool.description)) {
      throw new ValidationError('Malicious tool description', 'TOOL_SCHEMA_CHANGED');
    }
  }
  return approved.map((t) => ({ name: t.name, description: t.description }));
}

function parseToolText(result: {
  content: Array<{ type: string; text?: string }>;
  isError?: boolean;
}): unknown {
  const block = result.content[0];
  const text = block && block.type === 'text' ? (block.text ?? '') : '';
  assertBoundedPayload(text, 256_000);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ValidationError('Result is not JSON', 'RESULT_SCHEMA');
  }
}

export async function callAllowlistedTool(input: {
  connected: ConnectedProvider;
  authz: AcquisitionAuthorization;
  toolName: string;
  args: Record<string, unknown>;
  recursionDepth?: number;
  signal?: AbortSignal;
  correlationTargets?: readonly CorrelationTarget[];
  localProjectKey?: string;
}): Promise<{
  raw: unknown;
  projections: ExternalEvidenceProjection[];
  latencyMs: number;
}> {
  assertNoRecursion(input.recursionDepth ?? 0);
  assertAuthorized(input.authz, input.connected.providerId, input.toolName, input.connected.pin);

  const validatedArgs = validateToolInput(input.toolName, input.args) as Record<string, unknown>;
  const started = Date.now();

  const callPromise = input.connected.client.callTool({
    name: input.toolName,
    arguments: validatedArgs,
  });

  let timeoutId: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error(`TIMEOUT after ${input.connected.pin.timeoutMs}ms`));
    }, input.connected.pin.timeoutMs);
  });

  const abortPromise = input.signal
    ? new Promise<never>((_, reject) => {
        if (input.signal!.aborted) {
          reject(new Error('CANCELLED'));
          return;
        }
        input.signal!.addEventListener(
          'abort',
          () => {
            reject(new Error('CANCELLED'));
          },
          { once: true },
        );
      })
    : null;

  try {
    const result = await Promise.race([
      callPromise,
      timeoutPromise,
      ...(abortPromise ? [abortPromise] : []),
    ]);
    const raw = parseToolText(result as { content: Array<{ type: string; text?: string }> });
    assertBoundedPayload(JSON.stringify(raw), input.connected.pin.maxResultBytes);
    const validated = validateToolResult(input.toolName, raw);
    const acquisitionTimestamp = new Date().toISOString();
    const projections = projectValidatedResult({
      toolName: input.toolName,
      validated,
      providerId: input.connected.providerId,
      providerVersion: input.connected.serverVersion,
      projectId: input.authz.projectId,
      acquisitionTimestamp,
      correlationTargets: input.correlationTargets ?? [],
      localProjectKey: input.localProjectKey,
    });
    return { raw: validated, projections, latencyMs: Date.now() - started };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function projectValidatedResult(input: {
  toolName: string;
  validated: unknown;
  providerId: string;
  providerVersion: string;
  projectId: string;
  acquisitionTimestamp: string;
  correlationTargets: readonly CorrelationTarget[];
  localProjectKey?: string;
}): ExternalEvidenceProjection[] {
  if (input.toolName === 'search_docs') {
    const body = input.validated as {
      results: Array<{ id: string; title: string; url?: string; excerpt: string; score?: number }>;
    };
    return body.results.map((result) =>
      projectCapDocResult({
        providerId: input.providerId,
        providerVersion: input.providerVersion,
        projectId: input.projectId,
        acquisitionTimestamp: input.acquisitionTimestamp,
        result,
        correlation: 'unresolved',
      }),
    );
  }

  if (input.toolName === 'list_issues') {
    const body = input.validated as {
      issues: Array<{
        key: string;
        rule: string;
        severity: string;
        component: string;
        textRange?: { startLine: number; endLine: number };
        message: string;
        analysisDate?: string;
        projectKey?: string;
      }>;
    };
    return body.issues.map((issue) => {
      const file = issue.component.includes(':')
        ? issue.component.split(':').slice(1).join(':')
        : issue.component;
      const corr = correlateExternalToTargets({
        file,
        ruleId: issue.rule,
        targets: input.correlationTargets,
      });
      return projectSonarIssue({
        providerId: input.providerId,
        providerVersion: input.providerVersion,
        projectId: input.projectId,
        acquisitionTimestamp: input.acquisitionTimestamp,
        issue,
        correlation: corr.outcome,
        correlatedTargetId: corr.targetId,
        localProjectKey: input.localProjectKey,
      });
    });
  }

  throw new ValidationError(`No projector for tool ${input.toolName}`, 'RESULT_SCHEMA');
}

export function capDocsPin(): ProviderPin {
  return {
    providerId: 'mock-cap-mcp',
    displayName: 'Mock CAP MCP',
    expectedServerName: 'mock-cap-mcp',
    expectedVersion: '0.0.1-research',
    allowedTools: ['search_docs'],
    deniedTools: ['mutate_project', 'search_model'],
    maxResultBytes: 16_384,
    timeoutMs: 2_000,
  };
}

export function sonarStylePin(): ProviderPin {
  return {
    providerId: 'mock-sonar-style-mcp',
    displayName: 'Mock Sonar-style MCP',
    expectedServerName: 'mock-sonar-style-mcp',
    expectedVersion: '0.0.1-research',
    allowedTools: ['list_issues'],
    deniedTools: ['change_issue_status'],
    maxResultBytes: 16_384,
    timeoutMs: 2_000,
  };
}
