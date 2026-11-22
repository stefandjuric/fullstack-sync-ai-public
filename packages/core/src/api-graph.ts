import { createGraph, type DependencyGraph, type GraphNode } from '@fssync/graph';
import { HTTP_METHODS } from '@fssync/openapi';
import type { EvaluatedCall } from './compare.js';
import type { Finding, RuleId } from './model.js';

/**
 * Builds an API dependency graph from matches `evaluateCalls` already proved.
 *
 * An edge exists only when `matched` is true and `operations` contains one
 * entry. The stored direction is `API_OPERATION → API_CALL`: the call depends
 * on the operation. Unresolved calls, missing endpoints, method mismatches,
 * and ambiguous matches become omissions. This function does not match paths
 * again, read files, or change the evaluated calls.
 *
 * Operation id: `operation:{METHOD} {route}`
 * Call id:
 * `call:{file}:{line}:{column}:{METHOD} {route}:{client}:{confidence}:{sourceMethod}:{sourcePath}`
 *
 * The method and route are the contract operation. The source method and path
 * are the call's own values, or empty when the call has none. File paths use
 * `/` and must stay project-relative. Identical ids share one node. Evidence
 * from those records is combined and sorted. Records that share an id but not
 * a node value are omitted as `id-collision`. Suffixes such as `~2` are not
 * assigned, because that number would follow input order.
 */
export const API_GRAPH_OMISSION_REASONS = [
  'unresolved',
  'missing-endpoint',
  'method-mismatch',
  'ambiguous',
  'unmatched',
  'unsafe-path',
  'id-collision',
] as const;

export type ApiGraphOmissionReason = (typeof API_GRAPH_OMISSION_REASONS)[number];

export interface ApiGraphOmission {
  file: string;
  line: number;
  column: number;
  reason: ApiGraphOmissionReason;
  detail: string;
}

export interface ApiGraphResult {
  graph: DependencyGraph;
  omissions: readonly ApiGraphOmission[];
}

interface AcceptedMatch {
  result: EvaluatedCall;
  method: string;
  route: string;
  file: string;
}

export function buildDependencyGraph(matches: readonly EvaluatedCall[]): ApiGraphResult {
  const graph = createGraph();
  const accepted: AcceptedMatch[] = [];
  const omissions: ApiGraphOmission[] = [];

  for (const result of matches) {
    const decision = classify(result);
    if (decision.kind === 'omit') {
      omissions.push({
        file: displayFile(result.call.file),
        line: result.call.line,
        column: result.call.column,
        reason: decision.reason,
        detail: decision.detail,
      });
      continue;
    }
    accepted.push({
      result,
      method: decision.method,
      route: decision.route,
      file: decision.file,
    });
  }

  const groups = new Map<string, AcceptedMatch[]>();
  for (const match of accepted) {
    const key = `${operationId(match.method, match.route)}\0${callIdentity(match)}`;
    const group = groups.get(key);
    if (group) group.push(match);
    else groups.set(key, [match]);
  }

  for (const key of [...groups.keys()].sort()) {
    const group = groups.get(key);
    if (!group?.[0]) continue;
    const prototype = callNode(group[0]);
    if (group.some((match) => !sameNode(callNode(match), prototype))) {
      for (const match of group) {
        omissions.push({
          file: match.file,
          line: match.result.call.line,
          column: match.result.call.column,
          reason: 'id-collision',
          detail: `Distinct calls share id ${prototype.id} and were not assigned an order-based suffix.`,
        });
      }
      continue;
    }
    const operation = operationNode(group[0].method, group[0].route);
    graph.addNode(operation);
    graph.addNode(prototype);
    graph.addEdge({
      source: operation.id,
      target: prototype.id,
      type: 'CONSUMES_API',
      evidence: mergedEvidence(group),
      confidence: group[0].result.call.confidence,
    });
  }

  return { graph, omissions: dedupeOmissions(omissions) };
}

function classify(
  result: EvaluatedCall,
):
  | { kind: 'edge'; method: string; route: string; file: string }
  | { kind: 'omit'; reason: ApiGraphOmissionReason; detail: string } {
  const operations = [...result.operations].sort();
  if (operations.length > 1) {
    return {
      kind: 'omit',
      reason: 'ambiguous',
      detail: `The call matches ${operations.length} operations: ${operations.join(', ')}.`,
    };
  }
  if (result.matched && operations.length === 1) {
    const parsed = parseOperation(operations[0] ?? '');
    if (!parsed) {
      return {
        kind: 'omit',
        reason: 'unmatched',
        detail: 'The matched operation identity is not a method and route.',
      };
    }
    const file = normalizeRelativeFile(result.call.file);
    if (!file) {
      return {
        kind: 'omit',
        reason: 'unsafe-path',
        detail: 'The call file path is absolute or leaves the project, so it was not copied.',
      };
    }
    if (!isPositiveLocation(result.call.line, result.call.column)) {
      return {
        kind: 'omit',
        reason: 'unmatched',
        detail: 'The call location is not a positive line and column.',
      };
    }
    return { kind: 'edge', method: parsed.method, route: parsed.route, file };
  }
  if (
    result.call.unresolved ||
    result.resolution === 'unresolved' ||
    hasRule(result, 'UNRESOLVED_CALL')
  ) {
    return {
      kind: 'omit',
      reason: 'unresolved',
      detail:
        result.call.unresolvedReason ??
        findingDetail(result, 'UNRESOLVED_CALL') ??
        'The call is unresolved.',
    };
  }
  if (hasRule(result, 'HTTP_METHOD_MISMATCH')) {
    return {
      kind: 'omit',
      reason: 'method-mismatch',
      detail:
        findingDetail(result, 'HTTP_METHOD_MISMATCH') ??
        'The HTTP method does not match the documented operation.',
    };
  }
  if (hasRule(result, 'ENDPOINT_NOT_FOUND')) {
    return {
      kind: 'omit',
      reason: 'missing-endpoint',
      detail:
        findingDetail(result, 'ENDPOINT_NOT_FOUND') ?? 'No documented endpoint matches this call.',
    };
  }
  return {
    kind: 'omit',
    reason: 'unmatched',
    detail: 'The scan did not prove a unique operation match.',
  };
}

