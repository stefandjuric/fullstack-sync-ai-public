import { describe, expect, it } from 'vitest';
import { OpenApiError, parseOpenApi } from './index.js';

const contentSchema = {
  type: 'object',
  required: ['id', 'slug', 'status'],
  properties: {
    id: { type: 'string' },
    slug: { type: 'string' },
    status: { type: 'string', enum: ['draft', 'published'] },
    title: { type: 'string', nullable: true },
  },
};

function contractDocument(extra: Record<string, unknown> = {}) {
  return {
    openapi: '3.0.3',
    info: { title: 'Fixture', version: '1.0.0' },
    paths: {
      '/api/content/{slug}': {
        parameters: [{ $ref: '#/components/parameters/Slug' }],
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
          responses: {
            '201': {
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/Content' } },
              },
            },
          },
        },
      },
    },
    components: {
      parameters: {
        Slug: {
          name: 'slug',
          in: 'path',
          required: true,
          schema: { type: 'string' },
        },
      },
      schemas: {
        Content: contentSchema,
        CreateContent: {
          type: 'object',
          additionalProperties: false,
          required: ['slug', 'status'],
          properties: {
            slug: { type: 'string' },
            status: { $ref: '#/components/schemas/Status' },
            title: { type: ['string', 'null'] },
          },
        },
        Status: { type: 'string', enum: ['draft', 'published'] },
      },
    },
    ...extra,
  };
}

describe('parseOpenApi', () => {
  it('resolves local references, required fields, nullability, and enums', () => {
    const contract = parseOpenApi(JSON.stringify(contractDocument()));
    const post = contract.operations.find((operation) => operation.method === 'POST');
    const get = contract.operations.find((operation) => operation.method === 'GET');
    expect(post?.parameters.find((parameter) => parameter.name === 'slug')?.in).toBe('path');
    expect(post?.requestBody?.required).toBe(true);
    expect(post?.requestBody?.schema?.refName).toBe('CreateContent');
    expect(post?.requestBody?.schema?.required).toEqual(['slug', 'status']);
    expect(post?.requestBody?.schema?.additionalProperties).toBe(false);
    expect(post?.requestBody?.schema?.properties?.status?.enum).toEqual(['draft', 'published']);
    expect(post?.requestBody?.schema?.properties?.title?.nullable).toBe(true);
    expect(post?.requestBody?.schema?.properties?.title?.kind).toBe('string');
    expect(get?.responses[0]?.schema?.refName).toBe('Content');
    expect(get?.responses[0]?.schema?.properties?.title?.nullable).toBe(true);
    expect(contract.schemas.Content?.properties?.id?.kind).toBe('string');
  });

  it('merges allOf object schemas', () => {
    const contract = parseOpenApi({
      openapi: '3.0.3',
      paths: {
        '/api/items': {
          get: {
            responses: {
              '200': {
                content: {
                  'application/json': {
                    schema: {
                      allOf: [
                        { $ref: '#/components/schemas/Content' },
                        {
                          type: 'object',
                          required: ['extra'],
                          properties: { extra: { type: 'boolean' } },
                        },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      },
      components: { schemas: { Content: contentSchema } },
    });
    const schema = contract.operations[0]?.responses[0]?.schema;
    expect(schema?.properties?.id?.kind).toBe('string');
    expect(schema?.properties?.extra?.kind).toBe('boolean');
    expect(schema?.required).toEqual(expect.arrayContaining(['id', 'slug', 'status', 'extra']));
  });

  it('keeps non-circular fields when a schema references itself', () => {
    const contract = parseOpenApi({
      openapi: '3.1.0',
      paths: {
        '/api/categories': {
          get: {
            responses: {
              '200': {
                content: {
                  'application/json': { schema: { $ref: '#/components/schemas/Category' } },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          Category: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string' },
              children: {
                type: 'array',
                items: { $ref: '#/components/schemas/Category' },
              },
            },
          },
        },
      },
    });
    const schema = contract.operations[0]?.responses[0]?.schema;
    expect(schema?.properties?.name?.kind).toBe('string');
    expect(schema?.properties?.children?.items?.circular).toBe(true);
  });

  it('reads a nullable oneOf ref as the referenced object schema', () => {
    const contract = parseOpenApi({
      openapi: '3.1.0',
      info: { title: 'Nullable', version: '1.0.0' },
      paths: {
        '/api/items': {
          get: {
            responses: {
              '200': {
                description: 'ok',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        author: {
                          oneOf: [{ type: 'null' }, { $ref: '#/components/schemas/Author' }],
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          Author: {
            type: 'object',
            required: ['id'],
            properties: { id: { type: 'string' } },
          },
        },
      },
    });
    const author = contract.operations[0]?.responses[0]?.schema?.properties?.author;
    expect(author?.kind).toBe('object');
    expect(author?.nullable).toBe(true);
    expect(author?.properties?.id?.kind).toBe('string');
  });

  it('rejects remote refs without fetching them', () => {
    const original = globalThis.fetch;
    globalThis.fetch = () => {
      throw new Error('fetch was called');
    };
    try {
      expect(() =>
        parseOpenApi({
          openapi: '3.0.3',
          paths: {
            '/api/items': {
              get: {
                responses: {
                  '200': {
                    content: {
                      'application/json': {
                        schema: { $ref: 'https://127.0.0.1/schema.json' },
                      },
                    },
                  },
                },
              },
            },
          },
        }),
      ).toThrow(OpenApiError);
      expect(() =>
        parseOpenApi({
          openapi: '3.0.3',
          paths: {
            '/api/items': {
              get: {
                responses: {
                  '200': {
                    content: {
                      'application/json': {
                        schema: { $ref: 'https://127.0.0.1/schema.json' },
                      },
                    },
                  },
                },
              },
            },
          },
        }),
      ).toThrow(/Remote \$ref references are not fetched/);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('rejects external file refs, swagger 2, missing paths, and invalid JSON', () => {
    expect(() => parseOpenApi('{')).toThrow(/Invalid JSON/);
    expect(() => parseOpenApi('openapi: 3.0.3')).toThrow(/Only JSON OpenAPI documents/);
    expect(() => parseOpenApi({ swagger: '2.0', paths: {} })).toThrow(/not supported/);
    expect(() => parseOpenApi({ openapi: '3.0.3' })).toThrow(/paths/);
    expect(() =>
      parseOpenApi({
        openapi: '3.0.3',
        paths: {
          '/api/items': {
            get: {
              responses: {
                '200': {
                  content: {
                    'application/json': { schema: { $ref: './other.json#/Schema' } },
                  },
                },
              },
            },
          },
        },
      }),
    ).toThrow(/Only local JSON Pointer/);
    expect(() =>
      parseOpenApi({
        openapi: '3.0.3',
        paths: {
          '/api/items': {
            get: {
              responses: {
                '200': {
                  content: {
                    'application/json': { schema: { $ref: '#/components/schemas/Missing' } },
                  },
                },
              },
            },
          },
        },
      }),
    ).toThrow(/Unresolvable \$ref/);
  });
});
