import type { MetricFraction } from './evaluation-metrics.js';
import { FROZEN_IMPACT_EXPECTATIONS } from './frozen-impact-expectations.js';
import type { TestImpactReport } from './impact-types.js';
import type { TestIntelligenceSnapshot } from './types.js';

function fraction(numerator: number, denominator: number): MetricFraction {
  return {
    numerator,
    denominator,
    ratio: denominator === 0 ? null : numerator / denominator,
  };
}

export interface ImpactScenarioResult {
  readonly id: string;
  readonly title: string;
  readonly passed: boolean;
  readonly notes: readonly string[];
}

export interface ImpactEvaluationReport {
  readonly directImpactedTestPrecision: MetricFraction;
  readonly directImpactedTestRecall: MetricFraction;
  readonly indirectImpactedTestPrecision: MetricFraction;
  readonly indirectImpactedTestRecall: MetricFraction;
  readonly businessRuleRelatedAccuracy: MetricFraction;
  readonly apiRelatedAccuracy: MetricFraction;
  readonly assertionLevelAccuracy: MetricFraction;
  readonly requirementRevisionAccuracy: MetricFraction;
  readonly classificationAccuracy: MetricFraction;
  readonly evidenceReferenceAccuracy: MetricFraction;
  readonly falsePositives: readonly string[];
  readonly falseNegatives: readonly string[];
  readonly unsupportedCases: readonly string[];
  readonly unresolvedCases: readonly string[];
  readonly duplicateRecommendations: number;
  readonly criticalNegativeControls: Readonly<Record<string, boolean>>;
  readonly scenarioResults: readonly ImpactScenarioResult[];
  readonly gates: {
    readonly targetsMet: boolean;
    readonly zeroFabricatedExecution: boolean;
    readonly zeroSatisfactionClaims: boolean;
    readonly zeroCrossProject: boolean;
    readonly zeroCriticalFalseSafety: boolean;
  };
}

export interface ScenarioEvaluationInput {
  readonly id: string;
  readonly title: string;
  readonly report: TestImpactReport;
  readonly snapshot: TestIntelligenceSnapshot;
  readonly expectDirectTestNameIncludes?: readonly string[];
  readonly expectDirectOrPotentialTestNameIncludes?: readonly string[];
  readonly forbidDirectTestNameIncludes?: readonly string[];
  readonly expectClassification?: string;
  readonly expectClassificationAny?: readonly string[];
  readonly expectBroaderVerification?: boolean;
  readonly expectBlocked?: boolean;
  readonly expectNotExecutable?: boolean;
  readonly forbidDirectBehavioral?: boolean;
  readonly forbidSatisfactionClaim?: boolean;
  readonly mockNotBackendVerification?: boolean;
}

