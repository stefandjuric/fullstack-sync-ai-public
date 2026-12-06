import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, type FssyncConfig } from '@fssync/core';
import {
  DOCUMENTATION_SCHEMA_VERSION,
  buildSourceInventory,
  loadDocumentationArtifactFile,
} from '@fssync/docs';
import {
  TEST_INTELLIGENCE_SCHEMA_VERSION,
  loadTestIntelligenceArtifactFile,
} from '@fssync/test-intelligence';
import {
  CONTROLLED_EXECUTION_PUBLIC_ALPHA,
  DEFAULT_ASSOCIATIONS_RELATIVE_PATH,
  DEFAULT_DOCUMENTATION_RELATIVE_PATH,
  DEFAULT_LIFECYCLE_MANIFEST_RELATIVE_PATH,
  DEFAULT_TI_RELATIVE_PATH,
  OPTIONAL_EXECUTION_RELATIVE_PATH,
  resolveUnderProject,
  toProjectRelative,
} from './paths.js';
import type {
  ArtifactAvailability,
  ArtifactStatusEntry,
  LifecycleStatusReport,
} from './types.js';

export interface InspectLifecycleStatusOptions {
  readonly projectRoot: string;
  readonly configPath?: string;
}

const RECOVERY_REFRESH = 'Run: fssync refresh --project <dir>';
const RECOVERY_INIT = 'Run: fssync init --project <dir>';
const RECOVERY_DOCTOR = 'Run: fssync doctor --project <dir>';

/**
 * Inspect Application Intelligence artifact availability and freshness.
 * Does not invoke analyzers, regenerate artifacts, or execute target code.
 */
