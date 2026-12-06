import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildProjectDependencyGraph,
  createProjectSourceProvider,
  extractProjectSourceChunks,
  materializeSourceChunks,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type AstChunkDescriptor,
} from './index.js';

function makeFullProject(files: Record<string, string>, openapiPaths: Record<string, unknown> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-core-chunks-'));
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

describe('Source chunk materialization & safety (@fssync/core)', () => {
  it('materializes verbatim chunks with deterministic SHA-256 contentHash and attaches API_CALL + API_OPERATION graph node IDs', () => {
    const { root, config } = makeFullProject(
      {
        'src/editor.tsx': `import { useMutation } from '@tanstack/react-query';

export function Editor({ id }: { id: string }) {
  const publish = useMutation({
    mutationFn: () => fetch('/api/content', { method: 'POST' }),
  });
  return <button onClick={() => publish.mutate()}>Publish</button>;
}
`,
      },
      {
        '/api/content': {
          post: {
            operationId: 'createContent',
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    );

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const result = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
    });

    expect(result.schemaVersion).toBe(SOURCE_CHUNK_SCHEMA_VERSION);
    expect(result.issues).toEqual([]);
    expect(result.chunks).toHaveLength(1);

    const chunk = result.chunks[0]!;
    expect(chunk.symbolName).toBe('Editor');
    expect(chunk.completeness).toBe('complete');
    expect(chunk.redacted).toBe(false);
    expect(chunk.untrustedSourceData).toBe(true);
    expect(chunk.sourceFileHash).toMatch(/^[0-9a-f]{64}$/);
    expect(chunk.contentHash).toBe(
      createHash('sha256').update(chunk.text, 'utf8').digest('hex'),
    );
    expect(chunk.graphNodeIds.some((id) => id.includes('Editor'))).toBe(true);
    expect(chunk.graphNodeIds.some((id) => id.startsWith('call:'))).toBe(true);
    expect(chunk.graphNodeIds.some((id) => id.startsWith('operation:'))).toBe(true);
  });

  it('bounds indivisible oversized AST chunks explicitly without silent truncation', () => {
    const bodyLines = Array.from({ length: 35 }, (_, i) => `  prop${i}: z.string(),`).join('\n');
    const { root, config } = makeFullProject({
      'src/schema.ts': `import { z } from 'zod';\n\nexport const big = z.object({\n${bodyLines}\n});\n`,
    });

    const result = extractProjectSourceChunks({
      projectRoot: root,
      config,
      chunkOptions: { maxChunkLines: 12, maxChunkChars: 400 },
    });

    expect(result.chunks).toHaveLength(1);
    const chunk = result.chunks[0]!;
    expect(chunk.completeness).toBe('truncated-oversized');
    expect(chunk.oversized).toBe(true);
    expect(chunk.originalSpan).toEqual({
      startLine: 3,
      startColumn: 1,
      endLine: 39,
      endColumn: 3,
    });
    const retainedLineCount = chunk.text.split('\n').length;
    expect(retainedLineCount).toBeLessThanOrEqual(12);
    expect(chunk.text.length).toBeLessThanOrEqual(400);
    expect(chunk.span.endLine - chunk.span.startLine + 1).toBe(retainedLineCount);
  });

  it('fails closed on stale source files when bytes change after analysis', () => {
    const { root } = makeFullProject({
      'src/item.ts': 'export function load() {\n  return 1;\n}\n',
    });
    const rel = 'apps/web/src/item.ts';
    const abs = path.join(root, rel);
    const oldHash = createHash('sha256').update(fs.readFileSync(abs)).digest('hex');

    // Mutate file on disk after analysis hash was captured
    fs.writeFileSync(abs, 'export function load() {\n  return 2;\n}\n');

    const provider = createProjectSourceProvider({
      projectRoot: root,
      fileHashes: { [rel]: oldHash },
      requireFreshHash: true,
    });

    const descriptors: AstChunkDescriptor[] = [
      {
        schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
        id: `chunk:${rel}:function:load:1:1-3:1`,
        file: rel,
        kind: 'function',
        symbolName: 'load',
        enclosingSymbol: null,
        span: { startLine: 1, startColumn: 1, endLine: 3, endColumn: 1 },
        graphNodeIds: [],
        parentChunkId: null,
        childChunkIds: [],
        completeness: 'complete',
        oversized: false,
      },
    ];

    const result = materializeSourceChunks(descriptors, {
      sourceProvider: provider,
      fileHashes: { [rel]: oldHash },
    });

    expect(result.chunks).toEqual([]);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({
      file: rel,
      status: 'stale',
      skippedDescriptors: 1,
    });
  });

  it('enforces project boundary, symlink escape, sensitive-file rejection, and bounded reads', () => {
    const { root } = makeFullProject({
      'src/ok.ts': 'export const ok = 1;\n',
    });
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-outside-'));
    const secretOutside = path.join(outside, 'leak.ts');
    fs.writeFileSync(secretOutside, 'export const leaked = true;\n');
    fs.symlinkSync(secretOutside, path.join(root, 'apps/web/src/escape.ts'));
    fs.writeFileSync(path.join(root, '.env'), 'SECRET_KEY=super-secret-value\n');
    fs.writeFileSync(path.join(root, 'apps/web/src/large.ts'), `export const big = "${'x'.repeat(2000)}";\n`);

    const makeDesc = (file: string): AstChunkDescriptor => ({
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      id: `chunk:${file}:variable:x:1:1-1:10`,
      file,
      kind: 'variable',
      symbolName: 'x',
      enclosingSymbol: null,
      span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 10 },
      graphNodeIds: [],
      parentChunkId: null,
      childChunkIds: [],
      completeness: 'complete',
      oversized: false,
    });

    const provider = createProjectSourceProvider({
      projectRoot: root,
      requireFreshHash: false,
      maxFileBytes: 512,
    });

    const result = materializeSourceChunks(
      [
        makeDesc('../outside/leak.ts'),
        makeDesc('apps/web/src/escape.ts'),
        makeDesc('.env'),
        makeDesc('apps/web/src/large.ts'),
      ],
      { sourceProvider: provider },
    );

    expect(result.chunks).toEqual([]);
    const statusByFile = Object.fromEntries(result.issues.map((i) => [i.file, i.status]));
    expect(statusByFile['../outside/leak.ts']).toBe('rejected-path');
    expect(statusByFile['apps/web/src/escape.ts']).toBe('rejected-path');
    expect(statusByFile['apps/web/src/large.ts']).toBe('rejected-size-limit');
    // Sensitive filename (.env) is redacted in issue metadata and never echoed verbatim.
    const sensitiveIssue = result.issues.find((i) => i.status === 'rejected-sensitive');
    expect(sensitiveIssue).toBeDefined();
    expect(sensitiveIssue!.file).not.toBe('.env');
    expect(sensitiveIssue!.file).toMatch(/^\[redacted-file:[0-9a-f]{8}\]$/);
  });

  it('redacts multiline PEM blocks across chunk boundaries, tokens, credentials, and absolute paths', () => {
    const source = [
      'export const pemBlock = `',
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEAnFakeKeyBodyLineOne',
      'MIIEowIBAAKCAQEAnFakeKeyBodyLineTwo',
      '-----END RSA PRIVATE KEY-----',
      '`;',
      '',
      'export function callWithSecret() {',
      '  const apiKey = "sk-live-secret-token-value-123456789";',
      '  const local = "/home/developer/private/project/file.ts";',
      '  return { apiKey, local };',
      '}',
    ].join('\n');

    const { root, config } = makeFullProject({ 'src/auth.ts': source });
    const result = extractProjectSourceChunks({ projectRoot: root, config });

    expect(result.chunks.length).toBeGreaterThanOrEqual(2);
    const combined = result.chunks.map((c) => c.text).join('\n');
    expect(combined).not.toContain('MIIEowIBAAKCAQEAnFakeKeyBodyLineOne');
    expect(combined).not.toContain('sk-live-secret-token-value-123456789');
    expect(combined).not.toContain('/home/developer/private');
    expect(combined).toContain('[redacted-private-key]');
    expect(combined).toContain('[redacted-token]');
    expect(combined).toContain('[redacted-path]');
    expect(result.chunks.every((c) => c.redacted)).toBe(true);
    expect(result.summary.redactedChunks).toBe(result.chunks.length);
  });

  it('deterministically extracts validation schemas, dynamic mutation URLs, and JSX action blocks without duplicate line coverage on an editorial-page fixture', () => {
    const { root, config } = makeFullProject(
      {
        'src/features/admin/ContentEditorPage.tsx': `import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

const sourceLinkSchema = z.object({
  title: z.string().min(1),
  url: z.string().url(),
});

const schema = z.object({
  title: z.string().min(1),
  slug: z.string().min(1),
  summary: z.string().min(1),
  sources: z.array(sourceLinkSchema),
});

export function ContentEditorPage({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ['admin-content', id],
    queryFn: () => fetch(\`/api/admin/content/\${id}\`),
  });
  const save = useMutation({
    mutationFn: (payload: z.infer<typeof schema>) =>
      fetch('/api/admin/content', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-content'] }),
  });
  const transition = useMutation({
    mutationFn: (action: { path: string; body?: string }) =>
      fetch(\`/api/admin/content/\${id}/\${action.path}\`, { method: 'POST', body: action.body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['feed'] }),
  });
  const remove = useMutation({
    mutationFn: () => fetch(\`/api/admin/content/\${id}\`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['admin-content'] }),
  });
  const status = detail.isLoading ? 'loading' : 'ready';
  const label = status === 'ready' ? 'Editorial Actions' : 'Loading';
  const canApprove = status === 'ready';
  const canArchive = status === 'ready';
  const canDelete = status === 'ready';
${Array.from({ length: 28 }, (_, i) => `  const editorialField${i} = \`field-${i}-\${status}\`;`).join('\n')}
  return (
    <section aria-label={label} data-field={editorialField0}>
      <button type="button" disabled={!canApprove} onClick={() => transition.mutate({ path: "approve" })}>
        Approve
      </button>
      <button type="button" disabled={!canArchive} onClick={() => transition.mutate({ path: "archive" })}>
        Archive
      </button>
      <button type="button" disabled={!canDelete} onClick={() => remove.mutate()}>
        Delete
      </button>
      <button type="button" onClick={() => save.mutate({ title: 'T', slug: 's', summary: 'x', sources: [] })}>
        Save
      </button>
    </section>
  );
}
`,
      },
      {
        '/api/admin/content': {
          post: { operationId: 'createAdminContent', responses: { '201': { description: 'created' } } },
        },
        '/api/admin/content/{id}': {
          get: { operationId: 'getAdminContent', responses: { '200': { description: 'ok' } } },
          delete: { operationId: 'deleteAdminContent', responses: { '204': { description: 'deleted' } } },
        },
      },
    );

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const result = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
    });

    expect(result.issues).toEqual([]);
    const editorChunks = result.chunks.filter(
      (c) => c.file === 'apps/web/src/features/admin/ContentEditorPage.tsx',
    );
    expect(editorChunks.length).toBeGreaterThanOrEqual(6);

    // Zero duplicate line coverage
    const seenLines = new Set<number>();
    for (const c of editorChunks) {
      for (let line = c.span.startLine; line <= c.span.endLine; line += 1) {
        expect(seenLines.has(line)).toBe(false);
        seenLines.add(line);
      }
    }

    // Inline validation schemas, dynamic transition mutation, and JSX action block are present
    expect(
      editorChunks.some(
        (c) => c.kind === 'validation-schema' && c.symbolName === 'sourceLinkSchema',
      ),
    ).toBe(true);
    expect(
      editorChunks.some((c) => c.kind === 'validation-schema' && c.symbolName === 'schema'),
    ).toBe(true);
    const transition = editorChunks.find(
      (c) => c.kind === 'mutation-config' && c.symbolName === 'transition',
    );
    expect(transition).toBeDefined();
    expect(transition!.text).toContain('/api/admin/content/${id}/${action.path}');
    expect(
      editorChunks.some(
        (c) =>
          c.kind === 'jsx-action-block' &&
          c.text.includes('transition.mutate({ path: "approve" })'),
      ),
    ).toBe(true);
  });

  it('maintains exact column-level span/text consistency across CRLF, UTF-8 BOM, Unicode, and same-line declarations with exact graph attachment', () => {
    const source =
      '\uFEFFexport function first() { return "Sačuvaj 🚀"; } export function second() { return "Članak"; }\r\n' +
      'export const greet = (ime: string) => `Zdravo, ${ime} 👋`;\r\n';
    const { root, config } = makeFullProject({ 'src/unicode-sameline.ts': source });

    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const result = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
    });

    expect(result.issues).toEqual([]);
    expect(result.chunks).toHaveLength(3);

    const normalizedLines = source
      .replace(/^\uFEFF/, '')
      .replaceAll('\r\n', '\n')
      .replaceAll('\r', '\n')
      .split('\n');

    // Exact (line, column) slice matches chunk.text 1:1 for every chunk
    for (const chunk of result.chunks) {
      const sliced: string[] = [];
      for (let ln = chunk.span.startLine; ln <= chunk.span.endLine; ln += 1) {
        const line = normalizedLines[ln - 1] ?? '';
        const s = ln === chunk.span.startLine ? chunk.span.startColumn - 1 : 0;
        const e = ln === chunk.span.endLine ? chunk.span.endColumn : line.length;
        sliced.push(line.slice(s, e));
      }
      expect(chunk.text).toBe(sliced.join('\n'));
      expect(chunk.contentHash).toBe(
        createHash('sha256').update(chunk.text, 'utf8').digest('hex'),
      );
    }

    const firstChunk = result.chunks.find((c) => c.symbolName === 'first')!;
    const secondChunk = result.chunks.find((c) => c.symbolName === 'second')!;
    expect(firstChunk.span.startLine).toBe(1);
    expect(secondChunk.span.startLine).toBe(1);
    expect(firstChunk.span.endColumn).toBeLessThan(secondChunk.span.startColumn);
    expect(firstChunk.text).toBe('export function first() { return "Sačuvaj 🚀"; }');
    expect(secondChunk.text).toBe('export function second() { return "Članak"; }');

    // Graph nodes attach strictly to their own same-line chunk (no cross-bleed)
    expect(firstChunk.graphNodeIds.some((id) => id.includes(':first'))).toBe(true);
    expect(firstChunk.graphNodeIds.some((id) => id.includes(':second'))).toBe(false);
    expect(secondChunk.graphNodeIds.some((id) => id.includes(':second'))).toBe(true);
    expect(secondChunk.graphNodeIds.some((id) => id.includes(':first'))).toBe(false);
  });

  it('enforces strict character bounds on single-line oversized nodes with exact column span updates and preserves bidirectional parent/child integrity', () => {
    const longLiteral = 'x'.repeat(500);
    const { root, config } = makeFullProject({
      'src/singleline.ts': `export const oversizedLine = "${longLiteral}";\n`,
    });

    const result = extractProjectSourceChunks({
      projectRoot: root,
      config,
      chunkOptions: { maxChunkLines: 10, maxChunkChars: 220 },
    });

    expect(result.chunks).toHaveLength(1);
    const chunk = result.chunks[0]!;
    expect(chunk.completeness).toBe('truncated-oversized');
    expect(chunk.oversized).toBe(true);
    expect(chunk.text.length).toBeLessThanOrEqual(220);
    expect(chunk.span.startLine).toBe(1);
    expect(chunk.span.endLine).toBe(1);
    expect(chunk.span.endColumn - chunk.span.startColumn + 1).toBe(chunk.text.length);
    expect(chunk.originalSpan!.endColumn).toBeGreaterThan(500);

    // Bidirectional parent/child integrity check on decomposed component
    const bodyStmts = Array.from({ length: 14 }, (_, i) => `  const v${i} = ${i};`).join('\n');
    const compProj = makeFullProject({
      'src/ParentChild.tsx': `export function BigBox() {\n${bodyStmts}\n  return <div>{v0}</div>;\n}\n`,
    });
    const compRes = extractProjectSourceChunks({
      projectRoot: compProj.root,
      config: compProj.config,
      chunkOptions: { maxChunkLines: 8, maxChunkChars: 300 },
    });
    const byId = new Map(compRes.chunks.map((c) => [c.id, c]));
    for (const c of compRes.chunks) {
      if (c.parentChunkId) {
        const parent = byId.get(c.parentChunkId);
        expect(parent).toBeDefined();
        expect(parent!.childChunkIds).toContain(c.id);
      }
      for (const childId of c.childChunkIds) {
        const child = byId.get(childId);
        expect(child).toBeDefined();
        expect(child!.parentChunkId).toBe(c.id);
      }
    }
  });
});
