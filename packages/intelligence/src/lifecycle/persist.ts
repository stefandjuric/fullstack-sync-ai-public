import fs from 'node:fs';
import path from 'node:path';
import { assertWritePathInsideRoot } from '../path-safety.js';
import type { ArtifactAvailability } from '../types.js';
import type { LoadLifecycleResult, ProviderLifecycleStatus } from './types.js';
import {
  LIFECYCLE_ARTIFACT_ID,
  LIFECYCLE_SCHEMA_VERSION,
} from './types.js';
import { isProviderLifecycleStatus, validateProviderLifecycleStatus } from './validate.js';

export function lifecycleArtifactDir(projectRoot: string): string {
  return path.join(projectRoot, '.fssync', 'intelligence', 'lifecycle');
}

export function lifecycleCurrentPath(projectRoot: string): string {
  return path.join(lifecycleArtifactDir(projectRoot), 'current.json');
}

function stableStringify(value: unknown): string {
  return `${JSON.stringify(sortValue(value), null, 2)}\n`;
}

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

/**
 * Atomic write under `.fssync/intelligence/lifecycle/current.json`.
 * Failed or interrupted writes retain any previous valid artifact.
 */
export function persistProviderLifecycleStatus(
  projectRoot: string,
  status: ProviderLifecycleStatus,
): string {
  validateProviderLifecycleStatus(status);
  const absolute = assertWritePathInsideRoot(lifecycleCurrentPath(projectRoot), projectRoot);
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-lifecycle-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  );
  const payload = stableStringify(status);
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
  return absolute;
}

/**
 * Simulate interrupted persist: write temp then abort before rename.
 */
export function abortLifecyclePersistAfterTempWrite(
  projectRoot: string,
  partialPayload: string,
): string {
  const absolute = assertWritePathInsideRoot(lifecycleCurrentPath(projectRoot), projectRoot);
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.fssync-lifecycle-abort-${process.pid}.tmp`);
  fs.writeFileSync(tmp, partialPayload, { encoding: 'utf8', mode: 0o600 });
  return tmp;
}

export function loadProviderLifecycleStatus(
  projectRoot: string,
  options?: {
    readonly expectedProjectId?: string;
  },
): LoadLifecycleResult {
  const absolute = lifecycleCurrentPath(projectRoot);
  if (!fs.existsSync(absolute)) {
    return { availability: 'MISSING', status: null, reason: 'current.json missing' };
  }

  let raw: string;
  try {
    raw = fs.readFileSync(absolute, 'utf8');
  } catch (error) {
    return {
      availability: 'BLOCKED' satisfies ArtifactAvailability,
      status: null,
      reason: error instanceof Error ? error.message : String(error),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { availability: 'CORRUPT', status: null, reason: 'invalid JSON' };
  }

  if (!isProviderLifecycleStatus(parsed)) {
    const rec = parsed as Record<string, unknown>;
    if (rec.schemaVersion !== LIFECYCLE_SCHEMA_VERSION || rec.artifactId !== LIFECYCLE_ARTIFACT_ID) {
      return {
        availability: 'INCOMPATIBLE',
        status: null,
        reason: 'schema or artifactId mismatch',
      };
    }
    return { availability: 'CORRUPT', status: null, reason: 'failed schema validation' };
  }

  if (options?.expectedProjectId && parsed.projectId !== options.expectedProjectId) {
    return {
      availability: 'INCOMPATIBLE',
      status: null,
      reason: `projectId mismatch: ${parsed.projectId} vs ${options.expectedProjectId}`,
    };
  }

  return { availability: 'AVAILABLE_CURRENT', status: parsed };
}
