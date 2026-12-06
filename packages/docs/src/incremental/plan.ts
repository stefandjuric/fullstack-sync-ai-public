import type { ProjectGraphSnapshot } from '@fssync/core';
import { DOCUMENTATION_SCHEMA_VERSION, COMPATIBLE_GRAPH_SCHEMA_VERSION } from '../schema-version.js';
import type { ApprovedRequirement, DocumentationSnapshot } from '../types.js';
import {
  buildSourceInventory,
  detectDocumentationSourceChanges,
} from './change-detection.js';
import { buildAffectedDocumentationScope } from './impact.js';
import { verifyReusableRecords } from './freshness.js';
import type {
  DocumentationUpdatePlan,
  SourceInventory,
} from './types.js';
import { DOCUMENTATION_UPDATE_SCHEMA_VERSION } from './types.js';

export interface PlanDocumentationUpdateOptions {
  readonly projectRoot: string;
  readonly previousSnapshot: DocumentationSnapshot;
  readonly currentSourceSnapshotId: string;
  readonly frontendRoot?: string;
  readonly backendRoot?: string;
  readonly openApiPath?: string;
  readonly configPath?: string;
  readonly previousInventory?: SourceInventory;
  readonly previousGraph?: ProjectGraphSnapshot;
  readonly currentGraph?: ProjectGraphSnapshot;
  readonly currentRequirements?: readonly ApprovedRequirement[];
  readonly currentAnalyzerVersions?: Readonly<Record<string, string>>;
  readonly currentExtractionSettingsHash?: string;
  readonly previousExtractionSettingsHash?: string;
  readonly currentFrameworkCompatibility?: string;
  readonly previousFrameworkCompatibility?: string;
  /** When true, plan only — callers must not persist. */
  readonly dryRun?: boolean;
  /**
   * Injected partial/failed analysis for SCOPED_REANALYSIS without claiming
   * analyzer-level file scoping of React/Roslyn pipelines.
   */
  readonly analysisCompletenessOverride?: 'full' | 'partial' | 'failed';
}

export interface PlanDocumentationUpdateResult {
  readonly plan: DocumentationUpdatePlan;
  readonly currentInventory: SourceInventory;
  readonly currentFileHashes: Readonly<Record<string, string>>;
}

/**
 * Deterministic, inspectable update plan. Does not write artifacts.
 */
