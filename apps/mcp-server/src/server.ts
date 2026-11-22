import { McpServer } from '@modelcontextprotocol/server';
import { RULE_IDS } from '@fssync/core';
import * as z from 'zod/v4';
import { boundOutput, DEFAULT_MAX_OUTPUT_CHARS } from './limits.js';
import { ScanSession, toolFailure } from './session.js';

const INSTRUCTIONS = [
  'FullStack Sync AI compares a React/TypeScript frontend with a local OpenAPI 3.x JSON file.',
  'scan_project is read-only: it does not modify source, execute project code, or call an AI provider.',
  'A later get_findings, get_contract_operation, or get_scan_summary reads the latest successful scan in this process.',
  'The MCP client receives findings and may send them to its own model provider. This workflow is not fully local.',
  'Do not pass .env files, credentials, or secret files as configPath.',
].join(' ');

export interface FssyncServerOptions {
  maxOutputChars?: number;
}

export function createFssyncServer(options: FssyncServerOptions = {}): McpServer {
  const maxOutputChars = options.maxOutputChars ?? DEFAULT_MAX_OUTPUT_CHARS;
  const session = new ScanSession();
  const server = new McpServer(
    { name: 'fullstack-sync-ai', version: '0.1.0' },
    { instructions: INSTRUCTIONS },
  );

  const readOnly = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  } as const;

  server.registerTool(
    'scan_project',
    {
      title: 'Scan project',
      description:
        'Run the FullStack Sync AI scanner on a local project. Returns the summary, coverage, and findings. Does not write a report file.',
      annotations: readOnly,
      inputSchema: z.object({
        projectPath: z.string().min(1).max(4096).describe('Absolute path to the project root.'),
        configPath: z
          .string()
          .min(1)
          .max(4096)
          .optional()
          .describe(
            'Optional fssync.config.json path. Relative paths resolve from projectPath. Defaults to fssync.config.json in the project root.',
          ),
      }),
    },
    async ({ projectPath, configPath }) =>
      runTool(() => session.scan(projectPath, configPath), maxOutputChars),
  );

  server.registerTool(
    'get_findings',
    {
      title: 'Get findings',
      description:
        'Return findings from the latest successful scan. Filter by severity or rule id. Reports when no scan has been performed.',
      annotations: readOnly,
      inputSchema: z.object({
        severity: z.enum(['error', 'warning', 'info']).optional().describe('Finding severity.'),
        ruleId: z.enum(RULE_IDS).optional().describe('Finding rule id.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Maximum findings to return. Defaults to 50.'),
      }),
    },
    async ({ severity, ruleId, limit }) =>
      runTool(
        () =>
          session.findings({
            ...(severity ? { severity } : {}),
            ...(ruleId ? { ruleId } : {}),
            ...(limit ? { limit } : {}),
          }),
        maxOutputChars,
      ),
  );

  server.registerTool(
    'get_contract_operation',
    {
      title: 'Get contract operation',
      description:
        'Return the normalized OpenAPI operation for a method and path from the latest scan. Includes parameters, the request schema, and response schemas. Does not return credentials.',
      annotations: readOnly,
      inputSchema: z.object({
        method: z.string().min(1).max(16).describe('HTTP method, for example GET or POST.'),
        path: z
          .string()
          .min(1)
          .max(2048)
          .describe('OpenAPI path or a concrete path that matches one operation.'),
      }),
    },
    async ({ method, path }) => runTool(() => session.operation(method, path), maxOutputChars),
  );

  server.registerTool(
    'get_scan_summary',
    {
      title: 'Get scan summary',
      description:
        'Return call counts, error and warning counts, request and response coverage, and the scan duration from the latest successful scan.',
      annotations: readOnly,
      inputSchema: z.object({}),
    },
    async () => runTool(() => session.summary(), maxOutputChars),
  );

  return server;
}

async function runTool(
  action: () => Record<string, unknown>,
  maxOutputChars: number,
): Promise<{
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}> {
  try {
    const bounded = boundOutput(action(), maxOutputChars);
    return {
      content: [{ type: 'text', text: bounded.text }],
      structuredContent: bounded.payload,
    };
  } catch (error) {
    return {
      isError: true,
      content: [{ type: 'text', text: toolFailure(error) }],
    };
  }
}
