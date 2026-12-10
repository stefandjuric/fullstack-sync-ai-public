import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cacheKey as buildCacheKey } from '../identity.js';
import { assertWritePathInsideRoot } from '../path-safety.js';
import type { AnalysisCompleteness, ArtifactAvailability, FreshnessState } from '../types.js';
import type {
  LoadODataInventoryResult,
  LoadODataResult,
  ODataArtifactInventory,
  ODataArtifactInventoryEntry,
  ODataImportSnapshot,
} from './types.js';
import {
  ODATA_INVENTORY_PROVIDER_VERSION,
  ODATA_INVENTORY_SCHEMA_VERSION,
  ODATA_PROVIDER_ID,
  ODATA_SCHEMA_VERSION,
} from './types.js';
import { isODataImportSnapshot, validateODataImportSnapshot } from './validate.js';

export function odataArtifactDir(projectRoot: string): string {
  return path.join(projectRoot, '.fssync', 'intelligence', 'providers', 'sap-odata');
}

export function odataCurrentPath(projectRoot: string): string {
  return path.join(odataArtifactDir(projectRoot), 'current.json');
}

export function odataInventoryPath(projectRoot: string): string {
  return path.join(odataArtifactDir(projectRoot), 'inventory.json');
}

export function odataArtifactIdForPath(relativePosixPath: string): string {
  return createHash('sha256').update(`path\0${relativePosixPath}`, 'utf8').digest('hex').slice(0, 16);
}

export function odataArtifactSnapshotPath(projectRoot: string, artifactId: string): string {
  return path.join(odataArtifactDir(projectRoot), 'artifacts', artifactId, 'current.json');
}

