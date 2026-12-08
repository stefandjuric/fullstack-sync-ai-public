import { createHash } from 'node:crypto';
import { assessTestPlanCompatibility } from './plan-compatibility.js';
import { mergeTestPlanPolicy } from './plan-policy.js';
import type {
  BusinessCriticalityLevel,
  EvidenceConfidenceLevel,
  GenerationHandoff,
  PlanFreshness,
  ScenarioOriginKind,
  TechnicalImpactLevel,
  TestLevelRecommendation,
  TestPlan,
  TestPlanAction,
  TestPlanCoverage,
  TestPlanDependency,
  TestPlanDiagnostic,
  TestPlanExecutionMetrics,
  TestPlanItem,
  TestPlanPolicy,
  TestPlanPriority,
  TestPlanRequest,
  TestPlanSummary,
  TestReuseRecommendation,
  TestRiskAssessment,
  TestRiskFactor,
} from './plan-types.js';
import {
  TEST_PLAN_ACTIONS,
  TEST_PLAN_PRIORITIES,
  TEST_PLAN_SCHEMA_VERSION,
} from './plan-types.js';
import type { TestGapFinding, DerivedGapScenario, TestGapReport } from './gap-types.js';
import type { TestImpactReport, TestSelectionRecommendation } from './impact-types.js';
import type {
  TestAssertionRecord,
  TestCaseRecord,
  TestLevel,
  TestRiskDimension,
} from './types.js';

export const TEST_PLAN_NOTE =
  'Risk-based test planning produces prioritized recommendations from impact and gap evidence. Plans are not authorization to modify or execute tests. Generation-ready items are handoffs for future controlled generation (F10.7) and do not generate code. Unknown risk and insufficient evidence remain explicit. Requirement satisfaction remains unverified.';

interface CandidateDraft {
  readonly key: string;
  readonly action: TestPlanAction;
  readonly title: string;
  readonly rationale: string;
  readonly scenarioIds: readonly string[];
  readonly gapFindingIds: readonly string[];
  readonly impactFindingIds: readonly string[];
  readonly relatedBusinessRuleIds: readonly string[];
  readonly relatedRequirementIds: readonly string[];
  readonly relatedRequirementRevision?: number;
  readonly relatedFeatureIds: readonly string[];
  readonly relatedApiOperations: readonly string[];
  readonly existingTestCaseIds: readonly string[];
  readonly existingAssertionIds: readonly string[];
  readonly evidenceIds: readonly string[];
  readonly freshness: PlanFreshness;
  readonly originalSourceSnapshotIds: readonly string[];
  readonly limitations: readonly string[];
  readonly intendedBehavior: string;
  readonly layerHint?: string;
  readonly scenarioOrigin: ScenarioOriginKind;
  readonly characterizationOnly: boolean;
  readonly humanReviewRequired: boolean;
  readonly preconditions: readonly string[];
  readonly forcePriority?: TestPlanPriority;
  readonly planningHints?: readonly string[];
}

/**
 * Deterministic evidence-backed risk-based test planning.
 * Reuses F10.4 impact and F10.5 gap reports. Does not generate/execute tests or mutate requirements.
 */
export function planTests(request: TestPlanRequest): TestPlan {
  const t0 = now();
  const compatibility = assessTestPlanCompatibility(request);
  const policy = mergeTestPlanPolicy(request.policy);

  if (compatibility.state === 'incompatible') {
    return blockedPlan(request, policy, compatibility, [
      {
        id: 'diag:incompatible',
        severity: 'error',
        code: 'INCOMPATIBLE_SNAPSHOTS',
        message: compatibility.blockers.join('; ') || 'Incompatible planning inputs',
      },
    ]);
  }

  const snap = request.testIntelligence;
  const testsById = new Map(snap.testCases.map((t) => [t.id, t]));
  const assertionsById = new Map(snap.assertions.map((a) => [a.id, a]));
  const removedIds = new Set(
    request.impactReport?.recommendations
      .filter((r) => r.category === 'removed-test' || !r.executable)
      .filter((r) => r.reasonCodes.includes('removed-test-not-executable'))
      .map((r) => r.testCaseId) ?? [],
  );
  // Also collect removed from impact change / findings
  for (const f of request.impactReport?.findings ?? []) {
    if (f.reasonCodes.includes('removed-test-not-executable') && f.testCaseId) {
      removedIds.add(f.testCaseId);
    }
  }

  const scenariosById = new Map(request.gapReport.derivedScenarios.map((s) => [s.id, s]));
  const maxCandidates = request.options?.maxCandidateActions ?? policy.maxCandidateActions ?? 500;

  const tCand = now();
  let candidates = buildCandidates(request, testsById, assertionsById, removedIds, scenariosById);
  candidates = applyScope(candidates, request);
  const candidateConstructionMs = now() - tCand;
  const naiveOneNewTestPerGapCount = request.gapReport.findings.filter((f) =>
    f.classification === 'POTENTIAL_TEST_GAP' ||
    f.classification === 'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE',
  ).length;

  if (candidates.length > maxCandidates) {
    candidates = candidates.slice(0, maxCandidates);
  }

  const tRisk = now();
  const withRisk = candidates.map((c) => ({
    candidate: c,
    risk: assessRisk(c, request, policy, testsById),
  }));
  const riskAssessmentMs = now() - tRisk;

  const tLevel = now();
  const withLevel = withRisk.map((row) => ({
    ...row,
    testLevel: selectTestLevel(row.candidate, row.risk, policy, testsById),
  }));
  const testLevelSelectionMs = now() - tLevel;

  const tReuse = now();
  const withReuse = withLevel.map((row) => ({
    ...row,
    reuse: assessReuse(row.candidate, testsById, assertionsById, removedIds),
  }));
  const reuseAssessmentMs = now() - tReuse;

  const tDedup = now();
  const deduped = deduplicate(withReuse);
  const deduplicationMs = now() - tDedup;

  const tPrio = now();
  const prioritized = deduped.map((row) => {
    const priority = assignPriority(row.candidate, row.risk, policy);
    return { ...row, priority, priorityRationale: priorityRationale(priority, row.risk, row.candidate) };
  });
  prioritized.sort(comparePlanRows);
  const prioritizationMs = now() - tPrio;

  const itemsDraft = prioritized.map((row) =>
    toPlanItem(row.candidate, row.risk, row.testLevel, row.reuse, row.priority, row.priorityRationale, policy, testsById),
  );

  const { items, dependencies, diagnostics: depDiagnostics } = attachDependencies(itemsDraft);

  const maxItems = request.options?.maxPlanItems ?? policy.maxPlanItems ?? 200;
  const { retained, deferred, omitted, criticalExceedsBudget } = applyBudget(
    items,
    maxItems,
    request.options?.includeDeferred !== false,
  );

  const diagnostics: TestPlanDiagnostic[] = [
    ...depDiagnostics,
    ...compatibility.notes.map((n, i) => ({
      id: `diag:compat-${i}`,
      severity: 'info' as const,
      code: 'COMPATIBILITY_NOTE',
      message: n,
    })),
  ];
  if (criticalExceedsBudget) {
    diagnostics.push({
      id: 'diag:budget-critical',
      severity: 'error',
      code: 'CRITICAL_ITEMS_EXCEED_BUDGET',
      message:
        'Critical (P0/P1) planning actions exceed the returned plan budget; returned plan is incomplete.',
    });
  }

  const coverage = buildCoverage(retained, deferred, omitted, criticalExceedsBudget, candidates.length);
  const completeness =
    compatibility.state === 'incomplete' || request.incompleteTestDiscovery
      ? 'incomplete'
      : criticalExceedsBudget || omitted.length > 0 || coverage.analysisComplete === false
        ? 'partial'
        : 'complete';

  const summary = buildSummary(request, policy, coverage, completeness, retained);
  const tAsm = now();
  const plan: TestPlan = {
    schemaVersion: TEST_PLAN_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: snap.identity.sourceSnapshotId,
    documentationSnapshotId: request.documentationSnapshotId,
    gapReportIdentity: {
      projectId: request.gapReport.projectId,
      sourceSnapshotId: request.gapReport.sourceSnapshotId,
      testIntelligenceSnapshotId: request.gapReport.testIntelligenceSnapshotId,
    },
    impactReportIdentity: request.impactReport
      ? {
          projectId: request.impactReport.projectId,
          changeId: request.impactReport.changeId,
          currentSourceSnapshotId: request.impactReport.currentSourceSnapshotId,
        }
      : undefined,
    policy,
    compatibility,
    completeness,
    note: TEST_PLAN_NOTE,
    items: retained,
    deferredItems: deferred,
    omittedItems: omitted,
    dependencies: dependencies.filter(
      (d) => retained.some((i) => i.id === d.fromItemId) && retained.some((i) => i.id === d.toItemId),
    ),
    diagnostics,
    coverage,
    summary,
    confidence: completeness === 'complete' ? 'medium' : 'low',
  };

  const reportAssemblyMs = now() - tAsm;
  if (request.options?.includeExecutionMetrics) {
    const serializedReportBytes = Buffer.byteLength(JSON.stringify(stableClone(plan)), 'utf8');
    const metrics: TestPlanExecutionMetrics = {
      candidateConstructionMs,
      riskAssessmentMs,
      testLevelSelectionMs,
      reuseAssessmentMs,
      deduplicationMs,
      prioritizationMs,
      reportAssemblyMs,
      totalPlanningMs: now() - t0,
      candidateActionCount: candidates.length,
      finalPlanItemCount: retained.length,
      existingTestReuseCount:
        retained.filter((i) =>
          i.action === 'RUN_EXISTING' ||
          i.action === 'EXTEND_EXISTING' ||
          i.action === 'ADD_PARAMETER_CASE',
        ).length,
      proposedNewTestCount: retained.filter((i) => i.action === 'CREATE_NEW_TEST').length,
      investigationAndReviewCount: retained.filter(
        (i) =>
          i.action === 'INVESTIGATE' ||
          i.action === 'REVIEW_EXPECTATION' ||
          i.action === 'BROADER_VERIFICATION',
      ).length,
      serializedReportBytes,
      naiveOneNewTestPerGapCount,
    };
    return { ...plan, executionMetrics: metrics };
  }
  return plan;
}

