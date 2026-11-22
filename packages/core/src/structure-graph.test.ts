import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseOpenApi } from '@fssync/openapi';
import { analyzeFrontend, analyzeStructure } from '@fssync/react-analyzer';
import { describe, expect, it } from 'vitest';
import { buildDependencyGraph } from './api-graph.js';
import { evaluateCalls } from './compare.js';
import { buildCodeDependencyGraph } from './structure-graph.js';

const contract = parseOpenApi({
  openapi: '3.0.3',
  paths: {
    '/api/articles': {
      get: { responses: { '200': { description: 'Articles' } } },
    },
    '/api/example/bookmarks/{contentId}': {
      post: { responses: { '204': { description: 'Saved' } } },
      delete: { responses: { '204': { description: 'Removed' } } },
    },
  },
});

function writeProject(files: Record<string, string>): { root: string; frontend: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-code-graph-'));
  const frontend = path.join(root, 'web');
  for (const [relative, contents] of Object.entries(files)) {
    const target = path.join(frontend, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  }
  return { root, frontend };
}

const apiHelper = `
  export async function api<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(path, { ...init, headers: {} });
    return (await response.json()) as T;
  }
`;

describe('code dependency graph', () => {
  it('links a verified call through a reference and a hook without treating JSX as an API dependent', () => {
    const fixture = writeProject({
      'src/articles.ts': `
        ${apiHelper}
        export async function getArticles() {
          return api("/api/articles");
        }
      `,
      'src/use-articles.ts': `
        import { getArticles } from './articles';
        export function useArticles() {
          return { queryFn: getArticles };
        }
      `,
      'src/list.tsx': `
        export function ArticleList(props: { articles: unknown[] }) {
          return <ul />;
        }
      `,
      'src/page.tsx': `
        import { useArticles } from './use-articles';
        import { ArticleList } from './list';
        export function ArticlesPage() {
          useArticles();
          return <ArticleList articles={[]} />;
        }
      `,
    });
    const options = { projectRoot: fixture.root, frontendRoot: fixture.frontend };
    const calls = evaluateCalls(contract, analyzeFrontend(options).calls);
    const structure = analyzeStructure(options);
    const before = JSON.parse(JSON.stringify(calls)) as typeof calls;
    const api = buildDependencyGraph(calls);
    const apiJson = api.graph.toJSON();
    const result = buildCodeDependencyGraph(structure, calls);

    expect(calls).toEqual(before);
    expect(result.omissions).toEqual([]);
    expect(result.linkedCalls).toBe(1);
    for (const node of apiJson.nodes) expect(result.graph.toJSON().nodes).toContainEqual(node);
    for (const edge of apiJson.edges) expect(result.graph.toJSON().edges).toContainEqual(edge);

    const operation = result.graph.getNodes().find((node) => node.type === 'API_OPERATION');
    const getArticles = result.graph.getNodes().find((node) => node.name === 'getArticles');
    const useArticles = result.graph.getNodes().find((node) => node.name === 'useArticles');
    const page = result.graph.getNodes().find((node) => node.name === 'ArticlesPage');
    const list = result.graph.getNodes().find((node) => node.name === 'ArticleList');
    expect(operation?.id).toBe('operation:GET /api/articles');
    expect(getArticles?.type).toBe('FUNCTION');
    expect(useArticles?.type).toBe('REACT_HOOK');
    expect(page?.type).toBe('REACT_COMPONENT');
    expect(list?.type).toBe('REACT_COMPONENT');

    const pathIds = result.graph.findShortestDependencyPath(operation!.id, page!.id);
    const names = pathIds?.map((id) => result.graph.getNode(id)?.name);
    expect(names).toEqual([
      'GET /api/articles',
      'GET /api/articles',
      'getArticles',
      'useArticles',
      'ArticlesPage',
    ]);
    const dependents = result.graph.getTransitiveDependents(operation!.id);
    expect(dependents).toContain(getArticles!.id);
    expect(dependents).toContain(useArticles!.id);
    expect(dependents).toContain(page!.id);
    expect(dependents).not.toContain(list!.id);

    const reference = result.graph
      .getEdges()
      .find((edge) => edge.source === getArticles!.id && edge.target === useArticles!.id);
    expect(reference?.type).toBe('REFERENCES');
    expect(
      result.graph
        .getEdges()
        .some(
          (edge) =>
            edge.type === 'CALLS' &&
            edge.source === getArticles!.id &&
            edge.target === useArticles!.id,
        ),
    ).toBe(false);
    expect(
      result.graph.getEdges().some((edge) => edge.type === 'RENDERS' && edge.source === list!.id),
    ).toBe(true);
    expect(JSON.stringify(result.graph.toJSON())).not.toContain(fixture.root);
  });

  it('attaches a nested call to the inner function and leaves an ambiguous call unattached', () => {
    const fixture = writeProject({
      'src/nested.ts': `
        ${apiHelper}
        export async function outer() {
          async function inner() {
            return api("/api/articles");
          }
          return inner();
        }
      `,
      'src/bookmark.ts': `
        ${apiHelper}
        export async function toggle(id: string, next: boolean) {
          await api(\`/api/example/bookmarks/\${id}\`, { method: next ? "POST" : "DELETE" });
        }
      `,
    });
    const options = { projectRoot: fixture.root, frontendRoot: fixture.frontend };
    const evaluated = evaluateCalls(contract, analyzeFrontend(options).calls);
    const structure = analyzeStructure(options);
    const result = buildCodeDependencyGraph(structure, evaluated);
    const inner = result.graph.getNodes().find((node) => node.name === 'inner');
    const outer = result.graph.getNodes().find((node) => node.name === 'outer');
    const call = result.graph.getNodes().find((node) => node.type === 'API_CALL');
    expect(result.linkedCalls).toBe(1);
    expect(result.omissions.map((item) => item.reason)).toEqual(['ambiguous']);
    expect(call && inner && result.graph.getDirectDependents(call.id)).toEqual([inner.id]);
    expect(outer && call && result.graph.getDirectDependents(call.id)).not.toContain(outer.id);
    expect(result.graph.getEdges().filter((edge) => edge.source.startsWith('call:'))).toHaveLength(
      1,
    );
  });

  it('traverses a cyclic import without repeating nodes', () => {
    const fixture = writeProject({
      'src/a.ts': `
        import { fromB } from './b';
        export function fromA() { return fromB(); }
      `,
      'src/b.ts': `
        import { fromA } from './a';
        export function fromB() { return fromA(); }
      `,
    });
    const options = { projectRoot: fixture.root, frontendRoot: fixture.frontend };
    const first = analyzeStructure(options);
    const second = analyzeStructure(options);
    expect(second).toEqual(first);
    const result = buildCodeDependencyGraph(first);
    const fromA = result.graph.getNodes().find((node) => node.name === 'fromA');
    const fromB = result.graph.getNodes().find((node) => node.name === 'fromB');
    expect(fromA && fromB).toBeTruthy();
    const dependents = result.graph.getTransitiveDependents(fromA!.id);
    expect(new Set(dependents).size).toBe(dependents.length);
    expect(dependents).toContain(fromB!.id);
    const cycles = result.graph.detectCycles();
    expect(cycles.some((cycle) => cycle.includes(fromA!.id) && cycle.includes(fromB!.id))).toBe(
      true,
    );
    expect(result.graph.toJSON()).toEqual(buildCodeDependencyGraph(second).graph.toJSON());
  });

  it('attaches verified calls to object methods inside a create callback', () => {
    const fixture = writeProject({
      'src/auth.ts': `
        ${apiHelper}
        function create<T>(factory: (set: (value: unknown) => void) => T): T {
          return factory(() => undefined);
        }
        export const useAuth = create((set) => ({
          async load() {
            return api("/api/auth/me");
          },
          login: async () => {
            return api("/api/auth/login", { method: "POST" });
          },
        }));
      `,
    });
    const authContract = parseOpenApi({
      openapi: '3.0.3',
      paths: {
        '/api/auth/me': { get: { responses: { '200': { description: 'User' } } } },
        '/api/auth/login': { post: { responses: { '200': { description: 'User' } } } },
      },
    });
    const options = { projectRoot: fixture.root, frontendRoot: fixture.frontend };
    const evaluated = evaluateCalls(authContract, analyzeFrontend(options).calls);
    const result = buildCodeDependencyGraph(analyzeStructure(options), evaluated);
    const load = result.graph.getNodes().find((node) => node.name === 'load');
    const login = result.graph.getNodes().find((node) => node.name === 'login');
    const me = result.graph
      .getNodes()
      .find((node) => node.type === 'API_CALL' && node.name.includes('/api/auth/me'));
    const loginCall = result.graph
      .getNodes()
      .find((node) => node.type === 'API_CALL' && node.name.includes('/api/auth/login'));
    expect(result.omissions).toEqual([]);
    expect(result.linkedCalls).toBe(2);
    expect(load && me && result.graph.getDirectDependents(me.id)).toEqual([load.id]);
    expect(login && loginCall && result.graph.getDirectDependents(loginCall.id)).toEqual([
      login.id,
    ]);
    const operation = result.graph
      .getNodes()
      .find((node) => node.id === 'operation:GET /api/auth/me');
    expect(
      operation && load && result.graph.findShortestDependencyPath(operation.id, load.id),
    ).toEqual([operation.id, me!.id, load.id]);
    expect(
      result.graph.getEdges().some((edge) => edge.source === load?.id && edge.type === 'CALLS'),
    ).toBe(false);
  });
});
