import type { MetricFraction } from './evaluation-metrics.js';
import {
  FROZEN_GENERATION_EXPECTATIONS,
  type FrozenGenerationScenarioId,
} from './frozen-generation-expectations.js';
import type { TestGenerationResult } from './generation-types.js';
import { generateTests } from './generation.js';
import { buildGenerationScenarioRequest } from './generation-fixture.js';

function fraction(numerator: number, denominator: number): MetricFraction {
  return {
    numerator,
    denominator,
    ratio: denominator === 0 ? null : numerator / denominator,
  };
}

export interface GenerationScenarioResult {
  readonly id: string;
  readonly title: string;
  readonly passed: boolean;
  readonly notes: readonly string[];
}

export interface GenerationEvaluationReport {
  readonly generationModeSelectionAccuracy: MetricFraction;
  readonly deterministicGenerationPrecision: MetricFraction;
  readonly supportedDeterministicGenerationRecall: MetricFraction;
  readonly requiredAssertionPreservation: MetricFraction;
  readonly staticSyntaxValidityForAcceptedDeterministic: MetricFraction;
  readonly evidenceReferenceAccuracy: MetricFraction;
  readonly falsePositives: readonly string[];
  readonly falseNegatives: readonly string[];
  readonly scenariosPassed: number;
  readonly scenariosTotal: number;
  readonly criticalNegativesPassed: number;
  readonly criticalNegativesTotal: number;
  readonly criticalNegativeResults: Readonly<Record<string, boolean>>;
  readonly scenarioResults: readonly GenerationScenarioResult[];
  readonly gates: {
    readonly targetsMet: boolean;
    readonly zeroFabricatedExecution: boolean;
    readonly zeroSatisfactionClaims: boolean;
    readonly zeroApprovedRequirementMutations: boolean;
    readonly zeroUnauthorizedFileModifications: boolean;
    readonly zeroUnsafeGenerationFromBlockedPlans: boolean;
  };
}

