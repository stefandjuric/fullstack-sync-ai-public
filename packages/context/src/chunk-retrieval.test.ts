import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type ProjectGraphSnapshot,
  type SourceChunk,
} from '@fssync/core';
import {
  assembleTaskContext,
  retrieveGraphAssistedChunks,
  TaskContextError,
  validateCompactEnvelopeIntegrity,
  validateEnvelopeIntegrity,
  validateExperimentalChunkEnvelope,
} from './index.js';

function makeProject(files: Record<string, string>, openapiPaths: Record<string, unknown> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-ctx-chunk-'));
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

describe('Experimental graph-assisted AST chunk retrieval (@fssync/context)', () => {
  it('supports symbol, file, nodeId, and operation seeds with deterministic ordering, cycles, depth limits, and integrity', () => {
    const { root, config } = makeProject(
      {
        'src/helpers.ts': `export function stepA(x: number): number {
  return x > 0 ? stepB(x - 1) : 0;
}
export function stepB(x: number): number {
  return x > 0 ? stepA(x - 1) : 1;
}
`,
        'src/page.tsx': `import { useMutation } from '@tanstack/react-query';
import { stepA } from './helpers';

export function WorkflowPage({ id }: { id: string }) {
  const run = useMutation({
    mutationFn: () => fetch('/api/workflow', { method: 'POST' }),
  });
  const computed = stepA(3);
  return <button onClick={() => run.mutate()}>{computed}</button>;
}
`,
      },
      {
        '/api/workflow': {
          post: {
            operationId: 'runWorkflow',
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    );

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const chunkRes = extractProjectSourceChunks({ projectRoot: root, config, graphSnapshot: snapshot });
    const index = buildGraphChunkIndex(snapshot, chunkRes.chunks);

    // 1. Symbol seed + cycle safety + determinism
    const run1 = retrieveGraphAssistedChunks(snapshot, index, {
      symbols: ['WorkflowPage'],
      direction: 'dependencies',
      maxDepth: 4,
      relation: 'semantic',
      characterBudget: 32000,
    });
    const run2 = retrieveGraphAssistedChunks(snapshot, index, {
      symbols: ['WorkflowPage'],
      direction: 'dependencies',
      maxDepth: 4,
      relation: 'semantic',
      characterBudget: 32000,
    });
    expect(JSON.stringify(run1)).toBe(JSON.stringify(run2));
    expect(validateExperimentalChunkEnvelope(run1)).toEqual({ valid: true, errors: [] });
    expect(run1.chunks.some((c) => c.sym === 'WorkflowPage')).toBe(true);
    expect(run1.chunks.some((c) => c.sym === 'stepA')).toBe(true);
    expect(run1.chunks.some((c) => c.sym === 'stepB')).toBe(true);

    // 2. Depth limit stops before stepB when maxDepth = 1 from WorkflowPage
    const shallow = retrieveGraphAssistedChunks(snapshot, index, {
      symbols: ['WorkflowPage'],
      direction: 'dependencies',
      maxDepth: 1,
      relation: 'semantic',
      characterBudget: 32000,
    });
    expect(shallow.retrieval.boundedByDepth).toBe(true);
    expect(shallow.chunks.some((c) => c.sym === 'stepB')).toBe(false);

    // 3. File seed, nodeId seed, and operation seed
    const pageNode = snapshot.nodes.find((n) => n.name === 'WorkflowPage')!;
    const byNodeId = retrieveGraphAssistedChunks(snapshot, index, {
      nodeIds: [pageNode.id],
      direction: 'dependencies',
      maxDepth: 2,
      relation: 'semantic',
      characterBudget: 32000,
    });
    expect(byNodeId.chunks.some((c) => c.sym === 'WorkflowPage')).toBe(true);

    const byFile = retrieveGraphAssistedChunks(snapshot, index, {
      files: ['apps/web/src/helpers.ts'],
      direction: 'dependencies',
      maxDepth: 2,
      relation: 'semantic',
      characterBudget: 32000,
    });
    expect(byFile.chunks.some((c) => c.sym === 'stepA')).toBe(true);

    const byOp = retrieveGraphAssistedChunks(snapshot, index, {
      operations: [{ method: 'POST', path: '/api/workflow' }],
      direction: 'dependents',
      maxDepth: 2,
      relation: 'semantic',
      characterBudget: 32000,
    });
    expect(byOp.chunks.some((c) => c.assoc === 'operation-callsite')).toBe(true);
    expect(validateExperimentalChunkEnvelope(byOp)).toEqual({ valid: true, errors: [] });
  });

  it('enforces exact budget limits, never silently truncates chunks, and preserves relevant analysisOmissions ahead of lower-priority chunks', () => {
    const vars = Array.from({ length: 24 }, (_, i) => `  const item${i} = "${'z'.repeat(80)}";`).join(
      '\n',
    );
    const { root, config } = makeProject(
      {
        'src/BigPage.tsx': `import { useMutation } from '@tanstack/react-query';

export function BigPage({ id }: { id: string }) {
${vars}
  const dynamicCall = useMutation({
    mutationFn: (action: string) => fetch(\`/api/items/\${id}/\${action}\`, { method: 'POST' }),
  });
  return (
    <div>
      <button type="button" onClick={() => dynamicCall.mutate('go')}>{item0}</button>
    </div>
  );
}
`,
      },
      {
        '/api/items/{id}/approve': {
          post: { responses: { '200': { description: 'ok' } } },
        },
      },
    );

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const chunkRes = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
      chunkOptions: { maxChunkLines: 14, maxChunkChars: 700 },
    });
    const index = buildGraphChunkIndex(snapshot, chunkRes.chunks);

    // Ensure snapshot captured the dynamic template API omission
    expect(snapshot.omissions.length).toBeGreaterThan(0);

    const tightBudget = 3200;
    const envelope = retrieveGraphAssistedChunks(snapshot, index, {
      symbols: ['BigPage'],
      direction: 'dependencies',
      maxDepth: 2,
      relation: 'semantic',
      characterBudget: tightBudget,
    });

    const serialized = JSON.stringify(envelope);
    expect(serialized.length).toBeLessThanOrEqual(tightBudget);
    expect(Buffer.byteLength(serialized, 'utf8')).toBeLessThanOrEqual(tightBudget);
    expect(validateExperimentalChunkEnvelope(envelope)).toEqual({ valid: true, errors: [] });

    // Relevant analysisOmissions preserved even while lower-priority chunks are omitted by budget
    expect(envelope.analysisOmissions.length).toBeGreaterThan(0);
    expect(envelope.retrieval.omittedByBudget.chunks).toBeGreaterThan(0);

    // Zero silent truncation: every retained chunk matches its exact original text & contentHash
    for (const retained of envelope.chunks) {
      const original = index.chunkById.get(retained.id)!;
      expect(retained.text).toBe(original.text);
      expect(retained.hash).toBe(original.contentHash);
      expect(retained.st).toBe(original.completeness);
    }
  });

  it('prevents duplicate/overlapping source coverage, bounds inline child expansion, and surfaces redacted/stale source issues', () => {
    const { root, config } = makeProject({
      'src/authHelper.ts': `export function authHelper() {
  const apiKey = "sk-live-secret-token-value-123456789";
  return apiKey;
}
`,
      'src/secret.ts': `export const sensitive = "should-never-be-read";\n`,
      'src/BigComponent.tsx': `export function BigComponent() {
  const a1 = () => 1;
  const a2 = () => 2;
  const a3 = () => 3;
  const a4 = () => 4;
  return (
    <div>
      <button onClick={a1}>1</button>
      <button onClick={a2}>2</button>
      <button onClick={a3}>3</button>
      <button onClick={a4}>4</button>
    </div>
  );
}
`,
    });

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const chunkRes = extractProjectSourceChunks({ projectRoot: root, config, graphSnapshot: snapshot });
    const realChunk = chunkRes.chunks.find((c) => c.symbolName === 'authHelper');
    expect(realChunk).toBeDefined();
    expect(
      chunkRes.issues.some(
        (i) => i.status === 'rejected-sensitive' && i.file.startsWith('[redacted-file:'),
      ),
    ).toBe(true);

    // Inject an overlapping synthetic duplicate chunk to test overlap guard
    const overlappingDup: SourceChunk = {
      ...realChunk!,
      id: `${realChunk!.id}#dup`,
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      span: { startLine: 1, startColumn: 1, endLine: 2, endColumn: 10 },
    };
    const index = buildGraphChunkIndex(snapshot, [...chunkRes.chunks, overlappingDup]);

    const envelope = retrieveGraphAssistedChunks(
      snapshot,
      index,
      {
        symbols: ['authHelper'],
        direction: 'dependencies',
        maxDepth: 2,
        relation: 'semantic',
        characterBudget: 16000,
      },
      {
        sourceIssues: [
          ...chunkRes.issues,
          {
            file: 'apps/web/src/stale.ts',
            status: 'stale',
            reason: 'Source file content changed since the dependency graph was analyzed.',
            skippedDescriptors: 2,
          },
        ],
      },
    );

    expect(validateExperimentalChunkEnvelope(envelope)).toEqual({ valid: true, errors: [] });
    expect(envelope.chunks).toHaveLength(1);
    expect(envelope.retrieval.chunkSummary.omittedByOverlap).toBe(1);
    expect(envelope.chunks[0]!.red).toBe(true);
    expect(envelope.chunks[0]!.text).not.toContain('sk-live-secret-token-value-123456789');
    expect(envelope.indexDiagnostics.sourceIssues.some((i) => i.status === 'rejected-sensitive')).toBe(
      true,
    );
    expect(envelope.indexDiagnostics.sourceIssues.some((i) => i.status === 'stale')).toBe(true);

    // Bounded inline child expansion: maxInlineChildrenPerOwner caps child selection
    const bounded = retrieveGraphAssistedChunks(
      snapshot,
      index,
      {
        symbols: ['BigComponent'],
        direction: 'dependencies',
        maxDepth: 2,
        relation: 'semantic',
        characterBudget: 16000,
      },
      { maxInlineChildrenPerOwner: 1 },
    );
    expect(validateExperimentalChunkEnvelope(bounded)).toEqual({ valid: true, errors: [] });
    expect(bounded.chunks.length).toBeGreaterThanOrEqual(1);

    // High-signal unresolved-local diagnostic retention under tight budget
    const withDiag = {
      ...snapshot,
      diagnostics: [
        ...snapshot.diagnostics,
        {
          file: realChunk!.file,
          line: 2,
          column: 3,
          reason: 'dynamic-callee',
          detail: 'Unresolved local callback invocation',
          classification: 'unresolved-local' as const,
        },
      ],
    };
    const diagEnvelope = retrieveGraphAssistedChunks(withDiag, index, {
      symbols: ['authHelper'],
      direction: 'dependencies',
      maxDepth: 2,
      relation: 'semantic',
      characterBudget: 2400,
    });
    expect(validateExperimentalChunkEnvelope(diagEnvelope)).toEqual({ valid: true, errors: [] });
    expect(diagEnvelope.diagnostics.some((d) => d[4] === 'unresolved-local')).toBe(true);

    // Missing seed does not throw and produces clean valid envelope
    const missing = retrieveGraphAssistedChunks(snapshot, index, {
      symbols: ['NonExistentSymbol'],
      direction: 'dependencies',
      maxDepth: 2,
      relation: 'semantic',
      characterBudget: 8000,
    });
    expect(missing.seeds.missing).toHaveLength(1);
    expect(missing.chunks).toEqual([]);
    expect(validateExperimentalChunkEnvelope(missing)).toEqual({ valid: true, errors: [] });

    // Regression compatibility: production v2 and compact assembly remain intact
    const v2 = assembleTaskContext(snapshot, {
      symbols: ['authHelper'],
      direction: 'dependencies',
      characterBudget: 16000,
    });
    expect(validateEnvelopeIntegrity(v2)).toEqual({ valid: true, errors: [] });
    const compact = assembleTaskContext(snapshot, {
      format: 'compact',
      symbols: ['authHelper'],
      direction: 'dependencies',
      characterBudget: 16000,
    });
    expect(validateCompactEnvelopeIntegrity(compact)).toEqual({ valid: true, errors: [] });
  });

  it('throws TaskContextError on below-minimum budgets, retains smaller chunks after escaped candidates, enforces independent characterBudget/maxUtf8Bytes, validates tampering, and emits symmetric p/ch refs', () => {
    const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
    const mkChunk = (
      o: Partial<SourceChunk> & { id: string; file: string; text: string },
    ): SourceChunk => ({
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      kind: 'function',
      symbolName: 'fn',
      enclosingSymbol: null,
      span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: Math.max(1, o.text.length) },
      contentHash: sha(o.text),
      sourceFileHash: null,
      graphNodeIds: [],
      parentChunkId: null,
      childChunkIds: [],
      completeness: 'complete',
      oversized: false,
      redacted: false,
      untrustedSourceData: true,
      ...o,
    });

    const snap: ProjectGraphSnapshot = {
      schemaVersion: '1.1.0',
      analysisDurationMs: 1,
      nodeCount: 2,
      edgeCount: 0,
      nodes: [
        {
          id: 'function:src/e.ts:1:1:f1',
          type: 'FUNCTION',
          name: 'f1',
          filePath: 'src/e.ts',
          location: { line: 1, column: 1 },
        },
        {
          id: 'function:src/e.ts:2:1:f2',
          type: 'FUNCTION',
          name: 'f2',
          filePath: 'src/e.ts',
          location: { line: 2, column: 1 },
        },
      ],
      edges: [],
      omissions: [],
      diagnostics: [],
    };

    // 1. Below-minimum characterBudget and maxUtf8Bytes throw TaskContextError deterministically
    const escText = '"\\\n'.repeat(250);
    const cEsc1 = mkChunk({
      id: 'c:esc1',
      file: 'src/e.ts',
      text: escText,
      span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 10 },
      graphNodeIds: ['function:src/e.ts:1:1:f1'],
    });
    const cEsc2 = mkChunk({
      id: 'c:esc2',
      file: 'src/e.ts',
      text: 'export const tiny = 1;',
      span: { startLine: 2, startColumn: 1, endLine: 2, endColumn: 22 },
      graphNodeIds: ['function:src/e.ts:2:1:f2'],
    });
    const escIdx = buildGraphChunkIndex(snap, [cEsc1, cEsc2]);

    for (const impossibleBudget of [100, 500, 1000]) {
      expect(() =>
        retrieveGraphAssistedChunks(snap, escIdx, {
          symbols: ['f1', 'f2'],
          direction: 'dependencies',
          maxDepth: 1,
          relation: 'semantic',
          characterBudget: impossibleBudget,
        }),
      ).toThrow(TaskContextError);
    }
    expect(() =>
      retrieveGraphAssistedChunks(
        snap,
        escIdx,
        {
          symbols: ['f1'],
          direction: 'dependencies',
          maxDepth: 1,
          relation: 'semantic',
          characterBudget: 8000,
        },
        { maxUtf8Bytes: 500 },
      ),
    ).toThrow(TaskContextError);

    // 2. JSON-escaping heavy candidate does not prevent smaller fitting later candidate from being retained
    const eBoth = retrieveGraphAssistedChunks(snap, escIdx, {
      symbols: ['f1', 'f2'],
      direction: 'dependencies',
      maxDepth: 1,
      relation: 'semantic',
      characterBudget: 3900,
    });
    expect(eBoth.chunks.map((c) => c.id)).toEqual(['c:esc2']);
    expect(validateExperimentalChunkEnvelope(eBoth)).toEqual({ valid: true, errors: [] });

    // 3. Description does not influence retrieval
    const eDesc1 = retrieveGraphAssistedChunks(snap, escIdx, {
      description: 'find tiny',
      symbols: ['f2'],
      direction: 'dependencies',
      maxDepth: 1,
      relation: 'semantic',
      characterBudget: 8000,
    });
    const eDesc2 = retrieveGraphAssistedChunks(snap, escIdx, {
      description: 'completely different description',
      symbols: ['f2'],
      direction: 'dependencies',
      maxDepth: 1,
      relation: 'semantic',
      characterBudget: 8000,
    });
    expect(JSON.stringify(eDesc1)).toBe(JSON.stringify(eDesc2));

    // 4. Unicode under independent characterBudget (UTF-16) and maxUtf8Bytes (UTF-8)
    const cUtf8 = mkChunk({
      id: 'c:u',
      file: 'src/e.ts',
      text: '🚀'.repeat(100), // 200 UTF-16 code units, 400 UTF-8 bytes
      span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 10 },
      graphNodeIds: ['function:src/e.ts:1:1:f1'],
    });
    const utf8Idx = buildGraphChunkIndex(snap, [cUtf8]);
    const uncappedUtf8 = retrieveGraphAssistedChunks(snap, utf8Idx, {
      symbols: ['f1'],
      direction: 'dependencies',
      maxDepth: 1,
      relation: 'semantic',
      characterBudget: 5000,
    });
    expect(uncappedUtf8.chunks.map((c) => c.id)).toEqual(['c:u']);
    expect(uncappedUtf8.retrieval.utf8Bytes).toBeGreaterThan(
      uncappedUtf8.retrieval.serializedCharacters,
    );

    // Budget between UTF-16 chars and UTF-8 bytes succeeds when maxUtf8Bytes is not set
    const betweenBudget = uncappedUtf8.retrieval.serializedCharacters + 10;
    expect(betweenBudget).toBeLessThan(uncappedUtf8.retrieval.utf8Bytes);
    const charOnlyEnv = retrieveGraphAssistedChunks(snap, utf8Idx, {
      symbols: ['f1'],
      direction: 'dependencies',
      maxDepth: 1,
      relation: 'semantic',
      characterBudget: betweenBudget,
    });
    expect(charOnlyEnv.chunks.map((c) => c.id)).toEqual(['c:u']);
    expect(validateExperimentalChunkEnvelope(charOnlyEnv)).toEqual({ valid: true, errors: [] });
    // Passing an explicit stricter maxUtf8Bytes to validator rejects it
    const strictByteCheck = validateExperimentalChunkEnvelope(charOnlyEnv, {
      maxUtf8Bytes: betweenBudget,
    });
    expect(strictByteCheck.valid).toBe(false);
    expect(strictByteCheck.errors.some((e) => e.includes('maxUtf8Bytes'))).toBe(true);

    // Passing independent maxUtf8Bytes to assembler omits c:u so UTF-8 bytes fit
    const byteCappedEnv = retrieveGraphAssistedChunks(
      snap,
      utf8Idx,
      {
        symbols: ['f1'],
        direction: 'dependencies',
        maxDepth: 1,
        relation: 'semantic',
        characterBudget: 5000,
      },
      { maxUtf8Bytes: betweenBudget },
    );
    expect(byteCappedEnv.chunks).toEqual([]);
    expect(byteCappedEnv.retrieval.utf8Bytes).toBeLessThanOrEqual(betweenBudget);
    expect(byteCappedEnv.retrieval.maxUtf8Bytes).toBe(betweenBudget);
    expect(validateExperimentalChunkEnvelope(byteCappedEnv)).toEqual({ valid: true, errors: [] });

    // 5. Validator tampering checks (serializedCharacters, utf8Bytes, envelope.retrieval.maxUtf8Bytes)
    const tamperedBytes = structuredClone(byteCappedEnv);
    tamperedBytes.retrieval.utf8Bytes = tamperedBytes.retrieval.utf8Bytes - 1;
    expect(validateExperimentalChunkEnvelope(tamperedBytes).valid).toBe(false);

    const tamperedCap = structuredClone(charOnlyEnv);
    tamperedCap.retrieval.maxUtf8Bytes = betweenBudget;
    for (let i = 0; i < 4; i += 1) {
      const s = JSON.stringify(tamperedCap);
      tamperedCap.retrieval.serializedCharacters = s.length;
      tamperedCap.retrieval.utf8Bytes = Buffer.byteLength(s, 'utf8');
    }
    const tamperedCapCheck = validateExperimentalChunkEnvelope(tamperedCap);
    expect(tamperedCapCheck.valid).toBe(false);
    expect(tamperedCapCheck.errors.some((e) => e.includes('envelope maxUtf8Bytes'))).toBe(true);

    // 6. Index-sourced symmetric p/ch refs (both retained, and when only one endpoint is retained)
    const pOnly = mkChunk({
      id: 'c:p',
      file: 'src/e.ts',
      text: 'function f1() {',
      completeness: 'decomposed-header',
      span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 15 },
      graphNodeIds: ['function:src/e.ts:1:1:f1'],
      childChunkIds: [],
    });
    const chOnly = mkChunk({
      id: 'c:ch',
      file: 'src/e.ts',
      kind: 'mutation-config',
      text: 'useMutation({})',
      span: { startLine: 2, startColumn: 1, endLine: 2, endColumn: 15 },
      parentChunkId: 'c:p',
    });
    const asymIdx = buildGraphChunkIndex(snap, [pOnly, chOnly]);
    const eAsym = retrieveGraphAssistedChunks(snap, asymIdx, {
      symbols: ['f1'],
      direction: 'dependencies',
      maxDepth: 1,
      relation: 'semantic',
      characterBudget: 8000,
    });
    expect(validateExperimentalChunkEnvelope(eAsym)).toEqual({ valid: true, errors: [] });
    const pOut = eAsym.chunks.find((c) => c.id === 'c:p')!;
    const chOut = eAsym.chunks.find((c) => c.id === 'c:ch')!;
    expect(pOut.ch).toEqual([chOut.r]);
    expect(chOut.p).toBe(pOut.r);

    // Validator rejects manually tampered asymmetric p/ch refs
    const tamperedAsym = structuredClone(eAsym);
    delete tamperedAsym.chunks.find((c) => c.id === 'c:p')!.ch;
    for (let i = 0; i < 4; i += 1) {
      const s = JSON.stringify(tamperedAsym);
      tamperedAsym.retrieval.serializedCharacters = s.length;
      tamperedAsym.retrieval.utf8Bytes = Buffer.byteLength(s, 'utf8');
    }
    const asymCheck = validateExperimentalChunkEnvelope(tamperedAsym);
    expect(asymCheck.valid).toBe(false);
    expect(asymCheck.errors.some((e) => e.includes('Asymmetric parent/child ref'))).toBe(true);

    // When only parent is retained (child omitted by budget), p/ch has no dangling ref
    const parentOnlyBudget = eAsym.retrieval.serializedCharacters - 100;
    const eParentOnly = retrieveGraphAssistedChunks(snap, asymIdx, {
      symbols: ['f1'],
      direction: 'dependencies',
      maxDepth: 1,
      relation: 'semantic',
      characterBudget: parentOnlyBudget,
    });
    expect(eParentOnly.chunks.map((c) => c.id)).toEqual(['c:p']);
    expect(eParentOnly.chunks[0]!.ch).toBeUndefined();
    expect(validateExperimentalChunkEnvelope(eParentOnly)).toEqual({ valid: true, errors: [] });
  });
});
