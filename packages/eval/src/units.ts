import type { GraphNode, ProjectGraphDiagnostic, ProjectGraphSnapshot } from '@fssync/core';
import type { TaskOperationContract } from '@fssync/context';
import type { CanonicalUnitId, RelevanceUnitKind } from './types.js';

export function symbolUnit(file: string, name: string): CanonicalUnitId {
  return `symbol:${normalizeRelative(file)}#${name}`;
}

export function operationUnit(method: string, path: string): CanonicalUnitId {
  return `operation:${method.trim().toUpperCase()} ${path.trim()}`;
}

export function fileUnit(file: string): CanonicalUnitId {
  return `file:${normalizeRelative(file)}`;
}

export function diagnosticUnit(file: string, line: number, reason: string): CanonicalUnitId {
  return `diagnostic:${normalizeRelative(file)}:${line}:${reason}`;
}

export function behaviorUnit(slug: string): CanonicalUnitId {
  return `behavior:${slug.trim()}`;
}

export function unitKindOf(unitId: CanonicalUnitId): RelevanceUnitKind | null {
  if (unitId.startsWith('symbol:')) return 'symbol';
  if (unitId.startsWith('operation:')) return 'operation';
  if (unitId.startsWith('file:')) return 'file';
  if (unitId.startsWith('diagnostic:')) return 'diagnostic';
  if (unitId.startsWith('behavior:')) return 'behavior';
  return null;
}

/**
 * Converts a graph node to a stable canonical relevance unit id.
 * - `API_OPERATION` -> `operation:<METHOD> <path>`
 * - `MODULE` -> `file:<filePath>`
 * - `API_CALL` -> `operation:<METHOD> <path>` if named like an operation, else `symbol:<file>#<name>`
 * - `FUNCTION` / `REACT_COMPONENT` / `REACT_HOOK` -> `symbol:<file>#<name>` (line-independent)
 */
export function nodeToUnitId(node: Pick<GraphNode, 'id' | 'type' | 'name' | 'filePath'>): {
  unitId: CanonicalUnitId;
  kind: RelevanceUnitKind;
} {
  if (node.type === 'API_OPERATION') {
    const parsed = parseOperationName(node.name);
    if (parsed) {
      return { unitId: operationUnit(parsed.method, parsed.path), kind: 'operation' };
    }
    return { unitId: `operation:${node.name}`, kind: 'operation' };
  }
  if (node.type === 'MODULE' && node.filePath) {
    return { unitId: fileUnit(node.filePath), kind: 'file' };
  }
  if (node.filePath) {
    return { unitId: symbolUnit(node.filePath, node.name), kind: 'symbol' };
  }
  return { unitId: `symbol:${node.id}`, kind: 'symbol' };
}

export function contractToUnitId(
  operation: Pick<TaskOperationContract, 'method' | 'path'>,
): CanonicalUnitId {
  return operationUnit(operation.method, operation.path);
}

export function diagnosticToUnitId(
  diagnostic: Pick<ProjectGraphDiagnostic, 'file' | 'line' | 'reason'>,
): CanonicalUnitId {
  return diagnosticUnit(diagnostic.file, diagnostic.line, diagnostic.reason);
}

/**
 * Computes the complete set of canonical relevance units present in a snapshot.
 * Used to measure snapshot coverage independently of any retrieval strategy.
 */
export function snapshotUnitSet(
  snapshot: ProjectGraphSnapshot,
  operations: readonly TaskOperationContract[] = [],
): ReadonlySet<CanonicalUnitId> {
  const units = new Set<CanonicalUnitId>();
  for (const node of snapshot.nodes) {
    units.add(nodeToUnitId(node).unitId);
    if (node.filePath) units.add(fileUnit(node.filePath));
  }
  for (const operation of operations) {
    units.add(contractToUnitId(operation));
  }
  for (const diagnostic of snapshot.diagnostics) {
    units.add(diagnosticToUnitId(diagnostic));
    units.add(fileUnit(diagnostic.file));
  }
  return units;
}

function normalizeRelative(file: string): string {
  return file.replaceAll('\\', '/').replace(/^\.\/+/, '');
}

function parseOperationName(name: string): { method: string; path: string } | null {
  const index = name.indexOf(' ');
  if (index <= 0) return null;
  const method = name.slice(0, index).trim();
  const path = name.slice(index + 1).trim();
  if (!method || !path.startsWith('/')) return null;
  return { method, path };
}
