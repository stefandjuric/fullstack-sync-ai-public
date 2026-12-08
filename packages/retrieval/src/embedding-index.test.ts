import { createHash } from 'node:crypto';
import { SOURCE_CHUNK_SCHEMA_VERSION, type SourceChunk } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import {
  buildEmbeddingIndex,
  isEmbeddingIndexStale,
  searchEmbeddingIndex,
  serializeEmbeddingIndexCache,
  deserializeEmbeddingIndexCache,
} from './embedding-index.js';
import {
  createFakeEmbeddingProvider,
  createUnavailableEmbeddingProvider,
  EmbeddingProviderError,
} from './embedding-provider.js';
import { fuseCandidatesRrf } from './rrf.js';
import { retrieveHybridCandidates } from './hybrid.js';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeChunk(id: string, file: string, text: string, symbolName: string): SourceChunk {
  return {
    schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
    id,
    file,
    kind: 'function',
    symbolName,
    enclosingSymbol: null,
    span: { startLine: 1, startColumn: 1, endLine: 5, endColumn: 1 },
    text,
    contentHash: sha256(text),
    sourceFileHash: sha256(`file:${file}`),
    graphNodeIds: [],
    parentChunkId: null,
    childChunkIds: [],
    completeness: 'complete',
    oversized: false,
    redacted: true,
    untrustedSourceData: true,
  };
}

describe('F8.21 experimental embedding index', () => {
  it('builds a deterministic index and ranks paraphrased queries above unrelated chunks', async () => {
    const provider = createFakeEmbeddingProvider({ dimensions: 64 });
    const restore = makeChunk(
      'c-restore',
      'apps/web/src/features/bookmarks/savedLibrary.ts',
      'export function restorePagedItem(page, item) { return [...page.items, item]; }',
      'restorePagedItem',
    );
    const login = makeChunk(
      'c-login',
      'apps/web/src/features/auth/AuthPages.tsx',
      'export function LoginPage() { return null; }',
      'LoginPage',
    );
    const index = await buildEmbeddingIndex([restore, login], { provider, snapshotId: 'test' });
    expect(index.stats.documentCount).toBe(2);
    expect(index.indexFingerprint).toMatch(/^[a-f0-9]{64}$/);

    const byId = new Map([
      [restore.id, restore],
      [login.id, login],
    ]);
    const hit = await searchEmbeddingIndex(
      index,
      byId,
      'rehydrate saved bookmark paging cache after deletion',
      provider,
      { topK: 2 },
    );
    expect(hit.hits[0]!.chunkId).toBe('c-restore');
    expect(hit.queryEmbeddingMs).toBeGreaterThanOrEqual(0);
    expect(hit.searchMs).toBeGreaterThanOrEqual(0);
  });

  it('fail-closes when the provider is unavailable and does not substitute', async () => {
    const unavailable = createUnavailableEmbeddingProvider('missing model');
    expect(await unavailable.isAvailable()).toBe(false);
    await expect(
      buildEmbeddingIndex(
        [makeChunk('c1', 'a.ts', 'export const x = 1;', 'x')],
        { provider: unavailable },
      ),
    ).rejects.toBeInstanceOf(EmbeddingProviderError);
  });

  it('round-trips a gitignored cache payload and detects staleness', async () => {
    const provider = createFakeEmbeddingProvider();
    const a = makeChunk('a', 'a.ts', 'export function alpha() {}', 'alpha');
    const b = makeChunk('b', 'b.ts', 'export function beta() {}', 'beta');
    const index = await buildEmbeddingIndex([a, b], { provider });
    const raw = serializeEmbeddingIndexCache(index);
    const restored = deserializeEmbeddingIndexCache(raw);
    expect(restored.indexFingerprint).toBe(index.indexFingerprint);
    expect(restored.entries).toHaveLength(2);

    const changed = makeChunk('a', 'a.ts', 'export function alpha() { return 1; }', 'alpha');
    const stale = isEmbeddingIndexStale(index, [changed, b], await provider.getModelIdentity());
    expect(stale.stale).toBe(true);
    expect(stale.reasons.some((r) => r.startsWith('content-hash-changed'))).toBe(true);
  });

  it('refuses hybrid embedding mode without candidates (no silent BM25 fallback)', () => {
    expect(() =>
      retrieveHybridCandidates(
        {
          schemaVersion: '1.1.0',
          generatedAt: new Date().toISOString(),
          projectRoot: '/tmp',
          nodes: [],
          edges: [],
          diagnostics: [],
          symbolSpans: [],
        } as never,
        {
          schemaVersion: '1.0.0',
          chunks: [],
          diagnostics: { orphanChunkIds: [], ambiguousOwnership: [], unresolvedRefs: [] },
          getChunk: () => undefined,
          getNodesForChunk: () => undefined,
          getChunksForNode: () => [],
        } as never,
        {
          version: '1.0.0',
          documents: [],
          terms: new Map(),
          avgDocLength: 0,
          totalDocuments: 0,
          fieldWeights: { text: 1 },
          snapshotFileHashes: {},
          stats: {
            documentCount: 0,
            termCount: 0,
            postingCount: 0,
            skippedChunks: 0,
            estimatedMemoryBytes: 0,
          },
        } as never,
        { mode: 'embedding-only', query: 'restore bookmarks' },
        { embeddingWeight: 1 },
      ),
    ).toThrow(/Refusing to substitute/);
  });

  it('fuses embedding-only candidates through RRF', () => {
    const c1 = makeChunk('c1', 'a.ts', 'export function restorePagedItem() {}', 'restorePagedItem');
    const fused = fuseCandidatesRrf([], [], {
      graphWeight: 0,
      bm25Weight: 0,
      embeddingWeight: 1,
      embeddingCandidates: [{ rank: 1, chunkId: 'c1', chunk: c1, score: 0.8 }],
    });
    expect(fused.candidates).toHaveLength(1);
    expect(fused.candidates[0]!.sources).toEqual(['embedding']);
    expect(fused.candidates[0]!.embeddingScore).toBe(0.8);
  });
});
