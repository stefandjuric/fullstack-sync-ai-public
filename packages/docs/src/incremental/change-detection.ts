import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ApprovedRequirement } from '../types.js';
import type {
  DocumentationChangeSet,
  SourceFileFingerprint,
  SourceInventory,
} from './types.js';
import { DOCUMENTATION_UPDATE_SCHEMA_VERSION, type InvalidationReason } from './types.js';

const SKIP_DIR_NAMES = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'bin',
  'obj',
  '.local',
  'coverage',
]);

const SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.cs',
  '.json',
]);

export interface DetectSourceChangesOptions {
  readonly projectRoot: string;
  readonly currentSourceSnapshotId: string;
  readonly previousSourceSnapshotId: string;
  readonly previousInventory?: SourceInventory;
  /** When previous inventory is omitted, treat all current files as baseline-identical only if hashes match this map. */
  readonly previousFileHashes?: Readonly<Record<string, string>>;
  readonly frontendRoot?: string;
  readonly backendRoot?: string;
  readonly openApiPath?: string;
  readonly configPath?: string;
  readonly previousAnalyzerVersions?: Readonly<Record<string, string>>;
  readonly currentAnalyzerVersions?: Readonly<Record<string, string>>;
  readonly previousExtractionSettingsHash?: string;
  readonly currentExtractionSettingsHash?: string;
  readonly previousRequirements?: readonly ApprovedRequirement[];
  readonly currentRequirements?: readonly ApprovedRequirement[];
  readonly previousFrameworkCompatibility?: string;
  readonly currentFrameworkCompatibility?: string;
}

/**
 * Content-hash inventory of documentation-relevant inputs.
 * Does not use mtime as the source of truth. Supports untracked / dirty trees.
 */
export function buildSourceInventory(options: {
  readonly projectRoot: string;
  readonly sourceSnapshotId: string;
  readonly frontendRoot?: string;
  readonly backendRoot?: string;
  readonly openApiPath?: string;
  readonly configPath?: string;
}): SourceInventory {
  const projectRoot = path.resolve(options.projectRoot);
  const files: SourceFileFingerprint[] = [];

  const configRel = toPosix(
    path.relative(projectRoot, path.resolve(projectRoot, options.configPath ?? 'fssync.config.json')),
  );
  pushFile(files, projectRoot, configRel, 'project-config');

  if (options.openApiPath) {
    const openApiRel = toPosix(
      path.relative(projectRoot, path.resolve(projectRoot, options.openApiPath)),
    );
    pushFile(files, projectRoot, openApiRel, 'openapi');
  }

  if (options.frontendRoot) {
    walkCollect(
      files,
      projectRoot,
      path.resolve(projectRoot, options.frontendRoot),
      'frontend-source',
    );
  }
  if (options.backendRoot) {
    walkCollect(
      files,
      projectRoot,
      path.resolve(projectRoot, options.backendRoot),
      'backend-source',
    );
  }

  // Tests adjacent to backend (*.Tests) when present under project root
  const testsDir = path.join(projectRoot, 'api.Tests');
  if (fs.existsSync(testsDir)) {
    walkCollect(files, projectRoot, testsDir, 'test-source');
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    projectRoot,
    sourceSnapshotId: options.sourceSnapshotId,
    files,
    inventoryContentHash: hashInventory(files),
  };
}