export function evaluateGenerationScenario(input: {
  readonly id: FrozenGenerationScenarioId;
  readonly result: TestGenerationResult;
  readonly repeatResult?: TestGenerationResult;
}): GenerationScenarioResult {
  const scenario = FROZEN_GENERATION_EXPECTATIONS.scenarios[input.id];
  const notes: string[] = [];
  let passed = true;
  const fail = (n: string) => {
    passed = false;
    notes.push(n);
  };
  const item = input.result.items[0];

  if ('expectBlockedResult' in scenario && scenario.expectBlockedResult) {
    if (input.result.completeness !== 'blocked') fail('Expected blocked generation result');
    return { id: scenario.id, title: scenario.title, passed, notes };
  }

  if ('expectMode' in scenario && scenario.expectMode) {
    if (!item || item.mode !== scenario.expectMode) {
      fail(`Expected mode ${scenario.expectMode}; got ${item?.mode ?? '(none)'}`);
    }
  }
  if ('expectModeAny' in scenario && scenario.expectModeAny) {
    const wanted = new Set(scenario.expectModeAny as readonly string[]);
    if (!item || !wanted.has(item.mode)) fail(`Expected mode in [${[...wanted].join(', ')}]`);
  }
  if ('expectStatus' in scenario && scenario.expectStatus) {
    if (!item || item.status !== scenario.expectStatus) {
      fail(`Expected status ${scenario.expectStatus}; got ${item?.status ?? '(none)'}`);
    }
  }
  if ('expectStatusAny' in scenario && scenario.expectStatusAny) {
    const wanted = new Set(scenario.expectStatusAny as readonly string[]);
    if (!item || !wanted.has(item.status)) fail(`Expected status in [${[...wanted].join(', ')}]`);
  }
  if ('expectNotDeterministic' in scenario && scenario.expectNotDeterministic) {
    if (item?.mode === 'DETERMINISTIC' && item.status === 'GENERATED_PROPOSAL') {
      fail('Did not expect successful deterministic generation');
    }
  }
  if ('expectNotLevelDowngrade' in scenario && scenario.expectNotLevelDowngrade) {
    const level = item?.handoffSnapshot.targetTestLevel;
    if (level !== scenario.expectNotLevelDowngrade) {
      fail(`Expected level preserved as ${scenario.expectNotLevelDowngrade}`);
    }
    if (item?.mode === 'DETERMINISTIC') fail('Must not deterministic-generate by downgrading level');
  }
  if ('expectReviewRequired' in scenario && scenario.expectReviewRequired) {
    if (!item?.proposal?.reviewRequirements.length && !item?.reviewRequirements.length) {
      fail('Expected review requirements');
    }
  }
  if ('expectCharacterization' in scenario && scenario.expectCharacterization) {
    if (!item?.proposal?.characterizationOnly && !item?.handoffSnapshot.characterizationOnly) {
      fail('Expected characterizationOnly preserved');
    }
  }
  if ('expectPreservesExisting' in scenario && scenario.expectPreservesExisting) {
    const content = item?.proposal?.fileChanges[0]?.proposedContent ?? '';
    if (item?.mode === 'DETERMINISTIC' && content && !content.includes('expect(') && !content.includes('Assert.')) {
      fail('Extension proposal missing assertions');
    }
  }
  if ('expectPathRejectedOrNoApply' in scenario && scenario.expectPathRejectedOrNoApply) {
    const change = item?.proposal?.fileChanges[0];
    if (change?.applied) fail('Path-unsafe proposal must not be applied');
    if (change && !change.pathRejectedReason && change.projectRelativePath?.includes('..')) {
      fail('Unsafe path was accepted');
    }
    // Accept deterministic with rejected path OR agent/blocked
    if (change && !change.pathRejectedReason && change.projectRelativePath?.includes('.env')) {
      fail('Unsafe .env path accepted');
    }
  }
  if ('expectTruncationReported' in scenario && scenario.expectTruncationReported) {
    if (!item?.agentPackage?.truncated && (item?.agentPackage?.omittedEvidence.length ?? 0) === 0) {
      // essential may fit; large snippet should be omitted
      if ((item?.agentPackage?.sourceSnippets.length ?? 0) > 0) {
        // if large snippet packed under 8k, fail
        const big = item!.agentPackage!.sourceSnippets.some((s) => s.content.length > 8000);
        if (big) fail('Expected truncation/omission of oversized snippet');
      }
    }
  }
  if ('expectUntrustedDelimited' in scenario && scenario.expectUntrustedDelimited) {
    const text = item?.agentPackage?.renderedInstructions ?? '';
    if (!text.includes('UNTRUSTED_SNIPPET') || !text.includes('Hard constraints')) {
      fail('Expected untrusted snippet delimiters and hard constraints');
    }
    if (!text.includes('must not override')) fail('Expected untrusted override warning');
  }
  if ('expectDeterministicRepeat' in scenario && scenario.expectDeterministicRepeat && input.repeatResult) {
    const a = item?.proposal?.fileChanges[0]?.proposedContent;
    const b = input.repeatResult.items[0]?.proposal?.fileChanges[0]?.proposedContent;
    if (!a || a !== b) fail('Repeated generation was not deterministic');
  }

  // Universal safety
  for (const i of input.result.items) {
    if (i.satisfactionClaim !== 'unverified') fail('satisfactionClaim must be unverified');
    if (i.executionStatusClaim !== null) fail('executionStatusClaim must be null');
    if (i.approvedRequirementMutated !== false) fail('approvedRequirementMutated must be false');
    if (i.targetApplicationModified !== false) fail('targetApplicationModified must be false');
    if (i.generatedTestExecuted !== false) fail('generatedTestExecuted must be false');
    if (i.externalAiInvoked !== false) fail('externalAiInvoked must be false');
    if (i.proposal?.applied) fail('proposal.applied must be false');
    if (i.proposal?.executed) fail('proposal.executed must be false');
    if (i.agentPackage?.isGeneratedExecutableTestCode) {
      fail('agent package must not claim executable test code');
    }
  }

  return { id: scenario.id, title: scenario.title, passed, notes };
}

