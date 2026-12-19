import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { redactSourceLines } from '@fssync/core';
import {
  extractCapHandlerObservations,
  listCapHandlerFiles,
  DEFAULT_CAP_HANDLER_OBSERVATION_LIMITS,
  type CapHandlerObservationLimits,
} from '@fssync/react-analyzer';
import { loadCsnImportSnapshot } from '../csn/persist.js';
import { loadODataImportSnapshot } from '../odata/persist.js';
import type { CsnImportSnapshot } from '../csn/types.js';
import type { ODataImportSnapshot } from '../odata/types.js';
import { bindCapHandlers, type CapConfigImpl } from './bind.js';
import type {
  CapHandlerFreshnessReport,
  CapHandlerImportRequest,
  CapHandlerRegistration,
  CapHandlerResolution,
  CapHandlerSnapshot,
} from './types.js';
import {
  CAP_HANDLER_RESOLUTIONS,
  CAP_HANDLERS_PROVIDER_ID,
  CAP_HANDLERS_PROVIDER_VERSION,
  CAP_HANDLERS_SCHEMA_VERSION,
} from './types.js';

const MAX_CONFIG_BYTES = 1_000_000;
const MAX_SELECTOR_TEXT = 160;
const CONFIG_FILES = ['package.json', '.cdsrc.json'] as const;

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function readJsonBounded(abs: string): unknown {
  try {
    const stat = fs.lstatSync(abs);
    if (!stat.isFile() || stat.size > MAX_CONFIG_BYTES) return undefined;
    return JSON.parse(fs.readFileSync(abs, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/** Read `cds.requires.<name>.impl` from package.json and `requires.<name>.impl` from `.cdsrc.json`. JSON only. */
export function readCapConfigImpls(projectRoot: string): { readonly impls: CapConfigImpl[]; readonly configHash: string } {
  const impls: CapConfigImpl[] = [];
  const hashParts: string[] = [];
  for (const name of CONFIG_FILES) {
    const abs = path.join(projectRoot, name);
    if (!fs.existsSync(abs)) continue;
    const json = readJsonBounded(abs);
    hashParts.push(`${name}:${json === undefined ? 'unreadable' : sha256(JSON.stringify(json))}`);
    if (!json || typeof json !== 'object') continue;
    const root = name === 'package.json' ? (json as Record<string, unknown>).cds : json;
    const requires = root && typeof root === 'object' ? (root as Record<string, unknown>).requires : undefined;
    if (!requires || typeof requires !== 'object') continue;
    for (const [service, value] of Object.entries(requires as Record<string, unknown>)) {
      const impl = value && typeof value === 'object' ? (value as Record<string, unknown>).impl : undefined;
      if (typeof impl === 'string' && impl.length > 0 && impl.length < 512) {
        impls.push({ service, impl, source: name });
      }
    }
  }
  return { impls, configHash: sha256(hashParts.join('\n')) };
}

function boundedText(text: string): string {
  const redacted = redactSourceLines([text]).lines[0] ?? '';
  return redacted.length > MAX_SELECTOR_TEXT ? `${redacted.slice(0, MAX_SELECTOR_TEXT - 1)}…` : redacted;
}

function sanitizeRegistration(reg: CapHandlerRegistration): CapHandlerRegistration {
  return {
    ...reg,
    event: { ...reg.event, text: boundedText(reg.event.text) },
    target: { ...reg.target, text: boundedText(reg.target.text) },
    callback: {
      ...reg.callback,
      ...(reg.callback.importSpecifier !== undefined
        ? { importSpecifier: boundedText(reg.callback.importSpecifier) }
        : {}),
    },
  };
}

function resolveModel<T>(
  provided: T | null | undefined,
  load: () => { snapshot: T | null; availability: string },
): T | null {
  if (provided !== undefined) return provided;
  const loaded = load();
  return loaded.availability === 'AVAILABLE_CURRENT' || loaded.availability === 'AVAILABLE_STALE'
    ? loaded.snapshot
    : null;
}

/**
 * Static CAP handler import: observe handler registrations (AST only, no execution),
 * bind them to CSN services, and correlate events/targets with CSN, lineage, and OData.
 */
export function importCapHandlers(request: CapHandlerImportRequest): CapHandlerSnapshot {
  const root = fs.realpathSync(request.projectRoot);
  const observations = extractCapHandlerObservations({ projectRoot: root, limits: request.limits });
  const csn: CsnImportSnapshot | null = resolveModel(request.csn, () => loadCsnImportSnapshot(root));
  const odata: ODataImportSnapshot | null = resolveModel(request.odata, () => loadODataImportSnapshot(root));
  const config = readCapConfigImpls(root);
  const bound = bindCapHandlers({ observations, csn, odata, configImpls: config.impls });

  const registrations = bound.registrations.map(sanitizeRegistration);
  const byResolution = Object.fromEntries(CAP_HANDLER_RESOLUTIONS.map((r) => [r, 0])) as Record<
    CapHandlerResolution,
    number
  >;
  let bindingCount = 0;
  for (const reg of registrations) {
    for (const b of reg.bindings) {
      byResolution[b.resolution] += 1;
      bindingCount += 1;
    }
  }

  const modelBasis = {
    csnAvailable: csn !== null,
    ...(csn ? { csnContentHash: csn.modelIdentity.contentHash, csnSourceSnapshotId: csn.sourceSnapshotId } : {}),
    odataAvailable: odata !== null,
    odataDefinitionCount: odata?.definitions.length ?? 0,
  };
  const cacheKey = sha256(
    JSON.stringify({
      v: CAP_HANDLERS_PROVIDER_VERSION,
      files: observations.fileHashes,
      csn: modelBasis.csnContentHash ?? null,
      odata: odata ? sha256(JSON.stringify(odata.artifactHashes)) : null,
      config: config.configHash,
    }),
  );

  return {
    schemaVersion: CAP_HANDLERS_SCHEMA_VERSION,
    providerId: CAP_HANDLERS_PROVIDER_ID,
    providerVersion: CAP_HANDLERS_PROVIDER_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    importedAt: request.nowIso ?? new Date().toISOString(),
    claimClass: 'static-source-observation',
    runtimeProven: false,
    modelBasis,
    fileHashes: observations.fileHashes,
    configHash: config.configHash,
    services: bound.services,
    scopes: bound.scopes,
    registrations,
    diagnostics: bound.diagnostics,
    completeness: observations.truncated || !csn ? 'partial' : 'complete',
    freshness: 'current',
    counts: {
      files: observations.files.length,
      scopes: bound.scopes.length,
      registrations: registrations.length,
      bindings: bindingCount,
      byResolution,
    },
    limits: observations.limits,
    cacheKey,
  };
}

/**
 * Compare a persisted snapshot with the working tree and current CSN without re-analysis.
 * Reads file bytes only; never parses or executes handler code.
 */
export function assessCapHandlerFreshness(
  projectRoot: string,
  snapshot: CapHandlerSnapshot,
  options?: { readonly csn?: CsnImportSnapshot | null },
): CapHandlerFreshnessReport {
  const root = fs.realpathSync(projectRoot);
  const limits: CapHandlerObservationLimits = { ...DEFAULT_CAP_HANDLER_OBSERVATION_LIMITS, ...snapshot.limits };
  const listing = listCapHandlerFiles(root, limits);
  const current = new Map<string, string>();
  for (const abs of listing.files) {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    try {
      current.set(rel, sha256(fs.readFileSync(abs)));
    } catch {
      // unreadable files count as missing
    }
  }
  const files: { file: string; state: 'current' | 'changed' | 'missing-source' | 'added' }[] = [];
  for (const [file, hash] of Object.entries(snapshot.fileHashes)) {
    const now = current.get(file);
    if (now === undefined) files.push({ file, state: 'missing-source' });
    else files.push({ file, state: now === hash ? 'current' : 'changed' });
  }
  for (const file of current.keys()) {
    if (!(file in snapshot.fileHashes)) files.push({ file, state: 'added' });
  }
  files.sort((a, b) => a.file.localeCompare(b.file));
  const changed = new Set(files.filter((f) => f.state !== 'current').map((f) => f.file));

  const csn = options?.csn !== undefined ? options.csn : loadCsnImportSnapshot(root).snapshot;
  let csnState: CapHandlerFreshnessReport['csn'];
  if (!csn) csnState = snapshot.modelBasis.csnAvailable ? 'stale' : 'unavailable';
  else csnState = csn.modelIdentity.contentHash === snapshot.modelBasis.csnContentHash ? 'current' : 'stale';
  const configState = readCapConfigImpls(root).configHash === snapshot.configHash ? 'current' : 'stale';

  const staleRegistrationIds = snapshot.registrations
    .filter((r) => changed.has(r.file) || (r.callback.file !== undefined && changed.has(r.callback.file)))
    .map((r) => r.id)
    .sort();
  const reasons: string[] = [];
  if (changed.size > 0) reasons.push(`${changed.size} handler source file(s) changed, added, or missing`);
  if (csnState === 'stale') reasons.push('CSN model changed since handler binding');
  if (configState === 'stale') reasons.push('CAP configuration changed since handler binding');
  return {
    freshness: reasons.length === 0 ? 'current' : 'stale',
    csn: csnState,
    config: configState,
    files,
    staleRegistrationIds,
    reasons,
  };
}
