import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GRAPH_SCHEMA_VERSION, type GraphEdge, type GraphNode } from '@fssync/graph';
import { parseOpenApi } from '@fssync/openapi';
import {
  analyzeFrontend,
  analyzeNestJsBackend,
  analyzeStructure,
  analyzeTanStackQuery,
  countDiagnosticClassifications,
  listFrontendFiles,
  type DiagnosticClassification,
  type DiagnosticClassificationCounts,
} from '@fssync/react-analyzer';
import type { ApiGraphOmission } from './api-graph.js';
import { evaluateCalls } from './compare.js';
import type { BackendFrameworkConfig } from './config.js';
import {
  addAspNetCoreToGraph,
  addNestJsToGraph,
  addTanStackQueryToGraph,
  analyzeAspNetCore,
  type AdapterDiagnostic,
  type FrameworkId,
} from './frameworks/index.js';
import { analyzeOptions, resolveScanLayout, type ScanProjectOptions } from './scan.js';
import { buildCodeDependencyGraph } from './structure-graph.js';

/**
 * Start and exclusive end of a function, hook, or component.
 * Module spans are omitted. This is not part of graph schema 1.1.0.
 */
export interface SymbolSpan {
  nodeId: string;
  file: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

export interface ProjectGraphDiagnostic {
  source: 'structure' | 'api-link' | 'framework';
  file: string;
  line: number;
  column: number;
  reason: string;
  detail: string;
  /** Present for structural diagnostics. API-link diagnostics do not use it. */
  classification?: DiagnosticClassification;
  classificationEvidence?: string[];
}

export interface FrameworkCoverageSummary {
  readonly activeAdapters: readonly FrameworkId[];
  readonly backendFramework: 'nestjs' | 'aspnet-core' | 'none';
  readonly backendNodesAdded: number;
  readonly backendEdgesAdded: number;
  readonly unifiedOperations: number;
  readonly tanstackDetected: boolean;
  readonly cacheNodesAdded: number;
  readonly cacheEdgesAdded: number;
  readonly frameworkDiagnosticsCount: number;
}

/**
 * Serializable dependency graph for one project.
 *
 * Paths on nodes, omissions, and diagnostics are project-relative. This
 * snapshot does not include the project directory or the config path.
 */
export interface ProjectGraphSnapshot {
  schemaVersion: typeof GRAPH_SCHEMA_VERSION;
  analysisDurationMs: number;
  nodeCount: number;
  edgeCount: number;
  linkedCalls: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  omissions: ApiGraphOmission[];
  diagnostics: ProjectGraphDiagnostic[];
  /**
   * Counts for structural diagnostics only. API-link diagnostics stay separate
   * and are not included.
   */
  diagnosticCounts: DiagnosticClassificationCounts;
  /**
   * Spans for functions, hooks, and components. Absent when the caller built a
   * snapshot without structure. Not stored in the graph document.
   */
  symbolSpans?: readonly SymbolSpan[];
  /**
   * SHA-256 hex digests of scanned frontend (and optional backend) files keyed by
   * project-relative POSIX path. Not stored in graph schema 1.1.0; used for source
   * snippet freshness verification.
   */
  fileHashes?: Readonly<Record<string, string>>;
  /**
   * Optional framework-aware cross-layer coverage metadata (absent when no backend
   * or TanStack Query framework extensions were active). Not part of graph schema 1.1.0.
   */
  frameworkCoverage?: FrameworkCoverageSummary;
}

export function detectConfiguredBackendFramework(
  projectRoot: string,
  backendRootRel: string | undefined,
  configured: BackendFrameworkConfig | undefined,
): 'nestjs' | 'aspnet-core' | 'none' {
  if (!backendRootRel || configured === 'none') return 'none';
  const backendRoot = path.resolve(projectRoot, backendRootRel);
  if (!fs.existsSync(backendRoot) || !fs.statSync(backendRoot).isDirectory()) return 'none';
  if (configured === 'nestjs' || configured === 'aspnet-core') return configured;

  const pkgPath = path.join(backendRoot, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if ('@nestjs/common' in deps || '@nestjs/core' in deps) return 'nestjs';
    } catch {
      // fall through to file inspection
    }
  }

  let hasCs = false;
  let hasTs = false;
  const checkEntries = (dir: string, depth = 0): void => {
    if (depth > 3 || (hasCs && hasTs)) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (['node_modules', '.git', 'dist', 'bin', 'obj', 'build'].includes(e.name)) continue;
        checkEntries(path.join(dir, e.name), depth + 1);
      } else if (e.isFile()) {
        if (e.name.endsWith('.cs') || e.name.endsWith('.csproj')) hasCs = true;
        if (e.name.endsWith('.ts') && !e.name.endsWith('.d.ts')) hasTs = true;
      }
    }
  };
  checkEntries(backendRoot);
  if (hasCs && !hasTs) return 'aspnet-core';
  if (hasTs) return 'nestjs';
  return 'none';
}

