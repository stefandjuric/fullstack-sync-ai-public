import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateTestIntelligenceArtifact } from './validate.js';
import type { TestIntelligenceArtifact, TestIntelligenceSnapshot } from './types.js';

/** Stable JSON serialization: sorted object keys, 2-space indent, trailing newline. */
export function serializeTestIntelligenceArtifact(artifact: TestIntelligenceArtifact): string {
  return `${stableStringify(artifact)}\n`;
}

export function serializeTestIntelligenceSnapshot(snapshot: TestIntelligenceSnapshot): string {
  return `${stableStringify(snapshot)}\n`;
}

export function parseTestIntelligenceArtifact(
  raw: string,
  options?: Parameters<typeof validateTestIntelligenceArtifact>[1],
): TestIntelligenceArtifact {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(
      `Invalid test intelligence JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  return validateTestIntelligenceArtifact(parsed, options);
}

/**
 * Atomic write: temp file in same directory then rename.
 * Rejects path escape outside `rootDir` when provided.
 */
export function writeTestIntelligenceArtifactFile(
  filePath: string,
  artifact: TestIntelligenceArtifact,
  options?: {
    readonly rootDir?: string;
  },
): void {
  const absolute = path.resolve(filePath);
  if (options?.rootDir) {
    const root = path.resolve(options.rootDir);
    if (absolute !== root && !absolute.startsWith(root + path.sep)) {
      throw new Error(`Refusing to write test intelligence outside rootDir: ${absolute}`);
    }
  }

  validateTestIntelligenceArtifact(artifact);

  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-ti-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  );
  const payload = serializeTestIntelligenceArtifact(artifact);
  try {
    fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, absolute);
  } finally {
    if (fs.existsSync(tmp)) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // ignore cleanup races
      }
    }
  }
}

export function loadTestIntelligenceArtifactFile(
  filePath: string,
  options?: Parameters<typeof validateTestIntelligenceArtifact>[1] & {
    readonly rootDir?: string;
  },
): TestIntelligenceArtifact {
  const absolute = path.resolve(filePath);
  if (options?.rootDir) {
    const root = path.resolve(options.rootDir);
    if (absolute !== root && !absolute.startsWith(root + path.sep)) {
      throw new Error(`Refusing to read test intelligence outside rootDir: ${absolute}`);
    }
  }
  const raw = fs.readFileSync(absolute, 'utf8');
  return parseTestIntelligenceArtifact(raw, options);
}

export function createTempTestIntelligenceRoot(prefix = 'fssync-ti-'): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value), null, 2);
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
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
