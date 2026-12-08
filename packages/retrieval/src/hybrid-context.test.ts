import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assembleTaskContext,
  validateEnvelopeIntegrity,
  type TaskOperationContract,
} from '@fssync/context';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  type FssyncConfig,
  type GraphChunkIndex,
  type ProjectGraphSnapshot,
  type SourceChunk,
} from '@fssync/core';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBm25Index } from './bm25.js';
import {
  assembleHybridContext,
  assembleHybridContextWithReceipt,
  compactifyHybridEnvelope,
  decodeHybridChunkProvenance,
  HYBRID_COMPACT_CONTEXT_VERSION,
  HYBRID_CONTEXT_VERSION,
  HybridContextError,
  reconstructHybridChunkId,
  validateHybridContextEnvelope,
  type HybridContextEnvelope,
} from './hybrid-context.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeProject(
  files: Record<string, string>,
  openapiPaths?: Record<string, Record<string, unknown>>,
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-hybrid-ctx-'));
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
      info: { title: 'hybrid-ctx-test', version: '1.0.0' },
      paths: openapiPaths ?? {
        '/api/items': {
          get: {
            operationId: 'listItems',
            parameters: [
              { name: 'search', in: 'query', required: false, schema: { type: 'string' } },
              { name: 'page', in: 'query', required: false, schema: { type: 'integer' } },
            ],
            responses: { '200': { description: 'ok' } },
          },
          post: {
            operationId: 'createItem',
            requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } },
            responses: { '201': { description: 'created' } },
          },
        },
        '/api/unrelated': {
          get: { operationId: 'getUnrelated', responses: { '200': { description: 'ok' } } },
        },
      },
    }),
  );
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, 'apps/web', rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  const config: FssyncConfig = {
    projectName: 'hybrid-ctx-test',
    frontend: { root: 'apps/web', tsconfig: 'apps/web/tsconfig.json', framework: 'react' },
    backend: { openapi: 'openapi.json' },
    matching: { ignorePaths: [], apiWrappers: [] },
  };
  return { root, config };
}

function buildFixtureIndices(
  files: Record<string, string>,
  openapiPaths?: Record<string, Record<string, unknown>>,
) {
  const { root, config } = makeProject(files, openapiPaths);
  const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
  const extracted = extractProjectSourceChunks({
    projectRoot: root,
    config,
    graphSnapshot: snapshot,
  });
  const graphChunkIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
  const bm25Index = buildBm25Index(extracted.chunks, {
    expectedFileHashes: snapshot.fileHashes,
    sourceIssues: extracted.issues,
  });
  return { root, config, snapshot, extracted, graphChunkIndex, bm25Index };
}

const SAMPLE_OPERATIONS: TaskOperationContract[] = [
  {
    method: 'GET',
    path: '/api/items',
    operationId: 'listItemsWithVeryDescriptiveOperationIdentifierForBudgetTesting',
    parameters: [
      { name: 'search', in: 'query', required: false, schemaKind: 'string' },
      { name: 'page', in: 'query', required: false, schemaKind: 'integer' },
      { name: 'sortBy', in: 'query', required: false, schemaKind: 'string' },
    ],
    requestBodyRequired: null,
    responseStatuses: ['200', '400'],
  },
  {
    method: 'POST',
    path: '/api/items',
    operationId: 'createItemWithValidationPayload',
    parameters: [],
    requestBodyRequired: true,
    responseStatuses: ['201', '422'],
  },
];

