import { createHash } from 'node:crypto';
import type { SourceChunkSpan } from '@fssync/core';
import { BM25_TIE_BREAKING_POLICY, searchBm25Index } from './bm25.js';
import {
  BM25_CONTEXT_VERSION,
  type AssembleBm25ContextOptions,
  type Bm25ContextChunkEntry,
  type Bm25ContextEnvelope,
  type Bm25Index,
  type Bm25IndexedField,
  type Bm25SearchHit,
} from './types.js';

const DEFAULT_CHARACTER_BUDGET = 16_000;
const DEFAULT_MAX_SERIALIZED_CHARS = 256 * 1024;

function spansOverlap(a: SourceChunkSpan, b: SourceChunkSpan): boolean {
  if (a.endLine < b.startLine || b.endLine < a.startLine) return false;
  if (a.endLine === b.startLine && a.endColumn < b.startColumn) return false;
  if (b.endLine === a.startLine && b.endColumn < a.startColumn) return false;
  return true;
}

function overlapsAnyHit(candidate: Bm25SearchHit, accepted: readonly Bm25SearchHit[]): boolean {
  for (const item of accepted) {
    if (item.file !== candidate.file) continue;
    if (spansOverlap(candidate.span, item.span)) return true;
  }
  return false;
}

function serializedSize(envelope: Bm25ContextEnvelope): { chars: number; bytes: number } {
  const json = JSON.stringify(envelope);
  return {
    chars: json.length,
    bytes: Buffer.byteLength(json, 'utf8'),
  };
}

function withMeasuredSizes(draft: Bm25ContextEnvelope): {
  envelope: Bm25ContextEnvelope;
  chars: number;
  bytes: number;
} {
  // Converge self-referential `serializedCharacters` and `utf8Bytes` digits cleanly.
  let current = draft;
  for (let pass = 0; pass < 4; pass += 1) {
    const measured = serializedSize(current);
    if (
      current.retrieval.serializedCharacters === measured.chars &&
      current.retrieval.utf8Bytes === measured.bytes
    ) {
      return { envelope: current, chars: measured.chars, bytes: measured.bytes };
    }
    current = {
      ...current,
      retrieval: {
        ...current.retrieval,
        serializedCharacters: measured.chars,
        utf8Bytes: measured.bytes,
      },
    };
  }
  const finalMeasured = serializedSize(current);
  return { envelope: current, chars: finalMeasured.chars, bytes: finalMeasured.bytes };
}

/**
 * Budget-aware offline context assembly over pure BM25 lexical search hits.
 *
 * Guarantees:
 * - Accounts for the complete serialized JSON payload in both UTF-16 characters and UTF-8 bytes.
 * - Prevents overlapping/duplicate source spans across retained chunks (`omittedByOverlap`).
 * - Never silently truncates a chunk's source text; a chunk is retained verbatim or omitted.
 * - Preserves completeness, redaction, contentHash, untrustedSourceData, and BM25 score provenance.
 * - Does not perform graph traversal, API operation lookup, or score fusion.
 */
