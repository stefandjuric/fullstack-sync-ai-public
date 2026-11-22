import type { DependencyGraph, GraphNode } from '@fssync/graph';
import type { StructureAnalysis, StructureNode } from '@fssync/react-analyzer';
import { buildDependencyGraph, type ApiGraphOmission } from './api-graph.js';
import type { EvaluatedCall } from './compare.js';

/**
 * Adds modules, functions, hooks, and components to an existing graph.
 *
 * Edges keep the graph direction: source → target means target depends on
 * source. This function does not parse source. The structural analysis already
 * decided which relationships are proven.
 */
export function addStructureToGraph(graph: DependencyGraph, analysis: StructureAnalysis): void {
  const nodes = [...analysis.nodes].sort((left, right) => left.id.localeCompare(right.id));
  for (const node of nodes) graph.addNode(structureNode(node));

  const edges = [...analysis.edges].sort(
    (left, right) =>
      left.source.localeCompare(right.source) ||
      left.target.localeCompare(right.target) ||
      left.type.localeCompare(right.type),
  );
  for (const edge of edges) {
    graph.addEdge({
      source: edge.source,
      target: edge.target,
      type: edge.type,
      confidence: 'high',
      evidence: [...edge.evidence].sort((left, right) => left.localeCompare(right)),
    });
  }
}

export const API_LINK_REASONS = ['no-enclosing-declaration'] as const;

export type ApiLinkReason = (typeof API_LINK_REASONS)[number];

export interface ApiLinkDiagnostic {
  file: string;
  line: number;
  column: number;
  reason: ApiLinkReason;
  detail: string;
}

export interface ApiLinkResult {
  /** Verified API calls whose location sits inside one scanned declaration. */
  linked: number;
  diagnostics: readonly ApiLinkDiagnostic[];
}

/**
 * Connects each `API_CALL` already on the graph to the innermost function,
 * hook, or component that contains its source location.
 *
 * Calls that are not on the graph are ignored. That includes unresolved,
 * missing, and ambiguous matches. A call with no containing declaration stays
 * unattached.
 */
export function linkApiCalls(graph: DependencyGraph, analysis: StructureAnalysis): ApiLinkResult {
  const diagnostics: ApiLinkDiagnostic[] = [];
  let linked = 0;
  const calls = graph
    .getNodes()
    .filter((node) => node.type === 'API_CALL')
    .sort((left, right) => left.id.localeCompare(right.id));

  for (const call of calls) {
    if (!call.filePath || !call.location) {
      diagnostics.push({
        file: call.filePath ?? '(unknown)',
        line: call.location?.line ?? 0,
        column: call.location?.column ?? 0,
        reason: 'no-enclosing-declaration',
        detail: 'The API call has no project-relative location.',
      });
      continue;
    }
    const declaration = innermost(
      analysis.nodes,
      call.filePath,
      call.location.line,
      call.location.column,
    );
    if (!declaration || !graph.getNode(declaration.id)) {
      diagnostics.push({
        file: call.filePath,
        line: call.location.line,
        column: call.location.column,
        reason: 'no-enclosing-declaration',
        detail: declaration
          ? 'The enclosing declaration is not on the graph.'
          : 'No scanned function, hook, or component contains this call.',
      });
      continue;
    }
    graph.addEdge({
      source: call.id,
      target: declaration.id,
      type: 'CALLS',
      confidence: 'high',
      evidence: [
        `call ${call.filePath}:${call.location.line}:${call.location.column}`,
        `enclosing ${declaration.kind} ${declaration.name} ${declaration.file}:${declaration.line}:${declaration.column}`,
      ].sort((left, right) => left.localeCompare(right)),
    });
    linked += 1;
  }

  return { linked, diagnostics: sortDiagnostics(diagnostics) };
}

export interface CodeGraphResult {
  graph: DependencyGraph;
  omissions: readonly ApiGraphOmission[];
  linkedCalls: number;
  linkDiagnostics: readonly ApiLinkDiagnostic[];
}

/**
 * Builds the API graph, then adds structural nodes and links verified calls.
 * `scanProject` is not called and its report is not changed.
 */
export function buildCodeDependencyGraph(
  analysis: StructureAnalysis,
  matches: readonly EvaluatedCall[] = [],
): CodeGraphResult {
  const api = buildDependencyGraph(matches);
  addStructureToGraph(api.graph, analysis);
  const links = linkApiCalls(api.graph, analysis);
  return {
    graph: api.graph,
    omissions: api.omissions,
    linkedCalls: links.linked,
    linkDiagnostics: links.diagnostics,
  };
}

function structureNode(node: StructureNode): GraphNode {
  return {
    id: node.id,
    type: node.kind,
    name: node.name,
    filePath: node.file,
    location: { line: node.line, column: node.column },
  };
}

function innermost(
  nodes: readonly StructureNode[],
  file: string,
  line: number,
  column: number,
): StructureNode | undefined {
  let best: StructureNode | undefined;
  for (const candidate of nodes) {
    if (candidate.kind === 'MODULE' || candidate.file !== file) continue;
    if (!contains(candidate, line, column)) continue;
    if (
      !best ||
      startsAfter(candidate, best) ||
      (sameStart(candidate, best) && endsBefore(candidate, best))
    ) {
      best = candidate;
    }
  }
  return best;
}

function contains(node: StructureNode, line: number, column: number): boolean {
  if (line < node.line || line > node.endLine) return false;
  if (line === node.line && column < node.column) return false;
  if (line === node.endLine && column >= node.endColumn) return false;
  return true;
}

function startsAfter(candidate: StructureNode, best: StructureNode): boolean {
  return (
    candidate.line > best.line || (candidate.line === best.line && candidate.column > best.column)
  );
}

function sameStart(candidate: StructureNode, best: StructureNode): boolean {
  return candidate.line === best.line && candidate.column === best.column;
}

function endsBefore(candidate: StructureNode, best: StructureNode): boolean {
  return (
    candidate.endLine < best.endLine ||
    (candidate.endLine === best.endLine && candidate.endColumn < best.endColumn)
  );
}

function sortDiagnostics(diagnostics: readonly ApiLinkDiagnostic[]): ApiLinkDiagnostic[] {
  return [...diagnostics].sort(
    (left, right) =>
      left.file.localeCompare(right.file) ||
      left.line - right.line ||
      left.column - right.column ||
      left.detail.localeCompare(right.detail),
  );
}
