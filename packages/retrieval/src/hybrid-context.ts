import { createHash } from 'node:crypto';
import type {
  AmbiguousSeed,
  MissingSeed,
  TaskOperationContract,
} from '@fssync/context';
import {
  buildChunkId,
  redactSourceLines,
  redactSourcePath,
  redactSourceText,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type DiagnosticClassification,
  type GraphChunkIndex,
  type GraphNode,
  type ProjectGraphDiagnostic,
  type ProjectGraphSnapshot,
  type SourceChunk,
  type SourceChunkCompleteness,
  type SourceChunkKind,
  type SourceChunkSpan,
  type SymbolSpan,
} from '@fssync/core';
import { isBm25IndexStale } from './bm25.js';
import {
  computeSharedSurplus,
  formatOmittedEvidencePointer,
  planEvidenceReservations,
  reservationAllowsSpend,
  type ReservationSpendState,
} from './context-reservation.js';
import {
  retrieveHybridCandidates,
  type HybridRetrievalMode,
  type HybridRetrievalOptions,
  type HybridRetrievalRequest,
  type HybridRetrievalResult,
} from './hybrid.js';
import type {
  FusedHybridCandidate,
  HybridCandidateSource,
  HybridGraphAssociation,
} from './rrf.js';
import {
  consolidateStructuralCandidates,
  type StructuralConsolidationReport,
  type StructuralPackingMode,
} from './structural-packing.js';
import type { Bm25Index } from './types.js';

export type { StructuralPackingMode, StructuralConsolidationReport };

export const HYBRID_CONTEXT_VERSION = '0.1.0-experimental' as const;
export const HYBRID_COMPACT_CONTEXT_VERSION = '0.2.0-experimental-compact' as const;
export const HYBRID_INTEGRITY_RECEIPT_VERSION = '1.0.0' as const;

export type HybridEnvelopeRepresentation = 'full' | 'compact';

/**
 * Candidate packing / evidence-allocation policy (retrieval ranking is unchanged):
 * - `rank-first`: greedy fused-rank order (F8.19 default)
 * - `size-aware`: protect top ranks, then pick by score/size utility
 * - `source-protected`: shrink Phase-A API/metadata soft caps and prefer trimmed
 *   contracts so high-value source chunks are not crowded out by API anchors
 * - `adaptive-marginal`: category-aware marginal value packing (score / cost with
 *   underrepresented evidence-category boost; no rigid FE/BE quotas)
 * - `adaptive-combined`: source-protected Phase A + adaptive-marginal Phase B +
 *   narrow serialization efficiency trims (callsites / trimmed contract fields)
 * - `adaptive-combined-reserved`: same Phase A as adaptive-combined, plus experimental
 *   pre-render score-proportional reservations so admitted source groups are not
 *   starved by an oversized early candidate (F14-R2.2; opt-in only)
 */
export type HybridPackingPolicy =
  | 'rank-first'
  | 'size-aware'
  | 'source-protected'
  | 'adaptive-marginal'
  | 'adaptive-combined'
  | 'adaptive-combined-reserved';

export type HybridContextErrorCode =
  | 'INSUFFICIENT_BUDGET'
  | 'STALE_SNAPSHOT'
  | 'INCONSISTENT_SNAPSHOT'
  | 'INVALID_GRAPH_REFERENCE'
  | 'INVALID_CHUNK_INTEGRITY'
  | 'UNREDACTED_SENSITIVE_DATA'
  | 'INVALID_OPTIONS';

export class HybridContextError extends Error {
  readonly code: HybridContextErrorCode;

  constructor(message: string, code: HybridContextErrorCode) {
    super(message);
    this.name = 'HybridContextError';
    this.code = code;
  }
}

/**
 * Compact graph node tuple:
 * `[ref, type, name, fileRefOrNull, lineOrNull, distanceOrNull, seedFlag]`
 * where `seedFlag`: `0 = supporting`, `1 = explicit seed`, `2 = discovered lexical seed`.
 */
export type HybridCompactNodeTuple = readonly [
  string,
  string,
  string,
  string | null,
  number | null,
  number | null,
  0 | 1 | 2,
];

/** Compact grouped edges: `edgeType -> targetRef -> sorted sourceRefs[]`. */
export type HybridCompactEdges = Record<string, Record<string, string[]>>;

/** Compact API callsite tuple: `[fileRef, "line:col", viaNodeRefOrNull]`. */
export type HybridCompactCallsite = readonly [string, string, string | null];

export interface HybridCompactOperation {
  readonly r: string;
  readonly method: string;
  readonly path: string;
  readonly d: number | null;
  readonly opId?: string;
  readonly params?: readonly string[];
  readonly bodyReq?: boolean;
  readonly statuses?: readonly string[];
  readonly callsites: readonly HybridCompactCallsite[];
}

/** Compact diagnostic tuple: `[fileRef, line, col, reason, classification, ownerRefOrNull]`. */
export type HybridCompactDiagnosticTuple = readonly [
  string,
  number,
  number,
  string,
  DiagnosticClassification | null,
  string | null,
];

export interface HybridCompactOmission {
  readonly f: string;
  readonly line: number;
  readonly col: number;
  readonly reason: string;
  readonly detail: string;
}

/**
 * Lossless chunk provenance tuple:
 * - Full (`0.1.0-experimental`): `[rank, fusedScore, graphRankOrNull, bm25RankOrNull, bm25ScoreOrNull, srcCode, assocCode, distOrNull, flags?]`
 * - Compact (`0.2.0-experimental-compact`): `[srcCode, assocCode, distOrNull, flags?]` (full numeric scores/ranks kept in internal `HybridContextIntegrityReceipt`)
 * - `srcCode`: combination of `'g'` (graph), `'e'` (graph-expansion), `'b'` (bm25)
 * - `assocCode`: `'d'` (direct), `'i'` (inherited), `'h'` (enclosing-header), `'o'` (operation-callsite), `'m'` (module-co-located), `'n'` (none)
 * - `flags` (optional): combination of `'O'` (orphan), `'A'` (ambiguous ownership), `'R'` (orphan rescued)
 */
export type HybridChunkProvenanceTuple =
  | readonly [number, number, number | null, number | null, number | null, string, string, number | null]
  | readonly [number, number, number | null, number | null, number | null, string, string, number | null, string]
  | readonly [string, string, number | null]
  | readonly [string, string, number | null, string];

export interface DecodedHybridChunkProvenance {
  readonly rank: number | null;
  readonly fusedScore: number | null;
  readonly graphRank: number | null;
  readonly bm25Rank: number | null;
  readonly bm25Score: number | null;
  readonly sources: readonly HybridCandidateSource[];
  readonly graphAssociation: HybridGraphAssociation;
  readonly graphDistance: number | null;
  readonly isOrphan: boolean;
  readonly hasAmbiguousOwnership: boolean;
  readonly rescued: boolean;
}

export interface HybridChunkReceiptEntry {
  readonly chunkId: string;
  readonly file: string;
  readonly contentHash: string;
  readonly sourceFileHash: string | null;
  readonly rank: number;
  readonly fusedScore: number;
  readonly graphRank: number | null;
  readonly bm25Rank: number | null;
  readonly bm25Score: number | null;
}

/**
 * Internal integrity receipt retained outside the model-facing wire payload when using
 * `representation: 'compact'`, preserving full SHA-256 validation, source freshness,
 * and exact retrieval provenance without inflating BPE token count.
 */
export interface HybridContextIntegrityReceipt {
  readonly version: typeof HYBRID_INTEGRITY_RECEIPT_VERSION;
  readonly envelopeVersion:
    | typeof HYBRID_CONTEXT_VERSION
    | typeof HYBRID_COMPACT_CONTEXT_VERSION;
  readonly representation: HybridEnvelopeRepresentation;
  readonly corpusFingerprint: string;
  readonly graphFingerprint: string;
  readonly envelopeSha256: string;
  readonly verified: true;
  readonly chunks: Readonly<Record<string, HybridChunkReceiptEntry>>;
}

export interface HybridContextAssemblyResult {
  readonly envelope: HybridContextEnvelope;
  readonly receipt: HybridContextIntegrityReceipt;
  readonly serialized: string;
}

export interface HybridContextChunk {
  readonly r: string;
  /** Present only when canonical chunk ID is non-standard; otherwise losslessly reconstructed by `reconstructHybridChunkId`. */
  readonly id?: string;
  readonly f: string;
  readonly k: SourceChunkKind;
  readonly sym?: string;
  readonly enc?: string;
  readonly span: readonly [number, number, number, number];
  /** Omitted when `'complete'` (default); explicitly present for `'decomposed-header'` or other states. */
  readonly st?: SourceChunkCompleteness;
  readonly ov?: true;
  readonly origSpan?: readonly [number, number, number, number];
  readonly red?: true;
  /** Exact SHA-256 hex digest of `text` (inline in `'full'`, moved to internal integrity receipt in `'compact'`). */
  readonly hash?: string;
  readonly p?: string;
  readonly ch?: readonly string[];
  readonly nodes?: readonly string[];
  readonly prov: HybridChunkProvenanceTuple;
  /** Inline per-chunk untrusted marker in `'full'`; hoisted to envelope-level `chunksUntrusted: true` in `'compact'`. */
  readonly untrusted?: true;
  readonly text: string;
}

export interface HybridBudgetUtilization {
  readonly rawSourceChars: number;
  readonly serializedSourceChars: number;
  readonly metadataChars: number;
  readonly sourceShare: number;
  readonly metadataShare: number;
  /** Exact UTF-16 character sizes: `[chunks, operations, graph, diagnostics, analysisOmissions, overhead]`. */
  readonly sections: readonly [number, number, number, number, number, number];
}

export interface HybridOmissionSummary {
  readonly chunksByBudget?: number;
  readonly chunksByOverlap?: number;
  readonly oversizedCandidates?: number;
  readonly operations?: number;
  readonly operationDetailsTrimmed?: number;
  readonly nodes?: number;
  readonly diagnostics?: number;
  readonly analysisOmissions?: number;
  readonly orphanRescuesConsidered?: number;
  readonly orphanRescuesIncluded?: number;
  readonly orphanRescuesSkipped?: number;
  /** Admitted source groups that received a reservation but were not packed (F14-R2.2). */
  readonly admittedStarved?: number;
  /** Deterministic pointers naming omitted admitted evidence (never silent). */
  readonly omittedEvidencePointers?: readonly string[];
  /** Experimental reservation plan version when packingPolicy uses reservations. */
  readonly reservationVersion?: string;
  /** F14-R5 structural consolidation summary when enabled. */
  readonly structuralPackingVersion?: string;
  readonly structuralOverlapsMerged?: number;
  readonly structuralAdjacentMerged?: number;
  readonly structuralDuplicateCharsAvoided?: number;
}

export interface HybridContextEnvelope {
  readonly version:
    | typeof HYBRID_CONTEXT_VERSION
    | typeof HYBRID_COMPACT_CONTEXT_VERSION;
  readonly experimental: true;
  readonly note: string;
  /** Envelope-level untrusted declaration in `'compact'` wire format (all chunks are untrusted source data). */
  readonly chunksUntrusted?: true;
  readonly files: Record<string, string>;
  readonly seeds: {
    readonly explicit?: {
      readonly resolved: readonly { readonly ref: string; readonly nodeId: string }[];
      readonly ambiguous?: readonly AmbiguousSeed[];
      readonly missing?: readonly MissingSeed[];
    };
    readonly discovered?: {
      readonly seedRefs: readonly string[];
      readonly fromChunks: readonly {
        readonly chunkId: string;
        readonly bm25Rank: number;
        readonly assoc: 'direct' | 'inherited';
        readonly ambig?: true;
        readonly nodeRefs: readonly string[];
      }[];
      readonly skippedOrphans: number;
      readonly ambiguousChunks: number;
    };
  };
  readonly operations: readonly HybridCompactOperation[];
  readonly nodes: readonly HybridCompactNodeTuple[];
  readonly edges: HybridCompactEdges;
  readonly diagnostics: readonly HybridCompactDiagnosticTuple[];
  readonly analysisOmissions: readonly HybridCompactOmission[];
  readonly chunks: readonly HybridContextChunk[];
  readonly retrieval: {
    readonly mode: HybridRetrievalMode;
    readonly seeded: boolean;
    readonly query: string;
    readonly packing: HybridPackingPolicy;
    /** `[k, graphWeight, bm25Weight]` */
    readonly rrf: readonly [number, number, number];
    readonly boundedByDepth?: true;
    readonly unretrievedBeyondDepth?: number;
    /** Inline in `'full'` (`0.1.0-experimental`); moved to internal receipt in `'compact'`. */
    readonly corpusFp?: string;
    /** Inline in `'full'` (`0.1.0-experimental`); moved to internal receipt in `'compact'`. */
    readonly graphFp?: string;
    readonly verified: true;
    /** Present when lexical-to-graph expansion ran: `[addedChunks, expandedNodes, boundedByLimit ? 1 : 0]`. */
    readonly exp?: readonly [number, number, 0 | 1];
  };
  readonly omissions: HybridOmissionSummary;
  readonly budget: {
    readonly characterBudget: number;
    readonly maxUtf8Bytes?: number;
    readonly serializedCharacters: number;
    readonly utf8Bytes: number;
    readonly truncated: boolean;
    readonly util: HybridBudgetUtilization;
  };
  readonly uncertainty: readonly string[];
}

export interface AssembleHybridContextOptions extends HybridRetrievalOptions {
  /** Exact UTF-16 character budget for the complete serialized JSON payload (default 16000). */
  readonly characterBudget?: number;
  /** Optional independent UTF-8 byte budget for the complete serialized JSON payload. */
  readonly maxUtf8Bytes?: number;
  /** Hard safety ceiling on characterBudget (default 262144). */
  readonly maxSerializedChars?: number;
  /** Wire representation: `'full'` (`0.1.0-experimental`, default) or `'compact'` (`0.2.0-experimental-compact` with internal integrity receipt). */
  readonly representation?: HybridEnvelopeRepresentation;
  /** Optional OpenAPI operation summaries from the contract. */
  readonly operations?: readonly TaskOperationContract[];
  /** Optional diagnostic classification filter. */
  readonly classifications?: readonly DiagnosticClassification[];
  /**
   * Diagnostic scoping hop radius around primary anchors in Phase A:
   * - `0` (default): primary anchor files/nodes and operation callsites only.
   * - `1`: also includes bounded high-signal diagnostics on direct 1-hop semantic neighbors along the traversal direction.
   */
  readonly diagnosticScopeHops?: 0 | 1;
  /** Maximum high-signal diagnostics admitted from 1-hop semantic neighbors when `diagnosticScopeHops === 1` (default 6). */
  readonly maxOneHopDiagnostics?: number;
  /** Candidate packing policy: `'rank-first'` (default) or `'size-aware'`. */
  readonly packingPolicy?: HybridPackingPolicy;
  /**
   * When `packingPolicy` is `adaptive-combined-reserved`, unused reservation capacity
   * returns to a shared surplus pool for later admitted/supporting candidates (default true).
   * Set false to isolate strict reservation-only packing (ablation arm C).
   */
  readonly redistributeUnusedReservations?: boolean;
  /**
   * F14-R5 experimental structural candidate consolidation before pack (default `'off'`).
   * Retrieval ranking remains unchanged. Keep embeddings disabled for primary packing ablations.
   */
  readonly structuralPackingMode?: StructuralPackingMode;
  /** Enable bounded rescue opportunity for high-ranked lexical-only orphan chunks (default true). */
  readonly enableOrphanPreservation?: boolean;
  /** Maximum rescued lexical-only orphans (default 2). */
  readonly maxOrphanRescues?: number;
  /** Maximum BM25 rank for an orphan chunk to qualify for rescue (default 5). */
  readonly orphanMaxBm25Rank?: number;
  /** Minimum relative BM25 score vs top lexical hit for orphan rescue (default 0.55). */
  readonly orphanMinRelativeBm25Score?: number;
  /** Fail closed on stale snapshot / broken refs / unredacted sensitive data (default true). */
  readonly strictIntegrity?: boolean;
}

export interface ValidateHybridContextOptions {
  readonly maxUtf8Bytes?: number;
  readonly snapshot?: ProjectGraphSnapshot;
  readonly graphChunkIndex?: GraphChunkIndex;
  readonly bm25Index?: Bm25Index;
  /** Internal integrity receipt for full SHA-256 verification of `'compact'` (or `'full'`) envelopes. */
  readonly receipt?: HybridContextIntegrityReceipt;
}

export interface HybridEnvelopeValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

const DEFAULT_CHARACTER_BUDGET = 16_000;
const DEFAULT_MAX_SERIALIZED_CHARS = 256 * 1024;
const DEFAULT_MAX_ORPHAN_RESCUES = 2;
const DEFAULT_ORPHAN_MAX_BM25_RANK = 5;
const DEFAULT_ORPHAN_MIN_RELATIVE_SCORE = 0.55;
const PROTECTED_TOP_RANKS_FOR_SIZE_AWARE = 3;
const SIZE_AWARE_LOOKAHEAD = 6;
const SIZE_AWARE_MIN_SIZE_FLOOR = 250;
const SIZE_AWARE_EXPONENT = 0.25;
const ADAPTIVE_LOOKAHEAD = 10;
const ADAPTIVE_MIN_SIZE_FLOOR = 200;
const ADAPTIVE_COST_EXPONENT = 0.35;
const ADAPTIVE_PROTECTED_TOP_RANKS = 3;
const SOURCE_PROTECTED_MAX_PHASE_A_OPS = 3;
const SOURCE_PROTECTED_MAX_CALLSITES = 2;
const MIN_PRIMARY_BEFORE_ORPHAN_RESCUE = 3;
const TRIAL_SEAL_MARGIN = 128;

