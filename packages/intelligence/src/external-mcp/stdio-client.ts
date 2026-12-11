import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { ExternalMcpPolicyError } from './policy.js';
import type { ExternalMcpClientPort, ProviderPin, StdioProviderLaunch } from './types.js';

export async function connectStdioExternalMcpProvider(input: {
  pin: ProviderPin;
  launch: StdioProviderLaunch;
}): Promise<ExternalMcpClientPort> {
  if (input.launch.transport !== 'stdio') {
    throw new ExternalMcpPolicyError(
      `Transport not approved: ${String(input.launch.transport)}`,
      'UNSUPPORTED_CAPABILITY',
    );
  }

  const command = path.resolve(input.launch.command);
  if (!fs.existsSync(command)) {
    throw new ExternalMcpPolicyError(
      `Provider executable not found (not provisioned): ${command}`,
      'NOT_PROVISIONED',
    );
  }

  for (const arg of input.launch.args) {
    if (typeof arg !== 'string') {
      throw new ExternalMcpPolicyError('Provider argv must be strings', 'UNSUPPORTED_CAPABILITY');
    }
  }

  const transport = new StdioClientTransport({
    command,
    args: [...input.launch.args],
    cwd: input.launch.cwd,
    env: { ...input.launch.env },
    stderr: 'pipe',
  });

  const client = new Client({
    name: 'fssync-external-mcp',
    version: '0.1.0',
  });

  // Reject unexpected server-initiated requests by not advertising sampling/elicitation.
  await client.connect(transport);

  const version = client.getServerVersion() ?? { name: 'unknown', version: 'unknown' };
  const serverName = version.name ?? 'unknown';
  const serverVersion = version.version ?? 'unknown';

  if (input.pin.expectedServerName && serverName !== input.pin.expectedServerName) {
    await client.close();
    throw new ExternalMcpPolicyError(
      `Provider identity mismatch: expected ${input.pin.expectedServerName}, got ${serverName}`,
      'IDENTITY_MISMATCH',
    );
  }
  if (input.pin.expectedVersion && serverVersion !== input.pin.expectedVersion) {
    await client.close();
    throw new ExternalMcpPolicyError(
      `Provider version mismatch: expected ${input.pin.expectedVersion}, got ${serverVersion}`,
      'IDENTITY_MISMATCH',
    );
  }

  return {
    getServerVersion: () => client.getServerVersion() ?? undefined,
    listTools: async () => {
      const listed = await client.listTools();
      return {
        tools: listed.tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      };
    },
    callTool: async (req) => {
      const result = await client.callTool({
        name: req.name,
        arguments: req.arguments,
      });
      const content = Array.isArray(result.content)
        ? result.content.map((c) => {
            if (c && typeof c === 'object' && 'type' in c) {
              const block = c as { type: string; text?: string };
              return { type: block.type, text: block.text };
            }
            return { type: 'text', text: '' };
          })
        : [];
      return {
        content,
        isError: Boolean(result.isError),
      };
    },
    close: async () => {
      await client.close();
    },
  };
}

/** Minimal isolated env for provider processes — no credential inheritance. */
export function buildIsolatedProviderEnv(
  extras?: Readonly<Record<string, string>>,
): Record<string, string> {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    LANG: process.env.LANG ?? 'C.UTF-8',
  };
  if (process.env.HOME) env.HOME = process.env.HOME;
  if (process.env.USER) env.USER = process.env.USER;
  if (extras) {
    for (const [k, v] of Object.entries(extras)) {
      if (k === 'PATH' || k === 'HOME' || k === 'USER' || k === 'LANG' || k.startsWith('CDS_MCP_')) {
        env[k] = v;
      }
    }
  }
  return env;
}
