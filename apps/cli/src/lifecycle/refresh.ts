import fs from 'node:fs';
import path from 'node:path';
import {
  buildProjectDependencyGraph,
  loadConfig,
  type FssyncConfig,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import {
  buildSourceInventory,
  discoverFeaturesToDocumentation,
  loadDocumentationArtifactFile,
  mergeDiscoveryPreservingHumanDecisions,
  writeDocumentationArtifactFile,
  type ApprovedRequirement,
  type DocumentationArtifact,
  type FeatureRecord,
  type RequirementAssociationRecord,
  type RequirementStore,
} from '@fssync/docs';
import {
  associateTestsToIntelligence,
  discoverTestsToIntelligence,
  loadTestIntelligenceArtifactFile,
  writeTestIntelligenceArtifactFile,
  type TestIntelligenceArtifact,
} from '@fssync/test-intelligence';
import {
  CONTROLLED_EXECUTION_PUBLIC_ALPHA,
  DEFAULT_ASSOCIATIONS_RELATIVE_PATH,
  DEFAULT_DOCUMENTATION_RELATIVE_PATH,
  DEFAULT_LIFECYCLE_MANIFEST_RELATIVE_PATH,
  DEFAULT_TI_RELATIVE_PATH,
  resolveUnderProject,
  toProjectRelative,
} from './paths.js';
import { deriveProjectId } from './status.js';
import type {
  IntelligenceStage,
  LifecycleManifest,
  LifecycleRefreshResult,
} from './types.js';

export interface RefreshLifecycleOptions {
  readonly projectRoot: string;
  readonly configPath?: string;
  /** Force full regeneration even when inventory hash matches. */
  readonly force?: boolean;
}

/**
 * Generate or refresh Living Documentation + Test Intelligence artifacts
 * from one consistent source snapshot. Does not generate impact/gap/plan/
 * proposal artifacts, execute tests, or mutate approved requirements.
 */
export function refreshLifecycleArtifacts(
  options: RefreshLifecycleOptions,
): LifecycleRefreshResult {
  const started = Date.now();
  const projectRoot = path.resolve(options.projectRoot);
  const configRel = options.configPath ?? 'fssync.config.json';
  const configPath = path.resolve(projectRoot, configRel);
  const stagesCompleted: IntelligenceStage[] = [];
  const stagesFailed: IntelligenceStage[] = [];
  const diagnostics: string[] = [];
  let analyzerInvocations = 0;
  let artifactGenerationCount = 0;
  let artifactReuseCount = 0;

  if (!fs.existsSync(configPath)) {
    return blocked(projectRoot, 'configuration', started, [
      `Config not found: ${configPath}. Run: fssync init --project <dir>`,
    ]);
  }

  let config: FssyncConfig;
  try {
    config = loadConfig(configPath);
    stagesCompleted.push('configuration');
  } catch (error) {
    stagesFailed.push('configuration');
    return blocked(projectRoot, 'configuration', started, [
      `Invalid configuration: ${error instanceof Error ? error.message : String(error)}. Run: fssync doctor --project <dir>`,
    ]);
  }

  const projectId = deriveProjectId(projectRoot, config);
  const docsPath = resolveUnderProject(
    projectRoot,
    undefined,
    DEFAULT_DOCUMENTATION_RELATIVE_PATH,
    'documentationPath',
  );
  const tiPath = resolveUnderProject(
    projectRoot,
    undefined,
    DEFAULT_TI_RELATIVE_PATH,
    'testIntelligencePath',
  );
  const assocPath = resolveUnderProject(
    projectRoot,
    undefined,
    DEFAULT_ASSOCIATIONS_RELATIVE_PATH,
    'associationsPath',
  );
  const manifestPath = resolveUnderProject(
    projectRoot,
    undefined,
    DEFAULT_LIFECYCLE_MANIFEST_RELATIVE_PATH,
    'lifecycleManifestPath',
  );

  let inventory;
  try {
    inventory = buildSourceInventory({
      projectRoot,
      sourceSnapshotId: 'pending',
      frontendRoot: config.frontend.root,
      backendRoot: config.backend.root,
      openApiPath: config.backend.openapi,
      configPath: configRel,
    });
    stagesCompleted.push('source-inventory');
  } catch (error) {
    stagesFailed.push('source-inventory');
    return blocked(projectRoot, 'source-inventory', started, [
      `Source inventory failed: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }

  const sourceSnapshotContentHash = inventory.inventoryContentHash;
  const sourceSnapshotId = `snap-${sourceSnapshotContentHash.slice(0, 16)}`;

  const previousDocs = tryLoadDocs(docsPath, projectRoot);
  const previousStore = loadRequirementStore(previousDocs, assocPath, projectRoot);
  const preservedApproved = previousStore.requirements.filter(
    (r) => r.status === 'approved' || r.status === 'deprecated' || r.status === 'superseded',
  ).length;
  const preservedReviewed = previousStore.associations.filter(
    (a) => a.reviewStatus === 'accepted' || a.reviewStatus === 'rejected',
  ).length;
  const preservedHuman = previousStore.humanFeatures.length;

  // Reuse path: identical inventory content hashes on docs + TI are authoritative.
  // Do not require planDocumentationUpdate(NO_CHANGE); sparse evidence inventories can
  // look like source churn even when the stored inventory hash already matches.
  if (
    !options.force &&
    previousDocs &&
    previousDocs.snapshot.identity.sourceSnapshotContentHash === sourceSnapshotContentHash &&
    fs.existsSync(tiPath)
  ) {
    const previousTi = tryLoadTi(tiPath, projectRoot);
    if (
      previousTi &&
      previousTi.snapshot.identity.sourceSnapshotContentHash === sourceSnapshotContentHash &&
      previousTi.snapshot.identity.projectId === projectId &&
      previousDocs.snapshot.identity.projectId === projectId &&
      previousDocs.snapshot.identity.sourceSnapshotId ===
        previousTi.snapshot.identity.sourceSnapshotId
    ) {
      artifactReuseCount = 2;
      stagesCompleted.push(
        'dependency-graph',
        'living-documentation',
        'test-intelligence-discovery',
        'test-intelligence-traceability',
        'persistence',
      );
      writeManifest(manifestPath, projectRoot, {
        schemaVersion: '1.0.0',
        projectId,
        sourceSnapshotId: previousDocs.snapshot.identity.sourceSnapshotId,
        sourceSnapshotContentHash,
        generatedAt: new Date().toISOString(),
        documentationPath: toProjectRelative(projectRoot, docsPath),
        testIntelligencePath: toProjectRelative(projectRoot, tiPath),
        associationsPath: fs.existsSync(assocPath)
          ? toProjectRelative(projectRoot, assocPath)
          : undefined,
        refreshMode: 'NO_CHANGE',
        analyzerInvocations: 0,
        stagesCompleted,
      });
      return {
        schemaVersion: '1.0.0',
        ok: true,
        projectRoot,
        projectId,
        sourceSnapshotId: previousDocs.snapshot.identity.sourceSnapshotId,
        sourceSnapshotContentHash,
        mode: 'NO_CHANGE',
        reason:
          'Compatible documentation and Test Intelligence artifacts match the current source inventory hash; analyzers were not re-invoked.',
        documentationPath: toProjectRelative(projectRoot, docsPath),
        testIntelligencePath: toProjectRelative(projectRoot, tiPath),
        associationsPath: fs.existsSync(assocPath)
          ? toProjectRelative(projectRoot, assocPath)
          : undefined,
        manifestPath: toProjectRelative(projectRoot, manifestPath),
        preservedApprovedRequirements: preservedApproved,
        preservedReviewedAssociations: preservedReviewed,
        preservedHumanFeatures: preservedHuman,
        diagnostics,
        recoveryActions: [],
        metrics: {
          refreshDurationMs: Date.now() - started,
          analyzerInvocations: 0,
          artifactGenerationCount: 0,
          artifactReuseCount,
          stagesCompleted,
          stagesFailed,
        },
        controlledExecution: CONTROLLED_EXECUTION_PUBLIC_ALPHA,
      };
    }
  }

  // Full refresh path
  let graph: ProjectGraphSnapshot;
  try {
    graph = buildProjectDependencyGraph({ projectRoot, config });
    analyzerInvocations += 1;
    stagesCompleted.push('dependency-graph');
  } catch (error) {
    stagesFailed.push('dependency-graph');
    return failPartial({
      projectRoot,
      projectId,
      sourceSnapshotId,
      sourceSnapshotContentHash,
      started,
      stagesCompleted,
      stagesFailed,
      analyzerInvocations,
      artifactGenerationCount,
      artifactReuseCount,
      diagnostics: [
        ...diagnostics,
        `Dependency graph failed: ${error instanceof Error ? error.message : String(error)}`,
      ],
      preservedApproved,
      preservedReviewed,
      preservedHuman,
      recoveryActions: ['Run: fssync doctor --project <dir>', 'Fix analyzer prerequisites, then retry fssync refresh.'],
    });
  }

  let docsArtifact: DocumentationArtifact;
  let associations: readonly RequirementAssociationRecord[];
  try {
    // Do not inject approved requirements into discovery validation: their
    // feature/rule refs may point at human-defined records that are only
    // reattached by mergeDiscoveryPreservingHumanDecisions.
    const discovery = discoverFeaturesToDocumentation({
      projectRoot,
      sourceSnapshotId,
      projectId,
      projectName: path.basename(projectRoot),
      frontendRoot: config.frontend.root,
      frontendTsconfig: config.frontend.tsconfig,
      backendRoot: config.backend.root,
      openApiPath: config.backend.openapi,
      csharpAnalyzer: config.backend.csharpAnalyzer,
      documentationRevision: previousDocs
        ? previousDocs.snapshot.documentationRevision + 1
        : 1,
      graphSnapshot: graph,
      configPath,
    });
    // discoverFeatures already runs extraction + graph when not supplied;
    // we supplied graph, but extraction still runs → count as analyzer use.
    analyzerInvocations += 1;

    const preserved = mergeDiscoveryPreservingHumanDecisions(
      {
        ...discovery.artifact.snapshot,
        identity: {
          ...discovery.artifact.snapshot.identity,
          sourceSnapshotId,
          sourceSnapshotContentHash,
          projectId,
        },
      },
      previousStore,
      {
        knownSourceFileHashes: Object.fromEntries(
          inventory.files.map((f) => [f.path, f.contentHash]),
        ),
      },
    );

    docsArtifact = {
      snapshot: {
        ...preserved.snapshot,
        identity: {
          ...preserved.snapshot.identity,
          sourceSnapshotId,
          sourceSnapshotContentHash,
          projectId,
        },
        requirements: mergeRequirements(
          preserved.snapshot.requirements,
          previousStore.requirements,
        ),
      },
      execution: {
        generator: 'fssync-cli-refresh',
        generatedAt: new Date().toISOString(),
      },
    };
    associations = preserved.store.associations;
    stagesCompleted.push('living-documentation');
  } catch (error) {
    stagesFailed.push('living-documentation');
    return failPartial({
      projectRoot,
      projectId,
      sourceSnapshotId,
      sourceSnapshotContentHash,
      started,
      stagesCompleted,
      stagesFailed,
      analyzerInvocations,
      artifactGenerationCount,
      artifactReuseCount,
      diagnostics: [
        ...diagnostics,
        `Living Documentation generation failed: ${error instanceof Error ? error.message : String(error)}. Prior artifacts were not overwritten.`,
      ],
      preservedApproved,
      preservedReviewed,
      preservedHuman,
      recoveryActions: [
        'Prior valid artifacts (if any) were preserved.',
        'Run: fssync doctor --project <dir>',
        'Retry: fssync refresh --project <dir>',
      ],
    });
  }

  let tiArtifact: TestIntelligenceArtifact;
  try {
    const discovery = discoverTestsToIntelligence({
      projectRoot,
      projectId,
      sourceSnapshotId,
      sourceSnapshotContentHash,
      frontendRoot: config.frontend.root,
      frontendTsconfig: config.frontend.tsconfig,
      backendRoot: config.backend.root,
      csharpAnalyzer: config.backend.csharpAnalyzer,
    });
    analyzerInvocations += 1;
    stagesCompleted.push('test-intelligence-discovery');

    const associated = associateTestsToIntelligence({
      snapshot: discovery.snapshot,
      documentationEvidence: docsArtifact.snapshot.evidence,
      graph: {
        nodes: graph.nodes.map((n) => ({
          id: n.id,
          type: n.type,
          name: n.name,
          file: n.filePath,
        })),
        edges: graph.edges.map((e) => ({
          source: e.source,
          target: e.target,
          type: e.type,
        })),
      },
      businessRules: docsArtifact.snapshot.businessRules,
      features: docsArtifact.snapshot.features,
      requirements: docsArtifact.snapshot.requirements,
      requirementAssociations: associations,
    });
    stagesCompleted.push('test-intelligence-traceability');

    tiArtifact = {
      snapshot: {
        ...associated.snapshot,
        identity: {
          ...associated.snapshot.identity,
          sourceSnapshotId,
          sourceSnapshotContentHash,
          projectId,
        },
      },
      executionMetadata: {
        analyzedAt: new Date().toISOString(),
        durationMs: Date.now() - started,
      },
    };
  } catch (error) {
    stagesFailed.push('test-intelligence-discovery');
    return failPartial({
      projectRoot,
      projectId,
      sourceSnapshotId,
      sourceSnapshotContentHash,
      started,
      stagesCompleted,
      stagesFailed,
      analyzerInvocations,
      artifactGenerationCount,
      artifactReuseCount,
      diagnostics: [
        ...diagnostics,
        `Test Intelligence generation failed: ${error instanceof Error ? error.message : String(error)}. Documentation was not persisted in this run.`,
      ],
      preservedApproved,
      preservedReviewed,
      preservedHuman,
      recoveryActions: [
        'Prior valid artifacts (if any) were preserved.',
        'Retry: fssync refresh --project <dir>',
      ],
    });
  }

  // Persist only after both stages succeed. Each write is atomic (temp+rename);
  // if the second write fails, docs may be newer than TI — status will report STALE.
  try {
    fs.mkdirSync(path.dirname(docsPath), { recursive: true });
    fs.mkdirSync(path.dirname(tiPath), { recursive: true });
    writeDocumentationArtifactFile(docsPath, docsArtifact, { rootDir: projectRoot });
    artifactGenerationCount += 1;
    writeTestIntelligenceArtifactFile(tiPath, tiArtifact, { rootDir: projectRoot });
    artifactGenerationCount += 1;
    writeAssociations(assocPath, associations);
    writeManifest(manifestPath, projectRoot, {
      schemaVersion: '1.0.0',
      projectId,
      sourceSnapshotId,
      sourceSnapshotContentHash,
      generatedAt: new Date().toISOString(),
      documentationPath: toProjectRelative(projectRoot, docsPath),
      testIntelligencePath: toProjectRelative(projectRoot, tiPath),
      associationsPath: toProjectRelative(projectRoot, assocPath),
      refreshMode: 'FULL_REFRESH',
      analyzerInvocations,
      stagesCompleted,
    });
    stagesCompleted.push('persistence');
  } catch (error) {
    stagesFailed.push('persistence');
    return failPartial({
      projectRoot,
      projectId,
      sourceSnapshotId,
      sourceSnapshotContentHash,
      started,
      stagesCompleted,
      stagesFailed,
      analyzerInvocations,
      artifactGenerationCount,
      artifactReuseCount,
      diagnostics: [
        ...diagnostics,
        `Artifact persistence failed: ${error instanceof Error ? error.message : String(error)}`,
      ],
      preservedApproved,
      preservedReviewed,
      preservedHuman,
      recoveryActions: ['Check disk permissions under .fssync/', 'Retry: fssync refresh --project <dir>'],
    });
  }

  return {
    schemaVersion: '1.0.0',
    ok: true,
    projectRoot,
    projectId,
    sourceSnapshotId,
    sourceSnapshotContentHash,
    mode: 'FULL_REFRESH',
    reason: options.force
      ? 'Forced full refresh regenerated documentation and Test Intelligence from the current source inventory.'
      : 'Generated documentation and Test Intelligence from a consistent source snapshot.',
    documentationPath: toProjectRelative(projectRoot, docsPath),
    testIntelligencePath: toProjectRelative(projectRoot, tiPath),
    associationsPath: toProjectRelative(projectRoot, assocPath),
    manifestPath: toProjectRelative(projectRoot, manifestPath),
    preservedApprovedRequirements: countPreservedApproved(docsArtifact, previousStore.requirements),
    preservedReviewedAssociations: associations.filter(
      (a) => a.reviewStatus === 'accepted' || a.reviewStatus === 'rejected',
    ).length,
    preservedHumanFeatures: docsArtifact.snapshot.features.filter(
      (f) => f.candidateStatus === 'human-defined',
    ).length,
    diagnostics,
    recoveryActions: [],
    metrics: {
      refreshDurationMs: Date.now() - started,
      analyzerInvocations,
      artifactGenerationCount,
      artifactReuseCount,
      stagesCompleted,
      stagesFailed,
    },
    controlledExecution: CONTROLLED_EXECUTION_PUBLIC_ALPHA,
  };
}

export function renderLifecycleRefreshConsole(result: LifecycleRefreshResult): string {
  const lines: string[] = [
    `FullStack Sync AI Refresh (${result.ok ? 'OK' : 'FAILED'})`,
    `Mode: ${result.mode}`,
    `Reason: ${result.reason}`,
    `Project: ${result.projectId}`,
    `Snapshot: ${result.sourceSnapshotId}`,
    `Inventory hash: ${result.sourceSnapshotContentHash}`,
  ];
  if (result.documentationPath) lines.push(`Documentation: ${result.documentationPath}`);
  if (result.testIntelligencePath) lines.push(`Test Intelligence: ${result.testIntelligencePath}`);
  lines.push(
    `Preserved: approvedRequirements=${result.preservedApprovedRequirements} reviewedAssociations=${result.preservedReviewedAssociations} humanFeatures=${result.preservedHumanFeatures}`,
  );
  lines.push(
    `Metrics: duration=${result.metrics.refreshDurationMs}ms analyzers=${result.metrics.analyzerInvocations} generated=${result.metrics.artifactGenerationCount} reused=${result.metrics.artifactReuseCount}`,
  );
  lines.push(`Controlled execution: ${result.controlledExecution}`);
  if (result.diagnostics.length > 0) {
    lines.push('');
    lines.push('Diagnostics:');
    for (const d of result.diagnostics) lines.push(`  - ${d}`);
  }
  if (result.recoveryActions.length > 0) {
    lines.push('');
    lines.push('Recovery:');
    for (const a of result.recoveryActions) lines.push(`  - ${a}`);
  }
  lines.push('');
  return lines.join('\n');
}

function tryLoadDocs(
  filePath: string,
  projectRoot: string,
): DocumentationArtifact | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  try {
    return loadDocumentationArtifactFile(filePath, { rootDir: projectRoot });
  } catch {
    return undefined;
  }
}

function tryLoadTi(
  filePath: string,
  projectRoot: string,
): TestIntelligenceArtifact | undefined {
  if (!fs.existsSync(filePath)) return undefined;
  try {
    return loadTestIntelligenceArtifactFile(filePath, { rootDir: projectRoot });
  } catch {
    return undefined;
  }
}

function loadRequirementStore(
  docs: DocumentationArtifact | undefined,
  assocPath: string,
  projectRoot: string,
): RequirementStore {
  const requirements: ApprovedRequirement[] = docs?.snapshot.requirements
    ? [...docs.snapshot.requirements]
    : [];
  const humanFeatures: FeatureRecord[] = docs?.snapshot.features
    ? docs.snapshot.features.filter((f) => f.candidateStatus === 'human-defined')
    : [];
  let associations: RequirementAssociationRecord[] = [];
  if (fs.existsSync(assocPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(assocPath, 'utf8')) as unknown;
      if (Array.isArray(raw)) {
        associations = raw as RequirementAssociationRecord[];
      } else if (
        raw &&
        typeof raw === 'object' &&
        Array.isArray((raw as { associations?: unknown }).associations)
      ) {
        associations = (raw as { associations: RequirementAssociationRecord[] }).associations;
      }
    } catch {
      // Fail closed on corrupt associations: keep empty and rely on docs snapshot requirements.
      void projectRoot;
    }
  }
  return { requirements, associations, humanFeatures };
}

function mergeRequirements(
  discovered: readonly ApprovedRequirement[],
  stored: readonly ApprovedRequirement[],
): ApprovedRequirement[] {
  const byId = new Map(discovered.map((r) => [r.id, r]));
  for (const req of stored) {
    if (req.status === 'approved' || req.status === 'deprecated' || req.status === 'superseded') {
      byId.set(req.id, req);
    } else if (!byId.has(req.id)) {
      byId.set(req.id, req);
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function countPreservedApproved(
  artifact: DocumentationArtifact,
  previous: readonly ApprovedRequirement[],
): number {
  const prevApproved = previous.filter(
    (r) => r.status === 'approved' || r.status === 'deprecated' || r.status === 'superseded',
  );
  return prevApproved.filter((r) =>
    artifact.snapshot.requirements.some(
      (cur) => cur.id === r.id && cur.status === r.status && cur.revision === r.revision,
    ),
  ).length;
}

function writeAssociations(
  filePath: string,
  associations: readonly RequirementAssociationRecord[],
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ associations }, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmp, filePath);
}

function writeManifest(
  filePath: string,
  projectRoot: string,
  manifest: LifecycleManifest,
): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmp, filePath);
  void projectRoot;
}

function blocked(
  projectRoot: string,
  stage: IntelligenceStage,
  started: number,
  diagnostics: string[],
): LifecycleRefreshResult {
  return {
    schemaVersion: '1.0.0',
    ok: false,
    projectRoot,
    projectId: deriveProjectId(projectRoot),
    sourceSnapshotId: 'none',
    sourceSnapshotContentHash: 'none',
    mode: 'BLOCKED',
    reason: `Refresh blocked at stage: ${stage}`,
    preservedApprovedRequirements: 0,
    preservedReviewedAssociations: 0,
    preservedHumanFeatures: 0,
    diagnostics,
    recoveryActions: diagnostics,
    metrics: {
      refreshDurationMs: Date.now() - started,
      analyzerInvocations: 0,
      artifactGenerationCount: 0,
      artifactReuseCount: 0,
      stagesCompleted: [],
      stagesFailed: [stage],
    },
    controlledExecution: CONTROLLED_EXECUTION_PUBLIC_ALPHA,
  };
}

function failPartial(input: {
  readonly projectRoot: string;
  readonly projectId: string;
  readonly sourceSnapshotId: string;
  readonly sourceSnapshotContentHash: string;
  readonly started: number;
  readonly stagesCompleted: readonly IntelligenceStage[];
  readonly stagesFailed: readonly IntelligenceStage[];
  readonly analyzerInvocations: number;
  readonly artifactGenerationCount: number;
  readonly artifactReuseCount: number;
  readonly diagnostics: readonly string[];
  readonly preservedApproved: number;
  readonly preservedReviewed: number;
  readonly preservedHuman: number;
  readonly recoveryActions: readonly string[];
}): LifecycleRefreshResult {
  return {
    schemaVersion: '1.0.0',
    ok: false,
    projectRoot: input.projectRoot,
    projectId: input.projectId,
    sourceSnapshotId: input.sourceSnapshotId,
    sourceSnapshotContentHash: input.sourceSnapshotContentHash,
    mode: 'PARTIAL_FAILURE',
    reason: 'One or more intelligence stages failed; required artifacts were not marked current.',
    preservedApprovedRequirements: input.preservedApproved,
    preservedReviewedAssociations: input.preservedReviewed,
    preservedHumanFeatures: input.preservedHuman,
    diagnostics: [...input.diagnostics],
    recoveryActions: [...input.recoveryActions],
    metrics: {
      refreshDurationMs: Date.now() - input.started,
      analyzerInvocations: input.analyzerInvocations,
      artifactGenerationCount: input.artifactGenerationCount,
      artifactReuseCount: input.artifactReuseCount,
      stagesCompleted: [...input.stagesCompleted],
      stagesFailed: [...input.stagesFailed],
    },
    controlledExecution: CONTROLLED_EXECUTION_PUBLIC_ALPHA,
  };
}