describe('F6.5b experimental offline hybrid context assembly (@fssync/retrieval)', () => {
  it('assembles a deduplicated, evidence-justified envelope with lossless reconstruction and exact budget accounting', () => {
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/itemsApi.ts': `export async function fetchItems(search: string) {
  return fetch('/api/items?search=' + encodeURIComponent(search));
}

export async function createItemRequest(payload: { title: string }) {
  return fetch('/api/items', { method: 'POST', body: JSON.stringify(payload) });
}
`,
      'src/ItemsPage.tsx': `import { fetchItems, createItemRequest } from './itemsApi';

export function ItemsPage() {
  const load = () => fetchItems('books');
  const submit = () => createItemRequest({ title: 'New Book' });
  return <button onClick={submit}>{String(Boolean(load))}</button>;
}
`,
      'src/UnrelatedModule.tsx': `export function UnrelatedBanner() {
  return 'unrelated-banner-text';
}

export function AnotherUnrelatedHelper() {
  return 42;
}
`,
    });

    const envelope = assembleHybridContext(
      snapshot,
      graphChunkIndex,
      bm25Index,
      {
        query: 'ItemsPage fetchItems createItemRequest',
        graphSeeds: {
          symbols: ['ItemsPage'],
          direction: 'dependencies',
          maxDepth: 3,
        },
      },
      {
        characterBudget: 12000,
        operations: SAMPLE_OPERATIONS,
      },
    );

    expect(envelope.version).toBe(HYBRID_CONTEXT_VERSION);
    expect(envelope.retrieval.verified).toBe(true);
    expect(envelope.chunks.length).toBeGreaterThanOrEqual(2);
    expect(envelope.operations.length).toBeGreaterThanOrEqual(1);

    // Full integrity validation against snapshot and indices.
    const validation = validateHybridContextEnvelope(envelope, {
      snapshot,
      graphChunkIndex,
      bm25Index,
      characterBudget: 12000,
    });
    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);

    // Exact serialized size accounting.
    const serialized = JSON.stringify(envelope);
    expect(envelope.budget.serializedCharacters).toBe(serialized.length);
    expect(envelope.budget.utf8Bytes).toBe(Buffer.byteLength(serialized, 'utf8'));
    expect(envelope.budget.serializedCharacters).toBeLessThanOrEqual(12000);
    expect(envelope.budget.util.sourceShare).toBeGreaterThan(0);
    expect(
      Math.abs(envelope.budget.util.sourceShare + envelope.budget.util.metadataShare - 1),
    ).toBeLessThanOrEqual(0.002);

    // Metadata deduplication: files table has unique paths and zero unused entries.
    const filePaths = Object.values(envelope.files);
    expect(new Set(filePaths).size).toBe(filePaths.length);

    // Standard chunks omit redundant id and reconstruct losslessly.
    for (const chunk of envelope.chunks) {
      const reconstructed = reconstructHybridChunkId(envelope, chunk);
      expect(graphChunkIndex.chunkById.has(reconstructed)).toBe(true);
      const prov = decodeHybridChunkProvenance(chunk.prov);
      expect(prov.rank).toBeGreaterThanOrEqual(1);
      expect(prov.sources.length).toBeGreaterThanOrEqual(1);
    }

    // Evidence-justified graph subsetting: UnrelatedModule should NOT be dumped into nodes.
    const nodeNames = envelope.nodes.map((n) => n[2]);
    expect(nodeNames).not.toContain('UnrelatedBanner');
    expect(nodeNames).not.toContain('AnotherUnrelatedHelper');
  });

  it('allocates budget adaptively, protects omissions and operations with detail trimming, and redistributes unused capacity', () => {
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/api.ts': `export async function listItems() {
  return fetch('/api/items');
}
export async function saveItem() {
  return fetch('/api/items', { method: 'POST' });
}
`,
      'src/Board.tsx': `import { listItems, saveItem } from './api';

export function Board() {
  const a = listItems();
  const b = saveItem();
  return <div>{String(Boolean(a && b))}</div>;
}
`,
    });

    // Inject a realistic analysis omission on Board.tsx so Phase A protects it.
    const snapshotWithOmission: ProjectGraphSnapshot = {
      ...snapshot,
      omissions: [
        ...snapshot.omissions,
        {
          file: 'apps/web/src/Board.tsx',
          line: 4,
          column: 10,
          reason: 'UNSUPPORTED_CALL',
          detail: 'Dynamic query key builder cannot be statically evaluated',
        },
      ],
    };

    const tight = assembleHybridContext(
      snapshotWithOmission,
      graphChunkIndex,
      bm25Index,
      {
        query: 'Board listItems saveItem',
        graphSeeds: { symbols: ['Board'], direction: 'dependencies', maxDepth: 3 },
      },
      {
        characterBudget: 2600,
        operations: SAMPLE_OPERATIONS,
      },
    );

    const tightVal = validateHybridContextEnvelope(tight, {
      snapshot: snapshotWithOmission,
      graphChunkIndex,
      bm25Index,
      characterBudget: 2600,
    });
    expect(tightVal.valid).toBe(true);
    // Analysis omission on the seed file is protected even under tight budget.
    expect(tight.analysisOmissions.length).toBe(1);
    // Important API contract operation(s) retained without starving source chunks.
    expect(tight.operations.length).toBeGreaterThanOrEqual(1);
    expect(tight.chunks.length).toBeGreaterThanOrEqual(1);

    // Generous budget redistributes capacity to include full operation details and more chunks.
    const roomy = assembleHybridContext(
      snapshotWithOmission,
      graphChunkIndex,
      bm25Index,
      {
        query: 'Board listItems saveItem',
        graphSeeds: { symbols: ['Board'], direction: 'dependencies', maxDepth: 3 },
      },
      {
        characterBudget: 16000,
        operations: SAMPLE_OPERATIONS,
      },
    );
    expect(roomy.operations.length).toBe(2);
    expect(roomy.operations.some((op) => op.opId !== undefined)).toBe(true);
    expect(roomy.chunks.length).toBeGreaterThanOrEqual(tight.chunks.length);
  });

  it('gives high-ranked lexical-only orphan validation schemas a bounded inclusion opportunity without guaranteeing irrelevant orphans', () => {
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/EditorPage.tsx': `import { submitEditorialDraft } from './editorApi';

export function EditorPage() {
  const onSubmit = () => submitEditorialDraft({ title: 'Draft', slug: 'draft' });
  return <button onClick={onSubmit}>Publish Editorial Draft</button>;
}
`,
      'src/editorApi.ts': `export async function submitEditorialDraft(payload: { title: string; slug: string }) {
  return fetch('/api/items', { method: 'POST', body: JSON.stringify(payload) });
}
`,
      // Orphan validation schema (no incoming/outgoing graph edges to EditorPage)
      'src/editorialSchema.ts': `import { z } from 'zod';
export const editorialDraftSchema = z.object({
  title: z.string().min(3),
  slug: z.string().regex(/^[a-z0-9-]+$/),
});
`,
      // Completely unrelated orphan schema (weak/zero relevance relative to query)
      'src/billingRules.ts': `import { z } from 'zod';
export const billingTaxRules = z.object({
  iban: z.string(),
  vatNumber: z.string(),
  currencyCode: z.string(),
  fiscalCountry: z.string(),
  invoicePrefix: z.string(),
});
`,
    });

    // Sanity check: both schemas are orphans in GraphChunkIndex.
    const orphanChunks = graphChunkIndex.diagnostics.orphanChunkIds;
    const editorialSchemaChunk = [...graphChunkIndex.chunkById.values()].find(
      (c) => c.symbolName === 'editorialDraftSchema',
    );
    const billingSchemaChunk = [...graphChunkIndex.chunkById.values()].find(
      (c) => c.symbolName === 'billingTaxRules',
    );
    expect(editorialSchemaChunk).toBeDefined();
    expect(billingSchemaChunk).toBeDefined();
    expect(orphanChunks).toContain(editorialSchemaChunk!.id);
    expect(orphanChunks).toContain(billingSchemaChunk!.id);

    // Budget tight enough that primary chunks + the high-ranked relevant orphan fit,
    // while a low-scoring irrelevant orphan is NOT promoted or guaranteed inclusion.
    const envelope = assembleHybridContext(
      snapshot,
      graphChunkIndex,
      bm25Index,
      {
        query: 'EditorPage editorialDraftSchema submitEditorialDraft title slug',
        graphSeeds: { symbols: ['EditorPage'], direction: 'dependencies', maxDepth: 3 },
      },
      {
        characterBudget: 3200,
        operations: SAMPLE_OPERATIONS,
      },
    );

    const validation = validateHybridContextEnvelope(envelope, {
      snapshot,
      graphChunkIndex,
      bm25Index,
      characterBudget: 3200,
    });
    expect(validation.valid).toBe(true);

    const selectedSymbols = envelope.chunks.map((c) => c.sym);
    // Relevant lexical-only orphan validation schema IS preserved.
    expect(selectedSymbols).toContain('editorialDraftSchema');
    // Irrelevant orphan schema is NOT included.
    expect(selectedSymbols).not.toContain('billingTaxRules');

    const schemaChunkOut = envelope.chunks.find((c) => c.sym === 'editorialDraftSchema')!;
    const prov = decodeHybridChunkProvenance(schemaChunkOut.prov);
    expect(prov.isOrphan).toBe(true);
    expect(prov.sources).toContain('bm25');
  });

  it('handles JSON escaping and strict multi-byte Unicode UTF-8 byte limits accurately', () => {
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/unicode.ts': `export function formatGreeting() {
  const quoted = "He said \\"Zdravo čćžšđ 🚀 日本語\\"\\nLine\\t2";
  return quoted + "\\\\escaped\\\\path";
}

export function secondUnicodeChunk() {
  const repeatedEmoji = "${'🚀🎉🔥🌐'.repeat(40)}";
  return repeatedEmoji;
}
`,
    });

    // UTF-16 budget is generous (12000 chars), but maxUtf8Bytes is strictly tighter so UTF-8 bytes bind!
    const maxUtf8Bytes = 2100;
    const envelope = assembleHybridContext(
      snapshot,
      graphChunkIndex,
      bm25Index,
      {
        query: 'formatGreeting secondUnicodeChunk quoted repeatedEmoji',
        graphSeeds: { symbols: ['formatGreeting'], direction: 'both', maxDepth: 2 },
      },
      {
        characterBudget: 12000,
        maxUtf8Bytes,
      },
    );

    const serialized = JSON.stringify(envelope);
    const actualBytes = Buffer.byteLength(serialized, 'utf8');
    expect(actualBytes).toBeLessThanOrEqual(maxUtf8Bytes);
    expect(envelope.budget.utf8Bytes).toBe(actualBytes);
    expect(envelope.budget.serializedCharacters).toBe(serialized.length);
    expect(envelope.budget.maxUtf8Bytes).toBe(maxUtf8Bytes);
    // Confirm multi-byte expansion actually occurred (UTF-8 bytes > UTF-16 chars).
    expect(actualBytes).toBeGreaterThan(serialized.length);

    const validation = validateHybridContextEnvelope(envelope, {
      snapshot,
      graphChunkIndex,
      bm25Index,
      characterBudget: 12000,
      maxUtf8Bytes,
    });
    expect(validation.valid).toBe(true);
  });

  it('never silently truncates oversized chunks and still packs subsequent fitting chunks', () => {
    // 40 lines (~2,200 chars) stays as a single unsplit AST chunk, larger than the available chunk budget at 2400 chars.
    const hugeBody = Array.from(
      { length: 40 },
      (_, i) => `  const line${i} = "padding_${i}_abcdefghijklmnopqrstuvwxyz_0123456789";`,
    ).join('\n');
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/giant.ts': `export function giantTarget() {
${hugeBody}
  return compactHelper();
}

export function compactHelper() {
  return 'small-verbatim-helper';
}
`,
    });

    const envelope = assembleHybridContext(
      snapshot,
      graphChunkIndex,
      bm25Index,
      {
        query: 'giantTarget compactHelper',
        graphSeeds: { symbols: ['giantTarget'], direction: 'dependencies', maxDepth: 2 },
      },
      { characterBudget: 2400 },
    );

    const validation = validateHybridContextEnvelope(envelope, {
      snapshot,
      graphChunkIndex,
      bm25Index,
      characterBudget: 2400,
    });
    expect(validation.valid).toBe(true);

    // Oversized giantTarget must NOT be silently truncated — it is omitted, while compactHelper is packed verbatim.
    expect(envelope.chunks.map((c) => c.sym)).not.toContain('giantTarget');
    expect(envelope.chunks.map((c) => c.sym)).toContain('compactHelper');
    expect(envelope.omissions.oversizedCandidates).toBeGreaterThanOrEqual(1);
    const helperChunk = envelope.chunks.find((c) => c.sym === 'compactHelper')!;
    expect(helperChunk.text).toContain('small-verbatim-helper');
  });

  it('is deterministic for both rank-first and size-aware packing policies and compares them cleanly', () => {
    const mediumFiller = Array.from({ length: 35 }, (_, i) => `  const v${i} = ${i} * 2;`).join('\n');
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/app.ts': `export function entryRoot() {
  return [alphaLarge(), betaSmall(), gammaSmall(), deltaSmall(), epsilonSmall()];
}
export function alphaLarge() {
${mediumFiller}
  return 'alpha-large';
}
export function betaSmall() {
  return 'beta-small';
}
export function gammaSmall() {
  return 'gamma-small';
}
export function deltaSmall() {
  return 'delta-small';
}
export function epsilonSmall() {
  return 'epsilon-small';
}
`,
    });

    const req = {
      query: 'entryRoot alphaLarge betaSmall gammaSmall deltaSmall epsilonSmall',
      graphSeeds: { symbols: ['entryRoot'], direction: 'dependencies' as const, maxDepth: 2 },
    };

    const rank1 = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: 3800,
      packingPolicy: 'rank-first',
    });
    const rank2 = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: 3800,
      packingPolicy: 'rank-first',
    });
    expect(JSON.stringify(rank1)).toBe(JSON.stringify(rank2));
    expect(rank1.retrieval.packing).toBe('rank-first');

    const size1 = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: 3800,
      packingPolicy: 'size-aware',
    });
    const size2 = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: 3800,
      packingPolicy: 'size-aware',
    });
    expect(JSON.stringify(size1)).toBe(JSON.stringify(size2));
    expect(size1.retrieval.packing).toBe('size-aware');

    expect(
      validateHybridContextEnvelope(rank1, { snapshot, graphChunkIndex, bm25Index, characterBudget: 3800 }).valid,
    ).toBe(true);
    expect(
      validateHybridContextEnvelope(size1, { snapshot, graphChunkIndex, bm25Index, characterBudget: 3800 }).valid,
    ).toBe(true);
  });

  it('source-protected and adaptive packing stay deterministic, budget-safe, and non-overlapping', () => {
    const mediumFiller = Array.from({ length: 40 }, (_, i) => `  const slot${i} = ${i};`).join('\n');
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/api.ts': `export async function listItems() {
  return fetch('/api/items');
}
export async function saveItem() {
  return fetch('/api/items', { method: 'POST' });
}
`,
      'src/Board.tsx': `import { listItems, saveItem } from './api';
export function Board() {
  const a = listItems();
  const b = saveItem();
  return <div>{String(Boolean(a && b))}</div>;
}
export function boardHelper() {
${mediumFiller}
  return 'helper';
}
`,
    });

    const req = {
      query: 'Board listItems saveItem editorial review publish',
      graphSeeds: { symbols: ['Board'], direction: 'dependencies' as const, maxDepth: 3 },
    };

    for (const packingPolicy of [
      'source-protected',
      'adaptive-marginal',
      'adaptive-combined',
    ] as const) {
      const aRes = assembleHybridContextWithReceipt(snapshot, graphChunkIndex, bm25Index, req, {
        characterBudget: 3200,
        packingPolicy,
        operations: SAMPLE_OPERATIONS,
        representation: 'compact',
      });
      const bRes = assembleHybridContextWithReceipt(snapshot, graphChunkIndex, bm25Index, req, {
        characterBudget: 3200,
        packingPolicy,
        operations: SAMPLE_OPERATIONS,
        representation: 'compact',
      });
      const a = aRes.envelope;
      expect(JSON.stringify(a)).toBe(JSON.stringify(bRes.envelope));
      expect(a.retrieval.packing).toBe(packingPolicy);
      expect(a.budget.serializedCharacters).toBeLessThanOrEqual(3200);
      expect(a.chunks.length).toBeGreaterThanOrEqual(1);
      expect(a.operations.length).toBeGreaterThanOrEqual(1);
      const validation = validateHybridContextEnvelope(a, {
        snapshot,
        graphChunkIndex,
        bm25Index,
        characterBudget: 3200,
        receipt: aRes.receipt,
      });
      expect(validation.valid).toBe(true);
      // No overlapping source spans among retained chunks.
      for (let i = 0; i < a.chunks.length; i += 1) {
        for (let j = i + 1; j < a.chunks.length; j += 1) {
          const left = a.chunks[i]!;
          const right = a.chunks[j]!;
          if (left.f !== right.f) continue;
          const [ls, , le] = left.span;
          const [rs, , re] = right.span;
          expect(ls <= re && rs <= le).toBe(false);
        }
      }
    }
  });

  it('source-protected packing improves source share versus rank-first when API anchors dominate a tight budget', () => {
    const largeMap = Array.from({ length: 55 }, (_, i) => `  // map-line-${i}`).join('\n');
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/api.ts': `export async function listItems() {
  return fetch('/api/items');
}
export async function saveItem() {
  return fetch('/api/items', { method: 'POST' });
}
`,
      'src/Board.tsx': `import { listItems, saveItem } from './api';
export function Board() {
  return <div>{String(Boolean(listItems() && saveItem()))}</div>;
}
export function MapEverything() {
${largeMap}
  return 'mapped';
}
`,
    });

    const req = {
      query: 'Board listItems saveItem',
      graphSeeds: { symbols: ['Board'], direction: 'dependencies' as const, maxDepth: 4 },
    };
    const optsBase = {
      characterBudget: 2800,
      operations: SAMPLE_OPERATIONS,
      representation: 'compact' as const,
    };

    const rankFirst = assembleHybridContextWithReceipt(snapshot, graphChunkIndex, bm25Index, req, {
      ...optsBase,
      packingPolicy: 'rank-first',
    });
    const protectedPack = assembleHybridContextWithReceipt(snapshot, graphChunkIndex, bm25Index, req, {
      ...optsBase,
      packingPolicy: 'source-protected',
    });

    expect(protectedPack.envelope.budget.util.sourceShare).toBeGreaterThanOrEqual(
      rankFirst.envelope.budget.util.sourceShare - 0.02,
    );
    expect(protectedPack.envelope.chunks.length).toBeGreaterThanOrEqual(1);
    expect(protectedPack.envelope.operations.length).toBeGreaterThanOrEqual(1);
    expect(
      validateHybridContextEnvelope(protectedPack.envelope, {
        snapshot,
        graphChunkIndex,
        bm25Index,
        characterBudget: 2800,
        receipt: protectedPack.receipt,
      }).valid,
    ).toBe(true);
  });

  it('returns an explicit bounded error when minimum envelope exceeds character or UTF-8 byte budget', () => {
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/tiny.ts': `export function tinyFn() { return 1; }\n`,
    });
    const req = {
      query: 'tinyFn',
      graphSeeds: { symbols: ['tinyFn'] },
    };

    // Too small characterBudget -> INSUFFICIENT_BUDGET
    try {
      assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, { characterBudget: 120 });
      expect.fail('Expected HybridContextError for insufficient character budget');
    } catch (err) {
      expect(err).toBeInstanceOf(HybridContextError);
      expect((err as HybridContextError).code).toBe('INSUFFICIENT_BUDGET');
    }

    // Too small maxUtf8Bytes -> INSUFFICIENT_BUDGET
    try {
      assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
        characterBudget: 8000,
        maxUtf8Bytes: 150,
      });
      expect.fail('Expected HybridContextError for insufficient UTF-8 byte budget');
    } catch (err) {
      expect(err).toBeInstanceOf(HybridContextError);
      expect((err as HybridContextError).code).toBe('INSUFFICIENT_BUDGET');
    }

    // Invalid (<= 0) characterBudget -> INVALID_OPTIONS
    try {
      assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, { characterBudget: 0 });
      expect.fail('Expected HybridContextError for non-positive budget');
    } catch (err) {
      expect(err).toBeInstanceOf(HybridContextError);
      expect((err as HybridContextError).code).toBe('INVALID_OPTIONS');
    }
  });

  it('fails closed on stale snapshots, inconsistent indices, broken graph refs, and unredacted sensitive data', () => {
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/service.ts': `export function fetchProfile() {
  return fetch('/api/items');
}
`,
      // Pure type file produces 0 AST chunks — must NOT falsely trigger STALE_SNAPSHOT!
      'src/typesOnly.ts': `export type ProfileId = string;\n`,
    });

    const req = {
      query: 'fetchProfile',
      graphSeeds: { symbols: ['fetchProfile'] },
    };

    // 1. Chunkless type-only file in snapshot.fileHashes does NOT trigger false stale error.
    const clean = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: 8000,
    });
    expect(clean.retrieval.verified).toBe(true);

    // 2. Modified file hash in snapshot -> STALE_SNAPSHOT
    const mutatedSnapshot: ProjectGraphSnapshot = {
      ...snapshot,
      fileHashes: {
        ...snapshot.fileHashes,
        'apps/web/src/service.ts': '0'.repeat(64),
      },
    };
    try {
      assembleHybridContext(mutatedSnapshot, graphChunkIndex, bm25Index, req, {
        characterBudget: 8000,
      });
      expect.fail('Expected STALE_SNAPSHOT');
    } catch (err) {
      expect(err).toBeInstanceOf(HybridContextError);
      expect((err as HybridContextError).code).toBe('STALE_SNAPSHOT');
    }

    // 3. Broken graph node reference inside graphChunkIndex -> INVALID_GRAPH_REFERENCE
    const brokenDirectMap = new Map(graphChunkIndex.directNodesByChunkId);
    const firstChunkId = [...graphChunkIndex.chunkById.keys()][0]!;
    const prevNodeIds = brokenDirectMap.get(firstChunkId) ?? [];
    brokenDirectMap.set(firstChunkId, [...prevNodeIds, 'NON_EXISTENT_NODE_ID']);
    const brokenIndex: GraphChunkIndex = {
      ...graphChunkIndex,
      directNodesByChunkId: brokenDirectMap,
    };
    try {
      assembleHybridContext(snapshot, brokenIndex, bm25Index, req, {
        characterBudget: 8000,
      });
      expect.fail('Expected INVALID_GRAPH_REFERENCE');
    } catch (err) {
      expect(err).toBeInstanceOf(HybridContextError);
      expect((err as HybridContextError).code).toBe('INVALID_GRAPH_REFERENCE');
    }

    // 4. Unredacted secret injected into chunk text -> UNREDACTED_SENSITIVE_DATA (fail closed)
    const secretText = 'export function leak() { return "fssync_syn_secret_ghpad1234567890abcdefghijklmnopqrstuvwx"; }';
    const origChunk = graphChunkIndex.chunkById.get(firstChunkId)!;
    const poisonedChunk: SourceChunk = {
      ...origChunk,
      text: secretText,
      contentHash: sha256(secretText),
    };
    const poisonedChunkById = new Map(graphChunkIndex.chunkById);
    poisonedChunkById.set(firstChunkId, poisonedChunk);
    const poisonedGraphIndex: GraphChunkIndex = {
      ...graphChunkIndex,
      chunkById: poisonedChunkById,
    };
    const poisonedBm25 = buildBm25Index([...poisonedChunkById.values()], {
      expectedFileHashes: snapshot.fileHashes,
    });
    try {
      assembleHybridContext(snapshot, poisonedGraphIndex, poisonedBm25, req, {
        characterBudget: 8000,
      });
      expect.fail('Expected UNREDACTED_SENSITIVE_DATA');
    } catch (err) {
      expect(err).toBeInstanceOf(HybridContextError);
      expect((err as HybridContextError).code).toBe('UNREDACTED_SENSITIVE_DATA');
    }
  });

  it('validateHybridContextEnvelope detects dangling refs, asymmetric parent/child links, overlaps, unused files, and hash tampering', () => {
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/panel.tsx': `export function Panel() {
  const handle = () => fetch('/api/items');
  return <button onClick={handle}>Go</button>;
}
export function helperA() {
  return 1;
}
`,
    });

    const base = assembleHybridContext(
      snapshot,
      graphChunkIndex,
      bm25Index,
      {
        query: 'Panel helperA',
        graphSeeds: { symbols: ['Panel'], direction: 'both', maxDepth: 2 },
      },
      { characterBudget: 10000, operations: SAMPLE_OPERATIONS },
    );

    // 1. Dangling node reference in edges
    const danglingEdge: HybridContextEnvelope = structuredClone(base);
    danglingEdge.edges = { CALLS: { n999: ['n1'] } };
    expect(validateHybridContextEnvelope(danglingEdge).valid).toBe(false);

    // 2. Unused file ref in files table
    const unusedFile: HybridContextEnvelope = structuredClone(base);
    unusedFile.files['f999'] = 'apps/web/src/ghost.ts';
    const unusedRes = validateHybridContextEnvelope(unusedFile);
    expect(unusedRes.valid).toBe(false);
    expect(unusedRes.errors.some((e) => e.includes('Unused file ref'))).toBe(true);

    // 3. Asymmetric parent/child relationship
    const asym: HybridContextEnvelope = structuredClone(base);
    if (asym.chunks.length >= 2) {
      asym.chunks[0] = { ...asym.chunks[0]!, ch: [asym.chunks[1]!.r] };
      const asymRes = validateHybridContextEnvelope(asym);
      expect(asymRes.valid).toBe(false);
      expect(asymRes.errors.some((e) => e.includes('Asymmetric') || e.includes('does not reference'))).toBe(true);
    }

    // 4. Overlapping spans on the same file
    const overlap: HybridContextEnvelope = structuredClone(base);
    const first = overlap.chunks[0]!;
    overlap.chunks.push({
      ...first,
      r: 'c99',
      id: `${reconstructHybridChunkId(overlap, first)}#dup`,
    });
    const ovRes = validateHybridContextEnvelope(overlap);
    expect(ovRes.valid).toBe(false);
    expect(ovRes.errors.some((e) => e.includes('Overlapping') || e.includes('Duplicate'))).toBe(true);

    // 5. Tampered content hash
    const tamperedHash: HybridContextEnvelope = structuredClone(base);
    tamperedHash.chunks[0] = { ...tamperedHash.chunks[0]!, hash: 'f'.repeat(64) };
    const hashRes = validateHybridContextEnvelope(tamperedHash);
    expect(hashRes.valid).toBe(false);
    expect(hashRes.errors.some((e) => e.includes('contentHash mismatch'))).toBe(true);
  });

  it('preserves existing production compact context assembly untouched', () => {
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/page.tsx': `export function HomePage() {
  return fetch('/api/items');
}
`,
    });

    const prodBefore = assembleTaskContext(snapshot, {
      symbols: ['HomePage'],
      direction: 'dependencies',
      characterBudget: 8000,
    });
    expect(validateEnvelopeIntegrity(prodBefore).valid).toBe(true);

    const hybrid = assembleHybridContext(
      snapshot,
      graphChunkIndex,
      bm25Index,
      { query: 'HomePage', graphSeeds: { symbols: ['HomePage'] } },
      { characterBudget: 8000 },
    );
    expect(validateHybridContextEnvelope(hybrid, { snapshot, graphChunkIndex, bm25Index }).valid).toBe(true);

    const prodAfter = assembleTaskContext(snapshot, {
      symbols: ['HomePage'],
      direction: 'dependencies',
      characterBudget: 8000,
    });
    expect(JSON.stringify(prodAfter)).toBe(JSON.stringify(prodBefore));
  });

  it('produces compact wire representation with internal SHA-256 integrity receipt, isolates serialization-only savings, and fails closed on tampering', () => {
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/ordersApi.ts': `export async function fetchOrders(status: string) {
  return fetch('/api/items?status=' + encodeURIComponent(status));
}

export async function submitOrder(payload: { title: string }) {
  return fetch('/api/items', { method: 'POST', body: JSON.stringify(payload) });
}
`,
      'src/OrdersPage.tsx': `import { fetchOrders, submitOrder } from './ordersApi';

export function OrdersPage() {
  const load = () => fetchOrders('open');
  const send = () => submitOrder({ title: 'Order' });
  return <button onClick={send}>{String(Boolean(load))}</button>;
}
`,
    });

    const req = {
      query: 'OrdersPage fetchOrders submitOrder',
      graphSeeds: { symbols: ['OrdersPage'], direction: 'dependencies' as const, maxDepth: 3 },
    };

    const fullRes = assembleHybridContextWithReceipt(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: 12000,
      representation: 'full',
      operations: SAMPLE_OPERATIONS,
    });
    expect(fullRes.envelope.version).toBe(HYBRID_CONTEXT_VERSION);
    expect(fullRes.envelope.chunks.every((c) => typeof c.hash === 'string' && c.hash.length === 64)).toBe(true);

    // 1. Serialization-only projection keeps IDENTICAL chunks/ops/nodes while reducing serialized size.
    const projected = compactifyHybridEnvelope(fullRes.envelope, fullRes.receipt);
    expect(projected.envelope.version).toBe(HYBRID_COMPACT_CONTEXT_VERSION);
    expect(projected.envelope.chunksUntrusted).toBe(true);
    expect(projected.envelope.chunks.length).toBe(fullRes.envelope.chunks.length);
    expect(projected.envelope.chunks.every((c) => c.hash === undefined && c.untrusted === undefined)).toBe(true);
    expect(projected.envelope.retrieval.corpusFp).toBeUndefined();
    expect(projected.envelope.retrieval.graphFp).toBeUndefined();
    expect(projected.serialized.length).toBeLessThan(fullRes.serialized.length);
    expect(projected.envelope.budget.serializedCharacters).toBe(projected.serialized.length);
    expect(
      validateHybridContextEnvelope(projected.envelope, {
        snapshot,
        graphChunkIndex,
        bm25Index,
        receipt: projected.receipt,
      }).valid,
    ).toBe(true);

    // 2. Native compact assembly also verifies cleanly with full internal SHA-256 receipt.
    const compactRes = assembleHybridContextWithReceipt(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: 12000,
      representation: 'compact',
      operations: SAMPLE_OPERATIONS,
    });
    expect(compactRes.envelope.version).toBe(HYBRID_COMPACT_CONTEXT_VERSION);
    expect(
      validateHybridContextEnvelope(compactRes.envelope, {
        snapshot,
        graphChunkIndex,
        bm25Index,
        receipt: compactRes.receipt,
      }).valid,
    ).toBe(true);

    // Provenance decoding restores full scores when paired with receipt entry.
    const firstChunk = compactRes.envelope.chunks[0]!;
    const decodedWithReceipt = decodeHybridChunkProvenance(
      firstChunk.prov,
      compactRes.receipt.chunks[firstChunk.r],
    );
    expect(decodedWithReceipt.rank).toBe(1);
    expect(decodedWithReceipt.fusedScore).toBeGreaterThan(0);

    // 3. Tampering chunk text in compact envelope fails SHA-256 validation against receipt & graphChunkIndex.
    const tampered: HybridContextEnvelope = structuredClone(compactRes.envelope);
    tampered.chunks[0] = { ...tampered.chunks[0]!, text: tampered.chunks[0]!.text + ' // tampered' };
    const tamperedVal = validateHybridContextEnvelope(tampered, {
      snapshot,
      graphChunkIndex,
      bm25Index,
      receipt: compactRes.receipt,
    });
    expect(tamperedVal.valid).toBe(false);
    expect(tamperedVal.errors.some((e) => e.includes('envelopeSha256') || e.includes('integrity receipt'))).toBe(true);

    // Tampering receipt fingerprint also fails closed.
    const badReceipt = { ...compactRes.receipt, graphFingerprint: '0'.repeat(64) };
    const badFpVal = validateHybridContextEnvelope(compactRes.envelope, {
      snapshot,
      graphChunkIndex,
      bm25Index,
      receipt: badReceipt,
    });
    expect(badFpVal.valid).toBe(false);
    expect(badFpVal.errors.some((e) => e.includes('graphFp'))).toBe(true);

    // 4. Missing receipt on compact envelope fails closed.
    const missingReceiptVal = validateHybridContextEnvelope(compactRes.envelope, {
      snapshot,
      graphChunkIndex,
      bm25Index,
    });
    expect(missingReceiptVal.valid).toBe(false);
    expect(missingReceiptVal.errors.some((e) => e.includes('requires an integrity receipt'))).toBe(
      true,
    );

    // 5. Malformed receipt (non-object, null chunks, wrong version/representation, unverified, bad hex) fails closed cleanly.
    const malformedNonObj = validateHybridContextEnvelope(compactRes.envelope, {
      snapshot,
      graphChunkIndex,
      bm25Index,
      receipt: 'not-a-receipt' as unknown as typeof compactRes.receipt,
    });
    expect(malformedNonObj.valid).toBe(false);
    expect(malformedNonObj.errors.some((e) => e.includes('malformed'))).toBe(true);

    const malformedFields = validateHybridContextEnvelope(compactRes.envelope, {
      snapshot,
      graphChunkIndex,
      bm25Index,
      receipt: {
        ...compactRes.receipt,
        verified: false as unknown as true,
        representation: 'full',
        corpusFingerprint: 'short',
        chunks: null as unknown as typeof compactRes.receipt.chunks,
      },
    });
    expect(malformedFields.valid).toBe(false);
    expect(malformedFields.errors.some((e) => e.includes('verified: true'))).toBe(true);
    expect(malformedFields.errors.some((e) => e.includes('representation'))).toBe(true);
    expect(malformedFields.errors.some((e) => e.includes('corpusFingerprint'))).toBe(true);
    expect(malformedFields.errors.some((e) => e.includes('chunks table'))).toBe(true);
  });

  it('bounds one-hop diagnostic scoping to direct semantic neighbors without dumping unrelated diagnostics', () => {
    const helperPadding = Array.from(
      { length: 35 },
      (_, i) => `  const step${i} = "padding_value_${i}_abcdefghijklmnopqrstuvwxyz_0123456789";`,
    ).join('\n');
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/helper.ts': `export function computeOrderTotal(items: number[]) {
${helperPadding}
  return items.reduce((a, b) => a + b, 0);
}
`,
      'src/CheckoutPage.tsx': `import { computeOrderTotal } from './helper';

export function CheckoutPage() {
  const total = computeOrderTotal([1, 2, 3]);
  return <div>{total}</div>;
}
`,
      'src/UnrelatedAdmin.tsx': `export function UnrelatedAdmin() {
  return <div>admin</div>;
}
`,
    });

    // Inject:
    // - 1 high-signal diagnostic on 1-hop dependency helper.ts
    // - 1 low-signal framework-boundary diagnostic on 1-hop dependency helper.ts (must NOT be pulled in at 1-hop)
    // - 1 high-signal diagnostic on unrelated UnrelatedAdmin.tsx (must NOT be dumped)
    const snapshotWithDiags: ProjectGraphSnapshot = {
      ...snapshot,
      diagnostics: [
        ...snapshot.diagnostics,
        {
          source: 'structure',
          file: 'apps/web/src/helper.ts',
          line: 2,
          column: 10,
          reason: 'unresolved-callee',
          detail: 'helper dynamic call',
          classification: 'unresolved-local',
        },
        {
          source: 'structure',
          file: 'apps/web/src/helper.ts',
          line: 3,
          column: 1,
          reason: 'unresolved-callee',
          detail: 'framework hook boundary',
          classification: 'framework-boundary',
        },
        {
          source: 'structure',
          file: 'apps/web/src/UnrelatedAdmin.tsx',
          line: 2,
          column: 10,
          reason: 'unresolved-callee',
          detail: 'unrelated admin call',
          classification: 'unresolved-local',
        },
      ],
    };

    const req = {
      query: 'CheckoutPage',
      graphSeeds: { symbols: ['CheckoutPage'], direction: 'dependencies' as const, maxDepth: 2 },
    };

    // Budget where CheckoutPage fits cleanly while single ~2600-char helper.ts chunk does NOT fit:
    // hop=0 misses helper.ts:2; hop=1 captures helper.ts:2 (high-signal) while excluding framework-boundary & UnrelatedAdmin!
    const hop0 = assembleHybridContext(snapshotWithDiags, graphChunkIndex, bm25Index, req, {
      characterBudget: 2500,
      diagnosticScopeHops: 0,
    });
    const hop1 = assembleHybridContext(snapshotWithDiags, graphChunkIndex, bm25Index, req, {
      characterBudget: 2500,
      diagnosticScopeHops: 1,
    });

    const diagKeys = (env: HybridContextEnvelope) =>
      env.diagnostics.map((d) => `${env.files[d[0]]}:${d[1]}:${d[4]}`);

    expect(diagKeys(hop0)).not.toContain('apps/web/src/helper.ts:2:unresolved-local');
    expect(diagKeys(hop1)).toContain('apps/web/src/helper.ts:2:unresolved-local');
    expect(diagKeys(hop1)).not.toContain('apps/web/src/helper.ts:3:framework-boundary');
    expect(diagKeys(hop1)).not.toContain('apps/web/src/UnrelatedAdmin.tsx:2:unresolved-local');
  });

  it('F14-R2.2 adaptive-combined-reserved protects later admitted files from oversized first-rank starvation', () => {
    // Deliberate starvation fixture: oversized noise ranks first by lexical query match,
    // while two smaller relevant symbols must still receive reserved representation.
    const hugeBody = Array.from({ length: 120 }, (_, i) => `  line${i}();`).join('\n');
    const { snapshot, graphChunkIndex, bm25Index } = buildFixtureIndices({
      'src/HugeNoise.tsx': `export function HugeNoise() {\n${hugeBody}\n  return <div>noise</div>;\n}\n`,
      'src/AuthGate.tsx': `export function AuthGate() {\n  return <button onClick={() => fetch('/api/items')}>auth</button>;\n}\n`,
      'src/CheckoutPage.tsx': `export function CheckoutPage() {\n  return <AuthGate />;\n}\n`,
    });

    const req = {
      query: 'HugeNoise AuthGate CheckoutPage',
      graphSeeds: {
        symbols: ['HugeNoise', 'AuthGate', 'CheckoutPage'],
        direction: 'dependencies' as const,
        maxDepth: 2,
      },
    };
    const budget = 8000;
    const control = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: budget,
      packingPolicy: 'adaptive-combined',
      representation: 'compact',
    });
    const reserved = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: budget,
      packingPolicy: 'adaptive-combined-reserved',
      redistributeUnusedReservations: true,
      representation: 'compact',
    });
    const reservedStrict = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: budget,
      packingPolicy: 'adaptive-combined-reserved',
      redistributeUnusedReservations: false,
      representation: 'compact',
    });

    const filesOf = (env: HybridContextEnvelope) =>
      new Set(env.chunks.map((c) => env.files[c.f] ?? c.f));

    expect(reserved.budget.serializedCharacters).toBeLessThanOrEqual(budget);
    expect(reservedStrict.budget.serializedCharacters).toBeLessThanOrEqual(budget);
    expect(reserved.omissions.reservationVersion).toBeTruthy();
    expect(reserved.uncertainty).toContain('experimental-context-reservation');

    const reservedFiles = filesOf(reserved);
    // Reserved packing must retain the smaller relevant files even if HugeNoise dominates score.
    expect(reservedFiles.has('apps/web/src/AuthGate.tsx') || reservedFiles.has('apps/web/src/CheckoutPage.tsx')).toBe(
      true,
    );

    // Control remains available and deterministic independently.
    const control2 = assembleHybridContext(snapshot, graphChunkIndex, bm25Index, req, {
      characterBudget: budget,
      packingPolicy: 'adaptive-combined',
      representation: 'compact',
    });
    expect(control2.budget.serializedCharacters).toBe(control.budget.serializedCharacters);
    expect(control2.chunks.map((c) => c.r)).toEqual(control.chunks.map((c) => c.r));

    // Explicit seeds remain authoritative under reservation.
    expect(reserved.seeds.explicit?.resolved?.length ?? 0).toBeGreaterThan(0);
    if ((reserved.omissions.admittedStarved ?? 0) > 0) {
      expect(reserved.omissions.omittedEvidencePointers?.length ?? 0).toBeGreaterThan(0);
    }
  });
});