function buildCandidates(
  request: TestPlanRequest,
  testsById: Map<string, TestCaseRecord>,
  assertionsById: Map<string, TestAssertionRecord>,
  removedIds: Set<string>,
  scenariosById: Map<string, DerivedGapScenario>,
): CandidateDraft[] {
  const out: CandidateDraft[] = [];
  const seen = new Set<string>();

  const push = (c: CandidateDraft) => {
    if (seen.has(c.key)) return;
    seen.add(c.key);
    out.push(c);
  };

  if (request.impactReport) {
    for (const rec of request.impactReport.recommendations) {
      for (const c of fromImpactRecommendation(rec, request.impactReport, testsById, removedIds)) {
        push(c);
      }
    }
    for (const finding of request.impactReport.findings) {
      if (finding.reasonCodes.includes('broader-verification-recommended') ||
          finding.reasonCodes.includes('global-config-or-dependency-change') ||
          finding.reasonCodes.includes('incomplete-analysis')) {
        push({
          key: `broader:${finding.id}`,
          action: 'BROADER_VERIFICATION',
          title: `Broader verification for ${finding.id}`,
          rationale:
            'Impact analysis recommends broader verification due to shared/global/incomplete dependency evidence. Absence of other findings is not a safe-to-skip guarantee.',
          scenarioIds: [],
          gapFindingIds: [],
          impactFindingIds: [finding.id],
          relatedBusinessRuleIds: finding.businessRuleIds,
          relatedRequirementIds: finding.requirementKeys,
          relatedFeatureIds: finding.featureIds,
          relatedApiOperations: finding.apiOperationIds,
          existingTestCaseIds: finding.testCaseId ? [finding.testCaseId] : [],
          existingAssertionIds: finding.assertionIds,
          evidenceIds: finding.evidenceIds,
          freshness: finding.freshness,
          originalSourceSnapshotIds: finding.originalSourceSnapshotId
            ? [finding.originalSourceSnapshotId]
            : [],
          limitations: finding.limitations,
          intendedBehavior: 'Broader regression verification after broad or incomplete change impact',
          scenarioOrigin: 'impact-driven-execution',
          characterizationOnly: false,
          humanReviewRequired: true,
          preconditions: ['Human selects an appropriate verification scope; no suite command is invented.'],
        });
      }
    }
  }

  for (const finding of request.gapReport.findings) {
    for (const c of fromGapFinding(
      finding,
      request.gapReport,
      testsById,
      assertionsById,
      removedIds,
      scenariosById,
      request,
    )) {
      push(c);
    }
  }

  return out;
}

function fromImpactRecommendation(
  rec: TestSelectionRecommendation,
  impact: TestImpactReport,
  testsById: Map<string, TestCaseRecord>,
  removedIds: Set<string>,
): CandidateDraft[] {
  if (rec.category === 'removed-test' || removedIds.has(rec.testCaseId)) {
    return [
      {
        key: `removed-review:${rec.testCaseId}`,
        action: 'INVESTIGATE',
        title: `Removed test not executable: ${rec.testName ?? rec.testCaseId}`,
        rationale:
          'Impact marks this test as removed. Do not recommend execution. Investigate replacements if coverage is still required.',
        scenarioIds: [],
        gapFindingIds: [],
        impactFindingIds: rec.findingIds,
        relatedBusinessRuleIds: [],
        relatedRequirementIds: [],
        relatedFeatureIds: [],
        relatedApiOperations: [],
        existingTestCaseIds: [rec.testCaseId],
        existingAssertionIds: [],
        evidenceIds: [],
        freshness: 'unknown',
        originalSourceSnapshotIds: [],
        limitations: rec.limitations,
        intendedBehavior: 'Do not execute removed tests',
        scenarioOrigin: 'impact-driven-execution',
        characterizationOnly: false,
        humanReviewRequired: true,
        preconditions: [],
        planningHints: ['removed-test'],
      },
    ];
  }

  if (rec.category === 'broader-suite-verification') {
    return [
      {
        key: `broader-rec:${rec.testCaseId}:${rec.findingIds.join(',')}`,
        action: 'BROADER_VERIFICATION',
        title: `Broader verification related to ${rec.testName ?? rec.testCaseId}`,
        rationale: rec.reasons.join('; ') || 'Broader verification recommended by impact analysis.',
        scenarioIds: [],
        gapFindingIds: [],
        impactFindingIds: rec.findingIds,
        relatedBusinessRuleIds: [],
        relatedRequirementIds: [],
        relatedFeatureIds: [],
        relatedApiOperations: [],
        existingTestCaseIds: [rec.testCaseId],
        existingAssertionIds: [],
        evidenceIds: [],
        freshness: 'current',
        originalSourceSnapshotIds: [],
        limitations: rec.limitations,
        intendedBehavior: 'Broader verification',
        scenarioOrigin: 'impact-driven-execution',
        characterizationOnly: false,
        humanReviewRequired: true,
        preconditions: [],
      },
    ];
  }

  if (
    rec.category === 'recommended-direct' ||
    rec.category === 'recommended-indirect' ||
    rec.category === 'changed-test-declaration' ||
    rec.category === 'potential-review'
  ) {
    const test = testsById.get(rec.testCaseId);
    if (!test) {
      return [
        {
          key: `missing-test:${rec.testCaseId}`,
          action: 'INVESTIGATE',
          title: `Impact references missing test ${rec.testCaseId}`,
          rationale: 'Impact recommendation points to a test id absent from the current inventory.',
          scenarioIds: [],
          gapFindingIds: [],
          impactFindingIds: rec.findingIds,
          relatedBusinessRuleIds: [],
          relatedRequirementIds: [],
          relatedFeatureIds: [],
          relatedApiOperations: [],
          existingTestCaseIds: [rec.testCaseId],
          existingAssertionIds: [],
          evidenceIds: [],
          freshness: 'unknown',
          originalSourceSnapshotIds: [],
          limitations: ['Test identity not found in current Test Intelligence snapshot'],
          intendedBehavior: 'Resolve missing test identity before execution',
          scenarioOrigin: 'impact-driven-execution',
          characterizationOnly: false,
          humanReviewRequired: true,
          preconditions: [],
        },
      ];
    }

    const modifiers = test.staticModifiers;
    if (modifiers?.skipped || modifiers?.todo) {
      return [
        {
          key: `review-skip:${test.id}`,
          action: 'REVIEW_EXPECTATION',
          title: `Review skipped/todo test before execution: ${test.name}`,
          rationale:
            'Test is statically skipped or marked todo. Review intent before recommending execution. Do not silently change modifiers.',
          scenarioIds: [],
          gapFindingIds: [],
          impactFindingIds: rec.findingIds,
          relatedBusinessRuleIds: [],
          relatedRequirementIds: [],
          relatedFeatureIds: [],
          relatedApiOperations: [],
          existingTestCaseIds: [test.id],
          existingAssertionIds: test.assertionIds,
          evidenceIds: test.evidenceIds,
          freshness: 'current',
          originalSourceSnapshotIds: [],
          limitations: test.analysisLimitations ?? [],
          intendedBehavior: 'Clarify whether skipped/todo test should be re-enabled for this change',
          scenarioOrigin: 'impact-driven-execution',
          characterizationOnly: false,
          humanReviewRequired: true,
          preconditions: ['Human reviews skip/todo modifiers'],
          planningHints: ['skipped-or-todo'],
        },
      ];
    }

    if (rec.category === 'potential-review') {
      return [
        {
          key: `investigate-impact:${test.id}:${rec.category}`,
          action: 'INVESTIGATE',
          title: `Investigate potential impact for ${test.name}`,
          rationale: rec.reasons.join('; ') || 'Impact is potential and needs review before confident execution planning.',
          scenarioIds: [],
          gapFindingIds: [],
          impactFindingIds: rec.findingIds,
          relatedBusinessRuleIds: [],
          relatedRequirementIds: [],
          relatedFeatureIds: [],
          relatedApiOperations: [],
          existingTestCaseIds: [test.id],
          existingAssertionIds: test.assertionIds,
          evidenceIds: test.evidenceIds,
          freshness: impact.findings.find((f) => rec.findingIds.includes(f.id))?.freshness ?? 'unknown',
          originalSourceSnapshotIds: [],
          limitations: rec.limitations,
          intendedBehavior: 'Confirm relevance of potentially impacted test',
          scenarioOrigin: 'impact-driven-execution',
          characterizationOnly: false,
          humanReviewRequired: true,
          preconditions: [],
        },
      ];
    }

    return [
      {
        key: `run:${test.id}`,
        action: 'RUN_EXISTING',
        title: `Run existing test: ${test.name}`,
        rationale:
          rec.reasons.join('; ') ||
          'Impact analysis identifies a current existing test relevant to the change.',
        scenarioIds: [],
        gapFindingIds: [],
        impactFindingIds: rec.findingIds,
        relatedBusinessRuleIds: [],
        relatedRequirementIds: [],
        relatedFeatureIds: [],
        relatedApiOperations: [],
        existingTestCaseIds: [test.id],
        existingAssertionIds: test.assertionIds,
        evidenceIds: test.evidenceIds,
        freshness: 'current',
        originalSourceSnapshotIds: [],
        limitations: rec.limitations,
        intendedBehavior: `Execute existing test ${test.name} related to changed subjects`,
        scenarioOrigin: 'impact-driven-execution',
        characterizationOnly: false,
        humanReviewRequired: false,
        preconditions: ['Test identity remains valid and not removed'],
        planningHints: ['impact-run'],
      },
    ];
  }

  return [];
}