export function detectDocumentationSourceChanges(
  options: DetectSourceChangesOptions,
): DocumentationChangeSet {
  const current = buildSourceInventory({
    projectRoot: options.projectRoot,
    sourceSnapshotId: options.currentSourceSnapshotId,
    frontendRoot: options.frontendRoot,
    backendRoot: options.backendRoot,
    openApiPath: options.openApiPath,
    configPath: options.configPath,
  });

  const previousMap = new Map<string, string>();
  if (options.previousInventory) {
    for (const f of options.previousInventory.files) {
      previousMap.set(f.path, f.contentHash);
    }
  } else if (options.previousFileHashes) {
    for (const [p, h] of Object.entries(options.previousFileHashes)) {
      previousMap.set(toPosix(p), h);
    }
  }

  const currentMap = new Map(current.files.map((f) => [f.path, f.contentHash]));
  const addedFiles: string[] = [];
  const modifiedFiles: string[] = [];
  const deletedFiles: string[] = [];

  for (const [p, h] of currentMap) {
    const prev = previousMap.get(p);
    if (prev === undefined) addedFiles.push(p);
    else if (prev !== h) modifiedFiles.push(p);
  }
  for (const p of previousMap.keys()) {
    if (!currentMap.has(p)) deletedFiles.push(p);
  }

  addedFiles.sort((a, b) => a.localeCompare(b));
  modifiedFiles.sort((a, b) => a.localeCompare(b));
  deletedFiles.sort((a, b) => a.localeCompare(b));

  const renames = detectReliableRenames(deletedFiles, addedFiles, previousMap, currentMap);

  const renamedFrom = new Set(renames.map((r) => r.fromPath));
  const renamedTo = new Set(renames.map((r) => r.toPath));
  const addedMinusRename = addedFiles.filter((p) => !renamedTo.has(p));
  const deletedMinusRename = deletedFiles.filter((p) => !renamedFrom.has(p));

  const kindByPath = new Map(current.files.map((f) => [f.path, f.kind]));
  // Previous-only paths: infer kind from extension / name
  for (const p of deletedFiles) {
    if (!kindByPath.has(p)) kindByPath.set(p, inferKind(p));
  }

  const changedOpenApi =
    touchesKind(modifiedFiles, kindByPath, 'openapi') ||
    touchesKind(addedMinusRename, kindByPath, 'openapi') ||
    touchesKind(deletedMinusRename, kindByPath, 'openapi') ||
    renames.some((r) => inferKind(r.fromPath) === 'openapi' || inferKind(r.toPath) === 'openapi');

  const changedProjectConfig =
    touchesKind(modifiedFiles, kindByPath, 'project-config') ||
    touchesKind(addedMinusRename, kindByPath, 'project-config') ||
    touchesKind(deletedMinusRename, kindByPath, 'project-config');

  const changedAnalysisConfig = changedProjectConfig; // fssync.config carries analysis settings today

  const changedAnalyzerVersions = !sameRecord(
    options.previousAnalyzerVersions ?? {},
    options.currentAnalyzerVersions ?? {},
  );

  const changedExtractionSettings =
    (options.previousExtractionSettingsHash ?? '') !==
    (options.currentExtractionSettingsHash ?? '');

  const changedRequirementRevisions = !sameRequirementRevisions(
    options.previousRequirements ?? [],
    options.currentRequirements ?? [],
  );

  const changedFrameworkCompatibility =
    (options.previousFrameworkCompatibility ?? '') !==
    (options.currentFrameworkCompatibility ?? '');

  const reasons: InvalidationReason[] = [];
  if (addedMinusRename.length > 0) reasons.push('source-file-added');
  if (modifiedFiles.length > 0) reasons.push('source-content-changed');
  if (deletedMinusRename.length > 0) reasons.push('source-file-deleted');
  if (renames.length > 0) reasons.push('source-file-renamed');
  if (changedOpenApi) reasons.push('openapi-changed');
  if (changedProjectConfig) reasons.push('project-config-changed');
  if (changedAnalysisConfig) reasons.push('analysis-config-changed');
  if (changedAnalyzerVersions) reasons.push('analyzer-version-changed');
  if (changedExtractionSettings) reasons.push('extraction-settings-changed');
  if (changedRequirementRevisions) reasons.push('requirement-revision-changed');
  if (changedFrameworkCompatibility) reasons.push('analyzer-version-changed');

  return {
    schemaVersion: DOCUMENTATION_UPDATE_SCHEMA_VERSION,
    previousSourceSnapshotId: options.previousSourceSnapshotId,
    currentSourceSnapshotId: options.currentSourceSnapshotId,
    previousInventoryContentHash: options.previousInventory?.inventoryContentHash,
    currentInventoryContentHash: current.inventoryContentHash,
    addedFiles: addedMinusRename,
    modifiedFiles,
    deletedFiles: deletedMinusRename,
    renames,
    changedOpenApi,
    changedProjectConfig,
    changedAnalysisConfig,
    changedAnalyzerVersions,
    changedExtractionSettings,
    changedRequirementRevisions,
    changedFrameworkCompatibility,
    reasons: unique(reasons),
  };
}