function toPosix(relativePath: string): string {
  return relativePath.split(path.sep).join('/');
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

function atomicWriteJson(absolute: string, value: unknown): void {
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(
    dir,
    `.fssync-odata-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
  );
  const payload = stableStringify(value);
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

function primaryArtifactPath(snapshot: ODataImportSnapshot): string {
  const first = snapshot.artifactHashes[0]?.path;
  if (typeof first === 'string' && first.length > 0) return toPosix(first);
  return 'unknown.edmx.xml';
}

function entryFromSnapshot(
  snapshot: ODataImportSnapshot,
  relativePath: string,
  state: ODataArtifactInventoryEntry['state'] = 'current',
): ODataArtifactInventoryEntry {
  const artifactId = odataArtifactIdForPath(relativePath);
  const fp = snapshot.artifactHashes[0]?.sha256 ?? snapshot.cacheKey;
  return {
    artifactId,
    relativePath,
    contentFingerprint: fp,
    byteLength: snapshot.artifactHashes[0]?.byteLength ?? 0,
    cacheKey: snapshot.cacheKey,
    snapshotRelativePath: `artifacts/${artifactId}/current.json`,
    namespaces: [...snapshot.namespaces].sort(),
    metadataVersion: snapshot.metadataVersion,
    definitionCount: snapshot.definitions.length,
    completeness: snapshot.completeness,
    freshness: snapshot.freshness,
    state: snapshot.completeness === 'failed' ? 'failed' : state,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    sourceSnapshotContentHash: snapshot.sourceSnapshotContentHash,
    importedAt: snapshot.importedAt,
    diagnostics: snapshot.diagnostics.slice(0, 32),
  };
}

function aggregateFreshness(entries: readonly ODataArtifactInventoryEntry[]): FreshnessState {
  const active = entries.filter((e) => e.state === 'current' || e.state === 'stale');
  if (active.length === 0) return 'unknown';
  if (active.some((e) => e.freshness === 'stale' || e.state === 'stale')) return 'stale';
  if (active.every((e) => e.freshness === 'current')) return 'current';
  return 'unknown';
}

function aggregateCompleteness(
  entries: readonly ODataArtifactInventoryEntry[],
): AnalysisCompleteness {
  const active = entries.filter((e) => e.state === 'current' || e.state === 'stale' || e.state === 'failed');
  if (active.length === 0) return 'failed';
  if (active.every((e) => e.completeness === 'complete' && e.state === 'current')) return 'complete';
  if (active.some((e) => e.completeness === 'failed' || e.state === 'failed')) return 'partial';
  if (active.some((e) => e.completeness === 'partial')) return 'partial';
  return 'partial';
}

export function buildODataArtifactInventory(input: {
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash?: string;
  readonly entries: readonly ODataArtifactInventoryEntry[];
  readonly publishedAt: string;
  readonly notes?: readonly string[];
}): ODataArtifactInventory {
  const entries = [...input.entries].sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath),
  );
  const inventoryCacheKey = buildCacheKey({
    providerVersion: ODATA_INVENTORY_PROVIDER_VERSION,
    schemaVersion: ODATA_INVENTORY_SCHEMA_VERSION,
    configHash: 'odata-inventory',
    artifactHashes: entries.map((e) => `${e.artifactId}:${e.contentFingerprint}`),
    sourceSnapshotHash: input.sourceSnapshotContentHash,
  });
  return {
    schemaVersion: ODATA_INVENTORY_SCHEMA_VERSION,
    providerId: ODATA_PROVIDER_ID,
    providerVersion: ODATA_INVENTORY_PROVIDER_VERSION,
    projectId: input.projectId,
    sourceSnapshotId: input.sourceSnapshotId,
    sourceSnapshotContentHash: input.sourceSnapshotContentHash,
    generationId: inventoryCacheKey,
    publishedAt: input.publishedAt,
    entries,
    aggregateFreshness: aggregateFreshness(entries),
    aggregateCompleteness: aggregateCompleteness(entries),
    inventoryCacheKey,
    legacySingleArtifactCompatible: entries.filter((e) => e.state === 'current').length <= 1,
    notes: input.notes ?? [
      'Multi-artifact OData inventory — each entry maps to an independent EDMX snapshot.',
      'Short names alone do not establish cross-artifact identity.',
    ],
  };
}

export function isODataArtifactInventory(value: unknown): value is ODataArtifactInventory {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    rec.schemaVersion === ODATA_INVENTORY_SCHEMA_VERSION &&
    rec.providerId === ODATA_PROVIDER_ID &&
    typeof rec.projectId === 'string' &&
    Array.isArray(rec.entries)
  );
}

function annotateSnapshot(
  snapshot: ODataImportSnapshot,
  artifactId: string,
  artifactPath: string,
): ODataImportSnapshot {
  return {
    ...snapshot,
    definitions: snapshot.definitions.map((d) => ({
      ...d,
      artifactId,
      artifactPath,
    })),
  };
}

function mergeSnapshotsForLegacyView(
  snapshots: readonly ODataImportSnapshot[],
): ODataImportSnapshot | null {
  if (snapshots.length === 0) return null;
  if (snapshots.length === 1) return snapshots[0]!;
  const primary = snapshots[0]!;
  const definitions = snapshots.flatMap((s) => {
    const pathHint = primaryArtifactPath(s);
    const artifactId = odataArtifactIdForPath(pathHint);
    return annotateSnapshot(s, artifactId, pathHint).definitions.map((d) => ({
      ...d,
      // Disambiguate colliding definition ids across artifacts in the legacy aggregate view.
      id: `${d.id}#${artifactId}`,
    }));
  });
  const relationships = snapshots.flatMap((s) => {
    const pathHint = primaryArtifactPath(s);
    const artifactId = odataArtifactIdForPath(pathHint);
    return s.relationships.map((r) => ({
      ...r,
      id: `${r.id}#${artifactId}`,
      from: r.from.startsWith('odata:') ? `${r.from}#${artifactId}` : r.from,
      to: r.to.startsWith('odata:') ? `${r.to}#${artifactId}` : r.to,
    }));
  });
  const namespaces = [...new Set(snapshots.flatMap((s) => [...s.namespaces]))].sort();
  const artifactHashes = snapshots.flatMap((s) => [...s.artifactHashes]);
  const diagnostics = snapshots.flatMap((s) => [...s.diagnostics]);
  const unsupported = snapshots.flatMap((s) => [...s.unsupported]);
  return {
    ...primary,
    namespaces,
    namespaceAliases: Object.fromEntries(
      snapshots.flatMap((s) => Object.entries(s.namespaceAliases)),
    ),
    definitions,
    relationships,
    diagnostics,
    unsupported,
    artifactHashes,
    completeness: snapshots.every((s) => s.completeness === 'complete') ? 'complete' : 'partial',
    freshness: snapshots.some((s) => s.freshness === 'stale') ? 'stale' : primary.freshness,
    cacheKey: buildCacheKey({
      providerVersion: ODATA_INVENTORY_PROVIDER_VERSION,
      schemaVersion: ODATA_INVENTORY_SCHEMA_VERSION,
      configHash: 'odata-aggregate',
      artifactHashes: artifactHashes.map((a) => a.sha256),
      sourceSnapshotHash: primary.sourceSnapshotContentHash,
    }),
    annotationOmissionCount: snapshots.reduce((n, s) => n + s.annotationOmissionCount, 0),
  };
}

