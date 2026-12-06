import { describe, expect, it } from 'vitest';
import { FROZEN_IMPACT_EXPECTATIONS } from './frozen-impact-expectations.js';
import { analyzeTestImpact } from './impact.js';
import {
  evaluateImpactResults,
  evaluateImpactScenario,
  type ImpactScenarioResult,
} from './impact-evaluation.js';
import {
  projectBroaderVerificationRecommendations,
  projectImpactReasonsForTest,
  projectImpactSummary,
  projectImpactedTests,
  projectImpactedTestsByBusinessRule,
  projectUnresolvedImpactPaths,
} from './impact-projections.js';
import type { TestImpactChangeInput, TestImpactReport, TestImpactRequest } from './impact-types.js';
import { TEST_IMPACT_SCHEMA_VERSION } from './impact-types.js';
import { associateTestsToIntelligence } from './traceability.js';
import {
  TRACEABILITY_PROJECT_ID,
  TRACEABILITY_SOURCE_SNAPSHOT_ID,
  buildAnalyzerDerivedTraceabilityInput,
} from './traceability-fixture.js';
import type { TestIntelligenceSnapshot } from './types.js';

function baseRequest(
  snapshot: TestIntelligenceSnapshot,
  change: TestImpactChangeInput,
  overrides?: Partial<TestImpactRequest>,
): TestImpactRequest {
  return {
    schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
    projectId: TRACEABILITY_PROJECT_ID,
    baselineSourceSnapshotId: TRACEABILITY_SOURCE_SNAPSHOT_ID,
    currentSourceSnapshotId: TRACEABILITY_SOURCE_SNAPSHOT_ID,
    change,
    testIntelligence: snapshot,
    ...overrides,
  };
}