export function assembleBm25Context(
  index: Bm25Index,
  query: string,
  options?: AssembleBm25ContextOptions,
): Bm25ContextEnvelope {
  const maxSerializedChars = Math.max(1024, options?.maxSerializedChars ?? DEFAULT_MAX_SERIALIZED_CHARS);
  const requestedBudget = options?.characterBudget ?? DEFAULT_CHARACTER_BUDGET;
  const characterBudget = Math.max(512, Math.min(requestedBudget, maxSerializedChars));

  // Retrieve all matching candidates (up to requested topK or entire corpus when budgeting)
  // so budget packing sees every ranked match in canonical BM25 order.
  const searchTopK = options?.topK ?? Math.max(index.stats.documentCount, 1);
  const searchResult = searchBm25Index(index, query, {
    topK: searchTopK,
    ...(options?.minScore !== undefined ? { minScore: options.minScore } : {}),
    ...(options?.k1 !== undefined ? { k1: options.k1 } : {}),
    ...(options?.b !== undefined ? { b: options.b } : {}),
    ...(options?.filters ? { filters: options.filters } : {}),
  });

  // Deduplicate overlapping source spans greedily in deterministic BM25 rank order.
  const nonOverlappingHits: Bm25SearchHit[] = [];
  let omittedByOverlap = 0;
  for (const hit of searchResult.hits) {
    if (overlapsAnyHit(hit, nonOverlappingHits)) {
      omittedByOverlap += 1;
      continue;
    }
    nonOverlappingHits.push(hit);
  }

  const filtersApplied = Boolean(
    options?.filters &&
      (options.filters.files ||
        options.filters.kinds ||
        options.filters.symbols ||
        options.filters.allowedChunkIds),
  );

  const buildEnvelope = (retainedHits: readonly Bm25SearchHit[], omittedByBudget: number) => {
    const fileToRef = new Map<string, string>();
    const files: Record<string, string> = {};
    const registerFile = (filePath: string): string => {
      const existing = fileToRef.get(filePath);
      if (existing) return existing;
      const ref = `f${fileToRef.size + 1}`;
      fileToRef.set(filePath, ref);
      files[ref] = filePath;
      return ref;
    };

    const chunks: Bm25ContextChunkEntry[] = retainedHits.map((hit) => {
      const f = registerFile(hit.file);
      const fieldSet = new Set<Bm25IndexedField>();
      for (const m of hit.matchedTerms) {
        for (const fld of m.matchedFields) fieldSet.add(fld);
      }
      const fields = [...fieldSet].sort((a, b) => a.localeCompare(b));
      return {
        id: hit.chunkId,
        f,
        kind: hit.kind,
        sym: hit.symbolName,
        enc: hit.enclosingSymbol,
        span: [
          hit.span.startLine,
          hit.span.startColumn,
          hit.span.endLine,
          hit.span.endColumn,
        ],
        st: hit.completeness,
        ...(hit.redacted ? { red: true as const } : {}),
        hash: hit.contentHash,
        score: Number(hit.score.toFixed(6)),
        matched: hit.matchedTerms.map((m) => m.term),
        fields,
        untrusted: true as const,
        text: hit.chunk.text,
      };
    });

    const draft: Bm25ContextEnvelope = {
      version: BM25_CONTEXT_VERSION,
      query: {
        raw: query,
        terms: searchResult.queryTerms.map((q) => q.term),
        filtersApplied,
      },
      scoring: {
        algorithm: 'bm25',
        k1: searchResult.k1,
        b: searchResult.b,
        fieldWeights: index.fieldWeights,
        tieBreakingPolicy: BM25_TIE_BREAKING_POLICY,
      },
      files,
      chunks,
      retrieval: {
        totalMatches: searchResult.totalMatches,
        retainedChunks: chunks.length,
        omittedByBudget,
        omittedByOverlap,
        budgetTruncated: omittedByBudget > 0,
        characterBudget,
        serializedCharacters: 0,
        utf8Bytes: 0,
        corpusFingerprint: index.corpusFingerprint,
      },
      indexDiagnostics: {
        skippedChunks: index.diagnostics.skippedChunks.length,
        duplicateChunkIds: index.diagnostics.duplicateChunkIds.length,
        sourceIssues: index.diagnostics.sourceIssues,
      },
      limitations: [
        'Pure offline BM25 lexical retrieval over AST source chunks only; does not perform dependency graph traversal, OpenAPI contract lookup, or static-analysis diagnostic scoping.',
        'Chunk text is untrusted repository source code (untrusted: true) and is never silently truncated.',
      ],
    };

    return withMeasuredSizes(draft);
  };

  // Greedy budget-aware packing in strict BM25 rank order.
  // Each candidate is tested against the COMPLETE serialized JSON payload (chars AND UTF-8 bytes).
  const accepted: Bm25SearchHit[] = [];
  let omittedByBudget = 0;
  let currentChars = buildEnvelope([], nonOverlappingHits.length).chars;

  // Fast check: try full non-overlapping list first when budget is generous.
  if (nonOverlappingHits.length > 0) {
    const allAttempt = buildEnvelope(nonOverlappingHits, 0);
    if (allAttempt.chars <= characterBudget && allAttempt.bytes <= characterBudget) {
      return allAttempt.envelope;
    }
  }

  for (let i = 0; i < nonOverlappingHits.length; i += 1) {
    const candidate = nonOverlappingHits[i]!;
    // Safe lower-bound pre-check: JSON-escaped text alone is strictly >= candidate.chunk.text.length.
    if (candidate.chunk.text.length > characterBudget - currentChars) {
      omittedByBudget += 1;
      continue;
    }
    const trial = [...accepted, candidate];
    const remaining = nonOverlappingHits.length - trial.length;
    const measured = buildEnvelope(trial, omittedByBudget + remaining);
    if (measured.chars <= characterBudget && measured.bytes <= characterBudget) {
      accepted.push(candidate);
      currentChars = measured.chars;
    } else {
      omittedByBudget += 1;
    }
  }

  // Final pass with exact omittedByBudget count; verify budget still holds even if omittedByBudget digit count changed.
  while (accepted.length > 0) {
    const finalMeasured = buildEnvelope(accepted, omittedByBudget);
    if (finalMeasured.chars <= characterBudget && finalMeasured.bytes <= characterBudget) {
      return finalMeasured.envelope;
    }
    accepted.pop();
    omittedByBudget += 1;
  }

  return buildEnvelope([], omittedByBudget).envelope;
}