function fromGapFinding(
  finding: TestGapFinding,
  gap: TestGapReport,
  testsById: Map<string, TestCaseRecord>,
  assertionsById: Map<string, TestAssertionRecord>,
  removedIds: Set<string>,
  scenariosById: Map<string, DerivedGapScenario>,
  request: TestPlanRequest,
): CandidateDraft[] {
  const scenario = scenariosById.get(finding.scenarioId);
  const baseRelated = {
    relatedBusinessRuleIds: finding.relatedBusinessRuleIds,
    relatedRequirementIds: finding.relatedRequirementIds,
    relatedRequirementRevision: finding.relatedRequirementRevision,
    relatedFeatureIds: finding.relatedFeatureIds,
    relatedApiOperations: finding.relatedApiOperations,
    evidenceIds: finding.evidenceIds,
    freshness: finding.freshness as PlanFreshness,
    originalSourceSnapshotIds: finding.originalSourceSnapshotIds,
    limitations: finding.limitations,
    gapFindingIds: [finding.id],
    impactFindingIds: [] as string[],
    scenarioIds: [finding.scenarioId],
  };

  const origin = mapScenarioOrigin(finding, scenario);
  const characterizationOnly = finding.scenarioAuthority === 'observed-implementation';
  const intended =
    scenario?.title ??
    `Scenario ${finding.scenarioId} (${finding.classification})`;

  if (finding.classification === 'CONFLICTING_TEST_EXPECTATION') {
    return [
      {
        key: `review-conflict:${finding.scenarioId}`,
        action: 'REVIEW_EXPECTATION',
        title: `Review conflicting expectation: ${intended}`,
        rationale:
          'Gap analysis detected conflicting expectations. Do not auto-choose a side, weaken assertions, mutate approved requirements, or mark generation-ready.',
        ...baseRelated,
        existingTestCaseIds: finding.candidateTestCaseIds,
        existingAssertionIds: finding.relevantAssertionIds,
        intendedBehavior: intended,
        layerHint: finding.layer,
        scenarioOrigin: origin,
        characterizationOnly: false,
        humanReviewRequired: true,
        preconditions: ['Human resolves which expectation is authoritative'],
        planningHints: ['conflict'],
        forcePriority: 'P1',
      },
    ];
  }

  if (
    finding.classification === 'UNRESOLVED_SCENARIO' ||
    finding.classification === 'UNSUPPORTED_SEMANTIC_COMPARISON' ||
    finding.classification === 'AMBIGUOUS_ASSOCIATION'
  ) {
    return [
      {
        key: `investigate:${finding.scenarioId}:${finding.classification}`,
        action: 'INVESTIGATE',
        title: `Investigate unresolved evidence: ${intended}`,
        rationale:
          finding.reasons.join('; ') ||
          'Planning cannot proceed reliably without resolving unsupported/ambiguous/unresolved scenario semantics.',
        ...baseRelated,
        existingTestCaseIds: finding.candidateTestCaseIds,
        existingAssertionIds: finding.relevantAssertionIds,
        intendedBehavior: intended,
        layerHint: finding.layer,
        scenarioOrigin: origin,
        characterizationOnly,
        humanReviewRequired: true,
        preconditions: ['Gather missing semantic evidence before generation'],
        planningHints: ['unresolved'],
      },
    ];
  }

  if (finding.classification === 'STALE_EVIDENCE') {
    return [
      {
        key: `stale:${finding.scenarioId}`,
        action: 'INVESTIGATE',
        title: `Resolve stale evidence: ${intended}`,
        rationale:
          'Historical/stale test evidence must not be relabeled as current. Resolve freshness before using as a current execution or generation target.',
        ...baseRelated,
        existingTestCaseIds: finding.candidateTestCaseIds,
        existingAssertionIds: finding.relevantAssertionIds,
        intendedBehavior: intended,
        layerHint: finding.layer,
        scenarioOrigin: origin,
        characterizationOnly,
        humanReviewRequired: true,
        preconditions: ['Refresh or re-associate evidence against current snapshot'],
        planningHints: ['stale'],
      },
    ];
  }

  if (finding.classification === 'INSUFFICIENT_TEST_DISCOVERY') {
    return [
      {
        key: `discovery:${finding.scenarioId}`,
        action: request.incompleteTestDiscovery ? 'BROADER_VERIFICATION' : 'INVESTIGATE',
        title: `Incomplete discovery for: ${intended}`,
        rationale:
          'Incomplete test discovery must not be treated as confirmed missing tests or safe omission. Broader verification or investigation is required.',
        ...baseRelated,
        existingTestCaseIds: finding.candidateTestCaseIds,
        existingAssertionIds: finding.relevantAssertionIds,
        intendedBehavior: intended,
        layerHint: finding.layer,
        scenarioOrigin: origin,
        characterizationOnly,
        humanReviewRequired: true,
        preconditions: ['Improve discovery completeness or manually confirm inventory'],
        planningHints: ['incomplete-discovery'],
      },
    ];
  }

  if (
    finding.classification === 'MATCHING_STATIC_ASSERTION_EVIDENCE' ||
    finding.classification === 'STRUCTURAL_TEST_ASSOCIATION_ONLY'
  ) {
    // Matching evidence does not by itself create CREATE_NEW_TEST.
    // If impact already recommended RUN, that candidate is separate.
    if (finding.classification === 'STRUCTURAL_TEST_ASSOCIATION_ONLY') {
      return [
        {
          key: `structural:${finding.scenarioId}`,
          action: 'INVESTIGATE',
          title: `Structural association only: ${intended}`,
          rationale:
            'Structural test association is not complete verification evidence. Investigate whether assertions adequately cover the scenario before creating or extending tests.',
          ...baseRelated,
          existingTestCaseIds: finding.candidateTestCaseIds,
          existingAssertionIds: finding.relevantAssertionIds,
          intendedBehavior: intended,
          layerHint: finding.layer,
          scenarioOrigin: origin,
          characterizationOnly,
          humanReviewRequired: true,
          preconditions: [],
          planningHints: ['structural-only'],
        },
      ];
    }
    return [];
  }

  if (finding.classification === 'PARTIAL_SCENARIO_EVIDENCE') {
    const extendable = finding.candidateTestCaseIds.find(
      (id) => !removedIds.has(id) && testsById.has(id),
    );
    if (extendable) {
      const test = testsById.get(extendable)!;
      const missing = finding.missingEvidenceDimensions;
      const canParam =
        test.parameterized?.isParameterized === true &&
        !test.parameterized.unresolvedReason &&
        missing.includes('parameter-row');

      if (canParam) {
        return [
          {
            key: `param:${finding.scenarioId}:${extendable}`,
            action: 'ADD_PARAMETER_CASE',
            title: `Add parameterized case for: ${intended}`,
            rationale:
              'A compatible parameterized declaration exists with known static parameter structure, and the scenario fits existing test semantics.',
            ...baseRelated,
            existingTestCaseIds: [extendable],
            existingAssertionIds: finding.relevantAssertionIds,
            intendedBehavior: intended,
            layerHint: finding.layer,
            scenarioOrigin: origin,
            characterizationOnly,
            humanReviewRequired: characterizationOnly,
            preconditions: ['Parameter values supported by source or approved criteria'],
            planningHints: ['parameter-case'],
          },
        ];
      }

      if (test.parameterized?.unresolvedReason) {
        return [
          {
            key: `param-dynamic:${finding.scenarioId}:${extendable}`,
            action: 'INVESTIGATE',
            title: `Investigate dynamic parameters: ${test.name}`,
            rationale:
              'Parameterized declaration exists but dynamic parameter rows are unresolved. Do not treat dynamic parameter data as known.',
            ...baseRelated,
            existingTestCaseIds: [extendable],
            existingAssertionIds: finding.relevantAssertionIds,
            intendedBehavior: intended,
            layerHint: finding.layer,
            scenarioOrigin: origin,
            characterizationOnly,
            humanReviewRequired: true,
            preconditions: ['Resolve dynamic parameter provider semantics'],
            planningHints: ['dynamic-parameters'],
          },
        ];
      }

      return [
        {
          key: `extend:${finding.scenarioId}:${extendable}`,
          action: 'EXTEND_EXISTING',
          title: `Extend existing test: ${test.name}`,
          rationale:
            `Partial scenario evidence on the same subject suggests extending ${test.name} with missing dimensions: ${missing.join(', ') || 'unspecified'}. Do not rewrite existing assertions to match a disputed implementation.`,
          ...baseRelated,
          existingTestCaseIds: [extendable],
          existingAssertionIds: finding.relevantAssertionIds.filter(
            (id) => assertionsById.get(id)?.testCaseId === extendable,
          ),
          intendedBehavior: intended,
          layerHint: finding.layer,
          scenarioOrigin: origin,
          characterizationOnly,
          humanReviewRequired: characterizationOnly || finding.scenarioAuthority === 'approved-expectation',
          preconditions: ['Preserve existing test intent; add compatible assertions only'],
          planningHints: ['extend'],
        },
      ];
    }
  }

  if (
    finding.classification === 'POTENTIAL_TEST_GAP' ||
    finding.classification === 'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE' ||
    finding.classification === 'PARTIAL_SCENARIO_EVIDENCE'
  ) {
    // Natural-language-only / unresolved expected outcome → investigate/review
    if (
      finding.scenarioOrigin === 'approved-natural-language-requirement' ||
      scenario?.derivationMethod === 'natural-language-requirement-unresolved' ||
      scenario?.derivationConfidence === 'unresolved' ||
      scenario?.derivationMethod === 'unsupported-semantics'
    ) {
      return [
        {
          key: `nl-review:${finding.scenarioId}`,
          action: 'REVIEW_EXPECTATION',
          title: `Review natural-language requirement: ${intended}`,
          rationale:
            'Natural-language-only requirements require human interpretation before generation-ready planning.',
          ...baseRelated,
          existingTestCaseIds: finding.candidateTestCaseIds,
          existingAssertionIds: finding.relevantAssertionIds,
          intendedBehavior: intended,
          layerHint: finding.layer,
          scenarioOrigin: 'inferred-proposal-requiring-review',
          characterizationOnly: false,
          humanReviewRequired: true,
          preconditions: ['Human interprets NL requirement into structured acceptance'],
          planningHints: ['nl-requirement'],
          forcePriority: 'P1',
        },
      ];
    }

    const paramCandidate = finding.candidateTestCaseIds
      .map((id) => testsById.get(id))
      .find(
        (t) =>
          t &&
          !removedIds.has(t.id) &&
          t.parameterized?.isParameterized &&
          !t.parameterized.unresolvedReason,
      );
    if (paramCandidate && finding.missingEvidenceDimensions.includes('parameter-row')) {
      return [
        {
          key: `param-gap:${finding.scenarioId}:${paramCandidate.id}`,
          action: 'ADD_PARAMETER_CASE',
          title: `Add parameterized case for: ${intended}`,
          rationale:
            'Compatible parameterized declaration with known static structure can absorb this missing case.',
          ...baseRelated,
          existingTestCaseIds: [paramCandidate.id],
          existingAssertionIds: finding.relevantAssertionIds,
          intendedBehavior: intended,
          layerHint: finding.layer,
          scenarioOrigin: origin,
          characterizationOnly,
          humanReviewRequired: characterizationOnly,
          preconditions: ['Expected outcome compatible with existing assertion logic'],
          planningHints: ['parameter-case'],
        },
      ];
    }

    const dynamicParam = finding.candidateTestCaseIds
      .map((id) => testsById.get(id))
      .find((t) => t?.parameterized?.unresolvedReason);
    if (dynamicParam) {
      return [
        {
          key: `param-dyn-gap:${finding.scenarioId}:${dynamicParam.id}`,
          action: 'INVESTIGATE',
          title: `Investigate dynamic parameter source: ${dynamicParam.name}`,
          rationale: 'Dynamic parameter source cannot be safely extended without resolved semantics.',
          ...baseRelated,
          existingTestCaseIds: [dynamicParam.id],
          existingAssertionIds: finding.relevantAssertionIds,
          intendedBehavior: intended,
          layerHint: finding.layer,
          scenarioOrigin: origin,
          characterizationOnly,
          humanReviewRequired: true,
          preconditions: ['Resolve dynamic parameter provider'],
          planningHints: ['dynamic-parameters'],
        },
      ];
    }

    // Insufficient expected behavior → investigate, not create
    if (!scenario?.expectedOrObservedOutcome && !scenario?.rejectedOutcome) {
      return [
        {
          key: `investigate-outcome:${finding.scenarioId}`,
          action: 'INVESTIGATE',
          title: `Investigate missing expected outcome: ${intended}`,
          rationale:
            'Scenario lacks a sufficiently specified expected outcome for generation-ready new-test planning.',
          ...baseRelated,
          existingTestCaseIds: finding.candidateTestCaseIds,
          existingAssertionIds: finding.relevantAssertionIds,
          intendedBehavior: intended,
          layerHint: finding.layer,
          scenarioOrigin: origin,
          characterizationOnly,
          humanReviewRequired: true,
          preconditions: ['Specify expected outcome'],
          planningHints: ['missing-outcome'],
        },
      ];
    }

    // Meaningful new-test recommendation when reuse inadequate
    const wellSpecified = Boolean(scenario) && finding.scenarioAuthority !== undefined;

    if (wellSpecified) {
      return [
        {
          key: `create:${finding.scenarioId}`,
          action: 'CREATE_NEW_TEST',
          title: `Create new test for: ${intended}`,
          rationale:
            'Meaningful scenario with explicit authority/provenance has missing or insufficient assertion evidence, and existing-test reuse is not adequate.',
          ...baseRelated,
          existingTestCaseIds: [],
          existingAssertionIds: [],
          intendedBehavior: intended,
          layerHint: finding.layer,
          scenarioOrigin: origin,
          characterizationOnly,
          humanReviewRequired:
            characterizationOnly ||
            origin === 'inferred-proposal-requiring-review' ||
            origin === 'implementation-characterization',
          preconditions: characterizationOnly
            ? ['Label as implementation characterization; not an approved expectation']
            : ['Expected behavior sufficiently specified'],
          planningHints: ['create-new'],
        },
      ];
    }

    return [
      {
        key: `investigate-gap:${finding.scenarioId}`,
        action: 'INVESTIGATE',
        title: `Investigate potential gap: ${intended}`,
        rationale: 'Potential gap lacks sufficient specification for a generation-ready new test.',
        ...baseRelated,
        existingTestCaseIds: finding.candidateTestCaseIds,
        existingAssertionIds: finding.relevantAssertionIds,
        intendedBehavior: intended,
        layerHint: finding.layer,
        scenarioOrigin: origin,
        characterizationOnly,
        humanReviewRequired: true,
        preconditions: [],
        planningHints: ['underspecified-gap'],
      },
    ];
  }

  return [];
}

