import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fromJSON } from '@fssync/graph';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { analyzeChangeImpact } from './impact.js';
import { buildProjectDependencyGraph, projectGraphFingerprint } from './project-graph.js';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('buildProjectDependencyGraph', () => {
  it('returns a schema 1.1.0 graph and leaves an unmatched call off the graph', () => {
    const root = writeProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: {
          '/api/items': { get: { responses: { '200': { description: 'ok' } } } },
        },
      },
      source: `
        export function load() { return fetch("/api/items"); }
        export function missing() { return fetch("/api/missing"); }
        export function run(name: string) { return load[name](); }
      `,
    });
    const first = build(root);
    const second = build(root);
    expect(first.schemaVersion).toBe('1.1.0');
    expect(first.linkedCalls).toBe(1);
    expect(first.omissions.map((item) => item.reason)).toContain('missing-endpoint');
    expect(first.diagnostics.map((item) => item.reason)).toContain('dynamic-call');
    expect(
      first.nodes.some((node) => node.type === 'API_CALL' && node.name.includes('/api/missing')),
    ).toBe(false);
    expect(
      fromJSON({
        schemaVersion: first.schemaVersion,
        nodes: first.nodes,
        edges: first.edges,
      }).toJSON(),
    ).toEqual({
      schemaVersion: first.schemaVersion,
      nodes: first.nodes,
      edges: first.edges,
    });
    expect(second.nodes).toEqual(first.nodes);
    expect(second.edges).toEqual(first.edges);
    expect(second.omissions).toEqual(first.omissions);
    expect(second.diagnostics).toEqual(first.diagnostics);
    expect(second.symbolSpans).toEqual(first.symbolSpans);
    expect(first.symbolSpans?.some((span) => span.nodeId.includes(':load'))).toBe(true);
    expect(first.nodes.every((node) => !('endLine' in node))).toBe(true);
    expect(projectGraphFingerprint(options(root), path.join(root, 'fssync.config.json'))).toBe(
      projectGraphFingerprint(options(root), path.join(root, 'fssync.config.json')),
    );
  });

  it('attaches a store method call without treating a selector as that call', () => {
    const root = writeProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: {
          '/api/auth/login': {
            post: { responses: { '200': { description: 'ok' } } },
          },
        },
      },
      source: `
        function create<T>(factory: (set: (value: unknown) => void) => T): T {
          return factory(() => undefined);
        }
        export const useAuth = create((set) => ({
          login: async () => fetch("/api/auth/login", { method: "POST" }),
        }));
        export function page() {
          const login = useAuth((state: { login: () => Promise<unknown> }) => state.login);
          return login();
        }
      `,
    });
    const snapshot = build(root);
    const login = snapshot.nodes.find((node) => node.type === 'FUNCTION' && node.name === 'login');
    const page = snapshot.nodes.find((node) => node.name === 'page');
    const call = snapshot.nodes.find((node) => node.type === 'API_CALL');
    expect(login).toBeDefined();
    expect(snapshot.linkedCalls).toBe(1);
    expect(
      snapshot.edges.some(
        (edge) => edge.source === call?.id && edge.target === login?.id && edge.type === 'CALLS',
      ),
    ).toBe(true);
    expect(
      snapshot.edges.some(
        (edge) => edge.type === 'CALLS' && edge.source === login?.id && edge.target === page?.id,
      ),
    ).toBe(false);
  });

  it('keeps API matching when a Zustand selector references an action without calling it', () => {
    const root = writeProject({
      openapi: {
        openapi: '3.0.3',
        info: { title: 'mini', version: '1' },
        paths: {
          '/api/auth/login': {
            post: { responses: { '200': { description: 'ok' } } },
          },
        },
      },
      source: `
        import { create } from "zustand";
        export const useAuth = create((set: (value: unknown) => void) => ({
          login: async () => fetch("/api/auth/login", { method: "POST" }),
        }));
        export function Page() {
          const login = useAuth((state: { login: () => Promise<unknown> }) => state.login);
          return login();
        }
      `,
    });
    const snapshot = build(root);
    const login = snapshot.nodes.find((node) => node.type === 'FUNCTION' && node.name === 'login');
    const page = snapshot.nodes.find((node) => node.name === 'Page');
    const hook = snapshot.nodes.find((node) => node.name === 'useAuth');
    const call = snapshot.nodes.find((node) => node.type === 'API_CALL');
    const operation = snapshot.nodes.find((node) => node.type === 'API_OPERATION');
    expect(hook?.type).toBe('REACT_HOOK');
    expect(snapshot.linkedCalls).toBe(1);
    expect(
      snapshot.edges.some(
        (edge) => edge.source === call?.id && edge.target === login?.id && edge.type === 'CALLS',
      ),
    ).toBe(true);
    expect(
      snapshot.edges.some(
        (edge) => edge.type === 'CALLS' && edge.source === login?.id && edge.target === page?.id,
      ),
    ).toBe(false);
    expect(
      snapshot.edges.some(
        (edge) =>
          edge.type === 'REFERENCES' &&
          edge.source === login?.id &&
          edge.target === page?.id &&
          edge.evidence?.includes('selector login'),
      ),
    ).toBe(true);
    const impact = analyzeChangeImpact(snapshot, {
      nodeId: operation?.id ?? '',
      relation: 'semantic',
    });
    const reached = impact.impacted.find((node) => node.name === 'Page');
    expect(reached?.edges.map((edge) => edge.type)).toEqual([
      'CONSUMES_API',
      'CALLS',
      'REFERENCES',
    ]);
    const callsOnly = analyzeChangeImpact(snapshot, {
      nodeId: login?.id ?? '',
      relation: 'semantic',
      edgeType: 'CALLS',
    });
    expect(callsOnly.impacted.some((node) => node.name === 'Page')).toBe(false);
  });

  it('returns an empty graph when the frontend has no scanned files', () => {
    const root = writeProject({
      openapi: { openapi: '3.0.3', info: { title: 'mini', version: '1' }, paths: {} },
      source: null,
    });
    const snapshot = build(root);
    expect(snapshot.nodeCount).toBe(0);
    expect(snapshot.edgeCount).toBe(0);
    expect(snapshot.omissions).toEqual([]);
    expect(snapshot.diagnostics).toEqual([]);
  });

  it('changes the fingerprint when a scanned file changes', () => {
    const root = writeProject({
      openapi: { openapi: '3.0.3', info: { title: 'mini', version: '1' }, paths: {} },
      source: 'export function load() { return 1; }\n',
    });
    const before = projectGraphFingerprint(options(root), path.join(root, 'fssync.config.json'));
    fs.appendFileSync(path.join(root, 'web/src/api.ts'), 'export function extra() { return 2; }\n');
    const after = projectGraphFingerprint(options(root), path.join(root, 'fssync.config.json'));
    expect(after).not.toBe(before);
    expect(build(root).nodes.some((node) => node.name === 'extra')).toBe(true);
  });
});

function options(root: string) {
  return { projectRoot: root, config: loadConfig(path.join(root, 'fssync.config.json')) };
}

function build(root: string) {
  return buildProjectDependencyGraph(options(root));
}

function writeProject(input: { openapi: unknown; source: string | null }): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-project-graph-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, 'web/src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'openapi.json'), JSON.stringify(input.openapi));
  fs.writeFileSync(
    path.join(root, 'fssync.config.json'),
    JSON.stringify({ frontend: { root: './web' }, backend: { openapi: './openapi.json' } }),
  );
  if (input.source !== null) fs.writeFileSync(path.join(root, 'web/src/api.ts'), input.source);
  fs.writeFileSync(
    path.join(root, 'web/tsconfig.json'),
    JSON.stringify({
      compilerOptions: { target: 'ES2022', module: 'ESNext', strict: true, jsx: 'react-jsx' },
      include: ['src'],
    }),
  );
  return root;
}
