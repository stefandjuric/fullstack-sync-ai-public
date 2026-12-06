import {
  EDGE_TYPES,
  NODE_TYPES,
  redactText,
  type EdgeType,
  type FrameworkCoverageSummary,
  type GraphEdge,
  type GraphNode,
  type NodeType,
  type JsonValue,
  type ProjectGraphDiagnostic,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import { ToolInputError } from './paths.js';

const DEFAULT_NODE_LIMIT = 50;
const MAX_NODE_LIMIT = 100;
const DEFAULT_EDGE_LIMIT = 50;
const MAX_EDGE_LIMIT = 100;
const DEFAULT_LIST_LIMIT = 100;
const MAX_LIST_LIMIT = 200;
const MAX_OFFSET = 1_000_000;
const MAX_NODE_ID = 1024;

export interface GraphQuery {
  nodeType?: NodeType;
  edgeType?: EdgeType;
  nodeId?: string;
  nodeOffset?: number;
  nodeLimit?: number;
  edgeOffset?: number;
  edgeLimit?: number;
  diagnosticOffset?: number;
  diagnosticLimit?: number;
  omissionOffset?: number;
  omissionLimit?: number;
}

export interface GraphPage {
  ok: true;
  schemaVersion: ProjectGraphSnapshot['schemaVersion'];
  cached: boolean;
  analysisDurationMs: number;
  nodeCount: number;
  edgeCount: number;
  linkedCalls: number;
  nodeCounts: Record<NodeType, number>;
  edgeCounts: Record<EdgeType, number>;
  filters: {
    nodeType: NodeType | null;
    edgeType: EdgeType | null;
    nodeId: string | null;
  };
  nodeFound?: boolean;
  message?: string;
  omissions: ProjectGraphSnapshot['omissions'];
  diagnostics: ProjectGraphDiagnostic[];
  diagnosticCounts: ProjectGraphSnapshot['diagnosticCounts'];
  frameworkCoverage?: FrameworkCoverageSummary;
  nodes: GraphNode[];
  edges: GraphEdge[];
  pagination: {
    nodeOffset: number;
    nodeLimit: number;
    matchedNodes: number;
    returnedNodes: number;
    omittedNodes: number;
    edgeOffset: number;
    edgeLimit: number;
    matchedEdges: number;
    returnedEdges: number;
    omittedEdges: number;
    diagnosticOffset: number;
    diagnosticLimit: number;
    diagnosticCount: number;
    returnedDiagnostics: number;
    omittedDiagnostics: number;
    omissionOffset: number;
    omissionLimit: number;
    omissionCount: number;
    returnedOmissions: number;
    omittedOmissions: number;
    truncated: boolean;
  };
}

export function pageGraph(
  snapshot: ProjectGraphSnapshot,
  query: GraphQuery,
  cached: boolean,
): GraphPage {
  const nodeOffset = clampOffset(query.nodeOffset, 'nodeOffset');
  const nodeLimit = clampLimit(query.nodeLimit, 'nodeLimit', DEFAULT_NODE_LIMIT, MAX_NODE_LIMIT);
  const edgeOffset = clampOffset(query.edgeOffset, 'edgeOffset');
  const edgeLimit = clampLimit(query.edgeLimit, 'edgeLimit', DEFAULT_EDGE_LIMIT, MAX_EDGE_LIMIT);
  const diagnosticOffset = clampOffset(query.diagnosticOffset, 'diagnosticOffset');
  const diagnosticLimit = clampLimit(
    query.diagnosticLimit,
    'diagnosticLimit',
    DEFAULT_LIST_LIMIT,
    MAX_LIST_LIMIT,
  );
  const omissionOffset = clampOffset(query.omissionOffset, 'omissionOffset');
  const omissionLimit = clampLimit(
    query.omissionLimit,
    'omissionLimit',
    DEFAULT_LIST_LIMIT,
    MAX_LIST_LIMIT,
  );
  const nodeId = normalizeNodeId(query.nodeId);
  const nodeFound =
    nodeId === undefined ? undefined : snapshot.nodes.some((node) => node.id === nodeId);

  const matchedNodes = snapshot.nodes.filter((node) => {
    if (nodeId !== undefined && node.id !== nodeId) return false;
    if (query.nodeType && node.type !== query.nodeType) return false;
    return true;
  });
  const matchedEdges = snapshot.edges.filter((edge) => {
    if (nodeId !== undefined && edge.source !== nodeId && edge.target !== nodeId) return false;
    if (query.edgeType && edge.type !== query.edgeType) return false;
    return true;
  });
  const nodes = matchedNodes.slice(nodeOffset, nodeOffset + nodeLimit).map(publicNode);
  const edges = matchedEdges.slice(edgeOffset, edgeOffset + edgeLimit).map(publicEdge);
  const diagnostics = snapshot.diagnostics
    .slice(diagnosticOffset, diagnosticOffset + diagnosticLimit)
    .map(publicDiagnostic);
  const omissions = snapshot.omissions
    .slice(omissionOffset, omissionOffset + omissionLimit)
    .map((item) => ({ ...item, detail: redactText(item.detail) }));

  const omittedNodes = matchedNodes.length - nodes.length;
  const omittedEdges = matchedEdges.length - edges.length;
  const omittedDiagnostics = snapshot.diagnostics.length - diagnostics.length;
  const omittedOmissions = snapshot.omissions.length - omissions.length;
  const truncated =
    omittedNodes > 0 || omittedEdges > 0 || omittedDiagnostics > 0 || omittedOmissions > 0;

  return {
    ok: true,
    schemaVersion: snapshot.schemaVersion,
    cached,
    analysisDurationMs: snapshot.analysisDurationMs,
    nodeCount: snapshot.nodeCount,
    edgeCount: snapshot.edgeCount,
    linkedCalls: snapshot.linkedCalls,
    nodeCounts: countNodes(snapshot.nodes),
    edgeCounts: countEdges(snapshot.edges),
    filters: {
      nodeType: query.nodeType ?? null,
      edgeType: query.edgeType ?? null,
      nodeId: nodeId ?? null,
    },
    ...(nodeFound !== undefined ? { nodeFound } : {}),
    ...(nodeFound === false ? { message: `No graph node has id ${JSON.stringify(nodeId)}.` } : {}),
    omissions,
    diagnostics,
    diagnosticCounts: snapshot.diagnosticCounts,
    ...(snapshot.frameworkCoverage ? { frameworkCoverage: snapshot.frameworkCoverage } : {}),
    nodes,
    edges,
    pagination: {
      nodeOffset,
      nodeLimit,
      matchedNodes: matchedNodes.length,
      returnedNodes: nodes.length,
      omittedNodes,
      edgeOffset,
      edgeLimit,
      matchedEdges: matchedEdges.length,
      returnedEdges: edges.length,
      omittedEdges,
      diagnosticOffset,
      diagnosticLimit,
      diagnosticCount: snapshot.diagnostics.length,
      returnedDiagnostics: diagnostics.length,
      omittedDiagnostics,
      omissionOffset,
      omissionLimit,
      omissionCount: snapshot.omissions.length,
      returnedOmissions: omissions.length,
      omittedOmissions,
      truncated,
    },
  };
}

function publicNode(node: GraphNode): GraphNode {
  const copy: GraphNode = { id: node.id, type: node.type, name: node.name };
  if (node.filePath !== undefined) copy.filePath = node.filePath;
  if (node.location) copy.location = { ...node.location };
  if (node.metadata) {
    const metadata = redactMetadata(node.metadata);
    if (Object.keys(metadata).length > 0) copy.metadata = metadata;
  }
  return copy;
}

function publicEdge(edge: GraphEdge): GraphEdge {
  const copy: GraphEdge = { source: edge.source, target: edge.target, type: edge.type };
  if (edge.confidence) copy.confidence = edge.confidence;
  if (edge.evidence && edge.evidence.length > 0) {
    copy.evidence = edge.evidence.map((item) => redactText(item));
  }
  return copy;
}

function publicDiagnostic(item: ProjectGraphDiagnostic): ProjectGraphDiagnostic {
  return {
    ...item,
    detail: redactText(item.detail),
    ...(item.classificationEvidence
      ? { classificationEvidence: item.classificationEvidence.map((entry) => redactText(entry)) }
      : {}),
  };
}

function redactMetadata(metadata: Readonly<Record<string, JsonValue>>): Record<string, JsonValue> {
  const output: Record<string, JsonValue> = {};
  for (const key of Object.keys(metadata).sort()) {
    if (key === 'security' || key === 'authorization' || key === 'token') continue;
    const value = metadata[key];
    if (value !== undefined) output[key] = redactJson(value);
  }
  return output;
}

function redactJson(value: JsonValue): JsonValue {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactJson(item));
  if (value && typeof value === 'object') {
    const output: Record<string, JsonValue> = {};
    for (const key of Object.keys(value).sort()) {
      if (key === 'security' || key === 'authorization' || key === 'token') continue;
      const child = value[key];
      if (child !== undefined) output[key] = redactJson(child);
    }
    return output;
  }
  return value;
}