function mapScenarioOrigin(
  finding: TestGapFinding,
  scenario: DerivedGapScenario | undefined,
): ScenarioOriginKind {
  if (finding.scenarioOrigin === 'approved-structured-acceptance') {
    return 'approved-requirement-verification';
  }
  if (finding.scenarioOrigin === 'approved-natural-language-requirement') {
    return 'inferred-proposal-requiring-review';
  }
  if (finding.scenarioOrigin === 'api-contract') return 'api-contract-verification';
  if (finding.scenarioOrigin === 'human-authored-test-scenario') {
    return 'human-authored-test-scenario';
  }
  if (finding.scenarioAuthority === 'observed-implementation') {
    return 'implementation-characterization';
  }
  if (scenario?.authority === 'derived-non-normative') {
    return 'inferred-proposal-requiring-review';
  }
  return 'inferred-proposal-requiring-review';
}

function assessRisk(
  candidate: CandidateDraft,
  request: TestPlanRequest,
  policy: TestPlanPolicy,
  testsById: Map<string, TestCaseRecord>,
): TestRiskAssessment {
  const factors: TestRiskFactor[] = [];
  const limitations: string[] = [];

  const criticalByPolicy =
    candidate.relatedRequirementIds.some((id) => policy.criticalRequirementIds.includes(id)) ||
    candidate.relatedFeatureIds.some((id) => policy.criticalFeatureIds.includes(id)) ||
    candidate.relatedBusinessRuleIds.some((id) => policy.criticalBusinessRuleIds.includes(id));

  let businessCriticality: BusinessCriticalityLevel = 'unknown';
  let unknownBusinessCriticality = true;

  if (criticalByPolicy) {
    businessCriticality = 'critical';
    unknownBusinessCriticality = false;
    factors.push({
      dimension: 'other',
      level: 'critical',
      rationale: 'Caller-defined planning policy marks related requirement/feature/rule as critical.',
      evidenceIds: [],
      policyProvenance: policy.policyId,
      inventedFromKeyword: false,
    });
  } else {
    // Evidence-backed dimensions from related gap layers / rules — never keyword-only financial.
    const dims = inferRiskDimensions(candidate);
    for (const dim of dims) {
      factors.push({
        dimension: dim,
        level: 'present',
        rationale: `Scenario/finding evidence references risk dimension ${dim}.`,
        evidenceIds: candidate.evidenceIds.slice(0, 3),
        inventedFromKeyword: false,
      });
    }
    if (dims.includes('authorization') || dims.includes('ownership')) {
      businessCriticality = 'high';
      unknownBusinessCriticality = false;
    } else if (dims.length > 0) {
      businessCriticality = 'normal';
      unknownBusinessCriticality = false;
    } else {
      limitations.push('Business criticality unknown — not inferred from keywords alone.');
    }
  }

  let technicalImpact: TechnicalImpactLevel = 'unknown';
  let changeExposure: TestRiskAssessment['changeExposure'] = 'unknown';
  if (candidate.impactFindingIds.length > 0 && request.impactReport) {
    const findings = request.impactReport.findings.filter((f) =>
      candidate.impactFindingIds.includes(f.id),
    );
    if (findings.some((f) => f.classification === 'DIRECTLY_AFFECTED')) {
      technicalImpact = 'direct';
      changeExposure = 'direct';
    } else if (findings.some((f) => f.classification === 'INDIRECTLY_AFFECTED')) {
      technicalImpact = 'indirect';
      changeExposure = 'indirect';
    } else if (findings.some((f) => f.classification === 'POTENTIALLY_AFFECTED')) {
      technicalImpact = 'potential';
      changeExposure = 'potential';
    } else if (findings.some((f) => f.classification === 'NO_IMPACT_IDENTIFIED')) {
      technicalImpact = 'none-identified';
      changeExposure = 'none-identified';
    }
  } else if (candidate.gapFindingIds.length > 0) {
    technicalImpact = 'potential';
    changeExposure = 'potential';
  }

  let existingAssertionEvidence: TestRiskAssessment['existingAssertionEvidence'] = 'unknown';
  if (candidate.planningHints?.includes('conflict')) existingAssertionEvidence = 'conflicting';
  else if (candidate.action === 'EXTEND_EXISTING') existingAssertionEvidence = 'partial';
  else if (candidate.action === 'RUN_EXISTING') existingAssertionEvidence = 'matching';
  else if (candidate.action === 'CREATE_NEW_TEST') existingAssertionEvidence = 'missing';
  else if (candidate.planningHints?.includes('structural-only')) {
    existingAssertionEvidence = 'structural-only';
  }

  let evidenceConfidence: EvidenceConfidenceLevel = 'medium';
  if (
    candidate.action === 'INVESTIGATE' ||
    candidate.freshness === 'stale' ||
    candidate.freshness === 'historical' ||
    candidate.planningHints?.includes('unresolved') ||
    candidate.planningHints?.includes('dynamic-parameters')
  ) {
    evidenceConfidence = 'insufficient';
  } else if (candidate.freshness === 'unknown' || candidate.humanReviewRequired) {
    evidenceConfidence = 'low';
  } else if (candidate.action === 'RUN_EXISTING' && candidate.existingTestCaseIds.every((id) => testsById.has(id))) {
    evidenceConfidence = 'high';
  }

  const analysisCompleteness =
    request.incompleteTestDiscovery || request.gapReport.completeness !== 'complete'
      ? 'incomplete'
      : request.gapReport.completeness;

  // Insufficient evidence ≠ low risk. Critical unknowns stay urgent.
  let planningUrgency: TestPlanPriority = 'P2';
  if (candidate.forcePriority) {
    planningUrgency = candidate.forcePriority;
  } else if (businessCriticality === 'critical' && evidenceConfidence === 'insufficient') {
    planningUrgency = 'P0';
  } else if (businessCriticality === 'critical') {
    planningUrgency = 'P0';
  } else if (businessCriticality === 'high' && (evidenceConfidence === 'insufficient' || existingAssertionEvidence === 'conflicting')) {
    planningUrgency = 'P0';
  } else if (businessCriticality === 'high' || technicalImpact === 'direct') {
    planningUrgency = 'P1';
  } else if (candidate.action === 'DEFER') {
    planningUrgency = 'P3';
  } else if (unknownBusinessCriticality && evidenceConfidence === 'insufficient') {
    planningUrgency = 'UNDETERMINED';
  }

  if (unknownBusinessCriticality) {
    factors.push({
      dimension: 'unknown',
      level: 'unknown',
      rationale: 'No caller policy or structured criticality evidence available.',
      evidenceIds: [],
      inventedFromKeyword: false,
    });
  }

  return {
    businessCriticality,
    technicalImpact,
    changeExposure,
    evidenceConfidence,
    analysisCompleteness,
    existingAssertionEvidence,
    planningUrgency,
    factors,
    unknownBusinessCriticality,
    limitations,
  };
}

