import { cacheKey, configHash } from '../identity.js';
import type { ProviderDiagnostic } from '../types.js';
import { discoverProviderArtifacts } from './discover.js';
import {
  applyCandidateFingerprintDrift,
  assessCorrelationFreshness,
  loadCorrelationSnapshotStatus,
  loadCsnSnapshotStatus,
  loadODataSnapshotStatus,
  loadSarifSnapshotStatus,
} from './freshness.js';
import { buildProviderLifecyclePlan } from './plan.js';
import { buildProviderReadinessRecords } from './readiness.js';
import type {
  AssessProviderLifecycleRequest,
  LifecycleProviderId,
  ProviderLifecycleStatus,
  ProviderSnapshotStatus,
} from './types.js';
import {
  LIFECYCLE_ARTIFACT_ID,
  LIFECYCLE_ARTIFACT_VERSION,
  LIFECYCLE_SCHEMA_VERSION,
} from './types.js';

function emptySnapshot(reason: string): ProviderSnapshotStatus {
  return {
    availability: 'MISSING',
    freshness: 'unknown',
    artifactFingerprints: [],
    reason,
  };
}

function correlationAsProviderSnapshot(
  projectRoot: string,
  projectId: string,
): ProviderSnapshotStatus {
  const corr = loadCorrelationSnapshotStatus(projectRoot, projectId);
  return {
    availability: corr.availability,
    freshness: corr.freshness,
    cacheKey: corr.cacheKey,
    artifactFingerprints: corr.inputFingerprints,
    reason: corr.reason,
  };
}

/**
 * Unified provider discovery + readiness + lifecycle plan + correlation freshness.
 * Passive only: never executes scanners, cds, network, or auto-imports.
 */
export function assessProviderLifecycle(
  request: AssessProviderLifecycleRequest,
): ProviderLifecycleStatus {
  const discoveredAt = request.nowIso ?? new Date().toISOString();
  const discovery = discoverProviderArtifacts({
    projectRoot: request.projectRoot,
    config: request.config,
    enableAutomaticDiscovery: request.enableAutomaticDiscovery,
  });

  const sarifRaw = loadSarifSnapshotStatus(
    request.projectRoot,
    request.projectId,
    request.sourceSnapshotContentHash,
  );
  const csnRaw = loadCsnSnapshotStatus(
    request.projectRoot,
    request.projectId,
    request.sourceSnapshotContentHash,
  );
  const odataRaw = loadODataSnapshotStatus(
    request.projectRoot,
    request.projectId,
    request.sourceSnapshotContentHash,
  );
  const correlationSnap = correlationAsProviderSnapshot(
    request.projectRoot,
    request.projectId,
  );

  const sarif = applyCandidateFingerprintDrift(sarifRaw, discovery.candidates, 'sarif');
  const csn = applyCandidateFingerprintDrift(csnRaw, discovery.candidates, 'sap-csn');
  const odata = applyCandidateFingerprintDrift(odataRaw, discovery.candidates, 'sap-odata');

  const snapshots: Partial<Record<LifecycleProviderId, ProviderSnapshotStatus>> = {
    sarif,
    'sap-csn': csn,
    'cross-provider-correlation': correlationSnap,
    'sap-odata': odata,
    'openapi-cap': emptySnapshot('CAP OpenAPI discovery-only — reuse existing OpenAPI stack'),
    'sap-fiori': emptySnapshot('Fiori remains hook-only'),
  };

  const providers = buildProviderReadinessRecords({
    config: request.config,
    candidates: discovery.candidates,
    snapshots,
  });

  const correlation = assessCorrelationFreshness({
    projectRoot: request.projectRoot,
    projectId: request.projectId,
    sarif,
    csn,
    odata,
    candidates: discovery.candidates,
  });

  const plan = buildProviderLifecyclePlan({
    providers,
    candidates: discovery.candidates,
    correlation,
    diagnostics: discovery.diagnostics,
  });

  const diagnostics: ProviderDiagnostic[] = [
    ...discovery.diagnostics,
    {
      code: 'LIFECYCLE_PASSIVE',
      severity: 'info',
      message:
        'Provider lifecycle assessment is passive — no scanner, cds, network, or automatic import executed.',
      stage: 'plan',
    },
  ];

  if (discovery.stats.truncatedByDepth) {
    diagnostics.push({
      code: 'DISCOVERY_DEPTH_LIMIT',
      severity: 'warning',
      message: 'Discovery truncated by maxDepth.',
      stage: 'discover',
    });
  }
  if (discovery.stats.truncatedByPathBudget) {
    diagnostics.push({
      code: 'DISCOVERY_PATH_BUDGET',
      severity: 'warning',
      message: 'Discovery truncated by examined-path or aggregate-byte budget.',
      stage: 'discover',
    });
  }
  if (discovery.stats.truncatedByCandidateBudget) {
    diagnostics.push({
      code: 'DISCOVERY_CANDIDATE_BUDGET',
      severity: 'warning',
      message: 'Discovery truncated by maxCandidates.',
      stage: 'discover',
    });
  }

  const cfgHash = configHash({
    config: request.config ?? null,
    enableAutomaticDiscovery: request.enableAutomaticDiscovery !== false,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash ?? null,
  });

  const artifactHashes = discovery.candidates
    .map((c) => c.contentFingerprint)
    .filter((v): v is string => typeof v === 'string');

  const statusCacheKey = cacheKey({
    providerVersion: LIFECYCLE_ARTIFACT_VERSION,
    schemaVersion: LIFECYCLE_SCHEMA_VERSION,
    configHash: cfgHash,
    artifactHashes: [
      ...artifactHashes,
      ...sarif.artifactFingerprints,
      ...csn.artifactFingerprints,
      correlation.cacheKey ?? '',
    ],
    sourceSnapshotHash: request.sourceSnapshotContentHash,
  });

  return {
    schemaVersion: LIFECYCLE_SCHEMA_VERSION,
    artifactId: LIFECYCLE_ARTIFACT_ID,
    artifactVersion: LIFECYCLE_ARTIFACT_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash,
    discoveredAt,
    providers,
    candidates: discovery.candidates,
    correlation,
    plan,
    discovery: discovery.stats,
    diagnostics,
    cacheKey: statusCacheKey,
    analysisCompleted: false,
  };
}

/** Deterministic variant with fixed timestamp for tests. */
export function assessProviderLifecycleDeterministic(
  request: AssessProviderLifecycleRequest & { readonly nowIso: string },
): ProviderLifecycleStatus {
  return assessProviderLifecycle(request);
}
