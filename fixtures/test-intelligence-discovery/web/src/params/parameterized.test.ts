import { describe, expect, it, test } from 'vitest';

describe('parameterized', () => {
  test.each([
    [1, 2],
    [3, 4],
  ])('static each %s', (a, b) => {
    expect(a + 1).toBe(b);
  });

  const dynamicTable = [[9, 10]] as Array<[number, number]>;
  test.each(dynamicTable)('dynamic each %s', (a, b) => {
    expect(a + 1).toBe(b);
  });
});