type EvidenceCategory =
  | 'frontend-source'
  | 'backend-source'
  | 'test-evidence'
  | 'business-rule'
  | 'other-source';

function packingProtectsSource(policy: HybridPackingPolicy): boolean {
  return (
    policy === 'source-protected' ||
    policy === 'adaptive-combined' ||
    policy === 'adaptive-combined-reserved'
  );
}

function packingUsesAdaptiveMarginal(policy: HybridPackingPolicy): boolean {
  return (
    policy === 'adaptive-marginal' ||
    policy === 'adaptive-combined' ||
    policy === 'adaptive-combined-reserved'
  );
}

function packingUsesReservations(policy: HybridPackingPolicy): boolean {
  return policy === 'adaptive-combined-reserved';
}

function packingUsesSizeAwareSelection(policy: HybridPackingPolicy): boolean {
  return policy === 'size-aware' || packingUsesAdaptiveMarginal(policy);
}

function classifyChunkEvidenceCategory(candidate: FusedHybridCandidate): EvidenceCategory {
  const file = candidate.file.replace(/\\/g, '/');
  const sym = candidate.chunk.symbolName ?? '';
  if (
    /\.(test|spec)\.[tj]sx?$/i.test(file) ||
    /Tests?\.cs$/i.test(file) ||
    /\/tests?\//i.test(file)
  ) {
    return 'test-evidence';
  }
  if (
    /Policy|Rules?|Workflow|Validator|Invariant/i.test(sym) ||
    /\/(Domain|Policies|Rules)\//i.test(file)
  ) {
    return 'business-rule';
  }
  if (
    file.includes('apps/web/') ||
    file.includes('/web/src/') ||
    /\.[tj]sx?$/i.test(file)
  ) {
    if (/\.cs$/i.test(file)) return 'backend-source';
    return 'frontend-source';
  }
  if (/\.cs$/i.test(file) || file.includes('apps/api/')) {
    return 'backend-source';
  }
  return 'other-source';
}

const SEMANTIC_EDGE_TYPES = new Set<string>([
  'CALLS',
  'RENDERS',
  'USES_HOOK',
  'CONSUMES_API',
  'REFERENCES',
  'ENCLOSED_BY',
]);

const LOW_PRIORITY_DIAG_CLASSES = new Set<DiagnosticClassification>([
  'framework-boundary',
  'external-boundary',
]);

const DIAG_CLASS_RANK: Record<DiagnosticClassification, number> = {
  'unresolved-local': 0,
  unknown: 1,
  'unsupported-pattern': 2,
  'external-boundary': 3,
  'framework-boundary': 4,
};

const NODE_TYPE_RANK: Record<string, number> = {
  API_OPERATION: 0,
  DTO: 1,
  API_CALL: 2,
  REACT_HOOK: 3,
  FUNCTION: 4,
  REACT_COMPONENT: 5,
  MODULE: 6,
  TEST: 7,
};

const ASSOC_TO_CODE: Record<HybridGraphAssociation, string> = {
  direct: 'd',
  inherited: 'i',
  'enclosing-header': 'h',
  'operation-callsite': 'o',
  'module-co-located': 'm',
  none: 'n',
};

const CODE_TO_ASSOC: Record<string, HybridGraphAssociation> = {
  d: 'direct',
  i: 'inherited',
  h: 'enclosing-header',
  o: 'operation-callsite',
  m: 'module-co-located',
  n: 'none',
};

function encodeSources(sources: readonly HybridCandidateSource[]): string {
  let out = '';
  if (sources.includes('graph')) out += 'g';
  if (sources.includes('graph-expansion')) out += 'e';
  if (sources.includes('bm25')) out += 'b';
  if (sources.includes('embedding')) out += 'v';
  return out;
}

export function decodeHybridChunkProvenance(
  tuple: HybridChunkProvenanceTuple,
  receiptEntry?: HybridChunkReceiptEntry,
): DecodedHybridChunkProvenance {
  let rank: number | null;
  let fusedScore: number | null;
  let graphRank: number | null;
  let bm25Rank: number | null;
  let bm25Score: number | null;
  let srcCode: string;
  let assocCode: string;
  let graphDistance: number | null;
  let flags: string;

  if (tuple.length <= 4) {
    srcCode = tuple[0] as string;
    assocCode = tuple[1] as string;
    graphDistance = tuple[2] as number | null;
    flags = tuple.length === 4 ? (tuple[3] as string) : '';
    rank = receiptEntry?.rank ?? null;
    fusedScore = receiptEntry?.fusedScore ?? null;
    graphRank = receiptEntry?.graphRank ?? null;
    bm25Rank = receiptEntry?.bm25Rank ?? null;
    bm25Score = receiptEntry?.bm25Score ?? null;
  } else {
    rank = tuple[0] as number;
    fusedScore = tuple[1] as number;
    graphRank = tuple[2] as number | null;
    bm25Rank = tuple[3] as number | null;
    bm25Score = tuple[4] as number | null;
    srcCode = tuple[5] as string;
    assocCode = tuple[6] as string;
    graphDistance = tuple[7] as number | null;
    flags = tuple.length === 9 ? (tuple[8] as string) : '';
  }

  const sources: HybridCandidateSource[] = [];
  if (srcCode.includes('b')) sources.push('bm25');
  if (srcCode.includes('g')) sources.push('graph');
  if (srcCode.includes('e')) sources.push('graph-expansion');
  if (srcCode.includes('v')) sources.push('embedding');
  sources.sort((a, b) => a.localeCompare(b));

  return {
    rank,
    fusedScore,
    graphRank,
    bm25Rank,
    bm25Score,
    sources,
    graphAssociation: CODE_TO_ASSOC[assocCode] ?? 'none',
    graphDistance,
    isOrphan: flags.includes('O'),
    hasAmbiguousOwnership: flags.includes('A'),
    rescued: flags.includes('R'),
  };
}

/**
 * Losslessly reconstructs the canonical chunk ID for any chunk in a `HybridContextEnvelope`.
 */
export function reconstructHybridChunkId(
  envelope: Pick<HybridContextEnvelope, 'files'>,
  chunk: HybridContextChunk,
): string {
  if (chunk.id !== undefined) return chunk.id;
  const file = envelope.files[chunk.f] ?? chunk.f;
  return buildChunkId(file, chunk.k, chunk.sym ?? null, chunk.enc ?? null, {
    startLine: chunk.span[0],
    startColumn: chunk.span[1],
    endLine: chunk.span[2],
    endColumn: chunk.span[3],
  });
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function spansOverlap(a: SourceChunkSpan, b: SourceChunkSpan): boolean {
  if (a.endLine < b.startLine || b.endLine < a.startLine) return false;
  if (a.endLine === b.startLine && a.endColumn < b.startColumn) return false;
  if (b.endLine === a.startLine && b.endColumn < a.endColumn) return false;
  return true;
}

function isValidSpan(span: SourceChunkSpan): boolean {
  if (
    !Number.isInteger(span.startLine) ||
    !Number.isInteger(span.startColumn) ||
    !Number.isInteger(span.endLine) ||
    !Number.isInteger(span.endColumn)
  ) {
    return false;
  }
  if (span.startLine < 1 || span.startColumn < 1 || span.endLine < 1 || span.endColumn < 1) {
    return false;
  }
  if (span.endLine < span.startLine) return false;
  if (span.endLine === span.startLine && span.endColumn < span.startColumn) return false;
  return true;
}

function hasUnredactedSensitiveData(text: string): boolean {
  const lines = text.split(/\r?\n/);
  const { redactedCount } = redactSourceLines(lines);
  return redactedCount > 0;
}

function compareRefs(left: string, right: string): number {
  const lp = left[0] ?? '';
  const rp = right[0] ?? '';
  if (lp !== rp) return lp.localeCompare(rp);
  const ln = Number(left.slice(1));
  const rn = Number(right.slice(1));
  if (!Number.isNaN(ln) && !Number.isNaN(rn)) return ln - rn;
  return left.localeCompare(right);
}

function parseOperationName(name: string): { method: string; path: string } {
  const idx = name.indexOf(' ');
  if (idx <= 0) return { method: 'UNKNOWN', path: name };
  return { method: name.slice(0, idx).trim(), path: name.slice(idx + 1).trim() };
}

function computeSnapshotFingerprint(snapshot: ProjectGraphSnapshot): string {
  const hash = createHash('sha256');
  hash.update(`schema:${snapshot.schemaVersion}\n`, 'utf8');
  const nodeIds = snapshot.nodes.map((n) => n.id).sort((a, b) => a.localeCompare(b));
  for (const id of nodeIds) hash.update(`n:${id}\n`, 'utf8');
  const edgeKeys = snapshot.edges
    .map((e) => `${e.source}|${e.type}|${e.target}`)
    .sort((a, b) => a.localeCompare(b));
  for (const key of edgeKeys) hash.update(`e:${key}\n`, 'utf8');
  const fileEntries = Object.entries(snapshot.fileHashes ?? {}).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  for (const [file, fh] of fileEntries) hash.update(`f:${file}=${fh}\n`, 'utf8');
  return hash.digest('hex');
}

function verifySnapshotCompatibility(
  snapshot: ProjectGraphSnapshot,
  graphChunkIndex: GraphChunkIndex,
  bm25Index: Bm25Index,
  mode: HybridRetrievalMode,
  strictIntegrity: boolean,
  verifyFreshness: boolean,
): void {
  const snapshotHashes = snapshot.fileHashes ?? {};

  if (verifyFreshness && (mode !== 'graph-only' || strictIntegrity)) {
    const staleness = isBm25IndexStale(bm25Index, snapshotHashes);
    const addedChunkedFiles = staleness.addedFiles.filter(
      (file) => (graphChunkIndex.chunksByFile.get(file)?.length ?? 0) > 0,
    );
    if (
      staleness.changedFiles.length > 0 ||
      staleness.removedFiles.length > 0 ||
      addedChunkedFiles.length > 0
    ) {
      const reasons: string[] = [];
      if (staleness.changedFiles.length > 0) {
        reasons.push(`changed files: ${staleness.changedFiles.slice(0, 5).join(', ')}`);
      }
      if (staleness.removedFiles.length > 0) {
        reasons.push(`removed files: ${staleness.removedFiles.slice(0, 5).join(', ')}`);
      }
      if (addedChunkedFiles.length > 0) {
        reasons.push(`added chunked files: ${addedChunkedFiles.slice(0, 5).join(', ')}`);
      }
      throw new HybridContextError(
        `Stale BM25 index relative to project snapshot (${reasons.join('; ')}).`,
        'STALE_SNAPSHOT',
      );
    }
  }

  const nodeIds = new Set(snapshot.nodes.map((n) => n.id));
  if (strictIntegrity && graphChunkIndex.diagnostics.invalidReferences.length > 0) {
    const sample = graphChunkIndex.diagnostics.invalidReferences[0]!;
    throw new HybridContextError(
      `Invalid graphChunkIndex reference on chunk "${sample.chunkId}" (${sample.reason}: ${sample.targetId}).`,
      'INVALID_GRAPH_REFERENCE',
    );
  }

  for (const chunk of graphChunkIndex.chunkById.values()) {
    if (verifyFreshness && snapshotHashes[chunk.file] !== undefined) {
      if (!chunk.sourceFileHash || chunk.sourceFileHash !== snapshotHashes[chunk.file]) {
        throw new HybridContextError(
          `Stale graphChunkIndex chunk "${chunk.id}" for "${chunk.file}": sourceFileHash mismatch against snapshot.`,
          'STALE_SNAPSHOT',
        );
      }
    }
    if (strictIntegrity) {
      for (const nid of chunk.graphNodeIds) {
        if (!nodeIds.has(nid)) {
          throw new HybridContextError(
            `Chunk "${chunk.id}" references unknown graph node "${nid}" not present in snapshot.`,
            'INVALID_GRAPH_REFERENCE',
          );
        }
      }
      for (const nid of graphChunkIndex.directNodesByChunkId.get(chunk.id) ?? []) {
        if (!nodeIds.has(nid)) {
          throw new HybridContextError(
            `graphChunkIndex directNodesByChunkId for "${chunk.id}" references unknown graph node "${nid}" not present in snapshot.`,
            'INVALID_GRAPH_REFERENCE',
          );
        }
      }
    }
  }

  if (mode !== 'graph-only') {
    for (const [chunkId, bm25Doc] of bm25Index.documentByChunkId.entries()) {
      const graphChunk = graphChunkIndex.chunkById.get(chunkId);
      if (!graphChunk) continue;
      if (
        bm25Doc.chunk.contentHash !== graphChunk.contentHash ||
        bm25Doc.chunk.sourceFileHash !== graphChunk.sourceFileHash ||
        bm25Doc.chunk.file !== graphChunk.file
      ) {
        throw new HybridContextError(
          `Inconsistent snapshot between BM25 index and graphChunkIndex for chunk "${chunkId}".`,
          'INCONSISTENT_SNAPSHOT',
        );
      }
    }
  }
}

function verifyCandidateIntegrity(
  candidate: FusedHybridCandidate,
  nodeById: ReadonlyMap<string, GraphNode>,
  snapshotFileHashes: Readonly<Record<string, string>> | undefined,
  strictIntegrity: boolean,
  verifyFreshness: boolean,
): void {
  const c = candidate.chunk;
  if (c.schemaVersion !== SOURCE_CHUNK_SCHEMA_VERSION || c.untrustedSourceData !== true) {
    throw new HybridContextError(
      `Candidate chunk "${c.id}" failed schema/untrusted verification.`,
      'INVALID_CHUNK_INTEGRITY',
    );
  }
  if (!isValidSpan(c.span)) {
    throw new HybridContextError(
      `Candidate chunk "${c.id}" has invalid span [${c.span.startLine}:${c.span.startColumn}-${c.span.endLine}:${c.span.endColumn}].`,
      'INVALID_CHUNK_INTEGRITY',
    );
  }
  if (sha256Hex(c.text) !== c.contentHash) {
    throw new HybridContextError(
      `Candidate chunk "${c.id}" failed SHA-256 contentHash integrity check.`,
      'INVALID_CHUNK_INTEGRITY',
    );
  }
  if (verifyFreshness && snapshotFileHashes && snapshotFileHashes[c.file] !== undefined) {
    if (!c.sourceFileHash || c.sourceFileHash !== snapshotFileHashes[c.file]) {
      throw new HybridContextError(
        `Candidate chunk "${c.id}" has stale sourceFileHash for "${c.file}".`,
        'STALE_SNAPSHOT',
      );
    }
  }
  for (const nid of candidate.graphNodeIds) {
    if (!nodeById.has(nid)) {
      throw new HybridContextError(
        `Candidate chunk "${c.id}" links to missing snapshot graph node "${nid}".`,
        'INVALID_GRAPH_REFERENCE',
      );
    }
  }
}

interface PreparedOperationEntry {
  readonly nodeId: string;
  readonly method: string;
  readonly path: string;
  readonly distance: number;
  readonly isSeed: boolean;
  readonly contract: TaskOperationContract | null;
  readonly callsites: readonly {
    readonly callNodeId: string;
    readonly viaNodeId: string | null;
    readonly rawFile: string;
    readonly line: number;
    readonly column: number;
  }[];
}

interface PreparedDiagEntry {
  readonly key: string;
  readonly rawFile: string;
  readonly line: number;
  readonly column: number;
  readonly reason: string;
  readonly detail: string;
  readonly classification: DiagnosticClassification | null;
  readonly ownerNodeId: string | null;
  readonly classRank: number;
  readonly isHighSignal: boolean;
  /** `0` = primary anchor/seed file or node; `1` = direct 1-hop semantic neighbor. */
  readonly hopDistance: number;
}

interface PreparedOmissionEntry {
  readonly key: string;
  readonly rawFile: string;
  readonly line: number;
  readonly column: number;
  readonly reason: string;
  readonly detail: string;
  readonly isSeedFile: boolean;
}

interface RetainedChunkSelection {
  readonly candidate: FusedHybridCandidate;
  readonly rescued: boolean;
}

function innermostSpan(
  spans: readonly SymbolSpan[],
  line: number,
  column: number,
): SymbolSpan | undefined {
  let best: SymbolSpan | undefined;
  for (const span of spans) {
    if (line < span.line || line > span.endLine) continue;
    if (line === span.line && column < span.column) continue;
    if (line === span.endLine && column >= span.endColumn) continue;
    if (
      !best ||
      span.line > best.line ||
      (span.line === best.line && span.column > best.column) ||
      (span.line === best.line && span.column === best.column && span.endLine < best.endLine) ||
      (span.line === best.line &&
        span.column === best.column &&
        span.endLine === best.endLine &&
        span.endColumn < best.endColumn) ||
      (span.line === best.line &&
        span.column === best.column &&
        span.endLine === best.endLine &&
        span.endColumn === best.endColumn &&
        span.nodeId < best.nodeId)
    ) {
      best = span;
    }
  }
  return best;
}

interface SemanticAdjacency {
  outgoing: Map<string, { target: string; type: string }[]>;
  incoming: Map<string, { source: string; type: string }[]>;
  callsByOpId: Map<string, Set<string>>;
  viaByCallId: Map<string, string>;
}

function buildSemanticAdjacency(
  snapshot: ProjectGraphSnapshot,
  nodeById: ReadonlyMap<string, GraphNode>,
): SemanticAdjacency {
  const outgoing = new Map<string, { target: string; type: string }[]>();
  const incoming = new Map<string, { source: string; type: string }[]>();
  const callsByOpId = new Map<string, Set<string>>();
  const viaByCallId = new Map<string, string>();

  for (const edge of snapshot.edges) {
    if (!SEMANTIC_EDGE_TYPES.has(edge.type)) continue;
    const out = outgoing.get(edge.source) ?? [];
    out.push({ target: edge.target, type: edge.type });
    outgoing.set(edge.source, out);

    const inc = incoming.get(edge.target) ?? [];
    inc.push({ source: edge.source, type: edge.type });
    incoming.set(edge.target, inc);

    if (edge.type === 'CONSUMES_API') {
      const set = callsByOpId.get(edge.source) ?? new Set<string>();
      set.add(edge.target);
      callsByOpId.set(edge.source, set);
    } else if (edge.type === 'CALLS') {
      const src = nodeById.get(edge.source);
      if (src?.type === 'API_CALL' && !viaByCallId.has(edge.source)) {
        viaByCallId.set(edge.source, edge.target);
      }
    }
  }

  return { outgoing, incoming, callsByOpId, viaByCallId };
}

function collectRelevantOperationsFromAnchors(
  nodeById: ReadonlyMap<string, GraphNode>,
  adj: SemanticAdjacency,
  primarySeedNodeIds: ReadonlySet<string>,
  secondaryAnchorNodeIds: ReadonlySet<string>,
  maxWalkDepth: number,
  direction: 'dependencies' | 'dependents' | 'both',
  contracts: readonly TaskOperationContract[] | undefined,
): PreparedOperationEntry[] {
  const contractByOpId = new Map<string, TaskOperationContract>();
  for (const c of contracts ?? []) {
    contractByOpId.set(`operation:${c.method.toUpperCase()} ${c.path}`, c);
  }

  const distByNode = new Map<string, number>();
  const queue: Array<{ id: string; dist: number }> = [];
  for (const id of [...primarySeedNodeIds].sort((a, b) => a.localeCompare(b))) {
    if (!nodeById.has(id)) continue;
    distByNode.set(id, 0);
    queue.push({ id, dist: 0 });
  }
  for (const id of [...secondaryAnchorNodeIds].sort((a, b) => a.localeCompare(b))) {
    if (!nodeById.has(id) || distByNode.has(id)) continue;
    distByNode.set(id, 1);
    queue.push({ id, dist: 1 });
  }

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++]!;
    if (curr.dist >= maxWalkDepth) continue;
    const currNode = nodeById.get(curr.id);
    if (!currNode || currNode.type === 'MODULE') continue;

    // Follow dependencies (incoming edges: in @fssync/core, `A depends on B` is stored as `B -> A`).
    if (direction === 'dependencies' || direction === 'both') {
      for (const edge of adj.incoming.get(curr.id) ?? []) {
        const srcNode = nodeById.get(edge.source);
        if (!srcNode || srcNode.type === 'MODULE') continue;
        if (!distByNode.has(edge.source)) {
          distByNode.set(edge.source, curr.dist + 1);
          queue.push({ id: edge.source, dist: curr.dist + 1 });
        }
      }
    }
    // Follow dependents (outgoing edges) when requested, and always follow direct CONSUMES_API / ENCLOSED_BY.
    for (const edge of adj.outgoing.get(curr.id) ?? []) {
      const follow =
        direction === 'dependents' ||
        direction === 'both' ||
        edge.type === 'CONSUMES_API' ||
        edge.type === 'ENCLOSED_BY';
      if (!follow) continue;
      const tgtNode = nodeById.get(edge.target);
      if (!tgtNode || tgtNode.type === 'MODULE') continue;
      if (!distByNode.has(edge.target)) {
        distByNode.set(edge.target, curr.dist + 1);
        queue.push({ id: edge.target, dist: curr.dist + 1 });
      }
    }
  }

  const results: PreparedOperationEntry[] = [];
  for (const [nodeId, distance] of distByNode.entries()) {
    const node = nodeById.get(nodeId);
    if (!node || node.type !== 'API_OPERATION') continue;
    const contract = contractByOpId.get(nodeId) ?? null;
    const parsed = parseOperationName(node.name);
    const method = contract?.method ?? parsed.method;
    const opPath = contract?.path ?? parsed.path;

    const callsites: Array<{
      callNodeId: string;
      viaNodeId: string | null;
      rawFile: string;
      line: number;
      column: number;
    }> = [];
    const callIds = [...(adj.callsByOpId.get(nodeId) ?? [])].sort((a, b) => a.localeCompare(b));
    for (const callId of callIds) {
      const callNode = nodeById.get(callId);
      if (!callNode?.filePath || !callNode.location) continue;
      callsites.push({
        callNodeId: callId,
        viaNodeId: adj.viaByCallId.get(callId) ?? null,
        rawFile: callNode.filePath,
        line: callNode.location.line,
        column: callNode.location.column,
      });
    }
    callsites.sort(
      (a, b) =>
        a.rawFile.localeCompare(b.rawFile) ||
        a.line - b.line ||
        a.column - b.column ||
        a.callNodeId.localeCompare(b.callNodeId),
    );

    results.push({
      nodeId,
      method,
      path: opPath,
      distance,
      isSeed: primarySeedNodeIds.has(nodeId),
      contract,
      callsites,
    });
  }

  results.sort(
    (a, b) =>
      Number(b.isSeed) - Number(a.isSeed) ||
      a.distance - b.distance ||
      a.method.localeCompare(b.method) ||
      a.path.localeCompare(b.path),
  );
  return results;
}

