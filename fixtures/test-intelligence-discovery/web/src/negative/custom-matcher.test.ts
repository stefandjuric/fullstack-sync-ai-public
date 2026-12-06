import { describe, expect, it } from 'vitest';

describe('custom matcher', () => {
  it('uses unsupported matcher', () => {
    // @ts-expect-error custom matcher not in vitest types
    expect(1).toBeMagic(1);
  });
});
