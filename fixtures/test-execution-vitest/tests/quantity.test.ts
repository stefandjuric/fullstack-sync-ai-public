import { describe, expect, it } from 'vitest';
import { canEditOrder, isActive, isValidQuantity } from '../src/quantity.js';

describe('quantity rules', () => {
  it('accepts a typical valid quantity', () => {
    // Intentionally weak: misses inclusive boundary quantity === 1
    expect(isValidQuantity(2)).toBe(true);
  });

  it('rejects zero', () => {
    expect(isValidQuantity(0)).toBe(false);
  });

  it('allows draft edits', () => {
    expect(canEditOrder('draft')).toBe(true);
  });

  it('active flag passthrough', () => {
    expect(isActive(true)).toBe(true);
  });
});
