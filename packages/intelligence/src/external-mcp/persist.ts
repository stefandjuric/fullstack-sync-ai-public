import fs from 'node:fs';
import path from 'node:path';
import { assertWritePathInsideRoot } from '../path-safety.js';
import type { LoadSapCapDocsResult, SapCapDocsImportSnapshot } from './types.js';
import {
  EXTERNAL_MCP_SCHEMA_VERSION,
  SAP_CAP_DOCS_ARTIFACT_ID,
  SAP_CAP_DOCS_PROVIDER_ID,
} from './types.js';
import { isSapCapDocsImportSnapshot, validateSapCapDocsImportSnapshot } from './validate-snapshot.js';

export function sapCapDocsArtifactDir(projectRoot: string): string {
  return path.join(projectRoot, '.fssync', 'intelligence', 'providers', 'sap-cap-docs');
}

export function sapCapDocsCurrentPath(projectRoot: string): string {
  return path.join(sapCapDocsArtifactDir(projectRoot), 'current.json');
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

export function persistSapCapDocsImportSnapshot(
  projectRoot: string,
  snapshot: SapCapDocsImportSnapshot,
): string {
  validateSapCapDocsImportSnapshot(snapshot);
  const absolute = assertWritePathInsideRoot(sapCapDocsCurrentPath(projectRoot), projectRoot);
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-sap-docs-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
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

export function loadSapCapDocsImportSnapshot(
  projectRoot: string,
  options?: { readonly expectedProjectId?: string },
): LoadSapCapDocsResult {
  const absolute = sapCapDocsCurrentPath(projectRoot);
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
    parsed = JSON.parse(raw);
  } catch {
    return { availability: 'CORRUPT', snapshot: null, reason: 'JSON parse failed' };
  }

  if (!isSapCapDocsImportSnapshot(parsed)) {
    return { availability: 'INCOMPATIBLE', snapshot: null, reason: 'schema mismatch' };
  }

  if (
    options?.expectedProjectId &&
    parsed.projectId !== options.expectedProjectId
  ) {
    return {
      availability: 'BLOCKED',
      snapshot: null,
      reason: `projectId mismatch: expected ${options.expectedProjectId}`,
    };
  }

  if (parsed.schemaVersion !== EXTERNAL_MCP_SCHEMA_VERSION) {
    return { availability: 'INCOMPATIBLE', snapshot: null, reason: 'schemaVersion mismatch' };
  }
  if (parsed.providerId !== SAP_CAP_DOCS_PROVIDER_ID) {
    return { availability: 'INCOMPATIBLE', snapshot: null, reason: 'providerId mismatch' };
  }
  if (parsed.artifactId !== SAP_CAP_DOCS_ARTIFACT_ID) {
    return { availability: 'INCOMPATIBLE', snapshot: null, reason: 'artifactId mismatch' };
  }

  const availability =
    parsed.freshness === 'current'
      ? 'AVAILABLE_CURRENT'
      : parsed.freshness === 'stale'
        ? 'AVAILABLE_STALE'
        : 'AVAILABLE_CURRENT';

  return { availability, snapshot: parsed };
}
