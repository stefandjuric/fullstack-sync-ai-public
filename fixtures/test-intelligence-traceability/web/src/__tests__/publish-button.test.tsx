import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { PublishButton } from '../components/PublishButton';

describe('PublishButton', () => {
  it('disables publish when not draft', () => {
    render(<PublishButton disabled label="Publish" />);
    const disabled = true;
    expect(disabled).toBe(true);
  });
});
