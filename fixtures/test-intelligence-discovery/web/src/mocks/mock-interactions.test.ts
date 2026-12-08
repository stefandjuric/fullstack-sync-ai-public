import { describe, expect, it, vi } from 'vitest';

describe('mocks', () => {
  it('verifies mock calls', () => {
    const fn = vi.fn();
    fn.mockReturnValue(42);
    fn('a');
    expect(fn).toHaveBeenCalled();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('a');
  });
});
