import {
  DIAGNOSTIC_CLASSIFICATIONS,
  EDGE_TYPES,
  IMPACT_RELATIONS,
  MAX_IMPACT_DEPTH,
  type DiagnosticClassification,
  type EdgeType,
  type ImpactRelation,
} from '@fssync/core';
import { TaskContextError } from './errors.js';
import { redactContextText } from './redact.js';
import {
  CONTEXT_FORMATS,
  TASK_DIRECTIONS,
  type ContextFormat,
  type OperationSeed,
  type SymbolSeed,
  type TaskContextRequest,
  type TaskDirection,
} from './types.js';

const MAX_SEEDS = 32;
const MAX_DESCRIPTION = 2_000;
const MAX_NODE_ID = 1_024;
const MAX_SYMBOL = 200;
const MAX_FILE = 1_024;
const MAX_OPERATION = 2_048;

export interface NormalizedSeed {
  index: number;
  kind: 'nodeId' | 'symbol' | 'file' | 'operation';
  input: string;
  nodeId?: string;
  name?: string;
  file?: string;
  method?: string;
  path?: string;
}

export interface NormalizedRequest {
  format: ContextFormat;
  includeSnippets: boolean;
  description: string | null;
  direction: TaskDirection;
  relation: ImpactRelation;
  edgeType: EdgeType | undefined;
  maxDepth: number;
  classifications: readonly DiagnosticClassification[] | undefined;
  characterBudget: number;
  seeds: NormalizedSeed[];
}

export function validateRequest(
  request: TaskContextRequest,
  maxSerializedChars: number | undefined,
): NormalizedRequest {
  if (!request || typeof request !== 'object') {
    throw new TaskContextError('Task context request must be an object.');
  }
  const format = requireFormat(request.format);
  const includeSnippets = requireIncludeSnippets(request.includeSnippets, format);
  const direction = requireDirection(request.direction);
  const relation = requireRelation(request.relation);
  const edgeType = requireEdgeType(request.edgeType);
  const maxDepth = requireDepth(request.maxDepth);
  const classifications = requireClassifications(request.classifications);
  const characterBudget = requireBudget(request.characterBudget, maxSerializedChars);
  const description = requireDescription(request.description);
  const seeds = collectSeeds(request);
  if (seeds.length === 0) {
    throw new TaskContextError('At least one node, symbol, file, or operation seed is required.');
  }
  return {
    format,
    includeSnippets,
    description,
    direction,
    relation,
    edgeType,
    maxDepth,
    classifications,
    characterBudget,
    seeds,
  };
}

export function normalizeProjectFile(file: string): string {
  if (file.includes('\0')) {
    throw new TaskContextError('A file seed must be a project-relative path.');
  }
  const posix = file.replaceAll('\\', '/').replace(/^\.\/+/, '');
  if (posix.length === 0 || posix.startsWith('/') || /^[A-Za-z]:\//.test(posix)) {
    throw new TaskContextError('A file seed must be a project-relative path.');
  }
  const segments = posix.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    throw new TaskContextError('A file seed must be a project-relative path.');
  }
  return posix;
}

function collectSeeds(request: TaskContextRequest): NormalizedSeed[] {
  const seeds: NormalizedSeed[] = [];
  const push = (seed: Omit<NormalizedSeed, 'index'>) => {
    if (seeds.length >= MAX_SEEDS) {
      throw new TaskContextError(`A task accepts at most ${MAX_SEEDS} seeds.`);
    }
    seeds.push({ ...seed, index: seeds.length });
  };
  for (const nodeId of request.nodeIds ?? []) push(nodeSeed(nodeId));
  for (const symbol of request.symbols ?? []) push(symbolSeed(symbol));
  for (const file of request.files ?? []) push(fileSeed(file));
  for (const operation of request.operations ?? []) push(operationSeed(operation));
  return seeds;
}

function nodeSeed(nodeId: string): Omit<NormalizedSeed, 'index'> {
  if (typeof nodeId !== 'string' || nodeId.trim().length === 0 || nodeId.length > MAX_NODE_ID) {
    throw new TaskContextError('nodeId must be a non-empty string of at most 1024 characters.');
  }
  if (nodeId.includes('\0')) {
    throw new TaskContextError('nodeId must be a non-empty string of at most 1024 characters.');
  }
  return { kind: 'nodeId', input: nodeId, nodeId };
}

function symbolSeed(symbol: string | SymbolSeed): Omit<NormalizedSeed, 'index'> {
  const name = typeof symbol === 'string' ? symbol : symbol?.name;
  const file = typeof symbol === 'string' ? undefined : symbol?.file;
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > MAX_SYMBOL) {
    throw new TaskContextError(
      'A symbol name must be a non-empty string of at most 200 characters.',
    );
  }
  if (name.includes('\0')) {
    throw new TaskContextError(
      'A symbol name must be a non-empty string of at most 200 characters.',
    );
  }
  const normalized = file === undefined ? undefined : normalizeProjectFile(requireFile(file));
  const input = normalized ? `${name} @ ${normalized}` : name;
  const seed: Omit<NormalizedSeed, 'index'> = { kind: 'symbol', input, name };
  if (normalized) seed.file = normalized;
  return seed;
}

function fileSeed(file: string): Omit<NormalizedSeed, 'index'> {
  const normalized = normalizeProjectFile(requireFile(file));
  return { kind: 'file', input: normalized, file: normalized };
}

