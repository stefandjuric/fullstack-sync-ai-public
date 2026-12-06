import fs from 'node:fs';
import path from 'node:path';
import type { FssyncConfig } from './config.js';

export type DiscoveryStatus = 'confirmed' | 'ambiguous' | 'incomplete' | 'unsupported';

export type DiscoveryConfidence = 'confirmed' | 'likely';

export interface FrontendCandidate {
  /** Project-relative POSIX path (e.g. "." or "apps/web"). */
  readonly root: string;
  /** Project-relative tsconfig path if found inside or adjacent to this root. */
  readonly tsconfig?: string;
  readonly confidence: DiscoveryConfidence;
  readonly signals: readonly string[];
  readonly tsFileCount: number;
}

export interface OpenApiCandidate {
  /** Project-relative POSIX path. */
  readonly path: string;
  readonly openapiVersion: string;
  readonly operationCount: number;
  readonly confidence: DiscoveryConfidence;
}

export interface InvalidOpenApiCandidate {
  readonly path: string;
  readonly reason: string;
}

export interface BackendContextMarker {
  readonly kind: 'aspnet-csproj' | 'dotnet-sln' | 'nestjs-package';
  readonly path: string;
  readonly note: string;
}

export interface BackendCandidate {
  /** Project-relative POSIX path (e.g. "apps/api"). */
  readonly root: string;
  readonly framework: 'nestjs' | 'aspnet-core';
  readonly confidence: DiscoveryConfidence;
  readonly tsconfig?: string;
  readonly signals: readonly string[];
}

export interface UnsupportedFrameworkSignal {
  readonly root: string;
  readonly framework: string;
  readonly detail: string;
}

export interface ProjectDiscoveryResult {
  readonly projectRoot: string;
  readonly status: DiscoveryStatus;
  readonly isMonorepo: boolean;
  readonly workspaceManifests: readonly string[];
  readonly existingConfigPath?: string;
  readonly existingConfigValid?: boolean;
  readonly existingConfigError?: string;
  readonly frontendCandidates: readonly FrontendCandidate[];
  readonly backendCandidates?: readonly BackendCandidate[];
  readonly detectedFrontendFrameworks?: readonly string[];
  readonly detectedBackendFrameworks?: readonly string[];
  readonly openapiCandidates: readonly OpenApiCandidate[];
  readonly invalidOpenApiCandidates: readonly InvalidOpenApiCandidate[];
  readonly backendContextMarkers: readonly BackendContextMarker[];
  readonly unsupportedSignals: readonly UnsupportedFrameworkSignal[];
  readonly missingRequirements: readonly string[];
  readonly guidance: readonly string[];
  /** Populated ONLY when status === 'confirmed' (unambiguous single frontend + single OpenAPI). */
  readonly suggestedConfig?: FssyncConfig;
}

const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'coverage',
  'vendor',
  'generated',
  'bin',
  'obj',
  '.turbo',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
]);

const MAX_WALK_DEPTH = 6;
const MAX_JSON_INSPECT_BYTES = 5 * 1024 * 1024;
const OPENAPI_NAME_HINT = /(openapi|swagger|api[-_.]?spec|api[-_.]?schema|contract).*\.json$/i;
const SENSITIVE_FILE_RE = /(^\.env(\.|$)|secret|credential|private[_-]?key|\.pem$|\.key$)/i;

function toPosixRelative(projectRoot: string, target: string): string {
  const rel = path.relative(projectRoot, target).replaceAll('\\', '/');
  return rel === '' ? '.' : rel;
}

function isInsideRoot(realRoot: string, candidatePath: string): boolean {
  let realCandidate: string;
  try {
    realCandidate = fs.realpathSync(candidatePath);
  } catch {
    return false;
  }
  const rel = path.relative(realRoot, realCandidate);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function countTsFiles(dir: string, realRoot: string, depth = 0): number {
  if (depth > 4) return 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let count = 0;
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name)) continue;
      count += countTsFiles(full, realRoot, depth + 1);
      if (count >= 25) return count;
    } else if (
      entry.isFile() &&
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.(test|spec|d)\.(ts|tsx)$/.test(entry.name)
    ) {
      if (isInsideRoot(realRoot, full)) count += 1;
      if (count >= 25) return count;
    }
  }
  return count;
}

interface PackageJsonShape {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  workspaces?: unknown;
}

