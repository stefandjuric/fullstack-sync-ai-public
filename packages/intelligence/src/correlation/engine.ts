import type { EvidenceReference } from '@fssync/docs';
import { cacheKey, configHash } from '../identity.js';
import { loadCsnImportSnapshot } from '../csn/persist.js';
import type { CsnImportSnapshot } from '../csn/types.js';
import { loadODataArtifactInventory, loadODataImportSnapshot } from '../odata/persist.js';
import type { ODataImportSnapshot } from '../odata/types.js';
import { loadSarifImportSnapshot } from '../persist.js';
import type {
  AnalysisCompleteness,
  FreshnessState,
  ProviderDiagnostic,
  SarifImportSnapshot,
} from '../types.js';
import { emitFioriHooks, matchCsnDocumentation, matchCsnTestSubjects } from './match-csn-docs-tests.js';
import { matchCsnHandlers } from './match-csn-handlers.js';
import { matchCsnOData } from './match-csn-odata.js';
import { matchCsnOpenApi } from './match-csn-openapi.js';
import { matchCsnSarif } from './match-csn-sarif.js';
import type {
  CorrelateProvidersRequest,
  CorrelationLimits,
  CorrelationRecord,
  CorrelationSnapshot,
  CorrelationStatistics,
  ProviderSnapshotRef,
} from './types.js';
import {
  CORRELATION_PROVIDER_ID,
  CORRELATION_PROVIDER_VERSION,
  CORRELATION_SCHEMA_VERSION,
  DEFAULT_CORRELATION_LIMITS,
} from './types.js';

function mergeLimits(overrides?: Partial<CorrelationLimits>): CorrelationLimits {
  return { ...DEFAULT_CORRELATION_LIMITS, ...overrides };
}

