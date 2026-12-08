import { createHash } from 'node:crypto';
import type { SourceChunk } from '@fssync/core';
import {
  cosineSimilarity,
  EmbeddingProviderError,
  type EmbeddingModelIdentity,
  type EmbeddingProvider,
} from './embedding-provider.js';

export const EMBEDDING_INDEX_VERSION = '0.1.0-experimental' as const;

export interface EmbeddingIndexEntry {
  readonly chunkId: string;
  readonly contentHash: string;
  readonly sourceFileHash: string | null;
  readonly file: string;
  readonly vector: Float32Array;
  readonly redacted: boolean;
  readonly untrustedSourceData: true;
}

export interface EmbeddingIndexStats {
  readonly documentCount: number;
  readonly dimensions: number;
  readonly vectorBytes: number;
  readonly constructionMs: number;
  readonly skippedUnredactedSensitive: number;
  readonly skippedEmpty: number;
}

export interface EmbeddingIndex {
  readonly version: typeof EMBEDDING_INDEX_VERSION;
  readonly model: EmbeddingModelIdentity;
  /** Fingerprint of model + chunk content hashes + index version for cache invalidation. */
  readonly indexFingerprint: string;
  readonly snapshotId: string | null;
  readonly entries: readonly EmbeddingIndexEntry[];
  readonly byChunkId: ReadonlyMap<string, EmbeddingIndexEntry>;
  readonly stats: EmbeddingIndexStats;
}

export interface BuildEmbeddingIndexOptions {
  readonly provider: EmbeddingProvider;
  readonly batchSize?: number;
  readonly snapshotId?: string | null;
  /** Optional AbortSignal. */
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /**
   * When true (default), refuse to embed chunks that are not marked redacted
   * when they still contain likely secrets patterns — prefer missing over risk.
   * Chunks already processed by the scanner set `redacted: true` after redaction.
   * We only embed `chunk.text` (post-redaction body).
   */
  readonly requireRedactionMarker?: boolean;
}

export interface EmbeddingSearchHit {
  readonly rank: number;
  readonly chunkId: string;
  readonly score: number;
  readonly chunk: SourceChunk;
  readonly contentHash: string;
  readonly sourceFileHash: string | null;
  readonly redacted: boolean;
  readonly untrustedSourceData: true;
}

