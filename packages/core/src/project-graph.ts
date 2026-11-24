import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GRAPH_SCHEMA_VERSION, type GraphEdge, type GraphNode } from '@fssync/graph';
import { parseOpenApi } from '@fssync/openapi';
import {
  analyzeFrontend,
  analyzeStructure,
  countDiagnosticClassifications,
  listFrontendFiles,
  type DiagnosticClassification,
  type DiagnosticClassificationCounts,
} from '@fssync/react-analyzer';
import type { ApiGraphOmission } from './api-graph.js';
import { evaluateCalls } from './compare.js';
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
  source: 'structure' | 'api-link';
  file: string;
  line: number;
  column: number;
  reason: string;
  detail: string;
  /** Present for structural diagnostics. API-link diagnostics do not use it. */
  classification?: DiagnosticClassification;
  classificationEvidence?: string[];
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
}

/**
 * Hashes the config, OpenAPI file, tsconfig, and scanned frontend files.
 *
 * The hash changes when those bytes change. A timestamp-only rewrite with the
 * same bytes does not. The result is not a graph and is not returned to MCP
 * clients.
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
  return hash.digest('hex');
}

/**
 * Builds the code dependency graph for a project.
 *
 * This calls `analyzeFrontend` and `analyzeStructure` separately, then
 * `evaluateCalls` and `buildCodeDependencyGraph`. It does not write a report
 * or change `scanProject`.
 */
export function buildProjectDependencyGraph(options: ScanProjectOptions): ProjectGraphSnapshot {
  const started = Date.now();
  const layout = resolveScanLayout(options);
  const contract = parseOpenApi(fs.readFileSync(layout.openapiPath, 'utf8'));
  const target = analyzeOptions(layout);
  const calls = analyzeFrontend(target);
  const structure = analyzeStructure(target);
  const result = buildCodeDependencyGraph(structure, evaluateCalls(contract, calls.calls));
  const json = result.graph.toJSON();
  const diagnostics: ProjectGraphDiagnostic[] = [
    ...structure.diagnostics.map((item) => ({ source: 'structure' as const, ...item })),
    ...result.linkDiagnostics.map((item) => ({ source: 'api-link' as const, ...item })),
  ].sort(compareDiagnostics);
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
