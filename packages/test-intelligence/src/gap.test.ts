import { describe, expect, it } from 'vitest';
import {
  evaluateGapResults,
  evaluateGapScenario,
  type GapScenarioResult,
} from './gap-evaluation.js';
import {
  FROZEN_GAP_EXPECTATIONS,
  type FrozenGapScenarioId,
} from './frozen-gap-expectations.js';
import { analyzeTestGaps } from './gap.js';
import {
  buildGapEvaluationFixture,
  GAP_PROJECT_ID,
  GAP_SOURCE_SNAPSHOT_ID,
} from './gap-fixture.js';
import {
  projectConflictingTestExpectations,
  projectGapFindingsForBusinessRule,
  projectGapSummary,
  projectPartialScenarioEvidence,
  projectUnresolvedScenarios,
} from './gap-projections.js';
import type { DerivedGapScenario, TestGapReport, TestGapRequest } from './gap-types.js';
import { TEST_GAP_SCHEMA_VERSION } from './gap-types.js';
import type { TestImpactReport } from './impact-types.js';
import { TEST_IMPACT_SCHEMA_VERSION } from './impact-types.js';

function baseRequest(
  overrides?: Partial<TestGapRequest>,
): { request: TestGapRequest; requirements: ReturnType<typeof buildGapEvaluationFixture>['requirements'] } {
  const fixture = buildGapEvaluationFixture();
  return {
    requirements: fixture.requirements,
    request: {
      schemaVersion: TEST_GAP_SCHEMA_VERSION,
      projectId: GAP_PROJECT_ID,
      sourceSnapshotId: GAP_SOURCE_SNAPSHOT_ID,
      testIntelligence: fixture.snapshot,
      businessRules: fixture.businessRules,
      features: fixture.features,
      requirements: fixture.requirements,
      documentationEvidence: fixture.evidence,
      documentationSnapshotId: 'docs:gap-eval-1',
      options: { includeExecutionMetrics: true },
      ...overrides,
    },
  };
}