describe('F10.4 test impact analysis', () => {
  const input = buildAnalyzerDerivedTraceabilityInput();
  const associated = associateTestsToIntelligence(input);
  const snapshot = associated.snapshot;
  const graph = input.graph;
  const catalog = input.sourceCatalog;

  const reports: TestImpactReport[] = [];
  const scenarioResults: ImpactScenarioResult[] = [];

  function runScenario(
    id: keyof typeof FROZEN_IMPACT_EXPECTATIONS.scenarios,
    changeOverrides?: Partial<TestImpactChangeInput>,
    requestOverrides?: Partial<TestImpactRequest>,
  ): TestImpactReport {
    const scenario = FROZEN_IMPACT_EXPECTATIONS.scenarios[id];
    const change = {
      ...scenario.change,
      ...changeOverrides,
    } as TestImpactChangeInput;

    let request = baseRequest(snapshot, change, {
      traceabilityGraph: graph,
      sourceCatalog: catalog,
      ...requestOverrides,
    });

    if ('crossProject' in scenario && scenario.crossProject) {
      request = {
        ...request,
        projectId: 'other-project',
      };
    }
    if ('staleBaseline' in scenario && scenario.staleBaseline) {
      request = {
        ...request,
        baselineTestIntelligence: {
          ...snapshot,
          identity: {
            ...snapshot.identity,
            sourceSnapshotId: 'snap:stale-baseline',
          },
        },
        baselineSourceSnapshotId: TRACEABILITY_SOURCE_SNAPSHOT_ID,
      };
    }

    const report = analyzeTestImpact(request);
    reports.push(report);

    const result = evaluateImpactScenario({
      id: scenario.id,
      title: scenario.title,
      report,
      snapshot,
      expectDirectTestNameIncludes:
        'expectDirectTestNameIncludes' in scenario
          ? [...scenario.expectDirectTestNameIncludes]
          : undefined,
      expectDirectOrPotentialTestNameIncludes:
        'expectDirectOrPotentialTestNameIncludes' in scenario
          ? [...scenario.expectDirectOrPotentialTestNameIncludes]
          : undefined,
      forbidDirectTestNameIncludes:
        'forbidDirectTestNameIncludes' in scenario
          ? [...scenario.forbidDirectTestNameIncludes]
          : undefined,
      expectClassification:
        'expectClassification' in scenario ? scenario.expectClassification : undefined,
      expectClassificationAny:
        'expectClassificationAny' in scenario
          ? [...scenario.expectClassificationAny]
          : undefined,
      expectBroaderVerification:
        'expectBroaderVerification' in scenario
          ? scenario.expectBroaderVerification
          : undefined,
      expectBlocked: 'expectBlocked' in scenario ? scenario.expectBlocked : undefined,
      expectNotExecutable:
        'expectNotExecutable' in scenario ? scenario.expectNotExecutable : undefined,
      forbidDirectBehavioral:
        'forbidDirectBehavioral' in scenario ? scenario.forbidDirectBehavioral : undefined,
      forbidSatisfactionClaim:
        'forbidSatisfactionClaim' in scenario ? scenario.forbidSatisfactionClaim : undefined,
      mockNotBackendVerification:
        'mockNotBackendVerification' in scenario
          ? scenario.mockNotBackendVerification
          : undefined,
    });
    scenarioResults.push(result);
    return report;
  }

  it('preserves historical provenance with originalSourceSnapshotId', () => {
    const historical = snapshot.associations.filter((a) => a.freshness === 'historical');
    expect(historical.length).toBeGreaterThan(0);
    for (const a of historical) {
      expect(a.sourceSnapshotId).toBe(TRACEABILITY_SOURCE_SNAPSHOT_ID);
      expect(a.originalSourceSnapshotId).toBe('snap:historical-old');
      // Evidence ids are not rewritten to a different evidence identity
      expect(a.evidenceIds.length).toBeGreaterThan(0);
      for (const eid of a.evidenceIds) {
        const ev = snapshot.evidence.find((e) => e.id === eid);
        expect(ev).toBeDefined();
        // Evidence may be current test evidence attached to a historical association;
        // it must not be silently claimed as a different evidence id.
        expect(ev!.id).toBe(eid);
      }
    }
  });

  it('runs frozen scenarios I01–I26 and meets synthetic targets', () => {
    runScenario('I01');
    runScenario('I02');
    runScenario('I03');
    runScenario('I04');
    runScenario('I05');
    runScenario('I06');
    runScenario('I07');
    runScenario('I08');
    runScenario('I09');
    runScenario('I10');
    runScenario('I11');
    runScenario('I12');
    runScenario('I13');

    const sampleAssertion = snapshot.assertions[0]!;
    runScenario('I14', { changedAssertionIds: [sampleAssertion.id] });

    runScenario('I15');
    runScenario('I16');
    runScenario('I17');
    runScenario('I18');

    const removable = snapshot.testCases.find((t) => t.name.includes('unassigned')) ?? snapshot.testCases[0]!;
    runScenario('I19', { removedTestCaseIds: [removable.id] });

    runScenario('I20');
    runScenario('I21');
    runScenario('I22');
    runScenario('I23');
    runScenario('I24');
    runScenario('I25');
    runScenario('I26');

    const failed = scenarioResults.filter((s) => !s.passed);
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);

    const evaluation = evaluateImpactResults({
      snapshot,
      scenarioResults,
      reports,
      expectedDirectPairs: [
        { changeId: 'chg:I01', testNameIncludes: 'accepts titles' },
        { changeId: 'chg:I01', testNameIncludes: 'rejects short titles' },
        { changeId: 'chg:I01', testNameIncludes: 'checks length' },
        { changeId: 'chg:I02', testNameIncludes: 'disables publish' },
        { changeId: 'chg:I03', testNameIncludes: 'allows publish only for Draft' },
        { changeId: 'chg:I05', testNameIncludes: 'accepts titles' },
        { changeId: 'chg:I05', testNameIncludes: 'rejects short titles' },
        { changeId: 'chg:I05', testNameIncludes: 'checks length' },
        { changeId: 'chg:I17', testNameIncludes: 'accepts titles' },
        { changeId: 'chg:I17', testNameIncludes: 'rejects short titles' },
        { changeId: 'chg:I17', testNameIncludes: 'checks length' },
      ],
      expectedIndirectPairs: [
        {
          changeId: 'chg:I03',
          testNameIncludes: 'disables publish',
        },
      ],
    });

    expect(evaluation.gates.zeroFabricatedExecution).toBe(true);
    expect(evaluation.gates.zeroSatisfactionClaims).toBe(true);
    expect(evaluation.gates.zeroCrossProject).toBe(true);
    expect(evaluation.duplicateRecommendations).toBe(0);
    expect(evaluation.directImpactedTestPrecision.ratio ?? 0).toBeGreaterThanOrEqual(0.95);
    expect(evaluation.directImpactedTestRecall.ratio ?? 0).toBeGreaterThanOrEqual(0.9);
    expect(evaluation.indirectImpactedTestPrecision.ratio ?? 0).toBeGreaterThanOrEqual(0.9);
    expect(evaluation.indirectImpactedTestRecall.ratio ?? 0).toBeGreaterThanOrEqual(0.85);
    expect(Object.values(evaluation.criticalNegativeControls).every(Boolean)).toBe(true);
    expect(evaluation.gates.targetsMet).toBe(true);

    // Persist-friendly shape for the iteration JSON (asserted here for stability)
    expect(evaluation.scenarioResults).toHaveLength(26);
  });

  it('exposes bounded projections', () => {
    const report = analyzeTestImpact(
      baseRequest(
        snapshot,
        {
          changeId: 'chg:proj',
          changedCanonicalSymbols: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
        },
        { traceabilityGraph: graph, sourceCatalog: catalog },
      ),
    );
    const summary = projectImpactSummary(report);
    expect(summary.findingCount).toBeGreaterThan(0);
    const tests = projectImpactedTests(report, { limit: 2 });
    expect(tests.items.length).toBeLessThanOrEqual(2);
    expect(tests.totalCount).toBeGreaterThanOrEqual(tests.items.length);
    const sample = report.recommendations.find((r) => r.executable);
    if (sample) {
      const reasons = projectImpactReasonsForTest(report, sample.testCaseId, { limit: 5 });
      expect(reasons.totalCount).toBeGreaterThanOrEqual(0);
    }
    const byRule = projectImpactedTestsByBusinessRule(report, 'rule:title-min-length');
    expect(byRule.totalCount).toBeGreaterThanOrEqual(0);
    expect(projectUnresolvedImpactPaths(report).totalCount).toBeGreaterThanOrEqual(0);
    expect(projectBroaderVerificationRecommendations(report).items).toEqual([]);
  });

  it('never fabricates execution or satisfaction claims', () => {
    const report = analyzeTestImpact(
      baseRequest(
        snapshot,
        {
          changeId: 'chg:safety',
          changedCanonicalSymbols: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
          changedRequirementRevisions: [
            { requirementId: 'req:only-draft-may-publish', revision: 2 },
          ],
        },
        { traceabilityGraph: graph, sourceCatalog: catalog },
      ),
    );
    expect(report.findings.every((f) => f.satisfactionClaim === 'unverified')).toBe(true);
    expect(report.findings.every((f) => f.executionStatusClaim === null)).toBe(true);
    expect(report.note).toMatch(/safe to skip/i);
  });

  it('recommends broader verification when incomplete and does not treat empty as safe', () => {
    const report = analyzeTestImpact(
      baseRequest(snapshot, {
        changeId: 'chg:incomplete-empty',
        incompleteCurrentAnalysis: true,
      }),
    );
    expect(report.coverage.broaderVerificationRecommended).toBe(true);
    expect(report.completeness).toBe('incomplete');
    expect(
      report.recommendations.some((r) => r.category === 'broader-suite-verification'),
    ).toBe(true);
  });

  it('does not recommend removed tests as executable', () => {
    const test = snapshot.testCases[0]!;
    const report = analyzeTestImpact(
      baseRequest(snapshot, {
        changeId: 'chg:removed',
        removedTestCaseIds: [test.id],
        changedCanonicalSymbols: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
      }),
    );
    const rec = report.recommendations.find((r) => r.testCaseId === test.id);
    if (rec) expect(rec.executable).toBe(false);
    expect(
      report.findings.some((f) => f.reasonCodes.includes('removed-test-not-executable')),
    ).toBe(true);
  });

  it('reuses analyzeChangeImpact via traceability graph adapter for indirect paths', () => {
    const report = analyzeTestImpact(
      baseRequest(
        snapshot,
        {
          changeId: 'chg:auth-indirect',
          changedCanonicalSymbols: ['fn:api/Shared/AuthService.cs:AuthService'],
        },
        { traceabilityGraph: graph, sourceCatalog: catalog },
      ),
    );
    // AuthService is shared infrastructure — must not silently become confirmed direct feature impact
    expect(
      report.findings.every(
        (f) =>
          f.classification !== 'DIRECTLY_AFFECTED' ||
          f.limitations.some((l) => /shared/i.test(l)) ||
          f.subjectCanonicalId?.includes('AuthService'),
      ),
    ).toBe(true);
  });
});
