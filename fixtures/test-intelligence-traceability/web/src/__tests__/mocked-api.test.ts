import { describe, expect, it, vi } from 'vitest';
import { publishContent } from '../api/contentClient';

describe('publishContent mock', () => {
  it('returns ok from mocked fetch', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({}) })),
    );
    const result = await publishContent('c1');
    expect(result.ok).toBe(true);
    expect(fetch).toHaveBeenCalled();
  });
});