/**
 * Hashes the config, OpenAPI file, tsconfig, scanned frontend files, and optional
 * backend source files so the MCP graph cache invalidates cleanly on any change.
 */
export function projectGraphFingerprint(options: ScanProjectOptions, configPath: string): string {
  const layout = resolveScanLayout(options);
  const hash = createHash('sha256');
  hash.update('config\0');
  hash.update(fs.readFileSync(configPath));
  hash.update('\0openapi\0');
  hash.update(fs.readFileSync(layout.openapiPath));
  hash.update('\0tsconfig\0');
  if (layout.tsconfigPath) hash.update(fs.readFileSync(layout.tsconfigPath));
  const files = listFrontendFiles(layout.frontendRoot, layout.include, layout.exclude)
    .map((file) => ({
      relative: path.relative(layout.projectRoot, file).split(path.sep).join('/'),
      file,
    }))
    .sort((left, right) => left.relative.localeCompare(right.relative));
  for (const entry of files) {
    hash.update('\0file\0');
    hash.update(entry.relative);
    hash.update('\0');
    hash.update(fs.readFileSync(entry.file));
  }

  const backendFw = detectConfiguredBackendFramework(
    layout.projectRoot,
    options.config.backend.root,
    options.config.backend.framework,
  );
  if (backendFw === 'nestjs' && options.config.backend.root) {
    const backendRoot = path.resolve(layout.projectRoot, options.config.backend.root);
    const beFiles = listFrontendFiles(
      backendRoot,
      options.config.backend.include,
      options.config.backend.exclude,
    )
      .map((file) => ({
        relative: path.relative(layout.projectRoot, file).split(path.sep).join('/'),
        file,
      }))
      .sort((left, right) => left.relative.localeCompare(right.relative));
    for (const entry of beFiles) {
      hash.update('\0backend-file\0');
      hash.update(entry.relative);
      hash.update('\0');
      hash.update(fs.readFileSync(entry.file));
    }
  } else if (backendFw === 'aspnet-core' && options.config.backend.root) {
    const backendRoot = path.resolve(layout.projectRoot, options.config.backend.root);
    const aspnet = analyzeAspNetCore({
      projectRoot: layout.projectRoot,
      backendRoot,
      csharpAnalyzer: options.config.backend.csharpAnalyzer ?? 'auto',
    });
    hash.update('\0aspnet-mode\0');
    hash.update(aspnet.analyzerMode);
    for (const rel of aspnet.filesScanned) {
      hash.update('\0backend-cs\0');
      hash.update(rel);
      hash.update('\0');
      hash.update(fs.readFileSync(path.resolve(layout.projectRoot, rel)));
    }
  }

  return hash.digest('hex');
}

/**
 * Builds the code dependency graph for a project, enriched with TanStack Query cache
 * relationships (when detected) and optional NestJS / ASP.NET Core backend cross-layer
 * relationships (when `backend.root` is configured).
 */
