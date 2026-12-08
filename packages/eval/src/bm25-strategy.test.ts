import { createHash } from 'node:crypto';
import {
  buildGraphChunkIndex,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type ProjectGraphSnapshot,
  type SourceChunk,
} from '@fssync/core';
import { buildBm25Index } from '@fssync/retrieval';
import { describe, expect, it } from 'vitest';
import { createBm25LexicalStrategy, resolveFrozenBm25Query } from './bm25-strategy.js';
import { createGraphAssistedChunkStrategy } from './chunk-strategy.js';
import { compactMetadataStrategy, taskContextStrategy } from './strategies.js';
import type { EvalTask } from './types.js';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

describe('BM25 lexical evaluation strategy (@fssync/eval)', () => {
  it('evaluates pure BM25 independently from graph metadata and preserves existing strategies', () => {
    const fnText = 'export function searchItems(query: string) { return fetch(`/api/items?q=${query}`); }';
    const schemaText = 'export const searchSchema = z.object({ query: z.string().min(2) });';

    const fnChunk: SourceChunk = {
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      id: 'chunk:src/search.ts:function:searchItems:1:1-1:84',
      file: 'src/search.ts',
      kind: 'function',
      symbolName: 'searchItems',
      enclosingSymbol: null,
      span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 84 },
      text: fnText,
      contentHash: sha256(fnText),
      sourceFileHash: sha256('file:src/search.ts'),
      graphNodeIds: ['function:src/search.ts:1:1:searchItems'],
      parentChunkId: null,
      childChunkIds: [],
      completeness: 'complete',
      oversized: false,
      redacted: false,
      untrustedSourceData: true,
    };

    const orphanSchemaChunk: SourceChunk = {
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      id: 'chunk:src/searchSchema.ts:validation-schema:searchSchema:1:1-1:66',
      file: 'src/searchSchema.ts',
      kind: 'validation-schema',
      symbolName: 'searchSchema',
      enclosingSymbol: null,
      span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 66 },
      text: schemaText,
      contentHash: sha256(schemaText),
      sourceFileHash: sha256('file:src/searchSchema.ts'),
      graphNodeIds: [],
      parentChunkId: null,
      childChunkIds: [],
      completeness: 'complete',
      oversized: false,
      redacted: false,
      untrustedSourceData: true,
    };

    const snapshot: ProjectGraphSnapshot = {
      schemaVersion: '1.1.0',
      nodes: [
        {
          id: 'function:src/search.ts:1:1:searchItems',
          type: 'FUNCTION',
          name: 'searchItems',
          filePath: 'src/search.ts',
          location: { file: 'src/search.ts', line: 1, column: 1 },
          metadata: {},
        },
      ],
      edges: [],
      diagnostics: [],
      omissions: [],
      fileHashes: {
        'src/search.ts': sha256('file:src/search.ts'),
        'src/searchSchema.ts': sha256('file:src/searchSchema.ts'),
      },
      symbolSpans: [
        {
          nodeId: 'function:src/search.ts:1:1:searchItems',
          file: 'src/search.ts',
          startLine: 1,
          startColumn: 1,
          endLine: 1,
          endColumn: 84,
        },
      ],
    };

    const task: EvalTask = {
      id: 'search-validation-task',
      title: 'Search and validation schema',
      summary: 'Inspect search query and validation schema.',
      query: {
        description: 'search items query validation schema',
        symbols: ['searchItems'],
        direction: 'dependencies',
        maxDepth: 2,
        relation: 'semantic',
      },
      relevant: [],
      candidates: [],
      irrelevant: [],
      evidenceRequirements: [],
      incompleteLabelsNote: 'Synthetic test task',
    };

    expect(resolveFrozenBm25Query(task)).toBe('search items query validation schema');

    const bm25Index = buildBm25Index([fnChunk, orphanSchemaChunk]);
    const bm25Strategy = createBm25LexicalStrategy({ index: bm25Index });
    const bm25Res = bm25Strategy.retrieve({
      snapshot,
      operations: [],
      task,
      characterBudget: 8000,
    });

    // Pure BM25 retrieves both the graph-linked function and the orphan validation schema,
    // while keeping graph metadata metrics strictly empty (never conflating lexical with graph).
    expect(bm25Res.integrityCheck).toEqual({ valid: true, errors: [] });
    expect(bm25Res.returnedNodeCount).toBe(0);
    expect(bm25Res.returnedOperationUnits).toEqual([]);
    expect(bm25Res.returnedDiagnosticUnits).toEqual([]);
    expect(bm25Res.snippetTelemetry?.retained).toBe(2);
    expect(bm25Res.snippetTelemetry?.snippets.some((s) => s.file === 'src/searchSchema.ts')).toBe(
      true,
    );

    // Regression compatibility: existing graph-assisted chunk, v2, and compact strategies stay intact.
    const graphIndex = buildGraphChunkIndex(snapshot, [fnChunk, orphanSchemaChunk]);
    const graphChunkStrategy = createGraphAssistedChunkStrategy({ index: graphIndex });
    expect(
      graphChunkStrategy.retrieve({ snapshot, operations: [], task, characterBudget: 8000 })
        .integrityCheck,
    ).toEqual({ valid: true, errors: [] });
    expect(
      taskContextStrategy.retrieve({ snapshot, operations: [], task, characterBudget: 8000 })
        .integrityCheck,
    ).toEqual({ valid: true, errors: [] });
    expect(
      compactMetadataStrategy.retrieve({ snapshot, operations: [], task, characterBudget: 8000 })
        .integrityCheck,
    ).toEqual({ valid: true, errors: [] });
  });
});
