import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EMBEDDING_PROVIDER_INTERFACE_VERSION,
  EmbeddingProviderError,
  l2Normalize,
  type EmbeddingBatchResult,
  type EmbeddingModelIdentity,
  type EmbeddingProvider,
  type EmbeddingRequestOptions,
} from './embedding-provider.js';

/**
 * F14-R4 opt-in research Model2Vec adapter.
 *
 * Speaks JSON-lines with a long-lived local Python worker. Never a production default.
 * Does not download models; fails closed when the research venv / pinned revision is absent.
 */

export const MODEL2VEC_PROVIDER_VERSION = '1.0.0-experimental' as const;

export const MODEL2VEC_DEFAULT_MODEL_ID = 'minishlab/potion-code-16M-v2' as const;
/** Pinned Hugging Face revision verified 2026-12-08. */
export const MODEL2VEC_DEFAULT_REVISION = 'e9d2a44ca6a05ac6685f3b23709ea57eb7352d5b' as const;
export const MODEL2VEC_EXPECTED_DIMENSIONS = 256 as const;
export const MODEL2VEC_DEFAULT_MAX_INPUT_CHARS = 100_000 as const;

export interface Model2VecEmbeddingProviderOptions {
  /** Absolute path to Python interpreter inside the research venv. */
  readonly pythonPath?: string;
  /** Absolute path to model2vec_worker.py (defaults to repo tools/research). */
  readonly workerScriptPath?: string;
  readonly modelId?: string;
  /** Exact Hugging Face revision / commit SHA (resolved via huggingface_hub snapshot). */
  readonly revision?: string;
  /**
   * Optional absolute path to a pre-downloaded snapshot directory.
   * When set, revision pinning is assumed already applied by the provisioner.
   */
  readonly localPath?: string;
  /** Hugging Face home directory (gitignored research cache). */
  readonly hfHome?: string;
  readonly expectedDimensions?: number;
  readonly maxInputChars?: number;
  readonly defaultTimeoutMs?: number;
  /**
   * When true (default), refuse Hugging Face network fetches.
   * Model must already be present in HF_HOME / local cache.
   */
  readonly localFilesOnly?: boolean;
  /** Re-normalize vectors in Node even if the worker already normalized. */
  readonly enforceL2Normalize?: boolean;
}

interface WorkerResponse {
  readonly ok: boolean;
  readonly op?: string;
  readonly error?: string;
  readonly errorType?: string;
  readonly dimensions?: number;
  readonly vectors?: number[][];
  readonly elapsedMs?: number;
  readonly modelId?: string;
  readonly revision?: string | null;
  readonly normalize?: boolean;
}

function defaultWorkerScript(): string {
  // packages/retrieval/src -> repo root ../../..
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '../../../tools/research/model2vec_worker.py');
}

function defaultPythonPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(here, '../../..');
  return path.join(repoRoot, '.local/f14-r4-model2vec/venv/bin/python');
}

