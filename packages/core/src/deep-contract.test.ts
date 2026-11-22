import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseOpenApi } from '@fssync/openapi';
import { analyzeFrontend } from '@fssync/react-analyzer';
import { describe, expect, it } from 'vitest';
import { compareContract, evaluateCalls } from './compare.js';

function project(source: string): { root: string; frontend: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-deep-'));
  const frontend = path.join(root, 'web');
  fs.mkdirSync(path.join(frontend, 'src'), { recursive: true });
  fs.writeFileSync(path.join(frontend, 'src/api.ts'), source);
  return { root, frontend };
}

function scan(source: string, document: Record<string, unknown>) {
  const fixture = project(source);
  const before = fs.readFileSync(path.join(fixture.frontend, 'src/api.ts'), 'utf8');
  const analysis = analyzeFrontend({ projectRoot: fixture.root, frontendRoot: fixture.frontend });
  const contract = parseOpenApi(document);
  const evaluated = evaluateCalls(contract, analysis.calls);
  expect(fs.readFileSync(path.join(fixture.frontend, 'src/api.ts'), 'utf8')).toBe(before);
  return { analysis, findings: compareContract(contract, analysis.calls), evaluated };
}

const items = {
  openapi: '3.0.3',
  paths: {
    '/api/items': {
      post: {
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/ItemInput' } } },
        },
        responses: {
          '201': {
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } },
          },
        },
      },
    },
    '/api/example/bookmarks/{id}': {
      post: { responses: { '204': { description: 'saved' } } },
      delete: { responses: { '204': { description: 'removed' } } },
    },
    '/api/admin/content/{id}/approve': {
      post: { responses: { '200': { description: 'ok' } } },
    },
    '/api/admin/content/{id}/unpublish': {
      post: { responses: { '200': { description: 'ok' } } },
    },
  },
  components: {
    schemas: {
      ItemInput: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'count', 'author', 'tags', 'note'],
        properties: {
          title: { type: 'string' },
          count: { type: 'integer' },
          author: {
            type: 'object',
            required: ['name'],
            properties: { name: { type: 'string' } },
          },
          tags: { type: 'array', items: { type: 'string' } },
          note: { type: 'string' },
        },
      },
      Item: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
          labels: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
};