function readPackageJson(filePath: string): PackageJsonShape | undefined {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 512 * 1024) return undefined;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as PackageJsonShape) : undefined;
  } catch {
    return undefined;
  }
}

function inspectOpenApiJson(
  filePath: string,
  relPath: string,
): { valid?: OpenApiCandidate; invalid?: InvalidOpenApiCandidate } {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return {};
  }
  if (!stat.isFile() || stat.size === 0 || stat.size > MAX_JSON_INSPECT_BYTES) return {};

  const looksNamedLikeOpenApi = OPENAPI_NAME_HINT.test(path.basename(filePath));
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return {};
  }
  // Quick pre-filter for non-named JSON files to avoid parsing arbitrary large JSON files.
  if (!looksNamedLikeOpenApi && !raw.includes('"openapi"') && !raw.includes('"swagger"')) {
    return {};
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    if (looksNamedLikeOpenApi) {
      return {
        invalid: {
          path: relPath,
          reason: `Malformed JSON (${error instanceof Error ? error.message : 'parse error'}).`,
        },
      };
    }
    return {};
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.swagger === 'string') {
    return {
      invalid: {
        path: relPath,
        reason: `Swagger ${obj.swagger} detected; FullStack Sync AI currently supports OpenAPI 3.x JSON only.`,
      },
    };
  }
  if (typeof obj.openapi !== 'string') {
    if (looksNamedLikeOpenApi) {
      return {
        invalid: {
          path: relPath,
          reason: 'JSON file name looks like OpenAPI, but top-level "openapi" version string is missing.',
        },
      };
    }
    return {};
  }
  if (!obj.openapi.startsWith('3.')) {
    return {
      invalid: {
        path: relPath,
        reason: `Unsupported OpenAPI version "${obj.openapi}". Expected 3.x.`,
      },
    };
  }
  const pathsObj = obj.paths;
  if (!pathsObj || typeof pathsObj !== 'object' || Array.isArray(pathsObj)) {
    return {
      invalid: {
        path: relPath,
        reason: 'OpenAPI 3.x document is missing a valid "paths" object.',
      },
    };
  }
  const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);
  let operationCount = 0;
  for (const item of Object.values(pathsObj as Record<string, unknown>)) {
    if (!item || typeof item !== 'object') continue;
    for (const key of Object.keys(item as Record<string, unknown>)) {
      if (methods.has(key.toLowerCase())) operationCount += 1;
    }
  }
  return {
    valid: {
      path: relPath,
      openapiVersion: obj.openapi,
      operationCount,
      confidence: looksNamedLikeOpenApi ? 'confirmed' : 'likely',
    },
  };
}

/**
 * Safely discovers supported React/TypeScript frontend roots and local OpenAPI 3.x JSON
 * artifacts inside `projectRoot` without executing application code, following symlinks
 * outside `projectRoot`, or inspecting parent/home directories.
 */