export function planDocumentationUpdate(
  options: PlanDocumentationUpdateOptions,
): PlanDocumentationUpdateResult {
  const previous = options.previousSnapshot;
  const currentInventory = buildSourceInventory({
    projectRoot: options.projectRoot,
    sourceSnapshotId: options.currentSourceSnapshotId,
    frontendRoot: options.frontendRoot,
    backendRoot: options.backendRoot,
    openApiPath: options.openApiPath,
    configPath: options.configPath,
  });
  const currentFileHashes = Object.fromEntries(
    currentInventory.files.map((f) => [f.path, f.contentHash]),
  );

  const changeSet = detectDocumentationSourceChanges({
    projectRoot: options.projectRoot,
    currentSourceSnapshotId: options.currentSourceSnapshotId,
    previousSourceSnapshotId: previous.identity.sourceSnapshotId,
    previousInventory: options.previousInventory,
    previousFileHashes: options.previousInventory
      ? undefined
      : Object.fromEntries(
          previous.evidence
            .filter((e) => e.file && e.sourceFileHash)
            .map((e) => [e.file!, e.sourceFileHash!]),
        ),
    frontendRoot: options.frontendRoot,
    backendRoot: options.backendRoot,
    openApiPath: options.openApiPath,
    configPath: options.configPath,
    previousAnalyzerVersions: previous.identity.analyzerVersions,
    currentAnalyzerVersions:
      options.currentAnalyzerVersions ?? previous.identity.analyzerVersions,
    previousExtractionSettingsHash: options.previousExtractionSettingsHash,
    currentExtractionSettingsHash: options.currentExtractionSettingsHash,
    previousRequirements: previous.requirements,
    currentRequirements: options.currentRequirements ?? previous.requirements,
    previousFrameworkCompatibility: options.previousFrameworkCompatibility,
    currentFrameworkCompatibility: options.currentFrameworkCompatibility,
  });

  const modeReasons: string[] = [];
  let mode: DocumentationUpdatePlan['mode'] = 'NO_CHANGE';
  let analyzerExecutionScope: DocumentationUpdatePlan['analyzerExecutionScope'];
  let regenerationKind: DocumentationUpdatePlan['regenerationKind'];
  let expectedFallbackBehavior = 'none';
  let requiredReanalysis = false;
  let requiredGraphRefresh = false;
  let requiredEvidenceRefresh = false;

  // Compatibility blockers
  if (previous.schemaVersion !== DOCUMENTATION_SCHEMA_VERSION) {
    mode = 'BLOCKED_INCOMPATIBLE_INPUT';
    modeReasons.push(
      `Documentation schema ${previous.schemaVersion} is incompatible with ${DOCUMENTATION_SCHEMA_VERSION}.`,
    );
  }
  if (
    previous.identity.graphSchemaVersion !== COMPATIBLE_GRAPH_SCHEMA_VERSION &&
    mode !== 'BLOCKED_INCOMPATIBLE_INPUT'
  ) {
    modeReasons.push(
      `Graph schema ${previous.identity.graphSchemaVersion} outside compatible ${COMPATIBLE_GRAPH_SCHEMA_VERSION}; falling back.`,
    );
  }

  const sourceChurn =
    changeSet.addedFiles.length > 0 ||
    changeSet.modifiedFiles.length > 0 ||
    changeSet.deletedFiles.length > 0 ||
    changeSet.renames.length > 0 ||
    changeSet.changedOpenApi ||
    changeSet.changedProjectConfig ||
    changeSet.changedAnalysisConfig ||
    changeSet.changedAnalyzerVersions ||
    changeSet.changedExtractionSettings ||
    changeSet.changedFrameworkCompatibility;

  const requirementOnly =
    !sourceChurn &&
    changeSet.changedRequirementRevisions &&
    changeSet.reasons.every((r) => r === 'requirement-revision-changed');

  if (mode === 'BLOCKED_INCOMPATIBLE_INPUT') {
    analyzerExecutionScope = 'none';
    regenerationKind = 'none';
    expectedFallbackBehavior = 'Refuse update; previous valid revision remains authoritative.';
  } else if (!sourceChurn && !changeSet.changedRequirementRevisions) {
    mode = 'NO_CHANGE';
    modeReasons.push('Source inventory and requirement revisions are unchanged.');
    analyzerExecutionScope = 'none';
    regenerationKind = 'none';
  } else if (requirementOnly) {
    mode = 'REQUIREMENT_ONLY_UPDATE';
    modeReasons.push('Approved requirement store changed without source input changes.');
    analyzerExecutionScope = 'none';
    regenerationKind = 'requirement-merge-only';
    requiredEvidenceRefresh = false;
  } else if (
    !sourceChurn &&
    options.analysisCompletenessOverride === undefined
  ) {
    mode = 'DOCUMENTATION_ONLY_UPDATE';
    modeReasons.push('Documentation-layer update without source inventory churn.');
    analyzerExecutionScope = 'none';
    regenerationKind = 'documentation-merge-only';
  } else if (options.analysisCompletenessOverride === 'partial') {
    // Explicit scoped observation merge without claiming analyzer file-scoping
    mode = 'SCOPED_REANALYSIS';
    modeReasons.push(
      'Caller supplied partial analysis results; merging affected observations only.',
    );
    modeReasons.push(
      'React/ASP.NET analyzers do not provide true file-scoped incremental execution.',
    );
    analyzerExecutionScope = 'scoped-unsupported';
    regenerationKind = 'scoped-observation-merge-without-analyzer';
    requiredReanalysis = false;
    requiredEvidenceRefresh = true;
  } else {
    // Any source / config / openapi change: analyzers require full-project execution.
    const affectedScopePreview = buildAffectedDocumentationScope({
      changeSet,
      previousSnapshot: previous,
      previousGraph: options.previousGraph,
      currentGraph: options.currentGraph,
    });

    mode = 'FULL_ANALYSIS_FALLBACK';
    requiredReanalysis = true;
    requiredGraphRefresh = true;
    requiredEvidenceRefresh = true;
    analyzerExecutionScope = 'full-project';
    regenerationKind = 'full-source-analysis-incremental-documentation-merge';

    modeReasons.push(
      'Source or analysis inputs changed; React and ASP.NET analyzers require full-project analysis.',
    );
    if (!affectedScopePreview.impactBounded) {
      modeReasons.push(...affectedScopePreview.unboundedReasons);
      expectedFallbackBehavior =
        'Run full-project analyzers, then incremental documentation merge preserving approved requirements and human decisions.';
    } else {
      modeReasons.push(
        'Documentation impact appears bounded, but analyzer-level incremental execution is unsupported — reporting FULL_ANALYSIS_FALLBACK rather than a false scoped analyzer run.',
      );
      expectedFallbackBehavior =
        'Full source analysis with incremental documentation merge (not true scoped source analysis).';
    }
    if (changeSet.changedOpenApi) {
      modeReasons.push('OpenAPI artifact changed.');
    }
    if (changeSet.changedProjectConfig || changeSet.changedAnalysisConfig) {
      modeReasons.push('Project/analysis configuration changed.');
    }
  }

  const affectedScope = buildAffectedDocumentationScope({
    changeSet,
    previousSnapshot: previous,
    previousGraph: options.previousGraph,
    currentGraph: options.currentGraph,
  });

  const invalidatedIds = new Set([
    ...affectedScope.ruleIds,
    ...affectedScope.featureIds,
    ...affectedScope.evidenceIds,
    ...affectedScope.testIds,
    ...affectedScope.relationshipIds,
  ]);

  const allowReuse =
    mode === 'NO_CHANGE' ||
    mode === 'REQUIREMENT_ONLY_UPDATE' ||
    mode === 'DOCUMENTATION_ONLY_UPDATE' ||
    mode === 'SCOPED_REANALYSIS' ||
    mode === 'FULL_ANALYSIS_FALLBACK';

  const freshness = verifyReusableRecords({
    previous,
    currentSourceSnapshotId: options.currentSourceSnapshotId,
    currentFileHashes,
    invalidatedIds: mode === 'NO_CHANGE' ? new Set() : invalidatedIds,
    allowReuse: allowReuse && mode !== 'BLOCKED_INCOMPATIBLE_INPUT',
  });

  const plan: DocumentationUpdatePlan = {
    schemaVersion: DOCUMENTATION_UPDATE_SCHEMA_VERSION,
    mode,
    modeReasons,
    changeSet,
    affectedScope,
    reusableRecordIds: freshness.reusable.map((r) => r.id),
    requiredReanalysis,
    requiredGraphRefresh,
    requiredEvidenceRefresh,
    expectedFallbackBehavior,
    analyzerExecutionScope,
    regenerationKind,
    dryRun: options.dryRun === true,
    expectedBaseDocumentationRevision: previous.documentationRevision,
    previousIdentity: previous.identity,
    plannedCurrentSourceSnapshotId: options.currentSourceSnapshotId,
  };

  return { plan, currentInventory, currentFileHashes };
}