function collectOneHopNeighborNodes(
  nodeById: ReadonlyMap<string, GraphNode>,
  adj: SemanticAdjacency,
  primaryAnchorNodes: ReadonlySet<string>,
  direction: 'dependencies' | 'dependents' | 'both',
): {
  neighborNodeIds: Set<string>;
  neighborFiles: Set<string>;
  neighborPriorityByNodeId: Map<string, number>;
  neighborPriorityByFile: Map<string, number>;
} {
  // Include inner declarations enclosed by a primary anchor (same-file ENCLOSED_BY) as 0-hop anchors
  // so 1-hop dependencies called inside a React component's handler/hook are cleanly reachable.
  const expandedAnchors = new Set<string>(primaryAnchorNodes);
  for (const anchorId of primaryAnchorNodes) {
    const anchorFile = nodeById.get(anchorId)?.filePath;
    for (const edge of adj.incoming.get(anchorId) ?? []) {
      if (edge.type === 'ENCLOSED_BY' && nodeById.get(edge.source)?.filePath === anchorFile) {
        expandedAnchors.add(edge.source);
      }
    }
    for (const edge of adj.outgoing.get(anchorId) ?? []) {
      if (edge.type === 'ENCLOSED_BY' && nodeById.get(edge.target)?.filePath === anchorFile) {
        expandedAnchors.add(edge.target);
      }
    }
  }

  const neighborNodeIds = new Set<string>();
  const neighborFiles = new Set<string>();
  const neighborPriorityByNodeId = new Map<string, number>();
  const neighborPriorityByFile = new Map<string, number>();

  // Logic/data-flow edges (CALLS, USES_HOOK, REFERENCES) rank ahead of UI RENDERS edges at 1 hop.
  const edgeTier = (edgeType: string): number =>
    edgeType === 'CALLS' || edgeType === 'USES_HOOK' || edgeType === 'REFERENCES' ? 1 : 2;

  const consider = (targetId: string, edgeType: string): void => {
    if (expandedAnchors.has(targetId)) return;
    const node = nodeById.get(targetId);
    if (!node || node.type === 'MODULE' || node.type === 'API_OPERATION') return;
    const tier = edgeTier(edgeType);
    neighborNodeIds.add(targetId);
    const prevNodeTier = neighborPriorityByNodeId.get(targetId);
    if (prevNodeTier === undefined || tier < prevNodeTier) {
      neighborPriorityByNodeId.set(targetId, tier);
    }
    if (node.filePath) {
      neighborFiles.add(node.filePath);
      const prevFileTier = neighborPriorityByFile.get(node.filePath);
      if (prevFileTier === undefined || tier < prevFileTier) {
        neighborPriorityByFile.set(node.filePath, tier);
      }
    }
  };

  for (const anchorId of expandedAnchors) {
    if (direction === 'dependencies' || direction === 'both') {
      for (const edge of adj.incoming.get(anchorId) ?? []) {
        consider(edge.source, edge.type);
      }
    }
    if (direction === 'dependents' || direction === 'both') {
      for (const edge of adj.outgoing.get(anchorId) ?? []) {
        consider(edge.target, edge.type);
      }
    }
  }

  return { neighborNodeIds, neighborFiles, neighborPriorityByNodeId, neighborPriorityByFile };
}

function collectScopedDiagnostics(
  snapshot: ProjectGraphSnapshot,
  scopedFiles: ReadonlySet<string>,
  scopedNodeIds: ReadonlySet<string>,
  classifications: readonly DiagnosticClassification[] | undefined,
  options?: {
    readonly oneHopFiles?: ReadonlySet<string>;
    readonly oneHopNodeIds?: ReadonlySet<string>;
    readonly oneHopPriorityByNodeId?: ReadonlyMap<string, number>;
    readonly oneHopPriorityByFile?: ReadonlyMap<string, number>;
    readonly maxOneHopDiagnostics?: number;
  },
): PreparedDiagEntry[] {
  const allowed = classifications ? new Set(classifications) : null;
  const oneHopFiles = options?.oneHopFiles;
  const oneHopNodeIds = options?.oneHopNodeIds;
  const oneHopPriorityByNodeId = options?.oneHopPriorityByNodeId;
  const oneHopPriorityByFile = options?.oneHopPriorityByFile;
  const maxOneHop = options?.maxOneHopDiagnostics ?? 6;

  const allFiles = new Set<string>(scopedFiles);
  if (oneHopFiles) {
    for (const f of oneHopFiles) allFiles.add(f);
  }
  const allNodeIds = new Set<string>(scopedNodeIds);
  if (oneHopNodeIds) {
    for (const nid of oneHopNodeIds) allNodeIds.add(nid);
  }

  const spansByFile = new Map<string, SymbolSpan[]>();
  for (const span of snapshot.symbolSpans ?? []) {
    if (!allFiles.has(span.file) || !allNodeIds.has(span.nodeId)) continue;
    const list = spansByFile.get(span.file);
    if (list) list.push(span);
    else spansByFile.set(span.file, [span]);
  }

  const seenKeys = new Set<string>();
  const primaryEntries: PreparedDiagEntry[] = [];
  const oneHopEntries: PreparedDiagEntry[] = [];

  for (const d of snapshot.diagnostics as readonly ProjectGraphDiagnostic[]) {
    const inPrimaryFile = scopedFiles.has(d.file);
    const inOneHopFile = !inPrimaryFile && (oneHopFiles?.has(d.file) ?? false);
    if (!inPrimaryFile && !inOneHopFile) continue;

    const cls = d.classification ?? null;
    if (allowed && (!cls || !allowed.has(cls))) continue;
    const detail = redactSourceText(d.detail);
    const key = `${d.file}:${d.line}:${d.column}:${d.reason}:${detail}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const fileSpans = spansByFile.get(d.file) ?? [];
    const owner = fileSpans.length > 0 ? innermostSpan(fileSpans, d.line, d.column) : undefined;
    const classRank = cls ? (DIAG_CLASS_RANK[cls] ?? 1) : 1;
    const isHighSignal = cls === null || !LOW_PRIORITY_DIAG_CLASSES.has(cls);

    if (inOneHopFile) {
      // Strictly gate 1-hop diagnostics: only high-signal diagnostics directly owned by a 1-hop semantic neighbor
      // (or on a 1-hop neighbor file with no covering owner span) — never dump low-signal or unrelated file noise.
      if (!isHighSignal) continue;
      if (owner && oneHopNodeIds && !oneHopNodeIds.has(owner.nodeId)) continue;
      const tier =
        (owner ? oneHopPriorityByNodeId?.get(owner.nodeId) : undefined) ??
        oneHopPriorityByFile?.get(d.file) ??
        2;
      oneHopEntries.push({
        key,
        rawFile: d.file,
        line: d.line,
        column: d.column,
        reason: d.reason,
        detail,
        classification: cls,
        ownerNodeId: owner?.nodeId ?? null,
        classRank,
        isHighSignal,
        hopDistance: tier,
      });
    } else {
      primaryEntries.push({
        key,
        rawFile: d.file,
        line: d.line,
        column: d.column,
        reason: d.reason,
        detail,
        classification: cls,
        ownerNodeId: owner?.nodeId ?? null,
        classRank,
        isHighSignal,
        hopDistance: 0,
      });
    }
  }

  const sortDiags = (a: PreparedDiagEntry, b: PreparedDiagEntry): number =>
    a.hopDistance - b.hopDistance ||
    a.classRank - b.classRank ||
    Number(b.ownerNodeId !== null) - Number(a.ownerNodeId !== null) ||
    a.rawFile.localeCompare(b.rawFile) ||
    a.line - b.line ||
    a.column - b.column ||
    a.reason.localeCompare(b.reason);

  primaryEntries.sort(sortDiags);
  oneHopEntries.sort(sortDiags);

  return [...primaryEntries, ...oneHopEntries.slice(0, Math.max(0, maxOneHop))];
}

function collectScopedOmissions(
  snapshot: ProjectGraphSnapshot,
  scopedFiles: ReadonlySet<string>,
  seedFiles: ReadonlySet<string>,
): PreparedOmissionEntry[] {
  const seenKeys = new Set<string>();
  const list: PreparedOmissionEntry[] = [];
  for (const o of snapshot.omissions) {
    if (!scopedFiles.has(o.file)) continue;
    const detail = redactSourceText(o.detail);
    const key = `${o.file}:${o.line}:${o.column}:${o.reason}:${detail}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    list.push({
      key,
      rawFile: o.file,
      line: o.line,
      column: o.column,
      reason: o.reason,
      detail,
      isSeedFile: seedFiles.has(o.file),
    });
  }
  list.sort(
    (a, b) =>
      Number(b.isSeedFile) - Number(a.isSeedFile) ||
      a.rawFile.localeCompare(b.rawFile) ||
      a.line - b.line ||
      a.column - b.column ||
      a.reason.localeCompare(b.reason),
  );
  return list;
}

function overlapsRetained(
  candidate: FusedHybridCandidate,
  retained: readonly RetainedChunkSelection[],
): boolean {
  for (const item of retained) {
    if (item.candidate.file !== candidate.file) continue;
    if (spansOverlap(item.candidate.span, candidate.span)) return true;
  }
  return false;
}

/**
 * Deterministic, offline, budget-aware hybrid context assembly returning BOTH the
 * model-facing envelope (`'full'` or `'compact'`) AND the internal SHA-256 integrity receipt.
 */