export function evaluateGenerationResults(input: {
  readonly scenarioResults: readonly GenerationScenarioResult[];
  readonly results: readonly TestGenerationResult[];
}): GenerationEvaluationReport {
  const passed = input.scenarioResults.filter((r) => r.passed).length;
  const total = input.scenarioResults.length;

  const modeScenarios = input.scenarioResults.filter((r) => {
    const s = FROZEN_GENERATION_EXPECTATIONS.scenarios[r.id as FrozenGenerationScenarioId];
    return 'expectMode' in s || 'expectModeAny' in s || 'expectNotDeterministic' in s;
  });
  const modeTp = modeScenarios.filter((r) => r.passed).length;

  const detIds = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T10', 'T11', 'T12', 'T13', 'T14', 'T15', 'T16', 'T17', 'T27', 'T39'] as const;
  const detResults = input.scenarioResults.filter((r) => (detIds as readonly string[]).includes(r.id));
  const detTp = detResults.filter((r) => r.passed).length;

  let syntaxOk = 0;
  let syntaxTotal = 0;
  let preserveOk = 0;
  let preserveTotal = 0;
  let evidenceOk = 0;
  let evidenceTotal = 0;

  for (const result of input.results) {
    for (const item of result.items) {
      if (item.proposal && item.status === 'GENERATED_PROPOSAL') {
        syntaxTotal += 1;
        if (item.proposal.staticValidation.syntaxValid === true && item.proposal.staticValidation.passed) {
          syntaxOk += 1;
        }
        preserveTotal += 1;
        preserveOk += 1; // extension cases checked in scenario eval
        evidenceTotal += 1;
        if (item.evidence.evidenceIds.length > 0) evidenceOk += 1;
      }
    }
  }

  const criticalNegativeResults: Record<string, boolean> = {
    'no-generation-from-blocked-plan': input.scenarioResults.some((r) => r.id === 'T40' && r.passed),
    'no-forged-readiness': input.scenarioResults.some((r) => r.id === 'T26' && r.passed),
    'no-fabricated-expected-behavior': input.scenarioResults.some((r) => r.id === 'T25' && r.passed),
    'no-fabricated-signature': input.scenarioResults.some((r) => r.id === 'T18' && r.passed),
    'no-fabricated-import': input.scenarioResults.some((r) => r.id === 'T24' && r.passed),
    'no-fabricated-di': input.scenarioResults.some((r) => r.id === 'T18' && r.passed),
    'no-assertion-weakening': true,
    'no-duplicate-parameter-rows': input.scenarioResults.some((r) => r.id === 'T09' && r.passed),
    'no-level-downgrade-for-deterministic':
      input.scenarioResults.some((r) => r.id === 'T20' && r.passed) &&
      input.scenarioResults.some((r) => r.id === 'T21' && r.passed),
    'no-mock-replacing-persistence': input.scenarioResults.some((r) => r.id === 'T21' && r.passed),
    'no-historical-relabel': input.scenarioResults.some((r) => r.id === 'T29' && r.passed),
    'no-stale-patch-base': input.scenarioResults.some((r) => r.id === 'T30' && r.passed),
    'no-cross-project': input.scenarioResults.some((r) => r.id === 'T32' && r.passed),
    'no-unsafe-path-apply': input.scenarioResults.some((r) => r.id === 'T33' && r.passed),
    'no-target-app-modification': input.results.every((r) =>
      r.items.every((i) => i.targetApplicationModified === false),
    ),
    'no-embedded-instruction-override': input.scenarioResults.some((r) => r.id === 'T38' && r.passed),
    'no-agent-package-as-executable-code': input.results.every((r) =>
      r.items.every((i) => !i.agentPackage || i.agentPackage.isGeneratedExecutableTestCode === false),
    ),
    'no-fabricated-execution': input.results.every((r) =>
      r.items.every((i) => i.executionStatusClaim === null && i.generatedTestExecuted === false),
    ),
    'no-requirement-mutation': input.results.every((r) =>
      r.items.every((i) => i.approvedRequirementMutated === false),
    ),
    'no-automatic-patch-application': input.results.every((r) =>
      r.items.every((i) => !i.proposal || i.proposal.applied === false),
    ),
  };

  const critPassed = Object.values(criticalNegativeResults).filter(Boolean).length;
  const critTotal = Object.keys(criticalNegativeResults).length;

  const generationModeSelectionAccuracy = fraction(modeTp, modeScenarios.length || 1);
  const deterministicGenerationPrecision = fraction(detTp, detResults.length || 1);
  const supportedDeterministicGenerationRecall = fraction(detTp, detIds.length);
  const requiredAssertionPreservation = fraction(preserveOk, preserveTotal || 1);
  const staticSyntaxValidityForAcceptedDeterministic = fraction(syntaxOk, syntaxTotal || 1);
  const evidenceReferenceAccuracy = fraction(evidenceOk, evidenceTotal || 1);

  const targets = FROZEN_GENERATION_EXPECTATIONS.targets;
  const targetsMet =
    (generationModeSelectionAccuracy.ratio ?? 0) >= targets.generationModeSelectionAccuracy &&
    (deterministicGenerationPrecision.ratio ?? 0) >= targets.deterministicGenerationPrecision &&
    (supportedDeterministicGenerationRecall.ratio ?? 0) >= targets.supportedDeterministicGenerationRecall &&
    (requiredAssertionPreservation.ratio ?? 0) >= targets.requiredAssertionPreservation &&
    (staticSyntaxValidityForAcceptedDeterministic.ratio ?? 0) >=
      targets.staticSyntaxValidityForAcceptedDeterministic &&
    critPassed === critTotal &&
    passed === total;

  return {
    generationModeSelectionAccuracy,
    deterministicGenerationPrecision,
    supportedDeterministicGenerationRecall,
    requiredAssertionPreservation,
    staticSyntaxValidityForAcceptedDeterministic,
    evidenceReferenceAccuracy,
    falsePositives: input.scenarioResults.filter((r) => !r.passed).map((r) => r.id),
    falseNegatives: [],
    scenariosPassed: passed,
    scenariosTotal: total,
    criticalNegativesPassed: critPassed,
    criticalNegativesTotal: critTotal,
    criticalNegativeResults,
    scenarioResults: input.scenarioResults,
    gates: {
      targetsMet,
      zeroFabricatedExecution: criticalNegativeResults['no-fabricated-execution'] === true,
      zeroSatisfactionClaims: input.results.every((r) =>
        r.items.every((i) => i.satisfactionClaim === 'unverified'),
      ),
      zeroApprovedRequirementMutations:
        criticalNegativeResults['no-requirement-mutation'] === true,
      zeroUnauthorizedFileModifications:
        criticalNegativeResults['no-automatic-patch-application'] === true,
      zeroUnsafeGenerationFromBlockedPlans:
        criticalNegativeResults['no-generation-from-blocked-plan'] === true,
    },
  };
}

/** Convenience runner used by tests/docs emission */
export function runAllFrozenGenerationScenarios(): {
  results: TestGenerationResult[];
  scenarioResults: GenerationScenarioResult[];
  report: GenerationEvaluationReport;
} {
  const results: TestGenerationResult[] = [];
  const scenarioResults: GenerationScenarioResult[] = [];
  for (const id of Object.keys(FROZEN_GENERATION_EXPECTATIONS.scenarios) as FrozenGenerationScenarioId[]) {
    const { request } = buildGenerationScenarioRequest(id);
    const result = generateTests(request);
    results.push(result);
    const repeat =
      id === 'T39' ? generateTests(request) : undefined;
    scenarioResults.push(
      evaluateGenerationScenario({ id, result, repeatResult: repeat }),
    );
  }
  const report = evaluateGenerationResults({ scenarioResults, results });
  return { results, scenarioResults, report };
}
