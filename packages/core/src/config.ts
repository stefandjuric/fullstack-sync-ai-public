import fs from 'node:fs';
import { z } from 'zod';
import { ConfigError } from './errors.js';

export const reportFormatSchema = z.enum(['console', 'json', 'markdown']);

export const configSchema = z.object({
  frontend: z.object({
    root: z.string().min(1),
    tsconfig: z.string().min(1).optional(),
    include: z.array(z.string()).optional(),
    exclude: z.array(z.string()).optional(),
  }),
  backend: z.object({
    openapi: z.string().min(1),
  }),
  output: z
    .object({
      format: reportFormatSchema.default('console'),
      path: z.string().min(1).optional(),
    })
    .optional(),
});

export type ReportFormat = z.infer<typeof reportFormatSchema>;
export type FssyncConfig = z.infer<typeof configSchema>;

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
