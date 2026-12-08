import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assembleTaskContext,
  retrieveGraphAssistedChunks,
  validateCompactEnvelopeIntegrity,
  validateEnvelopeIntegrity,
  validateExperimentalChunkEnvelope,
} from '@fssync/context';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  type FssyncConfig,
} from '@fssync/core';
import { afterEach, describe, expect, it } from 'vitest';
import { assembleBm25Context, validateBm25Envelope } from './assemble.js';
import { buildBm25Index } from './bm25.js';
import { retrieveHybridCandidates } from './hybrid.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeProject(files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-hybrid-'));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, 'apps/web/src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'apps/web/tsconfig.json'),
    JSON.stringify({ compilerOptions: { target: 'ES2022', jsx: 'react-jsx' } }),
  );
  fs.writeFileSync(
    path.join(root, 'openapi.json'),
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'hybrid-test', version: '1.0.0' },
      paths: {
        '/api/items': { get: { responses: { '200': { description: 'ok' } } } },
      },
    }),
  );
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, 'apps/web', rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  const config: FssyncConfig = {
    projectName: 'hybrid-test',
    frontend: { root: 'apps/web', tsconfig: 'apps/web/tsconfig.json', framework: 'react' },
    backend: { openapi: 'openapi.json' },
    matching: { ignorePaths: [], apiWrappers: [] },
  };
  return { root, config };
}

