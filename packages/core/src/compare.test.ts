import { parseOpenApi } from '@fssync/openapi';
import type { DetectedCall } from '@fssync/react-analyzer';
import { describe, expect, it } from 'vitest';
import { compareContract } from './compare.js';

const contract = parseOpenApi({
  openapi: '3.0.3',
  paths: {
    '/api/content/{slug}': {
      get: {
        responses: {
          '200': {
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/Content' } },
            },
          },
        },
      },
      post: {
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/CreateContent' } },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/api/users': {
      get: {
        parameters: [
          {
            name: 'role',
            in: 'query',
            schema: { type: 'string', enum: ['admin', 'editor', 'viewer'] },
          },
        ],
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: { type: 'array', items: { $ref: '#/components/schemas/User' } },
              },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Content: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
          count: { type: 'integer' },
        },
      },
      CreateContent: {
        type: 'object',
        additionalProperties: false,
        required: ['slug', 'status'],
        properties: {
          slug: { type: 'string' },
          status: { type: 'string', enum: ['draft', 'published'] },
        },
      },
      OpenCreate: {
        type: 'object',
        required: ['slug'],
        properties: { slug: { type: 'string' } },
      },
      User: {
        type: 'object',
        required: ['id', 'name'],
        properties: { id: { type: 'string' }, name: { type: 'string' } },
      },
    },
  },
});

function call(overrides: Partial<DetectedCall>): DetectedCall {
  return {
    method: 'GET',
    path: '/api/content/hello',
    query: [],
    requestBody: { presence: 'absent', closed: true, properties: [] },
    responseType: null,
    unresolved: false,
    unresolvedReason: null,
    file: 'apps/web/src/api.ts',
    line: 12,
    column: 9,
    client: 'axios',
    confidence: 'high',
    evidence: ['URL pattern /api/content/hello'],
    ...overrides,
  };
}

describe('compareContract', () => {
  it('reports each deterministic rule with location and evidence', () => {
    const findings = compareContract(contract, [
      call({ method: 'GET', path: '/api/missing', line: 4 }),
      call({ method: 'DELETE', path: '/api/content/{slug}', line: 8, confidence: 'medium' }),
      call({
        method: 'POST',
        path: '/api/content/{slug}',
        line: 10,
        requestBody: {
          presence: 'present',
          closed: true,
          properties: [{ name: 'title', valueKind: 'literal', literal: 'Untitled' }],
        },
      }),
      call({
        method: 'POST',
        path: '/api/content/{slug}',
        line: 14,
        requestBody: {
          presence: 'present',
          closed: true,
          properties: [
            { name: 'slug', valueKind: 'non-literal' },
            { name: 'status', valueKind: 'literal', literal: 'archived' },
          ],
        },
      }),
      call({
        method: 'POST',
        path: '/api/content/{slug}',
        line: 18,
        requestBody: {
          presence: 'present',
          closed: true,
          properties: [
            { name: 'slug', valueKind: 'literal', literal: 'hello' },
            { name: 'status', valueKind: 'literal', literal: 'draft' },
            { name: 'unexpected', valueKind: 'literal', literal: true },
          ],
        },
      }),
      call({
        method: 'GET',
        path: '/api/content/hello',
        line: 22,
        responseType: {
          text: 'ContentWrong',
          shape: {
            kind: 'object',
            properties: [
              { name: 'id', optional: false, shape: { kind: 'number' } },
              { name: 'count', optional: false, shape: { kind: 'number' } },
            ],
          },
        },
      }),
      call({
        method: null,
        path: null,
        unresolved: true,
        unresolvedReason: 'URL expression is dynamic (CallExpression) and was not evaluated.',
        line: 30,
        confidence: 'low',
      }),
      call({
        method: 'GET',
        path: '/api/users',
        line: 34,
        query: [{ name: 'role', valueKind: 'literal', literal: 'owner' }],
      }),
    ]);

    expect(findings.find((finding) => finding.ruleId === 'ENDPOINT_NOT_FOUND')?.line).toBe(4);
    expect(findings.find((finding) => finding.ruleId === 'HTTP_METHOD_MISMATCH')).toMatchObject({
      line: 8,
      observed: 'DELETE /api/content/{slug}',
    });
    const missing = findings.filter(
      (finding) => finding.ruleId === 'MISSING_REQUIRED_REQUEST_FIELD',
    );
    expect(missing.map((finding) => finding.description)).toEqual(
      expect.arrayContaining([expect.stringContaining('slug'), expect.stringContaining('status')]),
    );
    expect(
      findings.find((finding) => finding.ruleId === 'INVALID_ENUM_VALUE' && finding.line === 14)
        ?.observed,
    ).toContain('archived');
    expect(
      findings.find((finding) => finding.ruleId === 'UNKNOWN_REQUEST_FIELD' && finding.line === 18)
        ?.observed,
    ).toContain('unexpected');
    expect(
      findings.find(
        (finding) => finding.ruleId === 'RESPONSE_TYPE_MISMATCH' && finding.severity === 'error',
      )?.observed,
    ).toContain('number');
    expect(
      findings.find((finding) => finding.ruleId === 'UNRESOLVED_CALL')?.evidence.join(' '),
    ).toContain('URL pattern');
    expect(findings.find((finding) => finding.line === 34)?.observed).toContain('owner');
    for (const finding of findings) {
      expect(finding.file).toBe('apps/web/src/api.ts');
      expect(finding.suggestion.length).toBeGreaterThan(0);
      expect(finding.evidence.length).toBeGreaterThan(0);
    }
  });

  it('does not flag extra fields when additionalProperties is not false, or missing fields in an open object', () => {
    const open = parseOpenApi({
      openapi: '3.0.3',
      paths: {
        '/api/items': {
          post: {
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['name'],
                    properties: { name: { type: 'string' } },
                  },
                },
              },
            },
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    });
    const findings = compareContract(open, [
      call({
        method: 'POST',
        path: '/api/items',
        requestBody: {
          presence: 'present',
          closed: false,
          properties: [{ name: 'extra', valueKind: 'literal', literal: true }],
        },
      }),
    ]);
    expect(findings.map((finding) => finding.ruleId)).not.toContain('UNKNOWN_REQUEST_FIELD');
    expect(findings.map((finding) => finding.ruleId)).not.toContain(
      'MISSING_REQUIRED_REQUEST_FIELD',
    );
  });

  it('accepts an integer schema field typed as number and does not invent a mismatch for an unknown response shape', () => {
    const findings = compareContract(contract, [
      call({
        responseType: {
          text: 'Content',
          shape: {
            kind: 'object',
            properties: [
              { name: 'id', optional: false, shape: { kind: 'string' } },
              { name: 'count', optional: false, shape: { kind: 'number' } },
            ],
          },
        },
      }),
      call({
        path: '/api/users',
        responseType: { text: 'Whatever', shape: { kind: 'unknown' } },
      }),
    ]);
    expect(findings).toEqual([]);
  });
});
