import fs from 'node:fs';
import { z } from 'zod';
import { ConfigError } from './errors.js';

export const reportFormatSchema = z.enum(['console', 'json', 'markdown']);

export const mcpModeSchema = z.enum([
  'production',
  'experimental-hybrid',
  'experimental-adaptive-graph-first',
]);

export const mcpConfigSchema = z.object({
  mode: mcpModeSchema.default('production'),
  characterBudget: z.number().int().min(1000).max(120_000).optional(),
  maxUtf8Bytes: z.number().int().min(2000).max(36_000).optional(),
  experimentalTools: z.boolean().default(false),
});

export const backendFrameworkSchema = z.enum(['auto', 'nestjs', 'aspnet-core', 'none']);
export const csharpAnalyzerSchema = z.enum(['auto', 'roslyn', 'static-subset']);

export const configSchema = z.object({
  $schema: z.string().min(1).optional(),
  frontend: z.object({
    root: z.string().min(1),
    tsconfig: z.string().min(1).optional(),
    include: z.array(z.string()).optional(),
    exclude: z.array(z.string()).optional(),
  }),
  backend: z.object({
    openapi: z.string().min(1),
    root: z.string().min(1).optional(),
    framework: backendFrameworkSchema.optional(),
    csharpAnalyzer: csharpAnalyzerSchema.optional(),
    tsconfig: z.string().min(1).optional(),
    include: z.array(z.string()).optional(),
    exclude: z.array(z.string()).optional(),
  }),
  output: z
    .object({
      format: reportFormatSchema.default('console'),
      path: z.string().min(1).optional(),
    })
    .optional(),
  mcp: mcpConfigSchema.optional(),
});

export type BackendFrameworkConfig = z.infer<typeof backendFrameworkSchema>;
export type CsharpAnalyzerConfig = z.infer<typeof csharpAnalyzerSchema>;
export type ReportFormat = z.infer<typeof reportFormatSchema>;
export type McpConfigMode = z.infer<typeof mcpModeSchema>;
export type McpConfig = z.infer<typeof mcpConfigSchema>;
export type FssyncConfig = z.infer<typeof configSchema>;

export const FSSYNC_CONFIG_JSON_SCHEMA: Readonly<Record<string, unknown>> = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://fullstack-sync-ai.local/schemas/fssync.config.schema.json',
  title: 'FullStack Sync AI Configuration (fssync.config.json)',
  description:
    'Static read-only configuration connecting a React/TypeScript frontend with a local OpenAPI 3.x JSON contract.',
  type: 'object',
  additionalProperties: false,
  required: ['frontend', 'backend'],
  properties: {
    $schema: {
      type: 'string',
      minLength: 1,
      description: 'Optional relative path or URI to this JSON Schema for editor validation.',
    },
    frontend: {
      type: 'object',
      additionalProperties: false,
      required: ['root'],
      description: 'React/TypeScript frontend source settings. Paths are resolved relative to the project root.',
      properties: {
        root: {
          type: 'string',
          minLength: 1,
          description: 'Relative path to the frontend project directory containing TypeScript/TSX source.',
        },
        tsconfig: {
          type: 'string',
          minLength: 1,
          description:
            'Optional relative path to tsconfig.json (defaults to <frontend.root>/tsconfig.json if present). Compiler plugins are never loaded.',
        },
        include: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional glob patterns relative to frontend.root to include.',
        },
        exclude: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional glob patterns relative to frontend.root to exclude (node_modules, dist, generated, and test files are excluded by default).',
        },
      },
    },
    backend: {
      type: 'object',
      additionalProperties: false,
      required: ['openapi'],
      description:
        'Local OpenAPI 3.x JSON contract artifact and optional static backend source analyzer settings (network fetches and code execution are never performed).',
      properties: {
        openapi: {
          type: 'string',
          minLength: 1,
          description: 'Relative path to a local OpenAPI 3.x JSON file (local #/ refs only).',
        },
        root: {
          type: 'string',
          minLength: 1,
          description:
            'Optional relative path to backend source root (e.g. "./apps/api") for static NestJS or ASP.NET Core subset cross-layer analysis.',
        },
        framework: {
          type: 'string',
          enum: ['auto', 'nestjs', 'aspnet-core', 'none'],
          default: 'auto',
          description:
            'Optional backend analyzer adapter override when backend.root is set ("auto" detects NestJS or ASP.NET Core).',
        },
        csharpAnalyzer: {
          type: 'string',
          enum: ['auto', 'roslyn', 'static-subset'],
          default: 'auto',
          description:
            'ASP.NET Core C# analysis mode. "roslyn" requires a local .NET SDK >= 8 and the built tools/csharp-analyzer binary (never silently falls back). "static-subset" uses the TypeScript F8.3 subset. "auto" prefers Roslyn and labels static-subset fallback explicitly when Roslyn is unavailable.',
        },
        tsconfig: {
          type: 'string',
          minLength: 1,
          description: 'Optional relative path to backend tsconfig.json for NestJS static TypeScript analysis.',
        },
        include: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional glob patterns relative to backend.root to include.',
        },
        exclude: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional glob patterns relative to backend.root to exclude.',
        },
      },
    },
    output: {
      type: 'object',
      additionalProperties: false,
      description: 'Optional default CLI scan report output settings.',
      properties: {
        format: {
          type: 'string',
          enum: ['console', 'json', 'markdown'],
          default: 'console',
          description: 'Default report output format for fssync scan.',
        },
        path: {
          type: 'string',
          minLength: 1,
          description:
            'Optional report file path relative to the project root (must not overwrite config, OpenAPI, .env, or files inside frontend.root).',
        },
      },
    },
    mcp: {
      type: 'object',
      additionalProperties: false,
      description:
        'Optional MCP defaults. Production defaults remain stable unless experimental options are explicitly enabled.',
      properties: {
        mode: {
          type: 'string',
          enum: ['production', 'experimental-hybrid', 'experimental-adaptive-graph-first'],
          default: 'production',
          description: 'Default context mode hint for MCP integrations. Keep "production" for stable behavior.',
        },
        characterBudget: {
          type: 'integer',
          minimum: 1000,
          maximum: 120000,
          description: 'Optional context character budget ceiling.',
        },
        maxUtf8Bytes: {
          type: 'integer',
          minimum: 2000,
          maximum: 36000,
          description: 'Optional serialized UTF-8 byte ceiling for experimental adaptive graph-first responses.',
        },
        experimentalTools: {
          type: 'boolean',
          default: false,
          description: 'Opt into registering experimental task-oriented MCP tools (default false).',
        },
      },
    },
  },
};

export function loadConfig(filePath: string): FssyncConfig {
  let text: string;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new ConfigError(`Cannot read config ${filePath}: ${formatIo(error)}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown JSON error';
    throw new ConfigError(
      `Invalid JSON in ${filePath}: ${message}. Configuration modules are not executed; use JSON.`,
    );
  }
  const parsed = configSchema.safeParse(json);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    throw new ConfigError(`Invalid fssync config: ${details}`);
  }
  return parsed.data;
}

function formatIo(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}