function detectReliableRenames(
  deletedFiles: readonly string[],
  addedFiles: readonly string[],
  previousMap: ReadonlyMap<string, string>,
  currentMap: ReadonlyMap<string, string>,
): DocumentationChangeSet['renames'] {
  const deletedByHash = new Map<string, string[]>();
  for (const p of deletedFiles) {
    const h = previousMap.get(p);
    if (!h) continue;
    const list = deletedByHash.get(h) ?? [];
    list.push(p);
    deletedByHash.set(h, list);
  }
  const addedByHash = new Map<string, string[]>();
  for (const p of addedFiles) {
    const h = currentMap.get(p);
    if (!h) continue;
    const list = addedByHash.get(h) ?? [];
    list.push(p);
    addedByHash.set(h, list);
  }

  const renames: Array<{
    fromPath: string;
    toPath: string;
    contentHash: string;
    confidence: 'high';
  }> = [];
  for (const [hash, fromPaths] of deletedByHash) {
    const toPaths = addedByHash.get(hash);
    if (!toPaths) continue;
    if (fromPaths.length !== 1 || toPaths.length !== 1) continue; // ambiguous — skip
    renames.push({
      fromPath: fromPaths[0]!,
      toPath: toPaths[0]!,
      contentHash: hash,
      confidence: 'high',
    });
  }
  return renames.sort((a, b) => a.fromPath.localeCompare(b.fromPath));
}

function walkCollect(
  out: SourceFileFingerprint[],
  projectRoot: string,
  absDir: string,
  kind: SourceFileFingerprint['kind'],
): void {
  if (!fs.existsSync(absDir)) return;
  const stack = [absDir];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIR_NAMES.has(entry.name)) continue;
        stack.push(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!SOURCE_EXTENSIONS.has(ext)) continue;
      if (ext === '.json' && !/tsconfig|openapi|package|fssync\.config/i.test(entry.name)) {
        // keep openapi/tsconfig; skip random json under source trees unless named
        if (!/openapi/i.test(entry.name) && !/tsconfig/i.test(entry.name)) continue;
      }
      const rel = toPosix(path.relative(projectRoot, abs));
      if (rel.startsWith('..')) continue;
      pushFile(out, projectRoot, rel, kind === 'frontend-source' && /\.test\./.test(entry.name)
        ? 'test-source'
        : kind);
    }
  }
}

function pushFile(
  out: SourceFileFingerprint[],
  projectRoot: string,
  relPosix: string,
  kind: SourceFileFingerprint['kind'],
): void {
  const abs = path.join(projectRoot, ...relPosix.split('/'));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return;
  if (out.some((f) => f.path === relPosix)) return;
  const raw = fs.readFileSync(abs);
  out.push({
    path: relPosix,
    contentHash: createHash('sha256').update(raw).digest('hex'),
    kind,
  });
}

function hashInventory(files: readonly SourceFileFingerprint[]): string {
  const h = createHash('sha256');
  for (const f of files) {
    h.update(f.path);
    h.update('\0');
    h.update(f.contentHash);
    h.update('\0');
    h.update(f.kind);
    h.update('\n');
  }
  return h.digest('hex');
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function inferKind(p: string): SourceFileFingerprint['kind'] {
  if (/fssync\.config\.json$/i.test(p)) return 'project-config';
  if (/openapi/i.test(p)) return 'openapi';
  if (/\.cs$/i.test(p)) return 'backend-source';
  if (/\.tests?\./i.test(p) || /\/tests?\//i.test(p)) return 'test-source';
  if (/\.(ts|tsx|js|jsx)$/i.test(p)) return 'frontend-source';
  return 'other';
}

function touchesKind(
  paths: readonly string[],
  kindByPath: ReadonlyMap<string, SourceFileFingerprint['kind']>,
  kind: SourceFileFingerprint['kind'],
): boolean {
  return paths.some((p) => (kindByPath.get(p) ?? inferKind(p)) === kind);
}

function sameRecord(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const keys = unique([...Object.keys(a), ...Object.keys(b)]);
  return keys.every((k) => a[k] === b[k]);
}

function sameRequirementRevisions(
  a: readonly ApprovedRequirement[],
  b: readonly ApprovedRequirement[],
): boolean {
  const key = (r: ApprovedRequirement) => `${r.id}@${r.revision}:${r.status}:${r.statement}`;
  const sa = a.map(key).sort();
  const sb = b.map(key).sort();
  if (sa.length !== sb.length) return false;
  return sa.every((v, i) => v === sb[i]);
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}
