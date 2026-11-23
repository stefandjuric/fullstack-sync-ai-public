import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeStructure, type StructureAnalysis } from './structure.js';

function analyze(files: Record<string, string>): StructureAnalysis {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-structure-'));
  for (const [relative, contents] of Object.entries(files)) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  }
  return analyzeStructure({ projectRoot: root, frontendRoot: root });
}

function relations(analysis: StructureAnalysis): string[] {
  const byId = new Map(analysis.nodes.map((node) => [node.id, node]));
  return analysis.edges.map((edge) => {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    const sourceLabel = source ? `${source.kind}:${source.file}:${source.name}` : edge.source;
    const targetLabel = target ? `${target.kind}:${target.file}:${target.name}` : edge.target;
    return `${targetLabel} ${edge.type} ${sourceLabel}`;
  });
}

function nodeIds(analysis: StructureAnalysis, name: string, file?: string): string[] {
  return analysis.nodes
    .filter((node) => node.name === name && (file === undefined || node.file === file))
    .map((node) => node.id);
}

describe('analyzeStructure', () => {
  it('records a direct local call and not a reference', () => {
    const analysis = analyze({
      'src/local.ts': `
        export function helper() { return 1; }
        export function run() { return helper(); }
        export function wrapped() { return (helper)(); }
      `,
    });
    const links = relations(analysis);
    expect(links).toContain('FUNCTION:src/local.ts:run CALLS FUNCTION:src/local.ts:helper');
    expect(links).toContain('FUNCTION:src/local.ts:wrapped CALLS FUNCTION:src/local.ts:helper');
    expect(links.some((link) => link.includes('REFERENCES') && link.includes('helper'))).toBe(
      false,
    );
  });

  it('resolves an arrow function assigned to a variable', () => {
    const analysis = analyze({
      'src/arrow.ts': `
        export const helper = () => 1;
        export function run() { return helper(); }
      `,
    });
    expect(nodeIds(analysis, 'helper')).toHaveLength(1);
    expect(relations(analysis)).toContain(
      'FUNCTION:src/arrow.ts:run CALLS FUNCTION:src/arrow.ts:helper',
    );
  });

  it('resolves a function expression assigned to a variable', () => {
    const analysis = analyze({
      'src/expression.ts': `
        export const helper = function () { return 1; };
        export function run() { return helper(); }
      `,
    });
    expect(relations(analysis)).toContain(
      'FUNCTION:src/expression.ts:run CALLS FUNCTION:src/expression.ts:helper',
    );
  });

  it('keeps nested functions distinct and calls both ways', () => {
    const analysis = analyze({
      'src/nested.ts': `
        export function outer() {
          function inner() { return outer(); }
          return inner();
        }
        export function helper() { return 1; }
        export function usesInnerName() {
          function helper() { return 2; }
          return helper();
        }
      `,
    });
    const links = relations(analysis);
    expect(links).toContain('FUNCTION:src/nested.ts:inner CALLS FUNCTION:src/nested.ts:outer');
    expect(links).toContain('FUNCTION:src/nested.ts:outer CALLS FUNCTION:src/nested.ts:inner');
    const helpers = analysis.nodes
      .filter((node) => node.name === 'helper')
      .sort((left, right) => left.line - right.line || left.column - right.column);
    expect(helpers.map((node) => node.line)).toHaveLength(2);
    expect(helpers[0]?.line).toBeLessThan(helpers[1]?.line ?? 0);
    const callee = analysis.edges.find(
      (edge) =>
        edge.type === 'CALLS' &&
        analysis.nodes.find((node) => node.id === edge.target)?.name === 'usesInnerName',
    );
    expect(callee?.source).toBe(helpers[1]?.id);
  });

  it('follows a named import alias to the original declaration', () => {
    const analysis = analyze({
      'src/a.ts': `export function getArticles() { return 1; }\n`,
      'src/b.ts': `
        import { getArticles as load } from './a';
        export function run() { return load(); }
      `,
    });
    const links = relations(analysis);
    expect(links).toContain('FUNCTION:src/b.ts:run CALLS FUNCTION:src/a.ts:getArticles');
    expect(links).toContain('MODULE:src/b.ts:src/b.ts IMPORTS FUNCTION:src/a.ts:getArticles');
    expect(links).toContain('MODULE:src/b.ts:src/b.ts IMPORTS MODULE:src/a.ts:src/a.ts');
    expect(analysis.nodes.some((node) => node.name === 'load')).toBe(false);
    expect(
      analysis.edges.some(
        (edge) => edge.type === 'IMPORTS' && edge.evidence.includes('local name load'),
      ),
    ).toBe(true);
  });

  it('resolves default exports and named re-exports', () => {
    const analysis = analyze({
      'src/value.ts': `export default function getArticles() { return 1; }\n`,
      'src/named.ts': `export function getArticles() { return 1; }\n`,
      'src/rename.ts': `export { getArticles as loadArticles } from './named';\n`,
      'src/star.ts': `export * from './named';\n`,
      'src/use-default.ts': `
        import getArticles from './value';
        export function runDefault() { getArticles(); }
      `,
      'src/use-rename.ts': `
        import { loadArticles } from './rename';
        export function runRename() { loadArticles(); }
      `,
      'src/use-star.ts': `
        import { getArticles } from './star';
        export function runStar() { getArticles(); }
      `,
    });
    const links = relations(analysis);
    expect(links).toContain(
      'FUNCTION:src/use-default.ts:runDefault CALLS FUNCTION:src/value.ts:getArticles',
    );
    expect(links).toContain(
      'FUNCTION:src/use-rename.ts:runRename CALLS FUNCTION:src/named.ts:getArticles',
    );
    expect(links).toContain(
      'FUNCTION:src/use-star.ts:runStar CALLS FUNCTION:src/named.ts:getArticles',
    );
    expect(links).toContain(
      'MODULE:src/rename.ts:src/rename.ts IMPORTS MODULE:src/named.ts:src/named.ts',
    );
    expect(links).toContain(
      'MODULE:src/star.ts:src/star.ts IMPORTS MODULE:src/named.ts:src/named.ts',
    );
  });

  it('does not connect duplicate names across files', () => {
    const analysis = analyze({
      'src/a.ts': `
        export function helper() { return 1; }
        export function run() { return helper(); }
      `,
      'src/b.ts': `
        export function helper() { return 2; }
        export function run() { return helper(); }
      `,
    });
    const links = relations(analysis);
    expect(links).toContain('FUNCTION:src/a.ts:run CALLS FUNCTION:src/a.ts:helper');
    expect(links).toContain('FUNCTION:src/b.ts:run CALLS FUNCTION:src/b.ts:helper');
    expect(links).not.toContain('FUNCTION:src/a.ts:run CALLS FUNCTION:src/b.ts:helper');
    expect(links).not.toContain('FUNCTION:src/b.ts:run CALLS FUNCTION:src/a.ts:helper');
    expect(nodeIds(analysis, 'helper')).toHaveLength(2);
  });

  it('classifies hooks, function components, and JSX without treating render as a call', () => {
    const analysis = analyze({
      'src/page.tsx': `
        export function useArticles() { return { items: [] as string[] }; }
        export function useCard() { return <p />; }
        export function ArticleList(props: { articles: string[] }) { return <ul />; }
        export function ArticlesPage() {
          const data = useArticles();
          return <ArticleList articles={data.items} />;
        }
        export function outer() {
          function Inner() { return <em />; }
          return Inner;
        }
      `,
    });
    expect(analysis.nodes.find((node) => node.name === 'useArticles')?.kind).toBe('REACT_HOOK');
    expect(analysis.nodes.find((node) => node.name === 'useCard')?.kind).toBe('REACT_HOOK');
    expect(analysis.nodes.find((node) => node.name === 'ArticleList')?.kind).toBe(
      'REACT_COMPONENT',
    );
    expect(analysis.nodes.find((node) => node.name === 'ArticlesPage')?.kind).toBe(
      'REACT_COMPONENT',
    );
    expect(analysis.nodes.find((node) => node.name === 'Inner')?.kind).toBe('REACT_COMPONENT');
    expect(analysis.nodes.find((node) => node.name === 'outer')?.kind).toBe('FUNCTION');
    const links = relations(analysis);
    expect(links).toContain(
      'REACT_COMPONENT:src/page.tsx:ArticlesPage USES_HOOK REACT_HOOK:src/page.tsx:useArticles',
    );
    expect(links).toContain(
      'REACT_COMPONENT:src/page.tsx:ArticlesPage RENDERS REACT_COMPONENT:src/page.tsx:ArticleList',
    );
    expect(links).not.toContain(
      'REACT_COMPONENT:src/page.tsx:ArticlesPage CALLS REACT_HOOK:src/page.tsx:useArticles',
    );
    expect(links).not.toContain(
      'REACT_COMPONENT:src/page.tsx:ArticlesPage CALLS REACT_COMPONENT:src/page.tsx:ArticleList',
    );
    expect(links).toContain(
      'FUNCTION:src/page.tsx:outer REFERENCES REACT_COMPONENT:src/page.tsx:Inner',
    );
  });

  it('records a function reference without turning it into a call', () => {
    const analysis = analyze({
      'src/query.ts': `
        export function getArticles() { return 1; }
        export function useArticles() {
          return { queryFn: getArticles };
        }
      `,
    });
    const links = relations(analysis);
    expect(links).toContain(
      'REACT_HOOK:src/query.ts:useArticles REFERENCES FUNCTION:src/query.ts:getArticles',
    );
    expect(links.some((link) => link.includes('CALLS') && link.includes('getArticles'))).toBe(
      false,
    );
  });

  it('diagnoses an unresolved relative import and does not invent an edge', () => {
    const analysis = analyze({
      'src/missing.ts': `
        import { missing } from './missing-file';
        export function run() { return 1; }
      `,
    });
    expect(analysis.diagnostics.map((item) => item.reason)).toContain('unresolved-import');
    expect(analysis.edges.some((edge) => edge.type === 'IMPORTS')).toBe(false);
    expect(JSON.stringify(analysis.diagnostics)).not.toContain(os.tmpdir());
  });

  it('diagnoses a dynamic call and does not treat the referenced function as called', () => {
    const analysis = analyze({
      'src/dynamic.ts': `
        export function read() { return 1; }
        const fns = [read];
        export function run() { return fns[0](); }
        export function load() { return import('./other'); }
      `,
      'src/other.ts': `export function other() { return 1; }\n`,
    });
    const links = relations(analysis);
    expect(analysis.diagnostics.map((item) => item.reason)).toContain('dynamic-call');
    expect(links).toContain(
      'MODULE:src/dynamic.ts:src/dynamic.ts REFERENCES FUNCTION:src/dynamic.ts:read',
    );
    expect(links.some((link) => link.includes('run CALLS') && link.includes('read'))).toBe(false);
    expect(links.some((link) => link.includes('IMPORTS') && link.includes('other'))).toBe(false);
  });

  it('records both directions of a cyclic import', () => {
    const analysis = analyze({
      'src/a.ts': `
        import { fromB } from './b';
        export function fromA() { return fromB(); }
      `,
      'src/b.ts': `
        import { fromA } from './a';
        export function fromB() { return fromA(); }
      `,
    });
    const links = relations(analysis);
    expect(links).toContain('MODULE:src/a.ts:src/a.ts IMPORTS MODULE:src/b.ts:src/b.ts');
    expect(links).toContain('MODULE:src/b.ts:src/b.ts IMPORTS MODULE:src/a.ts:src/a.ts');
    expect(links).toContain('FUNCTION:src/a.ts:fromA CALLS FUNCTION:src/b.ts:fromB');
    expect(links).toContain('FUNCTION:src/b.ts:fromB CALLS FUNCTION:src/a.ts:fromA');
  });

  it('does not create nodes for inline callbacks', () => {
    const analysis = analyze({
      'src/inline.ts': `
        export function run() {
          const values = [1];
          return values.map(() => 1);
        }
      `,
    });
    expect(analysis.nodes.map((node) => node.kind).sort()).toEqual(['FUNCTION', 'MODULE']);
    expect(analysis.nodes.map((node) => node.name).sort()).toEqual(['run', 'src/inline.ts']);
  });

  it('is deterministic and does not modify or execute the source', () => {
    const sentinel = path.join(os.tmpdir(), `fssync-structure-exec-${process.pid}.txt`);
    fs.rmSync(sentinel, { force: true });
    const source = `
      import { writeFileSync } from "node:fs";
      writeFileSync(${JSON.stringify(sentinel)}, "executed");
      process.exit(97);
      export function helper() { return 1; }
      export function run() { return helper(); }
    `;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-structure-stable-'));
    const file = path.join(root, 'src', 'stable.ts');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, source);
    const options = { projectRoot: root, frontendRoot: root };
    const first = analyzeStructure(options);
    const second = analyzeStructure(options);
    expect(second).toEqual(first);
    expect(fs.readFileSync(file, 'utf8')).toBe(source);
    expect(fs.existsSync(sentinel)).toBe(false);
    expect(process.exitCode).not.toBe(97);

    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-structure-copy-'));
    fs.mkdirSync(path.join(copy, 'src'), { recursive: true });
    fs.writeFileSync(path.join(copy, 'src', 'stable.ts'), source);
    const third = analyzeStructure({ projectRoot: copy, frontendRoot: copy });
    expect(third).toEqual(first);
  });

  it('records object methods, property arrows, and nested methods', () => {
    const analysis = analyze({
      'src/service.ts': `
        export const service = {
          async load() { return 1; },
          save: async () => 2,
          group: {
            async load() { return 3; },
            save: async () => 4,
          },
        };
        export class Box { load() { return 5; } }
        export function run() {
          service.load();
          service.save();
          service.group.load();
          const callback = service.save;
          return callback;
        }
        export function optional() { return service.load?.(); }
      `,
    });
    const loads = analysis.nodes
      .filter((node) => node.name === 'load')
      .sort((left, right) => left.line - right.line || left.column - right.column);
    const saves = analysis.nodes
      .filter((node) => node.name === 'save')
      .sort((left, right) => left.line - right.line || left.column - right.column);
    expect(loads.map((node) => node.kind)).toEqual(['FUNCTION', 'FUNCTION']);
    expect(saves.map((node) => node.kind)).toEqual(['FUNCTION', 'FUNCTION']);
    expect(analysis.nodes.some((node) => node.name === 'Box' || node.name === 'group')).toBe(false);
    expect(new Set(loads.map((node) => node.id)).size).toBe(2);
    const run = analysis.nodes.find((node) => node.name === 'run');
    const calledByRun = analysis.edges
      .filter((edge) => edge.type === 'CALLS' && edge.target === run?.id)
      .map((edge) => edge.source)
      .sort();
    expect(calledByRun).toEqual([loads[0]?.id, loads[1]?.id, saves[0]?.id].sort());
    expect(
      analysis.edges.some(
        (edge) =>
          edge.type === 'REFERENCES' && edge.source === saves[0]?.id && edge.target === run?.id,
      ),
    ).toBe(true);
    expect(
      analysis.edges.some(
        (edge) => edge.type === 'CALLS' && edge.source === saves[0]?.id && edge.target === run?.id,
      ),
    ).toBe(true);
    const optional = analysis.nodes.find((node) => node.name === 'optional');
    expect(
      analysis.edges.some(
        (edge) =>
          edge.type === 'CALLS' && edge.source === loads[0]?.id && edge.target === optional?.id,
      ),
    ).toBe(true);
  });

  it('keeps identical method names on different objects distinct', () => {
    const analysis = analyze({
      'src/pair.ts': `
        const left = { load() { return 1; } };
        const right = { load() { return 2; } };
        export function run() { left.load(); right.load(); }
      `,
    });
    const loads = analysis.nodes
      .filter((node) => node.name === 'load')
      .sort((left, right) => left.line - right.line);
    const run = analysis.nodes.find((node) => node.name === 'run');
    expect(loads).toHaveLength(2);
    expect(loads[0]?.id).not.toBe(loads[1]?.id);
    const sources = analysis.edges
      .filter((edge) => edge.type === 'CALLS' && edge.target === run?.id)
      .map((edge) => edge.source)
      .sort();
    expect(sources).toEqual([loads[0]?.id, loads[1]?.id].sort());
  });

  it('resolves an imported object method and a renamed binding', () => {
    const analysis = analyze({
      'src/service.ts': `export const service = { load() { return 1; } };\n`,
      'src/use.ts': `
        import { service as api } from './service';
        export function run() { return api.load(); }
        export function take() { const callback = api.load; return callback; }
      `,
    });
    const load = analysis.nodes.find((node) => node.name === 'load');
    const run = analysis.nodes.find((node) => node.name === 'run');
    const take = analysis.nodes.find((node) => node.name === 'take');
    expect(analysis.nodes.some((node) => node.name === 'api')).toBe(false);
    expect(
      analysis.edges.some(
        (edge) => edge.type === 'CALLS' && edge.source === load?.id && edge.target === run?.id,
      ),
    ).toBe(true);
    expect(
      analysis.edges.some(
        (edge) =>
          edge.type === 'REFERENCES' && edge.source === load?.id && edge.target === take?.id,
      ),
    ).toBe(true);
    expect(
      analysis.edges.some(
        (edge) => edge.type === 'CALLS' && edge.source === load?.id && edge.target === take?.id,
      ),
    ).toBe(false);
  });

  it('indexes Zustand-style object methods without treating create as their caller', () => {
    const source = `
      function create<T>(factory: (set: (value: unknown) => void) => T): T {
        return factory(() => undefined);
      }
      export const useAuth = create((set) => ({
        load: async () => 1,
        login: async (email: string) => email,
      }));
    `;
    const analysis = analyze({ 'src/auth.ts': source });
    const again = analyze({ 'src/auth.ts': source });
    expect(again).toEqual(analysis);
    expect(analysis.nodes.filter((node) => node.name === 'load')).toHaveLength(1);
    expect(analysis.nodes.filter((node) => node.name === 'login')).toHaveLength(1);
    expect(analysis.nodes.some((node) => node.name === 'useAuth')).toBe(false);
    const load = analysis.nodes.find((node) => node.name === 'load');
    const createNode = analysis.nodes.find((node) => node.name === 'create');
    expect(
      analysis.edges.some(
        (edge) =>
          edge.type === 'CALLS' && edge.source === load?.id && edge.target === createNode?.id,
      ),
    ).toBe(false);
    expect(
      analysis.nodes
        .filter((node) => node.kind === 'FUNCTION')
        .map((node) => node.name)
        .sort(),
    ).toEqual(['create', 'load', 'login']);
  });

  it('does not invent a call through a computed property', () => {
    const analysis = analyze({
      'src/dynamic-method.ts': `
        const methodName = "load";
        const service = { load() { return 1; }, [methodName]: () => 2 };
        export function run() { return service[methodName](); }
      `,
    });
    const run = analysis.nodes.find((node) => node.name === 'run');
    expect(analysis.diagnostics.map((item) => item.reason)).toContain('dynamic-call');
    expect(analysis.edges.some((edge) => edge.type === 'CALLS' && edge.target === run?.id)).toBe(
      false,
    );
    expect(analysis.nodes.some((node) => node.name === '(computed)')).toBe(true);
  });

  it('connects a query callback to the component that lexically owns it', () => {
    const analysis = analyze({
      'src/reader.tsx': `
        export function load() { return 1; }
        export function Reader() {
          const query = { queryFn: () => load() };
          return <article>{String(query)}</article>;
        }
      `,
    });
    const owned = ownership(analysis);
    expect(owned).toContain(
      'FUNCTION:src/reader.tsx:queryFn ENCLOSED_BY REACT_COMPONENT:src/reader.tsx:Reader',
    );
    expect(owned.some((link) => link.includes('FUNCTION:src/reader.tsx:load'))).toBe(false);
    expect(owned.some((link) => link.includes('MODULE:'))).toBe(false);
    const edge = analysis.edges.find(
      (item) =>
        item.type === 'ENCLOSED_BY' && item.evidence.some((entry) => entry.startsWith('owner ')),
    );
    expect(edge?.evidence.some((entry) => entry.startsWith('lexical src/reader.tsx:'))).toBe(true);
    expect(edge?.evidence.some((entry) => entry.includes('REACT_COMPONENT Reader'))).toBe(true);
    expect(edge?.evidence.join(' ')).not.toMatch(/runs|calls/i);
    expect(relations(analysis)).toContain(
      'FUNCTION:src/reader.tsx:queryFn CALLS FUNCTION:src/reader.tsx:load',
    );
  });

  it('selects the nearest owner for a nested callback', () => {
    const analysis = analyze({
      'src/nested-callback.tsx': `
        export function Page() {
          const outer = () => {
            const inner = () => 1;
            return inner();
          };
          return <div>{outer()}</div>;
        }
      `,
    });
    const owned = ownership(analysis);
    expect(owned).toContain(
      'FUNCTION:src/nested-callback.tsx:inner ENCLOSED_BY FUNCTION:src/nested-callback.tsx:outer',
    );
    expect(owned).toContain(
      'FUNCTION:src/nested-callback.tsx:outer ENCLOSED_BY REACT_COMPONENT:src/nested-callback.tsx:Page',
    );
    expect(owned).not.toContain(
      'FUNCTION:src/nested-callback.tsx:inner ENCLOSED_BY REACT_COMPONENT:src/nested-callback.tsx:Page',
    );
  });

  it('connects a nested custom hook to the hook that contains it', () => {
    const analysis = analyze({
      'src/hooks.ts': `
        export function useOuter() {
          function useInner() { return 1; }
          return useInner();
        }
      `,
    });
    expect(ownership(analysis)).toEqual([
      'REACT_HOOK:src/hooks.ts:useInner ENCLOSED_BY REACT_HOOK:src/hooks.ts:useOuter',
    ]);
    expect(relations(analysis)).toContain(
      'REACT_HOOK:src/hooks.ts:useOuter USES_HOOK REACT_HOOK:src/hooks.ts:useInner',
    );
    expect(relations(analysis)).not.toContain(
      'REACT_HOOK:src/hooks.ts:useOuter CALLS REACT_HOOK:src/hooks.ts:useInner',
    );
  });

  it('leaves a standalone function without a lexical owner', () => {
    const analysis = analyze({
      'src/alone.ts': `
        export function alone() { return 1; }
      `,
    });
    expect(ownership(analysis)).toEqual([]);
    expect(analysis.edges.some((edge) => edge.type === 'ENCLOSED_BY')).toBe(false);
  });

  it('records one nearest owner for each nested declaration', () => {
    const analysis = analyze({
      'src/levels.ts': `
        export function outer() {
          function left() { return 1; }
          function right() {
            function deep() { return 2; }
            return deep();
          }
          return left() + right();
        }
      `,
    });
    expect(ownership(analysis)).toEqual([
      'FUNCTION:src/levels.ts:deep ENCLOSED_BY FUNCTION:src/levels.ts:right',
      'FUNCTION:src/levels.ts:left ENCLOSED_BY FUNCTION:src/levels.ts:outer',
      'FUNCTION:src/levels.ts:right ENCLOSED_BY FUNCTION:src/levels.ts:outer',
    ]);
    expect(
      ownership(analysis).filter((link) => link.startsWith('FUNCTION:src/levels.ts:deep')),
    ).toHaveLength(1);
  });

  it('does not emit a self enclosure or a duplicate enclosure', () => {
    const analysis = analyze({
      'src/self.ts': `
        export function self() { return self(); }
        export function parent() {
          function child() { return child(); }
          return child();
        }
      `,
    });
    const enclosed = analysis.edges.filter((edge) => edge.type === 'ENCLOSED_BY');
    expect(enclosed.some((edge) => edge.source === edge.target)).toBe(false);
    expect(new Set(enclosed.map((edge) => `${edge.source}\0${edge.target}`)).size).toBe(
      enclosed.length,
    );
    expect(ownership(analysis)).toEqual([
      'FUNCTION:src/self.ts:child ENCLOSED_BY FUNCTION:src/self.ts:parent',
    ]);
  });

  it('serializes lexical ownership in stable order', () => {
    const files = {
      'src/b.ts': `
        export function beta() {
          function inner() { return 1; }
          return inner();
        }
      `,
      'src/a.ts': `
        export function alpha() {
          function inner() { return 1; }
          return inner();
        }
      `,
    };
    const first = analyze(files);
    const second = analyze(files);
    expect(second.nodes).toEqual(first.nodes);
    expect(second.edges).toEqual(first.edges);
    expect(JSON.stringify(second.edges)).toBe(JSON.stringify(first.edges));
    const enclosed = first.edges.filter((edge) => edge.type === 'ENCLOSED_BY');
    const sorted = [...enclosed].sort(
      (left, right) =>
        left.source.localeCompare(right.source) ||
        left.target.localeCompare(right.target) ||
        left.type.localeCompare(right.type),
    );
    expect(enclosed).toEqual(sorted);
    expect(ownership(first)).toEqual([
      'FUNCTION:src/a.ts:inner ENCLOSED_BY FUNCTION:src/a.ts:alpha',
      'FUNCTION:src/b.ts:inner ENCLOSED_BY FUNCTION:src/b.ts:beta',
    ]);
  });

  it('records a Zustand hook from the imported create symbol', () => {
    const analysis = analyze({
      'src/auth.ts': `
        import { create } from "zustand";
        export const useAuth = create((set) => ({
          login: async () => set(1),
        }));
        export function Page() {
          useAuth();
        }
      `,
    });
    const hook = analysis.nodes.find((node) => node.name === 'useAuth');
    const page = analysis.nodes.find((node) => node.name === 'Page');
    const login = analysis.nodes.find((node) => node.name === 'login');
    expect(hook?.kind).toBe('REACT_HOOK');
    expect(login?.kind).toBe('FUNCTION');
    expect(relations(analysis)).toContain(
      'FUNCTION:src/auth.ts:Page USES_HOOK REACT_HOOK:src/auth.ts:useAuth',
    );
    expect(
      analysis.edges.some(
        (edge) => edge.type === 'CALLS' && edge.source === hook?.id && edge.target === page?.id,
      ),
    ).toBe(false);
    expect(ownership(analysis).some((link) => link.includes('login ENCLOSED_BY'))).toBe(false);
  });

  it('records a Zustand hook when create is imported under an alias', () => {
    const analysis = analyze({
      'src/auth.ts': `
        import { create as makeStore } from "zustand";
        import * as store from "zustand";
        export const useAuth = makeStore(() => ({
          login: () => 1,
        }));
        export const useTheme = store.create(() => ({
          toggle: () => 1,
        }));
        export function Page() {
          useAuth();
          useTheme();
        }
      `,
    });
    expect(analysis.nodes.find((node) => node.name === 'useAuth')?.kind).toBe('REACT_HOOK');
    expect(analysis.nodes.find((node) => node.name === 'useTheme')?.kind).toBe('REACT_HOOK');
    expect(relations(analysis)).toContain(
      'FUNCTION:src/auth.ts:Page USES_HOOK REACT_HOOK:src/auth.ts:useAuth',
    );
    expect(relations(analysis)).toContain(
      'FUNCTION:src/auth.ts:Page USES_HOOK REACT_HOOK:src/auth.ts:useTheme',
    );
  });

  it('references a directly selected store action and does not call it', () => {
    const analysis = analyze({
      'src/auth.ts': `
        import { create } from "zustand";
        export const useAuth = create((set) => ({
          login: async () => set(1),
          logout() { return 1; },
        }));
        export function Page() {
          const login = useAuth((state) => state.login);
          return login();
        }
        export function Other() {
          useAuth((state) => {
            return state.logout;
          });
        }
      `,
    });
    const login = analysis.nodes.find((node) => node.name === 'login');
    const logout = analysis.nodes.find((node) => node.name === 'logout');
    const page = analysis.nodes.find((node) => node.name === 'Page');
    const other = analysis.nodes.find((node) => node.name === 'Other');
    const selector = analysis.edges.find(
      (edge) => edge.type === 'REFERENCES' && edge.source === login?.id && edge.target === page?.id,
    );
    expect(selector?.evidence).toEqual(['selector login', 'store action login']);
    expect(
      analysis.edges.some(
        (edge) => edge.type === 'CALLS' && edge.source === login?.id && edge.target === page?.id,
      ),
    ).toBe(false);
    expect(
      analysis.edges.some(
        (edge) =>
          edge.type === 'REFERENCES' && edge.source === logout?.id && edge.target === other?.id,
      ),
    ).toBe(true);
    expect(
      analysis.diagnostics.some(
        (diagnostic) =>
          diagnostic.reason === 'unresolved-callee' && diagnostic.detail.includes("'login'"),
      ),
    ).toBe(true);
    expect(relations(analysis)).toContain(
      'FUNCTION:src/auth.ts:Page USES_HOOK REACT_HOOK:src/auth.ts:useAuth',
    );
  });

  it('does not connect a dynamic or nested store selector to an action', () => {
    const analysis = analyze({
      'src/auth.ts': `
        import { create } from "zustand";
        export const useAuth = create(() => ({
          login: () => 1,
        }));
        export function Page(name: string) {
          useAuth((state) => state[name]);
          useAuth((state) => state.user.login);
          useAuth((state) => state?.login);
        }
      `,
    });
    const login = analysis.nodes.find((node) => node.name === 'login');
    expect(analysis.edges.some((edge) => edge.source === login?.id)).toBe(false);
    expect(relations(analysis)).toContain(
      'FUNCTION:src/auth.ts:Page USES_HOOK REACT_HOOK:src/auth.ts:useAuth',
    );
  });

  it('does not treat a mixed named import, a type-only import, or a shadow as the framework symbol', () => {
    const analysis = analyze({
      'src/auth.tsx': `
        import z, { helper } from "zustand";
        import type { create } from "zustand";
        import React, { useState } from "react";
        import type { useCallback } from "react";
        import { create as makeStore } from "zustand";
        import { useCallback as remember } from "react";
        export const useAuth = z.create(() => ({
          login: () => 1,
        }));
        export const useOther = helper.create(() => ({
          logout: () => 1,
        }));
        export const useTyped = create(() => ({
          load: () => 1,
        }));
        export function Page() {
          const create = () => 1;
          const useCallback = (fn: () => number) => fn;
          const shadowed = create();
          const go = React.useCallback(() => 1, []);
          const other = useState.useCallback(() => 2, []);
          const typed = useCallback(() => 3, []);
          const local = useCallback(() => 4);
          const remembered = remember(() => 5, []);
          go();
          remembered();
          return <button />;
        }
        void makeStore;
        void shadowed;
        void other;
        void typed;
        void local;
      `,
    });
    expect(analysis.nodes.find((node) => node.name === 'useAuth')?.kind).toBe('REACT_HOOK');
    expect(
      analysis.nodes.some((node) => node.name === 'useOther' || node.name === 'useTyped'),
    ).toBe(false);
    expect(nodeIds(analysis, 'go')).toHaveLength(1);
    expect(nodeIds(analysis, 'remembered')).toHaveLength(1);
    expect(
      analysis.nodes.some(
        (node) => node.name === 'other' || node.name === 'typed' || node.name === 'local',
      ),
    ).toBe(false);
    expect(relations(analysis)).toContain(
      'REACT_COMPONENT:src/auth.tsx:Page CALLS FUNCTION:src/auth.tsx:go',
    );
    expect(relations(analysis)).toContain(
      'REACT_COMPONENT:src/auth.tsx:Page CALLS FUNCTION:src/auth.tsx:remembered',
    );
  });

  it('does not link a selector when two store actions share its name', () => {
    const analysis = analyze({
      'src/auth.ts': `
        import { create } from "zustand";
        const name = "login";
        export const useAuth = create(() => ({
          login: () => 1,
          login: () => 2,
          [name]: () => 3,
        }));
        export function Page() {
          return useAuth((state) => state.login);
        }
      `,
    });
    const loginNodes = analysis.nodes.filter((node) => node.name === 'login');
    const page = analysis.nodes.find((node) => node.name === 'Page');
    expect(loginNodes.length).toBeGreaterThan(1);
    expect(
      analysis.edges.some(
        (edge) =>
          edge.type === 'REFERENCES' &&
          loginNodes.some((node) => node.id === edge.source) &&
          edge.target === page?.id,
      ),
    ).toBe(false);
    expect(relations(analysis)).toContain(
      'FUNCTION:src/auth.ts:Page USES_HOOK REACT_HOOK:src/auth.ts:useAuth',
    );
  });

  it('does not treat an unrelated create function or useAuth function as a Zustand store', () => {
    const analysis = analyze({
      'src/factory.ts': `
        export function create<T>(factory: () => T): T { return factory(); }
      `,
      'src/auth.ts': `
        import { create } from "./factory";
        export const useAuth = create(() => ({
          login: () => 1,
        }));
        function useSession() { return 1; }
        export function Page() {
          useSession();
          const login = useAuth((state: { login: () => number }) => state.login);
          return login();
        }
      `,
    });
    expect(analysis.nodes.some((node) => node.name === 'useAuth')).toBe(false);
    const login = analysis.nodes.find((node) => node.name === 'login');
    const page = analysis.nodes.find((node) => node.name === 'Page');
    expect(
      analysis.edges.some((edge) => edge.source === login?.id && edge.target === page?.id),
    ).toBe(false);
    expect(relations(analysis)).toContain(
      'FUNCTION:src/auth.ts:Page USES_HOOK REACT_HOOK:src/auth.ts:useSession',
    );
  });

  it('leaves Zustand set and get parameters unresolved', () => {
    const analysis = analyze({
      'src/auth.ts': `
        import { create } from "zustand";
        export const useAuth = create((set, get) => ({
          login: () => {
            set(1);
            return get();
          },
        }));
      `,
    });
    expect(analysis.nodes.some((node) => node.name === 'set' || node.name === 'get')).toBe(false);
    const details = analysis.diagnostics
      .filter((diagnostic) => diagnostic.reason === 'unresolved-callee')
      .map((diagnostic) => diagnostic.detail);
    expect(details.some((detail) => detail.includes("'set'"))).toBe(true);
    expect(details.some((detail) => detail.includes("'get'"))).toBe(true);
  });

  it('names a useCallback binding and connects a verified call without calling the registration', () => {
    const analysis = analyze({
      'src/page.tsx': `
        import { useCallback } from "react";
        export function Page() {
          const goToIdea = useCallback((index: number) => index, []);
          return <button onClick={() => goToIdea(1)} />;
        }
      `,
    });
    const callback = analysis.nodes.find((node) => node.name === 'goToIdea');
    const page = analysis.nodes.find((node) => node.name === 'Page');
    expect(callback?.kind).toBe('FUNCTION');
    expect(callback?.file).toBe('src/page.tsx');
    expect(callback && page && callback.line > page.line).toBe(true);
    expect(nodeIds(analysis, 'goToIdea')).toHaveLength(1);
    const calls = analysis.edges.filter(
      (edge) => edge.type === 'CALLS' && edge.source === callback?.id && edge.target === page?.id,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.evidence.some((item) => item.includes('useCallback'))).toBe(false);
    expect(ownership(analysis)).toContain(
      'FUNCTION:src/page.tsx:goToIdea ENCLOSED_BY REACT_COMPONENT:src/page.tsx:Page',
    );
  });

  it('names a useCallback binding when the React import is aliased', () => {
    const analysis = analyze({
      'src/page.tsx': `
        import { useCallback as remember } from "react";
        import * as React from "react";
        export function Page() {
          const go = remember(() => 1, []);
          const next = React.useCallback(() => 2, []);
          go();
          next();
          return <button />;
        }
      `,
    });
    expect(nodeIds(analysis, 'go')).toHaveLength(1);
    expect(nodeIds(analysis, 'next')).toHaveLength(1);
    expect(relations(analysis)).toContain(
      'REACT_COMPONENT:src/page.tsx:Page CALLS FUNCTION:src/page.tsx:go',
    );
    expect(relations(analysis)).toContain(
      'REACT_COMPONENT:src/page.tsx:Page CALLS FUNCTION:src/page.tsx:next',
    );
  });

  it('encloses a nested useCallback in the callback that contains it', () => {
    const analysis = analyze({
      'src/page.tsx': `
        import { useCallback } from "react";
        export function Page() {
          const outer = useCallback(() => {
            const inner = useCallback(() => 1, []);
            return inner();
          }, []);
          outer();
          return <section />;
        }
      `,
    });
    expect(ownership(analysis)).toEqual([
      'FUNCTION:src/page.tsx:inner ENCLOSED_BY FUNCTION:src/page.tsx:outer',
      'FUNCTION:src/page.tsx:outer ENCLOSED_BY REACT_COMPONENT:src/page.tsx:Page',
    ]);
    expect(relations(analysis)).toContain(
      'FUNCTION:src/page.tsx:outer CALLS FUNCTION:src/page.tsx:inner',
    );
    expect(relations(analysis)).toContain(
      'REACT_COMPONENT:src/page.tsx:Page CALLS FUNCTION:src/page.tsx:outer',
    );
    expect(
      analysis.edges.some(
        (edge) =>
          edge.type === 'CALLS' && edge.evidence.some((item) => item.includes('useCallback')),
      ),
    ).toBe(false);
  });

  it('does not duplicate a named callback when it is called more than once', () => {
    const source = `
      import { useCallback } from "react";
      export function Page() {
        const goToIdea = useCallback(() => 1, []);
        goToIdea();
        goToIdea();
        return <button />;
      }
    `;
    const analysis = analyze({ 'src/page.tsx': source });
    const again = analyze({ 'src/page.tsx': source });
    expect(again).toEqual(analysis);
    expect(nodeIds(analysis, 'goToIdea')).toHaveLength(1);
    const callback = analysis.nodes.find((node) => node.name === 'goToIdea');
    const page = analysis.nodes.find((node) => node.name === 'Page');
    expect(
      analysis.edges.filter(
        (edge) => edge.type === 'CALLS' && edge.source === callback?.id && edge.target === page?.id,
      ),
    ).toHaveLength(1);
    expect(
      analysis.edges.filter(
        (edge) =>
          edge.type === 'ENCLOSED_BY' && edge.source === callback?.id && edge.target === page?.id,
      ),
    ).toHaveLength(1);
  });

  it('does not name a callback passed to a local function called useCallback', () => {
    const analysis = analyze({
      'src/page.ts': `
        function useCallback<T>(fn: T): T { return fn; }
        export function Page() {
          const goToIdea = useCallback(() => 1);
          return goToIdea();
        }
      `,
    });
    expect(analysis.nodes.some((node) => node.name === 'goToIdea')).toBe(false);
    expect(
      analysis.diagnostics.some(
        (diagnostic) =>
          diagnostic.reason === 'unresolved-callee' && diagnostic.detail.includes("'goToIdea'"),
      ),
    ).toBe(true);
  });

  it('serializes Zustand and callback edges in stable order', () => {
    const files = {
      'src/auth.ts': `
        import { create } from "zustand";
        export const useAuth = create(() => ({
          login: () => 1,
        }));
      `,
      'src/page.tsx': `
        import { useCallback } from "react";
        import { useAuth } from "./auth";
        export function Page() {
          const goToIdea = useCallback(() => {
            const login = useAuth((state) => state.login);
            return login;
          }, []);
          goToIdea();
          return <button />;
        }
      `,
    };
    const first = analyze(files);
    const second = analyze(files);
    expect(second.nodes).toEqual(first.nodes);
    expect(second.edges).toEqual(first.edges);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    const sorted = [...first.edges].sort(
      (left, right) =>
        left.source.localeCompare(right.source) ||
        left.target.localeCompare(right.target) ||
        left.type.localeCompare(right.type) ||
        left.file.localeCompare(right.file) ||
        left.line - right.line ||
        left.column - right.column,
    );
    expect(first.edges).toEqual(sorted);
    expect(relations(first)).toContain(
      'FUNCTION:src/page.tsx:goToIdea REFERENCES FUNCTION:src/auth.ts:login',
    );
    expect(relations(first)).not.toContain(
      'FUNCTION:src/page.tsx:goToIdea CALLS FUNCTION:src/auth.ts:login',
    );
  });

  it('classifies a verified React setter and keeps the original diagnostic', () => {
    const analysis = analyze({
      'src/page.ts': `
        import { useState as useLocalState } from "react";
        import * as React from "react";
        import { useNavigate as go, useSearchParams } from "react-router";
        export function Page() {
          const [value, setValue] = useLocalState(0);
          const [mode, setMode] = React.useState("a");
          const [params, setParams] = useSearchParams();
          const navigate = go();
          setValue(1);
          setMode("b");
          setParams(params);
          navigate("/home");
          return value + mode;
        }
      `,
    });
    const setValue = analysis.diagnostics.find((item) => item.detail.includes("'setValue'"));
    const setMode = analysis.diagnostics.find((item) => item.detail.includes("'setMode'"));
    const navigate = analysis.diagnostics.find((item) => item.detail.includes("'navigate'"));
    expect(setValue).toMatchObject({
      reason: 'unresolved-callee',
      detail: "Call of 'setValue' does not resolve to one scanned function.",
      classification: 'framework-boundary',
      classificationEvidence: ['react useState setter'],
    });
    expect(setMode?.classification).toBe('framework-boundary');
    expect(setMode?.classificationEvidence).toEqual(['react useState setter']);
    expect(navigate).toMatchObject({
      classification: 'framework-boundary',
      classificationEvidence: ['react-router useNavigate'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'setParams'"))).toMatchObject({
      classification: 'framework-boundary',
      classificationEvidence: ['react-router useSearchParams setter'],
    });
    expect(analysis.diagnostics).toHaveLength(4);
    expect(
      analysis.edges.some(
        (edge) => edge.type === 'CALLS' && edge.evidence.join(' ').includes('setValue'),
      ),
    ).toBe(false);
    expect(analysis.classificationCounts['framework-boundary']).toBe(4);
  });

  it('does not classify a local function with a framework-like name as a framework binding', () => {
    const analysis = analyze({
      'src/page.ts': `
        function useState(initial: number) {
          return [initial, (next: number) => next] as const;
        }
        function setState(next: number) { return next; }
        export function Page(set: (value: number) => void) {
          const [value, setValue] = useState(0);
          setValue(1);
          setState(2);
          set(3);
          return value;
        }
      `,
    });
    expect(relations(analysis)).toContain(
      'FUNCTION:src/page.ts:Page CALLS FUNCTION:src/page.ts:setState',
    );
    expect(analysis.diagnostics.map((item) => item.detail).sort()).toEqual([
      "Call of 'set' does not resolve to one scanned function.",
      "Call of 'setValue' does not resolve to one scanned function.",
    ]);
    expect(analysis.diagnostics.find((item) => item.detail.includes("'setValue'"))).toMatchObject({
      classification: 'unresolved-local',
      classificationEvidence: ['local call useState'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'set'"))).toMatchObject({
      classification: 'unresolved-local',
      classificationEvidence: ['parameter set'],
    });
    expect(analysis.diagnostics.some((item) => item.classification === 'framework-boundary')).toBe(
      false,
    );
  });

  it('classifies verified query methods, unknown methods, external calls, and dynamic calls', () => {
    const source = `
      import { useQuery } from "@tanstack/react-query";
      import { cva } from "class-variance-authority";
      const buttonStyles = cva("box");
      export function Page(name: string) {
        const { refetch, custom } = useQuery();
        const target = { load() { return 1; } };
        refetch();
        custom();
        buttonStyles();
        return target[name]();
      }
    `;
    const analysis = analyze({ 'src/page.ts': source });
    const again = analyze({ 'src/page.ts': source });
    expect(again.diagnostics).toEqual(analysis.diagnostics);
    expect(again.classificationCounts).toEqual(analysis.classificationCounts);
    expect(JSON.stringify(again.classificationCounts)).toBe(
      JSON.stringify(analysis.classificationCounts),
    );
    expect(analysis.diagnostics.find((item) => item.detail.includes("'refetch'"))).toMatchObject({
      classification: 'framework-boundary',
      classificationEvidence: ['@tanstack/react-query useQuery refetch'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'custom'"))).toMatchObject({
      classification: 'unknown',
      classificationEvidence: [
        'property custom on @tanstack/react-query useQuery is not a verified method',
      ],
    });
    expect(
      analysis.diagnostics.find((item) => item.detail.includes("'buttonStyles'")),
    ).toMatchObject({
      reason: 'unresolved-callee',
      detail: "Call of 'buttonStyles' does not resolve to one scanned function.",
      classification: 'unknown',
      classificationEvidence: ['module class-variance-authority does not resolve'],
    });
    expect(analysis.diagnostics.find((item) => item.reason === 'dynamic-call')).toMatchObject({
      detail: 'Call target is not a static identifier or property.',
      classification: 'unsupported-pattern',
      classificationEvidence: ['call target is not a static identifier or property'],
    });
    expect(analysis.classificationCounts).toEqual({
      'framework-boundary': 1,
      'external-boundary': 0,
      'unsupported-pattern': 1,
      'unresolved-local': 0,
      unknown: 2,
    });
  });

  it('treats a resolved project alias as local and an unresolved package specifier as unknown', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-structure-'));
    const files: Record<string, string> = {
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'Bundler',
          strict: true,
          noEmit: true,
          baseUrl: '.',
          paths: { '@/*': ['src/*'] },
        },
      }),
      'src/local/useThing.ts': `
        export function useThing() {
          return (value: number) => value;
        }
      `,
      'src/page.ts': `
        import { useThing as useLocalThing } from "@/local/useThing";
        import { cva } from "class-variance-authority";
        const buttonStyles = cva("box");
        export function Page() {
          const setValue = useLocalThing();
          setValue(1);
          buttonStyles();
          return 1;
        }
      `,
    };
    for (const [relative, contents] of Object.entries(files)) {
      const target = path.join(root, relative);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents);
    }
    const analysis = analyzeStructure({
      projectRoot: root,
      frontendRoot: root,
      tsconfigPath: path.join(root, 'tsconfig.json'),
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'setValue'"))).toMatchObject({
      reason: 'unresolved-callee',
      detail: "Call of 'setValue' does not resolve to one scanned function.",
      classification: 'unresolved-local',
      classificationEvidence: ['local call useLocalThing'],
    });
    expect(
      analysis.diagnostics.find((item) => item.detail.includes("'buttonStyles'")),
    ).toMatchObject({
      classification: 'unknown',
      classificationEvidence: ['module class-variance-authority does not resolve'],
    });
    expect(analysis.diagnostics.some((item) => item.classification === 'framework-boundary')).toBe(
      false,
    );
  });

  it('does not treat a type-only import, a named import, or an unresolved specifier as a proven boundary', () => {
    const analysis = analyze({
      'src/page.tsx': `
        import type { useState } from "react";
        import { type useReducer } from "react";
        import React, { helper } from "react";
        import { helper as missing } from "src/utils";
        const missingValue = missing();
        export function Page() {
          const [value, setValue] = useState(0);
          const [count, dispatch] = useReducer(0);
          const [mode, setMode] = React.useState("a");
          const [other, setOther] = helper.useState(0);
          setValue(1);
          dispatch(1);
          setMode("b");
          setOther(1);
          missingValue();
          return value + count + mode + other;
        }
      `,
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'setValue'"))).toMatchObject({
      classification: 'unknown',
      classificationEvidence: ['import is type-only'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'dispatch'"))).toMatchObject({
      classification: 'unknown',
      classificationEvidence: ['import is type-only'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'setMode'"))).toMatchObject({
      classification: 'framework-boundary',
      classificationEvidence: ['react useState setter'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'setOther'"))).toMatchObject({
      classification: 'unknown',
      classificationEvidence: ['unverified react helper result'],
    });
    expect(
      analysis.diagnostics.find((item) => item.detail.includes("'missingValue'")),
    ).toMatchObject({
      classification: 'unknown',
      classificationEvidence: ['module src/utils does not resolve'],
    });
  });

  it('classifies a package result only after the module resolves under node_modules', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-structure-'));
    const files: Record<string, string> = {
      'node_modules/class-variance-authority/package.json': JSON.stringify({
        name: 'class-variance-authority',
        version: '1.0.0',
        types: 'index.d.ts',
      }),
      'node_modules/class-variance-authority/index.d.ts':
        'export declare function cva(input: string): () => string;\n',
      'src/page.ts': `
        import { cva } from "class-variance-authority";
        import * as styles from "class-variance-authority";
        const buttonStyles = cva("box");
        const namespaced = styles.cva("box");
        export function Button() {
          buttonStyles();
          namespaced();
          return 1;
        }
      `,
    };
    for (const [relative, contents] of Object.entries(files)) {
      const target = path.join(root, relative);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, contents);
    }
    const analysis = analyzeStructure({ projectRoot: root, frontendRoot: root });
    expect(
      analysis.diagnostics.find((item) => item.detail.includes("'buttonStyles'")),
    ).toMatchObject({
      detail: "Call of 'buttonStyles' does not resolve to one scanned function.",
      classification: 'external-boundary',
      classificationEvidence: ['external module class-variance-authority import cva'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'namespaced'"))).toMatchObject(
      {
        classification: 'external-boundary',
        classificationEvidence: ['external module class-variance-authority import cva'],
      },
    );
    expect(analysis.classificationCounts['external-boundary']).toBe(2);
    expect(analysis.classificationCounts['framework-boundary']).toBe(0);
  });

  it('classifies Zustand parameters and selected actions without adding a call edge', () => {
    const analysis = analyze({
      'src/auth.ts': `
        import { create } from "zustand";
        export const useAuth = create((set) => ({
          login: () => set(1),
        }));
        export function Page() {
          const login = useAuth((state) => state.login);
          return login();
        }
      `,
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'set'"))).toMatchObject({
      classification: 'framework-boundary',
      classificationEvidence: ['zustand create parameter set'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'login'"))).toMatchObject({
      detail: "Call of 'login' does not resolve to one scanned function.",
      classification: 'unsupported-pattern',
      classificationEvidence: ['selected zustand action login'],
    });
    const login = analysis.nodes.find((node) => node.name === 'login');
    const page = analysis.nodes.find((node) => node.name === 'Page');
    expect(
      analysis.edges.some(
        (edge) => edge.type === 'CALLS' && edge.source === login?.id && edge.target === page?.id,
      ),
    ).toBe(false);
    expect(analysis.diagnostics).toHaveLength(2);
  });

  it('keeps a copied query method and a local JSX binding unresolved', () => {
    const analysis = analyze({
      'src/page.tsx': `
        import { useQuery } from "@tanstack/react-query";
        function useHomeFeed() {
          const query = useQuery();
          return { refetch: query.refetch };
        }
        export function Page() {
          const feed = useHomeFeed();
          return feed.refetch();
        }
        export function Card(props: { as?: () => null }) {
          const Comp = props.as ?? Card;
          return <Comp />;
        }
        export function Slot({ as: View }: { as: () => null }) {
          return <View />;
        }
      `,
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'refetch'"))).toMatchObject({
      reason: 'unresolved-callee',
      classification: 'unresolved-local',
      classificationEvidence: ['property refetch on local call useHomeFeed'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'Comp'"))).toMatchObject({
      reason: 'unresolved-jsx',
      detail: "JSX tag 'Comp' does not resolve to one scanned component.",
      classification: 'unresolved-local',
      classificationEvidence: ['local binding Comp'],
    });
    expect(analysis.diagnostics.find((item) => item.detail.includes("'View'"))).toMatchObject({
      reason: 'unresolved-jsx',
      classification: 'unresolved-local',
      classificationEvidence: ['parameter View'],
    });
    expect(analysis.diagnostics.some((item) => item.classification === 'framework-boundary')).toBe(
      false,
    );
  });
});

function ownership(analysis: StructureAnalysis): string[] {
  const byId = new Map(analysis.nodes.map((node) => [node.id, node]));
  return analysis.edges
    .filter((edge) => edge.type === 'ENCLOSED_BY')
    .map((edge) => {
      const source = byId.get(edge.source);
      const target = byId.get(edge.target);
      const sourceLabel = source ? `${source.kind}:${source.file}:${source.name}` : edge.source;
      const targetLabel = target ? `${target.kind}:${target.file}:${target.name}` : edge.target;
      return `${sourceLabel} ENCLOSED_BY ${targetLabel}`;
    })
    .sort((left, right) => left.localeCompare(right));
}
