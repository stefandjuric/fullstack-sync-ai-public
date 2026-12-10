import { loadCsnImportSnapshot } from '../csn/persist.js';
import { loadCorrelationSnapshot } from '../correlation/persist.js';
import { loadODataArtifactInventory, loadODataImportSnapshot } from '../odata/persist.js';
import { loadSarifImportSnapshot } from '../persist.js';
import type { ArtifactAvailability, FreshnessState } from '../types.js';
import type {
  ArtifactCandidate,
  CorrelationFreshnessStatus,
  ProviderSnapshotStatus,
} from './types.js';

function snapshotStatusFromLoad(input: {
  availability: ArtifactAvailability;
  freshness?: FreshnessState;
  cacheKey?: string;
  sourceSnapshotId?: string;
  sourceSnapshotContentHash?: string;
  artifactFingerprints?: readonly string[];
  reason?: string;
  expectedContentHash?: string;
}): ProviderSnapshotStatus {
  let freshness: FreshnessState = input.freshness ?? 'unknown';
  let availability = input.availability;

  if (
    availability === 'AVAILABLE_CURRENT' &&
    input.expectedContentHash &&
    input.sourceSnapshotContentHash &&
    input.sourceSnapshotContentHash !== input.expectedContentHash
  ) {
    availability = 'AVAILABLE_STALE';
    freshness = 'stale';
  }

  return {
    availability,
    freshness:
      availability === 'AVAILABLE_STALE'
        ? 'stale'
        : availability === 'AVAILABLE_CURRENT'
          ? freshness === 'unknown'
            ? 'current'
            : freshness
          : freshness,
    cacheKey: input.cacheKey,
    sourceSnapshotId: input.sourceSnapshotId,
    sourceSnapshotContentHash: input.sourceSnapshotContentHash,
    artifactFingerprints: input.artifactFingerprints ?? [],
    reason: input.reason,
  };
}

export function loadSarifSnapshotStatus(
  projectRoot: string,
  projectId: string,
  expectedContentHash?: string,
): ProviderSnapshotStatus {
  const loaded = loadSarifImportSnapshot(projectRoot, {
    expectedProjectId: projectId,
    expectedSourceSnapshotContentHash: expectedContentHash,
  });
  return snapshotStatusFromLoad({
    availability: loaded.availability,
    freshness: loaded.snapshot?.freshness,
    cacheKey: loaded.snapshot?.cacheKey,
    sourceSnapshotId: loaded.snapshot?.sourceSnapshotId,
    sourceSnapshotContentHash: loaded.snapshot?.sourceSnapshotContentHash,
    artifactFingerprints: loaded.snapshot?.artifactHashes.map((a) => a.sha256) ?? [],
    reason: loaded.reason,
    expectedContentHash,
  });
}

export function loadCsnSnapshotStatus(
  projectRoot: string,
  projectId: string,
  expectedContentHash?: string,
): ProviderSnapshotStatus {
  const loaded = loadCsnImportSnapshot(projectRoot, {
    expectedProjectId: projectId,
    expectedSourceSnapshotContentHash: expectedContentHash,
  });
  return snapshotStatusFromLoad({
    availability: loaded.availability,
    freshness: loaded.snapshot?.freshness,
    cacheKey: loaded.snapshot?.cacheKey,
    sourceSnapshotId: loaded.snapshot?.sourceSnapshotId,
    sourceSnapshotContentHash: loaded.snapshot?.sourceSnapshotContentHash,
    artifactFingerprints: loaded.snapshot?.artifactHashes.map((a) => a.sha256) ?? [],
    reason: loaded.reason,
    expectedContentHash,
  });
}

export function loadODataSnapshotStatus(
  projectRoot: string,
  projectId: string,
  expectedContentHash?: string,
): ProviderSnapshotStatus {
  const multi = loadODataArtifactInventory(projectRoot, {
    expectedProjectId: projectId,
    expectedSourceSnapshotContentHash: expectedContentHash,
  });
  if (multi.inventory || multi.snapshots.length > 0) {
    return snapshotStatusFromLoad({
      availability: multi.availability,
      freshness: multi.inventory?.aggregateFreshness,
      cacheKey: multi.inventory?.inventoryCacheKey ?? multi.snapshots[0]?.cacheKey,
      sourceSnapshotId: multi.inventory?.sourceSnapshotId ?? multi.snapshots[0]?.sourceSnapshotId,
      sourceSnapshotContentHash:
        multi.inventory?.sourceSnapshotContentHash ??
        multi.snapshots[0]?.sourceSnapshotContentHash,
      artifactFingerprints: (multi.inventory?.entries ?? [])
        .filter((e) => e.state === 'current' || e.state === 'stale')
        .map((e) => e.contentFingerprint),
      reason: multi.reason,
      expectedContentHash,
    });
  }
  const loaded = loadODataImportSnapshot(projectRoot, {
    expectedProjectId: projectId,
    expectedSourceSnapshotContentHash: expectedContentHash,
  });
  return snapshotStatusFromLoad({
    availability: loaded.availability,
    freshness: loaded.snapshot?.freshness,
    cacheKey: loaded.snapshot?.cacheKey,
    sourceSnapshotId: loaded.snapshot?.sourceSnapshotId,
    sourceSnapshotContentHash: loaded.snapshot?.sourceSnapshotContentHash,
    artifactFingerprints: loaded.snapshot?.artifactHashes.map((a) => a.sha256) ?? [],
    reason: loaded.reason,
    expectedContentHash,
  });
}