function inferRiskDimensions(candidate: CandidateDraft): TestRiskDimension[] {
  const dims = new Set<TestRiskDimension>();
  const text = [
    candidate.intendedBehavior,
    candidate.layerHint ?? '',
    ...candidate.relatedBusinessRuleIds,
    ...candidate.limitations,
  ]
    .join(' ')
    .toLowerCase();

  // Evidence-oriented mapping from structured layer / explicit rule prefixes — not payment keywords.
  if (candidate.layerHint === 'persistence' || text.includes('persistence')) dims.add('persistence');
  if (candidate.layerHint === 'api-contract' || text.includes('api-contract')) dims.add('api-compatibility');
  if (text.includes('authorization') || text.includes(':admin') || text.includes('authz')) {
    dims.add('authorization');
  }
  if (text.includes('ownership') || text.includes('owner')) dims.add('ownership');
  if (text.includes('state') || text.includes('transition') || text.includes('draft')) {
    dims.add('state-transitions');
  }
  if (text.includes('workflow') || text.includes('e2e') || text.includes('cross-layer')) {
    dims.add('workflow-correctness');
  }
  if (candidate.layerHint === 'frontend' || text.includes('ui') || text.includes('render')) {
    dims.add('user-visible-behavior');
  }
  if (text.includes('error') || text.includes('reject')) dims.add('error-handling');
  if (text.includes('data-integrity') || text.includes('integrity')) dims.add('data-integrity');
  return [...dims];
}

function selectTestLevel(
  candidate: CandidateDraft,
  risk: TestRiskAssessment,
  policy: TestPlanPolicy,
  testsById: Map<string, TestCaseRecord>,
): TestLevelRecommendation {
  const hints = candidate.planningHints ?? [];
  const layer = candidate.layerHint;
  const text = `${candidate.intendedBehavior} ${candidate.rationale} ${candidate.limitations.join(' ')}`.toLowerCase();

  let selected: TestLevel;
  let minimum: TestLevel;
  let why: string;
  let whyLower: string | undefined;
  let higherRedundant: string | undefined;
  const inadequate: TestLevel[] = [];
  const acceptableHigher: TestLevel[] = [];
  const alternatives: TestLevel[] = ['UNKNOWN'];
  const boundary = candidate.intendedBehavior;

  const existingLevel = candidate.existingTestCaseIds
    .map((id) => testsById.get(id)?.proposedTestLevel)
    .find((l): l is TestLevel => Boolean(l));

  if (hints.includes('unresolved') || candidate.action === 'INVESTIGATE') {
    selected = 'UNKNOWN';
    minimum = 'UNKNOWN';
    why = 'Required behavior or verification boundary remains unresolved.';
  } else if (
    text.includes('pure calculation') ||
    text.includes('local validation') ||
    text.includes('authorization predicate') ||
    (layer === 'backend' && text.includes('predicate') && !text.includes('endpoint'))
  ) {
    selected = 'UNIT';
    minimum = 'UNIT';
    why = 'Behavior is locally testable without external enforcement or persistence boundaries.';
    whyLower = undefined;
    higherRedundant = 'Component/integration/E2E would be unnecessarily expensive for a pure local check.';
    inadequate.push();
    acceptableHigher.push('COMPONENT');
  } else if (
    layer === 'frontend' ||
    text.includes('react') ||
    text.includes('ui behavior') ||
    text.includes('rendering')
  ) {
    selected = 'COMPONENT';
    minimum = 'COMPONENT';
    why = 'React interaction/rendering requires a component-level verification boundary.';
    whyLower = 'Unit tests of helpers alone cannot verify rendering/interaction behavior.';
    higherRedundant = 'E2E is unnecessary when component tests adequately cover the UI behavior.';
    inadequate.push('UNIT');
    acceptableHigher.push('INTEGRATION');
  } else if (layer === 'api-contract' || text.includes('schema compatibility') || text.includes('request/response')) {
    selected = 'CONTRACT';
    minimum = 'CONTRACT';
    why = 'Request/response schema compatibility is best verified at the contract boundary.';
    whyLower = 'Pure unit checks of unrelated helpers do not verify API schema compatibility.';
    inadequate.push('UNIT');
    acceptableHigher.push('INTEGRATION');
  } else if (
    text.includes('endpoint authorization') ||
    text.includes('middleware enforcement') ||
    (layer === 'backend' && text.includes('enforcement'))
  ) {
    selected = 'INTEGRATION';
    minimum = 'INTEGRATION';
    why = 'Actual endpoint/middleware authorization enforcement requires an integration boundary.';
    whyLower = 'A unit-tested predicate alone does not prove endpoint enforcement.';
    inadequate.push('UNIT', 'COMPONENT');
    acceptableHigher.push('END_TO_END');
  } else if (
    layer === 'persistence' ||
    text.includes('database transaction') ||
    text.includes('real persistence')
  ) {
    selected = 'INTEGRATION';
    minimum = 'INTEGRATION';
    why = 'Real persistence/transaction behavior requires integration with the storage boundary.';
    whyLower = 'Unit tests and mock repository interactions do not verify real persistence.';
    inadequate.push('UNIT', 'COMPONENT');
    if (text.includes('mock')) {
      why =
        'Mock repository assertions are insufficient for real persistence; integration verification is required.';
    }
  } else if (
    text.includes('cross-layer workflow') ||
    text.includes('cross-system user workflow') ||
    (text.includes('e2e') && text.includes('required'))
  ) {
    selected = 'END_TO_END';
    minimum = 'END_TO_END';
    why = 'Cross-system user workflow cannot be adequately verified at a lower boundary alone.';
    whyLower = 'Lower-level tests miss the full workflow interaction.';
  } else if (
    text.includes('adequately verifiable without') ||
    text.includes('without additional e2e')
  ) {
    selected = existingLevel && existingLevel !== 'END_TO_END' ? existingLevel : 'INTEGRATION';
    minimum = selected;
    why = 'Cross-layer feature is adequately verifiable without additional E2E tests.';
    higherRedundant = 'Additional E2E would be redundant given lower-level evidence.';
    inadequate.push();
  } else if (layer === 'mock-interaction') {
    selected = existingLevel ?? 'UNIT';
    minimum = selected;
    why = 'Mock interaction can be verified at unit/component level but does not prove persistence.';
    inadequate.push();
    limitationsNote(candidate, 'Mock evidence is not persistence verification');
  } else if (existingLevel) {
    selected = existingLevel;
    minimum = existingLevel;
    why = `Reuse existing test's proposed level ${existingLevel}.`;
  } else if (layer === 'backend') {
    selected = 'UNIT';
    minimum = 'UNIT';
    why = 'Backend behavior without persistence/enforcement markers defaults to unit-level verification.';
    acceptableHigher.push('INTEGRATION');
  } else {
    selected = 'UNKNOWN';
    minimum = 'UNKNOWN';
    why = 'Evidence incomplete for confident level selection.';
    alternatives.push('UNIT', 'INTEGRATION');
  }

  // Prefer policy order when selected is allowed
  if (
    selected !== 'UNKNOWN' &&
    policy.preferredTestLevels.length > 0 &&
    !policy.preferredTestLevels.includes(selected) &&
    policy.preferredTestLevels.includes(minimum)
  ) {
    selected = minimum;
  }

  void risk;

  return {
    selectedLevel: selected,
    minimumAdequateLevel: minimum,
    acceptableHigherLevels: acceptableHigher,
    inadequateLevels: inadequate,
    intendedBehavior: candidate.intendedBehavior,
    requiredVerificationBoundary: boundary,
    whyAdequate: why,
    whyLowerInsufficient: whyLower,
    higherWouldBeRedundant: higherRedundant,
    frameworkEvidence: candidate.existingTestCaseIds
      .map((id) => testsById.get(id)?.framework)
      .filter(Boolean)
      .join(', ') || undefined,
    alternativeLevelsWhenIncomplete: selected === 'UNKNOWN' ? alternatives : [],
    evidenceIds: candidate.evidenceIds.slice(0, 8),
    limitations: candidate.limitations,
  };
}

function limitationsNote(candidate: CandidateDraft, note: string): void {
  // Helper kept for readability at call sites; limitations already carried on candidate.
  void candidate;
  void note;
}