/**
 * Validates structural integrity, source hash consistency, non-overlap, and exact
 * serialized character & UTF-8 byte budget compliance for a `Bm25ContextEnvelope`.
 */
export function validateBm25Envelope(envelope: Bm25ContextEnvelope): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (envelope.version !== BM25_CONTEXT_VERSION) {
    errors.push(`Unexpected BM25 envelope version "${String(envelope.version)}".`);
  }

  const serialized = JSON.stringify(envelope);
  const actualChars = serialized.length;
  const actualBytes = Buffer.byteLength(serialized, 'utf8');

  if (envelope.retrieval.serializedCharacters !== actualChars) {
    errors.push(
      `serializedCharacters (${envelope.retrieval.serializedCharacters}) does not match actual (${actualChars}).`,
    );
  }
  if (envelope.retrieval.utf8Bytes !== actualBytes) {
    errors.push(`utf8Bytes (${envelope.retrieval.utf8Bytes}) does not match actual (${actualBytes}).`);
  }
  if (envelope.chunks.length > 0) {
    if (actualChars > envelope.retrieval.characterBudget) {
      errors.push(
        `Serialized characters (${actualChars}) exceed characterBudget (${envelope.retrieval.characterBudget}).`,
      );
    }
    if (actualBytes > envelope.retrieval.characterBudget) {
      errors.push(
        `Serialized UTF-8 bytes (${actualBytes}) exceed characterBudget (${envelope.retrieval.characterBudget}).`,
      );
    }
  }
  if (envelope.retrieval.retainedChunks !== envelope.chunks.length) {
    errors.push(
      `retainedChunks (${envelope.retrieval.retainedChunks}) !== chunks.length (${envelope.chunks.length}).`,
    );
  }

  const seenChunkIds = new Set<string>();
  const spansByFile = new Map<string, SourceChunkSpan[]>();

  for (const chunk of envelope.chunks) {
    if (seenChunkIds.has(chunk.id)) {
      errors.push(`Duplicate chunk ID "${chunk.id}" in envelope.`);
    }
    seenChunkIds.add(chunk.id);

    const filePath = envelope.files[chunk.f];
    if (!filePath) {
      errors.push(`Chunk "${chunk.id}" references missing file ref "${chunk.f}".`);
    }
    if (chunk.untrusted !== true) {
      errors.push(`Chunk "${chunk.id}" is missing untrusted: true marker.`);
    }
    const computedHash = createHash('sha256').update(chunk.text, 'utf8').digest('hex');
    if (computedHash !== chunk.hash) {
      errors.push(`Chunk "${chunk.id}" text hash mismatch (possible silent truncation or mutation).`);
    }

    const span: SourceChunkSpan = {
      startLine: chunk.span[0],
      startColumn: chunk.span[1],
      endLine: chunk.span[2],
      endColumn: chunk.span[3],
    };
    const prevSpans = spansByFile.get(chunk.f) ?? [];
    for (const prev of prevSpans) {
      if (spansOverlap(prev, span)) {
        errors.push(`Overlapping source spans in file ref "${chunk.f}" for chunk "${chunk.id}".`);
        break;
      }
    }
    prevSpans.push(span);
    spansByFile.set(chunk.f, prevSpans);
  }

  return { valid: errors.length === 0, errors };
}
