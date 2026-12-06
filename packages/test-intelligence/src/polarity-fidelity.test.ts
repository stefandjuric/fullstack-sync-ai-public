import { describe, expect, it } from 'vitest';
import { generateTests } from './generation.js';
import { buildGenerationScenarioRequest } from './generation-fixture.js';

/**
 * F10.10 Phase A — dedicated critical control for incorrect assertion polarity.
 * Previously covered only by grouped no-assertion-weakening (hardcoded true).
 */
describe('F10.10 assertion polarity fidelity', () => {
  it('emits negated Vitest matchers when GenerationSemantics.polarity is negative', () => {
    const { request } = buildGenerationScenarioRequest('T01');
    const planItemId = Object.keys(request.semanticsByPlanItemId!)[0]!;
    const sem = request.semanticsByPlanItemId![planItemId]!;
    const result = generateTests({
      ...request,
      semanticsByPlanItemId: {
        [planItemId]: { ...sem, polarity: 'negative', expectedOutcome: 'true' },
      },
    });
    const item = result.items[0];
    const content = item?.proposal?.fileChanges?.[0]?.proposedContent ?? '';
    const intent = item?.proposal?.assertionIntents?.[0];
    expect(item?.status).toBe('GENERATED_PROPOSAL');
    expect(intent?.polarity).toBe('negative');
    expect(content).toMatch(/expect\(actual\)\.not\.toBe\(true\)/);
  });

  it('preserves positive polarity matchers (no accidental negation)', () => {
    const { request } = buildGenerationScenarioRequest('T01');
    const result = generateTests(request);
    const content = result.items[0]?.proposal?.fileChanges?.[0]?.proposedContent ?? '';
    expect(content).toMatch(/expect\(actual\)\.toBe\(/);
    expect(content).not.toMatch(/expect\(actual\)\.not\.toBe\(/);
  });
});