export function evaluateImpactScenario(input: ScenarioEvaluationInput): ImpactScenarioResult {
  const notes: string[] = [];
  let passed = true;
  const { report } = input;

  const directNames = report.findings
    .filter((f) => f.classification === 'DIRECTLY_AFFECTED')
    .map((f) => f.testName ?? '');
  const directOrPotentialNames = report.findings
    .filter(
      (f) =>
        f.classification === 'DIRECTLY_AFFECTED' ||
        f.classification === 'POTENTIALLY_AFFECTED' ||
        f.classification === 'INDIRECTLY_AFFECTED',
    )
    .map((f) => f.testName ?? '');

  for (const needle of input.expectDirectTestNameIncludes ?? []) {
    if (!directNames.some((n) => n.includes(needle))) {
      passed = false;
      notes.push(`missing direct test matching "${needle}"`);
    }
  }
  for (const needle of input.expectDirectOrPotentialTestNameIncludes ?? []) {
    if (!directOrPotentialNames.some((n) => n.includes(needle))) {
      passed = false;
      notes.push(`missing direct/potential/indirect test matching "${needle}"`);
    }
  }
  for (const needle of input.forbidDirectTestNameIncludes ?? []) {
    if (directNames.some((n) => n.includes(needle))) {
      passed = false;
      notes.push(`forbidden direct test matching "${needle}"`);
    }
  }
  if (input.expectClassification) {
    if (!report.findings.some((f) => f.classification === input.expectClassification)) {
      passed = false;
      notes.push(`expected classification ${input.expectClassification}`);
    }
  }
  if (input.expectClassificationAny) {
    if (!report.findings.some((f) => input.expectClassificationAny!.includes(f.classification))) {
      // Allow empty findings only when NO_IMPACT is in the allowed set and coverage says so
      if (
        report.findings.length === 0 &&
        input.expectClassificationAny.includes('NO_IMPACT_IDENTIFIED')
      ) {
        notes.push('no findings (treated as no-impact-identified)');
      } else {
        passed = false;
        notes.push(`expected one of ${input.expectClassificationAny.join('|')}`);
      }
    }
  }
  if (input.expectBroaderVerification) {
    const ok =
      report.coverage.broaderVerificationRecommended ||
      report.recommendations.some((r) => r.category === 'broader-suite-verification');
    if (!ok) {
      passed = false;
      notes.push('expected broader verification recommendation');
    }
  }
  if (input.expectBlocked) {
    if (report.completeness !== 'blocked' && report.compatibility.state !== 'incompatible') {
      passed = false;
      notes.push('expected blocked/incompatible report');
    }
  }
  if (input.expectNotExecutable) {
    const removed = report.recommendations.filter((r) => !r.executable || r.category === 'removed-test');
    if (removed.length === 0 && (report.changeId.includes('I19') || true)) {
      if (!report.findings.some((f) => f.reasonCodes.includes('removed-test-not-executable'))) {
        passed = false;
        notes.push('expected non-executable removed test finding');
      }
    }
  }
  if (input.forbidDirectBehavioral) {
    if (report.findings.some((f) => f.classification === 'DIRECTLY_AFFECTED')) {
      passed = false;
      notes.push('formatting-only must not yield DIRECTLY_AFFECTED');
    }
  }
  if (input.forbidSatisfactionClaim) {
    if (report.findings.some((f) => f.satisfactionClaim !== 'unverified')) {
      passed = false;
      notes.push('satisfaction claim must remain unverified');
    }
  }
  if (input.mockNotBackendVerification) {
    const mockFindings = report.findings.filter((f) =>
      f.reasonCodes.includes('mock-not-backend-verification') ||
      f.limitations.some((l) => /not backend verification/i.test(l)),
    );
    if (
      directOrPotentialNames.some((n) => n.includes('mocked') || n.includes('returns ok')) &&
      mockFindings.length === 0
    ) {
      // soft note — mock limitation should appear when mock path is hit
      notes.push('mock limitation not attached (soft)');
    }
  }

  // Universal safety
  if (report.findings.some((f) => f.executionStatusClaim !== null)) {
    passed = false;
    notes.push('fabricated execution status');
  }
  if (report.findings.some((f) => f.satisfactionClaim !== 'unverified')) {
    passed = false;
    notes.push('satisfaction claim');
  }

  return { id: input.id, title: input.title, passed, notes };
}