export function createModel2VecEmbeddingProvider(
  options?: Model2VecEmbeddingProviderOptions,
): EmbeddingProvider & { dispose(): Promise<void> } {
  const pythonPath = options?.pythonPath ?? defaultPythonPath();
  const workerScriptPath = options?.workerScriptPath ?? defaultWorkerScript();
  const modelId = options?.modelId ?? MODEL2VEC_DEFAULT_MODEL_ID;
  const revision = options?.revision ?? MODEL2VEC_DEFAULT_REVISION;
  const localPath = options?.localPath;
  const expectedDimensions = options?.expectedDimensions ?? MODEL2VEC_EXPECTED_DIMENSIONS;
  const maxInputChars = options?.maxInputChars ?? MODEL2VEC_DEFAULT_MAX_INPUT_CHARS;
  const defaultTimeoutMs = options?.defaultTimeoutMs ?? 60_000;
  const localFilesOnly = options?.localFilesOnly ?? true;
  const enforceL2Normalize = options?.enforceL2Normalize ?? true;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(here, '../../..');
  const hfHome =
    options?.hfHome ?? path.join(repoRoot, '.local/f14-r4-model2vec/hf-home');

  let child: ChildProcessWithoutNullStreams | null = null;
  let buffer = '';
  let loaded = false;
  let actualDimensions = expectedDimensions;
  let queue: Promise<unknown> = Promise.resolve();
  let disposed = false;

  const identity = (): EmbeddingModelIdentity => ({
    providerId: 'model2vec',
    modelId,
    modelVersion: revision,
    dimensions: actualDimensions,
    maxInputChars,
    normalized: true,
  });

  const ensurePaths = (): void => {
    if (!fs.existsSync(pythonPath)) {
      throw new EmbeddingProviderError(
        `Model2Vec research Python not found at ${pythonPath}`,
        'PROVIDER_UNAVAILABLE',
        { details: { pythonPath, hint: 'provision .local/f14-r4-model2vec/venv after owner approval' } },
      );
    }
    if (!fs.existsSync(workerScriptPath)) {
      throw new EmbeddingProviderError(
        `Model2Vec worker script missing at ${workerScriptPath}`,
        'PROVIDER_UNAVAILABLE',
        { details: { workerScriptPath } },
      );
    }
  };

  const startChild = (): ChildProcessWithoutNullStreams => {
    if (child && !child.killed) return child;
    ensurePaths();
    child = spawn(pythonPath, [workerScriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        HF_HOME: hfHome,
        HUGGINGFACE_HUB_CACHE: path.join(hfHome, 'hub'),
        // Discourage accidental online fetches during offline benchmarks.
        HF_HUB_OFFLINE: localFilesOnly ? '1' : '0',
        TRANSFORMERS_OFFLINE: localFilesOnly ? '1' : '0',
      },
    });
    buffer = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.on('exit', () => {
      child = null;
      loaded = false;
    });
    return child;
  };

  const request = (payload: Record<string, unknown>, timeoutMs: number): Promise<WorkerResponse> => {
    const run = async (): Promise<WorkerResponse> => {
      if (disposed) {
        throw new EmbeddingProviderError('Model2Vec provider disposed', 'PROVIDER_UNAVAILABLE');
      }
      const proc = startChild();
      return await new Promise<WorkerResponse>((resolve, reject) => {
        const timer = setTimeout(() => {
          cleanup();
          try {
            proc.kill('SIGKILL');
          } catch {
            // ignore
          }
          child = null;
          loaded = false;
          reject(
            new EmbeddingProviderError(
              `Model2Vec worker timed out after ${timeoutMs}ms`,
              'TIMEOUT',
              { retryable: true },
            ),
          );
        }, timeoutMs);

        const onData = (chunk: string): void => {
          buffer += chunk;
          const nl = buffer.indexOf('\n');
          if (nl < 0) return;
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          cleanup();
          try {
            const parsed = JSON.parse(line) as WorkerResponse;
            resolve(parsed);
          } catch (cause) {
            reject(
              new EmbeddingProviderError('Model2Vec worker returned non-JSON', 'INFERENCE_ERROR', {
                cause,
                details: { linePreview: line.slice(0, 200) },
              }),
            );
          }
        };

        const onExit = (code: number | null): void => {
          cleanup();
          reject(
            new EmbeddingProviderError(
              `Model2Vec worker exited unexpectedly (code=${String(code)})`,
              'INFERENCE_ERROR',
              { retryable: true },
            ),
          );
        };

        const cleanup = (): void => {
          clearTimeout(timer);
          proc.stdout.off('data', onData);
          proc.off('exit', onExit);
        };

        proc.stdout.on('data', onData);
        proc.on('exit', onExit);
        proc.stdin.write(`${JSON.stringify(payload)}\n`);
      });
    };

    const next = queue.then(run, run);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const ensureLoaded = async (timeoutMs: number): Promise<void> => {
    if (loaded) return;
    const res = await request(
      {
        op: 'load',
        modelId,
        revision,
        normalize: true,
        localFilesOnly,
        ...(localPath ? { localPath } : {}),
      },
      timeoutMs,
    );
    if (!res.ok) {
      const missing =
        /local_files_only|not found|RepoNotFound|Cannot find|offline|No such file/i.test(
          res.error ?? '',
        );
      throw new EmbeddingProviderError(
        res.error ?? 'Model2Vec load failed',
        missing ? 'MODEL_UNAVAILABLE' : 'INFERENCE_ERROR',
        {
          retryable: false,
          details: {
            modelId,
            revision,
            localFilesOnly,
            errorType: res.errorType,
          },
        },
      );
    }
    if (typeof res.dimensions === 'number') {
      if (expectedDimensions > 0 && res.dimensions !== expectedDimensions) {
        throw new EmbeddingProviderError(
          `Model2Vec dimension mismatch: expected ${expectedDimensions}, got ${res.dimensions}`,
          'DIMENSION_MISMATCH',
          { details: { expectedDimensions, actual: res.dimensions } },
        );
      }
      actualDimensions = res.dimensions;
    }
    loaded = true;
  };

  const clip = (text: string): string =>
    text.length > maxInputChars ? text.slice(0, maxInputChars) : text;

  const embedMany = async (
    texts: readonly string[],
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
    if (options?.signal?.aborted) {
      throw new EmbeddingProviderError('Embedding request cancelled', 'CANCELLED');
    }
    const started = performance.now();
    await ensureLoaded(timeoutMs);
    const res = await request(
      {
        op: 'embed',
        texts: texts.map(clip),
      },
      timeoutMs,
    );
    if (!res.ok) {
      throw new EmbeddingProviderError(res.error ?? 'Model2Vec embed failed', 'INFERENCE_ERROR', {
        details: { errorType: res.errorType },
      });
    }
    if (!Array.isArray(res.vectors) || res.vectors.length !== texts.length) {
      throw new EmbeddingProviderError(
        'Model2Vec embed returned unexpected vector count',
        'INFERENCE_ERROR',
        { details: { expected: texts.length, actual: res.vectors?.length ?? 0 } },
      );
    }
    const vectors: Float32Array[] = [];
    for (const row of res.vectors) {
      if (!Array.isArray(row)) {
        throw new EmbeddingProviderError('Model2Vec vector row is not an array', 'INFERENCE_ERROR');
      }
      const vec = Float32Array.from(row.map((n) => Number(n)));
      for (let i = 0; i < vec.length; i += 1) {
        const v = vec[i]!;
        if (!Number.isFinite(v)) {
          throw new EmbeddingProviderError('Model2Vec returned non-finite vector values', 'INFERENCE_ERROR');
        }
      }
      if (expectedDimensions > 0 && vec.length !== expectedDimensions) {
        throw new EmbeddingProviderError(
          `Embedding dimension mismatch: expected ${expectedDimensions}, got ${vec.length}`,
          'DIMENSION_MISMATCH',
          { details: { expectedDimensions, actual: vec.length } },
        );
      }
      vectors.push(enforceL2Normalize ? l2Normalize(vec) : vec);
    }
    actualDimensions = vectors[0]?.length ?? actualDimensions;
    return {
      model: identity(),
      vectors,
      elapsedMs: performance.now() - started,
    };
  };

  return {
    interfaceVersion: EMBEDDING_PROVIDER_INTERFACE_VERSION,
    async isAvailable() {
      try {
        if (!fs.existsSync(pythonPath) || !fs.existsSync(workerScriptPath)) return false;
        await ensureLoaded(Math.min(defaultTimeoutMs, 15_000));
        return true;
      } catch {
        return false;
      }
    },
    getModelIdentity: () => identity(),
    embedDocuments: (texts, opts) => embedMany(texts, opts),
    embedQuery: async (text, opts) => embedMany([text], opts),
    async dispose() {
      disposed = true;
      if (!child) return;
      try {
        await request({ op: 'shutdown' }, 5_000);
      } catch {
        // ignore
      }
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
      child = null;
      loaded = false;
    },
  };
}
