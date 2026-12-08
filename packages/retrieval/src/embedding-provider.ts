/**
 * Optional local embedding provider (F8.21 experimental).
 *
 * Embeddings remain opt-in. Lexical/graph retrieval must keep working when no
 * provider or inference runtime is present. When embedding retrieval is
 * explicitly requested and the provider is unavailable, fail closed — never
 * silently substitute BM25/graph.
 */

export const EMBEDDING_PROVIDER_INTERFACE_VERSION = '0.1.0-experimental' as const;

export type EmbeddingProviderFailureCode =
  | 'PROVIDER_UNAVAILABLE'
  | 'MODEL_UNAVAILABLE'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'INVALID_INPUT'
  | 'DIMENSION_MISMATCH'
  | 'INFERENCE_ERROR';

export class EmbeddingProviderError extends Error {
  readonly code: EmbeddingProviderFailureCode;
  readonly retryable: boolean;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    message: string,
    code: EmbeddingProviderFailureCode,
    options?: { retryable?: boolean; details?: Readonly<Record<string, unknown>>; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'EmbeddingProviderError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
    this.details = options?.details ?? {};
  }
}

export interface EmbeddingModelIdentity {
  /** Stable provider id (e.g. `ollama`, `fake`, `unavailable`). */
  readonly providerId: string;
  /** Model name / tag (e.g. `nomic-embed-text`). */
  readonly modelId: string;
  /** Optional digest / revision when known. */
  readonly modelVersion: string | null;
  /** Embedding dimensionality. */
  readonly dimensions: number;
  /** Max input characters the adapter will send (soft bound). */
  readonly maxInputChars: number;
  /** Whether vectors are L2-normalized by the provider. */
  readonly normalized: boolean;
}

export interface EmbeddingRequestOptions {
  readonly signal?: AbortSignal;
  /** Wall-clock timeout in milliseconds (default provider-specific). */
  readonly timeoutMs?: number;
  /**
   * Embedding task prefix for asymmetric models (e.g. nomic `search_query:` /
   * `search_document:`). Ignored by providers that do not use prefixes.
   */
  readonly task?: 'query' | 'document';
}

export interface EmbeddingBatchResult {
  readonly model: EmbeddingModelIdentity;
  /** One Float32Array per input, same order. */
  readonly vectors: readonly Float32Array[];
  readonly elapsedMs: number;
}

export interface EmbeddingProvider {
  readonly interfaceVersion: typeof EMBEDDING_PROVIDER_INTERFACE_VERSION;
  /** True when this process can serve embeddings without further install/download. */
  isAvailable(): boolean | Promise<boolean>;
  getModelIdentity(): EmbeddingModelIdentity | Promise<EmbeddingModelIdentity>;
  embedDocuments(
    texts: readonly string[],
    options?: EmbeddingRequestOptions,
  ): Promise<EmbeddingBatchResult>;
  embedQuery(text: string, options?: EmbeddingRequestOptions): Promise<EmbeddingBatchResult>;
}

export function createUnavailableEmbeddingProvider(
  reason = 'No local embedding model or inference runtime is configured.',
): EmbeddingProvider {
  const model: EmbeddingModelIdentity = {
    providerId: 'unavailable',
    modelId: 'none',
    modelVersion: null,
    dimensions: 0,
    maxInputChars: 0,
    normalized: true,
  };
  const fail = (): never => {
    throw new EmbeddingProviderError(reason, 'PROVIDER_UNAVAILABLE', {
      retryable: false,
      details: { model },
    });
  };
  return {
    interfaceVersion: EMBEDDING_PROVIDER_INTERFACE_VERSION,
    isAvailable: () => false,
    getModelIdentity: () => model,
    embedDocuments: async () => fail(),
    embedQuery: async () => fail(),
  };
}

/**
 * Deterministic bag-of-tokens embedder for unit tests only.
 * Not a semantic model — must never be used as a production or benchmark substitute
 * when a real embedding provider was requested.
 */
