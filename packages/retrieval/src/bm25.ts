import { createHash } from 'node:crypto';
import {
  SOURCE_CHUNK_SCHEMA_VERSION,
  type SourceChunk,
  type SourceChunkIssue,
} from '@fssync/core';
import { tokenizeQuery, tokenizeText } from './tokenize.js';
import {
  BM25_INDEX_VERSION,
  DEFAULT_BM25_B,
  DEFAULT_BM25_FIELD_WEIGHTS,
  DEFAULT_BM25_K1,
  type Bm25FieldWeights,
  type Bm25Index,
  type Bm25IndexOptions,
  type Bm25IndexedDocument,
  type Bm25IndexedField,
  type Bm25Posting,
  type Bm25SearchFilters,
  type Bm25SearchHit,
  type Bm25SearchOptions,
  type Bm25SearchResult,
  type Bm25SkippedChunkDiagnostic,
  type Bm25StalenessOptions,
  type Bm25StalenessReport,
  type Bm25TermMatchProvenance,
} from './types.js';

export const BM25_TIE_BREAKING_POLICY =
  'score desc -> matchedTerms.length desc -> file asc -> span.startLine asc -> span.startColumn asc -> chunkId asc';

const FIELD_ORDER: readonly Bm25IndexedField[] = [
  'symbolName',
  'enclosingSymbol',
  'file',
  'kind',
  'text',
];

function validateBm25Params(k1: number, b: number): void {
  if (!Number.isFinite(k1) || k1 < 0) {
    throw new Error(`Invalid BM25 k1 parameter: expected finite number >= 0, received ${String(k1)}.`);
  }
  if (!Number.isFinite(b) || b < 0 || b > 1) {
    throw new Error(`Invalid BM25 b parameter: expected finite number in [0, 1], received ${String(b)}.`);
  }
}

