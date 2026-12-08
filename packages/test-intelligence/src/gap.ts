import { createHash } from 'node:crypto';
import { assessScenarioEvidence, type CandidateBundle } from './assertion-match.js';
import { assessTestGapCompatibility } from './gap-compatibility.js';
import type {
  DerivedGapScenario,
  ScenarioEvidenceAssessment,
  TestGapAnalysisCoverage,
  TestGapExecutionMetrics,
  TestGapFinding,
  TestGapReport,
  TestGapRequest,
  TestGapSummary,
  TestGapClassification,
} from './gap-types.js';
import { TEST_GAP_SCHEMA_VERSION, TEST_GAP_CLASSIFICATIONS } from './gap-types.js';
import { deriveGapScenarios } from './scenario-derivation.js';
import type {
  TestAssociationRecord,
  TestAssertionRecord,
  TestCaseRecord,
  TestSubjectReference,
} from './types.js';

export const TEST_GAP_NOTE =
  'Gap analysis identifies potential missing or conflicting static assertion evidence for derived scenarios. Matching static evidence does not mean tests passed. Potential gaps are not defects. Derived scenarios are not approved requirements. Requirement satisfaction remains unverified.';

/**
 * Deterministic evidence-backed test gap detection.
 * Reuses F10.2 assertions, F10.3 traceability, F10.4 impact (optional), and docs rules/requirements.
 * Does not generate tests, execute tests, mutate requirements, or claim satisfaction.
 */
export function analyzeTestGaps(request: TestGapRequest): TestGapReport {
  const t0 = now();
  const compatibility = assessTestGapCompatibility(request);

  if (compatibility.state === 'incompatible') {
    return blockedReport(request, compatibility, [
      {
        code: 'INCOMPATIBLE_SNAPSHOTS',
        severity: 'error',
        message: compatibility.blockers.join('; ') || 'Incompatible gap inputs',
      },
    ]);
  }

  const snap = request.testIntelligence;
  const testsById = new Map(snap.testCases.map((t) => [t.id, t]));
  const assertionsById = new Map(snap.assertions.map((a) => [a.id, a]));
  const subjectsById = new Map(snap.subjects.map((s) => [s.id, s]));

  const tDerive = now();
  const derivation = deriveGapScenarios({
    projectId: request.projectId,
    businessRules: request.businessRules ?? [],
    requirements: request.requirements ?? [],
    existingScenarios: request.existingScenarios ?? snap.scenarios,
    scope: resolveScope(request),
    options: request.options,
    includeApiContractScenarios: request.options?.includeApiContractScenarios,
  });
  const scenarioDerivationMs = now() - tDerive;

  let scenarios = [...derivation.scenarios];
  if (request.scope?.scenarioIds?.length) {
    scenarios = scenarios.filter((s) => request.scope!.scenarioIds!.includes(s.id));
  }

  const tLookup = now();
  const assessments: ScenarioEvidenceAssessment[] = [];
  const findings: TestGapFinding[] = [];
  const associationsConsultedMutable: Array<
    TestGapReport['associationsConsulted'][number]
  > = [];
  const assertionsConsultedMutable: Array<TestGapReport['assertionsConsulted'][number]> = [];
  const testsConsultedMutable: Array<TestGapReport['testsConsulted'][number]> = [];
  const consultedAssoc = new Set<string>();
  const consultedAssert = new Set<string>();
  const consultedTest = new Set<string>();
  let assertionComparisons = 0;

  for (const scenario of scenarios) {
    const candidates = selectCandidates(scenario, snap, testsById, assertionsById, subjectsById);
    for (const c of candidates) {
      if (!consultedTest.has(c.testCase.id)) {
        consultedTest.add(c.testCase.id);
        testsConsultedMutable.push({
          id: c.testCase.id,
          name: c.testCase.name,
          discoveryStatus: c.testCase.discoveryStatus,
        });
      }
      for (const a of c.associations) {
        if (!consultedAssoc.has(a.id)) {
          consultedAssoc.add(a.id);
          associationsConsultedMutable.push({
            id: a.id,
            testCaseId: a.testCaseId,
            subjectRefId: a.subjectRefId,
            freshness: a.freshness,
            originalSourceSnapshotId: a.originalSourceSnapshotId,
          });
        }
      }
      for (const assertion of c.assertions) {
        assertionComparisons += 1;
        if (!consultedAssert.has(assertion.id)) {
          consultedAssert.add(assertion.id);
          assertionsConsultedMutable.push({
            id: assertion.id,
            testCaseId: assertion.testCaseId,
            category: assertion.category,
            polarity: assertion.polarity,
          });
        }
      }
    }

    const assessment = assessScenarioEvidence(scenario, candidates, {
      incompleteDiscovery: request.incompleteTestDiscovery,
      unsupportedFramework: request.unsupportedFrameworkPresent,
    });
    assessments.push(assessment);
    findings.push(toFinding(scenario, assessment, request));
  }
  const candidateLookupMs = now() - tLookup;
  const assertionComparisonMs = candidateLookupMs; // comparisons occur inside lookup loop

  const tAsm = now();
  const coverage = buildCoverage(scenarios, assessments, derivation);
  const classificationCounts = emptyClassificationCounts();
  for (const f of findings) {
    classificationCounts[f.classification] += 1;
  }

  const completeness =
    compatibility.state === 'incomplete' || request.incompleteTestDiscovery
      ? 'incomplete'
      : compatibility.state === 'stale' || compatibility.state === 'partially-compatible'
        ? 'partial'
        : derivation.truncatedDerivation
          ? 'partial'
          : 'complete';

  const summary: TestGapSummary = {
    schemaVersion: TEST_GAP_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: snap.identity.sourceSnapshotId,
    documentationSnapshotId: request.documentationSnapshotId,
    completeness,
    coverage,
    classificationCounts,
    note: TEST_GAP_NOTE,
  };

  const report: TestGapReport = {
    schemaVersion: TEST_GAP_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: snap.identity.sourceSnapshotId,
    documentationSnapshotId: request.documentationSnapshotId,
    compatibility,
    completeness,
    note: TEST_GAP_NOTE,
    derivedScenarios: scenarios,
    evidenceAssessments: assessments,
    findings: sortFindings(findings),
    derivationDiagnostics: derivation.diagnostics,
    coverage,
    summary,
    associationsConsulted: sortById(associationsConsultedMutable),
    assertionsConsulted: sortById(assertionsConsultedMutable),
    testsConsulted: sortById(testsConsultedMutable),
  };

  const reportAssemblyMs = now() - tAsm;
  if (request.options?.includeExecutionMetrics) {
    const metrics: TestGapExecutionMetrics = {
      scenarioDerivationMs,
      candidateLookupMs,
      assertionComparisonMs,
      reportAssemblyMs,
      totalAnalysisMs: now() - t0,
      derivedScenarios: scenarios.length,
      candidateTests: testsConsultedMutable.length,
      assertionComparisons,
      serializedReportBytes: Buffer.byteLength(JSON.stringify(stripMetrics(report)), 'utf8'),
    };
    return { ...report, executionMetrics: metrics };
  }

  return report;
}

