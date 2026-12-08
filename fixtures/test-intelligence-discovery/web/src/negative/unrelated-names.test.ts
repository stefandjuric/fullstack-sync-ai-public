/**
 * Negative control: local functions named test/expect without framework imports
 * must not be classified as Vitest/Jest APIs.
 */
function test(name: string, fn: () => void): void {
  fn();
  void name;
}

function expect(value: unknown): { toBe(expected: unknown): void } {
  return {
    toBe: (_expected: unknown) => {
      void value;
    },
  };
}

test('not a framework test', () => {
  expect(0).toBe(0);
});