function assessReuse(
  candidate: CandidateDraft,
  testsById: Map<string, TestCaseRecord>,
  assertionsById: Map<string, TestAssertionRecord>,
  removedIds: Set<string>,
): TestReuseRecommendation {
  if (candidate.planningHints?.includes('removed-test')) {
    return {
      reuseKind: 'removed-not-reusable',
      testCaseId: candidate.existingTestCaseIds[0],
      assertionIds: [],
      rationale: 'Removed tests must not be recommended for execution.',
      compatibleSetup: false,
      compatibleBoundary: false,
      compatibleScenarioContext: false,
      parameterizedDeclarationKnown: false,
      dynamicParametersUnresolved: false,
      staticModifiersRequireReview: false,
      limitations: candidate.limitations,
    };
  }

  const primaryId = candidate.existingTestCaseIds[0];
  const test = primaryId ? testsById.get(primaryId) : undefined;

  if (candidate.action === 'RUN_EXISTING' && test) {
    return {
      reuseKind: 'run-existing',
      testCaseId: test.id,
      assertionIds: candidate.existingAssertionIds,
      rationale: 'Current existing test is relevant and valid for execution recommendation.',
      compatibleSetup: true,
      compatibleBoundary: true,
      compatibleScenarioContext: true,
      parameterizedDeclarationKnown: Boolean(test.parameterized?.isParameterized),
      dynamicParametersUnresolved: Boolean(test.parameterized?.unresolvedReason),
      staticModifiersRequireReview: Boolean(test.staticModifiers?.skipped || test.staticModifiers?.todo),
      limitations: candidate.limitations,
    };
  }

  if (candidate.action === 'EXTEND_EXISTING' && test) {
    return {
      reuseKind: 'extend-existing',
      testCaseId: test.id,
      assertionIds: candidate.existingAssertionIds.filter((id) => assertionsById.has(id)),
      rationale: 'Existing test can reasonably verify an additional compatible scenario dimension.',
      compatibleSetup: true,
      compatibleBoundary: true,
      compatibleScenarioContext: true,
      parameterizedDeclarationKnown: Boolean(test.parameterized?.isParameterized),
      dynamicParametersUnresolved: Boolean(test.parameterized?.unresolvedReason),
      staticModifiersRequireReview: Boolean(test.staticModifiers?.skipped || test.staticModifiers?.todo),
      limitations: candidate.limitations,
    };
  }

  if (candidate.action === 'ADD_PARAMETER_CASE' && test) {
    return {
      reuseKind: 'add-parameter-case',
      testCaseId: test.id,
      assertionIds: candidate.existingAssertionIds,
      rationale: 'Compatible parameterized declaration with known static structure.',
      compatibleSetup: true,
      compatibleBoundary: true,
      compatibleScenarioContext: true,
      parameterizedDeclarationKnown: true,
      dynamicParametersUnresolved: false,
      staticModifiersRequireReview: false,
      limitations: candidate.limitations,
    };
  }

  if (candidate.action === 'REVIEW_EXPECTATION' || candidate.planningHints?.includes('skipped-or-todo')) {
    return {
      reuseKind: 'review-before-reuse',
      testCaseId: test?.id,
      assertionIds: candidate.existingAssertionIds,
      rationale: 'Human review required before reuse or execution.',
      compatibleSetup: 'unknown',
      compatibleBoundary: 'unknown',
      compatibleScenarioContext: 'unknown',
      parameterizedDeclarationKnown: Boolean(test?.parameterized?.isParameterized),
      dynamicParametersUnresolved: Boolean(test?.parameterized?.unresolvedReason),
      staticModifiersRequireReview: true,
      limitations: candidate.limitations,
    };
  }

  if (removedIds.has(primaryId ?? '')) {
    return {
      reuseKind: 'removed-not-reusable',
      testCaseId: primaryId,
      assertionIds: [],
      rationale: 'Test removed.',
      compatibleSetup: false,
      compatibleBoundary: false,
      compatibleScenarioContext: false,
      parameterizedDeclarationKnown: false,
      dynamicParametersUnresolved: false,
      staticModifiersRequireReview: false,
      limitations: [],
    };
  }

  return {
    reuseKind: 'no-adequate-reuse',
    assertionIds: [],
    rationale: 'No adequate existing-test reuse established.',
    compatibleSetup: 'unknown',
    compatibleBoundary: 'unknown',
    compatibleScenarioContext: 'unknown',
    parameterizedDeclarationKnown: false,
    dynamicParametersUnresolved: false,
    staticModifiersRequireReview: false,
    limitations: candidate.limitations,
  };
}

function deduplicate<T extends { candidate: CandidateDraft }>(rows: readonly T[]): T[] {
  const byScenarioAction = new Map<string, T>();
  const result: T[] = [];

  for (const row of rows) {
    const c = row.candidate;
    // Preserve distinct FE/BE, actor, outcome, requirement revision, enforcement boundaries.
    const actorMark = c.limitations.find((l) => l.startsWith('actor:')) ?? '';
    const enforcementMark = c.layerHint ?? '';
    const outcomeMark = c.intendedBehavior;
    const dedupeKey = [
      c.action,
      c.scenarioIds.join(','),
      c.existingTestCaseIds.join(','),
      c.relatedRequirementRevision ?? '',
      actorMark,
      enforcementMark,
      outcomeMark,
    ].join('|');

    // Identical actions for one scenario collapse; distinct enforcement/actor stay.
    if (c.planningHints?.includes('create-new') || c.action === 'CREATE_NEW_TEST') {
      const scenarioKey = `create|${c.scenarioIds.join(',')}|${enforcementMark}|${actorMark}|${c.relatedRequirementRevision ?? ''}`;
      if (byScenarioAction.has(scenarioKey)) continue;
      byScenarioAction.set(scenarioKey, row);
      result.push(row);
      continue;
    }

    if (byScenarioAction.has(dedupeKey)) continue;
    byScenarioAction.set(dedupeKey, row);
    result.push(row);
  }
  return result;
}

function assignPriority(
  candidate: CandidateDraft,
  risk: TestRiskAssessment,
  policy: TestPlanPolicy,
): TestPlanPriority {
  if (candidate.forcePriority) return candidate.forcePriority;
  if (candidate.action === 'DEFER') return 'P3';

  // Critical unresolved must not be silently deferred.
  if (
    (risk.businessCriticality === 'critical' || risk.businessCriticality === 'high') &&
    (candidate.action === 'INVESTIGATE' || risk.evidenceConfidence === 'insufficient')
  ) {
    return 'P0';
  }

  if (risk.planningUrgency !== 'P2' && risk.planningUrgency !== 'UNDETERMINED') {
    return risk.planningUrgency;
  }

  if (policy.criticalRequirementIds.some((id) => candidate.relatedRequirementIds.includes(id))) {
    return 'P0';
  }
  if (policy.criticalFeatureIds.some((id) => candidate.relatedFeatureIds.includes(id))) {
    return 'P0';
  }
  if (policy.criticalBusinessRuleIds.some((id) => candidate.relatedBusinessRuleIds.includes(id))) {
    return 'P0';
  }

  if (candidate.action === 'REVIEW_EXPECTATION' || candidate.action === 'BROADER_VERIFICATION') {
    return 'P1';
  }
  if (candidate.action === 'RUN_EXISTING' && risk.technicalImpact === 'direct') return 'P1';
  if (risk.unknownBusinessCriticality && risk.evidenceConfidence === 'insufficient') {
    return 'UNDETERMINED';
  }
  if (risk.unknownBusinessCriticality) return 'P2';
  return risk.planningUrgency;
}

function priorityRationale(
  priority: TestPlanPriority,
  risk: TestRiskAssessment,
  candidate: CandidateDraft,
): string {
  return [
    `Priority ${priority}`,
    `businessCriticality=${risk.businessCriticality}`,
    `technicalImpact=${risk.technicalImpact}`,
    `evidenceConfidence=${risk.evidenceConfidence}`,
    `action=${candidate.action}`,
    risk.unknownBusinessCriticality ? 'unknownBusinessCriticality=true' : undefined,
  ]
    .filter(Boolean)
    .join('; ');
}

function toPlanItem(
  candidate: CandidateDraft,
  risk: TestRiskAssessment,
  testLevel: TestLevelRecommendation,
  reuse: TestReuseRecommendation,
  priority: TestPlanPriority,
  priorityRationaleText: string,
  policy: TestPlanPolicy,
  testsById: Map<string, TestCaseRecord>,
): TestPlanItem {
  const generation = buildGenerationHandoff(candidate, testLevel, policy, testsById, risk);
  const codeChangeKind =
    candidate.action === 'RUN_EXISTING'
      ? 'execution-only'
      : candidate.action === 'REVIEW_EXPECTATION' || candidate.action === 'INVESTIGATE' || candidate.action === 'BROADER_VERIFICATION' || candidate.action === 'DEFER'
        ? candidate.action === 'DEFER'
          ? 'none'
          : candidate.action === 'BROADER_VERIFICATION'
            ? 'execution-only'
            : candidate.action === 'INVESTIGATE'
              ? 'investigation'
              : 'human-review'
        : 'test-source-change';

  return {
    id: planItemId(candidate),
    action: candidate.action,
    priority,
    priorityRationale: priorityRationaleText,
    title: candidate.title,
    rationale: candidate.rationale,
    scenarioIds: candidate.scenarioIds,
    gapFindingIds: candidate.gapFindingIds,
    impactFindingIds: candidate.impactFindingIds,
    relatedBusinessRuleIds: candidate.relatedBusinessRuleIds,
    relatedRequirementIds: candidate.relatedRequirementIds,
    relatedRequirementRevision: candidate.relatedRequirementRevision,
    relatedFeatureIds: candidate.relatedFeatureIds,
    relatedApiOperations: candidate.relatedApiOperations,
    existingTestCaseIds: candidate.existingTestCaseIds,
    existingAssertionIds: candidate.existingAssertionIds,
    risk,
    testLevel,
    reuse,
    generation,
    codeChangeKind,
    humanReviewRequired: candidate.humanReviewRequired || generation.humanReviewRequired,
    preconditions: candidate.preconditions,
    evidenceIds: candidate.evidenceIds.slice(0, policy.maxEvidencePerItem ?? 12),
    freshness: candidate.freshness,
    originalSourceSnapshotIds: candidate.originalSourceSnapshotIds,
    dependencyIds: [],
    deferred: false,
    omittedDueToBudget: false,
    redundantWithItemIds: [],
    limitations: candidate.limitations,
    satisfactionClaim: 'unverified',
    executionStatusClaim: null,
    approvedRequirementMutated: false,
    testCodeGenerated: false,
    targetTestExecuted: false,
  };
}