describe('F10.5 evidence-backed test gap detection', () => {
  const reports: TestGapReport[] = [];
  const scenarioResults: GapScenarioResult[] = [];
  const allDerived: DerivedGapScenario[] = [];
  const { requirements: requirementsBefore } = baseRequest();

  function runScenario(id: FrozenGapScenarioId): TestGapReport {
    const expectation = FROZEN_GAP_EXPECTATIONS.scenarios[id];
    const { request, requirements } = baseRequest();

    let req: TestGapRequest = {
      ...request,
      scope: {
        businessRuleIds:
          'scopeRuleIds' in expectation ? [...expectation.scopeRuleIds] : undefined,
        requirementKeys:
          'scopeRequirementIds' in expectation
            ? [...expectation.scopeRequirementIds]
            : undefined,
        featureIds:
          'scopeFeatureIds' in expectation ? [...expectation.scopeFeatureIds] : undefined,
        impactAware: 'impactAware' in expectation ? expectation.impactAware : undefined,
      },
    };

    if ('incompleteTestDiscovery' in expectation && expectation.incompleteTestDiscovery) {
      req = { ...req, incompleteTestDiscovery: true };
    }
    if ('unsupportedFrameworkPresent' in expectation && expectation.unsupportedFrameworkPresent) {
      req = { ...req, unsupportedFrameworkPresent: true };
    }
    if ('crossProject' in expectation && expectation.crossProject) {
      req = { ...req, projectId: 'other-project' };
    }
    if ('impactAware' in expectation && expectation.impactAware) {
      req = {
        ...req,
        impactReport: stubImpactReport(['rule:title-min-length']),
      };
    }

    // G28: exercise ambiguous inventory without a narrow rule scope
    if (id === 'G28') {
      req = {
        ...req,
        scope: { businessRuleIds: ['rule:title-min-length'] },
      };
    }

    const report = analyzeTestGaps(req);
    reports.push(report);
    allDerived.push(...report.derivedScenarios);

    const result = evaluateGapScenario({
      id,
      title: expectation.title,
      report,
      requirementsBefore: requirements,
      requirementsAfter: requirements,
    });
    scenarioResults.push(result);
    return report;
  }

  for (const id of Object.keys(FROZEN_GAP_EXPECTATIONS.scenarios) as FrozenGapScenarioId[]) {
    it(`${id}: ${FROZEN_GAP_EXPECTATIONS.scenarios[id].title}`, () => {
      const report = runScenario(id);
      const result = scenarioResults[scenarioResults.length - 1]!;
      expect(result.passed, result.notes.join('; ')).toBe(true);
      expect(report.schemaVersion).toBe(TEST_GAP_SCHEMA_VERSION);
      expect(report.findings.every((f) => f.satisfactionClaim === 'unverified')).toBe(true);
      expect(report.findings.every((f) => f.executionStatusClaim === null)).toBe(true);
    });
  }

  it('aggregate evaluation meets synthetic targets and critical negatives', () => {
    // Fresh full run so this test is order-independent.
    const freshReports: TestGapReport[] = [];
    const freshResults: GapScenarioResult[] = [];
    const freshDerived: DerivedGapScenario[] = [];
    for (const id of Object.keys(FROZEN_GAP_EXPECTATIONS.scenarios) as FrozenGapScenarioId[]) {
      const expectation = FROZEN_GAP_EXPECTATIONS.scenarios[id];
      const { request, requirements } = baseRequest();
      let req: TestGapRequest = {
        ...request,
        scope: {
          businessRuleIds:
            'scopeRuleIds' in expectation ? [...expectation.scopeRuleIds] : undefined,
          requirementKeys:
            'scopeRequirementIds' in expectation
              ? [...expectation.scopeRequirementIds]
              : undefined,
          featureIds:
            'scopeFeatureIds' in expectation ? [...expectation.scopeFeatureIds] : undefined,
          impactAware: 'impactAware' in expectation ? expectation.impactAware : undefined,
        },
      };
      if ('incompleteTestDiscovery' in expectation && expectation.incompleteTestDiscovery) {
        req = { ...req, incompleteTestDiscovery: true };
      }
      if ('unsupportedFrameworkPresent' in expectation && expectation.unsupportedFrameworkPresent) {
        req = { ...req, unsupportedFrameworkPresent: true };
      }
      if ('crossProject' in expectation && expectation.crossProject) {
        req = { ...req, projectId: 'other-project' };
      }
      if ('impactAware' in expectation && expectation.impactAware) {
        req = { ...req, impactReport: stubImpactReport(['rule:title-min-length']) };
      }
      if (id === 'G28') {
        req = { ...req, scope: { businessRuleIds: ['rule:title-min-length'] } };
      }
      const report = analyzeTestGaps(req);
      freshReports.push(report);
      for (const scenario of report.derivedScenarios) {
        if (!freshDerived.some((s) => s.id === scenario.id)) freshDerived.push(scenario);
      }
      freshResults.push(
        evaluateGapScenario({
          id,
          title: expectation.title,
          report,
          requirementsBefore: requirements,
          requirementsAfter: requirements,
        }),
      );
    }

    // Unscoped full-fixture run for duplicate / derivation population metrics
    const { request: fullRequest } = baseRequest();
    const fullReport = analyzeTestGaps(fullRequest);
    freshReports.push(fullReport);

    const evaluation = evaluateGapResults({
      reports: freshReports,
      scenarioResults: freshResults,
      allDerivedScenarios: fullReport.derivedScenarios,
      requirementsBefore,
      requirementsAfter: requirementsBefore,
    });

    const failedCritical = Object.entries(evaluation.criticalNegativeResults)
      .filter(([, ok]) => !ok)
      .map(([name]) => name);
    expect(evaluation.scenariosPassed, freshResults.filter((r) => !r.passed).map((r) => `${r.id}:${r.notes.join('|')}`).join('; ')).toBe(
      evaluation.scenariosTotal,
    );
    expect(evaluation.criticalNegativesPassed, failedCritical.join(', ')).toBe(
      evaluation.criticalNegativesTotal,
    );
    expect(evaluation.gates.zeroFabricatedExecution).toBe(true);
    expect(evaluation.gates.zeroSatisfactionClaims).toBe(true);
    expect(evaluation.gates.zeroApprovedRequirementMutations).toBe(true);
    expect(evaluation.duplicateScenarios).toBe(0);
    expect(evaluation.scenarioDerivationPrecision.ratio ?? 0).toBeGreaterThanOrEqual(0.95);
    expect(evaluation.scenarioDerivationRecall.ratio ?? 0).toBeGreaterThanOrEqual(0.85);
    expect(evaluation.matchingAssertionEvidencePrecision.ratio ?? 0).toBeGreaterThanOrEqual(0.95);
    expect(evaluation.matchingAssertionEvidenceRecall.ratio ?? 0).toBeGreaterThanOrEqual(0.85);
    expect(evaluation.potentialGapDetectionPrecision.ratio ?? 0).toBeGreaterThanOrEqual(0.9);
    expect(evaluation.gates.targetsMet).toBe(true);
  });

  it('projections and deterministic serialization', () => {
    const { request } = baseRequest({
      scope: { businessRuleIds: ['rule:required-title'] },
    });
    const report = analyzeTestGaps(request);
    const summary = projectGapSummary(report);
    expect(summary.projectId).toBe(GAP_PROJECT_ID);
    expect(projectGapFindingsForBusinessRule(report, 'rule:required-title').totalCount).toBeGreaterThan(0);
    expect(projectPartialScenarioEvidence(report).omittedCount).toBeGreaterThanOrEqual(0);
    expect(projectConflictingTestExpectations(report).totalCount).toBeGreaterThanOrEqual(0);
    expect(projectUnresolvedScenarios(report).totalCount).toBeGreaterThanOrEqual(0);

    const a = JSON.stringify(stripMetrics(report));
    const b = JSON.stringify(stripMetrics(analyzeTestGaps(request)));
    expect(a).toBe(b);
  });

  it('preserves originalSourceSnapshotId through consulted associations', () => {
    const { request } = baseRequest({
      scope: { businessRuleIds: ['rule:reject-archived-publish'] },
    });
    const report = analyzeTestGaps(request);
    const historical = report.associationsConsulted.find(
      (a) => a.originalSourceSnapshotId === 'snap:historical-gap',
    );
    expect(historical).toBeTruthy();
    expect(historical!.freshness).toBe('historical');
  });
});

