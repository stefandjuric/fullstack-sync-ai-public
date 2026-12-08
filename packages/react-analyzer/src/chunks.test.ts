import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  analyzeStructure,
  buildChunkId,
  extractAstChunksFromProject,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type AstChunkDescriptor,
} from './index.js';

function makeProject(files: Record<string, string>): { root: string; frontend: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-chunks-ast-'));
  const frontend = path.join(root, 'web');
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(frontend, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return { root, frontend };
}

function sliceSpan(source: string, span: AstChunkDescriptor['span']): string {
  const lines = source.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n');
  return lines.slice(span.startLine - 1, span.endLine).join('\n');
}

function assertZeroLineOverlap(descriptors: readonly AstChunkDescriptor[]): void {
  const byFile = new Map<string, Map<number, string>>();
  for (const d of descriptors) {
    let seen = byFile.get(d.file);
    if (!seen) {
      seen = new Map<number, string>();
      byFile.set(d.file, seen);
    }
    for (let line = d.span.startLine; line <= d.span.endLine; line += 1) {
      const existing = seen.get(line);
      expect(existing, `Line ${line} in ${d.file} overlapped by ${existing} and ${d.id}`).toBeUndefined();
      seen.set(line, d.id);
    }
  }
}

describe('AST-aware chunk extraction (@fssync/react-analyzer)', () => {
  it('extracts small functions, hooks (including Zustand create), and small React components as complete chunks with exact spans', () => {
    const source = `import { create } from 'zustand';

export const useAuthStore = create((set) => ({
  user: null,
  logout: () => set({ user: null }),
}));

export function formatTitle(raw: string): string {
  return raw.trim().toUpperCase();
}

export function StatusBadge({ label }: { label: string }) {
  return <span className="badge">{label}</span>;
}
`;
    const { root, frontend } = makeProject({ 'src/small.tsx': source });
    const structure = analyzeStructure(
      { projectRoot: root, frontendRoot: frontend },
      { includeChunks: true },
    );
    const chunks = structure.chunks ?? [];

    expect(chunks.length).toBe(3);
    assertZeroLineOverlap(chunks);

    const store = chunks.find((c) => c.symbolName === 'useAuthStore');
    const helper = chunks.find((c) => c.symbolName === 'formatTitle');
    const badge = chunks.find((c) => c.symbolName === 'StatusBadge');

    expect(store).toMatchObject({
      schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
      kind: 'hook',
      completeness: 'complete',
      oversized: false,
      enclosingSymbol: null,
      parentChunkId: null,
      childChunkIds: [],
    });
    expect(helper).toMatchObject({ kind: 'function', completeness: 'complete', oversized: false });
    expect(badge).toMatchObject({ kind: 'component', completeness: 'complete', oversized: false });

    // Structure nodes are attached directly in the single pass.
    expect(helper!.graphNodeIds.some((id) => id.includes('formatTitle'))).toBe(true);
    expect(badge!.graphNodeIds.some((id) => id.includes('StatusBadge'))).toBe(true);

    // Exact verbatim line spans match original source.
    expect(sliceSpan(source, helper!.span)).toBe(
      `export function formatTitle(raw: string): string {\n  return raw.trim().toUpperCase();\n}`,
    );
    expect(sliceSpan(source, badge!.span)).toContain('<span className="badge">{label}</span>');
  });

  it('omits chunks from analyzeStructure when includeChunks is not enabled', () => {
    const { root, frontend } = makeProject({
      'src/plain.ts': 'export function add(a: number, b: number) { return a + b; }\n',
    });
    const withoutChunks = analyzeStructure({ projectRoot: root, frontendRoot: frontend });
    expect(withoutChunks.chunks).toBeUndefined();
  });

  it('decomposes oversized React components into header + schemas, queries, mutations (with dynamic URLs), effects, callbacks, handlers, guards, and JSX action blocks', () => {
    const source = `import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';

const linkSchema = z.object({
  url: z.string().url(),
  label: z.string().min(1),
});

const editorSchema = z
  .object({
    title: z.string().min(3),
    kind: z.enum(['book', 'idea']),
  })
  .superRefine((val, ctx) => {
    if (val.kind === 'book' && val.title.length < 5) {
      ctx.addIssue({ code: 'custom', message: 'Too short' });
    }
  });

export function EditorialPage({ id }: { id: string }) {
  const [comment, setComment] = useState('');
  const [dirty, setDirty] = useState(false);

  const itemQuery = useQuery({
    queryKey: ['item', id],
    queryFn: () => fetch(\`/api/admin/content/\${id}\`).then((r) => r.json()),
  });

  const transition = useMutation({
    mutationFn: (action: 'approve' | 'return-draft' | 'unpublish') =>
      fetch(\`/api/admin/content/\${id}/\${action}\`, {
        method: 'POST',
        body: JSON.stringify({ comment }),
      }),
  });

  useEffect(() => {
    if (itemQuery.data) {
      setDirty(false);
    }
  }, [itemQuery.data]);

  const onReset = useCallback(() => {
    setComment('');
    setDirty(false);
  }, []);

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    transition.mutate('approve');
  };

  if (itemQuery.isLoading) return <p>Loading...</p>;
  if (itemQuery.isError) return <p>Failed</p>;

  return (
    <form onSubmit={handleSave}>
      <header>
        <h1>Editorial Workbench</h1>
        <p>Static details panel</p>
        <p>Line 1</p>
        <p>Line 2</p>
        <p>Line 3</p>
        <p>Line 4</p>
      </header>
      <section>
        <p>Details section line A</p>
        <p>Details section line B</p>
        <p>Details section line C</p>
        <p>Details section line D</p>
        <p>Details section line E</p>
        <p>Details section line F</p>
      </section>
      <div className="actions">
        <button type="button" onClick={() => transition.mutate('approve')}>
          Approve
        </button>
        <button type="button" onClick={() => transition.mutate('return-draft')}>
          Return to draft
        </button>
        <button type="button" onClick={onReset}>
          Reset
        </button>
      </div>
    </form>
  );
}
`;
    const { root, frontend } = makeProject({ 'src/EditorialPage.tsx': source });
    const result = extractAstChunksFromProject({
      projectRoot: root,
      frontendRoot: frontend,
      chunkOptions: { maxChunkLines: 22, maxChunkChars: 900 },
    });

    const chunks = result.descriptors;
    assertZeroLineOverlap(chunks);

    // Inline validation schemas at module level
    const schemas = chunks.filter((c) => c.kind === 'validation-schema');
    expect(schemas.map((s) => s.symbolName)).toEqual(['linkSchema', 'editorSchema']);
    expect(sliceSpan(source, schemas[1]!.span)).toContain('.superRefine(');

    // Oversized component decomposed with parent/child links
    const header = chunks.find(
      (c) => c.symbolName === 'EditorialPage' && c.completeness === 'decomposed-header',
    );
    expect(header).toBeDefined();
    expect(header!.oversized).toBe(true);
    expect(header!.originalSpan).toBeDefined();
    expect(header!.originalSpan!.endLine).toBeGreaterThan(header!.span.endLine);
    expect(header!.childChunkIds.length).toBeGreaterThanOrEqual(8);

    // Query & dynamic-URL mutation
    const query = chunks.find((c) => c.kind === 'query-config' && c.symbolName === 'itemQuery');
    const mutation = chunks.find(
      (c) => c.kind === 'mutation-config' && c.symbolName === 'transition',
    );
    expect(query).toMatchObject({ enclosingSymbol: 'EditorialPage', parentChunkId: header!.id });
    expect(mutation).toMatchObject({ enclosingSymbol: 'EditorialPage', parentChunkId: header!.id });
    expect(sliceSpan(source, mutation!.span)).toContain('/api/admin/content/${id}/${action}');

    // Effect, callback, inline handler, control-flow guards
    expect(chunks.some((c) => c.kind === 'effect' && c.enclosingSymbol === 'EditorialPage')).toBe(
      true,
    );
    expect(
      chunks.some(
        (c) =>
          c.kind === 'callback' && c.symbolName === 'onReset' && c.enclosingSymbol === 'EditorialPage',
      ),
    ).toBe(true);
    expect(
      chunks.some(
        (c) =>
          c.kind === 'handler' &&
          c.symbolName === 'handleSave' &&
          c.enclosingSymbol === 'EditorialPage',
      ),
    ).toBe(true);
    expect(
      chunks.some((c) => c.kind === 'control-flow' && c.enclosingSymbol === 'EditorialPage'),
    ).toBe(true);

    // Interactive <form onSubmit={...}> opening tag and action buttons are preserved
    const jsxActions = chunks.filter((c) => c.kind === 'jsx-action-block');
    const jsxActionTexts = jsxActions.map((c) => sliceSpan(source, c.span)).join('\n');
    expect(jsxActionTexts).toContain('<form onSubmit={handleSave}>');
    expect(jsxActionTexts).toContain("transition.mutate('approve')");
    expect(jsxActionTexts).toContain("transition.mutate('return-draft')");

    // Passive JSX sections are separated from action blocks
    expect(chunks.some((c) => c.kind === 'jsx-section')).toBe(true);

    // Every child chunkId referenced by header exists
    const allIds = new Set(chunks.map((c) => c.id));
    for (const childId of header!.childChunkIds) {
      expect(allIds.has(childId)).toBe(true);
    }
  });

  it('marks indivisible oversized leaf AST nodes explicitly as truncated-oversized with originalSpan', () => {
    const fields = Array.from({ length: 45 }, (_, i) => `  field${i}: z.string().min(1),`).join('\n');
    const source = `import { z } from 'zod';

export const hugeSchema = z.object({
${fields}
});
`;
    const { root, frontend } = makeProject({ 'src/huge.ts': source });
    const result = extractAstChunksFromProject({
      projectRoot: root,
      frontendRoot: frontend,
      chunkOptions: { maxChunkLines: 20, maxChunkChars: 800 },
    });

    expect(result.descriptors).toHaveLength(1);
    const chunk = result.descriptors[0]!;
    expect(chunk.kind).toBe('validation-schema');
    expect(chunk.oversized).toBe(true);
    expect(chunk.completeness).toBe('truncated-oversized');
    expect(chunk.originalSpan).toEqual(chunk.span);
    expect(chunk.originalSpan!.endLine - chunk.originalSpan!.startLine + 1).toBeGreaterThan(20);
  });

  it('produces identical deterministic IDs and canonical ordering across repeated extractions', () => {
    const files = {
      'src/b.ts': 'export function beta() {\n  return 2;\n}\n',
      'src/a.ts': 'export function alpha() {\n  return 1;\n}\n',
    };
    const { root, frontend } = makeProject(files);
    const run1 = extractAstChunksFromProject({ projectRoot: root, frontendRoot: frontend });
    const run2 = extractAstChunksFromProject({ projectRoot: root, frontendRoot: frontend });

    expect(run1.descriptors).toEqual(run2.descriptors);
    expect(run1.descriptors.map((d) => d.file)).toEqual(['web/src/a.ts', 'web/src/b.ts']);
    const first = run1.descriptors[0]!;
    expect(first.id).toBe(
      buildChunkId(first.file, first.kind, first.symbolName, first.enclosingSymbol, first.span),
    );
  });

  it('decomposes oversized classes into a header and individual method chunks without overlap', () => {
    const methods = Array.from(
      { length: 6 },
      (_, i) => `  step${i}(x: number) {\n    const y = x + ${i};\n    return y * 2;\n  }`,
    ).join('\n\n');
    const source = `export class Pipeline {\n${methods}\n}\n`;
    const { root, frontend } = makeProject({ 'src/pipeline.ts': source });
    const result = extractAstChunksFromProject({
      projectRoot: root,
      frontendRoot: frontend,
      chunkOptions: { maxChunkLines: 10, maxChunkChars: 300 },
    });

    assertZeroLineOverlap(result.descriptors);
    const header = result.descriptors.find((d) => d.completeness === 'decomposed-header');
    expect(header).toBeDefined();
    expect(header!.symbolName).toBe('Pipeline');
    expect(header!.childChunkIds).toHaveLength(6);
    expect(result.descriptors.filter((d) => d.enclosingSymbol === 'Pipeline')).toHaveLength(6);
  });

  it('preserves conditional wrapper attributes (disabled, hidden, readOnly) on oversized JSX containers', () => {
    const fields = Array.from(
      { length: 10 },
      (_, i) => `        <div>\n          <label>Field ${i}</label>\n          <input name="f${i}" />\n        </div>`,
    ).join('\n');
    const source = `export function GuardedForm({ canEdit, isHidden, isReadOnly }: { canEdit: boolean; isHidden: boolean; isReadOnly: boolean }) {
  return (
    <section hidden={isHidden}>
      <fieldset disabled={!canEdit}>
        <div readOnly={isReadOnly}>
${fields}
        </div>
      </fieldset>
    </section>
  );
}
`;
    const { root, frontend } = makeProject({ 'src/GuardedForm.tsx': source });
    const result = extractAstChunksFromProject({
      projectRoot: root,
      frontendRoot: frontend,
      chunkOptions: { maxChunkLines: 16, maxChunkChars: 600 },
    });

    assertZeroLineOverlap(result.descriptors);
    const texts = result.descriptors.map((d) => sliceSpan(source, d.span));
    expect(texts.some((t) => t.includes('<section hidden={isHidden}>'))).toBe(true);
    expect(texts.some((t) => t.includes('<fieldset disabled={!canEdit}>'))).toBe(true);
    expect(texts.some((t) => t.includes('<div readOnly={isReadOnly}>'))).toBe(true);
  });

  it('decomposes safe oversized JSX ternaries preserving both branches and condition linkage, and marks unsafe single-line ternaries truncated-oversized', () => {
    const branchA = Array.from({ length: 12 }, (_, i) => `          <p>Branch A item ${i}</p>`).join('\n');
    const branchB = Array.from({ length: 12 }, (_, i) => `          <p>Branch B item ${i}</p>`).join('\n');
    const source = `export function DualView({ mode }: { mode: 'a' | 'b' }) {
  return (
    <div>
      {mode === 'a' ? (
        <section>
${branchA}
        </section>
      ) : (
        <article>
${branchB}
        </article>
      )}
    </div>
  );
}
`;
    const { root, frontend } = makeProject({ 'src/DualView.tsx': source });
    const result = extractAstChunksFromProject({
      projectRoot: root,
      frontendRoot: frontend,
      chunkOptions: { maxChunkLines: 16, maxChunkChars: 650 },
    });

    assertZeroLineOverlap(result.descriptors);
    const condHeader = result.descriptors.find(
      (d) => d.kind === 'control-flow' && d.completeness === 'decomposed-header',
    );
    expect(condHeader).toBeDefined();
    expect(condHeader!.childChunkIds).toHaveLength(2);
    expect(sliceSpan(source, condHeader!.span)).toContain("mode === 'a'");

    const children = result.descriptors.filter((d) => d.parentChunkId === condHeader!.id);
    expect(children).toHaveLength(2);
    expect(sliceSpan(source, children[0]!.span)).toContain('Branch A item 11');
    expect(sliceSpan(source, children[1]!.span)).toContain('Branch B item 11');

    // Unsafe single-line ternary (branch starts on same line as condition) must NOT discard a branch
    const longTextA = 'a'.repeat(160);
    const longTextB = 'b'.repeat(160);
    const unsafeSource = `export function InlineTernary({ ok }: { ok: boolean }) {\n  return (\n    <div>\n      {ok ? <span>${longTextA}</span> : <span>${longTextB}</span>}\n    </div>\n  );\n}\n`;
    const unsafeProj = makeProject({ 'src/InlineTernary.tsx': unsafeSource });
    const unsafeRes = extractAstChunksFromProject({
      projectRoot: unsafeProj.root,
      frontendRoot: unsafeProj.frontend,
      chunkOptions: { maxChunkLines: 10, maxChunkChars: 240 },
    });
    const trunc = unsafeRes.descriptors.find((d) => d.completeness === 'truncated-oversized');
    expect(trunc).toBeDefined();
    expect(trunc!.oversized).toBe(true);
    expect(trunc!.originalSpan).toBeDefined();
  });

  it('never leaks raw sensitive string literals into chunk descriptors (symbolName or id)', () => {
    const secret = 'fssync_syn_secret_SuperSecretTokenValue987654321';
    const source = `export function SecretCheck({ cfg }: { cfg: { token?: string } }) {
  const { token = "${secret}" } = cfg;
  return (
    <div>
      {token === "${secret}" ? (
        <p>Line 1</p>
      ) : null}
    </div>
  );
}
`;
    const { root, frontend } = makeProject({ 'src/SecretCheck.tsx': source });
    const result = extractAstChunksFromProject({
      projectRoot: root,
      frontendRoot: frontend,
      chunkOptions: { maxChunkLines: 6, maxChunkChars: 200 },
    });

    for (const desc of result.descriptors) {
      expect(desc.id).not.toContain(secret);
      expect(desc.symbolName ?? '').not.toContain(secret);
      expect(desc.enclosingSymbol ?? '').not.toContain(secret);
    }
  });
});
