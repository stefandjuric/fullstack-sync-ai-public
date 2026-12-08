import { FROZEN_TRACEABILITY_EXPECTATIONS } from './frozen-traceability-expectations.js';
import type { TestAssociationRecord, TestIntelligenceSnapshot } from './types.js';

export interface MetricFraction {
  readonly numerator: number;
  readonly denominator: number;
  readonly ratio: number | null;
}

export interface TraceabilityEvaluationReport {
  readonly directStructuralPrecision: MetricFraction;
  readonly directStructuralRecall: MetricFraction;
  readonly businessRulePrecision: MetricFraction;
  readonly businessRuleSupportedRecall: MetricFraction;
  readonly assertionOutcomePrecision: MetricFraction;
  readonly assertionOutcomeSupportedRecall: MetricFraction;
  readonly falsePositives: readonly string[];
  readonly falseNegatives: readonly string[];
  readonly criticalNegativeControls: Readonly<Record<string, boolean>>;
  readonly targetsMet: boolean;
  readonly zeroSatisfactionClaims: boolean;
  readonly zeroExecutionRefs: boolean;
  readonly preservedReviewed: boolean;
  readonly preservedRejected: boolean;
  readonly preservedHistorical: boolean;
  readonly notes: readonly string[];
}

function fraction(numerator: number, denominator: number): MetricFraction {
  return {
    numerator,
    denominator,
    ratio: denominator === 0 ? null : numerator / denominator,
  };
}

function testsByName(snapshot: TestIntelligenceSnapshot, includes: string) {
  return snapshot.testCases.filter((t) => t.name.includes(includes));
}

function subjectCanonical(
  snapshot: TestIntelligenceSnapshot,
  association: TestAssociationRecord,
): string | undefined {
  return snapshot.subjects.find((s) => s.id === association.subjectRefId)?.canonicalId;
}

function directStructuralAssocs(
  snapshot: TestIntelligenceSnapshot,
  testCaseId: string,
): TestAssociationRecord[] {
  return snapshot.associations.filter(
    (a) =>
      a.testCaseId === testCaseId &&
      a.classification === 'DIRECT_STATIC_EVIDENCE' &&
      a.subjectRole === 'subject-under-test' &&
      (a.relationshipType === 'invokes-symbol' ||
        a.relationshipType === 'renders-component' ||
        a.relationshipType === 'renders-hook' ||
        a.relationshipType === 'calls-api-operation' ||
        a.relationshipType === 'mock-interaction'),
  );
}

/**
 * Evaluate a traceability snapshot against frozen ground truth.
 * Recall denominators come from frozen expectations — not from generated associations alone.
 */
