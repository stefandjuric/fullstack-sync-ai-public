import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, type FssyncConfig } from '@fssync/core';
import {
  buildSourceInventory,
  detectDocumentationSourceChanges,
  loadDocumentationArtifactFile,
  type DocumentationChangeSet,
  type DocumentationSnapshot,
  type SourceInventory,
} from '@fssync/docs';
import { loadTestIntelligenceArtifactFile } from '@fssync/test-intelligence';
import {
  DEFAULT_DOCUMENTATION_RELATIVE_PATH,
  DEFAULT_TI_RELATIVE_PATH,
  resolveUnderProject,
} from './paths.js';
import { refreshLifecycleArtifacts, type RefreshLifecycleOptions } from './refresh.js';
import type { LifecycleRefreshResult } from './types.js';

export const INCREMENTAL_ANALYSIS_EXPERIMENT_VERSION = '1.0.0-experimental' as const;

export type IncrementalRefreshScope =
  | 'NO_CHANGE'
  | 'ARTIFACT_ONLY_REBUILD'
  | 'PROJECT_ANALYZER_REFRESH'
  | 'FULL_REFRESH';

export interface AnalyzerCapabilityEntry {
  readonly analyzer: 'react-analyzer' | 'aspnet-roslyn' | 'openapi-parser' | 'docs-refresh' | 'ti-refresh';
  readonly supportsFileScopedIncremental: boolean;
  readonly supportsModuleScopedIncremental: boolean;
  readonly authoritativeScope: 'file' | 'module' | 'project' | 'repository';
  readonly notes: string;
}

export interface IncrementalCapabilityAudit {
  readonly version: typeof INCREMENTAL_ANALYSIS_EXPERIMENT_VERSION;
  readonly analyzers: readonly AnalyzerCapabilityEntry[];
  readonly supportsTrueAnalyzerIncrementalExecution: boolean;
  readonly safeScopeSummary: string;
}

export interface IncrementalInvalidationPlan {
  readonly version: typeof INCREMENTAL_ANALYSIS_EXPERIMENT_VERSION;
  readonly scope: IncrementalRefreshScope;
  readonly reasons: readonly string[];
  readonly fallbackApplied: boolean;
  readonly fallbackReason?: string;
  readonly changeSet?: DocumentationChangeSet;
  readonly invalidation: {
    readonly sourceAdded: number;
    readonly sourceModified: number;
    readonly sourceDeleted: number;
    readonly sourceRenamed: number;
    readonly changedOpenApi: boolean;
    readonly changedProjectConfig: boolean;
    readonly changedAnalysisConfig: boolean;
    readonly changedAnalyzerVersion: boolean;
  };
}

export interface PlanIncrementalRefreshOptions {
  readonly projectRoot: string;
  readonly configPath?: string;
  readonly previousAnalyzerVersions?: Readonly<Record<string, string>>;
  readonly currentAnalyzerVersions?: Readonly<Record<string, string>>;
}

function tryLoadDocumentationSnapshot(projectRoot: string): DocumentationSnapshot | undefined {
  const docsPath = resolveUnderProject(
    projectRoot,
    undefined,
    DEFAULT_DOCUMENTATION_RELATIVE_PATH,
    'documentationPath',
  );
  if (!fs.existsSync(docsPath)) return undefined;
  try {
    return loadDocumentationArtifactFile(docsPath, { rootDir: projectRoot }).snapshot;
  } catch {
    return undefined;
  }
}

function tryLoadTiIdentity(projectRoot: string): { sourceSnapshotContentHash?: string } | undefined {
  const tiPath = resolveUnderProject(
    projectRoot,
    undefined,
    DEFAULT_TI_RELATIVE_PATH,
    'testIntelligencePath',
  );
  if (!fs.existsSync(tiPath)) return undefined;
  try {
    const artifact = loadTestIntelligenceArtifactFile(tiPath, { rootDir: projectRoot });
    return {
      sourceSnapshotContentHash: artifact.snapshot.identity.sourceSnapshotContentHash,
    };
  } catch {
    return undefined;
  }
}

function resolveConfig(projectRoot: string, configPath?: string): { config: FssyncConfig; configRel: string } {
  const configRel = configPath ?? 'fssync.config.json';
  const abs = path.resolve(projectRoot, configRel);
  const config = loadConfig(abs);
  return { config, configRel };
}

