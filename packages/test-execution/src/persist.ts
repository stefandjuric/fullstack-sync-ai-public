import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestExecutionRun } from './types.js';
import { TEST_EXECUTION_SCHEMA_VERSION } from './schema-version.js';

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = sortValue(obj[key]);
    }
    return sorted;
  }
  return value;
}

export function serializeExecutionRun(run: TestExecutionRun): string {
  return `${JSON.stringify(sortValue(run), null, 2)}\n`;
}

export function writeExecutionRunFile(
  filePath: string,
  run: TestExecutionRun,
  options?: { readonly rootDir?: string },
): void {
  if (run.schemaVersion !== TEST_EXECUTION_SCHEMA_VERSION) {
    throw new Error(`Unsupported execution schema version: ${run.schemaVersion}`);
  }
  const absolute = path.resolve(filePath);
  if (options?.rootDir) {
    const root = path.resolve(options.rootDir);
    if (absolute !== root && !absolute.startsWith(root + path.sep)) {
      throw new Error(`Refusing to write execution report outside rootDir: ${absolute}`);
    }
  }
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-exec-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  );
  const payload = serializeExecutionRun(run);
  try {
    fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, absolute);
  } finally {
    if (fs.existsSync(tmp)) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // ignore
      }
    }
  }
}

export function createTempExecutionRoot(prefix = 'fssync-exec-out-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}
