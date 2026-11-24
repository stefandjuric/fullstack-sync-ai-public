import type {
  DiagnosticClassification,
  EdgeType,
  ImpactRelation,
  NodeType,
  ProjectGraphDiagnostic,
} from '@fssync/core';

export const CONTEXT_VERSION = '2.0.0' as const;

export const TASK_DIRECTIONS = ['dependents', 'dependencies', 'both'] as const;

export type TaskDirection = (typeof TASK_DIRECTIONS)[number];

export type WalkDirection = 'dependents' | 'dependencies';

export const CONTEXT_NOTE =
  'Nodes are included by static graph reachability in the requested direction. Reachability does not mean the code runs, and it does not mean a change will break a dependent. The task description is metadata and is not used for retrieval.';

export const RANKING_POLICY =
  'Seeds first, then ambiguous matches, then retrieved nodes by category priority (contract nodes/paths, direct unresolved-local owners, behavioral symbols, non-leaf renders, modules/tests, leaf renders), shorter distance, type, and id. Tight budgets drop low-signal diagnostics, omissions, and leaf/peripheral nodes before contract paths and direct unresolved-local diagnostics.';

export interface SymbolSeed {
  name: string;
  file?: string;
}

export interface OperationSeed {
  method: string;
  path: string;
}

export interface TaskContextRequest {
  /** Stored on the envelope. Not parsed and not used to choose nodes. */
  description?: string;
  nodeIds?: readonly string[];
  symbols?: readonly (string | SymbolSeed)[];
  files?: readonly string[];
  operations?: readonly (string | OperationSeed)[];
  direction: TaskDirection;
  /** Defaults to 5. Counts edges. */
  maxDepth?: number;
  /** Defaults to semantic, which does not cross IMPORTS. */
  relation?: ImpactRelation;
  edgeType?: EdgeType;
  /** When omitted, every in-scope diagnostic is eligible. */
  classifications?: readonly DiagnosticClassification[];
  /** Maximum JSON length of this envelope, in characters. Not a token budget. */
  characterBudget: number;
}

export interface TaskOperationContract {
  method: string;
  path: string;
  operationId: string | null;
  parameters: readonly {
    name: string;
    in: string;
    required: boolean;
    schemaKind: string;
  }[];
  requestBodyRequired: boolean | null;
  responseStatuses: readonly string[];
}

export interface TaskContextTiming {
  cached: boolean;
  analysisDurationMs: number;
  assemblyDurationMs: number;
}

export interface TaskContextOptions {
  operations?: readonly TaskOperationContract[];
  /** Hard cap. characterBudget must be less than or equal to this when set. */
  maxSerializedChars?: number;
  /**
   * Independent UTF-8 byte cap for the serialized envelope.
   * characterBudget still counts JavaScript characters.
   */
  maxUtf8Bytes?: number;
  timing?: TaskContextTiming;
}

export interface ResolvedSeed {
  kind: 'nodeId' | 'symbol' | 'file' | 'operation';
  input: string;
  nodeId: string;
}

export interface AmbiguousMatch {
  nodeId: string;
  name: string;
  type: NodeType;
  filePath: string | null;
}

export interface AmbiguousSeed {
  kind: 'symbol';
  input: string;
  name: string;
  file: string | null;
  matches: AmbiguousMatch[];
}

export interface MissingSeed {
  kind: 'nodeId' | 'symbol' | 'file' | 'operation';
  input: string;
  message: string;
}

export interface ContextPathNode {
  id: string;
  type: NodeType;
  name: string;
}

export interface ContextPathEdge {
  id: string;
  source: string;
  target: string;
  type: EdgeType;
  evidence: string[];
}

/**
 * Normalized provenance entry referencing `envelope.nodes` (by `seedRef`) and `envelope.relationships`.
 * Use `resolveNodeProvenance` to reconstruct the full path of nodes, edges, and evidence strings.
 */
export interface ContextProvenance {
  /** Stable node ref (`n:<6-hex>`) matching a seed entry in `envelope.nodes`. */
  seedRef: string;
  direction: WalkDirection;
  distance: number;
  /** Ordered relationship IDs along the path from the seed to this node. */
  relationshipIds: string[];
}

export interface ResolvedProvenance {
  seedId: string;
  direction: WalkDirection;
  distance: number;
  path: ContextPathNode[];
  edges: ContextPathEdge[];
}

export interface ContextNode {
  /** Stable short node ref (`n:<6-hex>`) used by `relationships` and `provenance` to avoid repeating long node IDs. */
  ref: string;
  id: string;
  type: NodeType;
  name: string;
  filePath?: string;
  location?: { line: number; column: number };
  role: 'seed' | 'ambiguous-match' | 'retrieved';
  distance: number;
  provenance: ContextProvenance[];
}

export interface ContextRelationship {
  /** Stable deterministic relationship identifier (`rel:<8-hex>`). */
  id: string;
  /** Stable node ref (`n:<6-hex>`) of the source node in `envelope.nodes`. */
  sourceRef: string;
  /** Stable node ref (`n:<6-hex>`) of the target node in `envelope.nodes`. */
  targetRef: string;
  type: EdgeType;
  /** Stable evidence identifiers referencing `envelope.evidence`. */
  evidenceIds: string[];
}

export interface ContextDiagnostic {
  source: ProjectGraphDiagnostic['source'];
  file: string;
  line: number;
  column: number;
  reason: string;
  detail: string;
  classification: DiagnosticClassification | null;
  /** Stable evidence identifiers referencing `envelope.evidence`. */
  classificationEvidenceIds: string[];
  ownership: 'symbol' | 'file';
  ownerNodeId: string | null;
}

export interface ContextAnalysisOmission {
  file: string;
  line: number;
  column: number;
  reason: string;
  detail: string;
}

export interface EnvelopeIntegrityResult {
  valid: boolean;
  errors: string[];
}

export interface TaskContextEnvelope {
  ok: true;
  contextVersion: typeof CONTEXT_VERSION;
  graphSchemaVersion: '1.1.0';
  description: string | null;
  descriptionUsedForRetrieval: false;
  direction: TaskDirection;
  relation: ImpactRelation;
  edgeType: EdgeType | null;
  maxDepth: number;
  note: string;
  rankingPolicy: string;
  seeds: {
    resolved: ResolvedSeed[];
    ambiguous: AmbiguousSeed[];
    missing: MissingSeed[];
  };
  nodes: ContextNode[];
  relationships: ContextRelationship[];
  /** Deduplicated redacted evidence strings keyed by stable `ev:<8-hex>` identifiers. */
  evidence: Record<string, string>;
  operations: TaskOperationContract[];
  diagnostics: ContextDiagnostic[];
  analysisOmissions: ContextAnalysisOmission[];
  diagnosticSummary: {
    globalCount: number;
    globalStructuralCounts: Record<DiagnosticClassification, number>;
    taskScopedCount: number;
    taskScopedStructuralCounts: Record<DiagnosticClassification, number>;
    returnedCount: number;
    excludedByScope: number;
    excludedByClassification: number;
    excludedByBudget: number;
    symbolOwnedCount: number;
    fileOwnedCount: number;
    symbolSpansAvailable: boolean;
  };
  retrieval: {
    boundedByDepth: boolean;
    unretrievedBeyondDepth: number;
    budgetTruncated: boolean;
    characterBudget: number;
    serializedCharacters: number;
    omittedByBudget: {
      nodes: number;
      relationships: number;
      diagnostics: number;
      operations: number;
      analysisOmissions: number;
    };
  };
  timing: TaskContextTiming | null;
  limitations: string[];
}
