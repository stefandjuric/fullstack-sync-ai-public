import fs from 'node:fs';
import path from 'node:path';
import { assertWritePathInsideRoot } from '../path-safety.js';
import type { ArtifactAvailability } from '../types.js';
import type { CsnImportSnapshot, LoadCsnResult } from './types.js';
import { CSN_PROVIDER_ID, CSN_SCHEMA_VERSION } from './types.js';
import { isCsnImportSnapshot, validateCsnImportSnapshot } from './validate.js';

export function csnArtifactDir(projectRoot: string): string {
  return path.join(projectRoot, '.fssync', 'intelligence', 'providers', 'sap-csn');
}

export function csnCurrentPath(projectRoot: string): string {
  return path.join(csnArtifactDir(projectRoot), 'current.json');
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
 * Atomic write under `.fssync/intelligence/providers/sap-csn/current.json`.
 * Failed writes leave any previous valid artifact intact.
 */
export function persistCsnImportSnapshot(
  projectRoot: string,
  snapshot: CsnImportSnapshot,
): string {
  validateCsnImportSnapshot(snapshot);
  const absolute = assertWritePathInsideRoot(csnCurrentPath(projectRoot), projectRoot);
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-csn-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  );
  const payload = stableStringify(snapshot);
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

export function abortCsnPersistAfterTempWrite(
  projectRoot: string,
  partialPayload: string,
): string {
  const absolute = assertWritePathInsideRoot(csnCurrentPath(projectRoot), projectRoot);
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.fssync-csn-abort-${process.pid}.tmp`);
  fs.writeFileSync(tmp, partialPayload, { encoding: 'utf8', mode: 0o600 });
  return tmp;
}

export function loadCsnImportSnapshot(
  projectRoot: string,
  options?: {
    readonly expectedProjectId?: string;
    readonly expectedSourceSnapshotContentHash?: string;
  },
): LoadCsnResult {
  const absolute = csnCurrentPath(projectRoot);
  if (!fs.existsSync(absolute)) {
    return { availability: 'MISSING', snapshot: null, reason: 'current.json missing' };
  }

  let raw: string;
  try {
    raw = fs.readFileSync(absolute, 'utf8');
  } catch (error) {
    return {
      availability: 'BLOCKED',
      snapshot: null,
      reason: error instanceof Error ? error.message : String(error),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { availability: 'CORRUPT', snapshot: null, reason: 'invalid JSON' };
  }

  if (!isCsnImportSnapshot(parsed)) {
    const rec = parsed as Record<string, unknown>;
    if (rec.schemaVersion !== CSN_SCHEMA_VERSION || rec.providerId !== CSN_PROVIDER_ID) {
      return {
        availability: 'INCOMPATIBLE',
        snapshot: null,
        reason: 'schema or provider mismatch',
      };
    }
    return { availability: 'CORRUPT', snapshot: null, reason: 'failed schema validation' };
  }

  if (options?.expectedProjectId && parsed.projectId !== options.expectedProjectId) {
    return {
      availability: 'INCOMPATIBLE',
      snapshot: null,
      reason: `projectId mismatch: ${parsed.projectId} vs ${options.expectedProjectId}`,
    };
  }

  let availability: ArtifactAvailability = 'AVAILABLE_CURRENT';
  if (
    options?.expectedSourceSnapshotContentHash &&
    parsed.sourceSnapshotContentHash &&
    parsed.sourceSnapshotContentHash !== options.expectedSourceSnapshotContentHash
  ) {
    availability = 'AVAILABLE_STALE';
  } else if (parsed.freshness === 'stale') {
    availability = 'AVAILABLE_STALE';
  } else if (parsed.completeness === 'failed') {
    availability = 'INCOMPLETE';
  } else if (parsed.completeness === 'partial') {
    availability = 'AVAILABLE_CURRENT';
  }

  return { availability, snapshot: parsed };
}
