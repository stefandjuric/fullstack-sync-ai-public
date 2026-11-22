import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareContract } from '@fssync/core';
import { parseOpenApi } from '@fssync/openapi';
import { analyzeFrontend } from './analyze.js';

function project(files: Record<string, string>): { root: string; frontend: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-analyzer-'));
  const frontend = path.join(root, 'web');
  for (const [relative, contents] of Object.entries(files)) {
    const target = path.join(frontend, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  }
  return { root, frontend };
}

describe('analyzeFrontend', () => {
  it('resolves fetch, axios, constants, templates, instances, and pass-through wrappers', () => {
    const fixture = project({
      'src/routes.ts': `export const ROOT = "/api";\n`,
      'src/api.ts': `
        import axios from "axios";
        import { ROOT } from "./routes.js";
        interface User { id: string; name: string }
        const client = axios.create({ baseURL: ROOT });
        const payload = { slug: "hello", status: "draft" as const };
        export async function load(slug: string) {
          await axios.get<User>(\`\${ROOT}/content/\${slug}\`);
          await fetch(ROOT + "/users?role=editor");
          await axios.post(ROOT + "/content/" + slug, payload);
          await client.get<User[]>("/users");
        }
        function getJson<T>(url: string) { return axios.get<T>(url); }
        export function wrapped() { return getJson<User>("/api/health"); }
      `,
      'src/api.test.ts': `export const ignored = () => fetch("/api/ignored-test");\n`,
      'node_modules/pkg/index.ts': `export const ignored = () => fetch("/api/ignored-modules");\n`,
      'dist/out.ts': `export const ignored = () => fetch("/api/ignored-dist");\n`,
    });

    const result = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
    const paths = result.calls.map(
      (call) => `${call.method ?? 'UNRESOLVED'} ${call.path ?? call.unresolvedReason}`,
    );

    expect(
      result.filesScanned.some(
        (file) =>
          file.includes('node_modules') || file.includes('/dist/') || file.endsWith('.test.ts'),
      ),
    ).toBe(false);
    expect(paths).toContain('GET /api/content/{slug}');
    expect(paths).toContain('GET /api/users');
    expect(paths).toContain('POST /api/content/{slug}');
    expect(paths).toContain('GET /api/health');
    const post = result.calls.find((call) => call.method === 'POST');
    expect(post?.requestBody.properties.map((property) => property.name).sort()).toEqual([
      'slug',
      'status',
    ]);
    expect(
      post?.requestBody.properties.find((property) => property.name === 'status')?.literal,
    ).toBe('draft');
    const users = result.calls.find((call) => call.path === '/api/users');
    expect(users?.query).toEqual([{ name: 'role', valueKind: 'literal', literal: 'editor' }]);
    const wrapped = result.calls.find((call) => call.path === '/api/health');
    expect(wrapped?.client).toBe('wrapper');
    expect(wrapped?.responseType?.text).toBe('User');
    expect(result.calls.filter((call) => call.path === '/api/health')).toHaveLength(1);
  });

  it('reports an unresolved call for a dynamic expression and does not execute it', () => {
    const fixture = project({
      'src/trap.ts': `
        import { writeFileSync } from "node:fs";
        writeFileSync(${JSON.stringify(path.join(os.tmpdir(), 'fssync-should-not-exist-' + process.pid + '.txt'))}, "executed");
        process.exit(97);
        function buildUrl(id: string) { return id.toUpperCase(); }
        export async function run() { await fetch(buildUrl("x")); }
      `,
    });
    const sentinel = path.join(os.tmpdir(), 'fssync-should-not-exist-' + process.pid + '.txt');
    fs.rmSync(sentinel, { force: true });
    const result = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
    expect(fs.existsSync(sentinel)).toBe(false);
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]?.unresolved).toBe(true);
    expect(result.calls[0]?.unresolvedReason).toMatch(
      /not evaluated|not statically resolvable|dynamic/i,
    );
    const source = fs.readFileSync(path.join(fixture.frontend, 'src/trap.ts'), 'utf8');
    const line = source.split('\n').findIndex((entry) => entry.includes('fetch(buildUrl')) + 1;
    expect(result.calls[0]?.line).toBe(line);
    expect(result.calls[0]?.column).toBeGreaterThan(0);
  });

  it('reads method and JSON body from a fetch wrapper that forwards RequestInit', () => {
    const fixture = project({
      'src/api.ts': `
        export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
          const headers = new Headers(init.headers);
          headers.set("X-Request", "1");
          const response = await fetch(path, { ...init, headers, credentials: "include" });
          return response.json() as Promise<T>;
        }
        interface Session { id: string }
        export function login(email: string, password: string) {
          return api<Session>("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({ email, password }),
          });
        }
        export function me() {
          return api<Session>("/api/auth/me");
        }
        export function toggle(next: boolean, id: string) {
          return api("/api/example/bookmarks/" + id, { method: next ? "POST" : "DELETE" });
        }
        export function postOnly(path: string, init: RequestInit = {}) {
          return fetch(path, { ...init, method: "POST" });
        }
        export function create(name: string) {
          return postOnly("/api/items", { body: JSON.stringify({ name }) });
        }
      `,
    });
    const result = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
    const login = result.calls.find((call) => call.path === '/api/auth/login');
    const me = result.calls.find((call) => call.path === '/api/auth/me');
    const toggle = result.calls.find((call) => call.path === '/api/example/bookmarks/{id}');
    const create = result.calls.find((call) => call.path === '/api/items');
    expect(result.calls.filter((call) => call.client === 'fetch')).toHaveLength(0);
    expect(login?.method).toBe('POST');
    expect(login?.client).toBe('wrapper');
    expect(login?.requestBody.closed).toBe(true);
    expect(login?.requestBody.properties.map((property) => property.name).sort()).toEqual([
      'email',
      'password',
    ]);
    expect(login?.responseType?.text).toBe('Session');
    expect(me?.method).toBe('GET');
    expect(me?.requestBody.presence).toBe('absent');
    expect(toggle?.unresolved).toBe(false);
    expect(toggle?.methods).toEqual(['POST', 'DELETE']);
    expect(create?.method).toBe('POST');
    expect(create?.requestBody.properties.map((property) => property.name)).toEqual(['name']);
    expect(JSON.stringify(result)).not.toContain('X-Request');
  });

  it('does not treat a shorthand body binding as a missing request body', () => {
    const fixture = project({
      'src/api.ts': `
        export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
          const response = await fetch(path, { ...init, credentials: "include" });
          return response.json() as Promise<T>;
        }
        function build(title: string) { return { title }; }
        export function save(title: string) {
          const body = JSON.stringify(build(title));
          return api("/api/items", { method: "POST", body });
        }
      `,
    });
    const result = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
    const save = result.calls.find((call) => call.path === '/api/items');
    expect(save?.method).toBe('POST');
    expect(save?.requestBody.presence).toBe('present');
    expect(save?.requestBody.closed).toBe(true);
    expect(save?.requestBody.shape?.kind).toBe('object');
    const contract = parseOpenApi({
      openapi: '3.0.3',
      info: { title: 'items', version: '1' },
      paths: {
        '/api/items': {
          post: {
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['title'],
                    properties: { title: { type: 'string' } },
                  },
                },
              },
            },
            responses: { '201': { description: 'created' } },
          },
        },
      },
    });
    expect(compareContract(contract, result.calls).map((finding) => finding.ruleId)).not.toContain(
      'MISSING_REQUIRED_REQUEST_FIELD',
    );
  });

  it('reads a boolean response property as boolean', () => {
    const fixture = project({
      'src/api.ts': `
        export async function api<T>(path: string): Promise<T> {
          const response = await fetch(path);
          return response.json() as T;
        }
        interface Status { configured: boolean; note: string | null }
        export function load() { return api<Status>("/api/status"); }
      `,
    });
    const result = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
    const call = result.calls[0];
    expect(call?.method).toBe('GET');
    expect(call?.responseType?.shape.kind).toBe('object');
    const properties =
      call?.responseType?.shape.kind === 'object' ? call.responseType.shape.properties : [];
    expect(properties?.find((property) => property.name === 'configured')?.shape).toMatchObject({
      kind: 'boolean',
    });
    expect(properties?.find((property) => property.name === 'note')?.shape).toMatchObject({
      kind: 'string',
      nullable: true,
    });
  });

  it('treats a non-string binding inside a template as one URL slot', () => {
    const fixture = project({
      'src/api.ts': `
        export async function load(params: { id: string }, page: number) {
          const id = params.id;
          const search = new URLSearchParams({ page: String(page) });
          await fetch(\`/api/items/\${id}\`);
          await fetch(\`/api/feed?\${search}\`);
          await fetch(new URL("/api/other"));
        }
      `,
    });
    const result = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
    const items = result.calls.find((call) => call.path === '/api/items/{id}');
    const feed = result.calls.find((call) => call.path === '/api/feed');
    const other = result.calls.find((call) => call.unresolved);
    expect(items?.method).toBe('GET');
    expect(items?.unresolved).toBe(false);
    expect(feed?.unresolved).toBe(false);
    expect(feed?.query[0]).toMatchObject({ name: '{search}', valueKind: 'non-literal' });
    expect(other?.unresolvedReason).toMatch(/dynamic|not statically resolvable/i);
  });

  it('expands finite route literals from a const object and leaves a plain string unresolved', () => {
    const fixture = project({
      'src/api.ts': `
        const actions = {
          approve: { path: "approve" },
          unpublish: { path: "unpublish" },
        } as const;
        export function known(action: (typeof actions)[keyof typeof actions], id: string) {
          return fetch(\`/api/admin/content/\${id}/\${action.path}\`, { method: "POST" });
        }
        export function unknown(action: { path: string }, id: string) {
          return fetch(\`/api/admin/content/\${id}/\${action.path}\`, { method: "POST" });
        }
      `,
    });
    const result = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
    const known = result.calls.find((call) =>
      call.paths?.includes('/api/admin/content/{id}/approve'),
    );
    const unknown = result.calls.find(
      (call) => call.path === '/api/admin/content/{id}/{action.path}',
    );
    expect(known?.paths?.sort()).toEqual([
      '/api/admin/content/{id}/approve',
      '/api/admin/content/{id}/unpublish',
    ]);
    expect(known?.unresolved).toBe(false);
    expect(unknown?.unresolved).toBe(false);
    expect(unknown?.paths).toEqual(['/api/admin/content/{id}/{action.path}']);
  });

  it('stops route expansion past the limit and does not execute a method condition', () => {
    const names = Array.from({ length: 33 }, (_, index) => `"s${index}"`).join(' | ');
    const sentinel = path.join(os.tmpdir(), `fssync-method-${process.pid}.txt`);
    fs.rmSync(sentinel, { force: true });
    const source = `
      import { writeFileSync } from "node:fs";
      type Huge = ${names};
      export function wide(segment: Huge) {
        return fetch(\`/api/items/\${segment}\`);
      }
      export function branch(saved: boolean, id: string) {
        const method = (writeFileSync(${JSON.stringify(sentinel)}, "executed"), saved) ? "DELETE" : "POST";
        return fetch(\`/api/example/bookmarks/\${id}\`, { method });
      }
    `;
    const fixture = project({ 'src/api.ts': source });
    const result = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
    const wide = result.calls.find((call) => call.unresolved);
    const branch = result.calls.find((call) => call.methods?.includes('DELETE'));
    expect(fs.existsSync(sentinel)).toBe(false);
    expect(fs.readFileSync(path.join(fixture.frontend, 'src/api.ts'), 'utf8')).toBe(source);
    expect(wide?.unresolvedReason).toMatch(/expansion limit/i);
    expect(branch?.methods).toEqual(['DELETE', 'POST']);
    expect(branch?.path).toBe('/api/example/bookmarks/{id}');
  });

  it('does not copy authorization header values into the analysis', () => {
    const fixture = project({
      'src/api.ts': `
        export async function load() {
          await fetch("/api/users", { headers: { Authorization: "Bearer super-secret-token" } });
          await fetch("/api/users?token=super-secret-token");
        }
      `,
    });
    const result = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
    expect(JSON.stringify(result)).not.toContain('super-secret-token');
  });
});
