import { describe, expect, it } from 'vitest';
import { pathsMatch } from './paths.js';

describe('pathsMatch', () => {
  it('matches template expressions to OpenAPI path parameters', () => {
    expect(pathsMatch('/api/content/{slug}', '/api/content/{slug}')).toBe(true);
    expect(pathsMatch('/api/content/{slug}', '/api/content/hello')).toBe(true);
    expect(pathsMatch('/api/content/{id}', '/api/content/{slug}')).toBe(true);
    expect(pathsMatch('/api/users', '/api/content/{slug}')).toBe(false);
    expect(pathsMatch('/api/content/export', '/api/content/{slug}')).toBe(false);
  });
});