function parseOperation(value: string): { method: string; route: string } | null {
  const space = value.indexOf(' ');
  if (space <= 0) return null;
  const method = value.slice(0, space).toUpperCase();
  const route = value.slice(space + 1);
  if (!(HTTP_METHODS as readonly string[]).includes(method)) return null;
  if (!route.startsWith('/') || /\s/.test(route) || route.includes('\\')) return null;
  return { method, route };
}

function normalizeRelativeFile(file: string): string | null {
  const posix = file.replaceAll('\\', '/').replace(/^\.\/+/, '');
  if (posix.length === 0 || posix.startsWith('/') || /^[A-Za-z]:\//.test(posix)) return null;
  const segments = posix.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '..')) return null;
  return posix;
}

function displayFile(file: string): string {
  return normalizeRelativeFile(file) ?? '(unsafe path)';
}

function isPositiveLocation(line: number, column: number): boolean {
  return Number.isSafeInteger(line) && line >= 1 && Number.isSafeInteger(column) && column >= 1;
}

function operationId(method: string, route: string): string {
  return `operation:${method} ${route}`;
}

function operationNode(method: string, route: string): GraphNode {
  return {
    id: operationId(method, route),
    type: 'API_OPERATION',
    name: `${method} ${route}`,
    metadata: { method, path: route },
  };
}

function callIdentity(match: AcceptedMatch): string {
  const { method, route, file, result } = match;
  return [
    'call',
    file,
    String(result.call.line),
    String(result.call.column),
    `${method} ${route}`,
    result.call.client,
    result.call.confidence,
    result.call.method ?? '',
    result.call.path ?? '',
  ].join(':');
}

function callNode(match: AcceptedMatch): GraphNode {
  const { method, route, file, result } = match;
  const sourceMethod = result.call.method;
  const sourcePath = result.call.path;
  const metadata: Record<string, string> = { client: result.call.client, method, path: route };
  if (sourceMethod) metadata.sourceMethod = sourceMethod;
  if (sourcePath) metadata.sourcePath = sourcePath;
  const name = sourceMethod && sourcePath ? `${sourceMethod} ${sourcePath}` : `${method} ${route}`;
  return {
    id: callIdentity(match),
    type: 'API_CALL',
    name,
    filePath: file,
    location: { line: result.call.line, column: result.call.column },
    metadata,
  };
}

function mergedEvidence(group: readonly AcceptedMatch[]): string[] {
  const first = group[0];
  if (!first) return [];
  const head = [
    `operation ${first.method} ${first.route}`,
    `call ${first.file}:${first.result.call.line}:${first.result.call.column}`,
  ];
  const resolutions = [...new Set(group.map((match) => `match ${match.result.resolution}`))].sort();
  const extra = new Set<string>();
  for (const match of group) {
    for (const item of match.result.call.evidence) {
      if (isSafeEvidence(item)) extra.add(item);
    }
  }
  return [...head, ...resolutions, ...[...extra].sort()];
}

function isSafeEvidence(value: string): boolean {
  if (value.length === 0 || value.startsWith('/') || /^[A-Za-z]:\//.test(value)) return false;
  if (value.includes('\\') || value.split('/').includes('..')) return false;
  return true;
}

function sameNode(left: GraphNode, right: GraphNode): boolean {
  return (
    left.type === right.type &&
    left.name === right.name &&
    left.filePath === right.filePath &&
    left.location?.line === right.location?.line &&
    left.location?.column === right.location?.column &&
    JSON.stringify(left.metadata ?? null) === JSON.stringify(right.metadata ?? null)
  );
}

function dedupeOmissions(omissions: readonly ApiGraphOmission[]): ApiGraphOmission[] {
  const sorted = [...omissions].sort(
    (left, right) =>
      compareText(left.file, right.file) ||
      left.line - right.line ||
      left.column - right.column ||
      compareText(left.reason, right.reason) ||
      compareText(left.detail, right.detail),
  );
  const unique: ApiGraphOmission[] = [];
  const seen = new Set<string>();
  for (const omission of sorted) {
    const key = JSON.stringify([
      omission.file,
      omission.line,
      omission.column,
      omission.reason,
      omission.detail,
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(omission);
  }
  return unique;
}

function hasRule(result: EvaluatedCall, ruleId: RuleId): boolean {
  return result.findings.some((finding) => finding.ruleId === ruleId);
}

function findingDetail(result: EvaluatedCall, ruleId: RuleId): string | null {
  const finding: Finding | undefined = result.findings.find((item) => item.ruleId === ruleId);
  return finding?.description ?? null;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}
