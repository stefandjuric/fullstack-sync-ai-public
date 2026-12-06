import { describe, expect, it } from 'vitest';
import { validateTitle } from '../lib/validateTitle';
import { createDraftFixture } from '../lib/setupHelpers';

describe('validateTitle', () => {
  it('accepts titles with length >= 3', () => {
    const draft = createDraftFixture('Hello');
    expect(validateTitle(draft.title)).toBe(true);
  });

  it('rejects short titles', () => {
    expect(validateTitle('ab')).toBe(false);
  });
});
