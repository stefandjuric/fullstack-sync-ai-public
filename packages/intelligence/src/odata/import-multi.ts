import {
  importODataArtifact,
} from './import-odata.js';
import {
  buildODataArtifactInventory,
  deselectODataArtifactsNotIn,
  loadODataArtifactInventory,
  odataArtifactIdForPath,
  persistODataArtifactInventory,
  persistODataImportSnapshot,
} from './persist.js';
import type {
  ODataArtifactInventoryEntry,
  ODataMultiImportRequest,
  ODataMultiImportResult,
} from './types.js';

function toPosix(p: string): string {
  return p.replace(/\\/g, '/');
}

/**
 * Explicit multi-artifact OData import.
 * Validates each path independently; failed artifacts do not remove unrelated valid entries.
 */
export function importODataArtifacts(request: ODataMultiImportRequest): ODataMultiImportResult {
  const paths = [...new Set(request.artifactPaths.map(toPosix))].sort();
  const nowIso = request.nowIso ?? new Date().toISOString();
  const existing = loadODataArtifactInventory(request.projectRoot, {
    expectedProjectId: request.projectId,
  });

  const imported = [];
  const failedPaths: { path: string; reason: string }[] = [];
  const reusedPaths: string[] = [];
  const nextByPath = new Map<string, ODataArtifactInventoryEntry>();

  for (const entry of existing.inventory?.entries ?? []) {
    if (entry.state !== 'deselected') nextByPath.set(entry.relativePath, entry);
  }

  for (const artifactPath of paths) {
    const prior = nextByPath.get(artifactPath);
    const snap = importODataArtifact({
      projectRoot: request.projectRoot,
      projectId: request.projectId,
      artifactPath,
      sourceSnapshotId: request.sourceSnapshotId,
      sourceSnapshotContentHash: request.sourceSnapshotContentHash,
      maxBytes: request.maxBytes,
      limits: request.limits,
      nowIso,
    });

    if (snap.completeness === 'failed') {
      failedPaths.push({
        path: artifactPath,
        reason: snap.diagnostics[0]?.message ?? 'import failed',
      });
      // Keep previous-valid entry if present
      if (prior && prior.state === 'current') {
        reusedPaths.push(artifactPath);
      }
      continue;
    }

    const fp = snap.artifactHashes[0]?.sha256;
    if (prior && prior.contentFingerprint === fp && prior.state === 'current') {
      reusedPaths.push(artifactPath);
      // Still refresh source snapshot ids on inventory entry via persist upsert
    }

    persistODataImportSnapshot(request.projectRoot, snap);
    imported.push(snap);
    const artifactId = odataArtifactIdForPath(artifactPath);
    nextByPath.set(artifactPath, {
      artifactId,
      relativePath: artifactPath,
      contentFingerprint: fp ?? snap.cacheKey,
      byteLength: snap.artifactHashes[0]?.byteLength ?? 0,
      cacheKey: snap.cacheKey,
      snapshotRelativePath: `artifacts/${artifactId}/current.json`,
      namespaces: [...snap.namespaces].sort(),
      metadataVersion: snap.metadataVersion,
      definitionCount: snap.definitions.length,
      completeness: snap.completeness,
      freshness: snap.freshness,
      state: 'current',
      sourceSnapshotId: snap.sourceSnapshotId,
      sourceSnapshotContentHash: snap.sourceSnapshotContentHash,
      importedAt: snap.importedAt,
      diagnostics: snap.diagnostics.slice(0, 32),
    });
  }

  if (request.replaceInventorySelection === true) {
    deselectODataArtifactsNotIn(request.projectRoot, paths, {
      projectId: request.projectId,
      sourceSnapshotId: request.sourceSnapshotId,
      sourceSnapshotContentHash: request.sourceSnapshotContentHash,
      nowIso,
    });
  }

  const reloaded = loadODataArtifactInventory(request.projectRoot, {
    expectedProjectId: request.projectId,
  });
  const inventory =
    reloaded.inventory ??
    buildODataArtifactInventory({
      projectId: request.projectId,
      sourceSnapshotId: request.sourceSnapshotId,
      sourceSnapshotContentHash: request.sourceSnapshotContentHash,
      entries: [...nextByPath.values()],
      publishedAt: nowIso,
    });
  if (!reloaded.inventory) {
    persistODataArtifactInventory(request.projectRoot, inventory);
  }

  return {
    inventory,
    imported,
    failedPaths,
    reusedPaths,
  };
}