function countNodes(nodes: readonly GraphNode[]): Record<NodeType, number> {
  const counts = Object.fromEntries(NODE_TYPES.map((type) => [type, 0])) as Record<
    NodeType,
    number
  >;
  for (const node of nodes) counts[node.type] += 1;
  return counts;
}

function countEdges(edges: readonly GraphEdge[]): Record<EdgeType, number> {
  const counts = Object.fromEntries(EDGE_TYPES.map((type) => [type, 0])) as Record<
    EdgeType,
    number
  >;
  for (const edge of edges) counts[edge.type] += 1;
  return counts;
}

function normalizeNodeId(nodeId: string | undefined): string | undefined {
  if (nodeId === undefined) return undefined;
  if (nodeId.trim().length === 0 || nodeId.length > MAX_NODE_ID || nodeId.includes('\0')) {
    throw new ToolInputError(
      `nodeId must be a non-empty string of at most ${MAX_NODE_ID} characters.`,
    );
  }
  return nodeId;
}

function clampOffset(offset: number | undefined, label: string): number {
  if (offset === undefined) return 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) {
    throw new ToolInputError(`${label} must be an integer from 0 to ${MAX_OFFSET}.`);
  }
  return offset;
}

function clampLimit(
  limit: number | undefined,
  label: string,
  fallback: number,
  max: number,
): number {
  if (limit === undefined) return fallback;
  if (!Number.isInteger(limit) || limit < 1 || limit > max) {
    throw new ToolInputError(`${label} must be an integer from 1 to ${max}.`);
  }
  return limit;
}
