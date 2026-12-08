import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  GRAPH_CHUNK_INDEX_VERSION,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type ProjectGraphSnapshot,
  type SourceChunk,
} from './index.js';

function makeProject(files: Record<string, string>, openapiPaths: Record<string, unknown> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-gci-'));
  const frontend = path.join(root, 'apps/web');
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(frontend, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  fs.writeFileSync(
    path.join(root, 'openapi.json'),
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'Test', version: '1.0.0' },
      paths: openapiPaths,
    }),
  );
  const config = {
    frontend: { root: './apps/web' },
    backend: { openapi: './openapi.json' },
  };
  return { root, frontend, config };
}

function syntheticChunk(overrides: Partial<SourceChunk> & { id: string; file: string; text: string }): SourceChunk {
  return {
    schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
    kind: 'function',
    symbolName: 'fn',
    enclosingSymbol: null,
    span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: overrides.text.length },
    contentHash: createHash('sha256').update(overrides.text, 'utf8').digest('hex'),
    sourceFileHash: null,
    graphNodeIds: [],
    parentChunkId: null,
    childChunkIds: [],
    completeness: 'complete',
    oversized: false,
    redacted: false,
    untrustedSourceData: true,
    ...overrides,
  };
}

describe('Graph-chunk bidirectional index (@fssync/core)', () => {
  it('supports bidirectional direct/inherited lookup, API_OPERATION linkage, file/enclosing-symbol lookup, and orphan detection', () => {
    const bodyLines = Array.from({ length: 18 }, (_, i) => `  const item${i} = ${i};`).join('\n');
    const { root, config } = makeProject(
      {
        'src/page.tsx': `import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';

export const pageSchema = z.object({ title: z.string().min(1) });

export function DemoPage() {
${bodyLines}
  const submit = useMutation({
    mutationFn: () => fetch('/api/posts', { method: 'POST' }),
  });
  return (
    <div>
      <button type="button" onClick={() => submit.mutate()}>Save</button>
    </div>
  );
}
`,
      },
      {
        '/api/posts': {
          post: {
            operationId: 'createPost',
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    );

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const chunkRes = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
      chunkOptions: { maxChunkLines: 14, maxChunkChars: 600 },
    });
    const index = buildGraphChunkIndex(snapshot, chunkRes.chunks);

    expect(index.version).toBe(GRAPH_CHUNK_INDEX_VERSION);
    expect(index.diagnostics.invalidReferences).toEqual([]);

    // 1. Direct vs inherited lookup on decomposed component
    const pageNode = snapshot.nodes.find((n) => n.name === 'DemoPage')!;
    const directOnly = index.getChunksForNode(pageNode.id, { includeInherited: false });
    const withInherited = index.getChunksForNode(pageNode.id, { includeInherited: true });
    expect(directOnly.length).toBe(1);
    expect(directOnly[0]!.association).toBe('direct');
    expect(withInherited.length).toBeGreaterThan(directOnly.length);
    expect(withInherited.some((e) => e.association === 'inherited')).toBe(true);

    // 2. Inherited child reports directNodeIds=[], inheritedNodeIds=[pageNode.id]
    const inheritedEntry = withInherited.find((e) => e.association === 'inherited')!;
    const inheritedLookup = index.getNodesForChunk(inheritedEntry.chunkId);
    expect(inheritedLookup).toMatchObject({
      classification: 'inherited',
      directNodeIds: [],
      inheritedFromChunkId: directOnly[0]!.chunkId,
    });
    expect(inheritedLookup!.inheritedNodeIds).toContain(pageNode.id);

    // 3. Module-level validation schema is explicitly an orphan (separate moduleNodeId, NOT fabricated symbol link)
    const schemaChunk = chunkRes.chunks.find((c) => c.symbolName === 'pageSchema')!;
    expect(index.diagnostics.orphanChunkIds).toContain(schemaChunk.id);
    const schemaLookup = index.getNodesForChunk(schemaChunk.id);
    expect(schemaLookup).toMatchObject({
      classification: 'orphan',
      directNodeIds: [],
      inheritedNodeIds: [],
      inheritedFromChunkId: null,
      moduleNodeId: `module:${schemaChunk.file}`,
    });

    // 4. API_OPERATION -> API_CALL -> SourceChunk linkage via CONSUMES_API
    const opLinks = index.getChunksForOperation('operation:POST /api/posts');
    expect(opLinks).toHaveLength(1);
    expect(opLinks[0]!.association).toBe('direct');
    expect(index.chunkById.get(opLinks[0]!.chunkId)?.symbolName).toBe('submit');

    // 5. File & enclosing-symbol lookup
    expect(index.getChunksInFile(schemaChunk.file).length).toBe(chunkRes.chunks.length);
    expect(index.getChunksByEnclosingSymbol(schemaChunk.file, 'DemoPage').length).toBeGreaterThan(0);

    // 6. Parent/child ancestor & descendant navigation
    const headerId = directOnly[0]!.chunkId;
    const descendants = index.getDescendants(headerId);
    expect(descendants.length).toBeGreaterThan(0);
    const ancestors = index.getAncestors(inheritedEntry.chunkId);
    expect(ancestors[0]!.id).toBe(headerId);
  });

  it('reports ambiguous ownership, invalid graph/parent/child references, and handles cycles safely', () => {
    const snapshot: Pick<ProjectGraphSnapshot, 'nodes' | 'edges'> = {
      nodes: [
        {
          id: 'function:src/a.ts:1:1:alpha',
          type: 'FUNCTION',
          name: 'alpha',
          filePath: 'src/a.ts',
          location: { line: 1, column: 1 },
        },
        {
          id: 'function:src/a.ts:2:1:beta',
          type: 'FUNCTION',
          name: 'beta',
          filePath: 'src/a.ts',
          location: { line: 2, column: 1 },
        },
      ],
      edges: [],
    };

    const ambiguousChunk = syntheticChunk({
      id: 'chunk:src/a.ts:function:both:1:1-2:10',
      file: 'src/a.ts',
      text: 'function alpha(){}\nfunction beta(){}',
      graphNodeIds: [
        'function:src/a.ts:1:1:alpha',
        'function:src/a.ts:2:1:beta',
        'function:src/a.ts:99:1:missingNode',
      ],
      parentChunkId: 'chunk:src/a.ts:missing-parent',
      childChunkIds: ['chunk:src/a.ts:missing-child'],
    });

    // Cyclic parent/child pair (must not infinite-loop)
    const cycA = syntheticChunk({
      id: 'chunk:src/a.ts:variable:cycA:4:1-4:10',
      file: 'src/a.ts',
      text: 'const a=1;',
      span: { startLine: 4, startColumn: 1, endLine: 4, endColumn: 10 },
      parentChunkId: 'chunk:src/a.ts:variable:cycB:5:1-5:10',
      childChunkIds: ['chunk:src/a.ts:variable:cycB:5:1-5:10'],
    });
    const cycB = syntheticChunk({
      id: 'chunk:src/a.ts:variable:cycB:5:1-5:10',
      file: 'src/a.ts',
      text: 'const b=2;',
      span: { startLine: 5, startColumn: 1, endLine: 5, endColumn: 10 },
      parentChunkId: 'chunk:src/a.ts:variable:cycA:4:1-4:10',
      childChunkIds: ['chunk:src/a.ts:variable:cycA:4:1-4:10'],
    });

    const index = buildGraphChunkIndex(snapshot, [ambiguousChunk, cycA, cycB]);

    expect(index.diagnostics.ambiguousOwnership).toHaveLength(1);
    expect(index.diagnostics.ambiguousOwnership[0]!.chunkId).toBe(ambiguousChunk.id);
    expect(index.diagnostics.ambiguousOwnership[0]!.symbolNodeIds).toEqual([
      'function:src/a.ts:1:1:alpha',
      'function:src/a.ts:2:1:beta',
    ]);

    expect(index.diagnostics.invalidReferences).toEqual([
      {
        chunkId: ambiguousChunk.id,
        refType: 'child-chunk',
        targetId: 'chunk:src/a.ts:missing-child',
        reason: 'missing',
      },
      {
        chunkId: ambiguousChunk.id,
        refType: 'graph-node',
        targetId: 'function:src/a.ts:99:1:missingNode',
        reason: 'missing',
      },
      {
        chunkId: ambiguousChunk.id,
        refType: 'parent-chunk',
        targetId: 'chunk:src/a.ts:missing-parent',
        reason: 'missing',
      },
      {
        chunkId: cycA.id,
        refType: 'parent-chunk',
        targetId: cycB.id,
        reason: 'parent-cycle',
      },
      {
        chunkId: cycB.id,
        refType: 'parent-chunk',
        targetId: cycA.id,
        reason: 'parent-cycle',
      },
    ]);

    // Cycle-safe ancestor/descendant traversal terminates deterministically
    expect(index.getAncestors(cycA.id).map((c) => c.id)).toEqual([cycB.id]);
    expect(index.getDescendants(cycA.id, 5).map((c) => c.id)).toEqual([cycB.id]);
    expect(index.getNodesForChunk('chunk:does-not-exist')).toBeNull();
  });

  it('detects DTO/TEST ownership ambiguity, asymmetric parent/child references, 2-node cycles, both CONSUMES_API directions, and reversed-input determinism', () => {
    const snapshot: Pick<ProjectGraphSnapshot, 'nodes' | 'edges'> = {
      nodes: [
        { id: 'dto:src/a.ts:1:1:UserDto', type: 'DTO', name: 'UserDto', filePath: 'src/a.ts', location: { line: 1, column: 1 } },
        { id: 'test:src/a.ts:2:1:UserTest', type: 'TEST', name: 'UserTest', filePath: 'src/a.ts', location: { line: 2, column: 1 } },
        { id: 'function:src/a.ts:3:1:fnA', type: 'FUNCTION', name: 'fnA', filePath: 'src/a.ts', location: { line: 3, column: 1 } },
        { id: 'call:src/a.ts:31:3:GET:/api/one', type: 'API_CALL', name: 'GET /api/one', filePath: 'src/a.ts', location: { line: 31, column: 3 } },
        { id: 'call:src/a.ts:32:3:POST:/api/two', type: 'API_CALL', name: 'POST /api/two', filePath: 'src/a.ts', location: { line: 32, column: 3 } },
        { id: 'operation:GET /api/one', type: 'API_OPERATION', name: 'GET /api/one' },
        { id: 'operation:POST /api/two', type: 'API_OPERATION', name: 'POST /api/two' },
      ],
      edges: [
        { source: 'operation:GET /api/one', target: 'call:src/a.ts:31:3:GET:/api/one', type: 'CONSUMES_API' },
        { source: 'call:src/a.ts:32:3:POST:/api/two', target: 'operation:POST /api/two', type: 'CONSUMES_API' },
      ],
    };

    const chunks: SourceChunk[] = [
      syntheticChunk({
        id: 'c:dt',
        file: 'src/a.ts',
        text: 'type UserDto={}; test();',
        graphNodeIds: ['dto:src/a.ts:1:1:UserDto', 'test:src/a.ts:2:1:UserTest', 'function:src/a.ts:3:1:fnA'],
      }),
      syntheticChunk({
        id: 'c:p1',
        file: 'src/a.ts',
        text: 'p1',
        span: { startLine: 10, startColumn: 1, endLine: 10, endColumn: 2 },
        childChunkIds: ['c:c1'],
      }),
      syntheticChunk({
        id: 'c:c1',
        file: 'src/a.ts',
        text: 'c1',
        span: { startLine: 11, startColumn: 1, endLine: 11, endColumn: 2 },
        parentChunkId: null,
      }),
      syntheticChunk({
        id: 'c:p2',
        file: 'src/a.ts',
        text: 'p2',
        span: { startLine: 12, startColumn: 1, endLine: 12, endColumn: 2 },
        childChunkIds: [],
      }),
      syntheticChunk({
        id: 'c:c2',
        file: 'src/a.ts',
        text: 'c2',
        span: { startLine: 13, startColumn: 1, endLine: 13, endColumn: 2 },
        parentChunkId: 'c:p2',
      }),
      syntheticChunk({
        id: 'c:k1',
        file: 'src/a.ts',
        kind: 'query-config',
        enclosingSymbol: 'BigComp',
        text: 'useQuery(one)',
        span: { startLine: 31, startColumn: 1, endLine: 31, endColumn: 13 },
        graphNodeIds: ['call:src/a.ts:31:3:GET:/api/one'],
      }),
      syntheticChunk({
        id: 'c:k2',
        file: 'src/a.ts',
        kind: 'mutation-config',
        enclosingSymbol: 'BigComp',
        text: 'useMutation(two)',
        span: { startLine: 32, startColumn: 1, endLine: 32, endColumn: 16 },
        graphNodeIds: ['call:src/a.ts:32:3:POST:/api/two'],
      }),
    ];

    const idxForward = buildGraphChunkIndex(snapshot, chunks);
    const idxReversed = buildGraphChunkIndex(
      { nodes: [...snapshot.nodes].reverse(), edges: [...snapshot.edges].reverse() },
      [...chunks].reverse(),
    );

    // DTO + TEST + FUNCTION participate in ambiguity diagnostics
    expect(idxForward.diagnostics.ambiguousOwnership).toHaveLength(1);
    expect(idxForward.diagnostics.ambiguousOwnership[0]!.symbolNodeIds).toEqual([
      'dto:src/a.ts:1:1:UserDto',
      'function:src/a.ts:3:1:fnA',
      'test:src/a.ts:2:1:UserTest',
    ]);

    // Asymmetric parent/child references are explicitly reported and follow canonical symmetry
    expect(idxForward.diagnostics.invalidReferences).toEqual([
      { chunkId: 'c:c2', refType: 'parent-chunk', targetId: 'c:p2', reason: 'asymmetric-parent' },
      { chunkId: 'c:p1', refType: 'child-chunk', targetId: 'c:c1', reason: 'asymmetric-child' },
    ]);
    expect(idxForward.childrenByChunkId.get('c:p1')).toEqual([]);
    expect(idxForward.parentByChunkId.get('c:c2')).toBe('c:p2');
    expect(idxForward.childrenByChunkId.get('c:p2')).toEqual(['c:c2']);

    // Both CONSUMES_API edge directions link to callsite chunks
    expect(idxForward.getChunksForOperation('operation:GET /api/one').map((l) => l.chunkId)).toEqual(['c:k1']);
    expect(idxForward.getChunksForOperation('operation:POST /api/two').map((l) => l.chunkId)).toEqual(['c:k2']);

    // 2-arity enclosing symbol lookup
    expect(idxForward.getChunksByEnclosingSymbol.length).toBe(2);
    expect(idxForward.getChunksByEnclosingSymbol('src/a.ts', 'BigComp').map((c) => c.id)).toEqual(['c:k1', 'c:k2']);

    // Reversed-input determinism
    expect(idxForward.diagnostics).toEqual(idxReversed.diagnostics);
    expect(idxForward.summary).toEqual(idxReversed.summary);
  });

  it('keeps same-line declarations cleanly separated in bidirectional node<->chunk lookups', () => {
    const { root, config } = makeProject({
      'src/same.ts': 'export function one() { return 1; } export function two() { return 2; }\n',
    });
    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const chunkRes = extractProjectSourceChunks({ projectRoot: root, config, graphSnapshot: snapshot });
    const index = buildGraphChunkIndex(snapshot, chunkRes.chunks);

    const nodeOne = snapshot.nodes.find((n) => n.name === 'one')!;
    const nodeTwo = snapshot.nodes.find((n) => n.name === 'two')!;
    const chunksOne = index.getChunksForNode(nodeOne.id);
    const chunksTwo = index.getChunksForNode(nodeTwo.id);

    expect(chunksOne).toHaveLength(1);
    expect(chunksTwo).toHaveLength(1);
    expect(chunksOne[0]!.chunkId).not.toBe(chunksTwo[0]!.chunkId);
    expect(index.diagnostics.ambiguousOwnership).toEqual([]);
  });

  it('verifies exact deterministic direct/inherited/orphan/operation breakdown on a multi-file React + OpenAPI fixture', () => {
    const filler = Array.from({ length: 50 }, (_, i) => `  const line${i} = ${i};`).join('\n');
    const { root, config } = makeProject(
      {
        'src/api/categories.ts': `export async function fetchCategories() {
  return fetch('/api/categories');
}
export async function createCategory(name: string) {
  return fetch('/api/categories', { method: 'POST', body: JSON.stringify({ name }) });
}
export async function deleteCategory(id: string) {
  return fetch(\`/api/categories/\${id}\`, { method: 'DELETE' });
}
`,
        'src/pages/CategoriesPage.tsx': `import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { createCategory, deleteCategory, fetchCategories } from '../api/categories';

const categorySchema = z.object({ name: z.string().min(1) });

export function CategoriesPage() {
${filler}
  const list = useQuery({ queryKey: ['categories'], queryFn: fetchCategories });
  const create = useMutation({ mutationFn: createCategory });
  const remove = useMutation({ mutationFn: deleteCategory });
  return (
    <section>
      <span>{list.isLoading ? 'loading' : 'ready'}</span>
      <button type="button" onClick={() => create.mutate('Tech')}>Create</button>
      <button type="button" onClick={() => remove.mutate('1')}>Delete</button>
    </section>
  );
}
`,
      },
      {
        '/api/categories': {
          get: { operationId: 'listCategories', responses: { '200': { description: 'ok' } } },
          post: { operationId: 'createCategory', responses: { '201': { description: 'created' } } },
        },
        '/api/categories/{id}': {
          delete: { operationId: 'deleteCategory', responses: { '204': { description: 'deleted' } } },
        },
      },
    );

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const chunkRes = extractProjectSourceChunks({ projectRoot: root, config, graphSnapshot: snapshot });
    const index = buildGraphChunkIndex(snapshot, chunkRes.chunks);

    // Every chunk is cleanly partitioned into direct, inherited, or orphan with zero invalid refs
    expect(index.summary.invalidReferenceCount).toBe(0);
    expect(index.summary.totalChunks).toBe(
      index.summary.directLinkedChunks +
        index.summary.inheritedLinkedChunks +
        index.summary.orphanChunks,
    );
    expect(index.summary.directLinkedChunks).toBeGreaterThanOrEqual(4);
    expect(index.summary.inheritedLinkedChunks).toBeGreaterThanOrEqual(3);
    expect(index.summary.orphanChunks).toBeGreaterThanOrEqual(1);
    expect(index.summary.ambiguousOwnershipChunks).toBe(0);
    expect(index.summary.operationsLinkedCount).toBe(3);

    // Repeat determinism check
    const chunkRes2 = extractProjectSourceChunks({ projectRoot: root, config, graphSnapshot: snapshot });
    const index2 = buildGraphChunkIndex(snapshot, chunkRes2.chunks);
    expect(index2.summary).toEqual(index.summary);
  });
});