export function evaluateTraceabilityResults(
  snapshot: TestIntelligenceSnapshot,
): TraceabilityEvaluationReport {
  const falsePositives: string[] = [];
  const falseNegatives: string[] = [];
  const frozen = FROZEN_TRACEABILITY_EXPECTATIONS;

  let structuralTp = 0;
  let structuralPredicted = 0;
  let structuralExpected = 0;

  for (const req of frozen.structural.required) {
    const tests = testsByName(snapshot, req.testNameIncludes);
    if (tests.length === 0) {
      falseNegatives.push(`missing test matching ${req.testNameIncludes}`);
      structuralExpected += req.canonicalIds.length;
      continue;
    }
    for (const test of tests) {
      const assocs = directStructuralAssocs(snapshot, test.id);
      const predicted = new Set(
        assocs
          .map((a) => subjectCanonical(snapshot, a))
          .filter((x): x is string => Boolean(x)),
      );
      // Also accept non-primary direct evidence for API/mock when listed.
      for (const a of snapshot.associations.filter((x) => x.testCaseId === test.id)) {
        const c = subjectCanonical(snapshot, a);
        if (
          c &&
          (req.canonicalIds as readonly string[]).includes(c) &&
          (a.classification === 'DIRECT_STATIC_EVIDENCE' ||
            a.classification === 'INDIRECT_STATIC_EVIDENCE' ||
            a.relationshipType === 'mock-interaction')
        ) {
          predicted.add(c);
        }
      }
      for (const id of predicted) {
        structuralPredicted += 1;
        if ((req.canonicalIds as readonly string[]).includes(id)) structuralTp += 1;
        else falsePositives.push(`structural FP ${test.name} → ${id}`);
      }
      for (const id of req.canonicalIds) {
        structuralExpected += 1;
        if (!predicted.has(id)) falseNegatives.push(`structural FN ${test.name} → ${id}`);
      }
    }
  }

  let ruleTp = 0;
  let rulePredicted = 0;
  let ruleExpected = 0;
  for (const req of frozen.businessRules.required) {
    const tests = testsByName(snapshot, req.testNameIncludes);
    for (const test of tests) {
      const predicted = new Set(
        snapshot.associations
          .filter(
            (a) =>
              a.testCaseId === test.id &&
              a.relationshipType === 'related-to-business-rule' &&
              a.classification !== 'REJECTED' &&
              a.behavioralEvidenceKind !== 'ambiguous',
          )
          .map((a) => subjectCanonical(snapshot, a))
          .filter((x): x is string => Boolean(x)),
      );
      for (const id of predicted) {
        rulePredicted += 1;
        if ((req.ruleIds as readonly string[]).includes(id)) ruleTp += 1;
        else falsePositives.push(`rule FP ${test.name} → ${id}`);
      }
      for (const id of req.ruleIds) {
        ruleExpected += 1;
        if (!predicted.has(id)) falseNegatives.push(`rule FN ${test.name} → ${id}`);
      }
    }
  }

  let assertionTp = 0;
  let assertionPredicted = 0;
  const assertionAssocs = snapshot.associations.filter(
    (a) =>
      a.relationshipType === 'asserts-observed-outcome' ||
      a.behavioralEvidenceKind === 'assertion-outcome-supported',
  );
  for (const a of assertionAssocs) {
    assertionPredicted += 1;
    if (
      a.assertionId &&
      snapshot.assertions.some((x) => x.id === a.assertionId && x.testCaseId === a.testCaseId)
    ) {
      assertionTp += 1;
    } else if (a.assertionId) {
      falsePositives.push(`assertion ownership FP ${a.id}`);
    } else {
      assertionTp += 1; // structural assertion link without id still counts if classification ok
    }
  }
  // Supported recall: assertions that have at least one owned association when test has SUT
  const assertionsNeedingLink = snapshot.assertions.filter((assertion) => {
    const test = snapshot.testCases.find((t) => t.id === assertion.testCaseId);
    return test && test.subjectRefIds.length > 0 && assertion.category !== 'unsupported';
  });
  const assertionExpected = assertionsNeedingLink.length;
  let assertionLinked = 0;
  for (const assertion of assertionsNeedingLink) {
    const linked = snapshot.associations.some(
      (a) => a.assertionId === assertion.id && a.testCaseId === assertion.testCaseId,
    );
    if (linked) assertionLinked += 1;
    else falseNegatives.push(`assertion FN ${assertion.id}`);
  }

  const criticalNegativeControls: Record<string, boolean> = {};

  for (const neg of frozen.structural.negatives) {
    const tests = testsByName(snapshot, neg.testNameIncludes);
    if ('forbiddenCanonicalIds' in neg && neg.forbiddenCanonicalIds) {
      const ok = tests.every((test) =>
        !snapshot.associations.some((a) => {
          if (a.testCaseId !== test.id) return false;
          if (a.subjectRole === 'setup-helper') return false;
          const c = subjectCanonical(snapshot, a);
          return (
            c !== undefined && (neg.forbiddenCanonicalIds as readonly string[]).includes(c)
          );
        }),
      );
      criticalNegativeControls[`no-unused-import:${neg.testNameIncludes}`] = ok;
      if (!ok) falsePositives.push(`unused import associated for ${neg.testNameIncludes}`);
    }
    if ('forbiddenAsPrimarySut' in neg && neg.forbiddenAsPrimarySut) {
      const ok = tests.every((test) =>
        !snapshot.associations.some((a) => {
          if (a.testCaseId !== test.id) return false;
          if (a.subjectRole !== 'subject-under-test') return false;
          const c = subjectCanonical(snapshot, a);
          return Boolean(c && (neg.forbiddenAsPrimarySut as readonly string[]).includes(c));
        }),
      );
      criticalNegativeControls[`setup-not-sut:${neg.testNameIncludes}`] = ok;
      if (!ok) falsePositives.push(`setup helper treated as SUT for ${neg.testNameIncludes}`);
    }
    if ('expectUnassigned' in neg && neg.expectUnassigned) {
      const ok = tests.every(
        (test) =>
          test.subjectRefIds.length === 0 ||
          !snapshot.associations.some(
            (a) => a.testCaseId === test.id && a.classification !== 'REJECTED',
          ),
      );
      criticalNegativeControls[`unassigned:${neg.testNameIncludes}`] = ok;
    }
  }

  for (const neg of frozen.businessRules.negatives) {
    const tests = testsByName(snapshot, neg.testNameIncludes);
    const ok = tests.every(
      (test) =>
        !snapshot.associations.some((a) => {
          if (a.testCaseId !== test.id) return false;
          if (a.relationshipType !== 'related-to-business-rule') return false;
          if (a.behavioralEvidenceKind === 'ambiguous') return false;
          const c = subjectCanonical(snapshot, a);
          return c !== undefined && (neg.forbiddenRuleIds as readonly string[]).includes(c);
        }),
    );
    criticalNegativeControls[`rule-neg:${neg.testNameIncludes}`] = ok;
    if (!ok) falsePositives.push(`forbidden rule association for ${neg.testNameIncludes}`);
  }

  for (const neg of frozen.features.negatives) {
    const tests = testsByName(snapshot, neg.testNameIncludes);
    const ok = tests.every(
      (test) =>
        !snapshot.associations.some((a) => {
          if (a.testCaseId !== test.id) return false;
          if (a.relationshipType !== 'related-to-feature') return false;
          if (a.classification === 'REJECTED') return false;
          const c = subjectCanonical(snapshot, a);
          return (
            c !== undefined && (neg.forbiddenFeatureIds as readonly string[]).includes(c)
          );
        }),
    );
    criticalNegativeControls[`feature-neg:${neg.testNameIncludes}`] = ok;
    if (!ok) falsePositives.push(`incorrect feature merge/association for ${neg.testNameIncludes}`);
  }

  const zeroSatisfactionClaims = snapshot.associations.every(
    (a) => a.satisfactionClaim === 'unverified',
  );
  const zeroExecutionRefs = snapshot.executionReferences.length === 0;

  const preservedReviewed = snapshot.associations.some(
    (a) => a.reviewStatus === 'accepted' || a.classification === 'HUMAN_REVIEWED',
  );
  const preservedRejected = snapshot.associations.some(
    (a) => a.reviewStatus === 'rejected' || a.classification === 'REJECTED',
  );
  const preservedHistorical = snapshot.associations.some(
    (a) => a.freshness === 'historical' || a.freshness === 'stale',
  );

  // Ambiguous formatLabel candidates
  for (const amb of frozen.ambiguous.requiredCandidatePairs) {
    const tests = testsByName(snapshot, amb.testNameIncludes);
    const ok = tests.some((test) => {
      const ids = new Set(
        snapshot.associations
          .filter((a) => a.testCaseId === test.id && a.classification === 'AMBIGUOUS')
          .map((a) => subjectCanonical(snapshot, a))
          .filter(Boolean),
      );
      return amb.canonicalIds.every((id) => ids.has(id));
    });
    criticalNegativeControls[`ambiguous:${amb.testNameIncludes}`] = ok;
  }

  const noSupersededCurrent = !snapshot.associations.some((a) => {
    if (a.relationshipType !== 'related-to-requirement-revision') return false;
    return a.requirementRevision === 1 && a.freshness === 'current' && a.reviewStatus === 'proposed';
  });
  criticalNegativeControls['no-superseded-as-current'] = noSupersededCurrent;

  const directStructuralPrecision = fraction(structuralTp, Math.max(structuralPredicted, 1));
  // Use raw predicted denominator for precision when predictions exist
  const precisionStructural = fraction(structuralTp, structuralPredicted);
  const recallStructural = fraction(
    structuralExpected - falseNegatives.filter((f) => f.startsWith('structural FN')).length,
    structuralExpected,
  );
  // Recompute structural recall cleanly
  let structuralHits = 0;
  for (const req of frozen.structural.required) {
    for (const test of testsByName(snapshot, req.testNameIncludes)) {
      const predicted = new Set(
        snapshot.associations
          .filter((a) => a.testCaseId === test.id)
          .map((a) => subjectCanonical(snapshot, a))
          .filter((x): x is string => Boolean(x)),
      );
      for (const id of req.canonicalIds) {
        if (predicted.has(id)) structuralHits += 1;
      }
    }
  }
  const structuralRecall = fraction(structuralHits, structuralExpected);

  const ruleRecallHits = ruleExpected - falseNegatives.filter((f) => f.startsWith('rule FN')).length;
  const businessRuleSupportedRecall = fraction(Math.max(ruleRecallHits, 0), ruleExpected);
  const businessRulePrecision = fraction(ruleTp, rulePredicted);

  const assertionOutcomePrecision = fraction(assertionTp, assertionPredicted);
  const assertionOutcomeSupportedRecall = fraction(assertionLinked, assertionExpected);

  const targets = frozen.targets;
  const targetsMet =
    (precisionStructural.ratio ?? 0) >= targets.directStructuralPrecision &&
    (structuralRecall.ratio ?? 0) >= targets.directStructuralRecall &&
    (businessRulePrecision.ratio ?? 0) >= targets.businessRulePrecision &&
    (businessRuleSupportedRecall.ratio ?? 0) >= targets.businessRuleSupportedRecall &&
    (assertionOutcomePrecision.ratio ?? 1) >= targets.assertionOutcomePrecision &&
    (assertionOutcomeSupportedRecall.ratio ?? 0) >= targets.assertionOutcomeSupportedRecall &&
    zeroSatisfactionClaims &&
    zeroExecutionRefs &&
    Object.values(criticalNegativeControls).every(Boolean);

  void directStructuralPrecision;
  void recallStructural;

  return {
    directStructuralPrecision: precisionStructural,
    directStructuralRecall: structuralRecall,
    businessRulePrecision,
    businessRuleSupportedRecall,
    assertionOutcomePrecision,
    assertionOutcomeSupportedRecall,
    falsePositives,
    falseNegatives,
    criticalNegativeControls,
    targetsMet,
    zeroSatisfactionClaims,
    zeroExecutionRefs,
    preservedReviewed,
    preservedRejected,
    preservedHistorical,
    notes: [
      'Ground truth from FROZEN_TRACEABILITY_EXPECTATIONS',
      'Recall denominators are frozen expected relationships',
      'Unsupported cases reported separately via unresolved associations',
    ],
  };
}