describe('Offline deterministic hybrid Graph + BM25 candidate retrieval (@fssync/retrieval)', () => {
  it('supports graph-only, bm25-only, seeded hybrid, and seed-free hybrid with cycle safety, orphan preservation, and separate expansion provenance', () => {
    const { root, config } = makeProject({
      // Graph cycle: alpha <-> beta, plus beta -> gamma, plus orphan validation schema in schema.ts
      'src/cycle.ts': `export function alphaLoader() {
  return betaHelper();
}

export function betaHelper() {
  if (Math.random() > 2) return alphaLoader();
  return gammaFetcher();
}

export async function gammaFetcher() {
  return fetch('/api/items');
}
`,
      'src/schema.ts': `import { z } from 'zod';
export const itemValidationSchema = z.object({
  title: z.string().min(2),
});
`,
      'src/unrelated.ts': `export function unrelatedWidget() {
  return 'nothing here';
}
`,
    });

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const extracted = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
    });
    const graphIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
    const bm25Index = buildBm25Index(extracted.chunks, {
      expectedFileHashes: snapshot.fileHashes,
      sourceIssues: extracted.issues,
    });

    // 1. Graph-only mode
    const graphOnly = retrieveHybridCandidates(snapshot, graphIndex, bm25Index, {
      mode: 'graph-only',
      graphSeeds: { symbols: ['alphaLoader'], direction: 'dependencies', maxDepth: 4 },
    });
    expect(graphOnly.mode).toBe('graph-only');
    expect(graphOnly.poolStats.bm25Candidates).toBe(0);
    expect(graphOnly.candidates.map((c) => c.symbolName)).toContain('alphaLoader');
    expect(graphOnly.candidates.map((c) => c.symbolName)).toContain('gammaFetcher');
    expect(graphOnly.candidates.every((c) => c.bm25Rank === null)).toBe(true);

    // 2. BM25-only mode (retrieves orphan validation schema cleanly without graph seeds)
    const bm25Only = retrieveHybridCandidates(snapshot, graphIndex, bm25Index, {
      mode: 'bm25-only',
      query: 'itemValidationSchema zod title alphaLoader',
    });
    expect(bm25Only.mode).toBe('bm25-only');
    expect(bm25Only.poolStats.graphTotalCandidates).toBe(0);
    const orphanHit = bm25Only.candidates.find((c) => c.symbolName === 'itemValidationSchema');
    expect(orphanHit).toBeDefined();
    expect(orphanHit!.isOrphan).toBe(true);
    expect(orphanHit!.graphNodeIds).toEqual([]);
    expect(orphanHit!.graphAssociation).toBe('none');
    expect(orphanHit!.sources).toEqual(['bm25']);

    // 3. Seeded hybrid mode: union merges graph cycle nodes + lexical orphan schema with full provenance
    const seededHybrid = retrieveHybridCandidates(snapshot, graphIndex, bm25Index, {
      mode: 'hybrid',
      query: 'alphaLoader itemValidationSchema',
      graphSeeds: { symbols: ['alphaLoader'], direction: 'dependencies', maxDepth: 4 },
    });
    expect(seededHybrid.seeded).toBe(true);
    expect(seededHybrid.poolStats.intersectionCandidates).toBeGreaterThanOrEqual(1);
    expect(seededHybrid.poolStats.orphanCandidatesReturned).toBeGreaterThanOrEqual(1);
    expect(seededHybrid.candidates[0]!.symbolName).toBe('alphaLoader');
    expect(seededHybrid.candidates[0]!.sources).toEqual(['bm25', 'graph']);
    expect(seededHybrid.candidates[0]!.contributions.graph).toBeGreaterThan(0);
    expect(seededHybrid.candidates[0]!.contributions.bm25).toBeGreaterThan(0);
    expect(seededHybrid.candidates[0]!.fusedScore).toBeCloseTo(
      seededHybrid.candidates[0]!.contributions.graph +
        seededHybrid.candidates[0]!.contributions.bm25,
      12,
    );

    // 4. Seed-free hybrid mode: discovers verified graph seed from lexical hit `alphaLoader`,
    //    expands through cycle to `betaHelper`/`gammaFetcher` with `'graph-expansion'` provenance,
    //    and preserves orphan `itemValidationSchema` without fabricating a graph seed!
    const seedFree = retrieveHybridCandidates(snapshot, graphIndex, bm25Index, {
      mode: 'hybrid',
      query: 'alphaLoader itemValidationSchema',
    });
    expect(seedFree.seeded).toBe(false);
    expect(seedFree.seedDiscovery.performed).toBe(true);
    expect(seedFree.seedDiscovery.seedNodeIds.length).toBeGreaterThanOrEqual(1);
    expect(seedFree.seedDiscovery.skippedOrphanChunkIds.some((id) => id.includes('itemValidationSchema'))).toBe(
      true,
    );
    expect(seedFree.expansion.performed).toBe(true);
    const expandedGamma = seedFree.candidates.find((c) => c.symbolName === 'gammaFetcher');
    expect(expandedGamma).toBeDefined();
    expect(expandedGamma!.sources).toEqual(['graph-expansion']);
    expect(expandedGamma!.bm25Rank).toBeNull();
    const preservedOrphan = seedFree.candidates.find(
      (c) => c.symbolName === 'itemValidationSchema',
    );
    expect(preservedOrphan).toBeDefined();
    expect(preservedOrphan!.isOrphan).toBe(true);
    expect(preservedOrphan!.sources).toEqual(['bm25']);

    // Determinism check: repeated call is byte-identical.
    const seedFree2 = retrieveHybridCandidates(snapshot, graphIndex, bm25Index, {
      mode: 'hybrid',
      query: 'alphaLoader itemValidationSchema',
    });
    expect(JSON.stringify(seedFree2)).toBe(JSON.stringify(seedFree));

    // Bounded expansion cap works strictly.
    const capped = retrieveHybridCandidates(
      snapshot,
      graphIndex,
      bm25Index,
      {
        mode: 'hybrid',
        query: 'alphaLoader',
      },
      { graphCandidateLimit: 1, maxDiscoveredSeedNodes: 1 },
    );
    expect(capped.poolStats.graphExpandedCandidates).toBeLessThanOrEqual(1);
  });

  it('preserves ambiguous ownership, handles redacted/stale sources, and maintains full regression compatibility', () => {
    const { root, config } = makeProject({
      'src/store.ts': `import { create } from 'zustand';
export const useAuthStore = create((set) => ({
  token: null as string | null,
  login: () => set({ token: "fssync_syn_secret_HYBRIDSECRET99999" }),
  logout: () => set({ token: null }),
}));
`,
      'src/consumer.tsx': `import { useAuthStore } from './store';
export function AuthConsumer() {
  const login = useAuthStore((s) => s.login);
  return <button onClick={login}>Login</button>;
}
`,
    });

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const extracted = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
    });
    const graphIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
    const bm25Index = buildBm25Index(extracted.chunks, {
      expectedFileHashes: snapshot.fileHashes,
      sourceIssues: extracted.issues,
    });

    // Ambiguous ownership on Zustand store hook is preserved transparently (never hidden or fabricated).
    const res = retrieveHybridCandidates(snapshot, graphIndex, bm25Index, {
      mode: 'hybrid',
      query: 'useAuthStore login AuthConsumer',
    });
    const storeCand = res.candidates.find((c) => c.symbolName === 'useAuthStore');
    expect(storeCand).toBeDefined();
    expect(storeCand!.redacted).toBe(true);
    expect(storeCand!.chunk.text).not.toContain('fssync_syn_secret_HYBRIDSECRET99999');
    expect(storeCand!.untrustedSourceData).toBe(true);
    if (graphIndex.diagnostics.ambiguousOwnership.some((a) => a.chunkId === storeCand!.chunkId)) {
      expect(storeCand!.hasAmbiguousOwnership).toBe(true);
      expect(res.poolStats.ambiguousCandidatesReturned).toBeGreaterThanOrEqual(1);
    }

    // Stale source handling: simulate modified file hash in snapshot -> stale chunks skipped & staleness reported.
    const staleSnapshot = {
      ...snapshot,
      fileHashes: {
        ...snapshot.fileHashes,
        'apps/web/src/store.ts': '0'.repeat(64),
      },
    };
    const staleRes = retrieveHybridCandidates(staleSnapshot, graphIndex, bm25Index, {
      mode: 'hybrid',
      query: 'useAuthStore login AuthConsumer',
    });
    expect(staleRes.diagnostics.bm25IndexStaleness.stale).toBe(true);
    expect(staleRes.diagnostics.bm25IndexStaleness.changedFiles).toContain('apps/web/src/store.ts');
    expect(
      staleRes.diagnostics.skippedUnverifiedCandidates.some(
        (s) => s.file === 'apps/web/src/store.ts' && s.reason === 'stale-file-hash',
      ),
    ).toBe(true);
    expect(staleRes.candidates.some((c) => c.file === 'apps/web/src/store.ts')).toBe(false);

    // Regression compatibility: v2, compact, experimental graph chunks, and pure BM25 assembly stay intact.
    expect(
      validateEnvelopeIntegrity(
        assembleTaskContext(snapshot, {
          symbols: ['AuthConsumer'],
          direction: 'dependencies',
          characterBudget: 16000,
        }),
      ),
    ).toEqual({ valid: true, errors: [] });
    expect(
      validateCompactEnvelopeIntegrity(
        assembleTaskContext(snapshot, {
          format: 'compact',
          symbols: ['AuthConsumer'],
          direction: 'dependencies',
          characterBudget: 16000,
        }),
      ),
    ).toEqual({ valid: true, errors: [] });
    expect(
      validateExperimentalChunkEnvelope(
        retrieveGraphAssistedChunks(snapshot, graphIndex, {
          symbols: ['AuthConsumer'],
          direction: 'dependencies',
          characterBudget: 16000,
        }),
      ),
    ).toEqual({ valid: true, errors: [] });
    expect(
      validateBm25Envelope(assembleBm25Context(bm25Index, 'AuthConsumer', { characterBudget: 8000 })),
    ).toEqual({ valid: true, errors: [] });
  });
});
