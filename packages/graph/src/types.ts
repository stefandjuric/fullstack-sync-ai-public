export const GRAPH_SCHEMA_VERSION = '1.1.0' as const;

export const NODE_TYPES = [
  'API_OPERATION',
  'DTO',
  'API_CALL',
  'FUNCTION',
  'REACT_HOOK',
  'REACT_COMPONENT',
  'MODULE',
  'TEST',
] as const;

export type NodeType = (typeof NODE_TYPES)[number];

export const EDGE_TYPES = [
  'DEPENDS_ON',
  'CALLS',
  'REFERENCES',
  'IMPORTS',
  'CONSUMES_API',
  'USES_HOOK',
  'USES_DTO',
  'RENDERS',
  'ENCLOSED_BY',
] as const;

export type EdgeType = (typeof EDGE_TYPES)[number];

/** Matches report confidence. Defined here so the graph package stays dependency-free. */
export type Confidence = 'high' | 'medium' | 'low';

/** 1-based line and column. The file path lives on the node, not here. */
export interface SourceLocation {
  line: number;
  column: number;
}

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { readonly [key: string]: JsonValue };

export interface GraphNode {
  id: string;
  type: NodeType;
  name: string;
  filePath?: string;
  location?: SourceLocation;
  metadata?: Readonly<Record<string, JsonValue>>;
}

/**
 * Directed edge stored for impact traversal.
 *
 * `source → target` means `target` depends on `source`.
 * Read `CALLS`, `REFERENCES`, `IMPORTS`, `RENDERS`, `USES_HOOK`, `USES_DTO`,
 * and `CONSUMES_API` as `target <type> source`. The caller is the target of a
 * `CALLS` edge. `REFERENCES` is a mention that is not a call. `RENDERS` is a
 * JSX tag. The consumed operation is the source of a `CONSUMES_API` edge.
 * `ENCLOSED_BY` points from the inner declaration to the nearest enclosing
 * function, hook, or component. Read it as "source is enclosed by target".
 * That containment is not a call and does not mean the inner declaration runs.
 */
export interface GraphEdge {
  /** Node that is depended on. */
  source: string;
  /** Node that depends on `source`. */
  target: string;
  type: EdgeType;
  evidence?: readonly string[];
  confidence?: Confidence;
}

export interface GraphJson {
  schemaVersion: typeof GRAPH_SCHEMA_VERSION;
  nodes: GraphNode[];
  edges: GraphEdge[];
}