function readSnapshotFile(absolute: string): ODataImportSnapshot | null {
  if (!fs.existsSync(absolute)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(absolute, 'utf8')) as unknown;
    if (!isODataImportSnapshot(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Persist one OData snapshot.
 * F15.1: upserts into the multi-artifact inventory by artifact path and does not
 * delete unrelated valid artifacts. Also mirrors to legacy current.json.
 */
export function persistODataImportSnapshot(
  projectRoot: string,
  snapshot: ODataImportSnapshot,
): string {
  validateODataImportSnapshot(snapshot);
  const relativePath = primaryArtifactPath(snapshot);
  const artifactId = odataArtifactIdForPath(relativePath);
  const artifactAbs = assertWritePathInsideRoot(
    odataArtifactSnapshotPath(projectRoot, artifactId),
    projectRoot,
  );
  const annotated = annotateSnapshot(snapshot, artifactId, relativePath);
  atomicWriteJson(artifactAbs, annotated);

  const legacyAbs = assertWritePathInsideRoot(odataCurrentPath(projectRoot), projectRoot);
  atomicWriteJson(legacyAbs, annotated);

  const existing = loadODataArtifactInventory(projectRoot, {
    expectedProjectId: snapshot.projectId,
  });
  const kept =
    existing.inventory?.entries.filter(
      (e) => e.relativePath !== relativePath && e.state !== 'deselected',
    ) ?? [];
  const nextEntry = entryFromSnapshot(annotated, relativePath, 'current');
  const inventory = buildODataArtifactInventory({
    projectId: snapshot.projectId,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    sourceSnapshotContentHash: snapshot.sourceSnapshotContentHash,
    entries: [...kept, nextEntry],
    publishedAt: snapshot.importedAt,
  });
  persistODataArtifactInventory(projectRoot, inventory);
  return artifactAbs;
}

export function persistODataArtifactInventory(
  projectRoot: string,
  inventory: ODataArtifactInventory,
): string {
  if (!isODataArtifactInventory(inventory)) {
    throw new Error('Invalid ODataArtifactInventory');
  }
  const absolute = assertWritePathInsideRoot(odataInventoryPath(projectRoot), projectRoot);
  atomicWriteJson(absolute, inventory);
  return absolute;
}

export function abortODataPersistAfterTempWrite(
  projectRoot: string,
  partialPayload: string,
): string {
  const absolute = assertWritePathInsideRoot(odataCurrentPath(projectRoot), projectRoot);
  const dir = path.dirname(absolute);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.fssync-odata-abort-${process.pid}.tmp`);
  fs.writeFileSync(tmp, partialPayload, { encoding: 'utf8', mode: 0o600 });
  return tmp;
}

export function loadODataArtifactInventory(
  projectRoot: string,
  options?: {
    readonly expectedProjectId?: string;
    readonly expectedSourceSnapshotContentHash?: string;
  },
): LoadODataInventoryResult {
  const invAbs = odataInventoryPath(projectRoot);
  if (fs.existsSync(invAbs)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(invAbs, 'utf8')) as unknown;
    } catch {
      return {
        availability: 'CORRUPT',
        inventory: null,
        snapshots: [],
        reason: 'inventory.json invalid JSON',
      };
    }
    if (!isODataArtifactInventory(parsed)) {
      return {
        availability: 'INCOMPATIBLE',
        inventory: null,
        snapshots: [],
        reason: 'inventory schema or provider mismatch',
      };
    }
    if (options?.expectedProjectId && parsed.projectId !== options.expectedProjectId) {
      return {
        availability: 'INCOMPATIBLE',
        inventory: null,
        snapshots: [],
        reason: `projectId mismatch: ${parsed.projectId} vs ${options.expectedProjectId}`,
      };
    }

    const snapshots: ODataImportSnapshot[] = [];
    const hydratedEntries: ODataArtifactInventoryEntry[] = [];
    for (const entry of parsed.entries) {
      if (entry.state === 'deselected') {
        hydratedEntries.push(entry);
        continue;
      }
      const snapAbs = path.join(odataArtifactDir(projectRoot), entry.snapshotRelativePath);
      const snap = readSnapshotFile(snapAbs);
      if (!snap) {
        hydratedEntries.push({
          ...entry,
          state: 'missing',
          freshness: 'unknown',
        });
        continue;
      }
      if (options?.expectedProjectId && snap.projectId !== options.expectedProjectId) {
        hydratedEntries.push({ ...entry, state: 'incompatible' });
        continue;
      }
      let state = entry.state;
      let freshness = snap.freshness;
      if (
        options?.expectedSourceSnapshotContentHash &&
        snap.sourceSnapshotContentHash &&
        snap.sourceSnapshotContentHash !== options.expectedSourceSnapshotContentHash
      ) {
        state = 'stale';
        freshness = 'stale';
      }
      hydratedEntries.push({
        ...entry,
        state,
        freshness,
        cacheKey: snap.cacheKey,
        completeness: snap.completeness,
      });
      if (state === 'current' || state === 'stale') {
        snapshots.push(annotateSnapshot(snap, entry.artifactId, entry.relativePath));
      }
    }

    const inventory = buildODataArtifactInventory({
      projectId: parsed.projectId,
      sourceSnapshotId: parsed.sourceSnapshotId,
      sourceSnapshotContentHash: parsed.sourceSnapshotContentHash,
      entries: hydratedEntries,
      publishedAt: parsed.publishedAt,
      notes: parsed.notes,
    });

    let availability: ArtifactAvailability = 'AVAILABLE_CURRENT';
    if (snapshots.length === 0) {
      availability = hydratedEntries.some((e) => e.state === 'corrupt')
        ? 'CORRUPT'
        : hydratedEntries.some((e) => e.state === 'incompatible')
          ? 'INCOMPATIBLE'
          : 'MISSING';
    } else if (
      inventory.aggregateFreshness === 'stale' ||
      snapshots.some((s) => s.freshness === 'stale')
    ) {
      availability = 'AVAILABLE_STALE';
    } else if (inventory.aggregateCompleteness === 'failed') {
      availability = 'INCOMPLETE';
    }

    return { availability, inventory, snapshots };
  }

  // Legacy single-file fallback
  const legacy = loadLegacyODataCurrent(projectRoot, options);
  if (!legacy.snapshot) {
    return {
      availability: legacy.availability,
      inventory: null,
      snapshots: [],
      reason: legacy.reason,
    };
  }
  const relativePath = primaryArtifactPath(legacy.snapshot);
  const entry = entryFromSnapshot(
    legacy.snapshot,
    relativePath,
    legacy.availability === 'AVAILABLE_STALE' ? 'stale' : 'current',
  );
  const inventory = buildODataArtifactInventory({
    projectId: legacy.snapshot.projectId,
    sourceSnapshotId: legacy.snapshot.sourceSnapshotId,
    sourceSnapshotContentHash: legacy.snapshot.sourceSnapshotContentHash,
    entries: [entry],
    publishedAt: legacy.snapshot.importedAt,
    notes: ['Synthesized inventory from legacy sap-odata/current.json'],
  });
  return {
    availability: legacy.availability,
    inventory,
    snapshots: [annotateSnapshot(legacy.snapshot, entry.artifactId, relativePath)],
    reason: legacy.reason,
  };
}

function loadLegacyODataCurrent(
  projectRoot: string,
  options?: {
    readonly expectedProjectId?: string;
    readonly expectedSourceSnapshotContentHash?: string;
  },
): LoadODataResult {
  const absolute = odataCurrentPath(projectRoot);
  if (!fs.existsSync(absolute)) {
    return { availability: 'MISSING', snapshot: null, reason: 'current.json missing' };
  }

  let raw: string;
  try {
    raw = fs.readFileSync(absolute, 'utf8');
  } catch (error) {
    return {
      availability: 'BLOCKED' satisfies ArtifactAvailability,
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

  if (!isODataImportSnapshot(parsed)) {
    const rec = parsed as Record<string, unknown>;
    if (rec.schemaVersion !== ODATA_SCHEMA_VERSION || rec.providerId !== ODATA_PROVIDER_ID) {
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
  }

  return { availability, snapshot: parsed };
}

/**
 * Backward-compatible loader.
 * Inventory-backed projects return an aggregate snapshot (definition ids disambiguated).
 */
export function loadODataImportSnapshot(
  projectRoot: string,
  options?: {
    readonly expectedProjectId?: string;
    readonly expectedSourceSnapshotContentHash?: string;
  },
): LoadODataResult {
  const multi = loadODataArtifactInventory(projectRoot, options);
  if (multi.inventory || multi.snapshots.length > 0) {
    const aggregate = mergeSnapshotsForLegacyView(multi.snapshots);
    return {
      availability: multi.availability,
      snapshot: aggregate,
      reason: multi.reason,
      artifactCount: multi.snapshots.length,
    };
  }
  return loadLegacyODataCurrent(projectRoot, options);
}

/**
 * Mark inventory entries whose paths are not in `keepPaths` as deselected and
 * remove their artifact snapshot files when present.
 */
export function deselectODataArtifactsNotIn(
  projectRoot: string,
  keepPaths: readonly string[],
  meta: {
    readonly projectId: string;
    readonly sourceSnapshotId: string;
    readonly sourceSnapshotContentHash?: string;
    readonly nowIso: string;
  },
): ODataArtifactInventory | null {
  const loaded = loadODataArtifactInventory(projectRoot, {
    expectedProjectId: meta.projectId,
  });
  if (!loaded.inventory) return null;
  const keep = new Set(keepPaths.map(toPosix));
  const nextEntries: ODataArtifactInventoryEntry[] = [];
  for (const entry of loaded.inventory.entries) {
    if (keep.has(entry.relativePath)) {
      nextEntries.push(entry);
      continue;
    }
    const snapAbs = path.join(odataArtifactDir(projectRoot), entry.snapshotRelativePath);
    if (fs.existsSync(snapAbs)) {
      try {
        fs.unlinkSync(snapAbs);
      } catch {
        // keep deselected marker even if unlink fails
      }
    }
    nextEntries.push({
      ...entry,
      state: 'deselected',
      freshness: 'unknown',
    });
  }
  const inventory = buildODataArtifactInventory({
    projectId: meta.projectId,
    sourceSnapshotId: meta.sourceSnapshotId,
    sourceSnapshotContentHash: meta.sourceSnapshotContentHash,
    entries: nextEntries,
    publishedAt: meta.nowIso,
  });
  persistODataArtifactInventory(projectRoot, inventory);
  return inventory;
}