describe('deep contract analysis', () => {
  it('accepts both sides of a conditional method and reports only the invalid alternative', () => {
    const valid = scan(
      `
        export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
          const response = await fetch(path, { ...init, credentials: "include" });
          return response.json() as Promise<T>;
        }
        export function toggle(saved: boolean, id: string) {
          const method = saved ? "DELETE" : "POST";
          return api(\`/api/example/bookmarks/\${id}\`, { method });
        }
      `,
      items,
    );
    expect(valid.findings.map((finding) => finding.ruleId)).not.toContain('HTTP_METHOD_MISMATCH');
    expect(valid.evaluated[0]?.resolution).toBe('full');
    expect(valid.evaluated[0]?.matched).toBe(true);

    const invalid = scan(
      `
        export function save(flag: boolean) {
          const method = flag ? "PUT" : "POST";
          return fetch("/api/items", { method, body: JSON.stringify({ title: "a", count: 1, author: { name: "a" }, tags: ["x"], note: "n" }) });
        }
      `,
      items,
    );
    const mismatch = invalid.findings.find((finding) => finding.ruleId === 'HTTP_METHOD_MISMATCH');
    expect(mismatch?.observed).toContain('PUT');
    expect(
      invalid.findings.filter((finding) => finding.ruleId === 'HTTP_METHOD_MISMATCH'),
    ).toHaveLength(1);
    expect(invalid.evaluated[0]?.resolution).toBe('partial');
  });

  it('checks each literal route from a union and a const object', () => {
    const result = scan(
      `
        const actions = { approve: { path: "approve" }, unpublish: { path: "unpublish" } } as const;
        export function transition(action: (typeof actions)[keyof typeof actions], id: string) {
          return fetch(\`/api/admin/content/\${id}/\${action.path}\`, { method: "POST" });
        }
      `,
      items,
    );
    expect(result.findings.map((finding) => finding.ruleId)).not.toContain('ENDPOINT_NOT_FOUND');
    expect(result.findings.map((finding) => finding.ruleId)).not.toContain('UNRESOLVED_CALL');
    expect(result.evaluated[0]?.operations.sort()).toEqual([
      'POST /api/admin/content/{id}/approve',
      'POST /api/admin/content/{id}/unpublish',
    ]);
  });

  it('compares typed, nested, array, nullable, and optional request payloads without flagging any or unknown', () => {
    const bad = scan(
      `
        interface Payload { title: number; count: string; author: { name: boolean }; tags: number[]; note: string | null }
        export function save(input: Payload) {
          return fetch("/api/items", { method: "POST", body: JSON.stringify(input) });
        }
        export function vague(input: unknown) {
          return fetch("/api/items", { method: "POST", body: JSON.stringify(input) });
        }
        interface Optional { title: string; count: number; author: { name: string }; tags: string[]; note?: string }
        export function maybe(input: Optional) {
          return fetch("/api/items", { method: "POST", body: JSON.stringify(input) });
        }
      `,
      items,
    );
    const rules = (line: number) =>
      bad.findings.filter((finding) => finding.line === line).map((finding) => finding.ruleId);
    const payloadLine = bad.analysis.calls.find(
      (call) =>
        call.responseType === null && call.methods?.[0] === 'POST' && call.path === '/api/items',
    );
    const lines = [
      ...new Set(
        bad.analysis.calls.filter((call) => call.path === '/api/items').map((call) => call.line),
      ),
    ];
    expect(lines.length).toBe(3);
    expect(rules(lines[0]!).sort()).toEqual(
      [
        'NESTED_REQUEST_FIELD_MISMATCH',
        'REQUEST_ARRAY_ITEM_MISMATCH',
        'REQUEST_FIELD_TYPE_MISMATCH',
        'REQUEST_FIELD_TYPE_MISMATCH',
        'REQUEST_FIELD_TYPE_MISMATCH',
      ].sort(),
    );
    expect(rules(lines[1]!)).toEqual([]);
    expect(rules(lines[2]!)).toEqual(['MISSING_REQUIRED_REQUEST_FIELD']);
    expect(bad.findings.find((finding) => finding.line === lines[2])?.severity).toBe('warning');
    expect(payloadLine).toBeTruthy();
  });

  it('compares a generic wrapper response array and ignores an unknown response', () => {
    const result = scan(
      `
        export async function api<T>(path: string): Promise<T> {
          const response = await fetch(path);
          return response.json() as T;
        }
        interface Item { id: string; labels: string[] }
        export function list() { return api<Item[]>("/api/items"); }
        export function opaque() { return api<unknown>("/api/items"); }
      `,
      {
        ...items,
        paths: {
          ...items.paths,
          '/api/items': {
            get: {
              responses: {
                '200': {
                  content: {
                    'application/json': {
                      schema: { type: 'array', items: { $ref: '#/components/schemas/Item' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    );
    expect(result.findings).toEqual([]);
    const list = result.evaluated.find((item) => item.call.responseType?.text === 'Item[]');
    const opaque = result.evaluated.find((item) => item.call.responseType?.text === 'unknown');
    expect(list?.responseCheck).toBe('checked');
    expect(opaque?.responseCheck).toBe('none');
  });

  it('accepts a null literal for a nullable request field', () => {
    const result = scan(
      `
        export function generate(mode: "url" | "topic") {
          return fetch("/api/items", {
            method: "POST",
            body: JSON.stringify({
              title: "a",
              count: 1,
              author: { name: "a" },
              tags: ["x"],
              note: null,
            }),
          });
        }
      `,
      {
        ...items,
        components: {
          schemas: {
            ...items.components.schemas,
            ItemInput: {
              ...items.components.schemas.ItemInput,
              properties: {
                ...items.components.schemas.ItemInput.properties,
                note: { type: ['string', 'null'] },
              },
            },
          },
        },
      },
    );
    expect(result.findings.map((finding) => finding.ruleId)).not.toContain(
      'REQUEST_FIELD_TYPE_MISMATCH',
    );
  });
});