export function buildProjectDependencyGraph(options: ScanProjectOptions): ProjectGraphSnapshot {
  const started = Date.now();
  const layout = resolveScanLayout(options);
  const contract = parseOpenApi(fs.readFileSync(layout.openapiPath, 'utf8'));
  const target = analyzeOptions(layout);
  const calls = analyzeFrontend(target);
  const structure = analyzeStructure(target);
  const result = buildCodeDependencyGraph(structure, evaluateCalls(contract, calls.calls));

  const mergedFileHashes: Record<string, string> = { ...(structure.fileHashes ?? {}) };
  const frameworkDiagnostics: AdapterDiagnostic[] = [];
  const activeAdapters: FrameworkId[] = ['react', 'typescript'];

  // TanStack Query enrichment (only adds nodes/edges when @tanstack/react-query is detected)
  const tanstack = analyzeTanStackQuery(target);
  let cacheNodesAdded = 0;
  let cacheEdgesAdded = 0;
  if (tanstack.detected) {
    activeAdapters.push('tanstack-query');
    const tqContrib = addTanStackQueryToGraph(result.graph, tanstack, structure.nodes);
    cacheNodesAdded = tqContrib.nodesAdded;
    cacheEdgesAdded = tqContrib.edgesAdded;
    frameworkDiagnostics.push(...tqContrib.diagnostics);
  }

  // Optional backend cross-layer enrichment
  const backendFw = detectConfiguredBackendFramework(
    layout.projectRoot,
    options.config.backend.root,
    options.config.backend.framework,
  );
  let backendNodesAdded = 0;
  let backendEdgesAdded = 0;
  let unifiedOperations = 0;

  if (backendFw === 'nestjs' && options.config.backend.root) {
    activeAdapters.push('nestjs');
    const backendRoot = path.resolve(layout.projectRoot, options.config.backend.root);
    const beTsconfig = options.config.backend.tsconfig
      ? path.resolve(layout.projectRoot, options.config.backend.tsconfig)
      : fs.existsSync(path.join(backendRoot, 'tsconfig.json'))
        ? path.join(backendRoot, 'tsconfig.json')
        : undefined;
    const nest = analyzeNestJsBackend({
      projectRoot: layout.projectRoot,
      backendRoot,
      ...(beTsconfig ? { tsconfigPath: beTsconfig } : {}),
      ...(options.config.backend.include ? { include: options.config.backend.include } : {}),
      ...(options.config.backend.exclude ? { exclude: options.config.backend.exclude } : {}),
    });
    for (const [rel, h] of Object.entries(nest.fileHashes)) {
      mergedFileHashes[rel] = h;
    }
    const nestContrib = addNestJsToGraph(result.graph, nest, contract);
    backendNodesAdded = nestContrib.nodesAdded;
    backendEdgesAdded = nestContrib.edgesAdded;
    unifiedOperations = nestContrib.unifiedOperations;
    frameworkDiagnostics.push(...nestContrib.diagnostics);
  } else if (backendFw === 'aspnet-core' && options.config.backend.root) {
    activeAdapters.push('aspnet-core');
    const backendRoot = path.resolve(layout.projectRoot, options.config.backend.root);
    const aspnet = analyzeAspNetCore({
      projectRoot: layout.projectRoot,
      backendRoot,
      csharpAnalyzer: options.config.backend.csharpAnalyzer ?? 'auto',
    });
    for (const rel of aspnet.filesScanned) {
      const raw = fs.readFileSync(path.resolve(layout.projectRoot, rel));
      mergedFileHashes[rel] = createHash('sha256').update(raw).digest('hex');
    }
    const aspContrib = addAspNetCoreToGraph(result.graph, aspnet, contract);
    backendNodesAdded = aspContrib.nodesAdded;
    backendEdgesAdded = aspContrib.edgesAdded;
    unifiedOperations = aspContrib.unifiedOperations;
    frameworkDiagnostics.push(...aspContrib.diagnostics);
  }

  const json = result.graph.toJSON();
  const diagnostics: ProjectGraphDiagnostic[] = [
    ...structure.diagnostics.map((item) => ({ source: 'structure' as const, ...item })),
    ...result.linkDiagnostics.map((item) => ({ source: 'api-link' as const, ...item })),
    ...frameworkDiagnostics.map((item) => ({
      source: 'framework' as const,
      file: item.file,
      line: item.line,
      column: item.column,
      reason: item.code,
      detail: item.message,
    })),
  ].sort(compareDiagnostics);

  const hasFrameworkExtensions = tanstack.detected || backendFw !== 'none';
  return {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    analysisDurationMs: Date.now() - started,
    nodeCount: json.nodes.length,
    edgeCount: json.edges.length,
    linkedCalls: result.linkedCalls,
    nodes: json.nodes,
    edges: json.edges,
    omissions: [...result.omissions].sort(compareOmissions),
    diagnostics,
    diagnosticCounts: countDiagnosticClassifications(structure.diagnostics),
    symbolSpans: structure.nodes
      .filter((node) => node.kind !== 'MODULE')
      .map((node) => ({
        nodeId: node.id,
        file: node.file,
        line: node.line,
        column: node.column,
        endLine: node.endLine,
        endColumn: node.endColumn,
      }))
      .sort((left, right) => left.nodeId.localeCompare(right.nodeId)),
    fileHashes: mergedFileHashes,
    ...(hasFrameworkExtensions
      ? {
          frameworkCoverage: {
            activeAdapters,
            backendFramework: backendFw,
            backendNodesAdded,
            backendEdgesAdded,
            unifiedOperations,
            tanstackDetected: tanstack.detected,
            cacheNodesAdded,
            cacheEdgesAdded,
            frameworkDiagnosticsCount: frameworkDiagnostics.length,
          },
        }
      : {}),
  };
}

function compareDiagnostics(left: ProjectGraphDiagnostic, right: ProjectGraphDiagnostic): number {
  return (
    left.source.localeCompare(right.source) ||
    left.file.localeCompare(right.file) ||
    left.line - right.line ||
    left.column - right.column ||
    left.reason.localeCompare(right.reason) ||
    left.detail.localeCompare(right.detail) ||
    (left.classification ?? '').localeCompare(right.classification ?? '') ||
    (left.classificationEvidence ?? [])
      .join('\0')
      .localeCompare((right.classificationEvidence ?? []).join('\0'))
  );
}

function compareOmissions(left: ApiGraphOmission, right: ApiGraphOmission): number {
  return (
    left.file.localeCompare(right.file) ||
    left.line - right.line ||
    left.column - right.column ||
    left.reason.localeCompare(right.reason) ||
    left.detail.localeCompare(right.detail)
  );
}