export interface EmbeddingSearchResult {
  readonly model: EmbeddingModelIdentity;
  readonly indexFingerprint: string;
  readonly queryEmbeddingMs: number;
  readonly searchMs: number;
  readonly hits: readonly EmbeddingSearchHit[];
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function estimateVectorBytes(count: number, dimensions: number): number {
  return count * dimensions * 4;
}

/**
 * Build an exact in-memory embedding index over safety-verified SourceChunks.
 * Embeds only `chunk.text` (already redacted by the chunk pipeline). Does not
 * persist; callers may cache under gitignored `.local/` only.
 */
export async function buildEmbeddingIndex(
  chunks: readonly SourceChunk[],
  options: BuildEmbeddingIndexOptions,
): Promise<EmbeddingIndex> {
  const provider = options.provider;
  const available = await provider.isAvailable();
  if (!available) {
    throw new EmbeddingProviderError(
      'Embedding provider is not available; refusing to build index.',
      'PROVIDER_UNAVAILABLE',
    );
  }

  const model = await provider.getModelIdentity();
  const batchSize = Math.max(1, options.batchSize ?? 32);
  const requireRedactionMarker = options.requireRedactionMarker ?? true;

  const eligible: SourceChunk[] = [];
  let skippedUnredactedSensitive = 0;
  let skippedEmpty = 0;

  for (const chunk of chunks) {
    if (!chunk.untrustedSourceData) {
      // Prefer miss over embedding unmarked trusted-looking blobs.
      skippedUnredactedSensitive += 1;
      continue;
    }
    if (requireRedactionMarker && chunk.redacted === false && looksSensitive(chunk.text)) {
      skippedUnredactedSensitive += 1;
      continue;
    }
    if (!chunk.text || !chunk.text.trim()) {
      skippedEmpty += 1;
      continue;
    }
    eligible.push(chunk);
  }

  const started = performance.now();
  const entries: EmbeddingIndexEntry[] = [];

  for (let i = 0; i < eligible.length; i += batchSize) {
    const batch = eligible.slice(i, i + batchSize);
    const texts = batch.map((c) => formatDocumentText(c));
    const result = await provider.embedDocuments(texts, {
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      task: 'document',
    });
    if (result.vectors.length !== batch.length) {
      throw new EmbeddingProviderError(
        'Embedding batch size mismatch',
        'INFERENCE_ERROR',
        { details: { expected: batch.length, actual: result.vectors.length } },
      );
    }
    for (let j = 0; j < batch.length; j += 1) {
      const chunk = batch[j]!;
      const vector = result.vectors[j]!;
      if (vector.length !== model.dimensions && model.dimensions > 0) {
        throw new EmbeddingProviderError(
          `Embedding dimension mismatch for chunk "${chunk.id}"`,
          'DIMENSION_MISMATCH',
          { details: { expected: model.dimensions, actual: vector.length, chunkId: chunk.id } },
        );
      }
      entries.push({
        chunkId: chunk.id,
        contentHash: chunk.contentHash,
        sourceFileHash: chunk.sourceFileHash,
        file: chunk.file,
        vector,
        redacted: chunk.redacted,
        untrustedSourceData: true,
      });
    }
  }

  // Deterministic order by chunkId.
  entries.sort((a, b) => a.chunkId.localeCompare(b.chunkId));

  const contentFingerprint = sha256Hex(
    entries.map((e) => `${e.chunkId}:${e.contentHash}`).join('|'),
  );
  const indexFingerprint = sha256Hex(
    [
      EMBEDDING_INDEX_VERSION,
      model.providerId,
      model.modelId,
      model.modelVersion ?? '',
      String(model.dimensions),
      contentFingerprint,
    ].join('::'),
  );

  const byChunkId = new Map(entries.map((e) => [e.chunkId, e]));
  const constructionMs = performance.now() - started;

  return {
    version: EMBEDDING_INDEX_VERSION,
    model: {
      ...model,
      dimensions: entries[0]?.vector.length ?? model.dimensions,
    },
    indexFingerprint,
    snapshotId: options.snapshotId ?? null,
    entries,
    byChunkId,
    stats: {
      documentCount: entries.length,
      dimensions: entries[0]?.vector.length ?? model.dimensions,
      vectorBytes: estimateVectorBytes(entries.length, entries[0]?.vector.length ?? model.dimensions),
      constructionMs,
      skippedUnredactedSensitive,
      skippedEmpty,
    },
  };
}

export function isEmbeddingIndexStale(
  index: EmbeddingIndex,
  chunks: readonly SourceChunk[],
  model: EmbeddingModelIdentity,
): { stale: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (index.model.providerId !== model.providerId || index.model.modelId !== model.modelId) {
    reasons.push('model-identity-changed');
  }
  if (index.model.dimensions !== model.dimensions && model.dimensions > 0) {
    reasons.push('model-dimensions-changed');
  }
  const byId = new Map(chunks.map((c) => [c.id, c]));
  // Index may omit empty/skipped chunks; compare entry hashes, not raw chunk counts.
  for (const entry of index.entries) {
    const chunk = byId.get(entry.chunkId);
    if (!chunk) {
      reasons.push(`missing-chunk:${entry.chunkId}`);
      break;
    }
    if (chunk.contentHash !== entry.contentHash) {
      reasons.push(`content-hash-changed:${entry.chunkId}`);
      break;
    }
  }
  // If newly eligible (non-empty, embeddable) chunks appeared, mark stale.
  if (reasons.length === 0) {
    const indexed = new Set(index.entries.map((e) => e.chunkId));
    for (const chunk of chunks) {
      if (!chunk.untrustedSourceData) continue;
      if (!chunk.text?.trim()) continue;
      if (chunk.redacted === false && looksSensitive(chunk.text)) continue;
      if (!indexed.has(chunk.id)) {
        reasons.push('new-eligible-chunk-added');
        break;
      }
    }
  }
  return { stale: reasons.length > 0, reasons };
}

/**
 * Exact cosine (dot-product on L2-normalized vectors) search.
 */
export async function searchEmbeddingIndex(
  index: EmbeddingIndex,
  chunksById: ReadonlyMap<string, SourceChunk>,
  query: string,
  provider: EmbeddingProvider,
  options?: {
    topK?: number;
    signal?: AbortSignal;
    timeoutMs?: number;
  },
): Promise<EmbeddingSearchResult> {
  const available = await provider.isAvailable();
  if (!available) {
    throw new EmbeddingProviderError(
      'Embedding provider is not available; refusing semantic search.',
      'PROVIDER_UNAVAILABLE',
    );
  }

  const topK = Math.max(0, options?.topK ?? 50);
  const qStart = performance.now();
  const qRes = await provider.embedQuery(query, {
    ...(options?.signal ? { signal: options.signal } : {}),
    ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    task: 'query',
  });
  const queryEmbeddingMs = performance.now() - qStart;
  const queryVec = qRes.vectors[0];
  if (!queryVec) {
    throw new EmbeddingProviderError('Query embedding returned no vector', 'INFERENCE_ERROR');
  }
  if (queryVec.length !== index.stats.dimensions) {
    throw new EmbeddingProviderError(
      `Query embedding dimension mismatch: expected ${index.stats.dimensions}, got ${queryVec.length}`,
      'DIMENSION_MISMATCH',
    );
  }

  const sStart = performance.now();
  const scored: Array<{ entry: EmbeddingIndexEntry; score: number }> = [];
  for (const entry of index.entries) {
    scored.push({ entry, score: cosineSimilarity(queryVec, entry.vector) });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.entry.file.localeCompare(b.entry.file) ||
      a.entry.chunkId.localeCompare(b.entry.chunkId),
  );

  const hits: EmbeddingSearchHit[] = [];
  let rank = 0;
  for (const row of scored) {
    if (hits.length >= topK) break;
    const chunk = chunksById.get(row.entry.chunkId);
    if (!chunk) continue;
    rank += 1;
    hits.push({
      rank,
      chunkId: row.entry.chunkId,
      score: row.score,
      chunk,
      contentHash: row.entry.contentHash,
      sourceFileHash: row.entry.sourceFileHash,
      redacted: row.entry.redacted,
      untrustedSourceData: true,
    });
  }

  return {
    model: index.model,
    indexFingerprint: index.indexFingerprint,
    queryEmbeddingMs,
    searchMs: performance.now() - sStart,
    hits,
  };
}

function formatDocumentText(chunk: SourceChunk): string {
  const parts = [
    chunk.file,
    chunk.kind,
    chunk.symbolName ?? '',
    chunk.enclosingSymbol ?? '',
    chunk.text,
  ];
  return parts.filter(Boolean).join('\n');
}

function looksSensitive(text: string): boolean {
  return (
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text) ||
    /(?:api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{12,}/i.test(text)
  );
}

/** Serialize index vectors for gitignored `.local/` cache (Float32 base64). */
export function serializeEmbeddingIndexCache(index: EmbeddingIndex): string {
  const payload = {
    version: index.version,
    model: index.model,
    indexFingerprint: index.indexFingerprint,
    snapshotId: index.snapshotId,
    stats: index.stats,
    entries: index.entries.map((e) => ({
      chunkId: e.chunkId,
      contentHash: e.contentHash,
      sourceFileHash: e.sourceFileHash,
      file: e.file,
      redacted: e.redacted,
      vectorBase64: Buffer.from(e.vector.buffer, e.vector.byteOffset, e.vector.byteLength).toString(
        'base64',
      ),
    })),
  };
  return JSON.stringify(payload);
}

export function deserializeEmbeddingIndexCache(json: string): EmbeddingIndex {
  const payload = JSON.parse(json) as {
    version: typeof EMBEDDING_INDEX_VERSION;
    model: EmbeddingModelIdentity;
    indexFingerprint: string;
    snapshotId: string | null;
    stats: EmbeddingIndexStats;
    entries: Array<{
      chunkId: string;
      contentHash: string;
      sourceFileHash: string | null;
      file: string;
      redacted: boolean;
      vectorBase64: string;
    }>;
  };
  const entries: EmbeddingIndexEntry[] = payload.entries.map((e) => {
    const buf = Buffer.from(e.vectorBase64, 'base64');
    const vector = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
    return {
      chunkId: e.chunkId,
      contentHash: e.contentHash,
      sourceFileHash: e.sourceFileHash,
      file: e.file,
      vector,
      redacted: e.redacted,
      untrustedSourceData: true as const,
    };
  });
  return {
    version: payload.version,
    model: payload.model,
    indexFingerprint: payload.indexFingerprint,
    snapshotId: payload.snapshotId,
    entries,
    byChunkId: new Map(entries.map((e) => [e.chunkId, e])),
    stats: payload.stats,
  };
}
