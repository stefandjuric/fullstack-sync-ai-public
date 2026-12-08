import { describe, expect, it } from 'vitest';

describe('multi-assert', () => {
  it('checks several things', () => {
    expect(1).toBe(1);
    expect({ a: 1 }).not.toEqual({ a: 2 });
    expect(Promise.resolve(3)).resolves.toBe(3);
    expect(Promise.reject(new Error('x'))).rejects.toThrow();
  });
});
