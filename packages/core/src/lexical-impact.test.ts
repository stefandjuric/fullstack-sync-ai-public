import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { analyzeChangeImpact } from './impact.js';
import { buildProjectDependencyGraph } from './project-graph.js';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('lexical impact on a scanned project', () => {
  it('fails to reach the named component when ENCLOSED_BY is absent from the path', () => {
    const root = writeReader();
    const snapshot = buildProjectDependencyGraph({
      projectRoot: root,
      config: loadConfig(path.join(root, 'fssync.config.json')),
    });
    const operation = snapshot.nodes.find((node) => node.id === 'operation:GET /api/items');
    const page = snapshot.nodes.find(
      (node) => node.type === 'REACT_COMPONENT' && node.name === 'Page',
    );
    const queryFn = snapshot.nodes.find(
      (node) => node.type === 'FUNCTION' && node.name === 'queryFn',
    );
    const enclosure = snapshot.edges.find(
      (edge) =>
        edge.type === 'ENCLOSED_BY' && edge.source === queryFn?.id && edge.target === page?.id,
    );
    expect(operation).toBeDefined();
    expect(enclosure?.evidence.some((item) => item.startsWith('lexical '))).toBe(true);
    expect(enclosure?.evidence.some((item) => item.includes('REACT_COMPONENT Page'))).toBe(true);

    const semantic = analyzeChangeImpact(snapshot, {
      nodeId: operation?.id ?? '',
      relation: 'semantic',
      maxDepth: 8,
      limit: 100,
    });
    const pageImpact = semantic.impacted.find((item) => item.id === page?.id);
    expect(pageImpact?.edges.map((edge) => edge.type)).toContain('ENCLOSED_BY');
    expect(
      semantic.impacted.some((item) => item.name === 'App' && item.type === 'REACT_COMPONENT'),
    ).toBe(true);
    expect(semantic.impacted.some((item) => item.id === 'module:web/src/main.tsx')).toBe(false);
    expect(semantic.impacted.some((item) => item.id === 'module:web/src/side.ts')).toBe(false);
    const app = semantic.impacted.find(
      (item) => item.name === 'App' && item.type === 'REACT_COMPONENT',
    );
    expect(app?.edges.at(-1)?.type).toBe('RENDERS');

    const withoutEnclosure = {
      ...snapshot,
      edges: snapshot.edges.filter((edge) => edge.type !== 'ENCLOSED_BY'),
      edgeCount: snapshot.edges.filter((edge) => edge.type !== 'ENCLOSED_BY').length,
    };
    const dropped = analyzeChangeImpact(withoutEnclosure, {
      nodeId: operation?.id ?? '',
      relation: 'semantic',
      maxDepth: 8,
      limit: 100,
    });
    expect(dropped.impacted.some((item) => item.id === page?.id)).toBe(false);

    const all = analyzeChangeImpact(snapshot, {
      nodeId: operation?.id ?? '',
      relation: 'all',
      maxDepth: 8,
      limit: 100,
    });
    expect(all.impacted.some((item) => item.id === 'module:web/src/main.tsx')).toBe(true);
    expect(all.impacted.some((item) => item.id === page?.id)).toBe(true);

    const moduleFromOperation = analyzeChangeImpact(snapshot, {
      nodeId: operation?.id ?? '',
      relation: 'module',
      maxDepth: 8,
      limit: 100,
    });
    expect(moduleFromOperation.impacted).toEqual([]);
    const helper = snapshot.nodes.find(
      (node) => node.type === 'FUNCTION' && node.name === 'getItem',
    );
    const moduleFromHelper = analyzeChangeImpact(snapshot, {
      nodeId: helper?.id ?? '',
      relation: 'module',
      maxDepth: 8,
      limit: 100,
    });
    expect(moduleFromHelper.impacted.map((item) => item.id)).toEqual(
      expect.arrayContaining(['module:web/src/main.tsx', 'module:web/src/side.ts']),
    );
    expect(moduleFromHelper.impacted.every((item) => item.type === 'MODULE')).toBe(true);
    expect(
      moduleFromHelper.impacted.every((item) =>
        item.edges.every((edge) => edge.type === 'IMPORTS'),
      ),
    ).toBe(true);
  });
});

function writeReader(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-lexical-impact-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, 'web/src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'openapi.json'),
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'reader', version: '1' },
      paths: { '/api/items': { get: { responses: { '200': { description: 'ok' } } } } },
    }),
  );
  fs.writeFileSync(
    path.join(root, 'fssync.config.json'),
    JSON.stringify({ frontend: { root: './web' }, backend: { openapi: './openapi.json' } }),
  );
  fs.writeFileSync(
    path.join(root, 'web/tsconfig.json'),
    JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', jsx: 'react-jsx', strict: true },
      include: ['src'],
    }),
  );
  fs.writeFileSync(
    path.join(root, 'web/src/api.ts'),
    'export function getItem() { return fetch("/api/items"); }\n',
  );
  fs.writeFileSync(
    path.join(root, 'web/src/Page.tsx'),
    [
      'import { getItem } from "./api";',
      'export function Page() {',
      '  const query = { queryFn: () => getItem() };',
      '  return <section>{String(query)}</section>;',
      '}',
      '',
    ].join('\n'),
  );
  fs.writeFileSync(
    path.join(root, 'web/src/App.tsx'),
    [
      'import { Page } from "./Page";',
      'export function App() {',
      '  return <Page />;',
      '}',
      '',
    ].join('\n'),
  );
  fs.writeFileSync(
    path.join(root, 'web/src/main.tsx'),
    'import { App } from "./App";\nexport const ready = true;\n',
  );
  fs.writeFileSync(
    path.join(root, 'web/src/side.ts'),
    'import { getItem } from "./api";\nexport function unused() { return 1; }\n',
  );
  return root;
}
