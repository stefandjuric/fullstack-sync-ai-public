import { GraphError } from './errors.js';
import {
  EDGE_TYPES,
  GRAPH_SCHEMA_VERSION,
  NODE_TYPES,
  type Confidence,
  type GraphEdge,
  type GraphNode,
  type JsonValue,
  type SourceLocation,
} from './types.js';

const MAX_METADATA_DEPTH = 32;
const CONFIDENCE_LEVELS: readonly Confidence[] = ['high', 'medium', 'low'];
const NODE_KEYS = new Set(['id', 'type', 'name', 'filePath', 'location', 'metadata']);
const EDGE_KEYS = new Set(['source', 'target', 'type', 'evidence', 'confidence']);
const LOCATION_KEYS = new Set(['line', 'column']);
const ROOT_KEYS = new Set(['schemaVersion', 'nodes', 'edges']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface GraphDocument {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export function parseGraphDocument(input: unknown): GraphDocument {
  const record = expectPlainObject(input, 'Graph');
  assertExactKeys(record, ROOT_KEYS, 'Graph');
  if (!('schemaVersion' in record)) throw new GraphError('Graph is missing "schemaVersion".');
  if (record.schemaVersion !== GRAPH_SCHEMA_VERSION) {
    throw new GraphError(
      `Unsupported graph schema version ${formatVersion(record.schemaVersion)}. Expected "${GRAPH_SCHEMA_VERSION}".`,
    );
  }
  if (!Array.isArray(record.nodes)) throw new GraphError('Graph nodes must be an array.');
  if (!Array.isArray(record.edges)) throw new GraphError('Graph edges must be an array.');
  return {
    nodes: record.nodes.map((node, index) => parseNode(node, `nodes[${index}]`)),
    edges: record.edges.map((edge, index) => parseEdge(edge, `edges[${index}]`)),
  };
}

export function parseNode(input: unknown, label = 'Node'): GraphNode {
  const record = expectPlainObject(input, label);
  assertExactKeys(record, NODE_KEYS, label);
  const node: GraphNode = {
    id: expectNonEmptyString(record.id, `${label} id`),
    type: expectUnion(record.type, NODE_TYPES, `${label} type`),
    name: expectNonEmptyString(record.name, `${label} name`),
  };
  if ('filePath' in record && record.filePath !== undefined) {
    node.filePath = expectNonEmptyString(record.filePath, `${label} filePath`);
  }
  if ('location' in record && record.location !== undefined) {
    node.location = parseLocation(record.location, label);
  }
  if ('metadata' in record && record.metadata !== undefined) {
    const metadata = parseMetadata(record.metadata, label);
    if (Object.keys(metadata).length > 0) node.metadata = metadata;
  }
  return node;
}

export function parseEdge(input: unknown, label = 'Edge'): GraphEdge {
  const record = expectPlainObject(input, label);
  assertExactKeys(record, EDGE_KEYS, label);
  const edge: GraphEdge = {
    source: expectNonEmptyString(record.source, `${label} source`),
    target: expectNonEmptyString(record.target, `${label} target`),
    type: expectUnion(record.type, EDGE_TYPES, `${label} type`),
  };
  if ('evidence' in record && record.evidence !== undefined) {
    const evidence = parseEvidence(record.evidence, label);
    if (evidence.length > 0) edge.evidence = evidence;
  }
  if ('confidence' in record && record.confidence !== undefined) {
    edge.confidence = expectUnion(record.confidence, CONFIDENCE_LEVELS, `${label} confidence`);
  }
  return edge;
}

export function cloneNode(node: GraphNode): GraphNode {
  const copy: GraphNode = { id: node.id, type: node.type, name: node.name };
  if (node.filePath !== undefined) copy.filePath = node.filePath;
  if (node.location !== undefined) {
    copy.location = { line: node.location.line, column: node.location.column };
  }
  if (node.metadata !== undefined)
    copy.metadata = cloneJson(node.metadata) as Record<string, JsonValue>;
  return copy;
}

export function cloneEdge(edge: GraphEdge): GraphEdge {
  const copy: GraphEdge = { source: edge.source, target: edge.target, type: edge.type };
  if (edge.evidence !== undefined) copy.evidence = [...edge.evidence];
  if (edge.confidence !== undefined) copy.confidence = edge.confidence;
  return copy;
}

export function sameNode(left: GraphNode, right: GraphNode): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function sameEdge(left: GraphEdge, right: GraphEdge): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function edgeIdentity(edge: Pick<GraphEdge, 'source' | 'target' | 'type'>): string {
  return JSON.stringify([edge.source, edge.target, edge.type]);
}

export function compareEdges(left: GraphEdge, right: GraphEdge): number {
  if (left.source !== right.source) return left.source < right.source ? -1 : 1;
  if (left.target !== right.target) return left.target < right.target ? -1 : 1;
  if (left.type !== right.type) return left.type < right.type ? -1 : 1;
  return 0;
}

function parseLocation(input: unknown, label: string): SourceLocation {
  const record = expectPlainObject(input, `${label} location`);
  assertExactKeys(record, LOCATION_KEYS, `${label} location`);
  return {
    line: expectPosition(record.line, `${label} location line`),
    column: expectPosition(record.column, `${label} location column`),
  };
}

function parseEvidence(input: unknown, label: string): string[] {
  if (!Array.isArray(input)) throw new GraphError(`${label} evidence must be an array.`);
  return input.map((item, index) => {
    if (typeof item !== 'string') {
      throw new GraphError(`${label} evidence[${index}] must be a string.`);
    }
    return item;
  });
}

function parseMetadata(input: unknown, label: string): Record<string, JsonValue> {
  const parsed = parseJsonValue(input, `${label} metadata`, 1);
  if (!isJsonObject(parsed)) throw new GraphError(`${label} metadata must be an object.`);
  return parsed;
}

function parseJsonValue(value: unknown, path: string, depth: number): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new GraphError(`Metadata at ${path} must be a finite number.`);
    return value;
  }
  if (Array.isArray(value)) {
    if (depth > MAX_METADATA_DEPTH) {
      throw new GraphError(`Metadata at ${path} is nested too deeply.`);
    }
    return value.map((item, index) => parseJsonValue(item, `${path}[${index}]`, depth + 1));
  }
  if (isPlainObject(value)) {
    if (depth > MAX_METADATA_DEPTH) {
      throw new GraphError(`Metadata at ${path} is nested too deeply.`);
    }
    const copy: Record<string, JsonValue> = {};
    for (const key of Object.keys(value).sort()) {
      if (FORBIDDEN_KEYS.has(key)) throw new GraphError(`Metadata key "${key}" is not allowed.`);
      if (key.length === 0) throw new GraphError('Metadata key must not be empty.');
      const child = value[key];
      copy[key] = parseJsonValue(child, `${path}.${key}`, depth + 1);
    }
    return copy;
  }
  throw new GraphError(`Metadata at ${path} must be JSON data.`);
}

function cloneJson(value: JsonValue): JsonValue {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => cloneJson(item));
  const copy: Record<string, JsonValue> = {};
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child !== undefined) copy[key] = cloneJson(child);
  }
  return copy;
}

function expectPlainObject(input: unknown, label: string): Record<string, unknown> {
  if (!isPlainObject(input)) throw new GraphError(`${label} must be an object.`);
  return input;
}

function isPlainObject(input: unknown): input is Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return false;
  const prototype = Object.getPrototypeOf(input) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function isJsonObject(value: JsonValue): value is { readonly [key: string]: JsonValue } {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertExactKeys(
  record: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  label: string,
): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) throw new GraphError(`${label} has unknown property "${key}".`);
  }
}

function expectNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new GraphError(`${label} must be a non-empty string.`);
  }
  return value;
}

function expectPosition(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new GraphError(`${label} must be an integer greater than or equal to 1.`);
  }
  return value;
}

function expectUnion<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value))
    return value as T;
  throw new GraphError(`${label} ${formatVersion(value)} is not supported.`);
}

function formatVersion(value: unknown): string {
  if (typeof value === 'string') return `"${value}"`;
  if (value === null) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return 'an unsupported value';
}
