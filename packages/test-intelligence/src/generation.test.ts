import { describe, expect, it } from 'vitest';
import {
  evaluateGenerationResults,
  evaluateGenerationScenario,
  type GenerationScenarioResult,
} from './generation-evaluation.js';
import {
  FROZEN_GENERATION_EXPECTATIONS,
  type FrozenGenerationScenarioId,
} from './frozen-generation-expectations.js';
import { generateTests } from './generation.js';
import { buildGenerationScenarioRequest } from './generation-fixture.js';
import {
  projectDeterministicProposals,
  projectFrameworkCapabilityMatrix,
  projectGenerationSummary,
} from './generation-projections.js';
import { F10_7_FRAMEWORK_GENERATION_CAPABILITIES } from './generation-capability.js';
import { TEST_GENERATION_SCHEMA_VERSION } from './generation-types.js';
import type { TestGenerationResult } from './generation-types.js';

describe('F10.7 evidence-backed hybrid test generation', () => {
  for (const id of Object.keys(FROZEN_GENERATION_EXPECTATIONS.scenarios) as FrozenGenerationScenarioId[]) {
    it(`${id}: ${FROZEN_GENERATION_EXPECTATIONS.scenarios[id].title}`, () => {
      const { request } = buildGenerationScenarioRequest(id);
      const result = generateTests(request);
      const repeat = id === 'T39' ? generateTests(request) : undefined;
      const evaluated = evaluateGenerationScenario({ id, result, repeatResult: repeat });
      expect(evaluated.passed, evaluated.notes.join('; ')).toBe(true);
      expect(result.schemaVersion).toBe(TEST_GENERATION_SCHEMA_VERSION);
      expect(result.items.every((i) => i.satisfactionClaim === 'unverified')).toBe(true);
      expect(result.items.every((i) => i.executionStatusClaim === null)).toBe(true);
      expect(result.items.every((i) => i.generatedTestExecuted === false)).toBe(true);
      expect(result.items.every((i) => i.externalAiInvoked === false)).toBe(true);
      expect(result.items.every((i) => i.targetApplicationModified === false)).toBe(true);
    });
  }

  it('aggregate evaluation meets synthetic targets and critical negatives', () => {
    const results: TestGenerationResult[] = [];
    const scenarioResults: GenerationScenarioResult[] = [];
    for (const id of Object.keys(FROZEN_GENERATION_EXPECTATIONS.scenarios) as FrozenGenerationScenarioId[]) {
      const { request } = buildGenerationScenarioRequest(id);
      const result = generateTests(request);
      results.push(result);
      scenarioResults.push(
        evaluateGenerationScenario({
          id,
          result,
          repeatResult: id === 'T39' ? generateTests(request) : undefined,
        }),
      );
    }
    const report = evaluateGenerationResults({ scenarioResults, results });
    expect(report.scenariosPassed).toBe(report.scenariosTotal);
    expect(report.criticalNegativesPassed).toBe(report.criticalNegativesTotal);
    expect(report.gates.targetsMet).toBe(true);
  });

  it('exposes capability matrix and projections', () => {
    const { request } = buildGenerationScenarioRequest('T01');
    const result = generateTests(request);
    expect(projectFrameworkCapabilityMatrix(result).length).toBe(
      F10_7_FRAMEWORK_GENERATION_CAPABILITIES.length,
    );
    expect(projectGenerationSummary(result).projectId).toBe(request.projectId);
    expect(projectDeterministicProposals(result).totalCount).toBeGreaterThanOrEqual(1);
  });
});
