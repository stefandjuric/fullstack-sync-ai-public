import type {
  SourceChunk,
  SourceChunkCompleteness,
  SourceChunkIssue,
  SourceChunkKind,
  SourceChunkSpan,
} from '@fssync/core';

export const BM25_INDEX_VERSION = '1.1.0' as const;
export const BM25_CONTEXT_VERSION = '0.1.0-experimental' as const;

export const DEFAULT_BM25_K1 = 1.2;
export const DEFAULT_BM25_B = 0.75;

export type Bm25IndexedField = 'text' | 'symbolName' | 'enclosingSymbol' | 'file' | 'kind';

export interface Bm25FieldWeights {
  text: number;
  symbolName: number;
  enclosingSymbol: number;
  file: number;
  kind: number;
}

export const DEFAULT_BM25_FIELD_WEIGHTS: Readonly<Bm25FieldWeights> = {
  text: 1.0,
  symbolName: 2.0,
  enclosingSymbol: 1.5,
  file: 1.25,
  kind: 0.75,
};

export interface Bm25IndexOptions {
  /** Term-frequency saturation parameter (default 1.2; must be >= 0). */
  k1?: number;
  /** Document length normalization parameter (default 0.75; must be in [0, 1]). */
  b?: number;
  /** Field weights for BM25F-style linear TF & length combination. */
  fieldWeights?: Partial<Bm25FieldWeights>;
  /**
   * Optional current file SHA-256 hashes keyed by project-relative POSIX path.
   * When supplied, any chunk whose `sourceFileHash` is missing or differs from
   * `expectedFileHashes[chunk.file]` is rejected as stale and never indexed.
   */
  expectedFileHashes?: Readonly<Record<string, string>>;
  /**
   * Optional source materialization issues (e.g. rejected/stale/unavailable files)
   * recorded alongside the index so rejected files are never indexed.
   */
  sourceIssues?: readonly SourceChunkIssue[];
}

export type Bm25SkippedChunkReason =
  | 'invalid-schema-version'
  | 'missing-untrusted-marker'
  | 'content-hash-mismatch'
  | 'stale-file-hash'
  | 'rejected-source-file'
  | 'duplicate-chunk-id';

export interface Bm25SkippedChunkDiagnostic {
  chunkId: string;
  file: string;
  reason: Bm25SkippedChunkReason;
  detail: string;
}

export interface Bm25Posting {
  readonly docIndex: number;
  readonly chunkId: string;
  /** Effective weighted term frequency across indexed fields. */
  readonly tf: number;
  /** Sorted fields in which this term appeared for this document. */
  readonly fields: readonly Bm25IndexedField[];
}

export interface Bm25IndexedDocument {
  readonly docIndex: number;
  readonly chunkId: string;
  readonly chunk: SourceChunk;
  /** Effective weighted document length (sum of fieldWeight * rawTokenCount). */
  readonly length: number;
  /** Raw unweighted token count in `text` field. */
  readonly rawTextTokens: number;
}

export interface Bm25IndexStats {
  readonly documentCount: number;
  readonly uniqueTermCount: number;
  readonly totalPostings: number;
  readonly averageDocumentLength: number;
  readonly totalDocumentLength: number;
  readonly estimatedMemoryBytes: number;
}

export interface Bm25Index {
  readonly version: typeof BM25_INDEX_VERSION;
  readonly k1: number;
  readonly b: number;
  readonly fieldWeights: Readonly<Bm25FieldWeights>;
  /** Deterministic SHA-256 fingerprint over all indexed `(chunkId, contentHash, sourceFileHash)`. */
  readonly corpusFingerprint: string;
  /**
   * File SHA-256 hashes bound to this index for lexical-index freshness checks.
   * Includes hashes of files that contributed accepted documents, and — when
   * `expectedFileHashes` was supplied at build — inventory files that produced
   * zero accepted chunks. Zero-chunk inventory entries prevent false "added"
   * positives; they do **not** claim project/graph freshness by themselves.
   */
  readonly fileHashes: ReadonlyMap<string, string>;
  readonly documents: readonly Bm25IndexedDocument[];
  readonly documentByChunkId: ReadonlyMap<string, Bm25IndexedDocument>;
  /** Inverted index: normalized term -> sorted postings list. */
  readonly postings: ReadonlyMap<string, readonly Bm25Posting[]>;
  /** Document frequency per normalized term. */
  readonly documentFrequencies: ReadonlyMap<string, number>;
  readonly stats: Bm25IndexStats;
  readonly diagnostics: {
    readonly skippedChunks: readonly Bm25SkippedChunkDiagnostic[];
    readonly duplicateChunkIds: readonly string[];
    readonly sourceIssues: readonly SourceChunkIssue[];
  };
}