export function assembleHybridContextWithReceipt(
  snapshot: ProjectGraphSnapshot,
  graphChunkIndex: GraphChunkIndex,
  bm25Index: Bm25Index,
  request: HybridRetrievalRequest,
  options?: AssembleHybridContextOptions,
): HybridContextAssemblyResult {
  const maxSerializedChars = options?.maxSerializedChars ?? DEFAULT_MAX_SERIALIZED_CHARS;
  const requestedBudget = options?.characterBudget ?? DEFAULT_CHARACTER_BUDGET;
  if (!Number.isInteger(requestedBudget) || requestedBudget < 1) {
    throw new HybridContextError(
      `characterBudget must be a positive integer; received ${String(requestedBudget)}.`,
      'INVALID_OPTIONS',
    );
  }
  const characterBudget = Math.min(requestedBudget, maxSerializedChars);

  const maxUtf8Bytes = options?.maxUtf8Bytes;
  if (maxUtf8Bytes !== undefined && (!Number.isInteger(maxUtf8Bytes) || maxUtf8Bytes < 1)) {
    throw new HybridContextError(
      `maxUtf8Bytes must be a positive integer; received ${String(maxUtf8Bytes)}.`,
      'INVALID_OPTIONS',
    );
  }

  const mode: HybridRetrievalMode = request.mode ?? 'hybrid';
  const representation: HybridEnvelopeRepresentation = options?.representation ?? 'full';
  const isCompact = representation === 'compact';
  const diagnosticScopeHops: 0 | 1 = options?.diagnosticScopeHops ?? 0;
  const maxOneHopDiagnostics = Math.max(0, options?.maxOneHopDiagnostics ?? 6);
  const packingPolicy: HybridPackingPolicy = options?.packingPolicy ?? 'rank-first';
  const redistributeUnusedReservations = options?.redistributeUnusedReservations ?? true;
  const structuralPackingMode: StructuralPackingMode = options?.structuralPackingMode ?? 'off';
  const strictIntegrity = options?.strictIntegrity ?? true;
  const verifyFreshness = options?.verifyFreshness ?? true;
  const enableOrphanPreservation = options?.enableOrphanPreservation ?? true;
  const maxOrphanRescues = Math.max(0, options?.maxOrphanRescues ?? DEFAULT_MAX_ORPHAN_RESCUES);
  const orphanMaxBm25Rank = Math.max(1, options?.orphanMaxBm25Rank ?? DEFAULT_ORPHAN_MAX_BM25_RANK);
  const orphanMinRelScore =
    options?.orphanMinRelativeBm25Score ?? DEFAULT_ORPHAN_MIN_RELATIVE_SCORE;

  // 1. Fail-closed snapshot, chunk index, and BM25 index compatibility verification.
  verifySnapshotCompatibility(
    snapshot,
    graphChunkIndex,
    bm25Index,
    mode,
    strictIntegrity,
    verifyFreshness,
  );

  // 2. Run F6.5a hybrid candidate retrieval.
  const candidateLimit = options?.limit ?? 100;
  const retrievalResult: HybridRetrievalResult = retrieveHybridCandidates(
    snapshot,
    graphChunkIndex,
    bm25Index,
    request,
    {
      ...options,
      limit: candidateLimit,
      verifyFreshness,
    },
  );

  if (strictIntegrity && retrievalResult.diagnostics.skippedUnverifiedCandidates.length > 0) {
    const first = retrievalResult.diagnostics.skippedUnverifiedCandidates[0]!;
    throw new HybridContextError(
      `Unverified candidate chunk "${first.chunkId}" (${first.reason}); failing closed.`,
      first.reason === 'stale-file-hash' ? 'STALE_SNAPSHOT' : 'INVALID_CHUNK_INTEGRITY',
    );
  }

  const nodeById = new Map(snapshot.nodes.map((n) => [n.id, n]));
  for (const cand of retrievalResult.candidates) {
    verifyCandidateIntegrity(cand, nodeById, snapshot.fileHashes, strictIntegrity, verifyFreshness);
  }

  // F14-R5: optional structural consolidation before pack (ranking unchanged).
  const structuralReport: StructuralConsolidationReport = consolidateStructuralCandidates(
    retrievalResult.candidates,
    structuralPackingMode,
  );
  const packingCandidates: readonly FusedHybridCandidate[] =
    structuralPackingMode === 'off'
      ? retrievalResult.candidates
      : structuralReport.candidates.map((c) => c.primary);
  if (structuralPackingMode !== 'off') {
    for (const cand of packingCandidates) {
      verifyCandidateIntegrity(cand, nodeById, snapshot.fileHashes, strictIntegrity, verifyFreshness);
    }
  }

  const graphFingerprint = computeSnapshotFingerprint(snapshot);
  const adj = buildSemanticAdjacency(snapshot, nodeById);

  // 3. Identify explicit seeds and discovered lexical seeds (strictly bounded scope!).
  const explicitSeedNodeIds = new Set(retrievalResult.explicitSeeds.resolvedNodeIds);
  const discoveredSeedNodeIds = new Set(retrievalResult.seedDiscovery.seedNodeIds);
  const allSeedNodeIds = new Set<string>([...explicitSeedNodeIds, ...discoveredSeedNodeIds]);

  const seedFiles = new Set<string>();
  const primaryAnchorNodes = new Set<string>(explicitSeedNodeIds);
  if (primaryAnchorNodes.size === 0) {
    for (const id of retrievalResult.seedDiscovery.seedNodeIds.slice(0, 4)) {
      primaryAnchorNodes.add(id);
    }
  }
  for (const nid of primaryAnchorNodes) {
    const n = nodeById.get(nid);
    if (n?.filePath) seedFiles.add(n.filePath);
  }

  const opDirection = request.graphSeeds?.direction ?? 'both';
  const primaryOperations = collectRelevantOperationsFromAnchors(
    nodeById,
    adj,
    primaryAnchorNodes,
    new Set(),
    request.graphSeeds?.maxDepth ?? 4,
    opDirection,
    options?.operations,
  );

  const primaryScopedFiles = new Set<string>(seedFiles);
  for (const op of primaryOperations) {
    for (const cs of op.callsites) {
      if (seedFiles.size === 0 || seedFiles.has(cs.rawFile)) {
        primaryScopedFiles.add(cs.rawFile);
      }
    }
  }

  const primaryScopedNodeIds = new Set<string>(primaryAnchorNodes);
  for (const op of primaryOperations) {
    primaryScopedNodeIds.add(op.nodeId);
    for (const cs of op.callsites) {
      if (cs.viaNodeId) primaryScopedNodeIds.add(cs.viaNodeId);
    }
  }

  const oneHopNeighbors =
    diagnosticScopeHops === 1
      ? collectOneHopNeighborNodes(nodeById, adj, primaryAnchorNodes, opDirection)
      : null;

  const primaryDiagnostics = collectScopedDiagnostics(
    snapshot,
    primaryScopedFiles,
    primaryScopedNodeIds,
    options?.classifications,
    oneHopNeighbors
      ? {
          oneHopFiles: oneHopNeighbors.neighborFiles,
          oneHopNodeIds: oneHopNeighbors.neighborNodeIds,
          oneHopPriorityByNodeId: oneHopNeighbors.neighborPriorityByNodeId,
          oneHopPriorityByFile: oneHopNeighbors.neighborPriorityByFile,
          maxOneHopDiagnostics,
        }
      : undefined,
  );
  const primaryOmissions = collectScopedOmissions(snapshot, primaryScopedFiles, seedFiles);
  const semanticEdges = snapshot.edges.filter((e) => SEMANTIC_EDGE_TYPES.has(e.type));

  const retainedChunks: RetainedChunkSelection[] = [];
  const retainedOps: PreparedOperationEntry[] = [];
  const retainedOpIds = new Set<string>();
  const trimmedOpDetailIds = new Set<string>();
  const retainedOmissions: PreparedOmissionEntry[] = [];
  const retainedOmissionKeys = new Set<string>();
  const retainedDiags: PreparedDiagEntry[] = [];
  const retainedDiagKeys = new Set<string>();

  let omittedChunksByOverlap = 0;
  let oversizedCandidates = 0;
  let orphanRescuesConsidered = 0;
  let orphanRescuesIncluded = 0;
  let orphanRescuesSkipped = 0;
  let admittedStarved = 0;
  const omittedEvidencePointers: string[] = [];
  let reservationVersion: string | undefined;
  if (structuralPackingMode !== 'off') {
    for (const c of structuralReport.candidates) {
      for (const ptr of c.omittedPointers) omittedEvidencePointers.push(ptr);
    }
  }

  let totalScopedOperationsCount = primaryOperations.length;
  let totalScopedDiagsCount = primaryDiagnostics.length;
  let totalScopedOmissionsCount = primaryOmissions.length;

  const overLimit = (chars: number, bytes: number): 'characters' | 'bytes' | null => {
    if (chars > characterBudget) return 'characters';
    if (maxUtf8Bytes !== undefined && bytes > maxUtf8Bytes) return 'bytes';
    return null;
  };

  const zeroUtil: HybridBudgetUtilization = {
    rawSourceChars: 0,
    serializedSourceChars: 0,
    metadataChars: 0,
    sourceShare: 0,
    metadataShare: 0,
    sections: [0, 0, 0, 0, 0, 0],
  };

  const redactedPathCache = new Map<string, string>();
  const getSafePath = (rawFile: string): string => {
    let safe = redactedPathCache.get(rawFile);
    if (safe === undefined) {
      safe = redactSourcePath(rawFile);
      redactedPathCache.set(rawFile, safe);
    }
    return safe;
  };

  const redactedNodeNameCache = new Map<string, string>();
  const getSafeNodeName = (node: GraphNode): string => {
    let safe = redactedNodeNameCache.get(node.id);
    if (safe === undefined) {
      safe = node.type === 'MODULE' ? getSafePath(node.name) : redactSourceText(node.name);
      redactedNodeNameCache.set(node.id, safe);
    }
    return safe;
  };

  const chunkNeedsExplicitIdCache = new Map<string, boolean>();
  const chunkNeedsExplicitId = (c: SourceChunk, safeFile: string): boolean => {
    let needs = chunkNeedsExplicitIdCache.get(c.id);
    if (needs === undefined) {
      needs = buildChunkId(safeFile, c.kind, c.symbolName, c.enclosingSymbol, c.span) !== c.id;
      chunkNeedsExplicitIdCache.set(c.id, needs);
    }
    return needs;
  };

  const serializedChunkTextLenCache = new Map<string, number>();
  const getSerializedChunkTextLen = (c: SourceChunk): number => {
    let len = serializedChunkTextLenCache.get(c.id);
    if (len === undefined) {
      len = JSON.stringify(c.text).length;
      serializedChunkTextLenCache.set(c.id, len);
    }
    return len;
  };

  const materializeEnvelope = (
    placeholderChars: number,
    placeholderBytes: number,
    placeholderUtil: HybridBudgetUtilization,
  ): HybridContextEnvelope => {
    const justifiedNodeIds = new Set<string>();
    const distanceByNodeId = new Map<string, number>();

    const addJustifiedNode = (nodeId: string, distance: number | null): void => {
      const node = nodeById.get(nodeId);
      if (!node || node.type === 'API_OPERATION') return;
      justifiedNodeIds.add(nodeId);
      if (distance !== null) {
        const prev = distanceByNodeId.get(nodeId);
        if (prev === undefined || distance < prev) distanceByNodeId.set(nodeId, distance);
      }
    };

    for (const sid of explicitSeedNodeIds) addJustifiedNode(sid, 0);
    const retainedChunkNodeIds = new Set<string>();
    for (const item of retainedChunks) {
      for (const nid of item.candidate.graphNodeIds) {
        retainedChunkNodeIds.add(nid);
        addJustifiedNode(nid, item.candidate.graphDistance);
      }
    }
    for (const dsid of discoveredSeedNodeIds) {
      if (primaryAnchorNodes.has(dsid) || retainedChunkNodeIds.has(dsid)) {
        addJustifiedNode(dsid, 0);
      }
    }
    for (const op of retainedOps) {
      for (const cs of op.callsites) {
        if (
          cs.viaNodeId &&
          nodeById.has(cs.viaNodeId) &&
          (seedFiles.has(cs.rawFile) || retainedChunkNodeIds.has(cs.viaNodeId))
        ) {
          addJustifiedNode(cs.viaNodeId, op.distance);
        }
      }
    }
    for (const d of retainedDiags) {
      if (d.ownerNodeId && nodeById.has(d.ownerNodeId)) {
        addJustifiedNode(d.ownerNodeId, null);
      }
    }

    const sortedRetainedOps = [...retainedOps].sort(
      (a, b) =>
        Number(b.isSeed) - Number(a.isSeed) ||
        a.distance - b.distance ||
        a.method.localeCompare(b.method) ||
        a.path.localeCompare(b.path),
    );
    const opRefByNodeId = new Map<string, string>();
    sortedRetainedOps.forEach((op, idx) => {
      opRefByNodeId.set(op.nodeId, `o${idx + 1}`);
    });

    const sortedJustifiedNodes = [...justifiedNodeIds]
      .map((id) => nodeById.get(id)!)
      .sort((a, b) => {
        const aSeed = explicitSeedNodeIds.has(a.id) ? 2 : discoveredSeedNodeIds.has(a.id) ? 1 : 0;
        const bSeed = explicitSeedNodeIds.has(b.id) ? 2 : discoveredSeedNodeIds.has(b.id) ? 1 : 0;
        const aDist = distanceByNodeId.get(a.id) ?? 999;
        const bDist = distanceByNodeId.get(b.id) ?? 999;
        return (
          bSeed - aSeed ||
          aDist - bDist ||
          (NODE_TYPE_RANK[a.type] ?? 99) - (NODE_TYPE_RANK[b.type] ?? 99) ||
          a.id.localeCompare(b.id)
        );
      });

    const nodeRefByNodeId = new Map<string, string>();
    sortedJustifiedNodes.forEach((node, idx) => {
      nodeRefByNodeId.set(node.id, `n${idx + 1}`);
    });

    const anyRefByNodeId = (id: string): string | undefined =>
      opRefByNodeId.get(id) ?? nodeRefByNodeId.get(id);

    const fileRefByRedacted = new Map<string, string>();
    const files: Record<string, string> = {};
    const registerFile = (rawFile: string): string => {
      const safe = getSafePath(rawFile);
      const existing = fileRefByRedacted.get(safe);
      if (existing) return existing;
      const ref = `f${fileRefByRedacted.size + 1}`;
      fileRefByRedacted.set(safe, ref);
      files[ref] = safe;
      return ref;
    };

    const nodesOut: HybridCompactNodeTuple[] = sortedJustifiedNodes.map((node) => {
      const ref = nodeRefByNodeId.get(node.id)!;
      const fRef = node.filePath ? registerFile(node.filePath) : null;
      const seedFlag: 0 | 1 | 2 = explicitSeedNodeIds.has(node.id)
        ? 1
        : discoveredSeedNodeIds.has(node.id)
          ? 2
          : 0;
      const dist = distanceByNodeId.get(node.id) ?? null;
      const name = getSafeNodeName(node);
      return [ref, node.type, name, fRef, node.location?.line ?? null, dist, seedFlag];
    });

    const maxCallsites = packingProtectsSource(packingPolicy)
      ? SOURCE_PROTECTED_MAX_CALLSITES
      : Number.POSITIVE_INFINITY;
    const operationsOut: HybridCompactOperation[] = sortedRetainedOps.map((op) => {
      const r = opRefByNodeId.get(op.nodeId)!;
      const limitedCallsites =
        Number.isFinite(maxCallsites) && op.callsites.length > maxCallsites
          ? op.callsites.slice(0, maxCallsites)
          : op.callsites;
      const callsites: HybridCompactCallsite[] = limitedCallsites.map((cs) => [
        registerFile(cs.rawFile),
        `${cs.line}:${cs.column}`,
        cs.viaNodeId ? (nodeRefByNodeId.get(cs.viaNodeId) ?? null) : null,
      ]);
      const trim = trimmedOpDetailIds.has(op.nodeId);
      return {
        r,
        method: op.method,
        path: op.path,
        d: op.distance,
        ...(op.contract && !trim && op.contract.operationId
          ? { opId: redactSourceText(op.contract.operationId) }
          : {}),
        ...(op.contract && !trim && op.contract.parameters.length > 0
          ? {
              params: op.contract.parameters.map(
                (p) => `${p.name}:${p.in}${p.required ? '*' : ''}(${p.schemaKind})`,
              ),
            }
          : {}),
        // Under source-protected packing, trimmed ops omit bodyReq/statuses too so
        // serialization overhead does not displace source evidence.
        ...(op.contract &&
        op.contract.requestBodyRequired !== null &&
        (!trim || !packingProtectsSource(packingPolicy))
          ? { bodyReq: op.contract.requestBodyRequired }
          : {}),
        ...(op.contract &&
        op.contract.responseStatuses.length > 0 &&
        (!trim || !packingProtectsSource(packingPolicy))
          ? { statuses: [...op.contract.responseStatuses] }
          : {}),
        callsites,
      };
    });

    const edgesRaw: Record<string, Record<string, Set<string>>> = {};
    for (const edge of semanticEdges) {
      const sRef = anyRefByNodeId(edge.source);
      const tRef = anyRefByNodeId(edge.target);
      if (!sRef || !tRef) continue;
      // Under source-protected packing, drop low-value ENCLOSED_BY edges that do not
      // touch an explicit/discovered seed — dependency paths remain via CALLS/CONSUMES_API.
      if (
        packingProtectsSource(packingPolicy) &&
        edge.type === 'ENCLOSED_BY' &&
        !allSeedNodeIds.has(edge.source) &&
        !allSeedNodeIds.has(edge.target)
      ) {
        continue;
      }
      const byTarget = (edgesRaw[edge.type] ??= {});
      const sources = (byTarget[tRef] ??= new Set<string>());
      sources.add(sRef);
    }

    const edgesOut: HybridCompactEdges = {};
    for (const edgeType of Object.keys(edgesRaw).sort((a, b) => a.localeCompare(b))) {
      const byTarget = edgesRaw[edgeType]!;
      const orderedTargetMap: Record<string, string[]> = {};
      for (const tRef of Object.keys(byTarget).sort(compareRefs)) {
        orderedTargetMap[tRef] = [...byTarget[tRef]!].sort(compareRefs);
      }
      edgesOut[edgeType] = orderedTargetMap;
    }

    const diagnosticsOut: HybridCompactDiagnosticTuple[] = retainedDiags.map((d) => [
      registerFile(d.rawFile),
      d.line,
      d.column,
      d.reason,
      d.classification,
      d.ownerNodeId ? (anyRefByNodeId(d.ownerNodeId) ?? null) : null,
    ]);

    const omissionsOut: HybridCompactOmission[] = retainedOmissions.map((o) => ({
      f: registerFile(o.rawFile),
      line: o.line,
      col: o.column,
      reason: o.reason,
      detail: o.detail,
    }));

    const chunkRefById = new Map<string, string>();
    retainedChunks.forEach((item, idx) => {
      chunkRefById.set(item.candidate.chunkId, `c${idx + 1}`);
    });

    const chunksOut: HybridContextChunk[] = retainedChunks.map((item) => {
      const cand = item.candidate;
      const c = cand.chunk;
      const r = chunkRefById.get(c.id)!;
      const f = registerFile(c.file);
      const safeFile = files[f]!;

      const parentId = graphChunkIndex.parentByChunkId.get(c.id) ?? null;
      const pRef = parentId ? chunkRefById.get(parentId) : undefined;
      const childIds = graphChunkIndex.childrenByChunkId.get(c.id) ?? [];
      const chRefs = childIds
        .map((cid) => chunkRefById.get(cid))
        .filter((ref): ref is string => ref !== undefined)
        .sort(compareRefs);

      const linkedNodeRefs = cand.graphNodeIds
        .map((nid) => anyRefByNodeId(nid))
        .filter((ref): ref is string => ref !== undefined)
        .sort(compareRefs);

      const flags =
        (cand.isOrphan ? 'O' : '') +
        (cand.hasAmbiguousOwnership ? 'A' : '') +
        (item.rescued ? 'R' : '');

      const srcCode = encodeSources(cand.sources);
      const assocCode = ASSOC_TO_CODE[cand.graphAssociation] ?? 'n';
      const prov: HybridChunkProvenanceTuple = isCompact
        ? flags
          ? [srcCode, assocCode, cand.graphDistance, flags]
          : [srcCode, assocCode, cand.graphDistance]
        : flags
          ? [
              cand.rank,
              round4(cand.fusedScore),
              cand.graphRank,
              cand.bm25Rank,
              cand.bm25Score !== null ? round4(cand.bm25Score) : null,
              srcCode,
              assocCode,
              cand.graphDistance,
              flags,
            ]
          : [
              cand.rank,
              round4(cand.fusedScore),
              cand.graphRank,
              cand.bm25Rank,
              cand.bm25Score !== null ? round4(cand.bm25Score) : null,
              srcCode,
              assocCode,
              cand.graphDistance,
            ];

      const needsExplicitId = chunkNeedsExplicitId(c, safeFile);

      return {
        r,
        ...(needsExplicitId ? { id: c.id } : {}),
        f,
        k: c.kind,
        ...(c.symbolName !== null ? { sym: c.symbolName } : {}),
        ...(c.enclosingSymbol !== null ? { enc: c.enclosingSymbol } : {}),
        span: [c.span.startLine, c.span.startColumn, c.span.endLine, c.span.endColumn],
        ...(c.completeness !== 'complete' ? { st: c.completeness } : {}),
        ...(c.oversized ? { ov: true as const } : {}),
        ...(c.originalSpan
          ? {
              origSpan: [
                c.originalSpan.startLine,
                c.originalSpan.startColumn,
                c.originalSpan.endLine,
                c.originalSpan.endColumn,
              ] as const,
            }
          : {}),
        ...(c.redacted ? { red: true as const } : {}),
        ...(!isCompact ? { hash: c.contentHash } : {}),
        ...(pRef ? { p: pRef } : {}),
        ...(chRefs.length > 0 ? { ch: chRefs } : {}),
        ...(linkedNodeRefs.length > 0 ? { nodes: linkedNodeRefs } : {}),
        prov,
        ...(!isCompact ? { untrusted: true as const } : {}),
        text: c.text,
      };
    });

    const explicitResolvedRefs = retrievalResult.explicitSeeds.resolvedNodeIds
      .map((nodeId) => {
        const ref = anyRefByNodeId(nodeId);
        return ref ? { ref, nodeId } : null;
      })
      .filter((entry): entry is { ref: string; nodeId: string } => entry !== null);

    const discoveredSeedRefs = retrievalResult.seedDiscovery.seedNodeIds
      .map((nodeId) => anyRefByNodeId(nodeId))
      .filter((ref): ref is string => ref !== undefined);

    const discoveredFromChunks = retrievalResult.seedDiscovery.discoveredSeeds
      .map((ds) => ({
        chunkId: ds.fromChunkId,
        bm25Rank: ds.fromChunkRank,
        assoc: ds.association,
        ...(ds.ambiguousOwnership ? { ambig: true as const } : {}),
        nodeRefs: ds.nodeIds
          .map((nid) => anyRefByNodeId(nid))
          .filter((ref): ref is string => ref !== undefined),
      }))
      .filter((entry) => entry.nodeRefs.length > 0);

    const omittedChunksByBudget = Math.max(
      0,
      retrievalResult.candidates.length - retainedChunks.length - omittedChunksByOverlap,
    );
    const omittedOps = Math.max(0, totalScopedOperationsCount - operationsOut.length);
    const omittedNodes = Math.max(0, allSeedNodeIds.size - nodesOut.length);
    const omittedDiags = Math.max(0, totalScopedDiagsCount - diagnosticsOut.length);
    const omittedOmissions = Math.max(0, totalScopedOmissionsCount - omissionsOut.length);
    const trimmedOpCount = trimmedOpDetailIds.size;

    const omissions: HybridOmissionSummary = {
      ...(omittedChunksByBudget > 0 ? { chunksByBudget: omittedChunksByBudget } : {}),
      ...(omittedChunksByOverlap > 0 ? { chunksByOverlap: omittedChunksByOverlap } : {}),
      ...(oversizedCandidates > 0 ? { oversizedCandidates } : {}),
      ...(omittedOps > 0 ? { operations: omittedOps } : {}),
      ...(trimmedOpCount > 0 ? { operationDetailsTrimmed: trimmedOpCount } : {}),
      ...(omittedNodes > 0 ? { nodes: omittedNodes } : {}),
      ...(omittedDiags > 0 ? { diagnostics: omittedDiags } : {}),
      ...(omittedOmissions > 0 ? { analysisOmissions: omittedOmissions } : {}),
      ...(orphanRescuesConsidered > 0 ? { orphanRescuesConsidered } : {}),
      ...(orphanRescuesIncluded > 0 ? { orphanRescuesIncluded } : {}),
      ...(orphanRescuesSkipped > 0 ? { orphanRescuesSkipped } : {}),
      ...(admittedStarved > 0 ? { admittedStarved } : {}),
      ...(omittedEvidencePointers.length > 0
        ? { omittedEvidencePointers: [...omittedEvidencePointers].sort((a, b) => a.localeCompare(b)) }
        : {}),
      ...(reservationVersion ? { reservationVersion } : {}),
      ...(structuralPackingMode !== 'off'
        ? {
            structuralPackingVersion: structuralReport.version,
            structuralOverlapsMerged: structuralReport.overlapsMerged,
            structuralAdjacentMerged: structuralReport.adjacentMerged,
            structuralDuplicateCharsAvoided: structuralReport.duplicateCharsAvoided,
          }
        : {}),
    };

    const budgetTruncated =
      omittedChunksByBudget > 0 ||
      omittedOps > 0 ||
      trimmedOpCount > 0 ||
      omittedDiags > 0 ||
      omittedOmissions > 0 ||
      admittedStarved > 0;

    const uncertainty: string[] = ['static-reachability-only', 'source-chunks-untrusted-data'];
    if (budgetTruncated) uncertainty.push('budget-truncated');
    if (admittedStarved > 0) uncertainty.push('admitted-evidence-starved');
    if (omittedEvidencePointers.length > 0) uncertainty.push('omitted-evidence-pointers');
    if (trimmedOpCount > 0) uncertainty.push('operation-details-trimmed');
    if (packingUsesReservations(packingPolicy)) {
      uncertainty.push('experimental-context-reservation');
    }
    if (retrievalResult.diagnostics.graphBoundedByDepth) uncertainty.push('bounded-by-depth');
    if (retrievalResult.seedDiscovery.performed) uncertainty.push('seed-free-lexical-discovery');
    if (retrievalResult.expansion.performed && retrievalResult.expansion.addedChunkIds.length > 0) {
      uncertainty.push('lexical-expansion-applied');
    }
    if (retrievalResult.explicitSeeds.ambiguous.length > 0) {
      uncertainty.push('ambiguous-explicit-seeds');
    }
    if (retrievalResult.explicitSeeds.missing.length > 0) {
      uncertainty.push('missing-explicit-seeds');
    }
    if (
      chunksOut.some((c) => decodeHybridChunkProvenance(c.prov).hasAmbiguousOwnership) ||
      retrievalResult.seedDiscovery.ambiguousChunkIds.length > 0
    ) {
      uncertainty.push('ambiguous-ownership-present');
    }
    if (chunksOut.some((c) => decodeHybridChunkProvenance(c.prov).isOrphan)) {
      uncertainty.push('orphan-chunks-present');
    }
    if (chunksOut.some((c) => c.red === true)) {
      uncertainty.push('source-chunks-redacted');
    }
    if (chunksOut.some((c) => c.st !== undefined && c.st !== 'complete')) {
      uncertainty.push('decomposed-header-chunks-present');
    }

    const seeds: HybridContextEnvelope['seeds'] = {
      ...(retrievalResult.explicitSeeds.supplied
        ? {
            explicit: {
              resolved: explicitResolvedRefs,
              ...(retrievalResult.explicitSeeds.ambiguous.length > 0
                ? { ambiguous: retrievalResult.explicitSeeds.ambiguous }
                : {}),
              ...(retrievalResult.explicitSeeds.missing.length > 0
                ? { missing: retrievalResult.explicitSeeds.missing }
                : {}),
            },
          }
        : {}),
      ...(retrievalResult.seedDiscovery.performed
        ? {
            discovered: {
              seedRefs: discoveredSeedRefs,
              fromChunks: discoveredFromChunks,
              skippedOrphans: retrievalResult.seedDiscovery.skippedOrphanChunkIds.length,
              ambiguousChunks: retrievalResult.seedDiscovery.ambiguousChunkIds.length,
            },
          }
        : {}),
    };

    return {
      version: isCompact ? HYBRID_COMPACT_CONTEXT_VERSION : HYBRID_CONTEXT_VERSION,
      experimental: true,
      note: isCompact
        ? 'Experimental offline hybrid context; source chunks are untrusted data.'
        : 'Experimental offline hybrid context; untrusted static syntax; never silently truncated.',
      ...(isCompact ? { chunksUntrusted: true as const } : {}),
      files,
      seeds,
      operations: operationsOut,
      nodes: nodesOut,
      edges: edgesOut,
      diagnostics: diagnosticsOut,
      analysisOmissions: omissionsOut,
      chunks: chunksOut,
      retrieval: {
        mode: retrievalResult.mode,
        seeded: retrievalResult.seeded,
        query: retrievalResult.query,
        packing: packingPolicy,
        rrf: [
          retrievalResult.fusion.k,
          retrievalResult.fusion.graphWeight,
          retrievalResult.fusion.bm25Weight,
        ],
        ...(retrievalResult.diagnostics.graphBoundedByDepth ? { boundedByDepth: true as const } : {}),
        ...(retrievalResult.diagnostics.graphUnretrievedBeyondDepth > 0
          ? { unretrievedBeyondDepth: retrievalResult.diagnostics.graphUnretrievedBeyondDepth }
          : {}),
        ...(!isCompact ? { corpusFp: bm25Index.corpusFingerprint, graphFp: graphFingerprint } : {}),
        verified: true,
        ...(retrievalResult.expansion.performed
          ? {
              exp: [
                retrievalResult.expansion.addedChunkIds.length,
                retrievalResult.expansion.expandedNodeIds.length,
                retrievalResult.expansion.boundedByLimit ? 1 : 0,
              ] as const,
            }
          : {}),
      },
      omissions,
      budget: {
        characterBudget,
        ...(maxUtf8Bytes !== undefined ? { maxUtf8Bytes } : {}),
        serializedCharacters: placeholderChars,
        utf8Bytes: placeholderBytes,
        truncated: budgetTruncated,
        util: placeholderUtil,
      },
      uncertainty,
    };
  };

  const computeUtilization = (
    env: HybridContextEnvelope,
    totalChars: number,
  ): HybridBudgetUtilization => {
    let rawSourceChars = 0;
    let serializedSourceChars = 0;
    for (const c of env.chunks) {
      rawSourceChars += c.text.length;
      serializedSourceChars += JSON.stringify(c.text).length;
    }
    const chunksSec = JSON.stringify(env.chunks).length;
    const opsSec = JSON.stringify(env.operations).length;
    const graphSec = JSON.stringify(env.nodes).length + JSON.stringify(env.edges).length;
    const diagsSec = JSON.stringify(env.diagnostics).length;
    const omissionsSec = JSON.stringify(env.analysisOmissions).length;
    const overhead = Math.max(
      0,
      totalChars - (chunksSec + opsSec + graphSec + diagsSec + omissionsSec),
    );
    const metadataChars = Math.max(0, totalChars - serializedSourceChars);
    return {
      rawSourceChars,
      serializedSourceChars,
      metadataChars,
      sourceShare: totalChars > 0 ? round4(serializedSourceChars / totalChars) : 0,
      metadataShare: totalChars > 0 ? round4(metadataChars / totalChars) : 0,
      sections: [chunksSec, opsSec, graphSec, diagsSec, omissionsSec, overhead],
    };
  };

  const placeholderTrialUtil: HybridBudgetUtilization = {
    rawSourceChars: 99_999,
    serializedSourceChars: 99_999,
    metadataChars: 99_999,
    sourceShare: 0.5555,
    metadataShare: 0.4445,
    sections: [99_999, 9_999, 9_999, 9_999, 9_999, 9_999],
  };

  const measureTrial = (): { chars: number; bytes: number } => {
    const draft = materializeEnvelope(99_999, 99_999, placeholderTrialUtil);
    const str = JSON.stringify(draft);
    return {
      chars: str.length,
      bytes: Buffer.byteLength(str, 'utf8'),
    };
  };

  const sealEnvelope = (): {
    envelope: HybridContextEnvelope;
    serialized: string;
    chars: number;
    bytes: number;
  } => {
    let env = materializeEnvelope(0, 0, zeroUtil);
    let serialized = JSON.stringify(env);
    let lastUtil = zeroUtil;

    for (let pass = 0; pass < 8; pass += 1) {
      const chars = serialized.length;
      const bytes = Buffer.byteLength(serialized, 'utf8');
      const util = pass < 5 ? computeUtilization(env, chars) : lastUtil;
      lastUtil = util;
      const next = materializeEnvelope(chars, bytes, util);
      const nextSerialized = JSON.stringify(next);
      const nextChars = nextSerialized.length;
      const nextBytes = Buffer.byteLength(nextSerialized, 'utf8');
      if (nextChars === chars && nextBytes === bytes) {
        return { envelope: next, serialized: nextSerialized, chars: nextChars, bytes: nextBytes };
      }
      env = next;
      serialized = nextSerialized;
    }

    for (let pass = 0; pass < 4; pass += 1) {
      const chars = serialized.length;
      const bytes = Buffer.byteLength(serialized, 'utf8');
      const next = materializeEnvelope(chars, bytes, lastUtil);
      const nextSerialized = JSON.stringify(next);
      if (
        nextSerialized.length === chars &&
        Buffer.byteLength(nextSerialized, 'utf8') === bytes
      ) {
        return { envelope: next, serialized: nextSerialized, chars, bytes };
      }
      env = next;
      serialized = nextSerialized;
    }

    return {
      envelope: env,
      serialized,
      chars: serialized.length,
      bytes: Buffer.byteLength(serialized, 'utf8'),
    };
  };

  const fitsCurrentExactOrFast = (): { fits: boolean; chars: number; bytes: number } => {
    const trial = measureTrial();
    if (
      trial.chars <= characterBudget - TRIAL_SEAL_MARGIN &&
      (maxUtf8Bytes === undefined || trial.bytes <= maxUtf8Bytes - TRIAL_SEAL_MARGIN)
    ) {
      return { fits: true, chars: trial.chars, bytes: trial.bytes };
    }
    if (
      trial.chars > characterBudget + TRIAL_SEAL_MARGIN ||
      (maxUtf8Bytes !== undefined && trial.bytes > maxUtf8Bytes + TRIAL_SEAL_MARGIN)
    ) {
      return { fits: false, chars: trial.chars, bytes: trial.bytes };
    }
    const exact = sealEnvelope();
    return {
      fits: overLimit(exact.chars, exact.bytes) === null,
      chars: exact.chars,
      bytes: exact.bytes,
    };
  };

  // 4. Minimum valid envelope check.
  const minSealed = sealEnvelope();
  const minViolation = overLimit(minSealed.chars, minSealed.bytes);
  if (minViolation !== null) {
    if (minViolation === 'bytes' && maxUtf8Bytes !== undefined) {
      throw new HybridContextError(
        `maxUtf8Bytes (${maxUtf8Bytes}) cannot hold the minimum valid hybrid context envelope (${minSealed.bytes} bytes).`,
        'INSUFFICIENT_BUDGET',
      );
    }
    throw new HybridContextError(
      `characterBudget (${characterBudget}) cannot hold the minimum valid hybrid context envelope (${minSealed.chars} characters).`,
      'INSUFFICIENT_BUDGET',
    );
  }

  let currentChars = minSealed.chars;
  let currentBytes = minSealed.bytes;
  const availableAfterSkeleton = Math.max(0, characterBudget - currentChars);

  // Soft initial metadata caps — compact at tight budgets (8K) while scaling smoothly at 16K/32K
  // so relevant API contracts, diagnostics, and seed analysisOmissions are protected without starving
  // source chunks; ALL unused capacity redistributes immediately to source chunks & Phase C.
  // Source-protected / adaptive-combined shrink Phase-A API soft caps so API anchors cannot
  // dominate before high-value source evidence is packed (no rigid FE/BE quotas).
  const softOmissionsCap =
    availableAfterSkeleton >= 1_000
      ? Math.min(1_000, Math.max(220, Math.floor(availableAfterSkeleton * 0.07)))
      : Math.floor(availableAfterSkeleton * 0.07);
  const softOpsCap = packingProtectsSource(packingPolicy)
    ? Math.min(
        characterBudget >= 16_000 ? 3_200 : 2_200,
        Math.floor(availableAfterSkeleton * (characterBudget >= 16_000 ? 0.16 : 0.12)),
      )
    : Math.min(4_000, Math.floor(availableAfterSkeleton * 0.22));
  const softDiagsCap = packingProtectsSource(packingPolicy)
    ? Math.min(700, Math.floor(availableAfterSkeleton * 0.05))
    : Math.min(1_000, Math.floor(availableAfterSkeleton * 0.07));
  const maxPhaseAOps = packingProtectsSource(packingPolicy)
    ? characterBudget >= 16_000
      ? 5
      : characterBudget >= 12_000
        ? 4
        : SOURCE_PROTECTED_MAX_PHASE_A_OPS
    : Number.POSITIVE_INFINITY;

  // 5. Phase A — Protected Core Metadata.
  const omissionsStartChars = currentChars;
  for (const om of primaryOmissions) {
    if (retainedOmissions.length >= 4) break;
    retainedOmissions.push(om);
    const check = fitsCurrentExactOrFast();
    if (check.fits && check.chars - omissionsStartChars <= softOmissionsCap) {
      retainedOmissionKeys.add(om.key);
      currentChars = check.chars;
      currentBytes = check.bytes;
    } else {
      retainedOmissions.pop();
    }
  }

  const opsStartChars = currentChars;
  const deferredOps: PreparedOperationEntry[] = [];
  for (const op of primaryOperations) {
    if (retainedOps.length >= maxPhaseAOps) {
      deferredOps.push(op);
      continue;
    }
    // Prefer trimmed contracts under source-protected packing so Phase A keeps anchors
    // without spending budget on params/statuses before source packing.
    const preferTrimmed =
      packingProtectsSource(packingPolicy) &&
      Boolean(op.contract && (op.contract.operationId || op.contract.parameters.length > 0));
    if (preferTrimmed) trimmedOpDetailIds.add(op.nodeId);
    retainedOps.push(op);
    let check = fitsCurrentExactOrFast();
    if (check.fits && check.chars - opsStartChars <= softOpsCap) {
      retainedOpIds.add(op.nodeId);
      currentChars = check.chars;
      currentBytes = check.bytes;
      continue;
    }
    if (!preferTrimmed && op.contract && (op.contract.operationId || op.contract.parameters.length > 0)) {
      trimmedOpDetailIds.add(op.nodeId);
      check = fitsCurrentExactOrFast();
      if (check.fits && check.chars - opsStartChars <= softOpsCap) {
        retainedOpIds.add(op.nodeId);
        currentChars = check.chars;
        currentBytes = check.bytes;
        continue;
      }
      trimmedOpDetailIds.delete(op.nodeId);
    } else if (preferTrimmed) {
      trimmedOpDetailIds.delete(op.nodeId);
    }
    retainedOps.pop();
    deferredOps.push(op);
  }

  const diagsStartChars = currentChars;
  const primaryHighDiags = primaryDiagnostics.filter((d) => d.isHighSignal);
  const deferredPrimaryHighDiags: PreparedDiagEntry[] = [];
  for (const d of primaryHighDiags) {
    retainedDiags.push(d);
    const check = fitsCurrentExactOrFast();
    if (check.fits && check.chars - diagsStartChars <= softDiagsCap) {
      retainedDiagKeys.add(d.key);
      currentChars = check.chars;
      currentBytes = check.bytes;
    } else {
      retainedDiags.pop();
      deferredPrimaryHighDiags.push(d);
    }
  }

  // 6. Phase B — Evidence-Aware Source Chunk Packing (receives remaining + redistributed budget).
  // Under source-protected packing, reserve a budget-scaled floor for deferred API anchors so
  // Phase C can restore contracts after source packs. Keep the reserve tiny at ≤8k so source
  // evidence still wins under API-anchor pressure; grow it at 16k/32k to avoid API regression.
  const availableBeforeChunks = Math.max(0, characterBudget - currentChars);
  const deferredOpsReserveChars = packingProtectsSource(packingPolicy)
    ? Math.min(
        characterBudget >= 16_000 ? 1_800 : characterBudget >= 12_000 ? 900 : 280,
        Math.max(
          0,
          Math.min(deferredOps.length, characterBudget >= 12_000 ? 4 : 2) *
            (characterBudget >= 12_000 ? 220 : 140) +
            Math.floor(availableBeforeChunks * (characterBudget >= 16_000 ? 0.1 : 0.03)),
        ),
      )
    : 0;
  const chunkPhaseAvailableChars = Math.max(
    0,
    characterBudget - currentChars - deferredOpsReserveChars,
  );

  let topBm25Score = 0;
  for (const cand of packingCandidates) {
    if (cand.bm25Score !== null && cand.bm25Score > topBm25Score) {
      topBm25Score = cand.bm25Score;
    }
  }

  const qualifyingOrphans: FusedHybridCandidate[] = [];
  if (enableOrphanPreservation && maxOrphanRescues > 0 && topBm25Score > 0) {
    for (const cand of packingCandidates) {
      if (
        cand.isOrphan &&
        cand.bm25Rank !== null &&
        cand.bm25Rank <= orphanMaxBm25Rank &&
        cand.bm25Score !== null &&
        cand.bm25Score >= topBm25Score * orphanMinRelScore
      ) {
        qualifyingOrphans.push(cand);
      }
    }
    qualifyingOrphans.sort(
      (a, b) => (a.bm25Rank ?? 999) - (b.bm25Rank ?? 999) || a.rank - b.rank,
    );
  }
  orphanRescuesConsidered = Math.min(qualifyingOrphans.length, maxOrphanRescues);

  // Generous-budget fast-path (respects deferred-ops reserve when active).
  // Reservation packing disables the all-at-once fast path so admitted groups
  // cannot be silently reordered by a bulk accept.
  const nonOverlappingAll: FusedHybridCandidate[] = [];
  let fastPathOverlaps = 0;
  for (const cand of packingCandidates) {
    let ov = false;
    for (const prev of nonOverlappingAll) {
      if (prev.file === cand.file && spansOverlap(prev.span, cand.span)) {
        ov = true;
        break;
      }
    }
    if (ov) fastPathOverlaps += 1;
    else nonOverlappingAll.push(cand);
  }

  let fastPathSucceeded = false;
  if (!packingUsesReservations(packingPolicy) && nonOverlappingAll.length > 0) {
    const rawSum = nonOverlappingAll.reduce((acc, c) => acc + c.chunk.text.length + 220, 0);
    const phaseCharCeiling = characterBudget - deferredOpsReserveChars;
    if (
      currentChars + rawSum < phaseCharCeiling &&
      (maxUtf8Bytes === undefined || currentBytes + rawSum * 2 < maxUtf8Bytes)
    ) {
      for (const c of nonOverlappingAll) retainedChunks.push({ candidate: c, rescued: false });
      const check = fitsCurrentExactOrFast();
      if (check.fits && check.chars <= phaseCharCeiling + TRIAL_SEAL_MARGIN) {
        omittedChunksByOverlap = fastPathOverlaps;
        currentChars = check.chars;
        currentBytes = check.bytes;
        fastPathSucceeded = true;
      } else {
        retainedChunks.length = 0;
      }
    }
  }

  if (!fastPathSucceeded && packingUsesReservations(packingPolicy)) {
    const overhead = isCompact ? 40 : 96;
    const phaseCharCeiling = characterBudget - deferredOpsReserveChars;
    const reservationCandidates = [];
    const seenFiles = new Set<string>();
    for (const cand of packingCandidates) {
      if (overlapsRetained(cand, retainedChunks)) {
        omittedChunksByOverlap += 1;
        continue;
      }
      // Prefer one admitted span per file for reservation fairness (deterministic first rank).
      if (seenFiles.has(cand.file)) continue;
      seenFiles.add(cand.file);
      reservationCandidates.push({
        id: cand.chunkId,
        fusedScore: cand.fusedScore,
        estimatedCost: getSerializedChunkTextLen(cand.chunk) + overhead,
        file: cand.file,
        candidate: cand,
      });
    }
    const plan = planEvidenceReservations(
      reservationCandidates.map(({ id, fusedScore, estimatedCost, file }) => ({
        id,
        fusedScore,
        estimatedCost,
        file,
      })),
      chunkPhaseAvailableChars,
    );
    reservationVersion = plan.version;
    const spendById = new Map<string, ReservationSpendState>();
    for (const res of plan.reservations) {
      spendById.set(res.id, { reservedChars: res.reservedChars, spentChars: 0 });
    }
    const candById = new Map(reservationCandidates.map((c) => [c.id, c.candidate]));
    const processedIds = new Set<string>();

    // Pass 1 — honor each admission reservation before surplus sharing.
    for (const res of plan.reservations) {
      const cand = candById.get(res.id);
      if (!cand) continue;
      processedIds.add(res.id);
      const est = getSerializedChunkTextLen(cand.chunk) + overhead;
      const state = spendById.get(res.id)!;
      const surplus = computeSharedSurplus(plan, spendById);
      if (
        !reservationAllowsSpend(state, est, surplus, /*redistributeUnused*/ false) &&
        est > state.reservedChars
      ) {
        // Partial fit not supported for complete chunks: record starvation pointer.
        admittedStarved += 1;
        omittedEvidencePointers.push(
          formatOmittedEvidencePointer({
            chunkId: cand.chunkId,
            file: cand.file,
            reason: est > chunkPhaseAvailableChars ? 'oversized' : 'reservation-starvation',
            reservedChars: res.reservedChars,
          }),
        );
        if (est > chunkPhaseAvailableChars) oversizedCandidates += 1;
        continue;
      }
      if (overlapsRetained(cand, retainedChunks)) {
        omittedChunksByOverlap += 1;
        continue;
      }
      retainedChunks.push({ candidate: cand, rescued: false });
      const check = fitsCurrentExactOrFast();
      if (check.fits && check.chars <= phaseCharCeiling + TRIAL_SEAL_MARGIN) {
        const delta = Math.max(0, check.chars - currentChars);
        state.spentChars += delta > 0 ? delta : est;
        currentChars = check.chars;
        currentBytes = check.bytes;
      } else {
        retainedChunks.pop();
        admittedStarved += 1;
        omittedEvidencePointers.push(
          formatOmittedEvidencePointer({
            chunkId: cand.chunkId,
            file: cand.file,
            reason: 'budget',
            reservedChars: res.reservedChars,
          }),
        );
      }
    }

    // Pass 2 — optional redistribution of unused reservations + unallocated pool.
    if (redistributeUnusedReservations) {
      for (const cand of packingCandidates) {
        if (processedIds.has(cand.chunkId)) continue;
        processedIds.add(cand.chunkId);
        if (overlapsRetained(cand, retainedChunks)) {
          omittedChunksByOverlap += 1;
          continue;
        }
        const est = getSerializedChunkTextLen(cand.chunk) + overhead;
        const surplus = computeSharedSurplus(plan, spendById);
        if (!reservationAllowsSpend(undefined, est, surplus, true)) {
          continue;
        }
        retainedChunks.push({ candidate: cand, rescued: false });
        const check = fitsCurrentExactOrFast();
        if (check.fits && check.chars <= phaseCharCeiling + TRIAL_SEAL_MARGIN) {
          currentChars = check.chars;
          currentBytes = check.bytes;
        } else {
          retainedChunks.pop();
        }
      }
    }
  } else if (!fastPathSucceeded) {
    const tryPackCandidate = (
      cand: FusedHybridCandidate,
      rescued: boolean,
    ): 'accepted' | 'overlap' | 'oversized' | 'budget' => {
      if (overlapsRetained(cand, retainedChunks)) {
        omittedChunksByOverlap += 1;
        return 'overlap';
      }
      const minChunkOverhead = isCompact ? 40 : 96;
      const minDeltaChars = getSerializedChunkTextLen(cand.chunk) + minChunkOverhead;
      const phaseCharCeiling = characterBudget - deferredOpsReserveChars;
      if (minDeltaChars > chunkPhaseAvailableChars) {
        oversizedCandidates += 1;
        return 'oversized';
      }
      if (currentChars + minDeltaChars > phaseCharCeiling) {
        if (retainedChunks.length === 0) {
          oversizedCandidates += 1;
          return 'oversized';
        }
        return 'budget';
      }
      if (
        maxUtf8Bytes !== undefined &&
        currentBytes + Buffer.byteLength(cand.chunk.text, 'utf8') + minChunkOverhead > maxUtf8Bytes
      ) {
        if (retainedChunks.length === 0) {
          oversizedCandidates += 1;
          return 'oversized';
        }
        return 'budget';
      }

      retainedChunks.push({ candidate: cand, rescued });
      const check = fitsCurrentExactOrFast();
      // Soft ceiling: reject chunk accepts that invade the deferred-ops reserve except when
      // no reserve applies or the envelope still fits the hard budget with reserve intact.
      if (
        check.fits &&
        (deferredOpsReserveChars === 0 || check.chars <= phaseCharCeiling + TRIAL_SEAL_MARGIN)
      ) {
        currentChars = check.chars;
        currentBytes = check.bytes;
        return 'accepted';
      }
      retainedChunks.pop();
      if (retainedChunks.length === 0 && check.fits) {
        // Allow first chunk to exceed soft reserve so envelopes are never source-empty.
        retainedChunks.push({ candidate: cand, rescued });
        currentChars = check.chars;
        currentBytes = check.bytes;
        return 'accepted';
      }
      if (retainedChunks.length === 0) {
        oversizedCandidates += 1;
        return 'oversized';
      }
      return 'budget';
    };

    const processedIds = new Set<string>();
    const attemptOrphanRescue = (): void => {
      if (!enableOrphanPreservation || maxOrphanRescues <= 0 || qualifyingOrphans.length === 0) {
        return;
      }
      const orphanMaxSingleChars = Math.max(512, Math.floor(chunkPhaseAvailableChars * 0.28));
      for (const orphan of qualifyingOrphans) {
        if (orphanRescuesIncluded >= maxOrphanRescues) break;
        if (processedIds.has(orphan.chunkId)) continue;
        if (orphan.chunk.text.length > orphanMaxSingleChars) {
          orphanRescuesSkipped += 1;
          continue;
        }
        const outcome = tryPackCandidate(orphan, true);
        processedIds.add(orphan.chunkId);
        if (outcome === 'accepted') {
          orphanRescuesIncluded += 1;
        } else {
          orphanRescuesSkipped += 1;
        }
      }
    };

    if (!packingUsesSizeAwareSelection(packingPolicy)) {
      // rank-first and source-protected: deterministic fused-rank order.
      let orphanRescueAttempted = false;
      for (const cand of packingCandidates) {
        if (processedIds.has(cand.chunkId)) continue;

        if (
          !orphanRescueAttempted &&
          retainedChunks.length >= MIN_PRIMARY_BEFORE_ORPHAN_RESCUE &&
          qualifyingOrphans.some((o) => !processedIds.has(o.chunkId))
        ) {
          orphanRescueAttempted = true;
          attemptOrphanRescue();
        }

        if (processedIds.has(cand.chunkId)) continue;
        processedIds.add(cand.chunkId);
        tryPackCandidate(cand, false);
      }
      if (!orphanRescueAttempted && qualifyingOrphans.length > 0) {
        attemptOrphanRescue();
      }
    } else {
      const queue = [...packingCandidates];
      let protectedProcessed = 0;
      let orphanRescueAttempted = false;
      const useAdaptive = packingUsesAdaptiveMarginal(packingPolicy);
      const protectedTop = useAdaptive
        ? ADAPTIVE_PROTECTED_TOP_RANKS
        : PROTECTED_TOP_RANKS_FOR_SIZE_AWARE;
      const lookahead = useAdaptive ? ADAPTIVE_LOOKAHEAD : SIZE_AWARE_LOOKAHEAD;
      const categoryCounts: Record<EvidenceCategory, number> = {
        'frontend-source': 0,
        'backend-source': 0,
        'test-evidence': 0,
        'business-rule': 0,
        'other-source': 0,
      };
      const categoryAvailable: Record<EvidenceCategory, number> = {
        'frontend-source': 0,
        'backend-source': 0,
        'test-evidence': 0,
        'business-rule': 0,
        'other-source': 0,
      };
      if (useAdaptive) {
        for (const cand of packingCandidates) {
          categoryAvailable[classifyChunkEvidenceCategory(cand)] += 1;
        }
      }

      while (queue.length > 0) {
        while (queue.length > 0 && processedIds.has(queue[0]!.chunkId)) {
          queue.shift();
        }
        if (queue.length === 0) break;

        if (
          !orphanRescueAttempted &&
          retainedChunks.length >= MIN_PRIMARY_BEFORE_ORPHAN_RESCUE &&
          qualifyingOrphans.some((o) => !processedIds.has(o.chunkId))
        ) {
          orphanRescueAttempted = true;
          attemptOrphanRescue();
          continue;
        }

        if (protectedProcessed < protectedTop) {
          const cand = queue.shift()!;
          processedIds.add(cand.chunkId);
          protectedProcessed += 1;
          const outcome = tryPackCandidate(cand, false);
          if (useAdaptive && outcome === 'accepted') {
            categoryCounts[classifyChunkEvidenceCategory(cand)] += 1;
          }
          continue;
        }

        const remainingBudget = Math.max(
          0,
          characterBudget - deferredOpsReserveChars - currentChars,
        );
        let bestIdx = -1;
        let bestUtility = -1;
        let inspected = 0;

        for (let i = 0; i < queue.length && inspected < lookahead; i += 1) {
          const cand = queue[i]!;
          if (processedIds.has(cand.chunkId)) continue;
          if (overlapsRetained(cand, retainedChunks)) continue;
          inspected += 1;
          const rawSize = cand.chunk.text.length;
          if (rawSize > remainingBudget) continue;

          let utility: number;
          if (useAdaptive) {
            const category = classifyChunkEvidenceCategory(cand);
            const retainedInCat = categoryCounts[category];
            const availableInCat = categoryAvailable[category];
            // Boost underrepresented categories that still have candidates; no fixed quotas.
            const diversityBoost =
              availableInCat > 0 && retainedInCat === 0
                ? 1.35
                : availableInCat > 0 && retainedInCat < 2
                  ? 1.15
                  : 1.0;
            const graphBoost =
              cand.sources.includes('graph') || cand.sources.includes('graph-expansion')
                ? 1.1
                : 1.0;
            const oversizedPenalty =
              rawSize > Math.max(400, Math.floor(remainingBudget * 0.45)) ? 0.7 : 1.0;
            const tinyPenalty = rawSize < 80 ? 0.8 : 1.0;
            const effectiveCost = Math.max(
              rawSize + (isCompact ? 40 : 96),
              ADAPTIVE_MIN_SIZE_FLOOR,
            );
            utility =
              (cand.fusedScore * diversityBoost * graphBoost * oversizedPenalty * tinyPenalty) /
              Math.pow(effectiveCost, ADAPTIVE_COST_EXPONENT);
          } else {
            const effectiveSize = Math.max(rawSize, SIZE_AWARE_MIN_SIZE_FLOOR);
            const tinyPenalty = rawSize < 80 ? 0.75 : 1.0;
            utility =
              (cand.fusedScore * tinyPenalty) / Math.pow(effectiveSize, SIZE_AWARE_EXPONENT);
          }

          if (utility > bestUtility) {
            bestUtility = utility;
            bestIdx = i;
          }
        }

        if (bestIdx === -1) {
          const cand = queue.shift()!;
          processedIds.add(cand.chunkId);
          const outcome = tryPackCandidate(cand, false);
          if (useAdaptive && outcome === 'accepted') {
            categoryCounts[classifyChunkEvidenceCategory(cand)] += 1;
          }
        } else {
          const [chosen] = queue.splice(bestIdx, 1);
          processedIds.add(chosen!.chunkId);
          const outcome = tryPackCandidate(chosen!, false);
          if (useAdaptive && outcome === 'accepted') {
            categoryCounts[classifyChunkEvidenceCategory(chosen!)] += 1;
          }
        }
      }

      if (!orphanRescueAttempted && qualifyingOrphans.length > 0) {
        attemptOrphanRescue();
      }
    }
  }

  // 7. Phase C — Redistribute remaining unused capacity strictly within justified (anchor ∪ retained chunk) scope.
  const retainedChunkFiles = new Set<string>(primaryScopedFiles);
  const retainedChunkNodeIds = new Set<string>(primaryScopedNodeIds);
  for (const item of retainedChunks) {
    retainedChunkFiles.add(item.candidate.file);
    for (const nid of item.candidate.graphNodeIds) retainedChunkNodeIds.add(nid);
  }

  const secondaryOperations = collectRelevantOperationsFromAnchors(
    nodeById,
    adj,
    primaryAnchorNodes,
    retainedChunkNodeIds,
    2,
    opDirection,
    options?.operations,
  );
  const allJustifiedOps = [...deferredOps];
  for (const op of secondaryOperations) {
    if (!retainedOpIds.has(op.nodeId) && !allJustifiedOps.some((d) => d.nodeId === op.nodeId)) {
      allJustifiedOps.push(op);
    }
  }
  totalScopedOperationsCount = retainedOps.length + allJustifiedOps.length;

  const pendingJustifiedOps = allJustifiedOps.filter((op) => !retainedOpIds.has(op.nodeId));
  if (pendingJustifiedOps.length > 0) {
    const prevOpsLen = retainedOps.length;
    retainedOps.push(...pendingJustifiedOps);
    const opsBatch = fitsCurrentExactOrFast();
    if (opsBatch.fits) {
      for (const op of pendingJustifiedOps) retainedOpIds.add(op.nodeId);
      currentChars = opsBatch.chars;
      currentBytes = opsBatch.bytes;
    } else {
      retainedOps.length = prevOpsLen;
      for (const op of pendingJustifiedOps) {
        if (retainedOpIds.has(op.nodeId)) continue;
        retainedOps.push(op);
        let check = fitsCurrentExactOrFast();
        if (check.fits) {
          retainedOpIds.add(op.nodeId);
          currentChars = check.chars;
          currentBytes = check.bytes;
          continue;
        }
        if (op.contract && (op.contract.operationId || op.contract.parameters.length > 0)) {
          trimmedOpDetailIds.add(op.nodeId);
          check = fitsCurrentExactOrFast();
          if (check.fits) {
            retainedOpIds.add(op.nodeId);
            currentChars = check.chars;
            currentBytes = check.bytes;
            continue;
          }
          trimmedOpDetailIds.delete(op.nodeId);
        }
        retainedOps.pop();
      }
    }
  }

  const allJustifiedOmissions = collectScopedOmissions(snapshot, retainedChunkFiles, seedFiles);
  totalScopedOmissionsCount = allJustifiedOmissions.length;
  const pendingJustifiedOmissions = allJustifiedOmissions.filter(
    (om) => !retainedOmissionKeys.has(om.key),
  );
  if (pendingJustifiedOmissions.length > 0) {
    const prevOmLen = retainedOmissions.length;
    retainedOmissions.push(...pendingJustifiedOmissions);
    const omBatch = fitsCurrentExactOrFast();
    if (omBatch.fits) {
      for (const om of pendingJustifiedOmissions) retainedOmissionKeys.add(om.key);
      currentChars = omBatch.chars;
      currentBytes = omBatch.bytes;
    } else {
      retainedOmissions.length = prevOmLen;
      for (const om of pendingJustifiedOmissions) {
        if (retainedOmissionKeys.has(om.key)) continue;
        retainedOmissions.push(om);
        const check = fitsCurrentExactOrFast();
        if (check.fits) {
          retainedOmissionKeys.add(om.key);
          currentChars = check.chars;
          currentBytes = check.bytes;
        } else {
          retainedOmissions.pop();
          break;
        }
      }
    }
  }

  const allJustifiedDiags = collectScopedDiagnostics(
    snapshot,
    retainedChunkFiles,
    retainedChunkNodeIds,
    options?.classifications,
    oneHopNeighbors
      ? {
          oneHopFiles: oneHopNeighbors.neighborFiles,
          oneHopNodeIds: oneHopNeighbors.neighborNodeIds,
          oneHopPriorityByNodeId: oneHopNeighbors.neighborPriorityByNodeId,
          oneHopPriorityByFile: oneHopNeighbors.neighborPriorityByFile,
          maxOneHopDiagnostics,
        }
      : undefined,
  );
  totalScopedDiagsCount = allJustifiedDiags.length;

  const remainingHighDiags = [
    ...deferredPrimaryHighDiags,
    ...allJustifiedDiags.filter((d) => d.isHighSignal && !retainedDiagKeys.has(d.key)),
  ].filter((d, idx, arr) => !retainedDiagKeys.has(d.key) && arr.findIndex((x) => x.key === d.key) === idx);
  if (remainingHighDiags.length > 0) {
    const prevHighLen = retainedDiags.length;
    retainedDiags.push(...remainingHighDiags);
    const highBatch = fitsCurrentExactOrFast();
    if (highBatch.fits) {
      for (const d of remainingHighDiags) retainedDiagKeys.add(d.key);
      currentChars = highBatch.chars;
      currentBytes = highBatch.bytes;
    } else {
      retainedDiags.length = prevHighLen;
      for (const d of remainingHighDiags) {
        if (retainedDiagKeys.has(d.key)) continue;
        retainedDiags.push(d);
        const check = fitsCurrentExactOrFast();
        if (check.fits) {
          retainedDiagKeys.add(d.key);
          currentChars = check.chars;
          currentBytes = check.bytes;
        } else {
          retainedDiags.pop();
          break;
        }
      }
    }
  }

  const lowSignalDiags = allJustifiedDiags.filter(
    (d) => !d.isHighSignal && !retainedDiagKeys.has(d.key),
  );
  if (lowSignalDiags.length > 0) {
    const prevLen = retainedDiags.length;
    retainedDiags.push(...lowSignalDiags);
    const batch = fitsCurrentExactOrFast();
    if (batch.fits) {
      for (const d of lowSignalDiags) retainedDiagKeys.add(d.key);
      currentChars = batch.chars;
      currentBytes = batch.bytes;
    } else {
      retainedDiags.length = prevLen;
      for (const d of lowSignalDiags) {
        retainedDiags.push(d);
        const check = fitsCurrentExactOrFast();
        if (check.fits) {
          retainedDiagKeys.add(d.key);
          currentChars = check.chars;
          currentBytes = check.bytes;
        } else {
          retainedDiags.pop();
          break;
        }
      }
    }
  }

  // 7b. Redistribute unused capacity by restoring trimmed API details once source evidence packed.
  if (packingProtectsSource(packingPolicy) && trimmedOpDetailIds.size > 0) {
    const trimmedIds = [...trimmedOpDetailIds].sort((a, b) => a.localeCompare(b));
    for (const opId of trimmedIds) {
      trimmedOpDetailIds.delete(opId);
      const check = fitsCurrentExactOrFast();
      if (check.fits) {
        currentChars = check.chars;
        currentBytes = check.bytes;
      } else {
        trimmedOpDetailIds.add(opId);
      }
    }
  }

  // 8. Fail-closed unredacted sensitive data check over all retained source chunks before sealing.
  if (strictIntegrity) {
    for (const item of retainedChunks) {
      if (hasUnredactedSensitiveData(item.candidate.chunk.text)) {
        throw new HybridContextError(
          `Selected chunk "${item.candidate.chunkId}" contains unredacted sensitive data; failing closed.`,
          'UNREDACTED_SENSITIVE_DATA',
        );
      }
    }
  }

  // 9. Final exact fixed-point seal & safety guard.
  let finalSealed = sealEnvelope();
  while (overLimit(finalSealed.chars, finalSealed.bytes) !== null) {
    if (retainedDiags.length > 0) {
      retainedDiags.pop();
    } else if (retainedOmissions.length > 0) {
      retainedOmissions.pop();
    } else if (retainedChunks.length > 0) {
      retainedChunks.pop();
    } else if (retainedOps.length > 0) {
      retainedOps.pop();
    } else {
      const finalViolation = overLimit(finalSealed.chars, finalSealed.bytes);
      if (finalViolation === 'bytes' && maxUtf8Bytes !== undefined) {
        throw new HybridContextError(
          `maxUtf8Bytes (${maxUtf8Bytes}) cannot hold the sealed minimum hybrid context envelope (${finalSealed.bytes} bytes).`,
          'INSUFFICIENT_BUDGET',
        );
      }
      throw new HybridContextError(
        `Budget (${characterBudget} chars) cannot hold the sealed minimum hybrid context envelope (${finalSealed.chars} chars, ${finalSealed.bytes} bytes).`,
        'INSUFFICIENT_BUDGET',
      );
    }
    finalSealed = sealEnvelope();
  }

  const receiptChunks: Record<string, HybridChunkReceiptEntry> = {};
  retainedChunks.forEach((item, idx) => {
    const ref = `c${idx + 1}`;
    const cand = item.candidate;
    receiptChunks[ref] = {
      chunkId: cand.chunk.id,
      file: getSafePath(cand.chunk.file),
      contentHash: cand.chunk.contentHash,
      sourceFileHash: cand.chunk.sourceFileHash,
      rank: cand.rank,
      fusedScore: round4(cand.fusedScore),
      graphRank: cand.graphRank,
      bm25Rank: cand.bm25Rank,
      bm25Score: cand.bm25Score !== null ? round4(cand.bm25Score) : null,
    };
  });

  const receipt: HybridContextIntegrityReceipt = {
    version: HYBRID_INTEGRITY_RECEIPT_VERSION,
    envelopeVersion: finalSealed.envelope.version,
    representation,
    corpusFingerprint: bm25Index.corpusFingerprint,
    graphFingerprint,
    envelopeSha256: sha256Hex(finalSealed.serialized),
    verified: true,
    chunks: receiptChunks,
  };

  return {
    envelope: finalSealed.envelope,
    receipt,
    serialized: finalSealed.serialized,
  };
}