export function assessIncrementalCapabilities(): IncrementalCapabilityAudit {
  const analyzers: AnalyzerCapabilityEntry[] = [
    {
      analyzer: 'react-analyzer',
      supportsFileScopedIncremental: false,
      supportsModuleScopedIncremental: false,
      authoritativeScope: 'project',
      notes: 'Current ts-morph analysis runs across the frontend project graph; no proven file-scoped rebinding.',
    },
    {
      analyzer: 'aspnet-roslyn',
      supportsFileScopedIncremental: false,
      supportsModuleScopedIncremental: false,
      authoritativeScope: 'project',
      notes: 'Roslyn adapter is invoked at backend project scope; targeted rebinding not exposed as safe API.',
    },
    {
      analyzer: 'openapi-parser',
      supportsFileScopedIncremental: true,
      supportsModuleScopedIncremental: true,
      authoritativeScope: 'file',
      notes: 'Single OpenAPI artifact parsing is file-scoped, but cross-layer graph reconciliation still requires project refresh.',
    },
    {
      analyzer: 'docs-refresh',
      supportsFileScopedIncremental: false,
      supportsModuleScopedIncremental: false,
      authoritativeScope: 'project',
      notes: 'Incremental merge exists, but source extraction/analyzer execution remains full-project fallback.',
    },
    {
      analyzer: 'ti-refresh',
      supportsFileScopedIncremental: false,
      supportsModuleScopedIncremental: false,
      authoritativeScope: 'project',
      notes: 'Discovery/traceability consume project-wide graph/docs evidence; no safe file-scoped execution contract.',
    },
  ];
  return {
    version: INCREMENTAL_ANALYSIS_EXPERIMENT_VERSION,
    analyzers,
    supportsTrueAnalyzerIncrementalExecution: false,
    safeScopeSummary:
      'Safe selective behavior is limited to no-change reuse plus conservative project-level analyzer fallback when source/config inputs change.',
  };
}

export function planIncrementalRefresh(
  options: PlanIncrementalRefreshOptions,
): IncrementalInvalidationPlan {
  const projectRoot = path.resolve(options.projectRoot);
  const { config, configRel } = resolveConfig(projectRoot, options.configPath);
  const previousDocs = tryLoadDocumentationSnapshot(projectRoot);
  const previousTi = tryLoadTiIdentity(projectRoot);

  // No previous compatible artifacts: conservative full refresh.
  if (!previousDocs) {
    return {
      version: INCREMENTAL_ANALYSIS_EXPERIMENT_VERSION,
      scope: 'FULL_REFRESH',
      reasons: ['missing-previous-documentation-artifact'],
      fallbackApplied: true,
      fallbackReason: 'No prior documentation snapshot available for safe incremental planning.',
      invalidation: {
        sourceAdded: 0,
        sourceModified: 0,
        sourceDeleted: 0,
        sourceRenamed: 0,
        changedOpenApi: true,
        changedProjectConfig: true,
        changedAnalysisConfig: true,
        changedAnalyzerVersion: true,
      },
    };
  }

  const currentSnapshotId = `plan-${Date.now()}`;
  const currentInventory: SourceInventory = buildSourceInventory({
    projectRoot,
    sourceSnapshotId: currentSnapshotId,
    frontendRoot: config.frontend.root,
    backendRoot: config.backend.root,
    openApiPath: config.backend.openapi,
    configPath: configRel,
  });
  const previousEvidenceHashes = Object.fromEntries(
    previousDocs.evidence
      .filter((e) => typeof e.file === 'string' && typeof e.sourceFileHash === 'string')
      .map((e) => [e.file as string, e.sourceFileHash as string]),
  );

  const changeSet = detectDocumentationSourceChanges({
    projectRoot,
    currentSourceSnapshotId: currentSnapshotId,
    previousSourceSnapshotId: previousDocs.identity.sourceSnapshotId,
    previousInventory: undefined,
    previousFileHashes: previousEvidenceHashes,
    frontendRoot: config.frontend.root,
    backendRoot: config.backend.root,
    openApiPath: config.backend.openapi,
    configPath: configRel,
    previousAnalyzerVersions: options.previousAnalyzerVersions ?? previousDocs.identity.analyzerVersions ?? {},
    currentAnalyzerVersions: options.currentAnalyzerVersions ?? previousDocs.identity.analyzerVersions ?? {},
  });

  const docsHash = previousDocs.identity.sourceSnapshotContentHash;
  const tiHash = previousTi?.sourceSnapshotContentHash;
  const sameCurrentHash = Boolean(
    docsHash &&
      tiHash &&
      docsHash === tiHash &&
      docsHash === currentInventory.inventoryContentHash,
  );

  if (sameCurrentHash) {
    return {
      version: INCREMENTAL_ANALYSIS_EXPERIMENT_VERSION,
      scope: 'NO_CHANGE',
      reasons: ['inventory-hash-match', 'artifacts-compatible'],
      fallbackApplied: false,
      changeSet,
      invalidation: {
        sourceAdded: 0,
        sourceModified: 0,
        sourceDeleted: 0,
        sourceRenamed: 0,
        changedOpenApi: false,
        changedProjectConfig: false,
        changedAnalysisConfig: false,
        changedAnalyzerVersion: false,
      },
    };
  }

  // Artifact-only rebuild is safe only when source inputs are unchanged but artifacts drift.
  const noSourceChurn =
    changeSet.addedFiles.length === 0 &&
    changeSet.modifiedFiles.length === 0 &&
    changeSet.deletedFiles.length === 0 &&
    changeSet.renames.length === 0 &&
    !changeSet.changedOpenApi &&
    !changeSet.changedProjectConfig &&
    !changeSet.changedAnalysisConfig &&
    !changeSet.changedAnalyzerVersions &&
    !changeSet.changedExtractionSettings &&
    !changeSet.changedFrameworkCompatibility;

  if (noSourceChurn && !sameCurrentHash) {
    return {
      version: INCREMENTAL_ANALYSIS_EXPERIMENT_VERSION,
      scope: 'ARTIFACT_ONLY_REBUILD',
      reasons: ['artifact-hash-drift-or-missing', 'source-inputs-unchanged'],
      fallbackApplied: true,
      fallbackReason:
        'Artifact-only regeneration without analyzers is not implemented for docs/TI; falling back to full refresh.',
      changeSet,
      invalidation: {
        sourceAdded: 0,
        sourceModified: 0,
        sourceDeleted: 0,
        sourceRenamed: 0,
        changedOpenApi: false,
        changedProjectConfig: false,
        changedAnalysisConfig: false,
        changedAnalyzerVersion: false,
      },
    };
  }

  const projectScopeReasons = [...changeSet.reasons, 'analyzer-scope-project-level'];
  return {
    version: INCREMENTAL_ANALYSIS_EXPERIMENT_VERSION,
    scope: 'PROJECT_ANALYZER_REFRESH',
    reasons: projectScopeReasons,
    fallbackApplied: true,
    fallbackReason:
      'React/Roslyn analyzer boundaries do not provide safe file/module-scoped incremental rebinding; execute full project analyzer refresh.',
    changeSet,
    invalidation: {
      sourceAdded: changeSet.addedFiles.length,
      sourceModified: changeSet.modifiedFiles.length,
      sourceDeleted: changeSet.deletedFiles.length,
      sourceRenamed: changeSet.renames.length,
      changedOpenApi: changeSet.changedOpenApi,
      changedProjectConfig: changeSet.changedProjectConfig,
      changedAnalysisConfig: changeSet.changedAnalysisConfig,
      changedAnalyzerVersion: changeSet.changedAnalyzerVersions,
    },
  };
}