/**
 * When a discovered/configured candidate fingerprint diverges from the persisted
 * snapshot fingerprints, mark the provider snapshot stale.
 * Content identity — not mtime — drives invalidation.
 */
export function applyCandidateFingerprintDrift(
  snapshot: ProviderSnapshotStatus,
  candidates: readonly ArtifactCandidate[],
  providerId: string,
): ProviderSnapshotStatus {
  if (
    snapshot.availability !== 'AVAILABLE_CURRENT' &&
    snapshot.availability !== 'AVAILABLE_STALE'
  ) {
    return snapshot;
  }

  const usable = candidates.filter(
    (c) =>
      c.providerId === providerId &&
      c.detectionConfidence !== 'rejected' &&
      typeof c.contentFingerprint === 'string',
  );
  if (usable.length === 0) return snapshot;

  const snapFp = new Set(snapshot.artifactFingerprints);
  if (snapFp.size === 0) return snapshot;

  const drifted = usable.some((c) => !snapFp.has(c.contentFingerprint!));
  if (!drifted) return snapshot;

  return {
    ...snapshot,
    availability: 'AVAILABLE_STALE',
    freshness: 'stale',
    reason:
      snapshot.reason ??
      `Artifact content fingerprint drifted for ${providerId}`,
  };
}

export function loadCorrelationSnapshotStatus(
  projectRoot: string,
  projectId: string,
): {
  availability: ArtifactAvailability;
  freshness: FreshnessState;
  cacheKey?: string;
  inputFingerprints: readonly string[];
  reason?: string;
  providerRefs: readonly {
    providerId: string;
    freshness: FreshnessState;
    availability: ArtifactAvailability;
    artifactFingerprints: readonly string[];
    cacheKey?: string;
  }[];
} {
  const loaded = loadCorrelationSnapshot(projectRoot, { expectedProjectId: projectId });
  const refs = loaded.snapshot?.participatingProviders ?? [];
  return {
    availability: loaded.availability,
    freshness: loaded.snapshot?.freshness ?? 'unknown',
    cacheKey: loaded.snapshot?.cacheKey,
    inputFingerprints: refs.flatMap((r) => r.artifactFingerprints),
    reason: loaded.reason,
    providerRefs: refs.map((r) => ({
      providerId: r.providerId,
      freshness: r.freshness,
      availability: r.availability,
      artifactFingerprints: r.artifactFingerprints,
      cacheKey: r.cacheKey,
    })),
  };
}

/**
 * Connect provider lifecycle state to F14.4 correlation freshness.
 * Does not recompute or publish correlations during discovery.
 */