function estimateInputBytes(request: CorrelateProvidersRequest): number {
  try {
    return Buffer.byteLength(
      JSON.stringify({
        openApiOperations: request.openApiOperations,
        handlerCandidates: request.handlerCandidates,
        documentationTargets: request.documentationTargets,
        testSubjects: request.testSubjects,
      }),
      'utf8',
    );
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function stats(records: readonly CorrelationRecord[]): CorrelationStatistics {
  const byRelationshipType: Record<string, number> = {};
  let exact = 0;
  let inferred = 0;
  let ambiguous = 0;
  let unresolved = 0;
  for (const r of records) {
    byRelationshipType[r.relationshipType] = (byRelationshipType[r.relationshipType] ?? 0) + 1;
    if (r.resolution === 'exact') exact += 1;
    else if (r.resolution === 'inferred') inferred += 1;
    else if (r.resolution === 'ambiguous') ambiguous += 1;
    else unresolved += 1;
  }
  return {
    total: records.length,
    exact,
    inferred,
    ambiguous,
    unresolved,
    byRelationshipType,
  };
}

function providerRef(
  providerId: string,
  availability: ProviderSnapshotRef['availability'],
  snap?: { cacheKey?: string; sourceSnapshotId?: string; sourceSnapshotContentHash?: string; freshness?: FreshnessState; artifactHashes?: readonly { sha256: string }[] },
): ProviderSnapshotRef {
  return {
    providerId,
    availability,
    cacheKey: snap?.cacheKey,
    sourceSnapshotId: snap?.sourceSnapshotId,
    sourceSnapshotContentHash: snap?.sourceSnapshotContentHash,
    freshness: snap?.freshness ?? 'unknown',
    artifactFingerprints: snap?.artifactHashes?.map((a) => a.sha256) ?? [],
  };
}

/**
 * Bounded cross-provider correlation over persisted SARIF + CSN and optional read-only inputs.
 * Does not mutate the dependency graph, execute cds, or auto-approve documentation.
 */
export function correlateProviders(request: CorrelateProvidersRequest): CorrelationSnapshot {
  const limits = mergeLimits(request.limits);
  const diagnostics: ProviderDiagnostic[] = [];
  const unsupportedCapabilities: string[] = [];
  const loadPersisted = request.loadPersistedProviders !== false;

  if (estimateInputBytes(request) > limits.maxInputBytes) {
    return failedSnapshot(request, limits, [
      {
        code: 'correlation-oversized-input',
        severity: 'error',
        message: `Correlation input exceeds maxInputBytes ${limits.maxInputBytes}`,
        stage: 'validate',
      },
    ]);
  }

  if (request.expectedProjectId && request.expectedProjectId !== request.projectId) {
    return failedSnapshot(request, limits, [
      {
        code: 'correlation-project-mismatch',
        severity: 'error',
        message: `expectedProjectId ${request.expectedProjectId} != projectId ${request.projectId}`,
        stage: 'validate',
      },
    ]);
  }

  let csn: CsnImportSnapshot | null = request.csnSnapshot ?? null;
  let sarif: SarifImportSnapshot | null = request.sarifSnapshot ?? null;
  let odataSnapshots: ODataImportSnapshot[] = [
    ...(request.odataSnapshots ?? []),
    ...(request.odataSnapshot && !(request.odataSnapshots?.length)
      ? [request.odataSnapshot]
      : []),
  ];
  const participating: ProviderSnapshotRef[] = [];

  if (!csn && loadPersisted) {
    const loaded = loadCsnImportSnapshot(request.projectRoot, {
      expectedProjectId: request.projectId,
      expectedSourceSnapshotContentHash: request.expectedSourceSnapshotContentHash,
    });
    if (loaded.availability === 'CORRUPT' || loaded.availability === 'INCOMPATIBLE') {
      diagnostics.push({
        code: 'correlation-csn-unavailable',
        severity: 'error',
        message: loaded.reason ?? loaded.availability,
        stage: 'collect',
      });
      participating.push(providerRef('sap-csn', loaded.availability));
    } else if (loaded.availability === 'MISSING') {
      diagnostics.push({
        code: 'correlation-csn-missing',
        severity: 'warning',
        message: 'CSN provider snapshot missing',
        stage: 'collect',
      });
      participating.push(providerRef('sap-csn', 'MISSING'));
    } else {
      csn = loaded.snapshot;
      participating.push(
        providerRef('sap-csn', loaded.availability, csn ?? undefined),
      );
      if (loaded.availability === 'AVAILABLE_STALE' || csn?.freshness === 'stale') {
        diagnostics.push({
          code: 'correlation-csn-stale',
          severity: 'warning',
          message: 'CSN snapshot is stale; correlations must not be treated as current',
          stage: 'correlate',
        });
      }
    }
  } else if (csn) {
    if (csn.projectId !== request.projectId) {
      return failedSnapshot(request, limits, [
        {
          code: 'correlation-cross-project-rejected',
          severity: 'error',
          message: `CSN projectId ${csn.projectId} != request projectId ${request.projectId}`,
          stage: 'validate',
        },
      ]);
    }
    participating.push(
      providerRef(
        'sap-csn',
        csn.freshness === 'stale' ? 'AVAILABLE_STALE' : 'AVAILABLE_CURRENT',
        csn,
      ),
    );
  } else {
    participating.push(providerRef('sap-csn', 'MISSING'));
    diagnostics.push({
      code: 'correlation-csn-missing',
      severity: 'warning',
      message: 'No CSN snapshot provided',
      stage: 'collect',
    });
  }

  if (!sarif && loadPersisted) {
    const loaded = loadSarifImportSnapshot(request.projectRoot, {
      expectedProjectId: request.projectId,
      expectedSourceSnapshotContentHash: request.expectedSourceSnapshotContentHash,
    });
    if (loaded.availability === 'CORRUPT' || loaded.availability === 'INCOMPATIBLE') {
      diagnostics.push({
        code: 'correlation-sarif-unavailable',
        severity: 'error',
        message: loaded.reason ?? loaded.availability,
        stage: 'collect',
      });
      participating.push(providerRef('sarif', loaded.availability));
    } else if (loaded.availability === 'MISSING') {
      diagnostics.push({
        code: 'correlation-sarif-missing',
        severity: 'info',
        message: 'SARIF provider snapshot missing',
        stage: 'collect',
      });
      participating.push(providerRef('sarif', 'MISSING'));
    } else {
      sarif = loaded.snapshot;
      participating.push(
        providerRef('sarif', loaded.availability, sarif ?? undefined),
      );
      if (loaded.availability === 'AVAILABLE_STALE' || sarif?.freshness === 'stale') {
        diagnostics.push({
          code: 'correlation-sarif-stale',
          severity: 'warning',
          message: 'SARIF snapshot is stale; correlations must not be treated as current',
          stage: 'correlate',
        });
      }
    }
  } else if (sarif) {
    if (sarif.projectId !== request.projectId) {
      return failedSnapshot(request, limits, [
        {
          code: 'correlation-cross-project-rejected',
          severity: 'error',
          message: `SARIF projectId ${sarif.projectId} != request projectId ${request.projectId}`,
          stage: 'validate',
        },
      ]);
    }
    participating.push(
      providerRef(
        'sarif',
        sarif.freshness === 'stale' ? 'AVAILABLE_STALE' : 'AVAILABLE_CURRENT',
        sarif,
      ),
    );
  } else {
    participating.push(providerRef('sarif', 'MISSING'));
  }

  if (odataSnapshots.length === 0 && loadPersisted) {
    const loaded = loadODataArtifactInventory(request.projectRoot, {
      expectedProjectId: request.projectId,
      expectedSourceSnapshotContentHash: request.expectedSourceSnapshotContentHash,
    });
    if (loaded.availability === 'CORRUPT' || loaded.availability === 'INCOMPATIBLE') {
      diagnostics.push({
        code: 'correlation-odata-unavailable',
        severity: 'error',
        message: loaded.reason ?? loaded.availability,
        stage: 'collect',
      });
      participating.push(providerRef('sap-odata', loaded.availability));
    } else if (loaded.availability === 'MISSING' || loaded.snapshots.length === 0) {
      // Fallback to legacy single loader for environments without inventory.
      const legacy = loadODataImportSnapshot(request.projectRoot, {
        expectedProjectId: request.projectId,
        expectedSourceSnapshotContentHash: request.expectedSourceSnapshotContentHash,
      });
      if (legacy.snapshot) {
        odataSnapshots.push(legacy.snapshot);
        participating.push(
          providerRef('sap-odata', legacy.availability, legacy.snapshot),
        );
      } else {
        diagnostics.push({
          code: 'correlation-odata-missing',
          severity: 'info',
          message: 'OData provider snapshot missing',
          stage: 'collect',
        });
        participating.push(providerRef('sap-odata', 'MISSING'));
      }
    } else {
      odataSnapshots.push(...loaded.snapshots);
      const representative = loaded.snapshots[0];
      participating.push(
        providerRef('sap-odata', loaded.availability, {
          cacheKey: loaded.inventory?.inventoryCacheKey ?? representative?.cacheKey,
          sourceSnapshotId: representative?.sourceSnapshotId,
          sourceSnapshotContentHash: representative?.sourceSnapshotContentHash,
          freshness: loaded.inventory?.aggregateFreshness ?? representative?.freshness,
          artifactHashes: loaded.snapshots.flatMap((s) => [...s.artifactHashes]),
        }),
      );
      if (loaded.availability === 'AVAILABLE_STALE') {
        diagnostics.push({
          code: 'correlation-odata-stale',
          severity: 'warning',
          message: 'One or more OData artifact snapshots are stale; correlations must not be treated as current',
          stage: 'correlate',
        });
      }
      if (loaded.snapshots.length > 1) {
        diagnostics.push({
          code: 'correlation-odata-multi-artifact',
          severity: 'info',
          message: `Correlating against ${loaded.snapshots.length} OData artifact snapshots`,
          stage: 'correlate',
        });
      }
    }
  } else if (odataSnapshots.length > 0) {
    for (const odata of odataSnapshots) {
      if (odata.projectId !== request.projectId) {
        return failedSnapshot(request, limits, [
          {
            code: 'correlation-cross-project-rejected',
            severity: 'error',
            message: `OData projectId ${odata.projectId} != request projectId ${request.projectId}`,
            stage: 'validate',
          },
        ]);
      }
    }
    const first = odataSnapshots[0]!;
    participating.push(
      providerRef(
        'sap-odata',
        odataSnapshots.some((s) => s.freshness === 'stale')
          ? 'AVAILABLE_STALE'
          : 'AVAILABLE_CURRENT',
        {
          cacheKey: first.cacheKey,
          sourceSnapshotId: first.sourceSnapshotId,
          sourceSnapshotContentHash: first.sourceSnapshotContentHash,
          freshness: odataSnapshots.some((s) => s.freshness === 'stale')
            ? 'stale'
            : first.freshness,
          artifactHashes: odataSnapshots.flatMap((s) => [...s.artifactHashes]),
        },
      ),
    );
  } else {
    participating.push(providerRef('sap-odata', 'MISSING'));
  }

  const records: CorrelationRecord[] = [];

  if (!csn) {
    unsupportedCapabilities.push(
      'csn-openapi-operation',
      'csn-sarif-finding',
      'csn-handler-candidate',
      'csn-documentation-proposal',
      'csn-test-subject-proposal',
      'csn-fiori-annotation-hook',
      'csn-odata-entity-set',
      'csn-odata-entity-type',
      'csn-odata-operation',
      'csn-odata-navigation',
    );
    return assemble(request, limits, participating, records, diagnostics, unsupportedCapabilities, 'failed');
  }

  if (sarif) {
    const m = matchCsnSarif(request.projectId, csn, sarif, limits);
    records.push(...m.records);
    diagnostics.push(...m.diagnostics);
  } else {
    unsupportedCapabilities.push('csn-sarif-finding');
  }

  if (request.openApiOperations && request.openApiOperations.length > 0) {
    const m = matchCsnOpenApi(request.projectId, csn, request.openApiOperations, limits);
    records.push(...m.records);
    diagnostics.push(...m.diagnostics);
  } else {
    unsupportedCapabilities.push('csn-openapi-operation');
    diagnostics.push({
      code: 'correlation-openapi-absent',
      severity: 'info',
      message: 'OpenAPI operations not supplied; pair unavailable for this run',
      stage: 'correlate',
    });
  }

  if (request.handlerCandidates && request.handlerCandidates.length > 0) {
    const m = matchCsnHandlers(request.projectId, csn, request.handlerCandidates, limits);
    records.push(...m.records);
    diagnostics.push(...m.diagnostics);
  } else {
    unsupportedCapabilities.push('csn-handler-candidate');
  }

  if (request.documentationTargets && request.documentationTargets.length > 0) {
    const m = matchCsnDocumentation(request.projectId, csn, request.documentationTargets, limits);
    records.push(...m.records);
    diagnostics.push(...m.diagnostics);
  } else {
    unsupportedCapabilities.push('csn-documentation-proposal');
  }

  if (request.testSubjects && request.testSubjects.length > 0) {
    const m = matchCsnTestSubjects(request.projectId, csn, request.testSubjects, limits);
    records.push(...m.records);
    diagnostics.push(...m.diagnostics);
  } else {
    unsupportedCapabilities.push('csn-test-subject-proposal');
  }

  if (odataSnapshots.length > 0) {
    for (const odata of odataSnapshots) {
      const m = matchCsnOData(request.projectId, csn, odata, limits);
      records.push(...m.records);
      diagnostics.push(...m.diagnostics);
    }
  } else {
    unsupportedCapabilities.push(
      'csn-odata-entity-set',
      'csn-odata-entity-type',
      'csn-odata-operation',
      'csn-odata-navigation',
    );
  }

  const fiori = emitFioriHooks(request.projectId, csn);
  records.push(...fiori.records);
  // Fiori importer absent — hooks recorded but capability remains hook-only
  unsupportedCapabilities.push('sap-fiori-importer');

  records.sort((a, b) => a.id.localeCompare(b.id));
  const truncated = records.slice(0, limits.maxCorrelations);
  if (records.length > limits.maxCorrelations) {
    diagnostics.push({
      code: 'correlation-truncated',
      severity: 'warning',
      message: `Correlations truncated to ${limits.maxCorrelations}`,
      stage: 'correlate',
    });
  }

  let completeness: AnalysisCompleteness = 'complete';
  if (unsupportedCapabilities.length > 0 || diagnostics.some((d) => d.severity === 'warning')) {
    completeness = 'partial';
  }
  if (diagnostics.some((d) => d.severity === 'error' && d.code.includes('unavailable'))) {
    completeness = 'partial';
  }

  return assemble(
    request,
    limits,
    participating,
    truncated,
    diagnostics,
    [...new Set(unsupportedCapabilities)].sort(),
    completeness,
    fiori.hooks,
  );
}

function assemble(
  request: CorrelateProvidersRequest,
  limits: CorrelationLimits,
  participating: readonly ProviderSnapshotRef[],
  records: readonly CorrelationRecord[],
  diagnostics: readonly ProviderDiagnostic[],
  unsupportedCapabilities: readonly string[],
  completeness: AnalysisCompleteness,
  fioriHooks: readonly string[] = [],
): CorrelationSnapshot {
  const engineConfigHash = configHash({
    schema: CORRELATION_SCHEMA_VERSION,
    version: CORRELATION_PROVIDER_VERSION,
    limits,
    pairs: [
      'csn-sarif',
      'csn-openapi',
      'csn-handler',
      'csn-docs',
      'csn-test',
      'csn-odata',
      'fiori-hooks',
    ],
  });
  const fingerprints = participating.flatMap((p) => p.artifactFingerprints);
  const providerCacheKeys = participating.map((p) => p.cacheKey ?? '').sort();
  const key = cacheKey({
    providerVersion: CORRELATION_PROVIDER_VERSION,
    schemaVersion: CORRELATION_SCHEMA_VERSION,
    configHash: engineConfigHash,
    artifactHashes: [...fingerprints, ...providerCacheKeys],
    sourceSnapshotHash: request.expectedSourceSnapshotContentHash,
  });

  const stale = participating.some(
    (p) => p.freshness === 'stale' || p.availability === 'AVAILABLE_STALE',
  );
  const freshness: FreshnessState = stale
    ? 'stale'
    : participating.every((p) => p.availability === 'MISSING')
      ? 'unknown'
      : 'current';

  const evidence: EvidenceReference[] = [
    {
      id: `ev:corr:${key.slice(0, 16)}`,
      kind: 'symbol',
      directness: 'indirect',
      confidence: 'low',
      freshness: freshness === 'current' ? 'current' : freshness === 'stale' ? 'stale' : 'unknown',
      sourceSnapshotId: request.expectedSourceSnapshotContentHash ?? request.projectId,
      note: 'Cross-provider correlation; imported-tool-claim / inferred proposals only.',
      untrustedSourceData: true,
    },
  ];

  return {
    schemaVersion: CORRELATION_SCHEMA_VERSION,
    providerId: CORRELATION_PROVIDER_ID,
    providerVersion: CORRELATION_PROVIDER_VERSION,
    projectId: request.projectId,
    correlatedAt: request.nowIso ?? new Date().toISOString(),
    engineConfigHash,
    cacheKey: key,
    completeness,
    freshness,
    participatingProviders: participating,
    correlations: records,
    diagnostics: [...diagnostics].sort((a, b) => a.code.localeCompare(b.code) || a.message.localeCompare(b.message)),
    statistics: stats(records),
    fioriHooks,
    unsupportedCapabilities,
    claimClass: 'imported-tool-claim',
    evidence,
  };
}

function failedSnapshot(
  request: CorrelateProvidersRequest,
  limits: CorrelationLimits,
  diagnostics: ProviderDiagnostic[],
): CorrelationSnapshot {
  return assemble(request, limits, [], [], diagnostics, ['correlation-failed'], 'failed');
}

export function correlateProvidersDeterministic(
  request: CorrelateProvidersRequest,
  nowIso: string,
): CorrelationSnapshot {
  return correlateProviders({ ...request, nowIso });
}
