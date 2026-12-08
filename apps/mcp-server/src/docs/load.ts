import fs from 'node:fs';
import path from 'node:path';
import {
  buildSourceInventory,
  DOCUMENTATION_SCHEMA_VERSION,
  loadDocumentationArtifactFile,
  type DocumentationArtifact,
  type DocumentationSnapshot,
  type RequirementAssociationRecord,
  type SourceInventory,
} from '@fssync/docs';
import { resolveProjectPath, ToolInputError } from '../paths.js';
import { DocumentationToolError } from './errors.js';

export const DEFAULT_DOCUMENTATION_RELATIVE_PATH = '.fssync/documentation/current.json';
export const DEFAULT_ASSOCIATIONS_RELATIVE_PATH = '.fssync/documentation/associations.json';
export const DEFAULT_BASELINE_RELATIVE_PATH = '.fssync/documentation/baseline.json';
export const DEFAULT_DRIFT_RELATIVE_PATH = '.fssync/documentation/latest-drift.json';

const MAX_ARTIFACT_BYTES = 32 * 1024 * 1024;

export type DocumentationFreshnessState =
  | 'CURRENT'
  | 'STALE'
  | 'PARTIALLY_ANALYZED'
  | 'UNAVAILABLE'
  | 'INCOMPATIBLE'
  | 'UNKNOWN';

export interface LoadedDocumentation {
  readonly projectPath: string;
  readonly artifactPath: string;
  readonly artifact: DocumentationArtifact;
  readonly snapshot: DocumentationSnapshot;
  readonly associations: readonly RequirementAssociationRecord[];
  readonly associationsPath?: string;
  readonly inventory?: SourceInventory;
  readonly freshness: DocumentationFreshnessState;
  readonly freshnessNotes: readonly string[];
  readonly staleEvidenceCount: number;
  readonly unresolvedObservationCount: number;
}

export interface ResolveDocsPathsInput {
  readonly projectPath: string;
  readonly documentationPath?: string;
  readonly associationsPath?: string;
  readonly baselineDocumentationPath?: string;
  readonly driftReportPath?: string;
  readonly frontendRoot?: string;
  readonly backendRoot?: string;
  readonly openApiPath?: string;
  readonly configPath?: string;
  /** When true, compute working-tree inventory for freshness (read-only; no analyzer). */
  readonly verifyWorkingTree?: boolean;
}

/**
 * Resolve a documentation artifact path under the project root.
 * Rejects path escape and oversized / invalid files.
 */
export function resolveDocumentationArtifactPath(
  projectRoot: string,
  relativeOrAbsolute: string | undefined,
  fallbackRelative: string,
): string {
  const candidate = relativeOrAbsolute
    ? path.isAbsolute(relativeOrAbsolute)
      ? relativeOrAbsolute
      : path.resolve(projectRoot, relativeOrAbsolute)
    : path.resolve(projectRoot, fallbackRelative);
  assertUnderRoot(projectRoot, candidate, 'documentationPath');
  return candidate;
}

