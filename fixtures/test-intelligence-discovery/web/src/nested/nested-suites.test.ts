import { describe, expect, it } from 'vitest';

describe('outer', () => {
  describe('inner', () => {
    it('nested leaf', () => {
      expect(1).toBe(1);
    });
  });

  it('validates duplicate name', () => {
    expect('outer').toBeTruthy();
  });
});

describe('sibling', () => {
  it('validates duplicate name', () => {
    expect('sibling').toBeTruthy();
  });
});
