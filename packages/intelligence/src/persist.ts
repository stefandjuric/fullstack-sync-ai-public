import fs from 'node:fs';
import path from 'node:path';
import { assertWritePathInsideRoot } from './path-safety.js';
import type { ArtifactAvailability, LoadSarifResult, SarifImportSnapshot } from './types.js';
import { INTELLIGENCE_SCHEMA_VERSION, SARIF_PROVIDER_ID } from './types.js';
import { isSarifImportSnapshot, validateSarifImportSnapshot } from './validate.js';

export function sarifArtifactDir(projectRoot: string): string {
  return path.join(projectRoot, '.fssync', 'intelligence', 'providers', 'sarif');
}

export function sarifCurrentPath(projectRoot: string): string {
  return path.join(sarifArtifactDir(projectRoot), 'current.json');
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
 * Atomic write under `.fssync/intelligence/providers/sarif/current.json`.
 * Failed writes leave any previous valid artifact intact.
 */
export function persistSarifImportSnapshot(
  projectRoot: string,
  snapshot: SarifImportSnapshot,
): string {
  validateSarifImportSnapshot(snapshot);
  const absolute = assertWritePathInsideRoot(sarifCurrentPath(projectRoot), projectRoot);
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-intel-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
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

/**
 * Simulate interrupted persist: write temp then abort before rename.
 * Previous current.json must remain unchanged.
 */
export function abortSarifPersistAfterTempWrite(
  projectRoot: string,
  partialPayload: string,
): string {
  const absolute = assertWritePathInsideRoot(sarifCurrentPath(projectRoot), projectRoot);
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.fssync-intel-abort-${process.pid}.tmp`);
  fs.writeFileSync(tmp, partialPayload, { encoding: 'utf8', mode: 0o600 });
  return tmp;
}

export function loadSarifImportSnapshot(
  projectRoot: string,
  options?: {
    readonly expectedProjectId?: string;
    readonly expectedSourceSnapshotContentHash?: string;
  },
): LoadSarifResult {
  const absolute = sarifCurrentPath(projectRoot);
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

  if (!isSarifImportSnapshot(parsed)) {
    const rec = parsed as Record<string, unknown>;
    if (rec.schemaVersion !== INTELLIGENCE_SCHEMA_VERSION || rec.providerId !== SARIF_PROVIDER_ID) {
      return {
        availability: 'INCOMPATIBLE',
        snapshot: null,
        reason: 'schema or provider mismatch',
      };
    }
    return { availability: 'CORRUPT', snapshot: null, reason: 'failed schema validation' };
  }

  const snapshot = validateSarifImportSnapshot(parsed);

  if (options?.expectedProjectId && snapshot.projectId !== options.expectedProjectId) {
    return {
      availability: 'INCOMPATIBLE',
      snapshot,
      reason: 'projectId mismatch',
    };
  }

  if (
    options?.expectedSourceSnapshotContentHash &&
    snapshot.sourceSnapshotContentHash &&
    snapshot.sourceSnapshotContentHash !== options.expectedSourceSnapshotContentHash
  ) {
    return {
      availability: 'AVAILABLE_STALE',
      snapshot,
      reason: 'sourceSnapshotContentHash mismatch',
    };
  }

  if (snapshot.completeness === 'failed') {
    return { availability: 'INCOMPLETE', snapshot, reason: 'completeness=failed' };
  }
  if (snapshot.completeness === 'partial') {
    return { availability: 'INCOMPLETE', snapshot, reason: 'completeness=partial' };
  }
  if (snapshot.freshness === 'stale') {
    return { availability: 'AVAILABLE_STALE', snapshot };
  }
  if (snapshot.freshness === 'unknown') {
    return {
      availability: 'AVAILABLE_CURRENT',
      snapshot,
      reason: 'freshness unknown — not claimed current vs working tree',
    };
  }

  return { availability: 'AVAILABLE_CURRENT', snapshot };
}

export type { ArtifactAvailability };