export function createFakeEmbeddingProvider(options?: {
  dimensions?: number;
  modelId?: string;
}): EmbeddingProvider {
  const dimensions = options?.dimensions ?? 64;
  const model: EmbeddingModelIdentity = {
    providerId: 'fake',
    modelId: options?.modelId ?? 'fake-bow-v1',
    modelVersion: 'test',
    dimensions,
    maxInputChars: 32_768,
    normalized: true,
  };

  const embedOne = (text: string): Float32Array => {
    const vec = new Float32Array(dimensions);
    const tokens = text.toLowerCase().split(/[^a-z0-9_]+/g).filter(Boolean);
    for (const token of tokens) {
      let h = 2166136261;
      for (let i = 0; i < token.length; i += 1) {
        h ^= token.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      const idx = Math.abs(h) % dimensions;
      vec[idx] = (vec[idx] ?? 0) + 1;
      const idx2 = Math.abs(h >>> 1) % dimensions;
      vec[idx2] = (vec[idx2] ?? 0) + 0.5;
    }
    return l2Normalize(vec);
  };

  const runBatch = async (texts: readonly string[]): Promise<EmbeddingBatchResult> => {
    const started = performance.now();
    return {
      model,
      vectors: texts.map(embedOne),
      elapsedMs: performance.now() - started,
    };
  };

  return {
    interfaceVersion: EMBEDDING_PROVIDER_INTERFACE_VERSION,
    isAvailable: () => true,
    getModelIdentity: () => model,
    embedDocuments: (texts, _opts) => runBatch(texts),
    embedQuery: async (text, _opts) => runBatch([text]),
  };
}

export interface OllamaEmbeddingProviderOptions {
  readonly baseUrl?: string;
  readonly modelId?: string;
  /** Expected embedding dimensions (validated when > 0). */
  readonly dimensions?: number;
  readonly maxInputChars?: number;
  readonly defaultTimeoutMs?: number;
  /** Apply nomic-style search_query / search_document prefixes (default true for nomic). */
  readonly useNomicPrefixes?: boolean;
}

/**
 * Local Ollama HTTP embedding adapter. Does not download models.
 * Availability is probed against the local daemon; missing models fail closed.
 */
export function createOllamaEmbeddingProvider(
  options?: OllamaEmbeddingProviderOptions,
): EmbeddingProvider {
  const baseUrl = (options?.baseUrl ?? 'http://127.0.0.1:11434').replace(/\/$/, '');
  const modelId = options?.modelId ?? 'nomic-embed-text';
  const maxInputChars = options?.maxInputChars ?? 24_000;
  const defaultTimeoutMs = options?.defaultTimeoutMs ?? 60_000;
  const expectedDims = options?.dimensions ?? 768;
  const useNomicPrefixes =
    options?.useNomicPrefixes ?? modelId.toLowerCase().includes('nomic');

  let cachedIdentity: EmbeddingModelIdentity | null = null;

  const identity = (): EmbeddingModelIdentity =>
    cachedIdentity ?? {
      providerId: 'ollama',
      modelId,
      modelVersion: null,
      dimensions: expectedDims,
      maxInputChars,
      normalized: true,
    };

  const prefix = (text: string, task: 'query' | 'document'): string => {
    const clipped = text.length > maxInputChars ? text.slice(0, maxInputChars) : text;
    if (!useNomicPrefixes) return clipped;
    return task === 'query' ? `search_query: ${clipped}` : `search_document: ${clipped}`;
  };

  const fetchJson = async (
    path: string,
    body: unknown,
    signal: AbortSignal | undefined,
    timeoutMs: number,
  ): Promise<unknown> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      let parsed: unknown;
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch (cause) {
        throw new EmbeddingProviderError(
          `Ollama returned non-JSON from ${path}`,
          'INFERENCE_ERROR',
          { retryable: true, details: { status: res.status, bodyPreview: text.slice(0, 200) }, cause },
        );
      }
      if (!res.ok) {
        const errMsg =
          typeof parsed === 'object' &&
          parsed !== null &&
          'error' in parsed &&
          typeof (parsed as { error: unknown }).error === 'string'
            ? (parsed as { error: string }).error
            : `HTTP ${res.status}`;
        const embeddingsDisabled = /does not support embeddings/i.test(errMsg);
        const missingModel = /not found|pull/i.test(errMsg);
        throw new EmbeddingProviderError(errMsg, embeddingsDisabled || missingModel ? 'MODEL_UNAVAILABLE' : 'INFERENCE_ERROR', {
          retryable: !embeddingsDisabled && !missingModel,
          details: { status: res.status, path },
        });
      }
      return parsed;
    } catch (err) {
      if (err instanceof EmbeddingProviderError) throw err;
      if (signal?.aborted) {
        throw new EmbeddingProviderError('Embedding request cancelled', 'CANCELLED', {
          retryable: false,
          cause: err,
        });
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new EmbeddingProviderError(
          `Embedding request timed out after ${timeoutMs}ms`,
          'TIMEOUT',
          { retryable: true, cause: err },
        );
      }
      throw new EmbeddingProviderError(
        `Ollama embedding request failed: ${err instanceof Error ? err.message : String(err)}`,
        'PROVIDER_UNAVAILABLE',
        { retryable: true, cause: err },
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };

  const embedMany = async (
    texts: readonly string[],
    task: 'query' | 'document',
    options?: EmbeddingRequestOptions,
  ): Promise<EmbeddingBatchResult> => {
    if (texts.length === 0) {
      return { model: identity(), vectors: [], elapsedMs: 0 };
    }
    for (const t of texts) {
      if (typeof t !== 'string') {
        throw new EmbeddingProviderError('Embedding input must be a string', 'INVALID_INPUT');
      }
    }
    const timeoutMs = options?.timeoutMs ?? defaultTimeoutMs;
    const started = performance.now();
    const vectors: Float32Array[] = [];

    // Prefer /api/embed (batch). Fall back to legacy /api/embeddings per input.
    try {
      const payload = await fetchJson(
        '/api/embed',
        { model: modelId, input: texts.map((t) => prefix(t, task)) },
        options?.signal,
        timeoutMs,
      );
      const emb =
        typeof payload === 'object' && payload !== null && 'embeddings' in payload
          ? (payload as { embeddings: unknown }).embeddings
          : null;
      if (!Array.isArray(emb) || emb.length !== texts.length) {
        throw new EmbeddingProviderError(
          'Ollama /api/embed returned unexpected embeddings payload',
          'INFERENCE_ERROR',
          { details: { expected: texts.length } },
        );
      }
      for (const row of emb) {
        if (!Array.isArray(row)) {
          throw new EmbeddingProviderError('Ollama embedding row is not an array', 'INFERENCE_ERROR');
        }
        const vec = Float32Array.from(row.map((n) => Number(n)));
        if (expectedDims > 0 && vec.length !== expectedDims) {
          throw new EmbeddingProviderError(
            `Embedding dimension mismatch: expected ${expectedDims}, got ${vec.length}`,
            'DIMENSION_MISMATCH',
            { details: { expectedDims, actual: vec.length } },
          );
        }
        vectors.push(l2Normalize(vec));
      }
    } catch (err) {
      if (
        err instanceof EmbeddingProviderError &&
        (err.code === 'MODEL_UNAVAILABLE' || err.code === 'CANCELLED' || err.code === 'TIMEOUT')
      ) {
        throw err;
      }
      // Legacy single-input endpoint.
      for (const text of texts) {
        const payload = await fetchJson(
          '/api/embeddings',
          { model: modelId, prompt: prefix(text, task) },
          options?.signal,
          timeoutMs,
        );
        const row =
          typeof payload === 'object' && payload !== null && 'embedding' in payload
            ? (payload as { embedding: unknown }).embedding
            : null;
        if (!Array.isArray(row)) {
          throw err instanceof EmbeddingProviderError
            ? err
            : new EmbeddingProviderError(
                'Ollama /api/embeddings returned unexpected payload',
                'INFERENCE_ERROR',
              );
        }
        const vec = Float32Array.from(row.map((n) => Number(n)));
        if (expectedDims > 0 && vec.length !== expectedDims) {
          throw new EmbeddingProviderError(
            `Embedding dimension mismatch: expected ${expectedDims}, got ${vec.length}`,
            'DIMENSION_MISMATCH',
            { details: { expectedDims, actual: vec.length } },
          );
        }
        vectors.push(l2Normalize(vec));
      }
    }

    cachedIdentity = {
      ...identity(),
      dimensions: vectors[0]?.length ?? expectedDims,
      normalized: true,
    };

    return {
      model: cachedIdentity,
      vectors,
      elapsedMs: performance.now() - started,
    };
  };

  return {
    interfaceVersion: EMBEDDING_PROVIDER_INTERFACE_VERSION,
    async isAvailable() {
      try {
        const res = await fetch(`${baseUrl}/api/tags`, { method: 'GET' });
        if (!res.ok) return false;
        const body = (await res.json()) as { models?: Array<{ name?: string }> };
        const names = (body.models ?? []).map((m) => m.name ?? '');
        return names.some(
          (n) => n === modelId || n.startsWith(`${modelId}:`) || n.split(':')[0] === modelId,
        );
      } catch {
        return false;
      }
    },
    getModelIdentity: () => identity(),
    embedDocuments: (texts, opts) => embedMany(texts, opts?.task ?? 'document', opts),
    embedQuery: async (text, opts) => embedMany([text], opts?.task ?? 'query', opts),
  };
}

export function l2Normalize(vector: Float32Array): Float32Array {
  let sumSq = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const v = vector[i] ?? 0;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (!(norm > 0) || !Number.isFinite(norm)) {
    return vector;
  }
  const out = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i += 1) {
    out[i] = (vector[i] ?? 0) / norm;
  }
  return out;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return dot;
}
