import path from 'node:path';
import {
  buildProjectDependencyGraph,
  loadConfig,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import { detectDocumentationDrift } from '../drift/detect-drift.js';
import { discoverFeaturesToDocumentation } from '../features/discover-features.js';
import {
  mergeDiscoveryPreservingHumanDecisions,
  type RequirementStore,
} from '../requirements/lifecycle.js';
import { mergeObservationsPreservingRequirements } from '../persist.js';
import { validateDocumentationArtifact } from '../validate.js';
import type {
  ApprovedRequirement,
  DocumentationArtifact,
  DocumentationSnapshot,
  RequirementAssociationRecord,
} from '../types.js';
import { compareDocumentationSemanticEquivalence } from './equivalence.js';
import { verifyReusableRecords } from './freshness.js';
import { mergeIncrementalObservations } from './merge-observations.js';
import { planDocumentationUpdate, type PlanDocumentationUpdateOptions } from './plan.js';
import { persistDocumentationUpdate } from './persist-update.js';
import type {
  DocumentationUpdateResult,
  SourceInventory,
  UpdateExecutionMetrics,
} from './types.js';

export interface ExecuteDocumentationUpdateOptions extends PlanDocumentationUpdateOptions {
  readonly requirementStore?: RequirementStore;
  readonly associations?: readonly RequirementAssociationRecord[];
  readonly previousAssociations?: readonly RequirementAssociationRecord[];
  /** Optional precomputed discovery for tests / dry fixtures. */
  readonly discoveryArtifact?: DocumentationArtifact;
  /** Optional full-regeneration artifact for equivalence gate. */
  readonly fullRegenerationArtifact?: DocumentationArtifact;
  readonly persistPath?: string;
  readonly persistRootDir?: string;
  readonly persistBackupPath?: string;
  readonly analysisCompleteness?: 'full' | 'partial' | 'failed';
  readonly measureEquivalence?: boolean;
}

/**
 * Plan + execute incremental documentation update.
 * Dry-run never writes. Approved requirements are never auto-modified.
 */
export function executeDocumentationUpdate(
  options: ExecuteDocumentationUpdateOptions,
): DocumentationUpdateResult {
  const metrics: UpdateExecutionMetrics = {};
  const t0 = now();

  const tDetect = now();
  const { plan, currentInventory, currentFileHashes } = planDocumentationUpdate({
    ...options,
    analysisCompletenessOverride:
      options.analysisCompletenessOverride ??
      (options.analysisCompleteness === 'partial' ? 'partial' : undefined),
  });
  metrics.changeDetectionMs = now() - tDetect;
  metrics.impactPlanningMs = metrics.changeDetectionMs;

  if (plan.mode === 'BLOCKED_INCOMPATIBLE_INPUT') {
    metrics.totalUpdateMs = now() - t0;
    return {
      schemaVersion: plan.schemaVersion,
      plan,
      completeness: 'blocked',
      persisted: false,
      blockedReason: plan.modeReasons.join(' '),
      reusedRecords: [],
      regeneratedRecordIds: [],
      invalidatedRecordIds: [],
      diagnostics: [
        {
          code: 'BLOCKED_INCOMPATIBLE_INPUT',
          severity: 'error',
          message: plan.modeReasons.join(' '),
        },
      ],
      documentationDiagnostics: [],
      metrics,
      mutatesApprovedRequirements: false,
      analyzerExecutionScope: plan.analyzerExecutionScope,
      regenerationKind: plan.regenerationKind,
    };
  }

  if (plan.mode === 'NO_CHANGE') {
    const drift = detectDocumentationDrift({
      baseline: options.previousSnapshot,
      candidate: options.previousSnapshot,
      baselineAssociations: options.previousAssociations,
      candidateAssociations: options.associations ?? options.previousAssociations,
    });
    metrics.driftDetectionMs = 0;
    metrics.totalUpdateMs = now() - t0;
    metrics.recordsReused = options.previousSnapshot.businessRules.length;
    metrics.recordsRegenerated = 0;
    metrics.filesAnalyzed = 0;
    return {
      schemaVersion: plan.schemaVersion,
      plan,
      completeness: 'no-change',
      persisted: false,
      snapshot: options.previousSnapshot,
      driftReport: drift,
      reusedRecords: verifyReusableRecords({
        previous: options.previousSnapshot,
        currentSourceSnapshotId: options.currentSourceSnapshotId,
        currentFileHashes,
        invalidatedIds: new Set(),
        allowReuse: true,
      }).reusable,
      regeneratedRecordIds: [],
      invalidatedRecordIds: [],
      diagnostics: [
        {
          code: 'NO_CHANGE',
          severity: 'info',
          message: 'No source or requirement changes detected; previous snapshot reused.',
        },
      ],
      documentationDiagnostics: options.previousSnapshot.diagnostics,
      associations: options.associations ?? options.previousAssociations,
      metrics,
      mutatesApprovedRequirements: false,
      analyzerExecutionScope: 'none',
      regenerationKind: 'none',
    };
  }

  let snapshot: DocumentationSnapshot;
  let associations: readonly RequirementAssociationRecord[] | undefined =
    options.associations ?? options.requirementStore?.associations;
  let regeneratedRecordIds: string[];
  let reusedRecords = verifyReusableRecords({
    previous: options.previousSnapshot,
    currentSourceSnapshotId: options.currentSourceSnapshotId,
    currentFileHashes,
    invalidatedIds: new Set([
      ...plan.affectedScope.ruleIds,
      ...plan.affectedScope.featureIds,
      ...plan.affectedScope.evidenceIds,
      ...plan.affectedScope.testIds,
    ]),
    allowReuse: true,
  }).reusable;

  const nextRevision = options.previousSnapshot.documentationRevision + 1;
  const approved: readonly ApprovedRequirement[] =
    options.currentRequirements ??
    options.requirementStore?.requirements ??
    options.previousSnapshot.requirements;

  if (plan.mode === 'REQUIREMENT_ONLY_UPDATE' || plan.mode === 'DOCUMENTATION_ONLY_UPDATE') {
    const tMerge = now();
    let merged = mergeObservationsPreservingRequirements(options.previousSnapshot, approved);
    if (options.requirementStore) {
      const preserved = mergeDiscoveryPreservingHumanDecisions(merged, options.requirementStore, {
        knownSourceFileHashes: currentFileHashes,
      });
      merged = preserved.snapshot;
      associations = preserved.store.associations;
    }
    snapshot = {
      ...merged,
      identity: {
        ...merged.identity,
        sourceSnapshotId: options.currentSourceSnapshotId,
      },
      documentationRevision: nextRevision,
    };
    metrics.mergeValidationMs = now() - tMerge;
    regeneratedRecordIds = approved.map((r) => r.id);
  } else {
    // FULL_ANALYSIS_FALLBACK or SCOPED_REANALYSIS
    const completeness =
      options.analysisCompleteness ??
      (plan.mode === 'SCOPED_REANALYSIS' ? 'partial' : 'full');

    let discoveryArtifact = options.discoveryArtifact;
    let graph: ProjectGraphSnapshot | undefined = options.currentGraph;

    const resolvedConfigPath = resolveProjectPath(
      options.projectRoot,
      options.configPath ?? 'fssync.config.json',
    );

    if (!discoveryArtifact && completeness !== 'failed' && plan.requiredReanalysis) {
      const tGraph = now();
      if (!graph) {
        graph = buildProjectDependencyGraph({
          projectRoot: options.projectRoot,
          config: loadConfig(resolvedConfigPath),
        });
      }
      metrics.graphRefreshMs = now() - tGraph;

      const tExtract = now();
      const discovery = discoverFeaturesToDocumentation({
        projectRoot: options.projectRoot,
        sourceSnapshotId: options.currentSourceSnapshotId,
        projectId: options.previousSnapshot.identity.projectId,
        projectName: options.previousSnapshot.identity.projectName,
        frontendRoot: options.frontendRoot,
        backendRoot: options.backendRoot,
        openApiPath: options.openApiPath,
        csharpAnalyzer: 'auto',
        approvedRequirements: approved,
        documentationRevision: nextRevision,
        graphSnapshot: graph,
        configPath: resolvedConfigPath,
      });
      discoveryArtifact = discovery.artifact;
      metrics.documentationExtractionMs = now() - tExtract;
      metrics.filesAnalyzed = Object.keys(graph.fileHashes ?? currentFileHashes).length;
      // Analyzer scope is always full-project when discovery runs
      metrics.frontendAnalysisMs = undefined;
      metrics.backendAnalysisMs = undefined;
    } else if (completeness === 'failed') {
      discoveryArtifact = {
        snapshot: options.previousSnapshot,
        execution: { generator: 'f9.6-failed-analysis-placeholder' },
      };
      metrics.filesAnalyzed = 0;
    } else if (!discoveryArtifact) {
      // Scoped without injected discovery — cannot invent analyzer output
      metrics.totalUpdateMs = now() - t0;
      return {
        schemaVersion: plan.schemaVersion,
        plan,
        completeness: 'partial',
        persisted: false,
        blockedReason:
          'SCOPED_REANALYSIS requires injected discoveryArtifact or analysisCompleteness=failed.',
        reusedRecords,
        regeneratedRecordIds: [],
        invalidatedRecordIds: [...plan.affectedScope.ruleIds],
        diagnostics: [
          {
            code: 'SCOPED_ANALYSIS_INPUT_MISSING',
            severity: 'error',
            message:
              'True scoped analyzer execution is unsupported; provide discoveryArtifact for partial merge tests.',
          },
        ],
        documentationDiagnostics: [],
        metrics,
        mutatesApprovedRequirements: false,
        analyzerExecutionScope: plan.analyzerExecutionScope,
        regenerationKind: plan.regenerationKind,
      };
    }

    const tMerge = now();
    const merge = mergeIncrementalObservations({
      previous: options.previousSnapshot,
      discovered: discoveryArtifact!.snapshot,
      currentSourceSnapshotId: options.currentSourceSnapshotId,
      currentFileHashes,
      affectedRuleIds: new Set(plan.affectedScope.ruleIds),
      affectedFeatureIds: new Set(plan.affectedScope.featureIds),
      affectedEvidenceIds: new Set(plan.affectedScope.evidenceIds),
      affectedTestIds: new Set(plan.affectedScope.testIds),
      analysisCompleteness: completeness,
      documentationRevision: nextRevision,
    });

    let mergedSnapshot = mergeObservationsPreservingRequirements(merge.snapshot, approved);
    if (options.requirementStore) {
      const preserved = mergeDiscoveryPreservingHumanDecisions(
        mergedSnapshot,
        options.requirementStore,
        { knownSourceFileHashes: currentFileHashes },
      );
      mergedSnapshot = preserved.snapshot;
      associations = preserved.store.associations;
    }

    snapshot = {
      ...mergedSnapshot,
      documentationRevision: nextRevision,
      identity: {
        ...mergedSnapshot.identity,
        sourceSnapshotId: options.currentSourceSnapshotId,
        sourceSnapshotContentHash: currentInventory.inventoryContentHash,
        analyzerVersions: {
          ...(mergedSnapshot.identity.analyzerVersions ?? {}),
          'docs-incremental': 'f9.6',
        },
      },
    };

    regeneratedRecordIds = [
      ...merge.replacedRuleIds,
      ...merge.addedRuleIds,
      ...plan.affectedScope.featureIds,
    ];
    reusedRecords = verifyReusableRecords({
      previous: options.previousSnapshot,
      currentSourceSnapshotId: options.currentSourceSnapshotId,
      currentFileHashes,
      invalidatedIds: new Set([
        ...merge.replacedRuleIds,
        ...merge.addedRuleIds,
        ...merge.removedRuleIds,
        ...plan.affectedScope.featureIds,
      ]),
      allowReuse: true,
    }).reusable;

    metrics.mergeValidationMs = now() - tMerge;
    metrics.recordsRegenerated = regeneratedRecordIds.length;
    metrics.recordsReused = reusedRecords.length;
  }

  const artifact: DocumentationArtifact = {
    snapshot,
    execution: {
      generator: 'f9.6-incremental-documentation-update',
      generatedAt: new Date().toISOString(),
      wallClockMs: undefined,
    },
  };

  const tVal = now();
  validateDocumentationArtifact(artifact, {
    expectedSourceSnapshotId: options.currentSourceSnapshotId,
    knownSourceFileHashes: currentFileHashes,
  });
  metrics.mergeValidationMs = (metrics.mergeValidationMs ?? 0) + (now() - tVal);

  const tDrift = now();
  const driftReport = detectDocumentationDrift({
    baseline: options.previousSnapshot,
    candidate: snapshot,
    baselineAssociations: options.previousAssociations,
    candidateAssociations: associations,
  });
  metrics.driftDetectionMs = now() - tDrift;

  let equivalence = undefined;
  if (options.measureEquivalence && options.fullRegenerationArtifact) {
    equivalence = compareDocumentationSemanticEquivalence(
      snapshot,
      options.fullRegenerationArtifact.snapshot,
    );
  } else if (options.measureEquivalence && plan.requiredReanalysis && !options.discoveryArtifact) {
    // Produce full regeneration comparison when we already ran discovery — rebuild once
    const tFull = now();
    const full = discoverFeaturesToDocumentation({
      projectRoot: options.projectRoot,
      sourceSnapshotId: options.currentSourceSnapshotId,
      projectId: options.previousSnapshot.identity.projectId,
      projectName: options.previousSnapshot.identity.projectName,
      frontendRoot: options.frontendRoot,
      backendRoot: options.backendRoot,
      openApiPath: options.openApiPath,
      csharpAnalyzer: 'auto',
      approvedRequirements: approved,
      documentationRevision: nextRevision,
      configPath: resolveProjectPath(
        options.projectRoot,
        options.configPath ?? 'fssync.config.json',
      ),
    });
    let fullSnap = mergeObservationsPreservingRequirements(full.artifact.snapshot, approved);
    if (options.requirementStore) {
      fullSnap = mergeDiscoveryPreservingHumanDecisions(fullSnap, options.requirementStore, {
        knownSourceFileHashes: currentFileHashes,
      }).snapshot;
    }
    metrics.fullRegenerationMs = now() - tFull;
    equivalence = compareDocumentationSemanticEquivalence(snapshot, {
      ...fullSnap,
      documentationRevision: snapshot.documentationRevision,
      identity: {
        ...fullSnap.identity,
        sourceSnapshotId: snapshot.identity.sourceSnapshotId,
        sourceSnapshotContentHash: snapshot.identity.sourceSnapshotContentHash,
        analyzerVersions: snapshot.identity.analyzerVersions,
      },
    });
  }

  let persisted = false;
  if (!plan.dryRun && options.persistPath) {
    const tPersist = now();
    persistDocumentationUpdate({
      artifactPath: options.persistPath,
      artifact: {
        ...artifact,
        execution: {
          ...artifact.execution,
          wallClockMs: now() - t0,
        },
      },
      expectedBaseRevision: plan.expectedBaseDocumentationRevision,
      rootDir: options.persistRootDir,
      backupPath: options.persistBackupPath,
    });
    metrics.persistenceMs = now() - tPersist;
    persisted = true;
  }

  metrics.totalUpdateMs = now() - t0;

  const completeness =
    plan.mode === 'FULL_ANALYSIS_FALLBACK' || plan.mode === 'REQUIREMENT_ONLY_UPDATE'
      ? 'complete'
      : plan.mode === 'SCOPED_REANALYSIS'
        ? 'partial'
        : 'complete';

  return {
    schemaVersion: plan.schemaVersion,
    plan,
    completeness,
    persisted,
    snapshot,
    driftReport,
    reusedRecords,
    regeneratedRecordIds: [...new Set(regeneratedRecordIds)].sort(),
    invalidatedRecordIds: [
      ...plan.affectedScope.ruleIds,
      ...plan.affectedScope.featureIds,
      ...plan.affectedScope.evidenceIds,
    ],
    diagnostics: [
      {
        code: `MODE_${plan.mode}`,
        severity: 'info',
        message: plan.modeReasons.join(' '),
      },
      {
        code: 'ANALYZER_EXECUTION_SCOPE',
        severity: 'info',
        message: `analyzerExecutionScope=${plan.analyzerExecutionScope}; regenerationKind=${plan.regenerationKind}`,
      },
    ],
    documentationDiagnostics: snapshot.diagnostics,
    associations,
    equivalence,
    metrics,
    mutatesApprovedRequirements: false,
    analyzerExecutionScope: plan.analyzerExecutionScope,
    regenerationKind: plan.regenerationKind,
  };
}

export function inventoryFileHashes(inventory: SourceInventory): Record<string, string> {
  return Object.fromEntries(inventory.files.map((f) => [f.path, f.contentHash]));
}

function now(): number {
  return Date.now();
}

function resolveProjectPath(projectRoot: string, relOrAbs: string): string {
  return path.isAbsolute(relOrAbs) ? relOrAbs : path.join(path.resolve(projectRoot), relOrAbs);
}