export interface ExecuteIncrementalRefreshOptions extends RefreshLifecycleOptions {
  readonly previousAnalyzerVersions?: Readonly<Record<string, string>>;
  readonly currentAnalyzerVersions?: Readonly<Record<string, string>>;
}

export interface IncrementalRefreshExecutionResult {
  readonly plan: IncrementalInvalidationPlan;
  readonly refresh: LifecycleRefreshResult;
  readonly sourceChangedDuringAnalysis: boolean;
}

export function executeIncrementalRefreshExperiment(
  options: ExecuteIncrementalRefreshOptions,
): IncrementalRefreshExecutionResult {
  const projectRoot = path.resolve(options.projectRoot);
  const { config, configRel } = resolveConfig(projectRoot, options.configPath);

  const pre = buildSourceInventory({
    projectRoot,
    sourceSnapshotId: 'pre',
    frontendRoot: config.frontend.root,
    backendRoot: config.backend.root,
    openApiPath: config.backend.openapi,
    configPath: configRel,
  });

  const plan = planIncrementalRefresh({
    projectRoot,
    configPath: options.configPath,
    previousAnalyzerVersions: options.previousAnalyzerVersions,
    currentAnalyzerVersions: options.currentAnalyzerVersions,
  });

  // Experimental execution remains conservative: no production behavior changes.
  const refresh =
    plan.scope === 'NO_CHANGE' && options.force !== true
      ? refreshLifecycleArtifacts({ projectRoot, configPath: options.configPath, force: false })
      : refreshLifecycleArtifacts({ projectRoot, configPath: options.configPath, force: true });

  const post = buildSourceInventory({
    projectRoot,
    sourceSnapshotId: 'post',
    frontendRoot: config.frontend.root,
    backendRoot: config.backend.root,
    openApiPath: config.backend.openapi,
    configPath: configRel,
  });

  return {
    plan,
    refresh,
    sourceChangedDuringAnalysis: pre.inventoryContentHash !== post.inventoryContentHash,
  };
}
