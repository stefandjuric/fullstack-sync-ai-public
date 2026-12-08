import { describe, expect, it } from 'vitest';

function assertPositive(value: number): void {
  expect(value).toBeGreaterThan(0);
}

describe('shared helper', () => {
  it('calls helper', () => {
    assertPositive(3);
  });

  it('other case', () => {
    expect(true).toBeTruthy();
  });
});
