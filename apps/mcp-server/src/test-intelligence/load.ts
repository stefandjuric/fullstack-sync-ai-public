import fs from 'node:fs';
import path from 'node:path';
import {
  DOCUMENTATION_SCHEMA_VERSION,
  loadDocumentationArtifactFile,
  type DocumentationSnapshot,
} from '@fssync/docs';
import {
  TEST_INTELLIGENCE_SCHEMA_VERSION,
  loadTestIntelligenceArtifactFile,
  type TestGapReport,
  type TestGenerationResult,
  type TestImpactReport,
  type TestIntelligenceArtifact,
  type TestIntelligenceSnapshot,
  type TestPlan,
} from '@fssync/test-intelligence';
import {
  PassiveExecutionReportError,
  TEST_EXECUTION_SCHEMA_VERSION,
  loadExecutionRunFile,
  type TestExecutionRun,
} from '@fssync/test-execution/passive';
import { resolveProjectPath, ToolInputError } from '../paths.js';
import { TestIntelligenceToolError } from './errors.js';

export const DEFAULT_TI_RELATIVE_PATH = '.fssync/test-intelligence/current.json';
export const DEFAULT_IMPACT_RELATIVE_PATH = '.fssync/test-intelligence/impact-latest.json';
export const DEFAULT_GAP_RELATIVE_PATH = '.fssync/test-intelligence/gaps-latest.json';
export const DEFAULT_PLAN_RELATIVE_PATH = '.fssync/test-intelligence/plan-latest.json';
export const DEFAULT_GENERATION_RELATIVE_PATH = '.fssync/test-intelligence/generation-latest.json';
export const DEFAULT_EXECUTION_RELATIVE_PATH = '.fssync/test-execution/latest.json';
export const DEFAULT_DOCUMENTATION_RELATIVE_PATH = '.fssync/documentation/current.json';

const MAX_ARTIFACT_BYTES = 32 * 1024 * 1024;

export type ArtifactAvailability =
  | 'AVAILABLE_CURRENT'
  | 'AVAILABLE_STALE'
  | 'HISTORICAL'
  | 'MISSING'
  | 'INCOMPATIBLE'
  | 'CORRUPT'
  | 'INCOMPLETE'
  | 'UNSUPPORTED';

export type TiFreshnessState =
  | 'CURRENT'
  | 'STALE'
  | 'HISTORICAL'
  | 'UNKNOWN'
  | 'INCOMPATIBLE'
  | 'INCOMPLETE'
  | 'UNAVAILABLE';

export interface ResolveTiPathsInput {
  readonly projectPath: string;
  readonly testIntelligencePath?: string;
  readonly impactReportPath?: string;
  readonly gapReportPath?: string;
  readonly planPath?: string;
  readonly generationPath?: string;
  readonly executionReportPath?: string;
  readonly documentationPath?: string;
  readonly configPath?: string;
  /** Soft freshness hint: when true, treat mismatched docs/TI snapshot ids as STALE. */
  readonly verifySnapshotAlignment?: boolean;
}

export interface LoadedTestIntelligence {
  readonly projectPath: string;
  readonly artifactPath: string;
  readonly artifact: TestIntelligenceArtifact;
  readonly snapshot: TestIntelligenceSnapshot;
  readonly freshness: TiFreshnessState;
  readonly freshnessNotes: readonly string[];
  readonly availability: ArtifactAvailability;
  readonly documentation?: DocumentationSnapshot;
  readonly documentationPath?: string;
  readonly documentationAvailability: ArtifactAvailability;
}

function assertUnderRoot(projectRoot: string, candidate: string, label: string): void {
  const root = path.resolve(projectRoot);
  const abs = path.resolve(candidate);
  if (abs !== root && !abs.startsWith(root + path.sep)) {
    throw new ToolInputError(`${label} escapes project root: ${abs}`);
  }
  if (abs.includes('\0')) throw new ToolInputError(`${label} contains a null byte.`);
}

export function resolveTiArtifactPath(
  projectRoot: string,
  relativeOrAbsolute: string | undefined,
  fallbackRelative: string,
  label: string,
): string {
  const candidate = relativeOrAbsolute
    ? path.isAbsolute(relativeOrAbsolute)
      ? relativeOrAbsolute
      : path.resolve(projectRoot, relativeOrAbsolute)
    : path.resolve(projectRoot, fallbackRelative);
  assertUnderRoot(projectRoot, candidate, label);
  return candidate;
}

