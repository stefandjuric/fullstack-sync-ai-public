import { describe, expect, it } from 'vitest';
import { classifyQueryIntent } from './query-intent.js';

describe('classifyQueryIntent (F14-R3)', () => {
  it('classifies bare and qualified symbols', () => {
    const bare = classifyQueryIntent('AuthGate');
    expect(bare.primary).toBe('exact-symbol');
    expect(bare.identifiers.some((i) => i.simpleName === 'AuthGate')).toBe(true);

    const qualified = classifyQueryIntent('Payments.CheckoutService');
    expect(qualified.primary).toBe('qualified-symbol');
    expect(qualified.identifiers[0]?.simpleName).toBe('CheckoutService');
  });

  it('detects API, impact, test, and cross-layer intents with explainable reasons', () => {
    expect(classifyQueryIntent('GET /api/items').primary).toBe('api-contract');
    expect(classifyQueryIntent('change impact of CheckoutPage').primary).toBe(
      'dependency-impact',
    );
    expect(classifyQueryIntent('vitest coverage for AuthGate').primary).toBe('test-specific');
    expect(classifyQueryIntent('cross-layer React ASP.NET checkout flow').primary).toBe(
      'cross-layer-flow',
    );
  });

  it('supports mixed intents and conservative fallback', () => {
    const mixed = classifyQueryIntent('cross-layer GET /api/checkout AuthGate');
    expect(mixed.mixed).toBe(true);
    expect(mixed.signals.length).toBeGreaterThan(1);
    expect(mixed.reasons.length).toBeGreaterThan(0);

    const empty = classifyQueryIntent('   ');
    expect(empty.primary).toBe('general-ambiguous');
  });

  it('is deterministic', () => {
    const a = classifyQueryIntent('how does CheckoutPage authorize payments');
    const b = classifyQueryIntent('how does CheckoutPage authorize payments');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