function resolveFieldWeights(partial?: Partial<Bm25FieldWeights>): Bm25FieldWeights {
  const weights: Bm25FieldWeights = {
    text: partial?.text ?? DEFAULT_BM25_FIELD_WEIGHTS.text,
    symbolName: partial?.symbolName ?? DEFAULT_BM25_FIELD_WEIGHTS.symbolName,
    enclosingSymbol: partial?.enclosingSymbol ?? DEFAULT_BM25_FIELD_WEIGHTS.enclosingSymbol,
    file: partial?.file ?? DEFAULT_BM25_FIELD_WEIGHTS.file,
    kind: partial?.kind ?? DEFAULT_BM25_FIELD_WEIGHTS.kind,
  };
  for (const field of FIELD_ORDER) {
    const w = weights[field];
    if (!Number.isFinite(w) || w < 0) {
      throw new Error(`Invalid BM25 field weight for "${field}": expected finite number >= 0, received ${String(w)}.`);
    }
  }
  return weights;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Standard Robertson–Sparck Jones non-negative BM25 IDF:
 * `ln((N - df + 0.5) / (df + 0.5) + 1)`.
 */
export function computeBm25Idf(documentCount: number, documentFrequency: number): number {
  if (documentCount <= 0 || documentFrequency <= 0) return 0;
  return Math.log((documentCount - documentFrequency + 0.5) / (documentFrequency + 0.5) + 1);
}

/**
 * Builds an immutable, deterministic BM25 inverted index over safety-verified `SourceChunk`s.
 *
 * Safety invariants:
 * - Never reads source files from disk.
 * - Verifies `schemaVersion`, `untrustedSourceData === true`, and `sha256(text) === contentHash`.
 * - Refuses chunks from rejected files (`sourceIssues`) or stale file hashes (`expectedFileHashes`).
 * - Deduplicates duplicate `chunk.id` entries deterministically and records them in `diagnostics`.
 */
export function buildBm25Index(
  chunks: readonly SourceChunk[],
  options?: Bm25IndexOptions,
): Bm25Index {
  const k1 = options?.k1 ?? DEFAULT_BM25_K1;
  const b = options?.b ?? DEFAULT_BM25_B;
  validateBm25Params(k1, b);
  const fieldWeights = resolveFieldWeights(options?.fieldWeights);

  const sourceIssues: SourceChunkIssue[] = [...(options?.sourceIssues ?? [])].sort(
    (a, bIssue) =>
      a.file.localeCompare(bIssue.file) ||
      a.status.localeCompare(bIssue.status) ||
      a.reason.localeCompare(bIssue.reason),
  );
  const rejectedFiles = new Set(sourceIssues.map((issue) => issue.file));
  const expectedFileHashes = options?.expectedFileHashes;

  // Sort deterministically by `(id, contentHash)` before validation/deduplication so
  // index contents, doc indices, and corpus fingerprint are invariant to input order.
  const orderedInput = [...chunks].sort(
    (a, bChunk) =>
      a.id.localeCompare(bChunk.id) ||
      a.contentHash.localeCompare(bChunk.contentHash) ||
      a.file.localeCompare(bChunk.file),
  );

  const skippedChunks: Bm25SkippedChunkDiagnostic[] = [];
  const duplicateChunkIds: string[] = [];
  const seenIds = new Set<string>();
  const acceptedChunks: SourceChunk[] = [];

  for (const chunk of orderedInput) {
    if (chunk.schemaVersion !== SOURCE_CHUNK_SCHEMA_VERSION) {
      skippedChunks.push({
        chunkId: chunk.id,
        file: chunk.file,
        reason: 'invalid-schema-version',
        detail: `Expected SourceChunk schemaVersion "${SOURCE_CHUNK_SCHEMA_VERSION}", got "${String(chunk.schemaVersion)}".`,
      });
      continue;
    }

    if (chunk.untrustedSourceData !== true) {
      skippedChunks.push({
        chunkId: chunk.id,
        file: chunk.file,
        reason: 'missing-untrusted-marker',
        detail: 'Chunk is missing required untrustedSourceData: true safety marker.',
      });
      continue;
    }

    if (rejectedFiles.has(chunk.file)) {
      skippedChunks.push({
        chunkId: chunk.id,
        file: chunk.file,
        reason: 'rejected-source-file',
        detail: 'Chunk belongs to a file flagged in sourceIssues and is excluded from indexing.',
      });
      continue;
    }

    if (expectedFileHashes !== undefined) {
      const expected = expectedFileHashes[chunk.file];
      if (!expected || !chunk.sourceFileHash || chunk.sourceFileHash !== expected) {
        skippedChunks.push({
          chunkId: chunk.id,
          file: chunk.file,
          reason: 'stale-file-hash',
          detail: 'Chunk sourceFileHash does not match current analyzed snapshot hash.',
        });
        continue;
      }
    }

    const computedHash = sha256Hex(chunk.text);
    if (computedHash !== chunk.contentHash) {
      skippedChunks.push({
        chunkId: chunk.id,
        file: chunk.file,
        reason: 'content-hash-mismatch',
        detail: 'Chunk text SHA-256 does not match chunk.contentHash; refusing unverified text.',
      });
      continue;
    }

    if (seenIds.has(chunk.id)) {
      duplicateChunkIds.push(chunk.id);
      skippedChunks.push({
        chunkId: chunk.id,
        file: chunk.file,
        reason: 'duplicate-chunk-id',
        detail: `Duplicate chunk ID "${chunk.id}" skipped deterministically.`,
      });
      continue;
    }

    seenIds.add(chunk.id);
    acceptedChunks.push(chunk);
  }

  const documents: Bm25IndexedDocument[] = [];
  const documentByChunkId = new Map<string, Bm25IndexedDocument>();
  const postingsBuilder = new Map<string, Bm25Posting[]>();
  const fileHashes = new Map<string, string>();
  const fingerprintHash = createHash('sha256');
  let totalDocumentLength = 0;

  for (let docIndex = 0; docIndex < acceptedChunks.length; docIndex += 1) {
    const chunk = acceptedChunks[docIndex]!;
    if (chunk.sourceFileHash && !fileHashes.has(chunk.file)) {
      fileHashes.set(chunk.file, chunk.sourceFileHash);
    }
    fingerprintHash.update(`${chunk.id}\0${chunk.contentHash}\0${chunk.sourceFileHash ?? ''}\n`, 'utf8');


    const combinedTf = new Map<string, number>();
    const termFields = new Map<string, Set<Bm25IndexedField>>();
    let weightedDocLength = 0;
    let rawTextTokens = 0;

    const indexField = (field: Bm25IndexedField, value: string | null): void => {
      const weight = fieldWeights[field];
      if (weight <= 0 || !value) return;
      const tok = tokenizeText(value);
      if (field === 'text') rawTextTokens = tok.rawTokenCount;
      weightedDocLength += weight * tok.rawTokenCount;
      for (const [term, fieldTf] of tok.termFrequencies) {
        combinedTf.set(term, (combinedTf.get(term) ?? 0) + weight * fieldTf);
        let fset = termFields.get(term);
        if (!fset) {
          fset = new Set<Bm25IndexedField>();
          termFields.set(term, fset);
        }
        fset.add(field);
      }
    };

    indexField('symbolName', chunk.symbolName);
    indexField('enclosingSymbol', chunk.enclosingSymbol);
    indexField('file', chunk.file);
    indexField('kind', chunk.kind);
    indexField('text', chunk.text);

    const doc: Bm25IndexedDocument = {
      docIndex,
      chunkId: chunk.id,
      chunk,
      length: weightedDocLength,
      rawTextTokens,
    };
    documents.push(doc);
    documentByChunkId.set(chunk.id, doc);
    totalDocumentLength += weightedDocLength;

    for (const [term, tf] of combinedTf) {
      const fset = termFields.get(term);
      const fields: Bm25IndexedField[] = FIELD_ORDER.filter((f) => fset?.has(f));
      const posting: Bm25Posting = {
        docIndex,
        chunkId: chunk.id,
        tf,
        fields,
      };
      const list = postingsBuilder.get(term);
      if (list) list.push(posting);
      else postingsBuilder.set(term, [posting]);
    }
  }

  // Canonicalize postings map in sorted term order so iteration order is deterministic.
  const sortedTerms = [...postingsBuilder.keys()].sort((a, bTerm) => a.localeCompare(bTerm));
  const postings = new Map<string, readonly Bm25Posting[]>();
  const documentFrequencies = new Map<string, number>();
  let totalPostings = 0;

  for (const term of sortedTerms) {
    const list = postingsBuilder.get(term)!;
    postings.set(term, list);
    documentFrequencies.set(term, list.length);
    totalPostings += list.length;
  }

  // Bind expected inventory hashes (including zero-chunk files) into the freshness
  // set. Without this, snapshot files that produce no accepted SourceChunks appear
  // as false-positive "addedFiles" on every isBm25IndexStale check.
  // Fail closed: files with integrity/schema skips are NOT recorded here, so they
  // still surface as added/changed until a clean rebuild accepts them.
  if (expectedFileHashes) {
    const integrityBlockedFiles = new Set<string>();
    for (const skipped of skippedChunks) {
      if (
        skipped.reason === 'content-hash-mismatch' ||
        skipped.reason === 'invalid-schema-version' ||
        skipped.reason === 'missing-untrusted-marker' ||
        skipped.reason === 'stale-file-hash'
      ) {
        integrityBlockedFiles.add(skipped.file);
      }
    }
    const inventoryFiles = Object.keys(expectedFileHashes).sort((a, b) => a.localeCompare(b));
    for (const file of inventoryFiles) {
      if (fileHashes.has(file)) continue;
      if (rejectedFiles.has(file)) continue;
      if (integrityBlockedFiles.has(file)) continue;
      const hash = expectedFileHashes[file];
      if (typeof hash === 'string' && hash.length > 0) {
        fileHashes.set(file, hash);
      }
    }
  }

  const documentCount = documents.length;
  const averageDocumentLength = documentCount > 0 ? totalDocumentLength / documentCount : 0;
  const estimatedMemoryBytes = estimateBm25IndexMemoryBytes({
    documents,
    postings,
    fileHashes,
  });

  return {
    version: BM25_INDEX_VERSION,
    k1,
    b,
    fieldWeights,
    corpusFingerprint: fingerprintHash.digest('hex'),
    fileHashes,
    documents,
    documentByChunkId,
    postings,
    documentFrequencies,
    stats: {
      documentCount,
      uniqueTermCount: sortedTerms.length,
      totalPostings,
      averageDocumentLength,
      totalDocumentLength,
      estimatedMemoryBytes,
    },
    diagnostics: {
      skippedChunks,
      duplicateChunkIds: [...new Set(duplicateChunkIds)].sort((a, bId) => a.localeCompare(bId)),
      sourceIssues,
    },
  };
}

/**
 * Deterministic in-memory byte estimate for the inverted index, document table, and chunk text.
 * Intended for capacity planning and offline benchmark comparison (not exact V8 heap RSS).
 */
export function estimateBm25IndexMemoryBytes(parts: {
  documents: readonly Bm25IndexedDocument[];
  postings: ReadonlyMap<string, readonly Bm25Posting[]>;
  fileHashes: ReadonlyMap<string, string>;
}): number {
  let bytes = 0;

  // Document records + retained SourceChunk text/metadata (UTF-16 JS string footprint ~2B/char + object overhead).
  for (const doc of parts.documents) {
    bytes += 128; // object headers & numeric fields
    bytes += doc.chunk.id.length * 2;
    bytes += doc.chunk.file.length * 2;
    bytes += doc.chunk.text.length * 2;
    bytes += doc.chunk.contentHash.length * 2;
    bytes += (doc.chunk.symbolName?.length ?? 0) * 2;
    bytes += (doc.chunk.enclosingSymbol?.length ?? 0) * 2;
    bytes += doc.chunk.graphNodeIds.reduce((sum, id) => sum + id.length * 2 + 16, 0);
  }

  // Inverted index dictionary + postings arrays.
  for (const [term, list] of parts.postings) {
    bytes += 64 + term.length * 2;
    bytes += list.length * 72; // docIndex, chunkId ref, tf number, fields small array
  }

  // File hash table.
  for (const [file, hash] of parts.fileHashes) {
    bytes += 48 + (file.length + hash.length) * 2;
  }

  return bytes;
}

/**
 * Checks whether a `Bm25Index` has become stale relative to a new snapshot's `fileHashes`.
 *
 * This answers **lexical-index freshness** only: whether the BM25 corpus bound at
 * build time still matches the provided file-hash map (and optional corpus
 * fingerprint). It does **not** prove graph/provider/project snapshot currency.
 * Callers should rebuild the index whenever `report.stale === true`.
 *
 * Unknown or unverifiable freshness fails closed (`stale: true`).
 */
export function isBm25IndexStale(
  index: Bm25Index,
  currentFileHashes: Readonly<Record<string, string>>,
  options?: Bm25StalenessOptions,
): Bm25StalenessReport {
  const changedFiles: string[] = [];
  const removedFiles: string[] = [];
  const addedFiles: string[] = [];

  if (!index.fileHashes || typeof index.fileHashes.entries !== 'function') {
    return {
      stale: true,
      changedFiles: [],
      removedFiles: [],
      addedFiles: Object.keys(currentFileHashes).sort((a, b) => a.localeCompare(b)),
      corpusFingerprintMismatch: true,
    };
  }

  for (const [file, indexedHash] of index.fileHashes) {
    if (typeof file !== 'string' || typeof indexedHash !== 'string' || indexedHash.length === 0) {
      return {
        stale: true,
        changedFiles: [],
        removedFiles: [],
        addedFiles: Object.keys(currentFileHashes).sort((a, b) => a.localeCompare(b)),
        corpusFingerprintMismatch: Boolean(
          options?.expectedCorpusFingerprint &&
            options.expectedCorpusFingerprint !== index.corpusFingerprint,
        ),
      };
    }
    const currentHash = currentFileHashes[file];
    if (currentHash === undefined) {
      removedFiles.push(file);
    } else if (currentHash !== indexedHash) {
      changedFiles.push(file);
    }
  }

  for (const file of Object.keys(currentFileHashes)) {
    if (!index.fileHashes.has(file)) {
      addedFiles.push(file);
    }
  }

  changedFiles.sort((a, b) => a.localeCompare(b));
  removedFiles.sort((a, b) => a.localeCompare(b));
  addedFiles.sort((a, b) => a.localeCompare(b));

  const corpusFingerprintMismatch = Boolean(
    options?.expectedCorpusFingerprint &&
      options.expectedCorpusFingerprint !== index.corpusFingerprint,
  );

  return {
    stale:
      changedFiles.length > 0 ||
      removedFiles.length > 0 ||
      addedFiles.length > 0 ||
      corpusFingerprintMismatch,
    changedFiles,
    removedFiles,
    addedFiles,
    corpusFingerprintMismatch,
  };
}

function buildFilterMatcher(
  index: Bm25Index,
  filters?: Bm25SearchFilters,
): { predicate: ((doc: Bm25IndexedDocument) => boolean) | null; filteredCount: number } {
  if (!filters) {
    return { predicate: null, filteredCount: index.stats.documentCount };
  }

  const fileSet = filters.files ? new Set(filters.files) : null;
  const kindSet = filters.kinds ? new Set(filters.kinds) : null;
  const symbolSet = filters.symbols ? new Set(filters.symbols) : null;
  const allowedSet = filters.allowedChunkIds
    ? filters.allowedChunkIds instanceof Set
      ? filters.allowedChunkIds
      : new Set(filters.allowedChunkIds)
    : null;

  if (!fileSet && !kindSet && !symbolSet && !allowedSet) {
    return { predicate: null, filteredCount: index.stats.documentCount };
  }

  const predicate = (doc: Bm25IndexedDocument): boolean => {
    const chunk = doc.chunk;
    if (allowedSet && !allowedSet.has(chunk.id)) return false;
    if (fileSet && !fileSet.has(chunk.file)) return false;
    if (kindSet && !kindSet.has(chunk.kind)) return false;
    if (symbolSet) {
      const symMatch = chunk.symbolName !== null && symbolSet.has(chunk.symbolName);
      const encMatch = chunk.enclosingSymbol !== null && symbolSet.has(chunk.enclosingSymbol);
      if (!symMatch && !encMatch) return false;
    }
    return true;
  };

  let filteredCount = 0;
  for (const doc of index.documents) {
    if (predicate(doc)) filteredCount += 1;
  }
  return { predicate, filteredCount };
}

/**
 * Queries a `Bm25Index` with a free-text natural-language or code query.
 * Pure lexical BM25 scoring with deterministic top-K ranking, canonical tie-breaking,
 * and full per-term score provenance. Does NOT fuse graph scores.
 */
export function searchBm25Index(
  index: Bm25Index,
  query: string,
  options?: Bm25SearchOptions,
): Bm25SearchResult {
  const k1 = options?.k1 ?? index.k1;
  const b = options?.b ?? index.b;
  validateBm25Params(k1, b);
  const topK = options?.topK ?? 20;
  const minScore = options?.minScore ?? 0;

  const queryTerms = tokenizeQuery(query);
  const { predicate, filteredCount } = buildFilterMatcher(index, options?.filters);

  if (queryTerms.length === 0 || index.stats.documentCount === 0 || topK <= 0 || filteredCount === 0) {
    return {
      query,
      queryTerms,
      k1,
      b,
      totalMatches: 0,
      filteredCandidates: filteredCount,
      hits: [],
    };
  }

  const N = index.stats.documentCount;
  const avgdl = index.stats.averageDocumentLength > 0 ? index.stats.averageDocumentLength : 1;

  // Accumulate exact scores & per-term provenance over deterministically sorted query terms.
  const scoresByDoc = new Map<number, number>();
  const matchesByDoc = new Map<number, Bm25TermMatchProvenance[]>();

  for (const qTerm of queryTerms) {
    const postingList = index.postings.get(qTerm.term);
    if (!postingList || postingList.length === 0) continue;

    const df = index.documentFrequencies.get(qTerm.term) ?? postingList.length;
    const idf = computeBm25Idf(N, df);
    if (idf <= 0) continue;

    for (const posting of postingList) {
      const doc = index.documents[posting.docIndex]!;
      if (predicate && !predicate(doc)) continue;

      const norm = 1 - b + b * (doc.length / avgdl);
      const denom = posting.tf + k1 * norm;
      const rawTermScore = denom > 0 ? idf * ((posting.tf * (k1 + 1)) / denom) : 0;
      const contribution = qTerm.weight * rawTermScore;
      if (contribution <= 0) continue;

      scoresByDoc.set(posting.docIndex, (scoresByDoc.get(posting.docIndex) ?? 0) + contribution);
      const prov: Bm25TermMatchProvenance = {
        term: qTerm.term,
        idf,
        tf: posting.tf,
        queryWeight: qTerm.weight,
        contribution,
        matchedFields: posting.fields,
      };
      const existing = matchesByDoc.get(posting.docIndex);
      if (existing) existing.push(prov);
      else matchesByDoc.set(posting.docIndex, [prov]);
    }
  }

  interface RawCandidate {
    doc: Bm25IndexedDocument;
    score: number;
    matchedTerms: Bm25TermMatchProvenance[];
  }

  const candidates: RawCandidate[] = [];
  for (const [docIndex, score] of scoresByDoc) {
    if (score <= minScore) continue;
    const doc = index.documents[docIndex]!;
    const matchedTerms = matchesByDoc.get(docIndex) ?? [];
    matchedTerms.sort(
      (a, bTerm) =>
        bTerm.contribution - a.contribution || a.term.localeCompare(bTerm.term),
    );
    candidates.push({ doc, score, matchedTerms });
  }

  // Canonical deterministic tie-breaking:
  // score desc -> matchedTerms.length desc -> file asc -> startLine asc -> startColumn asc -> chunkId asc
  candidates.sort(
    (a, bCand) =>
      bCand.score - a.score ||
      bCand.matchedTerms.length - a.matchedTerms.length ||
      a.doc.chunk.file.localeCompare(bCand.doc.chunk.file) ||
      a.doc.chunk.span.startLine - bCand.doc.chunk.span.startLine ||
      a.doc.chunk.span.startColumn - bCand.doc.chunk.span.startColumn ||
      a.doc.chunkId.localeCompare(bCand.doc.chunkId),
  );

  const limited = candidates.slice(0, topK);
  const hits: Bm25SearchHit[] = limited.map((cand, idx) => ({
    rank: idx + 1,
    chunkId: cand.doc.chunkId,
    score: cand.score,
    matchedTerms: cand.matchedTerms,
    file: cand.doc.chunk.file,
    kind: cand.doc.chunk.kind,
    symbolName: cand.doc.chunk.symbolName,
    enclosingSymbol: cand.doc.chunk.enclosingSymbol,
    span: cand.doc.chunk.span,
    completeness: cand.doc.chunk.completeness,
    redacted: cand.doc.chunk.redacted,
    contentHash: cand.doc.chunk.contentHash,
    sourceFileHash: cand.doc.chunk.sourceFileHash,
    untrustedSourceData: cand.doc.chunk.untrustedSourceData,
    chunk: cand.doc.chunk,
  }));

  return {
    query,
    queryTerms,
    k1,
    b,
    totalMatches: candidates.length,
    filteredCandidates: filteredCount,
    hits,
  };
}