export interface Bm25SearchFilters {
  /** Restrict candidates to chunks in these exact project-relative file paths. */
  files?: readonly string[];
  /** Restrict candidates to these AST chunk kinds. */
  kinds?: readonly SourceChunkKind[];
  /** Restrict candidates whose `symbolName` or `enclosingSymbol` matches any listed symbol. */
  symbols?: readonly string[];
  /**
   * Optional explicit candidate chunk ID allowlist (e.g. graph-derived candidates).
   * Filters the candidate set only; does NOT alter or fuse BM25 scores.
   */
  allowedChunkIds?: ReadonlySet<string> | readonly string[];
}

export interface Bm25SearchOptions {
  /** Maximum ranked results to return (default 20). */
  topK?: number;
  /** Minimum score threshold (default 0; results strictly > minScore are returned). */
  minScore?: number;
  /** Optional override for k1 at query time (defaults to index.k1). */
  k1?: number;
  /** Optional override for b at query time (defaults to index.b). */
  b?: number;
  /** Optional deterministic candidate filters. */
  filters?: Bm25SearchFilters;
}

export interface Bm25TermMatchProvenance {
  readonly term: string;
  readonly idf: number;
  readonly tf: number;
  readonly queryWeight: number;
  readonly contribution: number;
  readonly matchedFields: readonly Bm25IndexedField[];
}

export interface Bm25SearchHit {
  readonly rank: number;
  readonly chunkId: string;
  readonly score: number;
  readonly matchedTerms: readonly Bm25TermMatchProvenance[];
  readonly file: string;
  readonly kind: SourceChunkKind;
  readonly symbolName: string | null;
  readonly enclosingSymbol: string | null;
  readonly span: SourceChunkSpan;
  readonly completeness: SourceChunkCompleteness;
  readonly redacted: boolean;
  readonly contentHash: string;
  readonly sourceFileHash: string | null;
  readonly untrustedSourceData: true;
  readonly chunk: SourceChunk;
}

export interface Bm25SearchResult {
  readonly query: string;
  readonly queryTerms: readonly { readonly term: string; readonly weight: number }[];
  readonly k1: number;
  readonly b: number;
  readonly totalMatches: number;
  readonly filteredCandidates: number;
  readonly hits: readonly Bm25SearchHit[];
}

export interface Bm25StalenessReport {
  readonly stale: boolean;
  readonly changedFiles: readonly string[];
  readonly removedFiles: readonly string[];
  readonly addedFiles: readonly string[];
  /**
   * True when the caller supplied an expected corpus fingerprint that differs
   * from `index.corpusFingerprint`. Corpus identity is independent of per-file
   * hash drift (e.g. extraction/config changes with identical file bytes).
   */
  readonly corpusFingerprintMismatch: boolean;
}

export interface Bm25StalenessOptions {
  /** Optional expected corpus fingerprint; mismatch forces `stale: true`. */
  readonly expectedCorpusFingerprint?: string;
}

export interface Bm25ContextChunkEntry {
  readonly id: string;
  readonly f: string;
  readonly kind: SourceChunkKind;
  readonly sym: string | null;
  readonly enc: string | null;
  /** Exact 1-based inclusive `[startLine, startColumn, endLine, endColumn]`. */
  readonly span: readonly [number, number, number, number];
  readonly st: SourceChunkCompleteness;
  readonly red?: true;
  readonly hash: string;
  readonly score: number;
  readonly matched: readonly string[];
  readonly fields: readonly Bm25IndexedField[];
  readonly untrusted: true;
  readonly text: string;
}

export interface Bm25ContextEnvelope {
  readonly version: typeof BM25_CONTEXT_VERSION;
  readonly query: {
    readonly raw: string;
    readonly terms: readonly string[];
    readonly filtersApplied: boolean;
  };
  readonly scoring: {
    readonly algorithm: 'bm25';
    readonly k1: number;
    readonly b: number;
    readonly fieldWeights: Readonly<Bm25FieldWeights>;
    readonly tieBreakingPolicy: string;
  };
  readonly files: Readonly<Record<string, string>>;
  readonly chunks: readonly Bm25ContextChunkEntry[];
  readonly retrieval: {
    readonly totalMatches: number;
    readonly retainedChunks: number;
    readonly omittedByBudget: number;
    readonly omittedByOverlap: number;
    readonly budgetTruncated: boolean;
    readonly characterBudget: number;
    readonly serializedCharacters: number;
    readonly utf8Bytes: number;
    readonly corpusFingerprint: string;
  };
  readonly indexDiagnostics: {
    readonly skippedChunks: number;
    readonly duplicateChunkIds: number;
    readonly sourceIssues: readonly SourceChunkIssue[];
  };
  readonly limitations: readonly string[];
}

export interface AssembleBm25ContextOptions extends Bm25SearchOptions {
  /** Hard serialized character and UTF-8 byte budget (default 16000). */
  characterBudget?: number;
  /** Hard upper safety cap on serialized size (default 262144). */
  maxSerializedChars?: number;
}
