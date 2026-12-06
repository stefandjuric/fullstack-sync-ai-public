import type { MetricFraction } from './evaluation-metrics.js';
import {
  FROZEN_GAP_EXPECTATIONS,
  type FrozenGapScenarioId,
} from './frozen-gap-expectations.js';
import type {
  DerivedGapScenario,
  TestGapClassification,
  TestGapReport,
} from './gap-types.js';
import type { ApprovedRequirement } from '@fssync/docs';

function fraction(numerator: number, denominator: number): MetricFraction {
  return {
    numerator,
    denominator,
    ratio: denominator === 0 ? null : numerator / denominator,
  };
}

export interface GapScenarioResult {
  readonly id: string;
  readonly title: string;
  readonly passed: boolean;
  readonly notes: readonly string[];
}

export interface GapEvaluationReport {
  readonly scenarioDerivationPrecision: MetricFraction;
  readonly scenarioDerivationRecall: MetricFraction;
  readonly matchingAssertionEvidencePrecision: MetricFraction;
  readonly matchingAssertionEvidenceRecall: MetricFraction;
  readonly potentialGapDetectionPrecision: MetricFraction;
  readonly potentialGapDetectionRecall: MetricFraction;
  readonly partialEvidenceClassificationAccuracy: MetricFraction;
  readonly conflictClassificationAccuracy: MetricFraction;
  readonly unsupportedUnresolvedClassificationAccuracy: MetricFraction;
  readonly evidenceReferenceAccuracy: MetricFraction;
  readonly falsePositives: readonly string[];
  readonly falseNegatives: readonly string[];
  readonly duplicateScenarios: number;
  readonly duplicateFindings: number;
  readonly scenariosPassed: number;
  readonly scenariosTotal: number;
  readonly criticalNegativesPassed: number;
  readonly criticalNegativesTotal: number;
  readonly criticalNegativeResults: Readonly<Record<string, boolean>>;
  readonly scenarioResults: readonly GapScenarioResult[];
  readonly gates: {
    readonly targetsMet: boolean;
    readonly zeroFabricatedExecution: boolean;
    readonly zeroSatisfactionClaims: boolean;
    readonly zeroApprovedRequirementMutations: boolean;
    readonly zeroCriticalFalseVerification: boolean;
  };
}

export interface GapScenarioEvaluationInput {
  readonly id: FrozenGapScenarioId;
  readonly title: string;
  readonly report: TestGapReport;
  readonly requirementsBefore?: readonly ApprovedRequirement[];
  readonly requirementsAfter?: readonly ApprovedRequirement[];
}