function operationSeed(operation: string | OperationSeed): Omit<NormalizedSeed, 'index'> {
  const parsed =
    typeof operation === 'string' ? parseOperationText(operation) : parseOperationObject(operation);
  return {
    kind: 'operation',
    input: `${parsed.method} ${parsed.path}`,
    method: parsed.method,
    path: parsed.path,
  };
}

function parseOperationText(value: string): { method: string; path: string } {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_OPERATION) {
    throw new TaskContextError(
      'An operation seed must be a method and a path, such as GET /api/feed.',
    );
  }
  const split = value.indexOf(' ');
  if (split <= 0) {
    throw new TaskContextError(
      'An operation seed must be a method and a path, such as GET /api/feed.',
    );
  }
  return parseOperationObject({ method: value.slice(0, split), path: value.slice(split + 1) });
}

function parseOperationObject(value: OperationSeed): { method: string; path: string } {
  if (!value || typeof value.method !== 'string' || typeof value.path !== 'string') {
    throw new TaskContextError(
      'An operation seed must be a method and a path, such as GET /api/feed.',
    );
  }
  const method = value.method.trim().toUpperCase();
  const path = value.path.trim();
  if (
    !/^[A-Z]+$/.test(method) ||
    method.length > 16 ||
    !path.startsWith('/') ||
    path.length > MAX_OPERATION
  ) {
    throw new TaskContextError(
      'An operation seed must be a method and a path, such as GET /api/feed.',
    );
  }
  if (path.includes('\0') || path.includes(' ')) {
    throw new TaskContextError(
      'An operation seed must be a method and a path, such as GET /api/feed.',
    );
  }
  return { method, path };
}

function requireFile(file: string): string {
  if (typeof file !== 'string' || file.length === 0 || file.length > MAX_FILE) {
    throw new TaskContextError('A file seed must be a project-relative path.');
  }
  return file;
}

function requireFormat(format: ContextFormat | undefined): ContextFormat {
  if (format === undefined) return 'v2';
  if ((CONTEXT_FORMATS as readonly string[]).includes(format)) return format;
  throw new TaskContextError('format must be v2 or compact.');
}

function requireIncludeSnippets(
  includeSnippets: boolean | undefined,
  format: ContextFormat,
): boolean {
  if (includeSnippets === undefined) return false;
  if (typeof includeSnippets !== 'boolean') {
    throw new TaskContextError('includeSnippets must be a boolean.');
  }
  if (includeSnippets && format !== 'compact') {
    throw new TaskContextError('includeSnippets is only supported when format is "compact".');
  }
  return includeSnippets;
}

function requireDirection(direction: TaskContextRequest['direction']): TaskDirection {
  if ((TASK_DIRECTIONS as readonly string[]).includes(direction)) return direction;
  throw new TaskContextError('direction must be dependents, dependencies, or both.');
}

function requireRelation(relation: ImpactRelation | undefined): ImpactRelation {
  if (relation === undefined) return 'semantic';
  if ((IMPACT_RELATIONS as readonly string[]).includes(relation)) return relation;
  throw new TaskContextError('relation must be semantic, module, or all.');
}

function requireEdgeType(edgeType: EdgeType | undefined): EdgeType | undefined {
  if (edgeType === undefined) return undefined;
  if ((EDGE_TYPES as readonly string[]).includes(edgeType)) return edgeType;
  throw new TaskContextError('edgeType is not a supported relationship type.');
}

function requireDepth(depth: number | undefined): number {
  if (depth === undefined) return 5;
  if (!Number.isInteger(depth) || depth < 1 || depth > MAX_IMPACT_DEPTH) {
    throw new TaskContextError(`maxDepth must be an integer from 1 to ${MAX_IMPACT_DEPTH}.`);
  }
  return depth;
}

function requireClassifications(
  values: readonly DiagnosticClassification[] | undefined,
): readonly DiagnosticClassification[] | undefined {
  if (values === undefined) return undefined;
  if (!Array.isArray(values)) {
    throw new TaskContextError('classifications must be an array of diagnostic classifications.');
  }
  const seen = new Set<string>();
  for (const value of values) {
    if (!(DIAGNOSTIC_CLASSIFICATIONS as readonly string[]).includes(value)) {
      throw new TaskContextError('classifications contains an unknown classification.');
    }
    if (seen.has(value)) throw new TaskContextError('classifications contains a duplicate.');
    seen.add(value);
  }
  return [...values];
}

function requireBudget(budget: number, maxSerializedChars: number | undefined): number {
  if (!Number.isSafeInteger(budget) || budget < 1) {
    throw new TaskContextError('characterBudget must be a positive integer number of characters.');
  }
  if (maxSerializedChars !== undefined && budget > maxSerializedChars) {
    throw new TaskContextError(
      `characterBudget exceeds the ${maxSerializedChars} character response limit.`,
    );
  }
  return budget;
}

function requireDescription(description: string | undefined): string | null {
  if (description === undefined) return null;
  if (typeof description !== 'string' || description.length > MAX_DESCRIPTION) {
    throw new TaskContextError('description must be a string of at most 2000 characters.');
  }
  const trimmed = description.trim();
  return trimmed.length === 0 ? null : redactContextText(trimmed);
}
