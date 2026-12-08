import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EmbeddingProviderError } from './embedding-provider.js';
import {
  MODEL2VEC_DEFAULT_MODEL_ID,
  MODEL2VEC_DEFAULT_REVISION,
  MODEL2VEC_EXPECTED_DIMENSIONS,
  createModel2VecEmbeddingProvider,
} from './model2vec-provider.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('F14-R4 Model2Vec provider (fail-closed without provisioned runtime)', () => {
  it('exposes pinned model identity constants', () => {
    expect(MODEL2VEC_DEFAULT_MODEL_ID).toBe('minishlab/potion-code-16M-v2');
    expect(MODEL2VEC_DEFAULT_REVISION).toBe('e9d2a44ca6a05ac6685f3b23709ea57eb7352d5b');
    expect(MODEL2VEC_EXPECTED_DIMENSIONS).toBe(256);
  });

  it('is unavailable and fails closed when research Python is missing', async () => {
    const missingPy = path.join(os.tmpdir(), `no-such-python-${Date.now()}`);
    const provider = createModel2VecEmbeddingProvider({
      pythonPath: missingPy,
      localFilesOnly: true,
    });
    expect(await provider.isAvailable()).toBe(false);
    await expect(provider.embedQuery('AuthGate')).rejects.toBeInstanceOf(EmbeddingProviderError);
    await expect(provider.embedQuery('AuthGate')).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
    await provider.dispose();
  });

  it('fails closed on missing worker script', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-m2v-'));
    tempDirs.push(dir);
    const fakePy = path.join(dir, 'python');
    fs.writeFileSync(fakePy, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const provider = createModel2VecEmbeddingProvider({
      pythonPath: fakePy,
      workerScriptPath: path.join(dir, 'missing-worker.py'),
      localFilesOnly: true,
    });
    expect(await provider.isAvailable()).toBe(false);
    await expect(provider.embedDocuments(['x'])).rejects.toMatchObject({
      code: 'PROVIDER_UNAVAILABLE',
    });
    await provider.dispose();
  });

  it('rejects empty-query batches only after availability — empty docs succeed with zero vectors', async () => {
    const provider = createModel2VecEmbeddingProvider({
      pythonPath: path.join(os.tmpdir(), 'missing-python'),
    });
    // Unavailable path: empty batch still attempts ensureLoaded via embedMany only when length>0.
    const empty = await provider.embedDocuments([]);
    expect(empty.vectors).toEqual([]);
    await provider.dispose();
  });
});
