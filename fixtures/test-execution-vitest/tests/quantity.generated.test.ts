import { describe, expect, it } from 'vitest';
import { isValidQuantity } from '../src/quantity.js';

describe('quantity boundary (generated proposal)', () => {
  it('accepts minimum quantity equal to 1', () => {
    expect(isValidQuantity(1)).toBe(true);
  });
});
