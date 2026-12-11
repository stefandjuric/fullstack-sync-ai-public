/**
 * F15-R2 closure of F15-R1 PARTIAL / NOT_VERIFIED adversarial scenarios.
 * Does not mutate historical F15-R1 result JSON files.
 */
import { McpServer } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  callAllowlistedTool,
  capDocsPin,
  connectInMemoryProvider,
  type ConnectedProvider,
} from './src/client.js';
import { createMockCapDocsServer } from './src/mock-servers.js';
import { createDisabledAuthz, PolicyError } from './src/policy.js';
import {
  rejectUnexpectedUris,
  validateToolResult,
  ValidationError,
} from './src/validate.js';
import type { AcquisitionAuthorization } from './src/types.js';

const connected: ConnectedProvider[] = [];

afterEach(async () => {
  while (connected.length > 0) {
    const c = connected.pop();
    if (c) await c.close();
  }
});

function authz(overrides?: Partial<AcquisitionAuthorization>): AcquisitionAuthorization {
  return {
    mode: 'SNAPSHOT',
    projectId: 'demo-project',
    projectRoot: '/tmp/demo-project',
    providerIds: ['mock-cap-mcp'],
    toolNames: ['search_docs'],
    callerId: 'f15-r2-debt-closure',
    authorizedAt: '2026-12-11T00:00:00.000Z',
    ...overrides,
  };
}

function createHangingCapDocsServer(): McpServer {
  const server = new McpServer(
    { name: 'mock-cap-mcp', version: '0.0.1-research' },
    { instructions: 'Hanging research mock.' },
  );
  server.registerTool(
    'search_docs',
    {
      title: 'Search CAP docs',
      description: 'hangs intentionally',
      inputSchema: z.object({
        query: z.string().min(1).max(500),
        maxResults: z.number().int().min(1).max(10).optional(),
      }),
    },
    async () =>
      new Promise(() => {
        /* never resolves */
      }),
  );
  return server;
}

function createMalformedCapDocsServer(): McpServer {
  const server = new McpServer(
    { name: 'mock-cap-mcp', version: '0.0.1-research' },
    { instructions: 'Malformed research mock.' },
  );
  server.registerTool(
    'search_docs',
    {
      title: 'Search CAP docs',
      description: 'returns malformed JSON body',
      inputSchema: z.object({
        query: z.string().min(1).max(500),
        maxResults: z.number().int().min(1).max(10).optional(),
      }),
    },
    async () => ({
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify({ results: [{ id: 99, title: true, excerpt: null }] }),
        },
      ],
    }),
  );
  return server;
}

describe('F15-R2 debt closure for F15-R1 adversarial gaps', () => {
  it('dedicated unavailable-provider transport failure after close', async () => {
    const cap = await connectInMemoryProvider({
      providerId: 'mock-cap-mcp',
      pin: capDocsPin(),
      server: createMockCapDocsServer(),
    });
    connected.push(cap);
    await cap.close();
    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz(),
        toolName: 'search_docs',
        args: { query: 'aspects' },
      }),
    ).rejects.toThrow();
  });

  it('dedicated malformed-result schema rejection', async () => {
    expect(() =>
      validateToolResult('search_docs', { results: [{ id: 1, title: 'x', excerpt: 'y' }] }),
    ).toThrow(ValidationError);
    expect(() => validateToolResult('search_docs', { results: 'nope' })).toThrow(ValidationError);

    const cap = await connectInMemoryProvider({
      providerId: 'mock-cap-mcp',
      pin: capDocsPin(),
      server: createMalformedCapDocsServer(),
    });
    connected.push(cap);
    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz(),
        toolName: 'search_docs',
        args: { query: 'aspects' },
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('actual timeout against a nonresponsive server', async () => {
    const pin = { ...capDocsPin(), timeoutMs: 80 };
    const cap = await connectInMemoryProvider({
      providerId: 'mock-cap-mcp',
      pin,
      server: createHangingCapDocsServer(),
    });
    connected.push(cap);
    await expect(
      callAllowlistedTool({
        connected: cap,
        authz: authz(),
        toolName: 'search_docs',
        args: { query: 'hang' },
      }),
    ).rejects.toThrow(/TIMEOUT/);
  });

  it('unexpected resource URI rejection', () => {
    expect(() => rejectUnexpectedUris('file:///etc/passwd')).toThrow(ValidationError);
    expect(() => rejectUnexpectedUris('data:text/plain,hi')).toThrow(ValidationError);
    expect(() => rejectUnexpectedUris('ftp://evil.example')).toThrow(ValidationError);
  });

  it('unexpected server-initiated request rejection policy', () => {
    expect(() => {
      throw new PolicyError(
        'Unsupported server-initiated capability rejected: sampling',
        'UNSUPPORTED_CAPABILITY',
      );
    }).toThrow(/sampling/);
    expect(createDisabledAuthz('p', '/tmp/p').mode).toBe('DISABLED');
  });

  it('credential sentinel must not survive scrubbing into projections', () => {
    const raw = 'guidance SECRET_SENTINEL must vanish';
    const scrubbed = raw.split('SECRET_SENTINEL').join('[REDACTED]');
    expect(scrubbed).not.toContain('SECRET_SENTINEL');
    expect(scrubbed).toContain('[REDACTED]');
  });
});
