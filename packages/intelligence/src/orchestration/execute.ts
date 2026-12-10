import { cacheKey, configHash, sha256OfFileBytes } from '../identity.js';
import { correlateProviders } from '../correlation/engine.js';
import { persistCorrelationSnapshot } from '../correlation/persist.js';
import type { CorrelationSnapshot } from '../correlation/types.js';
import { importCsnArtifact } from '../csn/import-csn.js';
import { persistCsnImportSnapshot } from '../csn/persist.js';
import { assessProviderLifecycle } from '../lifecycle/engine.js';
import { persistProviderLifecycleStatus } from '../lifecycle/persist.js';
import type {
  LifecycleProviderId,
  ProviderLifecyclePlan,
  ProviderLifecycleStatus,
} from '../lifecycle/types.js';
import fs from 'node:fs';
import { importODataArtifact } from '../odata/import-odata.js';
import {
  deselectODataArtifactsNotIn,
  loadODataArtifactInventory,
  persistODataImportSnapshot,
} from '../odata/persist.js';
import { resolveContainedPath } from '../path-safety.js';
import { persistSarifImportSnapshot } from '../persist.js';
import { importSarifArtifact } from '../sarif/import-sarif.js';
import type { ProviderDiagnostic } from '../types.js';
import { isExecutablePassiveProvider } from './dependencies.js';
import { resolveODataArtifacts, resolveProviderArtifact } from './resolve-candidates.js';
import type {
  GenerationConsistency,
  IncrementalRefreshRequest,
  IncrementalRefreshResult,
  ProviderRefreshActionResult,
  RefreshAction,
  RefreshExecutionStatus,
  RefreshInvocationCounts,
} from './types.js';
import {
  ORCHESTRATION_ARTIFACT_ID,
  ORCHESTRATION_ARTIFACT_VERSION,
  ORCHESTRATION_SCHEMA_VERSION,
} from './types.js';

type MutableInvocations = {
  -readonly [K in keyof RefreshInvocationCounts]: RefreshInvocationCounts[K];
};

function emptyInvocations(): MutableInvocations {
  return {
    lifecycleAssessments: 0,
    sarifImports: 0,
    csnImports: 0,
    odataImports: 0,
    correlationRuns: 0,
    providerPersists: 0,
    correlationPersists: 0,
    lifecyclePersists: 0,
    fingerprintValidations: 0,
  };
}

function actionResult(input: {
  providerId: LifecycleProviderId | 'correlation';
  plannedAction: string;
  action: RefreshAction;
  status: RefreshExecutionStatus;
  reason: string;
  candidateId?: string;
  artifactPath?: string;
  previousCacheKey?: string;
  resultCacheKey?: string;
  completeness?: string;
  diagnostics?: readonly ProviderDiagnostic[];
}): ProviderRefreshActionResult {
  return {
    providerId: input.providerId,
    plannedAction: input.plannedAction,
    action: input.action,
    status: input.status,
    reason: input.reason,
    candidateId: input.candidateId,
    artifactPath: input.artifactPath,
    previousCacheKey: input.previousCacheKey,
    resultCacheKey: input.resultCacheKey,
    completeness: input.completeness,
    diagnostics: input.diagnostics ?? [],
  };
}

function providerRecord(
  status: ProviderLifecycleStatus,
  providerId: LifecycleProviderId,
) {
  return status.providers.find((p) => p.providerId === providerId);
}

function shouldForceReimport(
  request: IncrementalRefreshRequest,
  providerId: LifecycleProviderId,
): boolean {
  return request.forceReimport?.includes(providerId) === true;
}

function deriveGenerationConsistency(input: {
  dryRun: boolean;
  blocked: readonly string[];
  failedActions: readonly ProviderRefreshActionResult[];
  correlationRequired: boolean;
  correlationExecuted: boolean;
  correlationFailed: boolean;
  providerFailures: boolean;
}): GenerationConsistency {
  if (input.dryRun) {
    return input.blocked.length > 0 || input.providerFailures ? 'incomplete' : 'coherent';
  }
  if (input.providerFailures && input.correlationFailed) return 'failed';
  if (input.providerFailures) return 'partial';
  if (input.correlationRequired && input.correlationFailed) return 'incomplete';
  if (input.correlationRequired && !input.correlationExecuted) return 'incomplete';
  if (input.blocked.length > 0) return 'partial';
  return 'coherent';
}

