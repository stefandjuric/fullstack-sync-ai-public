import { describe, expect, it } from 'vitest';
import { unusedImportedHelper } from '../lib/validateTitle';
import * as labelA from '../lib/validateTitle';
import * as labelB from '../lib/formatLabelAlt';
import { CreateContentForm } from '../components/PublishButton';

// unusedImportedHelper is imported but never invoked (negative control).
void unusedImportedHelper;

describe('negative controls', () => {
  it('imports helper without invoking it', () => {
    expect(true).toBe(true);
  });

  it('ambiguous formatLabel A', () => {
    // Property access keeps the unqualified export name `formatLabel`,
    // which collides across modules and must stay ambiguous.
    expect(labelA.formatLabel('x')).toContain('title');
  });

  it('ambiguous formatLabel B', () => {
    expect(labelB.formatLabel('x')).toContain('alt');
  });

  it('create form unrelated to publish rules', () => {
    // Name suggests authorization but body has no auth assertion.
    expect(CreateContentForm).toBeTypeOf('function');
  });

  it('unassigned smoke', () => {
    expect(1 + 1).toBe(2);
  });
});
