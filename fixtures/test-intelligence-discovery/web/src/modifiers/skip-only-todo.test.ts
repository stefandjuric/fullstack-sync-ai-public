import { describe, expect, it, test } from 'vitest';

describe('modifiers', () => {
  it.skip('skipped case', () => {
    expect(1).toBe(0);
  });

  it.only('focused case', () => {
    expect(1).toBe(1);
  });

  test.todo('todo case');

  test.concurrent('concurrent case', async () => {
    expect(true).toBeTruthy();
  });
});