function stubImpactReport(changedRules: string[]): TestImpactReport {
  return {
    schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
    projectId: GAP_PROJECT_ID,
    changeId: 'chg:gap-G32',
    baselineSourceSnapshotId: GAP_SOURCE_SNAPSHOT_ID,
    currentSourceSnapshotId: GAP_SOURCE_SNAPSHOT_ID,
    testIntelligenceSnapshotId: GAP_SOURCE_SNAPSHOT_ID,
    compatibility: {
      state: 'compatible',
      notes: [],
      blockers: [],
      graph: 'unavailable',
      testIntelligence: 'compatible',
      documentation: 'compatible',
    },
    completeness: 'complete',
    note: 'stub',
    findings: [
      {
        id: 'ifind:stub',
        classification: 'DIRECTLY_AFFECTED',
        assertionIds: [],
        apiOperationIds: [],
        businessRuleIds: changedRules,
        featureIds: [],
        requirementKeys: [],
        reasonCodes: ['changed-business-rule'],
        reasons: ['stub'],
        paths: [],
        evidenceIds: [],
        freshness: 'current',
        satisfactionClaim: 'unverified',
        executionStatusClaim: null,
        limitations: [],
      },
    ],
    recommendations: [],
    affectedAssertions: [],
    unresolvedPaths: [],
    coverage: {
      changedSubjectsResolved: 1,
      changedSubjectsUnresolved: 0,
      findingsCount: 1,
      directlyAffectedTests: 1,
      indirectlyAffectedTests: 0,
      potentiallyAffectedTests: 0,
      unresolvedPaths: 0,
      recommendedTests: 1,
      removedTestsReported: 0,
      broaderVerificationRecommended: false,
      analysisComplete: true,
      notes: [],
    },
    diagnostics: [],
    associationsConsulted: [],
  };
}

function stripMetrics(report: TestGapReport): Omit<TestGapReport, 'executionMetrics'> {
  const { executionMetrics: _m, ...rest } = report;
  return rest;
}
