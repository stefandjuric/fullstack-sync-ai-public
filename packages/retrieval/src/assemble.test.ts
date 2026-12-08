import { createHash } from 'node:crypto';
import { SOURCE_CHUNK_SCHEMA_VERSION, type SourceChunk } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import { assembleBm25Context, validateBm25Envelope } from './assemble.js';
import { buildBm25Index } from './bm25.js';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeChunk(params: {
  id: string;
  file: string;
  startLine: number;
  endLine: number;
  text: string;
  symbolName?: string;
  kind?: SourceChunk['kind'];
  redacted?: boolean;
}): SourceChunk {
  return {
    schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
    id: params.id,
    file: params.file,
    kind: params.kind ?? 'function',
    symbolName: params.symbolName ?? null,
    enclosingSymbol: null,
    span: { startLine: params.startLine, startColumn: 1, endLine: params.endLine, endColumn: 30 },
    text: params.text,
    contentHash: sha256(params.text),
    sourceFileHash: sha256(`file:${params.file}`),
    graphNodeIds: [],
    parentChunkId: null,
    childChunkIds: [],
    completeness: 'complete',
    oversized: false,
    redacted: params.redacted ?? false,
    untrustedSourceData: true,
  };
}

describe('Budget-aware BM25 context assembly (@fssync/retrieval)', () => {
  it('enforces exact character and multi-byte UTF-8 byte budgets with zero silent truncation', () => {
    // Include multi-byte UTF-8 characters (Cyrillic / emoji / accented Latin) so UTF-8 bytes > UTF-16 chars.
    const c1 = makeChunk({
      id: 'c1',
      file: 'src/editor.ts',
      startLine: 1,
      endLine: 10,
      symbolName: 'persistContent',
      text: `export function persistContent() {\n  // Наслов прегледа — čuvanje sadržaja\n  return "persistContent";\n}`,
    });
    const c2 = makeChunk({
      id: 'c2',
      file: 'src/editor.ts',
      startLine: 20,
      endLine: 40,
      symbolName: 'serializeForm',
      text: `export function serializeForm() {\n  return "${'persist '.repeat(220)}";\n}`,
    });
    const c3 = makeChunk({
      id: 'c3',
      file: 'src/validation.ts',
      startLine: 1,
      endLine: 8,
      kind: 'validation-schema',
      symbolName: 'contentSchema',
      text: `export const contentSchema = z.object({ title: z.string() }); // persist`,
    });

    const index = buildBm25Index([c1, c2, c3]);

    // Tight budget fits c1 + c3 (or c1 only) while omitting oversized c2 completely (no truncation).
    const tightBudget = 2200;
    const env = assembleBm25Context(index, 'persist content schema', {
      characterBudget: tightBudget,
    });
    const json = JSON.stringify(env);

    expect(json.length).toBeLessThanOrEqual(tightBudget);
    expect(Buffer.byteLength(json, 'utf8')).toBeLessThanOrEqual(tightBudget);
    expect(validateBm25Envelope(env)).toEqual({ valid: true, errors: [] });
    expect(env.retrieval.budgetTruncated).toBe(true);
    expect(env.retrieval.omittedByBudget).toBeGreaterThanOrEqual(1);

    // Every retained chunk matches its exact original text & contentHash (zero silent truncation).
    for (const retained of env.chunks) {
      const original = index.documentByChunkId.get(retained.id)!.chunk;
      expect(retained.text).toBe(original.text);
      expect(retained.hash).toBe(original.contentHash);
      expect(retained.untrusted).toBe(true);
    }

    // Determinism: repeated assembly is byte-identical.
    const env2 = assembleBm25Context(index, 'persist content schema', {
      characterBudget: tightBudget,
    });
    expect(JSON.stringify(env2)).toBe(json);
  });

  it('prevents duplicate/overlapping source coverage in strict BM25 rank order', () => {
    const outer = makeChunk({
      id: 'outer',
      file: 'src/page.tsx',
      startLine: 1,
      endLine: 30,
      symbolName: 'Page',
      text: 'export function Page() { return rollbackRemoval(); }',
    });
    const inner = makeChunk({
      id: 'inner',
      file: 'src/page.tsx',
      startLine: 5,
      endLine: 15,
      symbolName: 'rollbackRemoval',
      text: 'function rollbackRemoval() { return rollbackRemoval; }',
    });

    const index = buildBm25Index([outer, inner]);
    const env = assembleBm25Context(index, 'rollbackRemoval', { characterBudget: 16000 });

    expect(validateBm25Envelope(env)).toEqual({ valid: true, errors: [] });
    expect(env.chunks).toHaveLength(1);
    expect(env.chunks[0]!.id).toBe('inner');
    expect(env.retrieval.omittedByOverlap).toBe(1);
  });
});
