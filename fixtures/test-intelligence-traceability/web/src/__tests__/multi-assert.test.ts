import { describe, expect, it } from 'vitest';
import { validateTitle } from '../lib/validateTitle';

describe('multi assertion test', () => {
  it('checks length and truthiness separately', () => {
    const title = 'Hello';
    expect(title.length).toBeGreaterThanOrEqual(3);
    expect(validateTitle(title)).toBe(true);
    expect(title).not.toBe('');
  });
});