function resolveScope(request: TestGapRequest): TestGapRequest['scope'] {
  const scope = { ...(request.scope ?? {}) };
  if (!request.scope?.impactAware || !request.impactReport) return scope;

  const impact = request.impactReport;
  const ruleIds = new Set(scope.businessRuleIds ?? []);
  const featureIds = new Set(scope.featureIds ?? []);
  const apiOps = new Set(scope.apiOperations ?? []);
  const reqKeys = new Set(scope.requirementKeys ?? []);

  for (const f of impact.findings) {
    for (const id of f.businessRuleIds) ruleIds.add(id);
    for (const id of f.featureIds) featureIds.add(id);
    for (const id of f.apiOperationIds) apiOps.add(id);
    for (const id of f.requirementKeys) reqKeys.add(id);
  }

  return {
    ...scope,
    businessRuleIds: ruleIds.size ? [...ruleIds] : scope.businessRuleIds,
    featureIds: featureIds.size ? [...featureIds] : scope.featureIds,
    apiOperations: apiOps.size ? [...apiOps] : scope.apiOperations,
    requirementKeys: reqKeys.size ? [...reqKeys] : scope.requirementKeys,
  };
}

function selectCandidates(
  scenario: DerivedGapScenario,
  snap: TestGapRequest['testIntelligence'],
  testsById: Map<string, TestCaseRecord>,
  assertionsById: Map<string, TestAssertionRecord>,
  subjectsById: Map<string, TestSubjectReference>,
): CandidateBundle[] {
  const byTest = new Map<string, {
    associations: TestAssociationRecord[];
    assertionIds: Set<string>;
  }>();

  for (const assoc of snap.associations) {
    const subject = subjectsById.get(assoc.subjectRefId);
    if (!subject) continue;
    if (!associationRelevant(scenario, assoc, subject)) continue;

    const bucket = byTest.get(assoc.testCaseId) ?? {
      associations: [],
      assertionIds: new Set<string>(),
    };
    bucket.associations.push(assoc);
    if (assoc.assertionId) bucket.assertionIds.add(assoc.assertionId);
    byTest.set(assoc.testCaseId, bucket);
  }

  // Also attach assertions belonging to candidate tests (for assertion-level compare)
  const bundles: CandidateBundle[] = [];
  for (const [testCaseId, bucket] of [...byTest.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const testCase = testsById.get(testCaseId);
    if (!testCase) continue;
    const assertions = [
      ...new Set([
        ...bucket.assertionIds,
        ...testCase.assertionIds,
      ]),
    ]
      .map((id) => assertionsById.get(id))
      .filter((a): a is TestAssertionRecord => Boolean(a))
      .sort((a, b) => a.id.localeCompare(b.id));

    const subjects = testCase.subjectRefIds
      .map((id) => subjectsById.get(id))
      .filter((s): s is TestSubjectReference => Boolean(s));

    bundles.push({
      testCase,
      associations: bucket.associations.sort((a, b) => a.id.localeCompare(b.id)),
      assertions,
      subjects,
    });
  }

  return bundles;
}

function associationRelevant(
  scenario: DerivedGapScenario,
  assoc: TestAssociationRecord,
  subject: TestSubjectReference,
): boolean {
  const ruleHit =
    scenario.relatedBusinessRuleIds.length > 0 &&
    (scenario.relatedBusinessRuleIds.includes(subject.businessRuleId ?? '') ||
      scenario.relatedBusinessRuleIds.includes(subject.canonicalId) ||
      (subject.kind === 'business-rule' &&
        scenario.relatedBusinessRuleIds.some(
          (id) => subject.canonicalId === id || subject.canonicalId.endsWith(id),
        )));

  if (ruleHit) return true;

  const reqHit =
    scenario.relatedRequirementIds.length > 0 &&
    (scenario.relatedRequirementIds.includes(subject.requirementId ?? '') ||
      scenario.relatedRequirementIds.includes(subject.canonicalId) ||
      (subject.kind === 'approved-requirement' &&
        scenario.relatedRequirementIds.some(
          (id) => subject.canonicalId === id || subject.requirementId === id,
        )));

  if (reqHit) {
    if (
      scenario.relatedRequirementRevision !== undefined &&
      assoc.requirementRevision !== undefined &&
      assoc.requirementRevision !== scenario.relatedRequirementRevision
    ) {
      return false;
    }
    return true;
  }

  // Feature links are candidates only via explicit feature subjects / feature relationships —
  // not via other rules that happen to share a featureId.
  const featureHit =
    scenario.relatedFeatureIds.length > 0 &&
    ((subject.kind === 'feature' &&
      scenario.relatedFeatureIds.some(
        (id) => subject.canonicalId === id || subject.featureId === id,
      )) ||
      (assoc.relationshipType === 'related-to-feature' &&
        scenario.relatedFeatureIds.includes(subject.featureId ?? subject.canonicalId)));

  if (featureHit) return true;

  const apiHit =
    scenario.relatedApiOperations.length > 0 &&
    (scenario.relatedApiOperations.includes(subject.apiOperation ?? '') ||
      scenario.relatedApiOperations.includes(subject.canonicalId));

  if (apiHit) return true;

  return false;
}

function toFinding(
  scenario: DerivedGapScenario,
  assessment: ScenarioEvidenceAssessment,
  request: TestGapRequest,
): TestGapFinding {
  const originalSourceSnapshotIds = uniq(
    assessment.assertionMatches
      .map((m) => m.originalSourceSnapshotId)
      .filter((x): x is string => Boolean(x)),
  );

  let impactContext: TestGapFinding['impactContext'];
  if (request.scope?.impactAware && request.impactReport) {
    const impacted = request.impactReport.findings.some(
      (f) =>
        f.businessRuleIds.some((id) => scenario.relatedBusinessRuleIds.includes(id)) ||
        f.requirementKeys.some((k) =>
          scenario.relatedRequirementIds.some(
            (id) => k === id || k.startsWith(`${id}@`),
          ),
        ) ||
        assessment.candidateTestCaseIds.includes(f.testCaseId ?? ''),
    );
    if (assessment.classification === 'STALE_EVIDENCE') {
      impactContext = 'stale-after-change';
    } else if (assessment.classification === 'CONFLICTING_TEST_EXPECTATION') {
      impactContext = 'assertion-requires-review';
    } else if (impacted && assessment.classification === 'POTENTIAL_TEST_GAP') {
      impactContext = 'changed-scenario';
    } else if (impacted) {
      impactContext = 'existing-potential-gap';
    } else {
      impactContext = 'unaffected-scope';
    }
  }

  return {
    id: findingId(scenario.id, assessment.classification),
    classification: assessment.classification,
    scenarioId: scenario.id,
    scenarioOrigin: scenario.origin,
    scenarioAuthority: scenario.authority,
    relatedBusinessRuleIds: scenario.relatedBusinessRuleIds,
    relatedRequirementIds: scenario.relatedRequirementIds,
    relatedRequirementRevision: scenario.relatedRequirementRevision,
    relatedFeatureIds: scenario.relatedFeatureIds,
    relatedApiOperations: scenario.relatedApiOperations,
    candidateTestCaseIds: assessment.candidateTestCaseIds,
    relevantAssertionIds: uniq([
      ...assessment.matchingAssertionIds,
      ...assessment.partialAssertionIds,
      ...assessment.conflictingAssertionIds,
    ]),
    missingEvidenceDimensions: assessment.missingEvidenceDimensions,
    evidenceIds: uniq([
      ...scenario.evidenceIds,
      ...assessment.assertionMatches.flatMap((m) => m.evidenceIds),
    ]),
    reasons: assessment.reasons,
    freshness: assessment.freshness,
    originalSourceSnapshotIds,
    layer: scenario.layer,
    satisfactionClaim: 'unverified',
    executionStatusClaim: null,
    limitations: assessment.limitations,
    impactContext,
  };
}

function buildCoverage(
  scenarios: readonly DerivedGapScenario[],
  assessments: readonly ScenarioEvidenceAssessment[],
  derivation: {
    omittedScenarioCount: number;
    truncatedDerivation: boolean;
    unsupportedCombinationCount: number;
  },
): TestGapAnalysisCoverage {
  const count = (c: TestGapClassification) =>
    assessments.filter((a) => a.classification === c).length;
  return {
    derivedScenarioCount: scenarios.length,
    omittedScenarioCount: derivation.omittedScenarioCount,
    truncatedDerivation: derivation.truncatedDerivation,
    unsupportedCombinationCount: derivation.unsupportedCombinationCount,
    findingsCount: assessments.length,
    matchingEvidenceCount: count('MATCHING_STATIC_ASSERTION_EVIDENCE'),
    partialEvidenceCount: count('PARTIAL_SCENARIO_EVIDENCE'),
    potentialGapCount:
      count('POTENTIAL_TEST_GAP') + count('NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE'),
    conflictingExpectationCount: count('CONFLICTING_TEST_EXPECTATION'),
    unresolvedScenarioCount:
      count('UNRESOLVED_SCENARIO') + count('UNSUPPORTED_SEMANTIC_COMPARISON'),
    analysisComplete: !derivation.truncatedDerivation,
    notes: [
      'Truncated or unresolved scenario derivation does not imply exhaustive behavioral coverage',
      'Matching static assertion evidence does not imply execution PASSED',
      'Potential gaps do not imply defects or requirement dissatisfaction',
    ],
  };
}

function blockedReport(
  request: TestGapRequest,
  compatibility: TestGapReport['compatibility'],
  diagnostics: TestGapReport['derivationDiagnostics'],
): TestGapReport {
  const coverage: TestGapAnalysisCoverage = {
    derivedScenarioCount: 0,
    omittedScenarioCount: 0,
    truncatedDerivation: false,
    unsupportedCombinationCount: 0,
    findingsCount: 0,
    matchingEvidenceCount: 0,
    partialEvidenceCount: 0,
    potentialGapCount: 0,
    conflictingExpectationCount: 0,
    unresolvedScenarioCount: 0,
    analysisComplete: false,
    notes: ['Analysis blocked due to incompatible inputs'],
  };
  const classificationCounts = emptyClassificationCounts();
  const summary: TestGapSummary = {
    schemaVersion: TEST_GAP_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
    documentationSnapshotId: request.documentationSnapshotId,
    completeness: 'blocked',
    coverage,
    classificationCounts,
    note: TEST_GAP_NOTE,
  };
  return {
    schemaVersion: TEST_GAP_SCHEMA_VERSION,
    projectId: request.projectId,
    sourceSnapshotId: request.sourceSnapshotId,
    testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
    documentationSnapshotId: request.documentationSnapshotId,
    compatibility,
    completeness: 'blocked',
    note: TEST_GAP_NOTE,
    derivedScenarios: [],
    evidenceAssessments: [],
    findings: [],
    derivationDiagnostics: diagnostics,
    coverage,
    summary,
    associationsConsulted: [],
    assertionsConsulted: [],
    testsConsulted: [],
  };
}

function emptyClassificationCounts(): Record<TestGapClassification, number> {
  const counts = {} as Record<TestGapClassification, number>;
  for (const c of TEST_GAP_CLASSIFICATIONS) counts[c] = 0;
  return counts;
}

function findingId(scenarioId: string, classification: string): string {
  const key = ['gap-finding', scenarioId, classification].join('\0');
  return `gfind:${createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16)}`;
}

function sortFindings(findings: readonly TestGapFinding[]): TestGapFinding[] {
  return [...findings].sort((a, b) => a.id.localeCompare(b.id));
}

function sortById<T extends { id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

function uniq(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function stripMetrics(report: TestGapReport): Omit<TestGapReport, 'executionMetrics'> {
  const { executionMetrics: _ignored, ...rest } = report;
  return rest;
}

function now(): number {
  return Date.now();
}
