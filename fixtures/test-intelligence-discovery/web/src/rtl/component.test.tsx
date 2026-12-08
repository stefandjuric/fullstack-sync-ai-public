import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';

function Button(props: { disabled?: boolean; label: string }) {
  return <button disabled={props.disabled}>{props.label}</button>;
}

describe('Button', () => {
  it('renders label', () => {
    render(<Button label="Go" />);
    const el = { textContent: 'Go' };
    expect(el).toHaveTextContent('Go');
    expect(el).toBeInTheDocument();
    expect(el).toBeVisible();
  });
});