export function inspectLifecycleStatus(
  options: InspectLifecycleStatusOptions,
): LifecycleStatusReport {
  const started = Date.now();
  const projectRoot = path.resolve(options.projectRoot);
  const configRel = options.configPath ?? 'fssync.config.json';
  const configPath = path.resolve(projectRoot, configRel);
  const recoveryActions: string[] = [];
  const analysisLimitations: string[] = [];
  const artifacts: ArtifactStatusEntry[] = [];

  let config: FssyncConfig | undefined;
  let configOk = false;
  if (!fs.existsSync(configPath)) {
    recoveryActions.push(RECOVERY_INIT);
    recoveryActions.push(RECOVERY_DOCTOR);
  } else {
    try {
      config = loadConfig(configPath);
      configOk = true;
    } catch (error) {
      analysisLimitations.push(
        `Invalid configuration: ${error instanceof Error ? error.message : String(error)}`,
      );
      recoveryActions.push(RECOVERY_DOCTOR);
    }
  }

  const projectId = deriveProjectId(projectRoot, config);
  const frontendRoot = config?.frontend.root ?? './apps/web';
  const backendRoot = config?.backend.root;
  const openApiPath = config?.backend.openapi ?? './openapi.json';

  let workingTreeInventoryHash: string | undefined;
  if (configOk && config) {
    try {
      const inventory = buildSourceInventory({
        projectRoot,
        sourceSnapshotId: 'working-tree',
        frontendRoot: config.frontend.root,
        backendRoot: config.backend.root,
        openApiPath: config.backend.openapi,
        configPath: configRel,
      });
      workingTreeInventoryHash = inventory.inventoryContentHash;
    } catch (error) {
      analysisLimitations.push(
        `Working-tree inventory unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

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
  const execPath = resolveUnderProject(
    projectRoot,
    undefined,
    OPTIONAL_EXECUTION_RELATIVE_PATH,
    'executionReportPath',
  );

  const docsEntry = inspectDocumentation(docsPath, projectRoot, projectId, workingTreeInventoryHash);
  artifacts.push(docsEntry);
  if (docsEntry.availability === 'MISSING' || docsEntry.availability === 'AVAILABLE_STALE') {
    pushUnique(recoveryActions, RECOVERY_REFRESH);
  } else if (
    docsEntry.availability === 'CORRUPT' ||
    docsEntry.availability === 'INCOMPATIBLE' ||
    docsEntry.availability === 'INCOMPLETE'
  ) {
    pushUnique(recoveryActions, RECOVERY_REFRESH);
    analysisLimitations.push(...docsEntry.notes);
  }

  const tiEntry = inspectTestIntelligence(
    tiPath,
    projectRoot,
    projectId,
    workingTreeInventoryHash,
    docsEntry,
  );
  artifacts.push(tiEntry);
  if (
    tiEntry.availability === 'MISSING' ||
    tiEntry.availability === 'AVAILABLE_STALE' ||
    tiEntry.availability === 'CORRUPT' ||
    tiEntry.availability === 'INCOMPATIBLE' ||
    tiEntry.availability === 'INCOMPLETE'
  ) {
    pushUnique(recoveryActions, RECOVERY_REFRESH);
  }

  artifacts.push(inspectOptionalJsonFile('associations', assocPath, projectRoot));
  artifacts.push(inspectOptionalJsonFile('lifecycle-manifest', manifestPath, projectRoot));
  artifacts.push({
    kind: 'execution-report-passive',
    path: toProjectRelative(projectRoot, execPath),
    availability: fs.existsSync(execPath) ? 'AVAILABLE_CURRENT' : 'MISSING',
    notes: [
      'Passive execution reports are optional. Controlled target execution remains DISABLED_FOR_PUBLIC_ALPHA.',
    ],
  });

  if (!configOk) {
    pushUnique(recoveryActions, RECOVERY_INIT);
  }

  const mcpDocs = mapMcpUsability(docsEntry.availability);
  const mcpTi = mapMcpUsability(tiEntry.availability);

  const report: LifecycleStatusReport = {
    schemaVersion: '1.0.0',
    projectRoot,
    projectId,
    configPath: toProjectRelative(projectRoot, configPath),
    configOk,
    stack: {
      frontendRoot,
      ...(backendRoot ? { backendRoot } : {}),
      openApiPath,
      ...(config?.backend.csharpAnalyzer ? { csharpAnalyzer: config.backend.csharpAnalyzer } : {}),
    },
    capabilities: {
      contractScan: configOk,
      dependencyGraph: configOk,
      livingDocumentation: configOk,
      testIntelligence: configOk,
      passiveExecutionReports: true,
      controlledExecution: CONTROLLED_EXECUTION_PUBLIC_ALPHA,
      mcpUsableWhenArtifactsCurrent: true,
    },
    workingTreeInventoryHash,
    artifacts,
    mcpUsability: {
      documentationTools: mcpDocs,
      testIntelligenceTools: mcpTi,
      note:
        'MCP usability reflects local artifact readiness for the nineteen production tools. It is not public-release readiness.',
    },
    recoveryActions,
    analysisLimitations,
    metrics: {
      statusDurationMs: Date.now() - started,
      analyzerInvocations: 0,
      outputBytes: 0,
    },
    publicReleaseReadiness: 'NOT_READY',
  };

  return report;
}

export function renderLifecycleStatusConsole(report: LifecycleStatusReport): string {
  const lines: string[] = [
    `FullStack Sync AI Status`,
    `Project: ${report.projectId}`,
    `Config:  ${report.configPath} (${report.configOk ? 'ok' : 'missing/invalid'})`,
    `Stack:   frontend=${report.stack.frontendRoot}` +
      (report.stack.backendRoot ? ` backend=${report.stack.backendRoot}` : '') +
      ` openapi=${report.stack.openApiPath}`,
    `Inventory hash: ${report.workingTreeInventoryHash ?? '(unavailable)'}`,
    `Controlled execution: ${report.capabilities.controlledExecution}`,
    `Public release readiness: ${report.publicReleaseReadiness}`,
    '',
    'Artifacts:',
  ];
  for (const a of report.artifacts) {
    lines.push(`  [${a.availability}] ${a.kind} @ ${a.path}`);
    for (const note of a.notes.slice(0, 3)) {
      lines.push(`    - ${note}`);
    }
    if (a.recoveryAction) {
      lines.push(`    recovery: ${a.recoveryAction}`);
    }
  }
  lines.push('');
  lines.push(
    `MCP docs tools: ${report.mcpUsability.documentationTools} | MCP TI tools: ${report.mcpUsability.testIntelligenceTools}`,
  );
  if (report.recoveryActions.length > 0) {
    lines.push('');
    lines.push('Recovery:');
    for (const action of report.recoveryActions) {
      lines.push(`  - ${action}`);
    }
  }
  if (report.analysisLimitations.length > 0) {
    lines.push('');
    lines.push('Limitations:');
    for (const lim of report.analysisLimitations.slice(0, 8)) {
      lines.push(`  - ${lim}`);
    }
  }
  lines.push('');
  lines.push(
    `Metrics: status=${report.metrics.statusDurationMs}ms analyzers=${report.metrics.analyzerInvocations}`,
  );
  lines.push('');
  return lines.join('\n');
}

function inspectDocumentation(
  filePath: string,
  projectRoot: string,
  projectId: string,
  workingTreeHash: string | undefined,
): ArtifactStatusEntry {
  const rel = toProjectRelative(projectRoot, filePath);
  if (!fs.existsSync(filePath)) {
    return {
      kind: 'documentation',
      path: rel,
      availability: 'MISSING',
      notes: ['Living Documentation artifact is missing.'],
      recoveryAction: RECOVERY_REFRESH,
    };
  }
  try {
    const artifact = loadDocumentationArtifactFile(filePath, { rootDir: projectRoot });
    const snap = artifact.snapshot;
    if (snap.schemaVersion !== DOCUMENTATION_SCHEMA_VERSION) {
      return {
        kind: 'documentation',
        path: rel,
        availability: 'INCOMPATIBLE',
        schemaVersion: snap.schemaVersion,
        projectId: snap.identity.projectId,
        sourceSnapshotId: snap.identity.sourceSnapshotId,
        sourceSnapshotContentHash: snap.identity.sourceSnapshotContentHash,
        notes: [
          `Schema ${snap.schemaVersion} incompatible with ${DOCUMENTATION_SCHEMA_VERSION}.`,
        ],
        recoveryAction: RECOVERY_REFRESH,
      };
    }
    if (snap.identity.projectId && snap.identity.projectId !== projectId) {
      return {
        kind: 'documentation',
        path: rel,
        availability: 'INCOMPATIBLE',
        schemaVersion: snap.schemaVersion,
        projectId: snap.identity.projectId,
        sourceSnapshotId: snap.identity.sourceSnapshotId,
        notes: [
          `Artifact projectId ${snap.identity.projectId} does not match expected ${projectId}.`,
        ],
        recoveryAction: RECOVERY_REFRESH,
      };
    }
    const notes: string[] = [];
    let availability: ArtifactAvailability = 'AVAILABLE_CURRENT';
    if (snap.analysisLimitations.some((l) => /partial|incomplete/i.test(l))) {
      availability = 'INCOMPLETE';
      notes.push('Analysis limitations indicate partial or incomplete documentation.');
    }
    const storedHash = snap.identity.sourceSnapshotContentHash;
    if (workingTreeHash && storedHash && storedHash !== workingTreeHash) {
      if (availability === 'INCOMPLETE') {
        notes.push('Analysis limitations indicate partial or incomplete documentation.');
      }
      availability = 'AVAILABLE_STALE';
      notes.push('Working-tree inventory hash differs from documentation sourceSnapshotContentHash.');
    } else if (workingTreeHash && storedHash && storedHash === workingTreeHash) {
      notes.push('Working-tree inventory hash matches documentation.');
    } else if (!storedHash) {
      notes.push('Documentation lacks sourceSnapshotContentHash; freshness cannot be proven.');
      if (availability === 'AVAILABLE_CURRENT') availability = 'AVAILABLE_STALE';
    }
    return {
      kind: 'documentation',
      path: rel,
      availability,
      schemaVersion: snap.schemaVersion,
      projectId: snap.identity.projectId,
      sourceSnapshotId: snap.identity.sourceSnapshotId,
      sourceSnapshotContentHash: storedHash,
      notes,
      recoveryAction:
        availability === 'AVAILABLE_CURRENT' ? undefined : RECOVERY_REFRESH,
    };
  } catch (error) {
    return {
      kind: 'documentation',
      path: rel,
      availability: 'CORRUPT',
      notes: [`Failed to load documentation: ${error instanceof Error ? error.message : String(error)}`],
      recoveryAction: RECOVERY_REFRESH,
    };
  }
}

function inspectTestIntelligence(
  filePath: string,
  projectRoot: string,
  projectId: string,
  workingTreeHash: string | undefined,
  docsEntry: ArtifactStatusEntry,
): ArtifactStatusEntry {
  const rel = toProjectRelative(projectRoot, filePath);
  if (!fs.existsSync(filePath)) {
    return {
      kind: 'test-intelligence',
      path: rel,
      availability: 'MISSING',
      notes: ['Test Intelligence artifact is missing.'],
      recoveryAction: RECOVERY_REFRESH,
    };
  }
  try {
    const artifact = loadTestIntelligenceArtifactFile(filePath, { rootDir: projectRoot });
    const snap = artifact.snapshot;
    if (snap.schemaVersion !== TEST_INTELLIGENCE_SCHEMA_VERSION) {
      return {
        kind: 'test-intelligence',
        path: rel,
        availability: 'INCOMPATIBLE',
        schemaVersion: snap.schemaVersion,
        projectId: snap.identity.projectId,
        sourceSnapshotId: snap.identity.sourceSnapshotId,
        sourceSnapshotContentHash: snap.identity.sourceSnapshotContentHash,
        notes: [
          `Schema ${snap.schemaVersion} incompatible with ${TEST_INTELLIGENCE_SCHEMA_VERSION}.`,
        ],
        recoveryAction: RECOVERY_REFRESH,
      };
    }
    if (snap.identity.projectId && snap.identity.projectId !== projectId) {
      return {
        kind: 'test-intelligence',
        path: rel,
        availability: 'INCOMPATIBLE',
        schemaVersion: snap.schemaVersion,
        projectId: snap.identity.projectId,
        sourceSnapshotId: snap.identity.sourceSnapshotId,
        notes: [
          `Artifact projectId ${snap.identity.projectId} does not match expected ${projectId}.`,
        ],
        recoveryAction: RECOVERY_REFRESH,
      };
    }
    const notes: string[] = [];
    let availability: ArtifactAvailability = 'AVAILABLE_CURRENT';
    if (
      snap.completeness?.staticDiscovery === 'partial' ||
      snap.completeness?.associations === 'partial' ||
      (snap.completeness?.limitations ?? []).some((l) => /partial|incomplete/i.test(l))
    ) {
      availability = 'INCOMPLETE';
      notes.push('Test Intelligence completeness indicates partial analysis.');
    }
    const storedHash = snap.identity.sourceSnapshotContentHash;
    if (workingTreeHash && storedHash && storedHash !== workingTreeHash) {
      if (availability === 'INCOMPLETE') {
        notes.push('Test Intelligence completeness indicates partial analysis.');
      }
      availability = 'AVAILABLE_STALE';
      notes.push('Working-tree inventory hash differs from Test Intelligence sourceSnapshotContentHash.');
    } else if (workingTreeHash && storedHash && storedHash === workingTreeHash) {
      notes.push('Working-tree inventory hash matches Test Intelligence.');
    } else if (!storedHash) {
      notes.push('Test Intelligence lacks sourceSnapshotContentHash; freshness cannot be proven.');
      if (availability === 'AVAILABLE_CURRENT') availability = 'AVAILABLE_STALE';
    }
    if (
      docsEntry.sourceSnapshotId &&
      snap.identity.sourceSnapshotId &&
      docsEntry.sourceSnapshotId !== snap.identity.sourceSnapshotId &&
      docsEntry.availability !== 'MISSING' &&
      docsEntry.availability !== 'CORRUPT'
    ) {
      availability = 'AVAILABLE_STALE';
      notes.push(
        'Documentation and Test Intelligence sourceSnapshotId differ; treat as stale relative to each other.',
      );
    }
    return {
      kind: 'test-intelligence',
      path: rel,
      availability,
      schemaVersion: snap.schemaVersion,
      projectId: snap.identity.projectId,
      sourceSnapshotId: snap.identity.sourceSnapshotId,
      sourceSnapshotContentHash: storedHash,
      notes,
      recoveryAction:
        availability === 'AVAILABLE_CURRENT' ? undefined : RECOVERY_REFRESH,
    };
  } catch (error) {
    return {
      kind: 'test-intelligence',
      path: rel,
      availability: 'CORRUPT',
      notes: [
        `Failed to load Test Intelligence: ${error instanceof Error ? error.message : String(error)}`,
      ],
      recoveryAction: RECOVERY_REFRESH,
    };
  }
}

function inspectOptionalJsonFile(
  kind: ArtifactStatusEntry['kind'],
  filePath: string,
  projectRoot: string,
): ArtifactStatusEntry {
  const rel = toProjectRelative(projectRoot, filePath);
  if (!fs.existsSync(filePath)) {
    return {
      kind,
      path: rel,
      availability: 'MISSING',
      notes: [`Optional ${kind} artifact is missing.`],
    };
  }
  try {
    JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      kind,
      path: rel,
      availability: 'AVAILABLE_CURRENT',
      notes: [`${kind} JSON parses successfully (existence check only).`],
    };
  } catch (error) {
    return {
      kind,
      path: rel,
      availability: 'CORRUPT',
      notes: [`${kind} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`],
    };
  }
}

function mapMcpUsability(availability: ArtifactAvailability): ArtifactAvailability {
  if (availability === 'AVAILABLE_CURRENT') return 'AVAILABLE_CURRENT';
  if (availability === 'AVAILABLE_STALE' || availability === 'INCOMPLETE') return availability;
  if (availability === 'MISSING') return 'MISSING';
  if (availability === 'INCOMPATIBLE') return 'INCOMPATIBLE';
  if (availability === 'CORRUPT') return 'CORRUPT';
  return availability;
}

export function deriveProjectId(projectRoot: string, config?: FssyncConfig): string {
  const base = path.basename(path.resolve(projectRoot));
  const safe = base.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
  if (config?.frontend.root) {
    return `proj:${safe}`;
  }
  return `proj:${safe}`;
}

function pushUnique(list: string[], value: string): void {
  if (!list.includes(value)) list.push(value);
}