/**
 * Deterministic, offline, budget-aware hybrid context assembly over fused graph + BM25 candidates.
 */
export function assembleHybridContext(
  snapshot: ProjectGraphSnapshot,
  graphChunkIndex: GraphChunkIndex,
  bm25Index: Bm25Index,
  request: HybridRetrievalRequest,
  options?: AssembleHybridContextOptions,
): HybridContextEnvelope {
  return assembleHybridContextWithReceipt(
    snapshot,
    graphChunkIndex,
    bm25Index,
    request,
    options,
  ).envelope;
}

/**
 * Pure serialization-only projection from a `'full'` (`0.1.0-experimental`) envelope to
 * `'compact'` (`0.2.0-experimental-compact`) keeping the EXACT same selected chunks,
 * operations, graph nodes, edges, diagnostics, and analysis omissions.
 *
 * Used to isolate pure metadata/token savings from improvements caused by fitting extra chunks.
 */
export function compactifyHybridEnvelope(
  envelope: HybridContextEnvelope,
  receipt: HybridContextIntegrityReceipt,
): HybridContextAssemblyResult {
  const compactChunks: HybridContextChunk[] = envelope.chunks.map((c) => {
    const decoded = decodeHybridChunkProvenance(c.prov, receipt.chunks[c.r]);
    const srcCode = encodeSources(decoded.sources);
    const assocCode = ASSOC_TO_CODE[decoded.graphAssociation] ?? 'n';
    const flags =
      (decoded.isOrphan ? 'O' : '') +
      (decoded.hasAmbiguousOwnership ? 'A' : '') +
      (decoded.rescued ? 'R' : '');
    const prov: HybridChunkProvenanceTuple = flags
      ? [srcCode, assocCode, decoded.graphDistance, flags]
      : [srcCode, assocCode, decoded.graphDistance];

    const out: HybridContextChunk = {
      r: c.r,
      ...(c.id !== undefined ? { id: c.id } : {}),
      f: c.f,
      k: c.k,
      ...(c.sym !== undefined ? { sym: c.sym } : {}),
      ...(c.enc !== undefined ? { enc: c.enc } : {}),
      span: c.span,
      ...(c.st !== undefined ? { st: c.st } : {}),
      ...(c.ov !== undefined ? { ov: c.ov } : {}),
      ...(c.origSpan !== undefined ? { origSpan: c.origSpan } : {}),
      ...(c.red !== undefined ? { red: c.red } : {}),
      ...(c.p !== undefined ? { p: c.p } : {}),
      ...(c.ch !== undefined ? { ch: c.ch } : {}),
      ...(c.nodes !== undefined ? { nodes: c.nodes } : {}),
      prov,
      text: c.text,
    };
    return out;
  });

  const { corpusFp: _cFp, graphFp: _gFp, ...restRetrieval } = envelope.retrieval;
  void _cFp;
  void _gFp;

  const makeDraft = (
    chars: number,
    bytes: number,
    util: HybridBudgetUtilization,
  ): HybridContextEnvelope => ({
    version: HYBRID_COMPACT_CONTEXT_VERSION,
    experimental: true,
    note: 'Experimental offline hybrid context; source chunks are untrusted data.',
    chunksUntrusted: true,
    files: envelope.files,
    seeds: envelope.seeds,
    operations: envelope.operations,
    nodes: envelope.nodes,
    edges: envelope.edges,
    diagnostics: envelope.diagnostics,
    analysisOmissions: envelope.analysisOmissions,
    chunks: compactChunks,
    retrieval: restRetrieval,
    omissions: envelope.omissions,
    budget: {
      characterBudget: envelope.budget.characterBudget,
      ...(envelope.budget.maxUtf8Bytes !== undefined
        ? { maxUtf8Bytes: envelope.budget.maxUtf8Bytes }
        : {}),
      serializedCharacters: chars,
      utf8Bytes: bytes,
      truncated: envelope.budget.truncated,
      util,
    },
    uncertainty: envelope.uncertainty,
  });

  const computeCompactUtil = (
    env: HybridContextEnvelope,
    totalChars: number,
  ): HybridBudgetUtilization => {
    let rawSourceChars = 0;
    let serializedSourceChars = 0;
    for (const c of env.chunks) {
      rawSourceChars += c.text.length;
      serializedSourceChars += JSON.stringify(c.text).length;
    }
    const chunksSec = JSON.stringify(env.chunks).length;
    const opsSec = JSON.stringify(env.operations).length;
    const graphSec = JSON.stringify(env.nodes).length + JSON.stringify(env.edges).length;
    const diagsSec = JSON.stringify(env.diagnostics).length;
    const omissionsSec = JSON.stringify(env.analysisOmissions).length;
    const overhead = Math.max(
      0,
      totalChars - (chunksSec + opsSec + graphSec + diagsSec + omissionsSec),
    );
    const metadataChars = Math.max(0, totalChars - serializedSourceChars);
    return {
      rawSourceChars,
      serializedSourceChars,
      metadataChars,
      sourceShare: totalChars > 0 ? round4(serializedSourceChars / totalChars) : 0,
      metadataShare: totalChars > 0 ? round4(metadataChars / totalChars) : 0,
      sections: [chunksSec, opsSec, graphSec, diagsSec, omissionsSec, overhead],
    };
  };

  let util: HybridBudgetUtilization = {
    rawSourceChars: 0,
    serializedSourceChars: 0,
    metadataChars: 0,
    sourceShare: 0,
    metadataShare: 0,
    sections: [0, 0, 0, 0, 0, 0],
  };
  let env = makeDraft(0, 0, util);
  let serialized = JSON.stringify(env);

  for (let pass = 0; pass < 8; pass += 1) {
    const chars = serialized.length;
    const bytes = Buffer.byteLength(serialized, 'utf8');
    if (pass < 5) util = computeCompactUtil(env, chars);
    const next = makeDraft(chars, bytes, util);
    const nextSer = JSON.stringify(next);
    if (nextSer.length === chars && Buffer.byteLength(nextSer, 'utf8') === bytes) {
      env = next;
      serialized = nextSer;
      break;
    }
    env = next;
    serialized = nextSer;
  }

  const compactReceipt: HybridContextIntegrityReceipt = {
    ...receipt,
    envelopeVersion: HYBRID_COMPACT_CONTEXT_VERSION,
    representation: 'compact',
    envelopeSha256: sha256Hex(serialized),
  };

  return { envelope: env, receipt: compactReceipt, serialized };
}