function buildGenerationHandoff(
  candidate: CandidateDraft,
  testLevel: TestLevelRecommendation,
  policy: TestPlanPolicy,
  testsById: Map<string, TestCaseRecord>,
  risk: TestRiskAssessment,
): GenerationHandoff {
  const codeProducing =
    candidate.action === 'CREATE_NEW_TEST' ||
    candidate.action === 'EXTEND_EXISTING' ||
    candidate.action === 'ADD_PARAMETER_CASE';

  if (!codeProducing) {
    return {
      readiness: 'not-applicable',
      targetTestLevel: testLevel.selectedLevel,
      scenarioOrigin: candidate.scenarioOrigin,
      relatedRequirementIds: candidate.relatedRequirementIds,
      relatedBusinessRuleIds: candidate.relatedBusinessRuleIds,
      sourceSymbolIds: [],
      preconditions: candidate.preconditions,
      inputs: [],
      expectedOutcomes: [],
      requiredAssertions: [],
      mockBoundaries: [],
      existingTestConventions: policy.existingTestConventions?.notes ?? [],
      evidenceIds: candidate.evidenceIds,
      blockingUncertainties: [],
      humanReviewRequired: candidate.humanReviewRequired,
      characterizationOnly: candidate.characterizationOnly,
      normativeStatus: 'not-a-requirement',
      satisfactionClaim: 'unverified',
      executionStatusClaim: null,
    };
  }

  const blocking: string[] = [];
  if (candidate.planningHints?.includes('conflict')) {
    blocking.push('Unresolved expectation conflict');
  }
  if (candidate.planningHints?.includes('unresolved') || candidate.planningHints?.includes('dynamic-parameters')) {
    blocking.push('Unresolved scenario or parameter semantics');
  }
  if (testLevel.selectedLevel === 'UNKNOWN') {
    blocking.push('Test level unresolved');
  }
  if (candidate.scenarioOrigin === 'inferred-proposal-requiring-review' && candidate.action === 'CREATE_NEW_TEST') {
    // Still may be generation-ready if structured; review required but not always blocked
  }
  if (risk.evidenceConfidence === 'insufficient' && candidate.action === 'CREATE_NEW_TEST') {
    blocking.push('Insufficient evidence confidence for generation-ready handoff');
  }
  if (candidate.humanReviewRequired && candidate.planningHints?.includes('nl-requirement')) {
    blocking.push('Natural-language requirement requires interpretation');
  }
  if (candidate.planningHints?.includes('missing-outcome')) {
    blocking.push('Missing expected outcome');
  }

  const blocked =
    blocking.length > 0 ||
    candidate.planningHints?.includes('conflict') === true ||
    candidate.planningHints?.includes('unresolved') === true ||
    candidate.planningHints?.includes('nl-requirement') === true ||
    candidate.planningHints?.includes('dynamic-parameters') === true ||
    candidate.planningHints?.includes('missing-outcome') === true;

  const existing = candidate.existingTestCaseIds[0]
    ? testsById.get(candidate.existingTestCaseIds[0])
    : undefined;

  const conventions: string[] = [];
  if (policy.existingTestConventions?.preferredUnitDirs?.length) {
    conventions.push(`unitDirs=${policy.existingTestConventions.preferredUnitDirs.join(',')}`);
  }
  if (policy.existingTestConventions?.notes) {
    conventions.push(...policy.existingTestConventions.notes);
  }

  // Do not invent target file paths when conventions unknown.
  let candidateTargetFile: string | undefined;
  if (existing?.file) {
    candidateTargetFile = existing.file;
  } else if (
    testLevel.selectedLevel === 'UNIT' &&
    policy.existingTestConventions?.preferredUnitDirs?.[0]
  ) {
    candidateTargetFile = undefined; // directory known but exact file unknown — leave unset
  }

  // Populate expected outcomes only from evidence already on the candidate — never invent.
  const expectedOutcomes: string[] = [];
  if (candidate.intendedBehavior) {
    // Intended behavior is a planning hint, not a verified outcome, unless paired with assertions.
    if (candidate.existingAssertionIds.length > 0) {
      expectedOutcomes.push(`preserve-or-extend-assertions:${candidate.existingAssertionIds.join(',')}`);
    }
  }
  if (candidate.planningHints?.includes('missing-outcome')) {
    // Leave empty — deterministic generation must block without caller semantics.
  } else if (
    candidate.action === 'EXTEND_EXISTING' &&
    candidate.existingAssertionIds.length > 0 &&
    expectedOutcomes.length === 0
  ) {
    expectedOutcomes.push('extend-compatible-assertions-only');
  }

  const mockBoundaries =
    candidate.layerHint === 'mock-interaction'
      ? ['mock-only']
      : candidate.planningHints?.includes('mock-boundary')
        ? ['preserve-mock-boundaries']
        : [];

  return {
    readiness: blocked ? 'generation-blocked' : 'generation-ready',
    targetTestLevel: testLevel.selectedLevel,
    framework: existing?.framework ?? policy.supportedFrameworks[0],
    candidateTargetFile,
    existingTestCaseId: existing?.id,
    scenarioOrigin: candidate.scenarioOrigin,
    requirementRevision: candidate.relatedRequirementRevision,
    relatedRequirementIds: candidate.relatedRequirementIds,
    relatedBusinessRuleIds: candidate.relatedBusinessRuleIds,
    sourceSymbolIds: [],
    preconditions: candidate.preconditions,
    inputs: candidate.intendedBehavior ? [candidate.intendedBehavior] : [],
    expectedOutcomes,
    requiredAssertions: candidate.existingAssertionIds,
    mockBoundaries,
    existingTestConventions: conventions,
    evidenceIds: candidate.evidenceIds,
    blockingUncertainties: blocked ? blocking.length ? blocking : ['Blocked by unresolved planning conditions'] : [],
    humanReviewRequired: candidate.humanReviewRequired || candidate.characterizationOnly,
    characterizationOnly: candidate.characterizationOnly,
    normativeStatus: 'not-a-requirement',
    satisfactionClaim: 'unverified',
    executionStatusClaim: null,
  };
}

