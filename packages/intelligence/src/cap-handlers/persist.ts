import fs from 'node:fs';
import path from 'node:path';
import { assertWritePathInsideRoot } from '../path-safety.js';
import type { CapHandlerSnapshot, LoadCapHandlersResult } from './types.js';
import { CAP_HANDLERS_PROVIDER_ID, CAP_HANDLERS_SCHEMA_VERSION } from './types.js';
import { isCapHandlerSnapshot, validateCapHandlerSnapshot } from './validate.js';

export function capHandlersArtifactDir(projectRoot: string): string {
  return path.join(projectRoot, '.fssync', 'intelligence', 'providers', 'sap-cap-handlers');
}

export function capHandlersCurrentPath(projectRoot: string): string {
  return path.join(capHandlersArtifactDir(projectRoot), 'current.json');
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) sorted[key] = sortValue(obj[key]);
    return sorted;
  }
  return value;
}

/**
 * Atomic write under `.fssync/intelligence/providers/sap-cap-handlers/current.json`.
 * A failed write leaves the previous valid artifact intact.
 */
export function persistCapHandlerSnapshot(projectRoot: string, snapshot: CapHandlerSnapshot): string {
  validateCapHandlerSnapshot(snapshot);
  const absolute = assertWritePathInsideRoot(capHandlersCurrentPath(projectRoot), projectRoot);
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-cap-handlers-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  );
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(sortValue(snapshot), null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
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

export function loadCapHandlerSnapshot(
  projectRoot: string,
  options?: { readonly expectedProjectId?: string },
): LoadCapHandlersResult {
  const absolute = capHandlersCurrentPath(projectRoot);
  if (!fs.existsSync(absolute)) {
    return { availability: 'MISSING', snapshot: null, reason: 'current.json missing' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(absolute, 'utf8')) as unknown;
  } catch {
    return { availability: 'CORRUPT', snapshot: null, reason: 'invalid JSON' };
  }
  if (!isCapHandlerSnapshot(parsed)) {
    const rec = (parsed ?? {}) as Record<string, unknown>;
    if (rec.schemaVersion !== CAP_HANDLERS_SCHEMA_VERSION || rec.providerId !== CAP_HANDLERS_PROVIDER_ID) {
      return { availability: 'INCOMPATIBLE', snapshot: null, reason: 'schema or provider mismatch' };
    }
    return { availability: 'CORRUPT', snapshot: null, reason: 'failed schema validation' };
  }
  if (options?.expectedProjectId && parsed.projectId !== options.expectedProjectId) {
    return { availability: 'INCOMPATIBLE', snapshot: null, reason: 'projectId mismatch' };
  }
  if (parsed.freshness === 'stale') return { availability: 'AVAILABLE_STALE', snapshot: parsed };
  if (parsed.completeness === 'failed') return { availability: 'INCOMPLETE', snapshot: parsed };
  return { availability: 'AVAILABLE_CURRENT', snapshot: parsed };
}