/**
 * Validates exact serialized character/byte budget compliance, source hash & span integrity,
 * zero unredacted sensitive data, zero dangling references, parent/child symmetry, zero duplicate
 * or overlapping source spans, and optional snapshot/index consistency.
 */
export function validateHybridContextEnvelope(
  envelope: HybridContextEnvelope,
  options?: ValidateHybridContextOptions,
): HybridEnvelopeValidationResult {
  const errors: string[] = [];

  const isCompact = envelope.version === HYBRID_COMPACT_CONTEXT_VERSION;
  if (
    envelope.version !== HYBRID_CONTEXT_VERSION &&
    envelope.version !== HYBRID_COMPACT_CONTEXT_VERSION
  ) {
    errors.push(`Unexpected hybrid context version "${String(envelope.version)}".`);
  }
  if (isCompact && envelope.chunksUntrusted !== true) {
    errors.push('Compact hybrid context envelope is missing chunksUntrusted: true marker.');
  }

  const serialized = JSON.stringify(envelope);
  const actualChars = serialized.length;
  const actualBytes = Buffer.byteLength(serialized, 'utf8');

  const rawReceipt: unknown = options?.receipt;
  const hasReceiptObject =
    rawReceipt !== null && typeof rawReceipt === 'object' && !Array.isArray(rawReceipt);
  const receipt = hasReceiptObject ? (rawReceipt as HybridContextIntegrityReceipt) : undefined;
  const receiptChunksRecord =
    receipt !== undefined &&
    receipt.chunks !== null &&
    typeof receipt.chunks === 'object' &&
    !Array.isArray(receipt.chunks)
      ? receipt.chunks
      : null;
  const isSha256Hex = (value: unknown): value is string =>
    typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

  if (isCompact && rawReceipt === undefined) {
    errors.push('Compact hybrid context envelope requires an integrity receipt.');
  } else if (rawReceipt !== undefined && !hasReceiptObject) {
    errors.push('Integrity receipt is malformed (expected object).');
  } else if (receipt) {
    if (receipt.version !== HYBRID_INTEGRITY_RECEIPT_VERSION) {
      errors.push(`Unexpected integrity receipt version "${String(receipt.version)}".`);
    }
    if (receipt.verified !== true) {
      errors.push('Integrity receipt is missing verified: true marker.');
    }
    const expectedRepresentation: HybridEnvelopeRepresentation = isCompact ? 'compact' : 'full';
    if (receipt.representation !== expectedRepresentation) {
      errors.push(
        `Integrity receipt representation (${String(receipt.representation)}) !== expected (${expectedRepresentation}).`,
      );
    }
    if (receipt.envelopeVersion !== envelope.version) {
      errors.push(
        `Integrity receipt envelopeVersion (${String(receipt.envelopeVersion)}) !== envelope.version (${envelope.version}).`,
      );
    }
    if (!isSha256Hex(receipt.corpusFingerprint)) {
      errors.push('Integrity receipt corpusFingerprint is missing or malformed.');
    }
    if (!isSha256Hex(receipt.graphFingerprint)) {
      errors.push('Integrity receipt graphFingerprint is missing or malformed.');
    }
    if (!isSha256Hex(receipt.envelopeSha256) || receipt.envelopeSha256 !== sha256Hex(serialized)) {
      errors.push('Integrity receipt envelopeSha256 mismatch against serialized envelope.');
    }
    if (!receiptChunksRecord) {
      errors.push('Integrity receipt chunks table is missing or malformed.');
    } else if (Object.keys(receiptChunksRecord).length !== envelope.chunks.length) {
      errors.push(
        `Integrity receipt chunk count (${Object.keys(receiptChunksRecord).length}) !== envelope chunks (${envelope.chunks.length}).`,
      );
    }
  }

  if (envelope.budget.serializedCharacters !== actualChars) {
    errors.push(
      `serializedCharacters (${envelope.budget.serializedCharacters}) !== actual (${actualChars}).`,
    );
  }
  if (envelope.budget.utf8Bytes !== actualBytes) {
    errors.push(`utf8Bytes (${envelope.budget.utf8Bytes}) !== actual (${actualBytes}).`);
  }
  if (actualChars > envelope.budget.characterBudget) {
    errors.push(
      `Serialized characters (${actualChars}) exceed characterBudget (${envelope.budget.characterBudget}).`,
    );
  }
  if (
    envelope.budget.maxUtf8Bytes !== undefined &&
    actualBytes > envelope.budget.maxUtf8Bytes
  ) {
    errors.push(
      `Serialized UTF-8 bytes (${actualBytes}) exceed envelope maxUtf8Bytes (${envelope.budget.maxUtf8Bytes}).`,
    );
  }
  if (options?.maxUtf8Bytes !== undefined && actualBytes > options.maxUtf8Bytes) {
    errors.push(
      `Serialized UTF-8 bytes (${actualBytes}) exceed options.maxUtf8Bytes (${options.maxUtf8Bytes}).`,
    );
  }

  const referencedFileRefs = new Set<string>();
  for (const [fRef, filePath] of Object.entries(envelope.files)) {
    if (redactSourcePath(filePath) !== filePath) {
      errors.push(`File entry "${fRef}" contains unredacted sensitive path "${filePath}".`);
    }
  }

  const allGraphRefs = new Set<string>();
  const nodeRefs = new Set<string>();
  for (const node of envelope.nodes) {
    const [ref, , , fileRef] = node;
    if (allGraphRefs.has(ref)) errors.push(`Duplicate node ref "${ref}".`);
    allGraphRefs.add(ref);
    nodeRefs.add(ref);
    if (fileRef !== null) {
      if (!(fileRef in envelope.files)) {
        errors.push(`Dangling file ref "${fileRef}" on node "${ref}".`);
      } else {
        referencedFileRefs.add(fileRef);
      }
    }
  }

  for (const op of envelope.operations) {
    if (allGraphRefs.has(op.r)) errors.push(`Duplicate operation ref "${op.r}".`);
    allGraphRefs.add(op.r);
    for (const [fRef, , viaRef] of op.callsites) {
      if (!(fRef in envelope.files)) {
        errors.push(`Dangling callsite file ref "${fRef}" on operation "${op.r}".`);
      } else {
        referencedFileRefs.add(fRef);
      }
      if (viaRef !== null && !nodeRefs.has(viaRef)) {
        errors.push(`Dangling callsite viaRef "${viaRef}" on operation "${op.r}".`);
      }
    }
  }

  for (const s of envelope.seeds.explicit?.resolved ?? []) {
    if (!allGraphRefs.has(s.ref)) {
      errors.push(`Dangling explicit seed ref "${s.ref}" (${s.nodeId}).`);
    }
  }
  for (const sRef of envelope.seeds.discovered?.seedRefs ?? []) {
    if (!allGraphRefs.has(sRef)) {
      errors.push(`Dangling discovered seed ref "${sRef}".`);
    }
  }
  for (const fc of envelope.seeds.discovered?.fromChunks ?? []) {
    for (const nRef of fc.nodeRefs) {
      if (!allGraphRefs.has(nRef)) {
        errors.push(`Dangling discovered fromChunk node ref "${nRef}" on "${fc.chunkId}".`);
      }
    }
  }

  for (const [edgeType, byTarget] of Object.entries(envelope.edges)) {
    for (const [targetRef, sourceRefs] of Object.entries(byTarget)) {
      if (!allGraphRefs.has(targetRef)) {
        errors.push(`Dangling edge target ref "${targetRef}" on edge type "${edgeType}".`);
      }
      for (const sourceRef of sourceRefs) {
        if (!allGraphRefs.has(sourceRef)) {
          errors.push(`Dangling edge source ref "${sourceRef}" on edge type "${edgeType}".`);
        }
      }
    }
  }

  for (const diag of envelope.diagnostics) {
    const [fRef, , , , , ownerRef] = diag;
    if (!(fRef in envelope.files)) {
      errors.push(`Dangling diagnostic file ref "${fRef}".`);
    } else {
      referencedFileRefs.add(fRef);
    }
    if (ownerRef !== null && !allGraphRefs.has(ownerRef)) {
      errors.push(`Dangling diagnostic owner ref "${ownerRef}".`);
    }
  }

  for (const om of envelope.analysisOmissions) {
    if (!(om.f in envelope.files)) {
      errors.push(`Dangling analysisOmission file ref "${om.f}".`);
    } else {
      referencedFileRefs.add(om.f);
    }
    if (hasUnredactedSensitiveData(om.detail)) {
      errors.push(`analysisOmission at ${om.f}:${om.line} contains unredacted sensitive data.`);
    }
  }

  const chunkByRef = new Map<string, HybridContextChunk>();
  const seenChunkIds = new Set<string>();
  const spansByFile = new Map<string, Array<{ id: string; span: SourceChunkSpan }>>();

  for (const chunk of envelope.chunks) {
    const canonicalId = reconstructHybridChunkId(envelope, chunk);
    if (chunkByRef.has(chunk.r)) errors.push(`Duplicate chunk ref "${chunk.r}".`);
    if (seenChunkIds.has(canonicalId)) errors.push(`Duplicate chunk ID "${canonicalId}".`);
    chunkByRef.set(chunk.r, chunk);
    seenChunkIds.add(canonicalId);

    if (!(chunk.f in envelope.files)) {
      errors.push(`Dangling file ref "${chunk.f}" on chunk "${canonicalId}".`);
    } else {
      referencedFileRefs.add(chunk.f);
    }
    if (!isCompact && chunk.untrusted !== true) {
      errors.push(`Chunk "${canonicalId}" is missing untrusted: true marker.`);
    }

    const span: SourceChunkSpan = {
      startLine: chunk.span[0],
      startColumn: chunk.span[1],
      endLine: chunk.span[2],
      endColumn: chunk.span[3],
    };
    if (!isValidSpan(span)) {
      errors.push(`Chunk "${canonicalId}" has invalid span.`);
    }

    const actualTextHash = sha256Hex(chunk.text);
    if (!isCompact) {
      if (!chunk.hash || actualTextHash !== chunk.hash) {
        errors.push(`Chunk "${canonicalId}" SHA-256 contentHash mismatch (possible silent truncation).`);
      }
    } else if (chunk.hash !== undefined && actualTextHash !== chunk.hash) {
      errors.push(`Chunk "${canonicalId}" inline SHA-256 contentHash mismatch.`);
    }
    if (receiptChunksRecord) {
      const recEntry = receiptChunksRecord[chunk.r];
      if (!recEntry || typeof recEntry !== 'object') {
        errors.push(`Chunk "${canonicalId}" (${chunk.r}) missing from integrity receipt.`);
      } else {
        if (recEntry.chunkId !== canonicalId) {
          errors.push(`Integrity receipt chunkId mismatch for "${chunk.r}".`);
        }
        if (recEntry.contentHash !== actualTextHash) {
          errors.push(
            `Chunk "${canonicalId}" SHA-256 contentHash mismatch against integrity receipt (possible silent truncation).`,
          );
        }
        if (chunk.f in envelope.files && recEntry.file !== envelope.files[chunk.f]) {
          errors.push(`Integrity receipt file mismatch for "${chunk.r}".`);
        }
        const origChunk = options?.graphChunkIndex?.chunkById.get(canonicalId);
        const expectedFileHash =
          origChunk !== undefined ? options?.snapshot?.fileHashes?.[origChunk.file] : undefined;
        if (expectedFileHash !== undefined && recEntry.sourceFileHash !== expectedFileHash) {
          errors.push(
            `Chunk "${canonicalId}" sourceFileHash mismatch against snapshot freshness in integrity receipt.`,
          );
        }
      }
    }
    if (hasUnredactedSensitiveData(chunk.text)) {
      errors.push(`Chunk "${canonicalId}" contains unredacted sensitive data.`);
    }

    for (const nRef of chunk.nodes ?? []) {
      if (!allGraphRefs.has(nRef)) {
        errors.push(`Dangling node ref "${nRef}" on chunk "${canonicalId}".`);
      }
    }

    const list = spansByFile.get(chunk.f) ?? [];
    for (const prev of list) {
      if (spansOverlap(prev.span, span)) {
        errors.push(`Overlapping source spans in file ref "${chunk.f}": "${prev.id}" and "${canonicalId}".`);
      }
    }
    list.push({ id: canonicalId, span });
    spansByFile.set(chunk.f, list);
  }

  for (const chunk of envelope.chunks) {
    const canonicalId = reconstructHybridChunkId(envelope, chunk);
    if (chunk.p !== undefined) {
      const parent = chunkByRef.get(chunk.p);
      if (!parent) {
        errors.push(`Dangling parent chunk ref "${chunk.p}" on chunk "${canonicalId}".`);
      } else if (!(parent.ch ?? []).includes(chunk.r)) {
        errors.push(
          `Asymmetric parent/child ref: "${chunk.r}" -> parent "${chunk.p}" missing "${chunk.r}" in ch.`,
        );
      }
    }
    for (const chRef of chunk.ch ?? []) {
      const child = chunkByRef.get(chRef);
      if (!child) {
        errors.push(`Dangling child chunk ref "${chRef}" on chunk "${canonicalId}".`);
      } else if (child.p !== chunk.r) {
        errors.push(
          `Asymmetric parent/child ref: "${chunk.r}" -> child "${chRef}" has p="${child.p ?? 'undefined'}".`,
        );
      }
    }
  }

  for (const fRef of Object.keys(envelope.files)) {
    if (!referencedFileRefs.has(fRef)) {
      errors.push(`Unused file ref "${fRef}" in files table.`);
    }
  }

  if (options?.snapshot) {
    const expectedFp = computeSnapshotFingerprint(options.snapshot);
    const actualGraphFp = envelope.retrieval.graphFp ?? receipt?.graphFingerprint;
    if (actualGraphFp === undefined) {
      errors.push('Envelope/receipt is missing graphFp for snapshot verification.');
    } else if (actualGraphFp !== expectedFp) {
      errors.push('Envelope/receipt graphFp does not match provided snapshot.');
    }
    if (!isCompact && envelope.retrieval.graphFp === undefined) {
      errors.push('Full envelope is missing retrieval.graphFp.');
    }
  }
  if (options?.bm25Index) {
    const actualCorpusFp = envelope.retrieval.corpusFp ?? receipt?.corpusFingerprint;
    if (actualCorpusFp === undefined) {
      errors.push('Envelope/receipt is missing corpusFp for bm25Index verification.');
    } else if (actualCorpusFp !== options.bm25Index.corpusFingerprint) {
      errors.push('Envelope/receipt corpusFp does not match provided bm25Index.');
    }
    if (!isCompact && envelope.retrieval.corpusFp === undefined) {
      errors.push('Full envelope is missing retrieval.corpusFp.');
    }
  }
  if (options?.graphChunkIndex) {
    for (const chunk of envelope.chunks) {
      const canonicalId = reconstructHybridChunkId(envelope, chunk);
      const orig = options.graphChunkIndex.chunkById.get(canonicalId);
      if (!orig) {
        errors.push(`Retained chunk "${canonicalId}" not found in provided graphChunkIndex.`);
      } else {
        const expectedHash = chunk.hash ?? sha256Hex(chunk.text);
        if (orig.contentHash !== expectedHash) {
          errors.push(`Retained chunk "${canonicalId}" hash differs from provided graphChunkIndex.`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