function attachDependencies(items: readonly TestPlanItem[]): {
  items: TestPlanItem[];
  dependencies: TestPlanDependency[];
  diagnostics: TestPlanDiagnostic[];
} {
  const dependencies: TestPlanDependency[] = [];
  const diagnostics: TestPlanDiagnostic[] = [];
  const byScenario = new Map<string, TestPlanItem[]>();
  for (const item of items) {
    for (const sid of item.scenarioIds) {
      const list = byScenario.get(sid) ?? [];
      list.push(item);
      byScenario.set(sid, list);
    }
  }

  const mutable = items.map((item) => ({ ...item, dependencyIds: [...item.dependencyIds] }));
  const byId = new Map(mutable.map((i) => [i.id, i]));

  for (const item of mutable) {
    if (item.action === 'CREATE_NEW_TEST' || item.action === 'EXTEND_EXISTING' || item.action === 'ADD_PARAMETER_CASE') {
      for (const sid of item.scenarioIds) {
        const peers = byScenario.get(sid) ?? [];
        for (const peer of peers) {
          if (peer.id === item.id) continue;
          if (peer.action === 'REVIEW_EXPECTATION' || peer.action === 'INVESTIGATE') {
            const depId = `dep:${peer.id}->${item.id}`;
            if (dependencies.some((d) => d.id === depId)) continue;
            const kind =
              peer.action === 'REVIEW_EXPECTATION'
                ? 'review-before-generate'
                : item.action === 'ADD_PARAMETER_CASE'
                  ? 'resolve-parameters-before-extend'
                  : 'investigate-before-plan';
            dependencies.push({
              id: depId,
              fromItemId: item.id,
              toItemId: peer.id,
              kind,
              rationale:
                peer.action === 'REVIEW_EXPECTATION'
                  ? 'Resolve conflicting or NL expectation before generating/extending tests.'
                  : 'Resolve investigation before code-producing planning actions.',
            });
            item.dependencyIds.push(depId);
            if (item.generation.readiness === 'generation-ready') {
              item.generation = {
                ...item.generation,
                readiness: 'generation-blocked',
                blockingUncertainties: [
                  ...item.generation.blockingUncertainties,
                  `Depends on ${peer.id}`,
                ],
                humanReviewRequired: true,
              };
            }
          }
        }
      }
    }

    if (
      item.testLevel.selectedLevel === 'INTEGRATION' &&
      item.action === 'CREATE_NEW_TEST'
    ) {
      diagnostics.push({
        id: `diag:infra:${item.id}`,
        severity: 'info',
        code: 'CONFIRM_INFRASTRUCTURE',
        message: `Confirm integration infrastructure before implementing ${item.id}.`,
        relatedItemIds: [item.id],
      });
    }
  }

  const adj = new Map<string, string[]>();
  for (const d of dependencies) {
    if (!byId.has(d.fromItemId) || !byId.has(d.toItemId)) {
      diagnostics.push({
        id: `diag:bad-dep:${d.id}`,
        severity: 'error',
        code: 'INVALID_DEPENDENCY_REFERENCE',
        message: `Dependency ${d.id} references missing plan items`,
      });
      continue;
    }
    const list = adj.get(d.fromItemId) ?? [];
    list.push(d.toItemId);
    adj.set(d.fromItemId, list);
  }
  const cycle = findCycle(adj);
  if (cycle) {
    diagnostics.push({
      id: 'diag:dep-cycle',
      severity: 'error',
      code: 'DEPENDENCY_CYCLE',
      message: `Planning dependency cycle detected: ${cycle.join(' -> ')}`,
    });
  }

  return { items: mutable, dependencies, diagnostics };
}
function findCycle(adj: Map<string, string[]>): string[] | null {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (node: string): string[] | null => {
    if (visiting.has(node)) {
      const idx = stack.indexOf(node);
      return [...stack.slice(idx), node];
    }
    if (visited.has(node)) return null;
    visiting.add(node);
    stack.push(node);
    for (const next of adj.get(node) ?? []) {
      const c = dfs(next);
      if (c) return c;
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
    return null;
  };

  for (const node of adj.keys()) {
    const c = dfs(node);
    if (c) return c;
  }
  return null;
}

function applyBudget(
  items: readonly TestPlanItem[],
  maxItems: number,
  includeDeferred: boolean,
): {
  retained: TestPlanItem[];
  deferred: TestPlanItem[];
  omitted: TestPlanItem[];
  criticalExceedsBudget: boolean;
} {
  const critical = items.filter((i) => i.priority === 'P0' || i.priority === 'P1');
  const nonCritical = items.filter((i) => i.priority !== 'P0' && i.priority !== 'P1');

  if (critical.length > maxItems) {
    // Never silently drop critical — report incomplete and retain critical up to budget with explicit omission of overflow critical.
    const retained = critical.slice(0, maxItems).map((i) => ({ ...i, omittedDueToBudget: false }));
    const omittedCritical = critical.slice(maxItems).map((i) => ({
      ...i,
      omittedDueToBudget: true,
      deferred: false,
    }));
    const omittedRest = nonCritical.map((i) => ({ ...i, omittedDueToBudget: true }));
    return {
      retained,
      deferred: [],
      omitted: [...omittedCritical, ...omittedRest],
      criticalExceedsBudget: true,
    };
  }

  const remaining = maxItems - critical.length;
  const retainedNon = nonCritical.slice(0, remaining);
  const overflow = nonCritical.slice(remaining);
  const deferred = includeDeferred
    ? overflow
        .filter((i) => i.priority === 'P3' || i.action === 'DEFER')
        .map((i) => ({ ...i, deferred: true, omittedDueToBudget: false }))
    : [];
  const deferredIds = new Set(deferred.map((d) => d.id));
  const omitted = overflow
    .filter((i) => !deferredIds.has(i.id))
    .map((i) => ({ ...i, omittedDueToBudget: true }));

  return {
    retained: [...critical, ...retainedNon],
    deferred,
    omitted,
    criticalExceedsBudget: false,
  };
}

function buildCoverage(
  retained: readonly TestPlanItem[],
  deferred: readonly TestPlanItem[],
  omitted: readonly TestPlanItem[],
  criticalExceedsBudget: boolean,
  candidateCount: number,
): TestPlanCoverage {
  const all = [...retained, ...deferred, ...omitted];
  const count = (action: TestPlanAction) => retained.filter((i) => i.action === action).length;
  return {
    candidateActionCount: candidateCount,
    finalItemCount: retained.length,
    omittedItemCount: omitted.length,
    deferredItemCount: deferred.length,
    runExistingCount: count('RUN_EXISTING'),
    extendExistingCount: count('EXTEND_EXISTING'),
    addParameterCaseCount: count('ADD_PARAMETER_CASE'),
    createNewTestCount: count('CREATE_NEW_TEST'),
    reviewExpectationCount: count('REVIEW_EXPECTATION'),
    investigateCount: count('INVESTIGATE'),
    broaderVerificationCount: count('BROADER_VERIFICATION'),
    generationReadyCount: retained.filter((i) => i.generation.readiness === 'generation-ready').length,
    generationBlockedCount: retained.filter((i) => i.generation.readiness === 'generation-blocked').length,
    criticalItemsExceedBudget: criticalExceedsBudget,
    analysisComplete: !criticalExceedsBudget && omitted.length === 0,
    notes: [
      criticalExceedsBudget ? 'Critical items exceed planning budget.' : undefined,
      `Total candidates considered including omitted/deferred: ${all.length}`,
    ].filter((n): n is string => Boolean(n)),
  };
}

function buildSummary(
  request: TestPlanRequest,
  _policy: TestPlanPolicy,
  coverage: TestPlanCoverage,
  completeness: TestPlan['completeness'],
  retained: readonly TestPlanItem[],
): TestPlanSummary {
  const actionCounts = Object.fromEntries(
    TEST_PLAN_ACTIONS.map((a) => [a, retained.filter((i) => i.action === a).length]),
  ) as Record<TestPlanAction, number>;
  const priorityCounts = Object.fromEntries(
    TEST_PLAN_PRIORITIES.map((p) => [p, retained.filter((i) => i.priority === p).length]),
  ) as Record<TestPlanPriority, number>;

  return {
    schemaVersion: TEST_PLAN_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
    documentationSnapshotId: request.documentationSnapshotId,
    gapReportIdentity: `${request.gapReport.projectId}:${request.gapReport.sourceSnapshotId}`,
    impactReportIdentity: request.impactReport
      ? `${request.impactReport.projectId}:${request.impactReport.changeId}`
      : undefined,
    completeness,
    coverage,
    actionCounts,
    priorityCounts,
    note: TEST_PLAN_NOTE,
  };
}

function applyScope(candidates: CandidateDraft[], request: TestPlanRequest): CandidateDraft[] {
  const scope = request.scope;
  if (!scope) return candidates;
  return candidates.filter((c) => {
    if (scope.actionTypes && !scope.actionTypes.includes(c.action)) return false;
    if (scope.scenarioIds?.length && !c.scenarioIds.some((id) => scope.scenarioIds!.includes(id))) {
      // Allow impact-only candidates without scenarios when testCaseIds match
      if (!scope.testCaseIds?.length) return false;
    }
    if (
      scope.businessRuleIds?.length &&
      !c.relatedBusinessRuleIds.some((id) => scope.businessRuleIds!.includes(id)) &&
      c.relatedBusinessRuleIds.length > 0
    ) {
      return false;
    }
    if (
      scope.featureIds?.length &&
      !c.relatedFeatureIds.some((id) => scope.featureIds!.includes(id)) &&
      c.relatedFeatureIds.length > 0
    ) {
      return false;
    }
    if (
      scope.apiOperations?.length &&
      !c.relatedApiOperations.some((id) => scope.apiOperations!.includes(id)) &&
      c.relatedApiOperations.length > 0
    ) {
      return false;
    }
    if (
      scope.requirementKeys?.length &&
      !c.relatedRequirementIds.some((id) => scope.requirementKeys!.includes(id)) &&
      c.relatedRequirementIds.length > 0
    ) {
      return false;
    }
    if (
      scope.testCaseIds?.length &&
      !c.existingTestCaseIds.some((id) => scope.testCaseIds!.includes(id)) &&
      c.existingTestCaseIds.length > 0
    ) {
      return false;
    }
    return true;
  });
}

function comparePlanRows(
  a: { priority: TestPlanPriority; candidate: CandidateDraft },
  b: { priority: TestPlanPriority; candidate: CandidateDraft },
): number {
  const order: Record<TestPlanPriority, number> = {
    P0: 0,
    P1: 1,
    P2: 2,
    P3: 3,
    UNDETERMINED: 4,
  };
  const d = order[a.priority] - order[b.priority];
  if (d !== 0) return d;
  return a.candidate.key.localeCompare(b.candidate.key);
}

function planItemId(candidate: CandidateDraft): string {
  const digest = createHash('sha256').update(candidate.key).digest('hex').slice(0, 12);
  return `plan:${candidate.action.toLowerCase()}:${digest}`;
}

function blockedPlan(
  request: TestPlanRequest,
  policy: TestPlanPolicy,
  compatibility: TestPlan['compatibility'],
  diagnostics: TestPlanDiagnostic[],
): TestPlan {
  const emptyCoverage: TestPlanCoverage = {
    candidateActionCount: 0,
    finalItemCount: 0,
    omittedItemCount: 0,
    deferredItemCount: 0,
    runExistingCount: 0,
    extendExistingCount: 0,
    addParameterCaseCount: 0,
    createNewTestCount: 0,
    reviewExpectationCount: 0,
    investigateCount: 0,
    broaderVerificationCount: 0,
    generationReadyCount: 0,
    generationBlockedCount: 0,
    criticalItemsExceedBudget: false,
    analysisComplete: false,
    notes: ['Planning blocked due to incompatible inputs'],
  };
  return {
    schemaVersion: TEST_PLAN_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
    documentationSnapshotId: request.documentationSnapshotId,
    gapReportIdentity: {
      projectId: request.gapReport.projectId,
      sourceSnapshotId: request.gapReport.sourceSnapshotId,
      testIntelligenceSnapshotId: request.gapReport.testIntelligenceSnapshotId,
    },
    impactReportIdentity: request.impactReport
      ? {
          projectId: request.impactReport.projectId,
          changeId: request.impactReport.changeId,
          currentSourceSnapshotId: request.impactReport.currentSourceSnapshotId,
        }
      : undefined,
    policy,
    compatibility,
    completeness: 'blocked',
    note: TEST_PLAN_NOTE,
    items: [],
    deferredItems: [],
    omittedItems: [],
    dependencies: [],
    diagnostics,
    coverage: emptyCoverage,
    summary: {
      schemaVersion: TEST_PLAN_SCHEMA_VERSION,
      projectId: request.projectId,
      sourceSnapshotId: request.sourceSnapshotId,
      testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
      documentationSnapshotId: request.documentationSnapshotId,
      gapReportIdentity: `${request.gapReport.projectId}:${request.gapReport.sourceSnapshotId}`,
      impactReportIdentity: request.impactReport
        ? `${request.impactReport.projectId}:${request.impactReport.changeId}`
        : undefined,
      completeness: 'blocked',
      coverage: emptyCoverage,
      actionCounts: Object.fromEntries(TEST_PLAN_ACTIONS.map((a) => [a, 0])) as Record<
        TestPlanAction,
        number
      >,
      priorityCounts: Object.fromEntries(TEST_PLAN_PRIORITIES.map((p) => [p, 0])) as Record<
        TestPlanPriority,
        number
      >,
      note: TEST_PLAN_NOTE,
    },
    confidence: 'low',
  };
}

function now(): number {
  return Date.now();
}

function stableClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
