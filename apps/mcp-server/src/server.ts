import { McpServer } from '@modelcontextprotocol/server';
import {
  DEFAULT_IMPACT_DEPTH,
  DEFAULT_IMPACT_LIMIT,
  EDGE_TYPES,
  IMPACT_RELATIONS,
  MAX_IMPACT_DEPTH,
  MAX_IMPACT_LIMIT,
  MAX_IMPACT_OFFSET,
  NODE_TYPES,
  RULE_IDS,
} from '@fssync/core';
import * as z from 'zod/v4';
import { boundOutput, DEFAULT_MAX_OUTPUT_CHARS } from './limits.js';
import { ScanSession, toolFailure } from './session.js';

const INSTRUCTIONS = [
  'FullStack Sync AI compares a React/TypeScript frontend with a local OpenAPI 3.x JSON file.',
  'scan_project is read-only: it does not modify source, execute project code, or call an AI provider.',
  'A later get_findings, get_contract_operation, or get_scan_summary reads the latest successful scan in this process.',
  'get_dependency_graph builds the dependency graph from the same project and config. It does not require scan_project and pages its result.',
  'get_change_impact lists static dependents of one graph node. Reachability is not a runtime or breakage prediction.',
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
    'get_dependency_graph',
    {
      title: 'Get dependency graph',
      description:
        'Return a page of the dependency graph for a local project. Includes graph schema 1.1.0, full node and edge counts, the selected nodes and edges, API omissions, and structural diagnostics. Structural diagnostics keep their original reason and detail and add a classification. diagnosticCounts summarizes every structural diagnostic, including diagnostics outside this page. Filter by node type, edge type, or node id, and page with offsets and limits. A page that does not include every match sets pagination.truncated. Does not modify source, execute project code, call the network, or trace change impact.',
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
        nodeType: z.enum(NODE_TYPES).optional().describe('Return only nodes of this type.'),
        edgeType: z.enum(EDGE_TYPES).optional().describe('Return only edges of this type.'),
        nodeId: z
          .string()
          .min(1)
          .max(1024)
          .optional()
          .describe('Return this node and the edges that start or end at it.'),
        nodeOffset: z
          .number()
          .int()
          .min(0)
          .max(1_000_000)
          .optional()
          .describe('Node page start. Defaults to 0.'),
        nodeLimit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Maximum nodes in this page. Defaults to 50.'),
        edgeOffset: z
          .number()
          .int()
          .min(0)
          .max(1_000_000)
          .optional()
          .describe('Edge page start. Defaults to 0.'),
        edgeLimit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe('Maximum edges in this page. Defaults to 50.'),
        diagnosticOffset: z
          .number()
          .int()
          .min(0)
          .max(1_000_000)
          .optional()
          .describe('Diagnostic page start. Defaults to 0.'),
        diagnosticLimit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe('Maximum diagnostics in this page. Defaults to 100.'),
        omissionOffset: z
          .number()
          .int()
          .min(0)
          .max(1_000_000)
          .optional()
          .describe('Omission page start. Defaults to 0.'),
        omissionLimit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .optional()
          .describe('Maximum API omissions in this page. Defaults to 100.'),
      }),
    },
    async ({
      projectPath,
      configPath,
      nodeType,
      edgeType,
      nodeId,
      nodeOffset,
      nodeLimit,
      edgeOffset,
      edgeLimit,
      diagnosticOffset,
      diagnosticLimit,
      omissionOffset,
      omissionLimit,
    }) =>
      runTool(
        () =>
          session.graph(
            projectPath,
            configPath,
            {
              ...(nodeType ? { nodeType } : {}),
              ...(edgeType ? { edgeType } : {}),
              ...(nodeId ? { nodeId } : {}),
              ...(nodeOffset !== undefined ? { nodeOffset } : {}),
              ...(nodeLimit !== undefined ? { nodeLimit } : {}),
              ...(edgeOffset !== undefined ? { edgeOffset } : {}),
              ...(edgeLimit !== undefined ? { edgeLimit } : {}),
              ...(diagnosticOffset !== undefined ? { diagnosticOffset } : {}),
              ...(diagnosticLimit !== undefined ? { diagnosticLimit } : {}),
              ...(omissionOffset !== undefined ? { omissionOffset } : {}),
              ...(omissionLimit !== undefined ? { omissionLimit } : {}),
            },
            maxOutputChars,
          ),
        maxOutputChars,
      ),
  );

  server.registerTool(
    'get_change_impact',
    {
      title: 'Get change impact',
      description:
        'List code elements that statically depend on a graph node, directly or through other nodes. The walk follows dependency edges toward dependents and stops at maxDepth. relation selects semantic edges, import edges, or every edge type. all is the default. edgeType limits which edges the walk may cross. When both are set, an edge must match the relation and the edge type. nodeType filters the returned nodes after the walk. CALLS and USES_HOOK are calls, ENCLOSED_BY is lexical containment, RENDERS is JSX, and IMPORTS is import reachability. A result is static reachability with evidence paths. It does not mean those elements execute at runtime or will break after a change. Does not modify source, execute project code, or call the network.',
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
        nodeId: z.string().min(1).max(1024).describe('Graph node id to start from.'),
        maxDepth: z
          .number()
          .int()
          .min(1)
          .max(MAX_IMPACT_DEPTH)
          .optional()
          .describe(`Maximum edge distance. Defaults to ${DEFAULT_IMPACT_DEPTH}.`),
        nodeType: z
          .enum(NODE_TYPES)
          .optional()
          .describe('Return only impacted nodes of this type. The walk still crosses other types.'),
        edgeType: z.enum(EDGE_TYPES).optional().describe('Walk only edges of this type.'),
        relation: z
          .enum(IMPACT_RELATIONS)
          .optional()
          .describe(
            'semantic walks CONSUMES_API, CALLS, USES_HOOK, RENDERS, REFERENCES, and ENCLOSED_BY. module walks IMPORTS only. all walks every edge type and is the default. Combined with edgeType, the walk uses the intersection.',
          ),
        offset: z
          .number()
          .int()
          .min(0)
          .max(MAX_IMPACT_OFFSET)
          .optional()
          .describe('Impacted-node page start. Defaults to 0.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_IMPACT_LIMIT)
          .optional()
          .describe(`Maximum impacted nodes in this page. Defaults to ${DEFAULT_IMPACT_LIMIT}.`),
      }),
    },
    async ({
      projectPath,
      configPath,
      nodeId,
      maxDepth,
      nodeType,
      edgeType,
      relation,
      offset,
      limit,
    }) =>
      runTool(
        () =>
          session.impact(
            projectPath,
            configPath,
            {
              nodeId,
              ...(maxDepth !== undefined ? { maxDepth } : {}),
              ...(nodeType ? { nodeType } : {}),
              ...(edgeType ? { edgeType } : {}),
              ...(relation ? { relation } : {}),
              ...(offset !== undefined ? { offset } : {}),
              ...(limit !== undefined ? { limit } : {}),
            },
            maxOutputChars,
          ),
        maxOutputChars,
      ),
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
  action: () => object,
  maxOutputChars: number,
): Promise<{
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}> {
  try {
    const bounded = boundOutput(action() as Record<string, unknown>, maxOutputChars);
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