export function discoverProject(projectRoot: string): ProjectDiscoveryResult {
  const absRoot = path.resolve(projectRoot);
  if (!fs.existsSync(absRoot) || !fs.statSync(absRoot).isDirectory()) {
    return {
      projectRoot: absRoot,
      status: 'unsupported',
      isMonorepo: false,
      workspaceManifests: [],
      frontendCandidates: [],
      openapiCandidates: [],
      invalidOpenApiCandidates: [],
      backendContextMarkers: [],
      unsupportedSignals: [],
      missingRequirements: [`Project directory does not exist: ${absRoot}`],
      guidance: ['Pass an existing project directory with --project <dir>.'],
    };
  }
  const realRoot = fs.realpathSync(absRoot);

  const workspaceManifests: string[] = [];
  const frontendCandidates: FrontendCandidate[] = [];
  const backendCandidates: BackendCandidate[] = [];
  const detectedFrontendFrameworks = new Set<string>();
  const detectedBackendFrameworks = new Set<string>();
  const openapiCandidates: OpenApiCandidate[] = [];
  const invalidOpenApiCandidates: InvalidOpenApiCandidate[] = [];
  const backendContextMarkers: BackendContextMarker[] = [];
  const unsupportedSignals: UnsupportedFrameworkSignal[] = [];

  let existingConfigPath: string | undefined;
  let existingConfigValid: boolean | undefined;
  let existingConfigError: string | undefined;

  const rootConfig = path.join(realRoot, 'fssync.config.json');
  if (fs.existsSync(rootConfig) && isInsideRoot(realRoot, rootConfig)) {
    existingConfigPath = 'fssync.config.json';
    try {
      const parsed = JSON.parse(fs.readFileSync(rootConfig, 'utf8')) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && parsed.frontend && parsed.backend) {
        existingConfigValid = true;
      } else {
        existingConfigValid = false;
        existingConfigError = 'Existing fssync.config.json is missing required frontend/backend fields.';
      }
    } catch (error) {
      existingConfigValid = false;
      existingConfigError = error instanceof Error ? error.message : 'Invalid JSON';
    }
  }

  const rootPkg = readPackageJson(path.join(realRoot, 'package.json'));
  if (fs.existsSync(path.join(realRoot, 'pnpm-workspace.yaml'))) {
    workspaceManifests.push('pnpm-workspace.yaml');
  }
  if (rootPkg?.workspaces !== undefined) {
    workspaceManifests.push('package.json#workspaces');
  }

  const visitedDirs = new Set<string>();
  const walk = (dir: string, depth: number): void => {
    if (depth > MAX_WALK_DEPTH) return;
    let realDir: string;
    try {
      realDir = fs.realpathSync(dir);
    } catch {
      return;
    }
    if (!isInsideRoot(realRoot, realDir) || visitedDirs.has(realDir)) return;
    visitedDirs.add(realDir);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    const relDir = toPosixRelative(realRoot, dir);
    const names = new Set(entries.map((e) => e.name));

    // Check package.json at this directory for React/TS or unsupported frameworks.
    if (names.has('package.json')) {
      const pkgPath = path.join(dir, 'package.json');
      const pkg = readPackageJson(pkgPath);
      if (pkg) {
        const deps = { ...pkg.dependencies, ...pkg.devDependencies };
        const hasReact = 'react' in deps || 'react-dom' in deps || 'next' in deps;
        const hasReactNative = 'react-native' in deps || 'expo' in deps;
        const hasTanStackQuery = '@tanstack/react-query' in deps || 'react-query' in deps;
        const hasNest = '@nestjs/common' in deps || '@nestjs/core' in deps;
        const hasTs = 'typescript' in deps || names.has('tsconfig.json');
        const hasSrcDir = names.has('src');
        const tsCount = hasSrcDir
          ? countTsFiles(path.join(dir, 'src'), realRoot)
          : countTsFiles(dir, realRoot, 2);

        const unsupportedOnly: string[] = [];
        if ('vue' in deps || 'nuxt' in deps) unsupportedOnly.push('Vue/Nuxt');
        if ('@angular/core' in deps) unsupportedOnly.push('Angular');
        if ('svelte' in deps) unsupportedOnly.push('Svelte');
        if (hasReactNative) unsupportedOnly.push('React Native');

        const isWorkspaceRootOnly = relDir === '.' && workspaceManifests.length > 0 && !hasReact && !hasNest;

        if (hasNest && !hasReact) {
          detectedBackendFrameworks.add('nestjs');
          const beSignals = ['package.json:@nestjs/common'];
          if ('@nestjs/swagger' in deps) beSignals.push('package.json:@nestjs/swagger');
          if ('class-validator' in deps) beSignals.push('package.json:class-validator');
          if (names.has('tsconfig.json')) beSignals.push('tsconfig.json');
          backendCandidates.push({
            root: relDir,
            framework: 'nestjs',
            confidence: tsCount > 0 ? 'confirmed' : 'likely',
            ...(names.has('tsconfig.json')
              ? { tsconfig: relDir === '.' ? 'tsconfig.json' : `${relDir}/tsconfig.json` }
              : {}),
            signals: beSignals,
          });
          backendContextMarkers.push({
            kind: 'nestjs-package',
            path: relDir === '.' ? 'package.json' : `${relDir}/package.json`,
            note: 'Detected NestJS backend package; supported by static TypeScript NestJS analyzer.',
          });
        } else if (hasReact && !hasReactNative && (hasTs || tsCount > 0)) {
          detectedFrontendFrameworks.add('react');
          detectedFrontendFrameworks.add('typescript');
          if (hasTanStackQuery) detectedFrontendFrameworks.add('tanstack-query');
          const signals: string[] = [];
          if ('react' in deps) signals.push('package.json:react');
          if ('next' in deps) signals.push('package.json:next');
          if ('vite' in deps) signals.push('package.json:vite');
          if (hasTanStackQuery) signals.push('package.json:@tanstack/react-query');
          if (names.has('tsconfig.json')) signals.push('tsconfig.json');
          if (tsCount > 0) signals.push(`ts/tsx-files:${tsCount}${tsCount >= 25 ? '+' : ''}`);
          frontendCandidates.push({
            root: relDir,
            ...(names.has('tsconfig.json')
              ? { tsconfig: relDir === '.' ? 'tsconfig.json' : `${relDir}/tsconfig.json` }
              : {}),
            confidence: tsCount > 0 && names.has('tsconfig.json') ? 'confirmed' : 'likely',
            signals,
            tsFileCount: tsCount,
          });
        } else if (!isWorkspaceRootOnly && unsupportedOnly.length > 0 && (!hasReact || hasReactNative)) {
          unsupportedSignals.push({
            root: relDir,
            framework: unsupportedOnly.join(', '),
            detail: `Detected ${unsupportedOnly.join(', ')}; FullStack Sync AI currently supports React web (TypeScript), TanStack Query, NestJS, and an ASP.NET Core static subset.`,
          });
        } else if (!isWorkspaceRootOnly && hasTs && tsCount > 0 && hasSrcDir && !hasReact) {
          detectedFrontendFrameworks.add('typescript');
          // Plain TypeScript frontend/library candidate (likely, not confirmed React)
          frontendCandidates.push({
            root: relDir,
            ...(names.has('tsconfig.json')
              ? { tsconfig: relDir === '.' ? 'tsconfig.json' : `${relDir}/tsconfig.json` }
              : {}),
            confidence: 'likely',
            signals: ['tsconfig.json', `ts/tsx-files:${tsCount}${tsCount >= 25 ? '+' : ''}`],
            tsFileCount: tsCount,
          });
        }
      }
    } else if (names.has('tsconfig.json') && names.has('src')) {
      const tsCount = countTsFiles(path.join(dir, 'src'), realRoot);
      if (tsCount > 0) {
        frontendCandidates.push({
          root: relDir,
          tsconfig: relDir === '.' ? 'tsconfig.json' : `${relDir}/tsconfig.json`,
          confidence: 'likely',
          signals: ['tsconfig.json', `ts/tsx-files:${tsCount}${tsCount >= 25 ? '+' : ''}`],
          tsFileCount: tsCount,
        });
      }
    }

    // Check Python/Ruby/Go-only non-JS root markers
    if (
      relDir === '.' &&
      (names.has('pyproject.toml') || names.has('requirements.txt')) &&
      !names.has('package.json')
    ) {
      unsupportedSignals.push({
        root: '.',
        framework: 'Python',
        detail: 'Detected Python project without a React/TypeScript frontend.',
      });
    }

    // Inspect files in this directory
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink()) continue;
      if (SENSITIVE_FILE_RE.test(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const relFile = toPosixRelative(realRoot, full);
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        if (entry.name.endsWith('.json') && entry.name !== 'package.json' && entry.name !== 'package-lock.json' && entry.name !== 'tsconfig.json' && entry.name !== 'fssync.config.json') {
          const inspected = inspectOpenApiJson(full, relFile);
          if (inspected.valid) openapiCandidates.push(inspected.valid);
          if (inspected.invalid) invalidOpenApiCandidates.push(inspected.invalid);
        } else if (entry.name.endsWith('.csproj')) {
          detectedBackendFrameworks.add('aspnet-core');
          backendCandidates.push({
            root: relDir,
            framework: 'aspnet-core',
            confidence: 'likely',
            signals: [`csproj:${relFile}`],
          });
          backendContextMarkers.push({
            kind: 'aspnet-csproj',
            path: relFile,
            note: 'Detected ASP.NET Core project marker (OpenAPI 3.x JSON + narrowly scoped static C# subset supported; full semantic C# analysis requires a future Roslyn bridge).',
          });
        } else if (entry.name.endsWith('.sln')) {
          backendContextMarkers.push({
            kind: 'dotnet-sln',
            path: relFile,
            note: 'Informational .NET solution marker only.',
          });
        }
      }
    }
  };

  walk(realRoot, 0);

  // Deduplicate nested frontend roots if parent is workspace root without React and child has React.
  const sortedFrontends = [...frontendCandidates].sort((a, b) => a.root.localeCompare(b.root));
  const sortedOpenApi = [...openapiCandidates].sort((a, b) => a.path.localeCompare(b.path));
  const isMonorepo =
    workspaceManifests.length > 0 ||
    sortedFrontends.length > 1 ||
    (sortedFrontends.some((f) => f.root !== '.') && backendContextMarkers.length > 0);

  const missingRequirements: string[] = [];
  const guidance: string[] = [];
  let status: DiscoveryStatus;
  let suggestedConfig: FssyncConfig | undefined;

  if (sortedFrontends.length === 0) {
    status = 'unsupported';
    missingRequirements.push('No supported React/TypeScript frontend root was detected.');
    if (unsupportedSignals.length > 0) {
      guidance.push(
        `Detected unsupported frontend/runtime stack (${unsupportedSignals.map((s) => s.framework).join(', ')}). FullStack Sync AI currently supports React/TypeScript frontends and local OpenAPI 3.x JSON contracts.`,
      );
    } else {
      guidance.push(
        'Ensure your project contains a React/TypeScript frontend directory with .ts/.tsx source files and a tsconfig.json, or specify frontend.root manually in fssync.config.json.',
      );
    }
  } else if (sortedOpenApi.length === 0) {
    status = 'incomplete';
    missingRequirements.push('No valid local OpenAPI 3.x JSON contract file was detected.');
    if (invalidOpenApiCandidates.length > 0) {
      guidance.push(
        `Found invalid or unsupported OpenAPI candidate(s): ${invalidOpenApiCandidates.map((c) => `${c.path} (${c.reason})`).join('; ')}.`,
      );
    }
    guidance.push(
      'Export a local OpenAPI 3.x JSON document (for example ./openapi.json) and point backend.openapi to it in fssync.config.json.',
    );
  } else if (sortedFrontends.length > 1 || sortedOpenApi.length > 1) {
    status = 'ambiguous';
    if (sortedFrontends.length > 1) {
      guidance.push(
        `Multiple frontend roots detected (${sortedFrontends.map((f) => f.root).join(', ')}). Choose one explicitly for frontend.root in fssync.config.json rather than letting a tool guess.`,
      );
    }
    if (sortedOpenApi.length > 1) {
      guidance.push(
        `Multiple OpenAPI 3.x JSON artifacts detected (${sortedOpenApi.map((o) => o.path).join(', ')}). Choose one explicitly for backend.openapi in fssync.config.json.`,
      );
    }
  } else {
    status = 'confirmed';
    const fe = sortedFrontends[0]!;
    const oa = sortedOpenApi[0]!;
    const nestBackends = backendCandidates.filter((b) => b.framework === 'nestjs');
    const singleNest = nestBackends.length === 1 && backendCandidates.length === 1 ? nestBackends[0] : undefined;
    suggestedConfig = {
      frontend: {
        root: fe.root === '.' ? '.' : `./${fe.root}`,
        ...(fe.tsconfig ? { tsconfig: `./${fe.tsconfig}` } : {}),
      },
      backend: {
        openapi: `./${oa.path}`,
        ...(singleNest
          ? {
              root: singleNest.root === '.' ? '.' : `./${singleNest.root}`,
              framework: 'nestjs' as const,
              ...(singleNest.tsconfig ? { tsconfig: `./${singleNest.tsconfig}` } : {}),
            }
          : {}),
      },
      output: {
        format: 'console',
      },
    };
    guidance.push(
      `Detected frontend "${suggestedConfig.frontend.root}" and OpenAPI ${oa.openapiVersion} contract "${suggestedConfig.backend.openapi}" (${oa.operationCount} operations)${singleNest ? ` plus NestJS backend "${suggestedConfig.backend.root}"` : ''}.`,
    );
  }

  return {
    projectRoot: absRoot,
    status,
    isMonorepo,
    workspaceManifests,
    ...(existingConfigPath ? { existingConfigPath } : {}),
    ...(existingConfigValid !== undefined ? { existingConfigValid } : {}),
    ...(existingConfigError ? { existingConfigError } : {}),
    frontendCandidates: sortedFrontends,
    backendCandidates: [...backendCandidates].sort((a, b) => a.root.localeCompare(b.root)),
    detectedFrontendFrameworks: [...detectedFrontendFrameworks].sort(),
    detectedBackendFrameworks: [...detectedBackendFrameworks].sort(),
    openapiCandidates: sortedOpenApi,
    invalidOpenApiCandidates,
    backendContextMarkers,
    unsupportedSignals,
    missingRequirements,
    guidance,
    ...(suggestedConfig ? { suggestedConfig } : {}),
  };
}