export function loadDocumentationBundle(input: ResolveDocsPathsInput): LoadedDocumentation {
  const projectPath = resolveProjectPath(input.projectPath);
  const artifactPath = resolveDocumentationArtifactPath(
    projectPath,
    input.documentationPath,
    DEFAULT_DOCUMENTATION_RELATIVE_PATH,
  );

  if (!fs.existsSync(artifactPath)) {
    throw new DocumentationToolError(
      'DOCUMENTATION_UNAVAILABLE',
      `Documentation artifact not found at ${artifactPath}. Run \`fssync refresh --project <dir>\` to generate ${DEFAULT_DOCUMENTATION_RELATIVE_PATH}. Read-only MCP tools do not regenerate documentation or invoke analyzers.`,
    );
  }

  const stat = fs.statSync(artifactPath);
  if (!stat.isFile()) {
    throw new DocumentationToolError('INVALID_ARTIFACT', `Documentation path is not a file: ${artifactPath}`);
  }
  if (stat.size > MAX_ARTIFACT_BYTES) {
    throw new DocumentationToolError(
      'INVALID_ARTIFACT',
      `Documentation artifact exceeds the ${MAX_ARTIFACT_BYTES} byte read limit.`,
    );
  }

  let artifact: DocumentationArtifact;
  try {
    artifact = loadDocumentationArtifactFile(artifactPath, { rootDir: projectPath });
  } catch (error) {
    throw new DocumentationToolError(
      'INVALID_ARTIFACT',
      `Failed to load documentation: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (artifact.snapshot.schemaVersion !== DOCUMENTATION_SCHEMA_VERSION) {
    throw new DocumentationToolError(
      'DOCUMENTATION_INCOMPATIBLE',
      `Documentation schema ${artifact.snapshot.schemaVersion} is incompatible with ${DOCUMENTATION_SCHEMA_VERSION}.`,
    );
  }

  const associationsPath = input.associationsPath
    ? resolveDocumentationArtifactPath(
        projectPath,
        input.associationsPath,
        DEFAULT_ASSOCIATIONS_RELATIVE_PATH,
      )
    : path.join(projectPath, DEFAULT_ASSOCIATIONS_RELATIVE_PATH);

  let associations: RequirementAssociationRecord[] = [];
  let resolvedAssociationsPath: string | undefined;
  if (fs.existsSync(associationsPath) && fs.statSync(associationsPath).isFile()) {
    try {
      const raw = JSON.parse(fs.readFileSync(associationsPath, 'utf8')) as unknown;
      if (Array.isArray(raw)) {
        associations = raw as RequirementAssociationRecord[];
        resolvedAssociationsPath = associationsPath;
      } else if (raw && typeof raw === 'object' && Array.isArray((raw as { associations?: unknown }).associations)) {
        associations = (raw as { associations: RequirementAssociationRecord[] }).associations;
        resolvedAssociationsPath = associationsPath;
      }
    } catch {
      throw new DocumentationToolError(
        'INVALID_ARTIFACT',
        `Associations file is not valid JSON: ${associationsPath}`,
      );
    }
  }

  const freshnessNotes: string[] = [];
  let freshness: DocumentationFreshnessState = 'UNKNOWN';
  let inventory: SourceInventory | undefined;

  const staleEvidenceCount = artifact.snapshot.evidence.filter((e) => e.freshness === 'stale').length;
  const unresolvedObservationCount = artifact.snapshot.businessRules.filter(
    (r) =>
      r.observationClassification === 'unresolved' ||
      r.observationClassification === 'unknown' ||
      r.category === 'unresolved',
  ).length;

  if (artifact.snapshot.analysisLimitations.some((l) => /partial|incomplete/i.test(l))) {
    freshness = 'PARTIALLY_ANALYZED';
    freshnessNotes.push('Snapshot analysis limitations indicate partial or incomplete analysis.');
  }

  if (input.verifyWorkingTree !== false) {
    try {
      inventory = buildSourceInventory({
        projectRoot: projectPath,
        sourceSnapshotId: 'working-tree',
        frontendRoot: input.frontendRoot,
        backendRoot: input.backendRoot,
        openApiPath: input.openApiPath,
        configPath: input.configPath ?? 'fssync.config.json',
      });
      const stored = artifact.snapshot.identity.sourceSnapshotContentHash;
      if (stored && stored === inventory.inventoryContentHash) {
        freshness = freshness === 'PARTIALLY_ANALYZED' ? 'PARTIALLY_ANALYZED' : 'CURRENT';
        freshnessNotes.push('Working-tree inventory hash matches documentation sourceSnapshotContentHash.');
      } else if (stored) {
        freshness = 'STALE';
        freshnessNotes.push(
          'Working-tree inventory hash differs from documentation sourceSnapshotContentHash; documentation is stale relative to current inputs.',
        );
      } else {
        freshnessNotes.push(
          'Documentation lacks sourceSnapshotContentHash; freshness cannot be proven from inventory alone.',
        );
        if (freshness === 'UNKNOWN') freshness = 'UNKNOWN';
      }
    } catch (error) {
      freshnessNotes.push(
        `Working-tree inventory unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  if (staleEvidenceCount > 0 && freshness === 'CURRENT') {
    freshness = 'STALE';
    freshnessNotes.push(`${staleEvidenceCount} evidence records are marked stale.`);
  }

  return {
    projectPath,
    artifactPath,
    artifact,
    snapshot: artifact.snapshot,
    associations,
    associationsPath: resolvedAssociationsPath,
    inventory,
    freshness,
    freshnessNotes,
    staleEvidenceCount,
    unresolvedObservationCount,
  };
}

export function loadOptionalBaseline(
  projectPath: string,
  baselinePath: string | undefined,
): DocumentationSnapshot | null {
  const resolved = resolveDocumentationArtifactPath(
    projectPath,
    baselinePath,
    DEFAULT_BASELINE_RELATIVE_PATH,
  );
  if (!fs.existsSync(resolved)) return null;
  try {
    return loadDocumentationArtifactFile(resolved, { rootDir: projectPath }).snapshot;
  } catch (error) {
    throw new DocumentationToolError(
      'INVALID_ARTIFACT',
      `Baseline documentation failed to load: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function loadOptionalDriftReport(
  projectPath: string,
  driftPath: string | undefined,
): Record<string, unknown> | null {
  const resolved = resolveDocumentationArtifactPath(
    projectPath,
    driftPath,
    DEFAULT_DRIFT_RELATIVE_PATH,
  );
  if (!fs.existsSync(resolved)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(resolved, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object') {
      throw new DocumentationToolError('INVALID_ARTIFACT', 'Drift report is not a JSON object.');
    }
    return raw as Record<string, unknown>;
  } catch (error) {
    if (error instanceof DocumentationToolError) throw error;
    throw new DocumentationToolError(
      'INVALID_ARTIFACT',
      `Drift report failed to load: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function assertUnderRoot(projectRoot: string, candidate: string, label: string): void {
  const root = path.resolve(projectRoot);
  const abs = path.resolve(candidate);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new ToolInputError(`${label} escapes project root: ${abs}`);
  }
  if (abs.includes('\0')) throw new ToolInputError(`${label} contains a null byte.`);
}
