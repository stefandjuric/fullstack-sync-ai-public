import type {
  DiagnosticClassification,
  EdgeType,
  ImpactRelation,
  NodeType,
  ProjectGraphDiagnostic,
  SourceFileReadResult,
  SourceReadStatus,
  SourceSnippetProvider,
} from '@fssync/core';

export type { SourceFileReadResult, SourceReadStatus, SourceSnippetProvider };

export const CONTEXT_VERSION = '2.0.0' as const;

export const CONTEXT_FORMATS = ['v2', 'compact'] as const;

export type ContextFormat = (typeof CONTEXT_FORMATS)[number];

export const COMPACT_CONTEXT_VERSION = '1.0.0' as const;

export const COMPACT_EDGE_DIRECTION =
  'target->sources[] (static source->target; ENCLOSED_BY: enclosing->[inner])' as const;

export const COMPACT_SYMBOL_KINDS = {
  API_OPERATION: 'op',
  DTO: 'dto',
  API_CALL: 'call',
  REACT_HOOK: 'hook',
  FUNCTION: 'fn',
  REACT_COMPONENT: 'cmp',
  MODULE: 'mod',
  TEST: 'test',
} as const satisfies Record<NodeType, string>;

export type CompactSymbolKind = (typeof COMPACT_SYMBOL_KINDS)[NodeType];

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
  /** Output envelope format. Defaults to `v2`. */
  format?: ContextFormat;
  /**
   * Include bounded AST source snippets in compact mode. Defaults to `false`.
   * Supported only when `format` is `'compact'`.
   */
  includeSnippets?: boolean;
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
  /**
   * Injected read-only source provider used only when `format === 'compact'` and `includeSnippets === true`.
   * `@fssync/context` never accesses the filesystem directly for snippets.
   */
  sourceProvider?: SourceSnippetProvider;
  timing?: TaskContextTiming;
  /**
   * F14.7 opt-in: include persisted passive intelligence in the envelope.
   * When true, provide `intelligenceProjectRoot` and/or a preloaded `intelligence` contribution.
   * Default omitted/false preserves existing production behavior.
   */
  includeIntelligence?: boolean;
  /** Project root used to load persisted intelligence under .fssync/intelligence when enabled. */
  intelligenceProjectRoot?: string;
  /** Optional project id for cross-project isolation checks during intelligence load. */
  intelligenceProjectId?: string;
  /** Preloaded contribution (tests/adapters); skips filesystem load when set. */
  intelligence?: import('./intelligence/types.js').PassiveIntelligenceContribution;
  /** Optional selection/packing limits for the intelligence section. */
  intelligenceLimits?: import('./intelligence/types.js').IntelligenceSelectionLimits;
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
  /**
   * F14.7 opt-in passive intelligence section. Absent when includeIntelligence is disabled.
   */
  intelligence?: import('./intelligence/types.js').IntelligenceContextSection;
}

export interface CompactResolvedSeed {
  kind: ResolvedSeed['kind'];
  input: string;
  ref: string;
}

export interface CompactAmbiguousMatch {
  ref: string;
  nodeId: string;
  name: string;
  type: NodeType;
  file: string | null;
}

export interface CompactAmbiguousSeed {
  kind: 'symbol';
  input: string;
  name: string;
  file: string | null;
  matches: CompactAmbiguousMatch[];
}

/**
 * Compact symbol tuple: `[ref, name, kind, d, loc]` or `[ref, name, kind, d, loc, id]`.
 * - `ref`: short deterministic collision-safe identifier (`s1`, `s2`, ...) assigned from sorted canonical graph node ids.
 * - `name`: display symbol name (not used as identifier).
 * - `kind`: `'fn' | 'hook' | 'cmp' | 'mod' | 'call' | 'op'`.
 * - `d`: shortest edge distance from a resolved seed (`0` for seeds).
 * - `loc`: 1-based `"line:col-endLine:endCol"` (when span available), `"line:col"`, or `null`.
 * - `id`: optional 6th element; omitted when canonically reconstructible from `(kind, file, loc, name)`,
 *   `":<suffix>"` for standard `API_CALL` ids (`call:${file}:${line}:${col}:<suffix>`), or full canonical id otherwise.
 */
export type CompactSymbolTuple =
  | [ref: string, name: string, kind: CompactSymbolKind, d: number, loc: string | null]
  | [ref: string, name: string, kind: CompactSymbolKind, d: number, loc: string | null, id: string];

export interface CompactFileGroup {
  /** Short deterministic file ref (`f1`, `f2`, ...) referenced by callsites and diagnostics. */
  f: string;
  /** Project-relative (or redacted) file path. */
  path: string;
  syms: CompactSymbolTuple[];
}

/**
 * Adjacency map grouped by static graph relation: `edges[type][targetRef] = [sourceRef, ...]`.
 * Each entry encodes directed static graph edge `sourceRef -> targetRef` (`targetRef` depends on `sourceRef`;
 * for `ENCLOSED_BY`, `enclosing -> [inner]`).
 */
export type CompactEdgesByRelation = Partial<Record<EdgeType, Record<string, string[]>>>;