function reuseOrNoChangeForProvider(
  status: ProviderLifecycleStatus,
  providerId: LifecycleProviderId,
  plan: ProviderLifecyclePlan,
  force: boolean,
): ProviderRefreshActionResult | null {
  if (force) return null;
  if (plan.requiredPassiveImports.includes(providerId)) return null;

  const record = providerRecord(status, providerId);
  if (!record) {
    return actionResult({
      providerId,
      plannedAction: 'none',
      action: 'skipped',
      status: 'skipped',
      reason: 'Provider not present in lifecycle status',
    });
  }

  if (record.implementationStatus === 'hook-only' || record.implementationStatus === 'discovery-only') {
    return actionResult({
      providerId,
      plannedAction: 'unsupported-work',
      action: 'unsupported',
      status: 'unsupported',
      reason: `Provider is ${record.implementationStatus} — orchestration does not execute it`,
    });
  }

  if (
    record.lifecycleState === 'snapshot-available-current' &&
    record.snapshotFreshness === 'current'
  ) {
    return actionResult({
      providerId,
      plannedAction: 'none',
      action: 'no-change',
      status: 'reused',
      reason: 'Snapshot current and fingerprints match — reuse without reimport',
      previousCacheKey: record.snapshot?.cacheKey,
      resultCacheKey: record.snapshot?.cacheKey,
    });
  }

  if (
    record.snapshotAvailability === 'AVAILABLE_CURRENT' ||
    record.snapshotAvailability === 'AVAILABLE_STALE'
  ) {
    // Stale but not in requiredPassiveImports (e.g. missing candidate) → blocked/skip
    if (record.lifecycleState === 'snapshot-available-stale') {
      return null;
    }
    return actionResult({
      providerId,
      plannedAction: 'none',
      action: 'reuse',
      status: 'reused',
      reason: `Retaining existing snapshot (${record.lifecycleState})`,
      previousCacheKey: record.snapshot?.cacheKey,
      resultCacheKey: record.snapshot?.cacheKey,
    });
  }

  return actionResult({
    providerId,
    plannedAction: 'none',
    action: 'skipped',
    status: 'skipped',
    reason: `No reimport required (${record.lifecycleState})`,
    previousCacheKey: record.snapshot?.cacheKey,
  });
}

/**
 * Explicit caller-requested incremental intelligence refresh.
 * Reuses the F14.5 lifecycle plan as the authoritative required-work projection.
 * Does not claim analyzer-level file-scoped incrementality.
 */