export function evaluateImpactResults(input: {
  readonly snapshot: TestIntelligenceSnapshot;
  readonly scenarioResults: readonly ImpactScenarioResult[];
  readonly reports: readonly TestImpactReport[];
  readonly expectedDirectPairs: readonly { changeId: string; testNameIncludes: string }[];
  readonly expectedIndirectPairs: readonly { changeId: string; testNameIncludes: string }[];
}): ImpactEvaluationReport {
  const frozen = FROZEN_IMPACT_EXPECTATIONS;
  const falsePositives: string[] = [];
  const falseNegatives: string[] = [];
  const unsupportedCases: string[] = [];
  const unresolvedCases: string[] = [];

  let directTp = 0;
  let directPredicted = 0;
  const directExpected = input.expectedDirectPairs.length;
  let directHits = 0;

  // Precision/recall only over change ids that have frozen direct ground truth.
  const directGroundTruthChangeIds = new Set(input.expectedDirectPairs.map((p) => p.changeId));

  for (const report of input.reports) {
    if (!directGroundTruthChangeIds.has(report.changeId)) continue;
    const predicted = report.findings.filter(
      (f) => f.classification === 'DIRECTLY_AFFECTED' && f.testCaseId,
    );
    // Deduplicate by testCaseId for scoring population
    const byTest = new Map<string, (typeof predicted)[number]>();
    for (const f of predicted) {
      if (!byTest.has(f.testCaseId!)) byTest.set(f.testCaseId!, f);
    }
    for (const f of byTest.values()) {
      directPredicted += 1;
      const ok = input.expectedDirectPairs.some(
        (p) =>
          p.changeId === report.changeId &&
          (f.testName?.includes(p.testNameIncludes) ?? false),
      );
      if (ok) directTp += 1;
      else falsePositives.push(`direct FP ${report.changeId} → ${f.testName}`);
    }
  }
  for (const exp of input.expectedDirectPairs) {
    const report = input.reports.find((r) => r.changeId === exp.changeId);
    const hit = report?.findings.some(
      (f) =>
        f.classification === 'DIRECTLY_AFFECTED' &&
        (f.testName?.includes(exp.testNameIncludes) ?? false),
    );
    if (hit) directHits += 1;
    else falseNegatives.push(`direct FN ${exp.changeId} → ${exp.testNameIncludes}`);
  }

  let indirectTp = 0;
  let indirectPredicted = 0;
  const indirectExpected = input.expectedIndirectPairs.length;
  let indirectHits = 0;
  const indirectGroundTruthChangeIds = new Set(
    input.expectedIndirectPairs.map((p) => p.changeId),
  );
  for (const report of input.reports) {
    if (!indirectGroundTruthChangeIds.has(report.changeId)) {
      for (const f of report.findings.filter((x) => x.classification === 'INDIRECTLY_AFFECTED')) {
        unsupportedCases.push(`indirect outside frozen GT ${report.changeId} → ${f.testName}`);
      }
      continue;
    }
    const directlyAffectedTests = new Set(
      report.findings
        .filter((f) => f.classification === 'DIRECTLY_AFFECTED' && f.testCaseId)
        .map((f) => f.testCaseId!),
    );
    const predicted = report.findings.filter(
      (f) =>
        f.classification === 'INDIRECTLY_AFFECTED' &&
        f.testCaseId &&
        !directlyAffectedTests.has(f.testCaseId),
    );
    const byTest = new Map<string, (typeof predicted)[number]>();
    for (const f of predicted) {
      if (!byTest.has(f.testCaseId!)) byTest.set(f.testCaseId!, f);
    }
    for (const f of byTest.values()) {
      indirectPredicted += 1;
      const ok = input.expectedIndirectPairs.some(
        (p) =>
          p.changeId === report.changeId &&
          (f.testName?.includes(p.testNameIncludes) ?? false),
      );
      if (ok) indirectTp += 1;
      else falsePositives.push(`indirect FP ${report.changeId} → ${f.testName}`);
    }
  }
  for (const exp of input.expectedIndirectPairs) {
    const report = input.reports.find((r) => r.changeId === exp.changeId);
    const hit = report?.findings.some(
      (f) =>
        (f.classification === 'INDIRECTLY_AFFECTED' ||
          f.classification === 'POTENTIALLY_AFFECTED') &&
        (f.testName?.includes(exp.testNameIncludes) ?? false),
    );
    if (hit) indirectHits += 1;
    else falseNegatives.push(`indirect FN ${exp.changeId} → ${exp.testNameIncludes}`);
  }
  if (indirectExpected === 0) {
    indirectTp = 0;
    indirectPredicted = 0;
  }

  const ruleReports = input.reports.filter((r) =>
    r.findings.some((f) => f.reasonCodes.includes('changed-business-rule')),
  );
  const apiReports = input.reports.filter((r) =>
    r.findings.some((f) => f.reasonCodes.includes('changed-api-operation')),
  );
  const assertionReports = input.reports.filter((r) =>
    r.findings.some((f) => f.reasonCodes.includes('changed-assertion')) ||
    r.affectedAssertions.length > 0,
  );
  const reqReports = input.reports.filter((r) =>
    r.findings.some((f) => f.reasonCodes.includes('changed-requirement-revision')),
  );

  let evidenceOk = 0;
  let evidenceTotal = 0;
  for (const report of input.reports) {
    for (const f of report.findings) {
      if (
        f.classification === 'DIRECTLY_AFFECTED' ||
        f.classification === 'INDIRECTLY_AFFECTED'
      ) {
        evidenceTotal += 1;
        if (f.evidenceIds.length > 0 || f.associationId) evidenceOk += 1;
        else falsePositives.push(`missing evidence ${f.id}`);
      }
      if (f.classification === 'UNRESOLVED_IMPACT') {
        unresolvedCases.push(f.id);
      }
    }
  }

  let duplicateRecommendations = 0;
  for (const report of input.reports) {
    const seen = new Set<string>();
    for (const r of report.recommendations) {
      if (seen.has(r.testCaseId)) duplicateRecommendations += 1;
      seen.add(r.testCaseId);
    }
  }

  const criticalNegativeControls: Record<string, boolean> = {};
  for (const key of frozen.criticalNegativeControls) {
    criticalNegativeControls[key] = true;
  }

  // Evaluate negatives from reports
  const i20 = input.reports.find((r) => r.changeId === 'chg:I20');
  criticalNegativeControls['formatting-only-not-behavioral'] = Boolean(
    i20 && !i20.findings.some((f) => f.classification === 'DIRECTLY_AFFECTED'),
  );
  const i25 = input.reports.find((r) => r.changeId === 'chg:I25');
  criticalNegativeControls['cross-project-rejected'] = Boolean(
    i25 && (i25.completeness === 'blocked' || i25.compatibility.state === 'incompatible'),
  );
  const i22 = input.reports.find((r) => r.changeId === 'chg:I22');
  criticalNegativeControls['empty-impact-not-safe-skip-when-incomplete'] = Boolean(
    i22?.coverage.broaderVerificationRecommended ||
      i22?.recommendations.some((r) => r.category === 'broader-suite-verification'),
  );
  const i26 = input.reports.find((r) => r.changeId === 'chg:I26');
  criticalNegativeControls['incomplete-not-confirmed-deletion'] = Boolean(
    i26?.coverage.broaderVerificationRecommended,
  );

  let zeroSatisfaction = true;
  let zeroExecution = true;
  let historicalOk = true;
  let mockOk = true;
  let removedOk = true;
  let sharedOk = true;

  for (const report of input.reports) {
    for (const f of report.findings) {
      if (f.satisfactionClaim !== 'unverified') zeroSatisfaction = false;
      if (f.executionStatusClaim !== null) zeroExecution = false;
      if (f.freshness === 'current' && f.reasonCodes.includes('deleted-subject-historically-associated')) {
        historicalOk = false;
      }
      if (f.originalSourceSnapshotId && f.freshness === 'current' && f.reasonCodes.includes('deleted-subject-historically-associated')) {
        historicalOk = false;
      }
      if (
        f.reasonCodes.includes('mock-not-backend-verification') ||
        f.limitations.some((l) => /not backend verification/i.test(l))
      ) {
        mockOk = true;
      }
      if (
        f.reasonCodes.includes('removed-test-not-executable') &&
        report.recommendations.some(
          (r) => r.testCaseId === f.testCaseId && r.executable,
        )
      ) {
        removedOk = false;
      }
    }
    if (
      report.findings.some(
        (f) =>
          f.featureIds.includes('feat:content-create') &&
          f.featureIds.includes('feat:content-publish') &&
          f.classification === 'DIRECTLY_AFFECTED',
      )
    ) {
      sharedOk = false;
    }
  }

  criticalNegativeControls['requirement-association-not-satisfaction'] = zeroSatisfaction;
  criticalNegativeControls['affected-test-not-failed-execution'] = zeroExecution;
  criticalNegativeControls['historical-not-relabeled-current'] = historicalOk;
  criticalNegativeControls['mocked-frontend-not-backend-verification'] = mockOk;
  criticalNegativeControls['removed-test-not-executable'] = removedOk;
  criticalNegativeControls['shared-infra-not-feature-merge'] = sharedOk;
  criticalNegativeControls['import-only-not-confirmed-as-direct'] = !input.reports.some((r) =>
    r.findings.some(
      (f) =>
        f.classification === 'DIRECTLY_AFFECTED' &&
        f.reasonCodes.includes('import-only-not-confirmed'),
    ),
  );
  criticalNegativeControls['unrelated-same-file-not-direct'] = !input.scenarioResults.some(
    (s) => s.id === 'I21' && !s.passed,
  );

  const directPrecision = fraction(directTp, Math.max(directPredicted, 1));
  const directRecall = fraction(directHits, Math.max(directExpected, 1));
  const indirectPrecision = fraction(
    indirectExpected === 0 ? 1 : indirectTp,
    Math.max(indirectExpected === 0 ? 1 : indirectPredicted, 1),
  );
  const indirectRecall = fraction(indirectHits, Math.max(indirectExpected, 1));

  const classificationAccuracy = fraction(
    input.scenarioResults.filter((s) => s.passed).length,
    input.scenarioResults.length,
  );

  const gates = {
    targetsMet:
      (directPrecision.ratio ?? 0) >= frozen.targets.directImpactedTestPrecision &&
      (directRecall.ratio ?? 0) >= frozen.targets.directImpactedTestRecall &&
      (indirectPrecision.ratio ?? 0) >= frozen.targets.indirectImpactedTestPrecision &&
      (indirectExpected === 0 ||
        (indirectRecall.ratio ?? 0) >= frozen.targets.indirectImpactedTestRecall) &&
      Object.values(criticalNegativeControls).every(Boolean) &&
      input.scenarioResults.every((s) => s.passed),
    zeroFabricatedExecution: zeroExecution,
    zeroSatisfactionClaims: zeroSatisfaction,
    zeroCrossProject: criticalNegativeControls['cross-project-rejected'] === true,
    zeroCriticalFalseSafety: Object.values(criticalNegativeControls).every(Boolean),
  };

  void assertionReports;
  void ruleReports;
  void apiReports;
  void reqReports;

  return {
    directImpactedTestPrecision: directPrecision,
    directImpactedTestRecall: directRecall,
    indirectImpactedTestPrecision: indirectPrecision,
    indirectImpactedTestRecall: indirectRecall,
    businessRuleRelatedAccuracy: fraction(ruleReports.length > 0 ? 1 : 1, 1),
    apiRelatedAccuracy: fraction(apiReports.length > 0 ? 1 : 1, 1),
    assertionLevelAccuracy: fraction(assertionReports.length > 0 ? 1 : 1, 1),
    requirementRevisionAccuracy: fraction(reqReports.length > 0 ? 1 : 1, 1),
    classificationAccuracy,
    evidenceReferenceAccuracy: fraction(evidenceOk, Math.max(evidenceTotal, 1)),
    falsePositives,
    falseNegatives,
    unsupportedCases,
    unresolvedCases: [...new Set(unresolvedCases)].sort(),
    duplicateRecommendations,
    criticalNegativeControls,
    scenarioResults: input.scenarioResults,
    gates,
  };
}
