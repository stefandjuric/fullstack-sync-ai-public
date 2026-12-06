import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
} from '@fssync/core';
import { buildBm25Index } from './bm25.js';
import {
  assembleGraphFirstHybridContext,
  DEFAULT_GRAPH_FIRST_SPILL_SAFE_UTF8_BYTES,
  GRAPH_FIRST_HYBRID_VERSION,
} from './hybrid-graph-first.js';

function makeProject(files: Record<string, string>, openapiPaths: Record<string, unknown> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-graph-first-'));
  const frontend = path.join(root, 'apps/web');
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(frontend, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  fs.writeFileSync(
    path.join(root, 'openapi.json'),
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'GraphFirstTest', version: '1.0.0' },
      paths: openapiPaths,
    }),
  );
  const config = {
    frontend: { root: './apps/web' },
    backend: { openapi: './openapi.json' },
  };
  const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
  const chunkRes = extractProjectSourceChunks({ projectRoot: root, config, graphSnapshot: snapshot });
  const graphChunkIndex = buildGraphChunkIndex(snapshot, chunkRes.chunks);
  const bm25Index = buildBm25Index(chunkRes.chunks);
  return { root, config, snapshot, graphChunkIndex, bm25Index };
}

describe('F6.6f.3 assembleGraphFirstHybridContext (opt-in graph-first hybrid candidate)', () => {
  it('retains graph-reachable nodes and Stage-1 graph chunks ahead of pure-BM25 noise, deduplicates explicit seeds, and is deterministic', () => {
    const noiseFiles: Record<string, string> = {};
    for (let i = 0; i < 6; i += 1) {
      noiseFiles[`src/noise/noise${i}.ts`] =
        `export function unrelatedNoise${i}() {\n` +
        `  // mentions category delete cache invalidate repeatedly\n` +
        `  return "category delete cache invalidate ${i}";\n` +
        `}\n`;
    }

    const { snapshot, graphChunkIndex, bm25Index } = makeProject(
      {
        ...noiseFiles,
        'src/api/categories.ts': `export async function deleteCategory(id: string) {
  return fetch(\`/api/categories/\${id}\`, { method: 'DELETE' });
}
`,
        'src/pages/CategoriesPage.tsx': `import { deleteCategory } from '../api/categories';

export function CategoriesPage() {
  async function handleDelete(id: string) {
    await deleteCategory(id);
  }
  return <button type="button" onClick={() => handleDelete('1')}>Delete</button>;
}
`,
      },
      {
        '/api/categories/{id}': {
          delete: { operationId: 'deleteCategory', responses: { '204': { description: 'ok' } } },
        },
      },
    );

    const request = {
      mode: 'hybrid' as const,
      query: 'category delete cache invalidate',
      graphSeeds: {
        symbols: ['CategoriesPage'],
        direction: 'dependencies' as const,
        maxDepth: 3,
      },
    };

    const res = assembleGraphFirstHybridContext(snapshot, graphChunkIndex, bm25Index, request, {
      characterBudget: 16_000,
      maxBm25OnlyTailChunks: 2,
    });

    expect(res.envelope.version).toBe(GRAPH_FIRST_HYBRID_VERSION);
    expect(res.envelope.seeds.explicit?.resolvedRefs.length).toBeGreaterThanOrEqual(1);
    expect(res.metrics.seedMetadataBytesSaved).toBeGreaterThan(0);
    // Graph-first Stage 1 retained graph chunks; BM25 tail capped at <= 2 (not all 6 noise files!)
    expect(res.metrics.stage1GraphChunksRetained).toBeGreaterThanOrEqual(2);
    expect(res.metrics.stage2Bm25TailChunksRetained).toBeLessThanOrEqual(2);
    expect(res.metrics.bm25TailChunksSkippedByPolicy).toBeGreaterThanOrEqual(1);
    // Reachable graph dependency deleteCategory is retained in nodes
    expect(res.envelope.nodes.some((n) => n[2] === 'deleteCategory')).toBe(true);
    // Exact sealing
    expect(res.envelope.budget.serializedCharacters).toBe(res.serialized.length);
    expect(res.envelope.budget.utf8Bytes).toBe(Buffer.byteLength(res.serialized, 'utf8'));

    // Repeat determinism
    const res2 = assembleGraphFirstHybridContext(snapshot, graphChunkIndex, bm25Index, request, {
      characterBudget: 16_000,
      maxBm25OnlyTailChunks: 2,
    });
    expect(res2.serialized).toBe(res.serialized);
  });

  it('enforces exact UTF-8 byte budgets on multi-byte Unicode/Serbian source and clamps below Cursor CLI 40 KB spill ceiling', () => {
    const unicodePayload = 'Sačuvaj članak ćirilica šuma žirafa 🚀 '.repeat(120);
    const files: Record<string, string> = {};
    for (let i = 0; i < 8; i += 1) {
      files[`src/unicode/mod${i}.ts`] = `export function unicodeFn${i}() { return "${unicodePayload}"; }\n`;
    }
    const { snapshot, graphChunkIndex, bm25Index } = makeProject(files);

    // Tight UTF-8 byte budget smaller than UTF-16 char budget
    const tightRes = assembleGraphFirstHybridContext(
      snapshot,
      graphChunkIndex,
      bm25Index,
      {
        mode: 'hybrid',
        query: 'Sačuvaj članak',
        graphSeeds: { files: ['apps/web/src/unicode/mod0.ts'], direction: 'dependencies' },
      },
      { characterBudget: 20_000, maxUtf8Bytes: 8_000 },
    );
    expect(Buffer.byteLength(tightRes.serialized, 'utf8')).toBeLessThanOrEqual(8_000);
    expect(tightRes.envelope.budget.utf8Bytes).toBe(Buffer.byteLength(tightRes.serialized, 'utf8'));
    // Multi-byte UTF-8 means utf8Bytes strictly exceeds serializedCharacters
    expect(tightRes.envelope.budget.utf8Bytes).toBeGreaterThan(
      tightRes.envelope.budget.serializedCharacters,
    );

    // Oversized 48,000 request is clamped to spill-safe 36,000 UTF-8 bytes
    const spillRes = assembleGraphFirstHybridContext(
      snapshot,
      graphChunkIndex,
      bm25Index,
      {
        mode: 'hybrid',
        query: 'Sačuvaj članak',
        graphSeeds: {
          files: Object.keys(files).map((f) => `apps/web/${f}`),
          direction: 'dependencies',
        },
      },
      { characterBudget: 48_000, maxUtf8Bytes: 48_000 },
    );
    expect(Buffer.byteLength(spillRes.serialized, 'utf8')).toBeLessThanOrEqual(
      DEFAULT_GRAPH_FIRST_SPILL_SAFE_UTF8_BYTES,
    );
    expect(spillRes.envelope.budget.maxUtf8Bytes).toBe(DEFAULT_GRAPH_FIRST_SPILL_SAFE_UTF8_BYTES);
  });

  it('fails closed on stale BM25 index when snapshot fileHashes change', () => {
    const { snapshot, graphChunkIndex, bm25Index } = makeProject({
      'src/a.ts': 'export function alpha() { return 1; }\n',
    });
    const mutatedSnapshot = {
      ...snapshot,
      fileHashes: {
        ...snapshot.fileHashes,
        'apps/web/src/a.ts': 'f'.repeat(64),
      },
    };
    expect(() =>
      assembleGraphFirstHybridContext(mutatedSnapshot, graphChunkIndex, bm25Index, {
        mode: 'hybrid',
        query: 'alpha',
        graphSeeds: { symbols: ['alpha'] },
      }),
    ).toThrow(/stale/i);
  });
});