export function refreshIncrementalIntelligence(
  request: IncrementalRefreshRequest,
): IncrementalRefreshResult {
  const refreshedAt = request.nowIso ?? new Date().toISOString();
  const dryRun = request.dryRun === true;
  const persist = dryRun ? false : request.persist !== false;
  const persistLifecycle = persist && request.persistLifecycle !== false;
  const invocations = emptyInvocations();
  const diagnostics: ProviderDiagnostic[] = [];
  const actions: ProviderRefreshActionResult[] = [];
  const skippedWork: string[] = [];
  const blockedWork: string[] = [];
  const unsupportedWork: string[] = [];
  const participatingCacheKeys: Record<string, string> = {};

  diagnostics.push({
    code: 'ORCHESTRATION_EXPLICIT',
    severity: 'info',
    message:
      'Incremental intelligence refresh is explicit and caller-requested — no watchers or automatic import.',
    stage: 'plan',
  });
  diagnostics.push({
    code: 'ORCHESTRATION_NO_ANALYZER_INCREMENTAL',
    severity: 'info',
    message:
      'F14.6 orchestrates passive providers only — React/Roslyn remain project-scoped (F14-R7).',
    stage: 'plan',
  });

  const preLifecycle = assessProviderLifecycle({
    projectRoot: request.projectRoot,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash,
    config: request.config,
    enableAutomaticDiscovery: request.enableAutomaticDiscovery,
    nowIso: refreshedAt,
  });
  invocations.lifecycleAssessments += 1;
  // Fingerprint validation is inherent to lifecycle assessment (loads + compares).
  invocations.fingerprintValidations += 1;
  diagnostics.push(...preLifecycle.diagnostics);

  const plan = preLifecycle.plan;
  // Plans remain non-executing projections.
  if (plan.executed !== false) {
    diagnostics.push({
      code: 'ORCHESTRATION_PLAN_CONTRACT',
      severity: 'error',
      message: 'Lifecycle plan must remain executed:false',
      stage: 'plan',
    });
  }

  for (const item of plan.unsupportedWork) {
    unsupportedWork.push(item);
  }
  for (const item of plan.blockedOperations) {
    blockedWork.push(item);
  }

  const forceSet = new Set(request.forceReimport ?? []);
  const providersToReimport = new Set<LifecycleProviderId>([
    ...plan.requiredPassiveImports,
    ...forceSet,
  ]);

  // Passive providers: reuse / no-change / reimport / blocked
  for (const providerId of ['sarif', 'sap-csn', 'sap-odata'] as const) {
    if (!providersToReimport.has(providerId)) {
      const reused = reuseOrNoChangeForProvider(
        preLifecycle,
        providerId,
        plan,
        shouldForceReimport(request, providerId),
      );
      if (reused) {
        actions.push(reused);
        if (reused.resultCacheKey) {
          participatingCacheKeys[providerId] = reused.resultCacheKey;
        }
        if (reused.action === 'no-change' || reused.action === 'reuse') {
          skippedWork.push(`${providerId}:${reused.action}`);
        } else if (reused.action === 'unsupported') {
          unsupportedWork.push(`${providerId}:unsupported`);
        } else {
          skippedWork.push(`${providerId}:skipped`);
        }
        continue;
      }
    }

    const planned =
      plan.items.find((i) => i.providerId === providerId && i.action === 'passive-import')
        ?.action ?? (forceSet.has(providerId) ? 'passive-import(force)' : 'passive-import');

    const resolved = resolveProviderArtifact(providerId, preLifecycle.candidates, request);
    if ('error' in resolved) {
      actions.push(
        actionResult({
          providerId,
          plannedAction: String(planned),
          action: 'blocked',
          status: 'blocked',
          reason: resolved.error,
          diagnostics: [
            {
              code: 'ORCHESTRATION_CANDIDATE_UNRESOLVED',
              severity: 'error',
              message: resolved.error,
              stage: 'collect',
            },
          ],
        }),
      );
      blockedWork.push(`${providerId}:candidate-unresolved`);
      continue;
    }

    if (dryRun) {
      actions.push(
        actionResult({
          providerId,
          plannedAction: String(planned),
          action: 'reimport',
          status: 'pending',
          reason: 'dryRun — would reimport',
          candidateId: resolved.candidateId,
          artifactPath: resolved.path,
          previousCacheKey: providerRecord(preLifecycle, providerId)?.snapshot?.cacheKey,
        }),
      );
      continue;
    }

    const previousCacheKey = providerRecord(preLifecycle, providerId)?.snapshot?.cacheKey;
    let completeness = 'failed';
    let resultCacheKey: string | undefined;
    const stageDiagnostics: ProviderDiagnostic[] = [];
    let status: RefreshExecutionStatus = 'failed';
    let action: RefreshAction = 'reimport';
    let reason = 'Passive import executed';

    try {
      if (providerId === 'sarif') {
        invocations.sarifImports += 1;
        const snap = importSarifArtifact({
          projectRoot: request.projectRoot,
          projectId: request.projectId,
          artifactPaths: [resolved.path],
          sourceSnapshotId: request.sourceSnapshotId,
          sourceSnapshotContentHash: request.sourceSnapshotContentHash,
        });
        completeness = snap.completeness;
        resultCacheKey = snap.cacheKey;
        stageDiagnostics.push(...snap.diagnostics);
        if (snap.completeness !== 'failed' && persist) {
          persistSarifImportSnapshot(request.projectRoot, snap);
          invocations.providerPersists += 1;
          status = 'executed';
          participatingCacheKeys.sarif = snap.cacheKey;
        } else if (snap.completeness === 'failed') {
          status = 'failed';
          reason = 'SARIF import failed — previous-valid snapshot retained';
          action = 'blocked';
        } else {
          status = 'executed';
          participatingCacheKeys.sarif = snap.cacheKey;
        }
      } else if (providerId === 'sap-csn') {
        invocations.csnImports += 1;
        const snap = importCsnArtifact({
          projectRoot: request.projectRoot,
          projectId: request.projectId,
          artifactPath: resolved.path,
          sourceSnapshotId: request.sourceSnapshotId,
          sourceSnapshotContentHash: request.sourceSnapshotContentHash,
          nowIso: refreshedAt,
        });
        completeness = snap.completeness;
        resultCacheKey = snap.cacheKey;
        stageDiagnostics.push(...snap.diagnostics);
        if (snap.completeness !== 'failed' && persist) {
          persistCsnImportSnapshot(request.projectRoot, snap);
          invocations.providerPersists += 1;
          status = 'executed';
          participatingCacheKeys['sap-csn'] = snap.cacheKey;
        } else if (snap.completeness === 'failed') {
          status = 'failed';
          reason = 'CSN import failed — previous-valid snapshot retained';
          action = 'blocked';
        } else {
          status = 'executed';
          participatingCacheKeys['sap-csn'] = snap.cacheKey;
        }
      } else {
        const multi = resolveODataArtifacts(preLifecycle.candidates, request);
        if ('error' in multi) {
          status = 'blocked';
          action = 'blocked';
          reason = multi.error;
          stageDiagnostics.push({
            code: 'ORCHESTRATION_CANDIDATE_UNRESOLVED',
            severity: 'error',
            message: multi.error,
            stage: 'collect',
          });
        } else {
          const inventoryBefore = loadODataArtifactInventory(request.projectRoot, {
            expectedProjectId: request.projectId,
          });
          const priorByPath = new Map(
            (inventoryBefore.inventory?.entries ?? [])
              .filter((e) => e.state === 'current' || e.state === 'stale')
              .map((e) => [e.relativePath, e]),
          );
          let anyFailed = false;
          let anyImported = false;
          let lastCacheKey: string | undefined;
          const reused: string[] = [];
          const importedPaths: string[] = [];

          for (const artifactPath of multi.paths) {
            invocations.fingerprintValidations += 1;
            const contained = resolveContainedPath(request.projectRoot, artifactPath);
            if (!contained) {
              anyFailed = true;
              stageDiagnostics.push({
                code: 'ORCHESTRATION_ODATA_PATH_REJECTED',
                severity: 'error',
                message: `OData path rejected: ${artifactPath}`,
                stage: 'collect',
              });
              continue;
            }
            let fileFp: string | undefined;
            try {
              fileFp = sha256OfFileBytes(fs.readFileSync(contained.absolute));
            } catch (error) {
              anyFailed = true;
              stageDiagnostics.push({
                code: 'ORCHESTRATION_ODATA_READ_FAILED',
                severity: 'error',
                message: error instanceof Error ? error.message : String(error),
                stage: 'collect',
              });
              continue;
            }
            const prior = priorByPath.get(artifactPath);
            const force = forceSet.has('sap-odata');
            if (
              !force &&
              prior &&
              prior.contentFingerprint === fileFp &&
              prior.state === 'current'
            ) {
              reused.push(artifactPath);
              lastCacheKey = prior.cacheKey;
              continue;
            }

            invocations.odataImports += 1;
            const snap = importODataArtifact({
              projectRoot: request.projectRoot,
              projectId: request.projectId,
              artifactPath,
              sourceSnapshotId: request.sourceSnapshotId,
              sourceSnapshotContentHash: request.sourceSnapshotContentHash,
              nowIso: refreshedAt,
            });
            stageDiagnostics.push(...snap.diagnostics);
            if (snap.completeness === 'failed') {
              anyFailed = true;
              continue;
            }
            if (persist) {
              persistODataImportSnapshot(request.projectRoot, snap);
              invocations.providerPersists += 1;
            }
            anyImported = true;
            importedPaths.push(artifactPath);
            lastCacheKey = snap.cacheKey;
          }

          if (persist) {
            deselectODataArtifactsNotIn(request.projectRoot, multi.paths, {
              projectId: request.projectId,
              sourceSnapshotId: request.sourceSnapshotId,
              sourceSnapshotContentHash: request.sourceSnapshotContentHash,
              nowIso: refreshedAt,
            });
          }

          const inventoryAfter = loadODataArtifactInventory(request.projectRoot, {
            expectedProjectId: request.projectId,
          });
          resultCacheKey =
            inventoryAfter.inventory?.inventoryCacheKey ?? lastCacheKey ?? previousCacheKey;
          completeness =
            inventoryAfter.inventory?.aggregateCompleteness ??
            (anyFailed ? 'partial' : 'complete');

          if (anyImported && !anyFailed) {
            status = 'executed';
            action = 'reimport';
            reason = `OData selective import: imported=${importedPaths.length} reused=${reused.length}`;
          } else if (anyImported && anyFailed) {
            status = 'executed';
            action = 'reimport';
            reason = `OData partial import: imported=${importedPaths.length} failed-others reused=${reused.length}`;
            completeness = 'partial';
          } else if (!anyImported && reused.length === multi.paths.length && multi.paths.length > 0) {
            status = 'reused';
            action = 'reuse';
            reason = `OData fingerprints unchanged for ${reused.length} artifact(s)`;
            completeness = 'complete';
          } else if (anyFailed && !anyImported) {
            status = 'failed';
            action = 'blocked';
            reason = 'OData import failed — previous-valid artifact snapshots retained';
          } else {
            status = 'executed';
            action = 'reimport';
            reason = 'OData multi-artifact refresh completed';
          }
          if (resultCacheKey) {
            participatingCacheKeys['sap-odata'] = resultCacheKey;
          }
        }
      }
    } catch (error) {
      status = 'failed';
      action = 'blocked';
      reason = error instanceof Error ? error.message : String(error);
      stageDiagnostics.push({
        code: 'ORCHESTRATION_IMPORT_EXCEPTION',
        severity: 'error',
        message: reason,
        stage: 'normalize',
      });
    }

    actions.push(
      actionResult({
        providerId,
        plannedAction: String(planned),
        action,
        status,
        reason,
        candidateId: resolved.candidateId,
        artifactPath: resolved.path,
        previousCacheKey,
        resultCacheKey,
        completeness,
        diagnostics: stageDiagnostics,
      }),
    );
    if (status === 'failed' || action === 'blocked') {
      blockedWork.push(`${providerId}:import-failed`);
    }
  }

  // Non-executable catalog providers
  for (const providerId of ['openapi-cap', 'sap-fiori', 'cross-provider-correlation'] as const) {
    if (providerId === 'cross-provider-correlation') continue;
    const record = providerRecord(preLifecycle, providerId);
    actions.push(
      actionResult({
        providerId,
        plannedAction: record?.implementationStatus === 'hook-only' ? 'unsupported-work' : 'await-importer',
        action: 'unsupported',
        status: 'unsupported',
        reason:
          record?.knownLimitations[0] ??
          `${providerId} is not an executable passive importer in F14.6`,
      }),
    );
    unsupportedWork.push(`${providerId}:not-executed`);
  }

  // Correlation — plan may not require it yet when CSN was missing pre-import.
  // After successful participant imports, recompute so generations stay coherent.
  const importedCorrelationParticipant = actions.some(
    (a) =>
      (a.providerId === 'sarif' ||
        a.providerId === 'sap-csn' ||
        a.providerId === 'sap-odata') &&
      a.status === 'executed',
  );
  const csnAvailableAfter =
    Boolean(participatingCacheKeys['sap-csn']) ||
    providerRecord(preLifecycle, 'sap-csn')?.snapshotAvailability === 'AVAILABLE_CURRENT' ||
    providerRecord(preLifecycle, 'sap-csn')?.snapshotAvailability === 'AVAILABLE_STALE';
  const correlationMissing =
    preLifecycle.correlation.availability === 'MISSING' ||
    preLifecycle.correlation.availability === 'CORRUPT' ||
    preLifecycle.correlation.availability === 'INCOMPATIBLE';

  const correlationRequired =
    plan.requiredCorrelationRecomputation ||
    request.forceRecorrelate === true ||
    importedCorrelationParticipant ||
    (csnAvailableAfter && correlationMissing);

  let correlationSnapshot: CorrelationSnapshot | undefined;
  let correlationExecuted = false;
  let correlationFailed = false;

  if (request.skipCorrelation) {
    actions.push(
      actionResult({
        providerId: 'correlation',
        plannedAction: correlationRequired ? 'recompute-correlation' : 'none',
        action: 'skipped',
        status: 'skipped',
        reason: 'skipCorrelation requested by caller',
      }),
    );
    skippedWork.push('correlation:skipCorrelation');
    if (correlationRequired) {
      correlationFailed = true;
      diagnostics.push({
        code: 'ORCHESTRATION_CORRELATION_SKIPPED_REQUIRED',
        severity: 'warning',
        message: 'Correlation required by plan but skipped by caller — not marked current',
        stage: 'correlate',
      });
    }
  } else if (!correlationRequired) {
    actions.push(
      actionResult({
        providerId: 'correlation',
        plannedAction: 'none',
        action: 'no-change',
        status: 'reused',
        reason: 'Correlation fingerprints match — reuse without recompute',
        previousCacheKey: preLifecycle.correlation.cacheKey,
        resultCacheKey: preLifecycle.correlation.cacheKey,
      }),
    );
    skippedWork.push('correlation:no-change');
    if (preLifecycle.correlation.cacheKey) {
      participatingCacheKeys.correlation = preLifecycle.correlation.cacheKey;
    }
  } else if (dryRun) {
    actions.push(
      actionResult({
        providerId: 'correlation',
        plannedAction: 'recompute-correlation',
        action: 'recorrelate',
        status: 'pending',
        reason: 'dryRun — would recompute monolithic correlation snapshot',
        previousCacheKey: preLifecycle.correlation.cacheKey,
      }),
    );
  } else {
    // Monolithic correlation recomputation (pair-level incrementality not claimed).
    diagnostics.push({
      code: 'ORCHESTRATION_CORRELATION_SCOPE',
      severity: 'info',
      message:
        'Correlation persistence is monolithic — recomputing the complete correlation snapshot (not pair-level).',
      stage: 'correlate',
    });
    invocations.correlationRuns += 1;
    try {
      // Use intrinsic provider freshness after selective import/reuse. Passing the
      // orchestration inventory hash as expectedSourceSnapshotContentHash falsely marks
      // reused current siblings AVAILABLE_STALE when only one artifact's generation hash
      // advanced (F15.2.1 A21 / F15.2.2).
      correlationSnapshot = correlateProviders({
        projectRoot: request.projectRoot,
        projectId: request.projectId,
        loadPersistedProviders: true,
        expectedProjectId: request.projectId,
        openApiOperations: request.openApiOperations,
        handlerCandidates: request.handlerCandidates,
        documentationTargets: request.documentationTargets,
        testSubjects: request.testSubjects,
        nowIso: refreshedAt,
      });
      correlationExecuted = true;
      const failed = correlationSnapshot.completeness === 'failed';
      correlationFailed = failed;
      if (!failed && persist) {
        persistCorrelationSnapshot(request.projectRoot, correlationSnapshot);
        invocations.correlationPersists += 1;
      }
      if (correlationSnapshot.cacheKey) {
        participatingCacheKeys.correlation = correlationSnapshot.cacheKey;
      }
      actions.push(
        actionResult({
          providerId: 'correlation',
          plannedAction: 'recompute-correlation',
          action: 'recorrelate',
          status: failed ? 'failed' : 'executed',
          reason: failed
            ? 'Correlation recomputation failed — previous-valid retained; not presented as current'
            : 'Monolithic correlation snapshot recomputed',
          previousCacheKey: preLifecycle.correlation.cacheKey,
          resultCacheKey: correlationSnapshot.cacheKey,
          completeness: correlationSnapshot.completeness,
          diagnostics: correlationSnapshot.diagnostics,
        }),
      );
      if (failed) {
        blockedWork.push('correlation:recompute-failed');
      }
    } catch (error) {
      correlationFailed = true;
      const message = error instanceof Error ? error.message : String(error);
      actions.push(
        actionResult({
          providerId: 'correlation',
          plannedAction: 'recompute-correlation',
          action: 'blocked',
          status: 'failed',
          reason: `Correlation exception — previous-valid retained: ${message}`,
          diagnostics: [
            {
              code: 'ORCHESTRATION_CORRELATION_EXCEPTION',
              severity: 'error',
              message,
              stage: 'correlate',
            },
          ],
        }),
      );
      blockedWork.push('correlation:exception');
    }
  }

  // Post lifecycle assessment + optional persist
  let postLifecycle: ProviderLifecycleStatus | undefined;
  if (!dryRun) {
    postLifecycle = assessProviderLifecycle({
      projectRoot: request.projectRoot,
      projectId: request.projectId,
      sourceSnapshotId: request.sourceSnapshotId,
      sourceSnapshotContentHash: request.sourceSnapshotContentHash,
      config: request.config,
      enableAutomaticDiscovery: request.enableAutomaticDiscovery,
      nowIso: refreshedAt,
    });
    invocations.lifecycleAssessments += 1;
    invocations.fingerprintValidations += 1;
    diagnostics.push(...postLifecycle.diagnostics.filter((d) => d.code !== 'LIFECYCLE_PASSIVE'));

    if (persistLifecycle) {
      persistProviderLifecycleStatus(request.projectRoot, postLifecycle);
      invocations.lifecyclePersists += 1;
    }
  }

  const providerFailures = actions.some(
    (a) =>
      isExecutablePassiveProvider(String(a.providerId)) &&
      (a.status === 'failed' || (a.action === 'blocked' && a.plannedAction.includes('passive'))),
  );

  const generationConsistency = deriveGenerationConsistency({
    dryRun,
    blocked: blockedWork,
    failedActions: actions.filter((a) => a.status === 'failed'),
    correlationRequired,
    correlationExecuted: correlationExecuted && !correlationFailed,
    correlationFailed:
      correlationFailed || (correlationRequired && request.skipCorrelation === true),
    providerFailures,
  });

  if (generationConsistency !== 'coherent') {
    diagnostics.push({
      code: 'ORCHESTRATION_GENERATION_INCONSISTENT',
      severity: 'warning',
      message: `generationConsistency=${generationConsistency} — mixed or incomplete generations must not be treated as fully current`,
      stage: 'persist',
    });
  }

  // Stable action ordering
  actions.sort((a, b) => {
    const p = String(a.providerId).localeCompare(String(b.providerId));
    if (p !== 0) return p;
    return a.action.localeCompare(b.action);
  });

  const resultCacheKey = cacheKey({
    providerVersion: ORCHESTRATION_ARTIFACT_VERSION,
    schemaVersion: ORCHESTRATION_SCHEMA_VERSION,
    configHash: configHash({
      dryRun,
      persist,
      planCache: preLifecycle.cacheKey,
      forceReimport: request.forceReimport ?? [],
      forceRecorrelate: request.forceRecorrelate === true,
      skipCorrelation: request.skipCorrelation === true,
    }),
    artifactHashes: Object.values(participatingCacheKeys).sort(),
    sourceSnapshotHash: request.sourceSnapshotContentHash,
  });

  return {
    schemaVersion: ORCHESTRATION_SCHEMA_VERSION,
    artifactId: ORCHESTRATION_ARTIFACT_ID,
    artifactVersion: ORCHESTRATION_ARTIFACT_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    sourceSnapshotContentHash: request.sourceSnapshotContentHash,
    refreshedAt,
    dryRun,
    plan,
    preLifecycle,
    postLifecycle,
    actions,
    invocations,
    generationConsistency,
    correlationSnapshot,
    participatingCacheKeys,
    skippedWork: [...new Set(skippedWork)].sort(),
    blockedWork: [...new Set(blockedWork)].sort(),
    unsupportedWork: [...new Set(unsupportedWork)].sort(),
    diagnostics,
    cacheKey: resultCacheKey,
    analysisCompleted: false,
    analyzerIncrementalClaim: false,
  };
}

/** Deterministic variant with fixed timestamp for tests. */
export function refreshIncrementalIntelligenceDeterministic(
  request: IncrementalRefreshRequest & { readonly nowIso: string },
): IncrementalRefreshResult {
  return refreshIncrementalIntelligence(request);
}
