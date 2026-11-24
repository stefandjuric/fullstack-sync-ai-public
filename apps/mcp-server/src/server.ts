import { McpServer } from '@modelcontextprotocol/server';
import { TASK_DIRECTIONS } from '@fssync/context';
import {
  DEFAULT_IMPACT_DEPTH,
  DEFAULT_IMPACT_LIMIT,
  DIAGNOSTIC_CLASSIFICATIONS,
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
  'get_task_context assembles a bounded context for explicit seeds from the cached graph. A description is metadata and is not used for retrieval.',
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
    'get_task_context',
    {
      title: 'Get task context',
      description:
        'Assemble a deterministic context envelope (contextVersion 2.0.0, graphSchemaVersion 1.1.0) for explicit node, symbol, file, or API operation seeds. Looks up exact names and project-relative files, walks semantic dependencies or dependents to maxDepth, and returns task-scoped diagnostics. To avoid repeating long ids and evidence strings, nodes carry short stable ref ids (n:<hex>), relationships link sourceRef/targetRef and reference evidenceIds, node provenance chains seedRef and relationshipIds into relationships, diagnostics reference classificationEvidenceIds, and all deduplicated redacted evidence strings live in top-level evidence[id]. relation defaults to semantic and does not cross IMPORTS. Ambiguous symbols are listed and are not expanded. A description is stored and is not parsed or used for retrieval. characterBudget is a character limit for the JSON envelope, not a token limit. The same numeric cap is also enforced as a UTF-8 byte limit. Does not modify source, execute project code, call the network, or infer runtime behavior.',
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
        description: z
          .string()
          .max(2000)
          .optional()
          .describe('Optional task label. Stored as metadata and not used for retrieval.'),
        nodeIds: z
          .array(z.string().min(1).max(1024))
          .max(32)
          .optional()
          .describe('Exact graph node ids.'),
        symbols: z
          .array(
            z.union([
              z.string().min(1).max(200),
              z.object({
                name: z.string().min(1).max(200),
                file: z.string().min(1).max(1024).optional(),
              }),
            ]),
          )
          .max(32)
          .optional()
          .describe('Exact symbol names. Add file for a file-qualified lookup.'),
        files: z
          .array(z.string().min(1).max(1024))
          .max(32)
          .optional()
          .describe('Project-relative files. Every node in the file is a seed.'),
        operations: z
          .array(
            z.union([
              z.string().min(1).max(2048),
              z.object({
                method: z.string().min(1).max(16),
                path: z.string().min(1).max(2048),
              }),
            ]),
          )
          .max(32)
          .optional()
          .describe('Exact API operations, such as GET /api/feed or { method, path }.'),
        direction: z
          .enum(TASK_DIRECTIONS)
          .describe(
            'dependents walks toward callers. dependencies walks toward callees and operations. both walks each way and records the direction.',
          ),
        maxDepth: z
          .number()
          .int()
          .min(1)
          .max(MAX_IMPACT_DEPTH)
          .optional()
          .describe(`Maximum edge distance. Defaults to ${DEFAULT_IMPACT_DEPTH}.`),
        relation: z
          .enum(IMPACT_RELATIONS)
          .optional()
          .describe(
            'semantic is the default and does not cross IMPORTS. module walks IMPORTS only. all walks every edge type.',
          ),
        edgeType: z
          .enum(EDGE_TYPES)
          .optional()
          .describe('Intersect the relation with this edge type.'),
        classifications: z
          .array(z.enum(DIAGNOSTIC_CLASSIFICATIONS))
          .max(DIAGNOSTIC_CLASSIFICATIONS.length)
          .optional()
          .describe(
            'Keep in-scope diagnostics with these classifications. Omit to keep every classification.',
          ),
        characterBudget: z
          .number()
          .int()
          .min(1)
          .max(maxOutputChars)
          .optional()
          .describe(
            `Maximum JSON length in characters, including metadata. Defaults to ${maxOutputChars}. Not a token budget.`,
          ),
      }),
    },
    async ({
      projectPath,
      configPath,
      description,
      nodeIds,
      symbols,
      files,
      operations,
      direction,
      maxDepth,
      relation,
      edgeType,
      classifications,
      characterBudget,
    }) =>
      runTool(
        () =>
          session.taskContext(
            projectPath,
            configPath,
            {
              ...(description !== undefined ? { description } : {}),
              ...(nodeIds ? { nodeIds } : {}),
              ...(symbols ? { symbols } : {}),
              ...(files ? { files } : {}),
              ...(operations ? { operations } : {}),
              direction,
              ...(maxDepth !== undefined ? { maxDepth } : {}),
              ...(relation ? { relation } : {}),
              ...(edgeType ? { edgeType } : {}),
              ...(classifications ? { classifications } : {}),
              characterBudget: characterBudget ?? maxOutputChars,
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