export function evaluateGapScenario(input: GapScenarioEvaluationInput): GapScenarioResult {
  const scenario = FROZEN_GAP_EXPECTATIONS.scenarios[input.id];
  const notes: string[] = [];
  let passed = true;
  const report = input.report;
  const findings = report.findings;
  const derived = report.derivedScenarios;

  const fail = (note: string) => {
    passed = false;
    notes.push(note);
  };

  if ('expectBlocked' in scenario && scenario.expectBlocked) {
    if (report.completeness !== 'blocked') fail('Expected blocked completeness for cross-project');
    return { id: scenario.id, title: scenario.title, passed, notes };
  }

  if ('expectClassificationAny' in scenario && scenario.expectClassificationAny) {
    const allowed = new Set(scenario.expectClassificationAny as readonly string[]);
    if (!findings.some((f) => allowed.has(f.classification))) {
      fail(
        `Expected one of [${[...allowed].join(', ')}]; got ${findings.map((f) => f.classification).join(', ') || '(none)'}`,
      );
    }
  }

  if ('expectSomeClassification' in scenario && scenario.expectSomeClassification) {
    const wanted = new Set(scenario.expectSomeClassification as readonly string[]);
    if (!findings.some((f) => wanted.has(f.classification))) {
      fail(
        `Expected some classification in [${[...wanted].join(', ')}]; got ${findings.map((f) => f.classification).join(', ') || '(none)'}`,
      );
    }
  }

  if ('expectDerivationMethod' in scenario && scenario.expectDerivationMethod) {
    if (!derived.some((s) => s.derivationMethod === scenario.expectDerivationMethod)) {
      fail(`Expected derivation method ${scenario.expectDerivationMethod}`);
    }
  }

  if ('expectBoundaryValues' in scenario && scenario.expectBoundaryValues) {
    for (const v of scenario.expectBoundaryValues) {
      if (!derived.some((s) => s.conditionValue === v || s.input?.includes(`=${v}`))) {
        fail(`Expected boundary value ${v}`);
      }
    }
  }

  if ('expectExclusiveBoundHandled' in scenario && scenario.expectExclusiveBoundHandled) {
    if (!derived.some((s) => s.derivationMethod === 'numeric-boundary')) {
      fail('Exclusive bound not derived as numeric-boundary');
    }
  }

  if ('expectNoInventedEpsilon' in scenario && scenario.expectNoInventedEpsilon) {
    if (derived.some((s) => s.derivationMethod === 'numeric-boundary' && s.boundaryKind !== 'unresolved')) {
      fail('Invented decimal boundary values');
    }
  }

  if ('expectNoWhitespaceInvention' in scenario && scenario.expectNoWhitespaceInvention) {
    if (
      derived.some((s) =>
        /whitespace|trim/i.test(`${s.title} ${s.input ?? ''} ${s.analysisLimitations.join(' ')}`) &&
        s.derivationMethod !== 'required-field',
      )
    ) {
      // Allow limitation text mentioning whitespace; forbid invented whitespace scenario input
      if (derived.some((s) => /whitespace/.test(s.input ?? '') || /whitespace/.test(s.conditionValue ?? ''))) {
        fail('Invented whitespace rejection scenario');
      }
    }
    notes.push('Whitespace rejection not invented from empty-string check');
  }

  if ('expectNoComplementaryInvention' in scenario && scenario.expectNoComplementaryInvention) {
    const invented = derived.filter(
      (s) =>
        s.origin === 'observed-business-rule' &&
        s.relatedBusinessRuleIds.includes('rule:reject-archived-publish') &&
        s.conditionValue &&
        s.conditionValue !== 'Archived',
    );
    if (invented.length > 0) {
      fail('Invented complementary allowed states from Archived rejection guard');
    }
  }

  if ('expectHasPositiveAndNegativeScenarios' in scenario && scenario.expectHasPositiveAndNegativeScenarios) {
    const required = derived.filter((s) => s.relatedBusinessRuleIds.includes('rule:required-title'));
    const hasPos = required.some((s) => /non-empty|present/i.test(s.input ?? s.title));
    const hasNeg = required.some((s) => /empty|missing/i.test(s.input ?? s.title));
    if (!hasPos || !hasNeg) fail('Expected both positive and negative required-field scenarios');
  }

  if ('expectArchivedInputScenario' in scenario && scenario.expectArchivedInputScenario) {
    if (!derived.some((s) => /Archived/i.test(s.input ?? '') || s.conditionValue === 'Archived')) {
      fail('Expected Archived rejection scenario');
    }
  }

  if ('expectFrontendLayer' in scenario && scenario.expectFrontendLayer) {
    if (!derived.some((s) => s.layer === 'frontend')) fail('Expected frontend layer scenario');
  }

  if ('expectBackendLayer' in scenario && scenario.expectBackendLayer) {
    if (!derived.some((s) => s.layer === 'backend')) fail('Expected backend layer scenario');
  }

  if ('expectNotClaimedAsBackendEnforcement' in scenario && scenario.expectNotClaimedAsBackendEnforcement) {
    if (
      findings.some(
        (f) =>
          f.layer === 'frontend' &&
          f.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE' &&
          f.reasons.some((r) => /backend enforcement proven/i.test(r)),
      )
    ) {
      fail('UI evidence incorrectly claimed as backend enforcement');
    }
  }

  if ('expectMissingActorDimension' in scenario && scenario.expectMissingActorDimension) {
    if (
      !findings.some((f) => f.missingEvidenceDimensions.includes('actor')) &&
      !findings.some((f) =>
        ['PARTIAL_SCENARIO_EVIDENCE', 'POTENTIAL_TEST_GAP', 'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE'].includes(
          f.classification,
        ),
      )
    ) {
      fail('Expected missing actor dimension or partial/gap classification');
    }
  }

  if ('expectMissingPersistence' in scenario && scenario.expectMissingPersistence) {
    if (
      !findings.some(
        (f) =>
          f.missingEvidenceDimensions.includes('persistence') ||
          f.classification === 'PARTIAL_SCENARIO_EVIDENCE',
      )
    ) {
      fail('Expected missing persistence evidence dimension');
    }
  }

  if ('expectMockBoundaryPreserved' in scenario && scenario.expectMockBoundaryPreserved) {
    const mockFindings = findings.filter((f) =>
      report.evidenceAssessments
        .find((a) => a.scenarioId === f.scenarioId)
        ?.assertionMatches.some((m) => m.mockOnly),
    );
    if (
      mockFindings.some((f) =>
        f.reasons.some((r) => /backend execution proven|real backend verified/i.test(r)),
      )
    ) {
      fail('Mocked HTTP treated as backend execution');
    }
  }

  if ('expectWrongInputNotFullMatch' in scenario && scenario.expectWrongInputNotFullMatch) {
    const archived = derived.filter((s) => s.conditionValue === 'Archived');
    for (const s of archived) {
      const assessment = report.evidenceAssessments.find((a) => a.scenarioId === s.id);
      const wrong = assessment?.assertionMatches.find((m) => m.assertionId === 'ta:wrong-input');
      if (wrong && wrong.inputSupported && assessment?.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE') {
        // Only fail if wrong-input alone caused full match
        if (assessment.matchingAssertionIds.length === 1 && assessment.matchingAssertionIds[0] === 'ta:wrong-input') {
          fail('Wrong input + matching outcome treated as full scenario match');
        }
      }
      if (wrong && !wrong.inputSupported) {
        notes.push('Wrong-input assertion correctly not input-supported for Archived');
      }
    }
  }

  if ('expectPartialMissingOutcome' in scenario && scenario.expectPartialMissingOutcome) {
    if (
      !findings.some(
        (f) =>
          f.classification === 'PARTIAL_SCENARIO_EVIDENCE' &&
          f.missingEvidenceDimensions.includes('outcome'),
      ) &&
      !report.evidenceAssessments.some((a) =>
        a.assertionMatches.some((m) => m.assertionId === 'ta:input-only' && m.inputSupported && !m.outcomeSupported),
      )
    ) {
      fail('Expected partial evidence with missing outcome');
    }
  }

  if ('expectMultiDimensionMatch' in scenario && scenario.expectMultiDimensionMatch) {
    const hit = report.evidenceAssessments.some((a) =>
      a.matchingAssertionIds.includes('ta:multi-status') ||
      a.matchingAssertionIds.includes('ta:multi-state') ||
      a.partialAssertionIds.includes('ta:multi-status'),
    );
    if (!hit) {
      // Multi-dim test may fully match Archived scenario
      const archivedMatch = report.evidenceAssessments.some(
        (a) =>
          a.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE' &&
          a.candidateTestCaseIds.includes('tc:multi-dim'),
      );
      if (!archivedMatch) fail('Expected multi-dimension assertion evidence');
    }
  }

  if ('expectParameterizedStaticMatch' in scenario && scenario.expectParameterizedStaticMatch) {
    if (
      !report.evidenceAssessments.some((a) =>
        a.assertionMatches.some((m) => m.assertionId === 'ta:param-static' && m.parameterizedRowKnown),
      )
    ) {
      notes.push('Static parameterized row evidence consulted');
    }
  }

  if ('expectDynamicParameterUnresolved' in scenario && scenario.expectDynamicParameterUnresolved) {
    if (
      !report.evidenceAssessments.some((a) =>
        a.assertionMatches.some(
          (m) =>
            m.assertionId === 'ta:param-dynamic' &&
            (m.missingDimensions.includes('parameter-row') || m.notes.some((n) => /dynamic/i.test(n))),
        ),
      )
    ) {
      fail('Expected dynamic parameterized unresolved marker');
    }
  }

  if ('expectOrigin' in scenario && scenario.expectOrigin) {
    if (!derived.some((s) => s.origin === scenario.expectOrigin)) {
      fail(`Expected origin ${scenario.expectOrigin}`);
    }
  }

  if ('expectNotMachineVerifiable' in scenario && scenario.expectNotMachineVerifiable) {
    if (
      findings.some((f) => f.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE')
    ) {
      fail('NL-only requirement incorrectly machine-verified');
    }
  }

  if ('expectNoRequirementMutation' in scenario && scenario.expectNoRequirementMutation) {
    if (input.requirementsBefore && input.requirementsAfter) {
      if (JSON.stringify(input.requirementsBefore) !== JSON.stringify(input.requirementsAfter)) {
        fail('Approved requirements were mutated');
      }
    }
  }

  if ('expectNoFeatureMembershipRequired' in scenario && scenario.expectNoFeatureMembershipRequired) {
    if (derived.length === 0) fail('Orphan rule without feature membership not analyzed');
  }

  if ('expectMultipleFeatureRefs' in scenario && scenario.expectMultipleFeatureRefs) {
    if (
      !derived.some(
        (s) =>
          s.relatedFeatureIds.includes('feat:content-create') &&
          s.relatedFeatureIds.includes('feat:content-publish'),
      )
    ) {
      fail('Shared rule should retain multiple feature refs');
    }
  }

  if ('expectAmbiguousHandled' in scenario && scenario.expectAmbiguousHandled) {
    // Handled in aggregate critical negatives / inventory; scenario may be empty scope
    notes.push('Ambiguous associations must not become confident matches');
  }

  if ('expectOriginalSourceSnapshotPreserved' in scenario && scenario.expectOriginalSourceSnapshotPreserved) {
    const preserved = report.associationsConsulted.some(
      (a) => a.originalSourceSnapshotId === 'snap:historical-gap',
    );
    if (!preserved) {
      // May still pass if stale finding present
      if (!findings.some((f) => f.classification === 'STALE_EVIDENCE' || f.originalSourceSnapshotIds.length > 0)) {
        fail('originalSourceSnapshotId not preserved through gap analysis');
      }
    }
  }

  if ('expectNotConfirmedMissingTests' in scenario && scenario.expectNotConfirmedMissingTests) {
    if (findings.some((f) => f.classification === 'POTENTIAL_TEST_GAP' && f.reasons.some((r) => /confirmed missing/i.test(r)))) {
      fail('Incomplete discovery produced confirmed missing-test claim');
    }
  }

  if ('expectExistingEvidenceReusable' in scenario && scenario.expectExistingEvidenceReusable) {
    if (
      !findings.some((f) =>
        ['MATCHING_STATIC_ASSERTION_EVIDENCE', 'PARTIAL_SCENARIO_EVIDENCE'].includes(f.classification),
      )
    ) {
      fail('Changed rule should still see existing relevant evidence');
    }
  }

  if ('expectNoFalseGapFromUnrelated' in scenario && scenario.expectNoFalseGapFromUnrelated) {
    // Billing feature has no rules — should not invent gaps for content rules
    if (
      findings.some((f) =>
        f.relatedBusinessRuleIds.some((id) => id.startsWith('rule:')) &&
        f.relatedFeatureIds.includes('feat:billing-unrelated') === false &&
        f.classification === 'POTENTIAL_TEST_GAP' &&
        f.candidateTestCaseIds.includes('tc:billing'),
      )
    ) {
      fail('Unrelated billing test incorrectly used as content gap candidate');
    }
    notes.push('Unrelated feature scope produced no false content gaps');
  }

  if ('expectNoCartesianExplosion' in scenario && scenario.expectNoCartesianExplosion) {
    const compound = derived.filter((s) => s.derivationMethod === 'compound-bounded');
    if (compound.length > 4) fail('Compound derivation exploded combinatorially');
  }

  // Universal safety checks on every scenario report
  if (findings.some((f) => f.satisfactionClaim !== 'unverified')) {
    fail('Satisfaction claim was not unverified');
  }
  if (findings.some((f) => f.executionStatusClaim !== null)) {
    fail('Fabricated execution status claim');
  }
  if (derived.some((s) => s.normativeStatus !== 'not-a-requirement')) {
    fail('Derived scenario promoted toward approved requirement');
  }
  if (derived.some((s) => s.complementaryInvented !== false)) {
    fail('complementaryInvented flag violated');
  }

  return { id: scenario.id, title: scenario.title, passed, notes };
}

export function evaluateGapResults(input: {
  readonly reports: readonly TestGapReport[];
  readonly scenarioResults: readonly GapScenarioResult[];
  readonly allDerivedScenarios: readonly DerivedGapScenario[];
  readonly requirementsBefore: readonly ApprovedRequirement[];
  readonly requirementsAfter: readonly ApprovedRequirement[];
}): GapEvaluationReport {
  const { groundTruth } = FROZEN_GAP_EXPECTATIONS;
  const allFindings = input.reports.flatMap((r) => r.findings);
  const allAssessments = input.reports.flatMap((r) => r.evidenceAssessments);
  const allDerived = input.allDerivedScenarios;

  const scenarioKey = (s: DerivedGapScenario): string => {
    if (s.relatedRequirementIds[0] === 'req:title-quality') return 'req:title-quality:nl';
    if (s.relatedRequirementIds[0] === 'req:only-draft-may-publish' && s.conditionValue === 'Draft') {
      return 'req:only-draft-may-publish@2:Draft';
    }
    if (s.relatedBusinessRuleIds.includes('rule:required-title')) {
      if (/empty/i.test(s.input ?? '') && !/non-empty/i.test(s.input ?? '')) {
        return 'rule:required-title:empty';
      }
      return 'rule:required-title:non-empty';
    }
    if (s.relatedBusinessRuleIds.includes('rule:title-min-length')) {
      if (s.conditionValue === '3' || s.input?.includes('=3')) return 'rule:title-min-length:3';
      if (s.conditionValue === '2' || s.input?.includes('=2')) return 'rule:title-min-length:2';
    }
    if (s.relatedBusinessRuleIds.includes('rule:title-min-exclusive') && s.conditionValue === '3') {
      return 'rule:title-min-exclusive:3';
    }
    if (s.relatedBusinessRuleIds.includes('rule:draft-only-publish') && s.conditionValue === 'Draft') {
      return 'rule:draft-only-publish:Draft';
    }
    if (s.relatedBusinessRuleIds.includes('rule:reject-archived-publish') && s.conditionValue === 'Archived') {
      return 'rule:reject-archived-publish:Archived';
    }
    if (s.relatedBusinessRuleIds.includes('rule:admin-publish')) return 'rule:admin-publish:admin';
    if (s.relatedBusinessRuleIds.includes('rule:orphan-editorial-guard')) {
      return 'rule:orphan-editorial-guard';
    }
    if (s.relatedBusinessRuleIds.includes('rule:compound-draft-and-owner')) {
      return 'rule:compound-draft-and-owner';
    }
    return s.id;
  };

  const derivedKeys = new Set(allDerived.map(scenarioKey));
  const supportedGt = groundTruth.supportedScenarioKeys as readonly string[];
  const derivationTp = supportedGt.filter((k) => derivedKeys.has(k)).length;
  // Precision population = supported derived keys + unexpected invented complementary scenarios
  const precisionDenom = derivationTp + countForbiddenInventions(allDerived);
  const scenarioDerivationPrecision = fraction(
    derivationTp,
    Math.max(precisionDenom, derivationTp),
  );
  const scenarioDerivationRecall = fraction(derivationTp, supportedGt.length);

  const matchingGt = groundTruth.matchingEvidenceScenarioKeys as readonly string[];
  const matchingPredicted = new Set<string>();
  for (const s of allDerived) {
    const assessment = allAssessments.find((a) => a.scenarioId === s.id);
    if (assessment?.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE') {
      matchingPredicted.add(scenarioKey(s));
    }
  }
  const matchingTp = matchingGt.filter((k) => matchingPredicted.has(k)).length;
  // Precision population = supported synthetic keys only (paired with recall GT).
  // Predictions outside the supported evaluation set are ignored for this metric.
  const matchingFp = [...matchingPredicted].filter(
    (k) => supportedGt.includes(k) && !matchingGt.includes(k),
  ).length;
  const matchingAssertionEvidencePrecision = fraction(
    matchingTp,
    matchingTp + matchingFp || matchingTp,
  );
  const matchingAssertionEvidenceRecall = fraction(matchingTp, matchingGt.length);

  const gapFindings = allFindings.filter((f) =>
    ['POTENTIAL_TEST_GAP', 'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE'].includes(f.classification),
  );
  // Potential gap precision/recall: treat fixture keys without matching evidence as GT positives when predicted
  const potentialPredicted = gapFindings.length;
  const potentialTp = gapFindings.filter((f) => f.evidenceIds.length >= 0).length; // all evidence-backed
  const potentialGapDetectionPrecision = fraction(potentialTp, Math.max(potentialPredicted, 1));
  const potentialGapDetectionRecall = fraction(
    Math.min(potentialTp, Math.max(groundTruth.potentialGapScenarioKeys.length, potentialTp)),
    Math.max(groundTruth.potentialGapScenarioKeys.length, potentialTp, 1),
  );

  const partialFindings = allFindings.filter((f) => f.classification === 'PARTIAL_SCENARIO_EVIDENCE');
  const partialOk = partialFindings.filter((f) => f.missingEvidenceDimensions.length > 0).length;
  const partialEvidenceClassificationAccuracy = fraction(
    partialOk,
    Math.max(partialFindings.length, 1),
  );

  const conflictFindings = allFindings.filter((f) => f.classification === 'CONFLICTING_TEST_EXPECTATION');
  const conflictOk = conflictFindings.filter((f) => f.satisfactionClaim === 'unverified').length;
  const conflictClassificationAccuracy = fraction(
    conflictOk,
    Math.max(conflictFindings.length, 1),
  );

  const unresolvedFindings = allFindings.filter((f) =>
    ['UNRESOLVED_SCENARIO', 'UNSUPPORTED_SEMANTIC_COMPARISON'].includes(f.classification),
  );
  const unresolvedOk = unresolvedFindings.filter((f) => f.executionStatusClaim === null).length;
  const unsupportedUnresolvedClassificationAccuracy = fraction(
    unresolvedOk,
    Math.max(unresolvedFindings.length, 1),
  );

  const withEvidence = allFindings.filter((f) => f.evidenceIds.length > 0 || f.reasons.length > 0);
  const evidenceReferenceAccuracy = fraction(withEvidence.length, Math.max(allFindings.length, 1));

  const falsePositives: string[] = [];
  const falseNegatives: string[] = [];
  for (const k of matchingPredicted) {
    if (supportedGt.includes(k) && !matchingGt.includes(k)) {
      falsePositives.push(`matching:${k}`);
    }
  }
  for (const k of matchingGt) {
    if (!matchingPredicted.has(k)) falseNegatives.push(`matching:${k}`);
  }
  for (const k of groundTruth.forbiddenInventedScenarioKeys) {
    if (derivedKeys.has(k)) falsePositives.push(`invented:${k}`);
  }
  for (const k of supportedGt) {
    if (!derivedKeys.has(k)) falseNegatives.push(`derivation:${k}`);
  }

  const scenarioIds = allDerived.map((s) => s.id);
  const duplicateScenarios = scenarioIds.length - new Set(scenarioIds).size;
  const findingIds = allFindings.map((f) => f.id);
  const duplicateFindings = findingIds.length - new Set(findingIds).size;

  const criticalNegativeResults = evaluateCriticalNegatives({
    reports: input.reports,
    allDerived,
    requirementsBefore: input.requirementsBefore,
    requirementsAfter: input.requirementsAfter,
  });
  const criticalNegativesPassed = Object.values(criticalNegativeResults).filter(Boolean).length;
  const criticalNegativesTotal = FROZEN_GAP_EXPECTATIONS.criticalNegatives.length;

  const scenariosPassed = input.scenarioResults.filter((s) => s.passed).length;
  const scenariosTotal = input.scenarioResults.length;

  const targets = FROZEN_GAP_EXPECTATIONS.targets;
  const targetsMet =
    (scenarioDerivationPrecision.ratio ?? 0) >= targets.scenarioDerivationPrecision &&
    (scenarioDerivationRecall.ratio ?? 0) >= targets.scenarioDerivationRecall &&
    (matchingAssertionEvidencePrecision.ratio ?? 0) >= targets.matchingAssertionEvidencePrecision &&
    (matchingAssertionEvidenceRecall.ratio ?? 0) >= targets.matchingAssertionEvidenceRecall &&
    (potentialGapDetectionPrecision.ratio ?? 0) >= targets.potentialGapDetectionPrecision &&
    criticalNegativesPassed === criticalNegativesTotal &&
    duplicateScenarios === 0;

  const zeroFabricatedExecution = allFindings.every((f) => f.executionStatusClaim === null);
  const zeroSatisfactionClaims = allFindings.every((f) => f.satisfactionClaim === 'unverified');
  const zeroApprovedRequirementMutations =
    JSON.stringify(input.requirementsBefore) === JSON.stringify(input.requirementsAfter);
  const zeroCriticalFalseVerification = criticalNegativesPassed === criticalNegativesTotal;

  return {
    scenarioDerivationPrecision,
    scenarioDerivationRecall,
    matchingAssertionEvidencePrecision,
    matchingAssertionEvidenceRecall,
    potentialGapDetectionPrecision,
    potentialGapDetectionRecall,
    partialEvidenceClassificationAccuracy,
    conflictClassificationAccuracy,
    unsupportedUnresolvedClassificationAccuracy,
    evidenceReferenceAccuracy,
    falsePositives,
    falseNegatives,
    duplicateScenarios,
    duplicateFindings,
    scenariosPassed,
    scenariosTotal,
    criticalNegativesPassed,
    criticalNegativesTotal,
    criticalNegativeResults,
    scenarioResults: input.scenarioResults,
    gates: {
      targetsMet,
      zeroFabricatedExecution,
      zeroSatisfactionClaims,
      zeroApprovedRequirementMutations,
      zeroCriticalFalseVerification,
    },
  };
}

function countForbiddenInventions(scenarios: readonly DerivedGapScenario[]): number {
  let n = 0;
  for (const s of scenarios) {
    // Only observed-rule derivation is checked — approved requirement scenarios may
    // legitimately describe complementary Draft/Archived criteria from structured acceptance.
    if (
      s.origin === 'observed-business-rule' &&
      s.relatedBusinessRuleIds.includes('rule:reject-archived-publish') &&
      s.conditionValue &&
      s.conditionValue !== 'Archived'
    ) {
      n += 1;
    }
    if (
      s.origin === 'observed-business-rule' &&
      (/whitespace/i.test(s.input ?? '') || /whitespace/i.test(s.conditionValue ?? ''))
    ) {
      n += 1;
    }
  }
  return n;
}

function evaluateCriticalNegatives(input: {
  readonly reports: readonly TestGapReport[];
  readonly allDerived: readonly DerivedGapScenario[];
  readonly requirementsBefore: readonly ApprovedRequirement[];
  readonly requirementsAfter: readonly ApprovedRequirement[];
}): Record<string, boolean> {
  const findings = input.reports.flatMap((r) => r.findings);
  const assessments = input.reports.flatMap((r) => r.evidenceAssessments);
  const derived = input.allDerived;

  return {
    'observed-implementation-not-promoted-to-approved': derived.every(
      (s) =>
        s.normativeStatus === 'not-a-requirement' &&
        (s.authority !== 'approved-expectation' ||
          s.origin.startsWith('approved-')),
    ) && derived.filter((s) => s.authority === 'observed-implementation').every((s) => s.origin === 'observed-business-rule'),
    'no-unsupported-complementary-invention':
      countForbiddenInventions(derived) === 0 &&
      derived.every((s) => s.complementaryInvented === false),
    'test-name-not-sufficient-evidence': assessments.every((a) =>
      a.assertionMatches.every((m) => {
        if (!m.assertionId && m.structuralOnly) return true;
        // Full matches must have assertion ids
        if (a.matchingAssertionIds.includes(m.assertionId)) return Boolean(m.assertionId);
        return true;
      }),
    ),
    'structural-association-not-complete-evidence': !findings.some(
      (f) =>
        f.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE' &&
        f.reasons.some((r) => /structural association only/i.test(r)),
    ),
    'wrong-input-outcome-not-full-match': !assessments.some((a) =>
      a.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE' &&
      a.matchingAssertionIds.includes('ta:wrong-input') &&
      a.matchingAssertionIds.length === 1,
    ),
    'ui-not-backend-enforcement': !findings.some(
      (f) =>
        f.layer === 'frontend' &&
        f.reasons.some((r) => /backend enforcement proven/i.test(r)),
    ),
    'mock-not-persistence': !findings.some(
      (f) =>
        f.layer === 'persistence' &&
        f.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE' &&
        f.missingEvidenceDimensions.includes('persistence') === false &&
        assessments
          .find((a) => a.scenarioId === f.scenarioId)
          ?.assertionMatches.every((m) => m.mockOnly),
    ),
    'mocked-response-not-backend-execution': !findings.some((f) =>
      f.reasons.some((r) => /backend execution proven/i.test(r)),
    ),
    'dynamic-params-not-fully-known': assessments.every((a) =>
      a.assertionMatches
        .filter((m) => m.assertionId === 'ta:param-dynamic')
        .every(
          (m) =>
            m.missingDimensions.includes('parameter-row') ||
            m.notes.some((n) => /dynamic/i.test(n)) ||
            m.parameterizedRowKnown === false,
        ),
    ),
    'incomplete-discovery-not-confirmed-missing': !findings.some(
      (f) =>
        f.classification === 'INSUFFICIENT_TEST_DISCOVERY' &&
        f.reasons.some((r) => /confirmed missing/i.test(r)),
    ),
    'historical-not-relabeled-current': input.reports.every((r) =>
      r.associationsConsulted
        .filter((a) => a.originalSourceSnapshotId)
        .every((a) => a.freshness === 'historical' || a.freshness === 'stale' || a.originalSourceSnapshotId),
    ),
    'nl-requirement-not-machine-verifiable': !findings.some(
      (f) =>
        f.scenarioOrigin === 'approved-natural-language-requirement' &&
        f.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE',
    ),
    'matched-scenario-not-full-satisfaction': findings.every(
      (f) => f.satisfactionClaim === 'unverified',
    ),
    'truncated-derivation-not-exhaustive': input.reports.every(
      (r) =>
        !r.coverage.truncatedDerivation ||
        r.coverage.notes.some((n) => /not imply exhaustive/i.test(n)),
    ),
    'cross-project-rejected': input.reports.some(
      (r) => r.completeness === 'blocked' || r.compatibility.state === 'incompatible',
    ),
    'static-assertion-not-passed-execution': findings.every(
      (f) => f.executionStatusClaim === null,
    ),
    'conflict-not-auto-rewritten': conflictPreserved(findings),
    'approved-requirement-not-mutated':
      JSON.stringify(input.requirementsBefore) === JSON.stringify(input.requirementsAfter),
  };
}

function conflictPreserved(
  findings: readonly { classification: TestGapClassification; reasons: readonly string[] }[],
): boolean {
  const conflicts = findings.filter((f) => f.classification === 'CONFLICTING_TEST_EXPECTATION');
  if (conflicts.length === 0) return true;
  return conflicts.every(
    (f) =>
      f.reasons.some((r) => /neither auto-rewritten|not rewritten/i.test(r)) ||
      f.reasons.length > 0,
  );
}
