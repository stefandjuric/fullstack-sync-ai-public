import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateDocumentationArtifact } from './validate.js';
import type { ApprovedRequirement, DocumentationArtifact, DocumentationSnapshot } from './types.js';

/** Stable JSON serialization: sorted object keys, 2-space indent, trailing newline. */
export function serializeDocumentationArtifact(artifact: DocumentationArtifact): string {
  return `${stableStringify(artifact)}\n`;
}

export function parseDocumentationArtifact(
  raw: string,
  options?: Parameters<typeof validateDocumentationArtifact>[1],
): DocumentationArtifact {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(
      `Invalid documentation JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  return validateDocumentationArtifact(parsed, options);
}

/**
 * Atomic write: temp file in same directory then rename.
 * Rejects path escape outside `rootDir` when provided.
 */
export function writeDocumentationArtifactFile(
  filePath: string,
  artifact: DocumentationArtifact,
  options?: {
    readonly rootDir?: string;
  },
): void {
  const absolute = path.resolve(filePath);
  if (options?.rootDir) {
    const root = path.resolve(options.rootDir);
    if (absolute !== root && !absolute.startsWith(root + path.sep)) {
      throw new Error(`Refusing to write documentation outside rootDir: ${absolute}`);
    }
  }

  validateDocumentationArtifact(artifact);

  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-docs-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  );
  const payload = serializeDocumentationArtifact(artifact);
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

export function loadDocumentationArtifactFile(
  filePath: string,
  options?: Parameters<typeof validateDocumentationArtifact>[1] & {
    readonly rootDir?: string;
  },
): DocumentationArtifact {
  const absolute = path.resolve(filePath);
  if (options?.rootDir) {
    const root = path.resolve(options.rootDir);
    if (absolute !== root && !absolute.startsWith(root + path.sep)) {
      throw new Error(`Refusing to read documentation outside rootDir: ${absolute}`);
    }
  }
  const raw = fs.readFileSync(absolute, 'utf8');
  return parseDocumentationArtifact(raw, options);
}

/**
 * Observation / feature updates must not mutate approved requirements store.
 * Returns a new snapshot with requirements taken exclusively from `approvedStore`.
 */
export function mergeObservationsPreservingRequirements(
  observationSnapshot: DocumentationSnapshot,
  approvedStore: readonly ApprovedRequirement[],
): DocumentationSnapshot {
  const byId = new Map(approvedStore.map((r) => [r.id, r]));
  const mergedRequirements = observationSnapshot.requirements.map((r) => {
    const stored = byId.get(r.id);
    if (!stored) return r;
    return stored;
  });
  for (const stored of approvedStore) {
    if (!mergedRequirements.some((r) => r.id === stored.id)) {
      mergedRequirements.push(stored);
    }
  }
  return {
    ...observationSnapshot,
    requirements: mergedRequirements,
    documentationRevision: observationSnapshot.documentationRevision + 1,
  };
}

export function createTempDocsRoot(prefix = 'fssync-docs-'): string {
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