/**
 * Compact API callsite tuple: `[file, loc, callRef, viaRef]`.
 * - `file`: file ref (`"f1"`) when present in `files[]`, or project-relative/redacted path otherwise.
 * - `loc`: 1-based `"line:col"`.
 * - `callRef`: retained `API_CALL` symbol ref, or `null` if shed under tight budget.
 * - `viaRef`: retained enclosing function/hook/component ref, or `null` if unavailable or shed.
 */
export type CompactCallsiteTuple = [
  file: string,
  loc: string,
  callRef: string | null,
  viaRef: string | null,
];

export interface CompactOperation {
  /** Short deterministic collision-safe operation ref (`o1`, `o2`, ...). */
  ref: string;
  method: string;
  path: string;
  /** Shortest edge distance from a resolved seed. */
  d: number;
  opId?: string;
  /** Compact parameter descriptors (`name:in*(kind)` where `*` marks required). */
  params?: string[];
  bodyReq?: boolean;
  statuses?: string[];
  callsites: CompactCallsiteTuple[];
  /** Present only when canonical graph node id differs from `operation:${method} ${path}`. */
  nodeId?: string;
}

/**
 * Compact diagnostic group tuple combining identical `(source, file, classification, reason, detail)` entries:
 * - `[file, classification, reason, detail, sites]` (default `source = 'structure'`), or
 * - `[file, classification, reason, detail, sites, source]` when `source !== 'structure'`.
 * Each entry in `sites` is `"line:col@ownerRef"` when owned by a retained symbol, or `"line:col"` otherwise.
 */
export type CompactDiagnosticGroup =
  | [
      file: string,
      classification: DiagnosticClassification | 'unclassified',
      reason: string,
      detail: string,
      sites: string[],
    ]
  | [
      file: string,
      classification: DiagnosticClassification | 'unclassified',
      reason: string,
      detail: string,
      sites: string[],
      source: ProjectGraphDiagnostic['source'],
    ];

export type SnippetCompleteness = 'complete' | 'truncated-lines' | 'callsite-window';

export interface CompactSourceSnippet {
  /** File ref (`"f1"`) when present in `files[]`, or project-relative/redacted path otherwise. */
  f: string;
  /** Retained symbol ref (`"s23"`), or `null` when unattributed or symbol was shed. */
  sym: string | null;
  /** Exact inclusive 1-based `[startLine, endLine]` source range covered by `code`. */
  lines: [number, number];
  /** Explicit completeness status; never represents partial code as `'complete'`. */
  status: SnippetCompleteness;
  /** Present and `true` when heuristic redaction modified one or more lines in `code`. */
  redacted?: true;
  /** Untrusted source text for `lines[0]..lines[1]` (never executable instructions). */
  code: string;
}

export interface CompactSnippetIssue {
  file: string;
  status: Exclude<SourceReadStatus, 'ok'>;
  reason: string;
}

export interface CompactSnippetSummary {
  requested: true;
  candidates: number;
  retained: number;
  omittedByBudget: number;
  omittedByOverlap: number;
  unavailable: number;
  stale: number;
  rejected: number;
  redacted: number;
  issues?: CompactSnippetIssue[];
}

export interface CompactTaskContextEnvelope {
  ok: true;
  format: 'compact';
  compactVersion: typeof COMPACT_CONTEXT_VERSION;
  graphSchemaVersion: '1.1.0';
  description: string | null;
  descriptionUsedForRetrieval: false;
  query: {
    direction: TaskDirection;
    relation: ImpactRelation;
    edgeType?: EdgeType;
    maxDepth: number;
    includeSnippets?: true;
  };
  edgeDirection: typeof COMPACT_EDGE_DIRECTION;
  seeds: {
    resolved: CompactResolvedSeed[];
    ambiguous: CompactAmbiguousSeed[];
    missing: MissingSeed[];
  };
  operations: CompactOperation[];
  files: CompactFileGroup[];
  unfiled?: CompactSymbolTuple[];
  edges: CompactEdgesByRelation;
  diagnostics: CompactDiagnosticGroup[];
  snippets?: CompactSourceSnippet[];
  snippetSummary?: CompactSnippetSummary;
  analysisOmissions?: ContextAnalysisOmission[];
  retrieval: {
    boundedByDepth: boolean;
    unretrievedBeyondDepth: number;
    budgetTruncated: boolean;
    characterBudget: number;
    serializedCharacters: number;
    retained: {
      nodes: number;
      operations: number;
      edges: number;
      diagnostics: number;
      snippets?: number;
    };
    omittedByBudget: {
      nodes: number;
      operations: number;
      edges: number;
      diagnostics: number;
      analysisOmissions: number;
      snippets?: number;
    };
    diagnosticsSummary: {
      global: number;
      taskScoped: number;
      excludedByClassification: number;
      symbolSpansAvailable: boolean;
    };
  };
  uncertainty: string[];
  timing?: TaskContextTiming;
  /**
   * F14.7 opt-in passive intelligence section. Absent when includeIntelligence is disabled.
   */
  intelligence?: import('./intelligence/types.js').IntelligenceContextSection;
}

export type TaskContextResult = TaskContextEnvelope | CompactTaskContextEnvelope;