function readJsonFile(filePath: string, label: string): unknown {
  if (!fs.existsSync(filePath)) {
    throw new TestIntelligenceToolError('ARTIFACT_MISSING', `${label} not found at ${filePath}.`);
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    throw new TestIntelligenceToolError('ARTIFACT_CORRUPT', `${label} is not a file: ${filePath}`);
  }
  if (stat.size > MAX_ARTIFACT_BYTES) {
    throw new TestIntelligenceToolError(
      'ARTIFACT_CORRUPT',
      `${label} exceeds the ${MAX_ARTIFACT_BYTES} byte read limit.`,
    );
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  } catch (error) {
    throw new TestIntelligenceToolError(
      'ARTIFACT_CORRUPT',
      `${label} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function loadTestIntelligenceBundle(input: ResolveTiPathsInput): LoadedTestIntelligence {
  const projectPath = resolveProjectPath(input.projectPath);
  const artifactPath = resolveTiArtifactPath(
    projectPath,
    input.testIntelligencePath,
    DEFAULT_TI_RELATIVE_PATH,
    'testIntelligencePath',
  );

  if (!fs.existsSync(artifactPath)) {
    throw new TestIntelligenceToolError(
      'TEST_INTELLIGENCE_UNAVAILABLE',
      `Test Intelligence artifact not found at ${artifactPath}. Run \`fssync refresh --project <dir>\` to generate ${DEFAULT_TI_RELATIVE_PATH}. MCP tools do not run analyzers or regenerate snapshots.`,
    );
  }

  let artifact: TestIntelligenceArtifact;
  try {
    artifact = loadTestIntelligenceArtifactFile(artifactPath, { rootDir: projectPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/schema|incompatible/i.test(message)) {
      throw new TestIntelligenceToolError('TEST_INTELLIGENCE_INCOMPATIBLE', message);
    }
    throw new TestIntelligenceToolError(
      'TEST_INTELLIGENCE_CORRUPT',
      `Failed to load Test Intelligence: ${message}`,
    );
  }

  if (artifact.snapshot.schemaVersion !== TEST_INTELLIGENCE_SCHEMA_VERSION) {
    throw new TestIntelligenceToolError(
      'TEST_INTELLIGENCE_INCOMPATIBLE',
      `Test Intelligence schema ${artifact.snapshot.schemaVersion} is incompatible with ${TEST_INTELLIGENCE_SCHEMA_VERSION}.`,
    );
  }

  const freshnessNotes: string[] = [];
  let freshness: TiFreshnessState = 'UNKNOWN';
  let availability: ArtifactAvailability = 'AVAILABLE_CURRENT';

  const incompletenessSignals = [
    ...(artifact.snapshot.completeness?.limitations ?? []),
    ...(artifact.snapshot.summary?.notes ?? []),
  ];
  if (
    incompletenessSignals.some((l) => /partial|incomplete/i.test(l)) ||
    artifact.snapshot.completeness?.staticDiscovery === 'partial' ||
    artifact.snapshot.completeness?.associations === 'partial'
  ) {
    freshness = 'INCOMPLETE';
    availability = 'INCOMPLETE';
    freshnessNotes.push('Snapshot completeness indicates partial or incomplete analysis.');
  }

  let documentation: DocumentationSnapshot | undefined;
  let documentationPath: string | undefined;
  let documentationAvailability: ArtifactAvailability = 'MISSING';

  const docsCandidate = resolveTiArtifactPath(
    projectPath,
    input.documentationPath,
    DEFAULT_DOCUMENTATION_RELATIVE_PATH,
    'documentationPath',
  );
  if (fs.existsSync(docsCandidate) && fs.statSync(docsCandidate).isFile()) {
    try {
      const docsArtifact = loadDocumentationArtifactFile(docsCandidate, { rootDir: projectPath });
      if (docsArtifact.snapshot.schemaVersion !== DOCUMENTATION_SCHEMA_VERSION) {
        documentationAvailability = 'INCOMPATIBLE';
        freshnessNotes.push(
          `Documentation schema ${docsArtifact.snapshot.schemaVersion} incompatible with ${DOCUMENTATION_SCHEMA_VERSION}.`,
        );
      } else {
        documentation = docsArtifact.snapshot;
        documentationPath = docsCandidate;
        documentationAvailability = 'AVAILABLE_CURRENT';
        if (
          input.verifySnapshotAlignment !== false &&
          documentation.identity.sourceSnapshotId &&
          documentation.identity.sourceSnapshotId !== artifact.snapshot.identity.sourceSnapshotId
        ) {
          freshness = 'STALE';
          availability = 'AVAILABLE_STALE';
          documentationAvailability = 'AVAILABLE_STALE';
          freshnessNotes.push(
            'Documentation sourceSnapshotId differs from Test Intelligence sourceSnapshotId; treat evidence as stale relative to the other artifact.',
          );
        }
      }
    } catch (error) {
      documentationAvailability = 'CORRUPT';
      freshnessNotes.push(
        `Documentation artifact failed to load: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  } else {
    freshnessNotes.push(
      `Documentation artifact optional/missing at ${docsCandidate}; requirement/feature selectors may be incomplete.`,
    );
  }

  if (freshness === 'UNKNOWN') {
    freshness = 'CURRENT';
  }

  return {
    projectPath,
    artifactPath,
    artifact,
    snapshot: artifact.snapshot,
    freshness,
    freshnessNotes,
    availability,
    documentation,
    documentationPath,
    documentationAvailability,
  };
}

export function loadOptionalJsonArtifact<T>(
  projectPath: string,
  relativeOrAbsolute: string | undefined,
  fallbackRelative: string,
  label: string,
  validate: (raw: unknown) => T,
): { readonly path: string; readonly value: T; readonly availability: ArtifactAvailability } | null {
  const resolved = resolveTiArtifactPath(projectPath, relativeOrAbsolute, fallbackRelative, label);
  if (!fs.existsSync(resolved)) return null;
  try {
    const raw = readJsonFile(resolved, label);
    return { path: resolved, value: validate(raw), availability: 'AVAILABLE_CURRENT' };
  } catch (error) {
    if (error instanceof TestIntelligenceToolError) throw error;
    throw new TestIntelligenceToolError(
      'ARTIFACT_CORRUPT',
      `${label} failed validation: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function requireObject(raw: unknown, label: string): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') {
    throw new TestIntelligenceToolError('ARTIFACT_CORRUPT', `${label} must be a JSON object.`);
  }
  return raw as Record<string, unknown>;
}

export function loadOptionalImpactReport(
  projectPath: string,
  reportPath: string | undefined,
  expectedProjectId: string,
): { readonly path: string; readonly report: TestImpactReport; readonly availability: ArtifactAvailability } | null {
  const loaded = loadOptionalJsonArtifact(projectPath, reportPath, DEFAULT_IMPACT_RELATIVE_PATH, 'impactReportPath', (raw) => {
    const obj = requireObject(raw, 'impact report');
    if (obj.schemaVersion !== '1.0.0') {
      throw new TestIntelligenceToolError(
        'ARTIFACT_INCOMPATIBLE',
        `Impact report schema ${String(obj.schemaVersion)} is incompatible.`,
      );
    }
    if (obj.projectId !== expectedProjectId) {
      throw new TestIntelligenceToolError(
        'CROSS_PROJECT_ARTIFACT',
        `Impact report projectId ${String(obj.projectId)} does not match Test Intelligence project ${expectedProjectId}.`,
      );
    }
    return raw as TestImpactReport;
  });
  return loaded ? { path: loaded.path, report: loaded.value, availability: loaded.availability } : null;
}

export function loadOptionalGapReport(
  projectPath: string,
  reportPath: string | undefined,
  expectedProjectId: string,
): { readonly path: string; readonly report: TestGapReport; readonly availability: ArtifactAvailability } | null {
  const loaded = loadOptionalJsonArtifact(projectPath, reportPath, DEFAULT_GAP_RELATIVE_PATH, 'gapReportPath', (raw) => {
    const obj = requireObject(raw, 'gap report');
    if (obj.schemaVersion !== '1.0.0') {
      throw new TestIntelligenceToolError(
        'ARTIFACT_INCOMPATIBLE',
        `Gap report schema ${String(obj.schemaVersion)} is incompatible.`,
      );
    }
    if (obj.projectId !== expectedProjectId) {
      throw new TestIntelligenceToolError(
        'CROSS_PROJECT_ARTIFACT',
        `Gap report projectId ${String(obj.projectId)} does not match Test Intelligence project ${expectedProjectId}.`,
      );
    }
    return raw as TestGapReport;
  });
  return loaded ? { path: loaded.path, report: loaded.value, availability: loaded.availability } : null;
}

export function loadOptionalPlan(
  projectPath: string,
  planPath: string | undefined,
  expectedProjectId: string,
): { readonly path: string; readonly plan: TestPlan; readonly availability: ArtifactAvailability } | null {
  const loaded = loadOptionalJsonArtifact(projectPath, planPath, DEFAULT_PLAN_RELATIVE_PATH, 'planPath', (raw) => {
    const obj = requireObject(raw, 'test plan');
    if (obj.schemaVersion !== '1.0.0') {
      throw new TestIntelligenceToolError(
        'ARTIFACT_INCOMPATIBLE',
        `Plan schema ${String(obj.schemaVersion)} is incompatible.`,
      );
    }
    if (obj.projectId !== expectedProjectId) {
      throw new TestIntelligenceToolError(
        'CROSS_PROJECT_ARTIFACT',
        `Plan projectId ${String(obj.projectId)} does not match Test Intelligence project ${expectedProjectId}.`,
      );
    }
    return raw as TestPlan;
  });
  return loaded ? { path: loaded.path, plan: loaded.value, availability: loaded.availability } : null;
}

export function loadOptionalGenerationResult(
  projectPath: string,
  generationPath: string | undefined,
  expectedProjectId: string,
): {
  readonly path: string;
  readonly result: TestGenerationResult;
  readonly availability: ArtifactAvailability;
} | null {
  const loaded = loadOptionalJsonArtifact(
    projectPath,
    generationPath,
    DEFAULT_GENERATION_RELATIVE_PATH,
    'generationPath',
    (raw) => {
      const obj = requireObject(raw, 'generation result');
      if (obj.schemaVersion !== '1.0.0') {
        throw new TestIntelligenceToolError(
          'ARTIFACT_INCOMPATIBLE',
          `Generation schema ${String(obj.schemaVersion)} is incompatible.`,
        );
      }
      if (obj.projectId !== expectedProjectId) {
        throw new TestIntelligenceToolError(
          'CROSS_PROJECT_ARTIFACT',
          `Generation projectId ${String(obj.projectId)} does not match Test Intelligence project ${expectedProjectId}.`,
        );
      }
      return raw as TestGenerationResult;
    },
  );
  return loaded ? { path: loaded.path, result: loaded.value, availability: loaded.availability } : null;
}

export function loadOptionalExecutionRun(
  projectPath: string,
  executionReportPath: string | undefined,
  expectedProjectId: string,
): {
  readonly path: string;
  readonly run: TestExecutionRun;
  readonly availability: ArtifactAvailability;
} | null {
  const resolved = resolveTiArtifactPath(
    projectPath,
    executionReportPath,
    DEFAULT_EXECUTION_RELATIVE_PATH,
    'executionReportPath',
  );
  if (!fs.existsSync(resolved)) return null;
  try {
    const run = loadExecutionRunFile(resolved, {
      rootDir: projectPath,
      expectedProjectId,
    });
    if (run.schemaVersion !== TEST_EXECUTION_SCHEMA_VERSION) {
      throw new TestIntelligenceToolError(
        'ARTIFACT_INCOMPATIBLE',
        `Execution schema ${run.schemaVersion} is incompatible with ${TEST_EXECUTION_SCHEMA_VERSION}.`,
      );
    }
    return { path: resolved, run, availability: 'AVAILABLE_CURRENT' };
  } catch (error) {
    if (error instanceof PassiveExecutionReportError) {
      const map: Record<PassiveExecutionReportError['code'], TestIntelligenceErrorCodeLike> = {
        MISSING: 'ARTIFACT_MISSING',
        CORRUPT: 'ARTIFACT_CORRUPT',
        INCOMPATIBLE: 'ARTIFACT_INCOMPATIBLE',
        PATH_ESCAPE: 'PATH_ESCAPE',
        OVERSIZE: 'ARTIFACT_CORRUPT',
        CROSS_PROJECT: 'CROSS_PROJECT_ARTIFACT',
      };
      throw new TestIntelligenceToolError(map[error.code], error.message);
    }
    throw error;
  }
}

type TestIntelligenceErrorCodeLike =
  | 'ARTIFACT_MISSING'
  | 'ARTIFACT_CORRUPT'
  | 'ARTIFACT_INCOMPATIBLE'
  | 'PATH_ESCAPE'
  | 'CROSS_PROJECT_ARTIFACT';

export function identityOf(loaded: LoadedTestIntelligence): Record<string, unknown> {
  return {
    projectId: loaded.snapshot.identity.projectId,
    sourceSnapshotId: loaded.snapshot.identity.sourceSnapshotId,
    sourceSnapshotContentHash: loaded.snapshot.identity.sourceSnapshotContentHash,
    schemaVersion: loaded.snapshot.schemaVersion,
    artifactPath: loaded.artifactPath,
    documentationAvailability: loaded.documentationAvailability,
  };
}

export function safetyBanner(): Record<string, unknown> {
  return {
    targetExecutionAuthorized: false,
    proposalAutoApplySupported: false,
    externalLlmInvoked: false,
    analyzerInvoked: false,
    mcpTriggeredExecutionSupported: false,
    requirementSatisfactionClaim: 'unverified',
    f108ExecutionReadiness: 'PARTIAL',
    note: 'Test Intelligence MCP tools are non-executing with respect to target applications. get_test_quality is strictly passive over persisted reports.',
  };
}