export function assessCorrelationFreshness(input: {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly sarif: ProviderSnapshotStatus;
  readonly csn: ProviderSnapshotStatus;
  readonly odata?: ProviderSnapshotStatus;
  readonly candidates: readonly ArtifactCandidate[];
}): CorrelationFreshnessStatus {
  const corr = loadCorrelationSnapshotStatus(input.projectRoot, input.projectId);
  const invalidatedBy: string[] = [];

  if (corr.availability === 'MISSING') {
    return {
      availability: 'MISSING',
      freshness: 'unknown',
      inputFingerprints: [],
      recomputationRequired: input.csn.availability === 'AVAILABLE_CURRENT',
      reason: 'Correlation snapshot missing',
      invalidatedBy,
    };
  }

  if (corr.availability === 'CORRUPT') {
    return {
      availability: 'CORRUPT',
      freshness: 'unknown',
      inputFingerprints: corr.inputFingerprints,
      recomputationRequired: true,
      reason: corr.reason ?? 'Correlation snapshot corrupt',
      invalidatedBy: ['correlation-corrupt'],
    };
  }

  if (corr.availability === 'INCOMPATIBLE') {
    return {
      availability: 'INCOMPATIBLE',
      freshness: 'unknown',
      inputFingerprints: corr.inputFingerprints,
      recomputationRequired: true,
      reason: corr.reason ?? 'Correlation snapshot incompatible',
      invalidatedBy: ['correlation-incompatible'],
    };
  }

  if (
    input.csn.availability === 'MISSING' ||
    input.csn.availability === 'CORRUPT' ||
    input.csn.availability === 'INCOMPATIBLE'
  ) {
    invalidatedBy.push(`csn:${input.csn.availability.toLowerCase()}`);
  }
  if (
    input.sarif.availability === 'CORRUPT' ||
    input.sarif.availability === 'INCOMPATIBLE'
  ) {
    invalidatedBy.push(`sarif:${input.sarif.availability.toLowerCase()}`);
  }
  if (
    input.odata &&
    (input.odata.availability === 'CORRUPT' ||
      input.odata.availability === 'INCOMPATIBLE')
  ) {
    invalidatedBy.push(`odata:${input.odata.availability.toLowerCase()}`);
  }

  // Fingerprint drift: compare persisted correlation input fingerprints vs current provider snapshots.
  const csnFp = new Set(input.csn.artifactFingerprints);
  const sarifFp = new Set(input.sarif.artifactFingerprints);
  const odataFp = new Set(input.odata?.artifactFingerprints ?? []);
  for (const ref of corr.providerRefs) {
    if (ref.providerId === 'sap-csn' || ref.providerId === 'csn') {
      for (const fp of ref.artifactFingerprints) {
        if (csnFp.size > 0 && !csnFp.has(fp)) {
          invalidatedBy.push('csn-fingerprint-changed');
        }
      }
      if (input.csn.cacheKey && ref.cacheKey && input.csn.cacheKey !== ref.cacheKey) {
        invalidatedBy.push('csn-cacheKey-changed');
      }
      if (input.csn.freshness === 'stale' || input.csn.availability === 'AVAILABLE_STALE') {
        invalidatedBy.push('csn-stale');
      }
    }
    if (ref.providerId === 'sarif') {
      for (const fp of ref.artifactFingerprints) {
        if (sarifFp.size > 0 && !sarifFp.has(fp)) {
          invalidatedBy.push('sarif-fingerprint-changed');
        }
      }
      if (input.sarif.cacheKey && ref.cacheKey && input.sarif.cacheKey !== ref.cacheKey) {
        invalidatedBy.push('sarif-cacheKey-changed');
      }
      if (input.sarif.freshness === 'stale' || input.sarif.availability === 'AVAILABLE_STALE') {
        invalidatedBy.push('sarif-stale');
      }
    }
    if (ref.providerId === 'sap-odata') {
      for (const fp of ref.artifactFingerprints) {
        if (odataFp.size > 0 && !odataFp.has(fp)) {
          invalidatedBy.push('odata-fingerprint-changed');
        }
      }
      if (input.odata?.cacheKey && ref.cacheKey && input.odata.cacheKey !== ref.cacheKey) {
        invalidatedBy.push('odata-cacheKey-changed');
      }
      if (
        input.odata &&
        (input.odata.freshness === 'stale' || input.odata.availability === 'AVAILABLE_STALE')
      ) {
        invalidatedBy.push('odata-stale');
      }
    }
  }

  // Also compare discovered candidate fingerprints for configured/discovered artifacts
  // against snapshot fingerprints when snapshots claim current.
  for (const cand of input.candidates) {
    if (!cand.contentFingerprint) continue;
    if (cand.providerId === 'sap-csn' && csnFp.size > 0 && !csnFp.has(cand.contentFingerprint)) {
      if (!invalidatedBy.includes('csn-fingerprint-changed')) {
        invalidatedBy.push('csn-fingerprint-changed');
      }
    }
    if (cand.providerId === 'sarif' && sarifFp.size > 0 && !sarifFp.has(cand.contentFingerprint)) {
      if (!invalidatedBy.includes('sarif-fingerprint-changed')) {
        invalidatedBy.push('sarif-fingerprint-changed');
      }
    }
    if (cand.providerId === 'sap-odata' && odataFp.size > 0 && !odataFp.has(cand.contentFingerprint)) {
      if (!invalidatedBy.includes('odata-fingerprint-changed')) {
        invalidatedBy.push('odata-fingerprint-changed');
      }
    }
  }

  const uniqueInvalidations = [...new Set(invalidatedBy)];
  if (uniqueInvalidations.length > 0) {
    return {
      availability: 'AVAILABLE_STALE',
      freshness: 'stale',
      cacheKey: corr.cacheKey,
      inputFingerprints: corr.inputFingerprints,
      recomputationRequired: true,
      reason: `Correlation stale: ${uniqueInvalidations.join(', ')}`,
      invalidatedBy: uniqueInvalidations,
    };
  }

  if (corr.freshness === 'stale') {
    return {
      availability: 'AVAILABLE_STALE',
      freshness: 'stale',
      cacheKey: corr.cacheKey,
      inputFingerprints: corr.inputFingerprints,
      recomputationRequired: true,
      reason: 'Persisted correlation freshness is stale',
      invalidatedBy: ['correlation-marked-stale'],
    };
  }

  return {
    availability: corr.availability === 'AVAILABLE_CURRENT' ? 'AVAILABLE_CURRENT' : corr.availability,
    freshness: corr.freshness === 'current' ? 'current' : corr.freshness,
    cacheKey: corr.cacheKey,
    inputFingerprints: corr.inputFingerprints,
    recomputationRequired: false,
    reason: 'Compatible provider fingerprints match correlation inputs',
    invalidatedBy: [],
  };
}
