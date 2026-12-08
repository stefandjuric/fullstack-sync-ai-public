import type { EvidenceReference } from '@fssync/docs';
import {
  testAssertionLogicalId,
  testAssociationLogicalId,
  testCaseLogicalId,
  testCaseLogicalKey,
  testEvidenceLinkLogicalId,
  testExecutionLogicalId,
  testScenarioLogicalId,
  testSubjectLogicalId,
  testSuiteLogicalId,
} from './identity.js';
import type {
  TestAssertionRecord,
  TestAssociationRecord,
  TestCaseRecord,
  TestEvidenceReference,
  TestExecutionReference,
  TestFrameworkReference,
  TestIntelligenceArtifact,
  TestIntelligenceSnapshot,
  TestScenarioRecord,
  TestSubjectReference,
  TestSuiteRecord,
} from './types.js';

export const FIXTURE_PROJECT_ID = 'fixtures/test-intelligence-foundation';
export const FIXTURE_SOURCE_SNAPSHOT_ID = 'ti-foundation-20261205';
export const FIXTURE_SOURCE_SNAPSHOT_CONTENT_HASH =
  'sha256:ti-foundation-fixture-content-hash-placeholder';

const frameworks: TestFrameworkReference[] = [
  {
    id: 'vitest',
    displayName: 'Vitest',
    supportStatus: 'model-only',
    notes: 'F10.1 model only — no Vitest discovery adapter yet',
  },
  {
    id: 'react-testing-library',
    displayName: 'React Testing Library',
    supportStatus: 'planned-adapter',
  },
  {
    id: 'xunit',
    displayName: 'xUnit',
    supportStatus: 'partial-observation',
    notes: 'Roslyn emits string assertion notes; not full assertion intelligence',
  },
];

function evidence(
  partial: Omit<EvidenceReference, 'freshness' | 'confidence' | 'directness' | 'sourceSnapshotId'> &
    Partial<Pick<EvidenceReference, 'freshness' | 'confidence' | 'directness'>>,
): EvidenceReference {
  return {
    directness: 'direct',
    confidence: 'medium',
    freshness: 'current',
    ...partial,
    sourceSnapshotId: FIXTURE_SOURCE_SNAPSHOT_ID,
  };
}

/**
 * Manually constructed foundation fixture.
 * Records are NOT reported as successful automatic test discovery.
 */
export function buildFoundationTestIntelligenceSnapshot(): TestIntelligenceSnapshot {
  const webSuiteId = testSuiteLogicalId({
    framework: 'vitest',
    projectId: FIXTURE_PROJECT_ID,
    suiteName: 'PublishForm',
    file: 'web/src/features/admin/PublishForm.test.tsx',
  });
  const apiSuiteId = testSuiteLogicalId({
    framework: 'xunit',
    projectId: FIXTURE_PROJECT_ID,
    suiteName: 'PublishContentHandlerTests',
    file: 'api.Tests/PublishContentHandlerTests.cs',
  });
  const authSuiteId = testSuiteLogicalId({
    framework: 'xunit',
    projectId: FIXTURE_PROJECT_ID,
    suiteName: 'AuthorizationTests',
    file: 'api.Tests/AuthorizationTests.cs',
  });

  // Subjects
  const subjectComponent = subject('react-component', 'PublishForm', {
    graphNodeId: 'func:web/src/features/admin/PublishForm.tsx:PublishForm',
    displayName: 'PublishForm',
  });
  const subjectValidation = subject('validation-rule', 'rule:title-required', {
    businessRuleId: 'rule:title-required',
    displayName: 'Title required',
  });
  const subjectHandler = subject('backend-service', 'PublishContentHandler', {
    graphNodeId: 'aspnet:PublishContentHandler',
    displayName: 'PublishContentHandler',
  });
  const subjectApi = subject('api-operation', 'POST /api/admin/content/{id}/publish', {
    apiOperation: 'POST /api/admin/content/{id}/publish',
  });
  const subjectBizRule = subject('business-rule', 'rule:reject-archived-publish', {
    businessRuleId: 'rule:reject-archived-publish',
    displayName: 'Reject archived publish (observed)',
  });
  const subjectAuth = subject('authorization-rule', 'rule:admin-only-publish', {
    businessRuleId: 'rule:admin-only-publish',
    displayName: 'Admin-only publish',
  });
  const subjectRequirement = subject('approved-requirement', 'req:only-draft-may-publish-v1', {
    requirementId: 'req:only-draft-may-publish-v1',
    displayName: 'Only Draft may be published',
  });
  const subjectUnassignedBiz = subject('business-rule', 'rule:orphan-editorial-guard', {
    businessRuleId: 'rule:orphan-editorial-guard',
    displayName: 'Unassigned business rule (no feature membership)',
  });
  const subjectAmbiguousA = subject('function', 'HelperA', {
    graphNodeId: 'func:HelperA',
    displayName: 'HelperA',
  });
  const subjectAmbiguousB = subject('function', 'HelperB', {
    graphNodeId: 'func:HelperB',
    displayName: 'HelperB',
  });

  // Evidence
  const evComponentTest = evidence({
    id: 'ev:ti-component-test',
    kind: 'test',
    file: 'web/src/features/admin/PublishForm.test.tsx',
    symbolName: 'renders publish button',
    contentHash: 'hash-component-test',
  });
  const evValidationTest = evidence({
    id: 'ev:ti-validation-test',
    kind: 'test',
    file: 'web/src/features/admin/PublishForm.test.tsx',
    symbolName: 'blocks empty title',
    contentHash: 'hash-validation-test',
  });
  const evHandlerTest = evidence({
    id: 'ev:ti-handler-test',
    kind: 'test',
    file: 'api.Tests/PublishContentHandlerTests.cs',
    symbolName: 'Publish_rejects_archived',
    contentHash: 'hash-handler-test',
  });
  const evBizTest = evidence({
    id: 'ev:ti-biz-test',
    kind: 'test',
    file: 'api.Tests/PublishContentHandlerTests.cs',
    symbolName: 'Publish_rejects_archived',
    contentHash: 'hash-biz-assert',
  });
  const evAuthTest = evidence({
    id: 'ev:ti-auth-test',
    kind: 'test',
    file: 'api.Tests/AuthorizationTests.cs',
    symbolName: 'Publish_requires_admin',
    contentHash: 'hash-auth-test',
  });
  const evMultiAssert = evidence({
    id: 'ev:ti-multi-assert',
    kind: 'test',
    file: 'api.Tests/PublishContentHandlerTests.cs',
    symbolName: 'Publish_success_sets_status_and_returns_ok',
    contentHash: 'hash-multi-assert',
  });
  const evMultiSubject = evidence({
    id: 'ev:ti-multi-subject',
    kind: 'test',
    file: 'web/src/features/admin/PublishForm.test.tsx',
    symbolName: 'submit calls publish API',
    contentHash: 'hash-multi-subject',
  });
  const evUnassigned = evidence({
    id: 'ev:ti-unassigned',
    kind: 'test',
    file: 'web/src/misc/smoke.test.ts',
    symbolName: 'app boots',
    contentHash: 'hash-unassigned',
  });
  const evAmbiguous = evidence({
    id: 'ev:ti-ambiguous',
    kind: 'test',
    file: 'api.Tests/AmbiguousHelperTests.cs',
    symbolName: 'Invokes_shared_helper',
    contentHash: 'hash-ambiguous',
  });
  const evParameterized = evidence({
    id: 'ev:ti-parameterized',
    kind: 'test',
    file: 'api.Tests/PublishContentHandlerTests.cs',
    symbolName: 'Rejects_invalid_status',
    contentHash: 'hash-parameterized',
  });
  const evImplRule = evidence({
    id: 'ev:ti-impl-rule',
    kind: 'symbol',
    file: 'api/Admin/PublishContentHandler.cs',
    symbolName: 'Handle',
    contentHash: 'hash-impl-archived',
    note: 'Observed: Archived content returns BadRequest',
  });
  const evHistoricalFail = evidence({
    id: 'ev:ti-historical-fail',
    kind: 'test',
    file: 'api.Tests/PublishContentHandlerTests.cs',
    symbolName: 'Publish_rejects_archived',
    contentHash: 'hash-historical',
    freshness: 'stale',
    note: 'Historical failure excerpt — manually constructed',
    untrustedSourceData: true,
    redactedExcerpt: '[redacted failure message]',
    redacted: true,
  });

  const allEvidence = [
    evComponentTest,
    evValidationTest,
    evHandlerTest,
    evBizTest,
    evAuthTest,
    evMultiAssert,
    evMultiSubject,
    evUnassigned,
    evAmbiguous,
    evParameterized,
    evImplRule,
    evHistoricalFail,
  ];

  // Test cases
  const tcComponent = testCase({
    framework: 'vitest',
    suiteId: webSuiteId,
    name: 'renders publish button',
    file: 'web/src/features/admin/PublishForm.test.tsx',
    symbolName: 'renders publish button',
    evidenceIds: [evComponentTest.id],
    subjectRefIds: [subjectComponent.id],
    proposedTestLevel: 'COMPONENT',
  });
  const tcValidation = testCase({
    framework: 'vitest',
    suiteId: webSuiteId,
    name: 'blocks empty title',
    file: 'web/src/features/admin/PublishForm.test.tsx',
    symbolName: 'blocks empty title',
    evidenceIds: [evValidationTest.id],
    subjectRefIds: [subjectValidation.id],
    proposedTestLevel: 'COMPONENT',
  });
  const tcHandler = testCase({
    framework: 'xunit',
    suiteId: apiSuiteId,
    name: 'Publish_rejects_archived',
    file: 'api.Tests/PublishContentHandlerTests.cs',
    symbolName: 'Publish_rejects_archived',
    evidenceIds: [evHandlerTest.id, evBizTest.id],
    subjectRefIds: [subjectHandler.id, subjectBizRule.id, subjectRequirement.id],
    proposedTestLevel: 'UNIT',
    analysisLimitations: [
      'Associated with approved requirement but verifies only Archived rejection — not full Draft-only publish rule',
    ],
  });
  const tcAuth = testCase({
    framework: 'xunit',
    suiteId: authSuiteId,
    name: 'Publish_requires_admin',
    file: 'api.Tests/AuthorizationTests.cs',
    symbolName: 'Publish_requires_admin',
    evidenceIds: [evAuthTest.id],
    subjectRefIds: [subjectAuth.id, subjectApi.id],
    proposedTestLevel: 'UNIT',
  });
  const tcMultiAssert = testCase({
    framework: 'xunit',
    suiteId: apiSuiteId,
    name: 'Publish_success_sets_status_and_returns_ok',
    file: 'api.Tests/PublishContentHandlerTests.cs',
    symbolName: 'Publish_success_sets_status_and_returns_ok',
    evidenceIds: [evMultiAssert.id],
    subjectRefIds: [subjectHandler.id],
    proposedTestLevel: 'UNIT',
  });
  const tcMultiSubject = testCase({
    framework: 'vitest',
    suiteId: webSuiteId,
    name: 'submit calls publish API',
    file: 'web/src/features/admin/PublishForm.test.tsx',
    symbolName: 'submit calls publish API',
    evidenceIds: [evMultiSubject.id],
    subjectRefIds: [subjectComponent.id, subjectApi.id],
    proposedTestLevel: 'COMPONENT',
  });
  const tcUnassigned = testCase({
    framework: 'vitest',
    suiteId: undefined,
    name: 'app boots',
    file: 'web/src/misc/smoke.test.ts',
    symbolName: 'app boots',
    evidenceIds: [evUnassigned.id],
    subjectRefIds: [],
    proposedTestLevel: 'UNKNOWN',
    analysisLimitations: ['No subject association'],
  });
  const tcAmbiguous = testCase({
    framework: 'xunit',
    suiteId: apiSuiteId,
    name: 'Invokes_shared_helper',
    file: 'api.Tests/AmbiguousHelperTests.cs',
    symbolName: 'Invokes_shared_helper',
    evidenceIds: [evAmbiguous.id],
    subjectRefIds: [subjectAmbiguousA.id, subjectAmbiguousB.id],
    proposedTestLevel: 'UNIT',
    discoveryStatus: 'ambiguous-identity',
    analysisLimitations: ['Call target ambiguous between HelperA and HelperB'],
  });
  // Duplicate display name in a different suite — distinct logical identity
  const tcDuplicateName = testCase({
    framework: 'xunit',
    suiteId: authSuiteId,
    name: 'Publish_rejects_archived',
    file: 'api.Tests/AuthorizationTests.cs',
    symbolName: 'Publish_rejects_archived',
    evidenceIds: [evAuthTest.id],
    subjectRefIds: [subjectAuth.id],
    proposedTestLevel: 'UNIT',
    analysisLimitations: ['Same method name as handler suite test; suite distinguishes identity'],
  });
  const tcParameterized = testCase({
    framework: 'xunit',
    suiteId: apiSuiteId,
    name: 'Rejects_invalid_status',
    file: 'api.Tests/PublishContentHandlerTests.cs',
    symbolName: 'Rejects_invalid_status',
    evidenceIds: [evParameterized.id],
    subjectRefIds: [subjectHandler.id],
    proposedTestLevel: 'UNIT',
    parameterized: {
      isParameterized: true,
      theoryOrEachLabel: 'InlineData',
      parameterNames: ['status'],
      parameterShapeFingerprint: 'string:status',
      caseCountKnown: 3,
    },
  });

  const testCases: TestCaseRecord[] = [
    tcComponent,
    tcValidation,
    tcHandler,
    tcAuth,
    tcMultiAssert,
    tcMultiSubject,
    tcUnassigned,
    tcAmbiguous,
    tcDuplicateName,
    tcParameterized,
  ];

  // Assertions
  const a1 = assertion(tcComponent.id, 'ui-behavior', 0, {
    expectedUiBehavior: 'Publish button visible',
    evidenceIds: [evComponentTest.id],
  });
  const a2 = assertion(tcValidation.id, 'validation', 0, {
    expectedValueOrCondition: 'title non-empty',
    polarity: 'negative',
    evidenceIds: [evValidationTest.id],
  });
  const a3 = assertion(tcHandler.id, 'http-status', 0, {
    expectedHttpStatus: 400,
    expectedState: 'Archived',
    evidenceIds: [evHandlerTest.id],
  });
  const a4 = assertion(tcHandler.id, 'state', 1, {
    expectedState: 'remains Archived',
    evidenceIds: [evBizTest.id],
  });
  const a5 = assertion(tcAuth.id, 'authorization', 0, {
    expectedHttpStatus: 403,
    evidenceIds: [evAuthTest.id],
  });
  const a6 = assertion(tcMultiAssert.id, 'http-status', 0, {
    expectedHttpStatus: 200,
    evidenceIds: [evMultiAssert.id],
  });
  const a7 = assertion(tcMultiAssert.id, 'state', 1, {
    expectedState: 'Published',
    evidenceIds: [evMultiAssert.id],
  });
  const a8 = assertion(tcMultiSubject.id, 'mock-interaction', 0, {
    expectedMockInteraction: 'POST /api/admin/content/{id}/publish',
    evidenceIds: [evMultiSubject.id],
  });
  const a9 = assertion(tcUnassigned.id, 'truthiness', 0, {
    expectedValueOrCondition: 'root renders',
    evidenceIds: [evUnassigned.id],
  });
  const a10 = assertion(tcAmbiguous.id, 'unresolved', 0, {
    unresolvedReason: 'Cannot determine which helper is asserted',
    analysisClassification: 'unresolved-semantics',
    evidenceIds: [evAmbiguous.id],
  });
  const a11 = assertion(tcParameterized.id, 'http-status', 0, {
    expectedHttpStatus: 400,
    evidenceIds: [evParameterized.id],
  });
  const a12 = assertion(tcDuplicateName.id, 'authorization', 0, {
    expectedHttpStatus: 403,
    evidenceIds: [evAuthTest.id],
  });

  const assertions: TestAssertionRecord[] = [
    a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12,
  ];

  // Wire assertion ids onto test cases
  const byTest = new Map<string, string[]>();
  for (const a of assertions) {
    const list = byTest.get(a.testCaseId) ?? [];
    list.push(a.id);
    byTest.set(a.testCaseId, list);
  }
  const wiredCases = testCases.map((tc) => ({
    ...tc,
    assertionIds: byTest.get(tc.id) ?? [],
  }));

  const suites: TestSuiteRecord[] = [
    {
      id: webSuiteId,
      revision: 1,
      name: 'PublishForm',
      framework: 'vitest',
      projectId: FIXTURE_PROJECT_ID,
      file: 'web/src/features/admin/PublishForm.test.tsx',
      testCaseIds: wiredCases.filter((t) => t.suiteId === webSuiteId).map((t) => t.id),
    },
    {
      id: apiSuiteId,
      revision: 1,
      name: 'PublishContentHandlerTests',
      framework: 'xunit',
      projectId: FIXTURE_PROJECT_ID,
      file: 'api.Tests/PublishContentHandlerTests.cs',
      testCaseIds: wiredCases.filter((t) => t.suiteId === apiSuiteId).map((t) => t.id),
    },
    {
      id: authSuiteId,
      revision: 1,
      name: 'AuthorizationTests',
      framework: 'xunit',
      projectId: FIXTURE_PROJECT_ID,
      file: 'api.Tests/AuthorizationTests.cs',
      testCaseIds: wiredCases.filter((t) => t.suiteId === authSuiteId).map((t) => t.id),
    },
  ];

  const subjects: TestSubjectReference[] = [
    subjectComponent,
    subjectValidation,
    subjectHandler,
    subjectApi,
    subjectBizRule,
    subjectAuth,
    subjectRequirement,
    subjectUnassignedBiz,
    subjectAmbiguousA,
    subjectAmbiguousB,
  ];

  const associations: TestAssociationRecord[] = [
    assoc(tcComponent.id, subjectComponent.id, 'DIRECT_STATIC_EVIDENCE', 'Component under test import', [
      evComponentTest.id,
    ]),
    assoc(tcValidation.id, subjectValidation.id, 'INFERRED', 'Asserts title validation UX', [
      evValidationTest.id,
    ]),
    assoc(tcHandler.id, subjectHandler.id, 'DIRECT_STATIC_EVIDENCE', 'Handler type under test', [
      evHandlerTest.id,
    ]),
    assoc(tcHandler.id, subjectBizRule.id, 'DIRECT_STATIC_EVIDENCE', 'Asserts archived rejection', [
      evBizTest.id,
    ]),
    // Partial requirement association — does NOT satisfy the broader Draft-only rule
    assoc(
      tcHandler.id,
      subjectRequirement.id,
      'PROPOSED',
      'Test covers Archived rejection only; Published-state criterion unverified',
      [evHandlerTest.id],
      {
        analysisLimitations: [
          'Must not treat requirement as satisfied',
          'Published-state outcome still requires verification',
        ],
      },
    ),
    assoc(tcAuth.id, subjectAuth.id, 'DIRECT_STATIC_EVIDENCE', 'Authorization assertion', [
      evAuthTest.id,
    ]),
    assoc(tcAuth.id, subjectApi.id, 'INDIRECT_STATIC_EVIDENCE', 'API operation under auth gate', [
      evAuthTest.id,
    ]),
    assoc(tcMultiAssert.id, subjectHandler.id, 'DIRECT_STATIC_EVIDENCE', 'Handler success path', [
      evMultiAssert.id,
    ]),
    assoc(tcMultiSubject.id, subjectComponent.id, 'DIRECT_STATIC_EVIDENCE', 'Form submit', [
      evMultiSubject.id,
    ]),
    assoc(tcMultiSubject.id, subjectApi.id, 'DIRECT_STATIC_EVIDENCE', 'Mocked API call', [
      evMultiSubject.id,
    ]),
    assoc(tcAmbiguous.id, subjectAmbiguousA.id, 'AMBIGUOUS', 'Possible HelperA target', [
      evAmbiguous.id,
    ]),
    assoc(tcAmbiguous.id, subjectAmbiguousB.id, 'AMBIGUOUS', 'Possible HelperB target', [
      evAmbiguous.id,
    ]),
    assoc(tcDuplicateName.id, subjectAuth.id, 'DIRECT_STATIC_EVIDENCE', 'Auth suite duplicate-named test', [
      evAuthTest.id,
    ]),
    assoc(tcParameterized.id, subjectHandler.id, 'DIRECT_STATIC_EVIDENCE', 'Theory cases', [
      evParameterized.id,
    ]),
    // Unassigned business rule association without feature membership
    assoc(
      tcValidation.id,
      subjectUnassignedBiz.id,
      'UNRESOLVED',
      'Business rule has no feature membership; association kept',
      [evValidationTest.id],
      { reviewStatus: 'unresolved' },
    ),
  ];

  const evidenceLinks: TestEvidenceReference[] = allEvidence.map((e) => ({
    id: testEvidenceLinkLogicalId({ evidenceId: e.id, role: 'identity' }),
    evidenceId: e.id,
    role: 'identity' as const,
  }));

  const scenario: TestScenarioRecord = {
    id: testScenarioLogicalId({
      origin: 'human-approved-requirement',
      title: 'Draft-only publish including Published rejection',
      relatedRequirementIds: ['req:only-draft-may-publish-v1'],
    }),
    revision: 1,
    title: 'Draft-only publish including Published rejection',
    origin: 'human-approved-requirement',
    relatedBusinessRuleIds: ['rule:reject-archived-publish'],
    relatedRequirementIds: ['req:only-draft-may-publish-v1'],
    relatedImplementationEvidenceIds: [evImplRule.id],
    preconditions: ['Content exists', 'Actor is Admin'],
    actor: 'Admin',
    input: 'Content in Published state',
    trigger: 'Publish',
    expectedOutcome: 'Rejected — only Draft may publish',
    rejectedOutcome: 'Content becomes Published again',
    boundaryConditions: ['Archived rejection already tested; Published still open'],
    riskDimensions: ['state-transitions', 'workflow-correctness'],
    proposedTestLevel: 'UNIT',
    associatedTestCaseIds: [tcHandler.id],
    reviewStatus: 'proposed',
    analysisLimitations: [
      'Proposed scenario is not an approved requirement',
      'Existing test does not cover Published-state rejection',
    ],
    normativeStatus: 'not-a-requirement',
  };

  const historicalExecution: TestExecutionReference = {
    id: testExecutionLogicalId({
      testRunId: 'run:historical-2026-11-01',
      testCaseId: tcHandler.id,
    }),
    testRunId: 'run:historical-2026-11-01',
    testCaseId: tcHandler.id,
    sourceSnapshotId: FIXTURE_SOURCE_SNAPSHOT_ID,
    framework: 'xunit',
    selection: 'PublishContentHandlerTests.Publish_rejects_archived',
    environment: 'ci-historical-fixture',
    status: 'FAILED',
    durationMs: 42,
    failureEvidenceIds: [evHistoricalFail.id],
    executedAt: '2026-11-01T12:00:00.000Z',
    runnerProvenance: 'manually-constructed-historical-reference',
    executionLimitations: ['Not produced by F10.1; foundation contract sample only'],
    manuallyConstructed: true,
  };

  const unresolvedComparisonDiagnostic = {
    id: 'diag:ti-unresolved-comparison',
    severity: 'warning' as const,
    code: 'UNRESOLVED_REQUIREMENT_ASSERTION_COMPARISON',
    message:
      'Cannot conclude requirement satisfaction: assertion covers Archived→BadRequest only; approved requirement also requires Published rejection',
    testCaseId: tcHandler.id,
    subjectRefId: subjectRequirement.id,
    analysisLimitations: ['Semantic comparison unsupported in F10.1'],
  };

  const ambiguousCount = associations.filter((a) => a.classification === 'AMBIGUOUS').length;
  const unassignedCount = wiredCases.filter((t) => {
    const assocs = associations.filter(
      (a) => a.testCaseId === t.id && a.classification !== 'REJECTED',
    );
    return assocs.length === 0 && t.subjectRefIds.length === 0;
  }).length;

  const snapshot: TestIntelligenceSnapshot = {
    schemaVersion: '1.0.0',
    identity: {
      projectId: FIXTURE_PROJECT_ID,
      sourceSnapshotId: FIXTURE_SOURCE_SNAPSHOT_ID,
      sourceSnapshotContentHash: FIXTURE_SOURCE_SNAPSHOT_CONTENT_HASH,
    },
    compatibility: {
      graphSchemaVersion: '1.1.0',
      documentationSchemaVersion: '1.0.0',
      sourceChunkSchemaVersion: '1.0.0',
      analyzerCompatibilityNotes: [
        'F10.1 foundation fixture — manually constructed records',
        'Roslyn test observations exist separately; not claimed as F10 discovery',
      ],
    },
    configuration: {
      includeManuallyConstructed: true,
      frameworks,
      notes: ['All test records in this fixture are manually constructed'],
    },
    completeness: {
      staticDiscovery: 'fixture-only',
      assertionExtraction: 'fixture-only',
      associations: 'fixture-only',
      execution: 'historical-refs-only',
      limitations: [
        'No automatic discovery',
        'No assertion extraction engine',
        'No target application test execution',
      ],
    },
    frameworks,
    suites,
    testCases: wiredCases,
    assertions,
    subjects,
    evidenceLinks,
    evidence: allEvidence,
    associations,
    scenarios: [scenario],
    executionReferences: [historicalExecution],
    diagnostics: [unresolvedComparisonDiagnostic],
    coverage: {
      facets: {
        'test-inventory': { present: true, count: wiredCases.length },
        'static-associations': { present: true, count: associations.length },
        'assertion-evidence': { present: true, count: assertions.length },
        'scenario-association': { present: true, count: 1 },
        'requirement-traceability': {
          present: true,
          count: 1,
          notes: 'Traceability present; satisfaction unverified',
        },
        'execution-results': {
          present: true,
          count: 1,
          notes: 'Historical manually constructed ref only',
        },
        'instrumented-code-coverage': { present: false },
        'mutation-testing': { present: false },
        'requirement-satisfaction': {
          present: false,
          notes: 'Never claimed from associations',
        },
      },
      forbiddenClaims: {
        featureFullyTested: false,
        requirementSatisfied: false,
        businessRuleCompletelyCovered: false,
        associatedTestPasses: false,
        aggregateCoveragePercent: null,
      },
    },
    summary: {
      suiteCount: suites.length,
      testCaseCount: wiredCases.length,
      assertionCount: assertions.length,
      associationCount: associations.length,
      unassignedTestCount: unassignedCount,
      ambiguousAssociationCount: ambiguousCount,
      scenarioCount: 1,
      executionReferenceCount: 1,
      manuallyConstructedRecordCount: wiredCases.length,
      frameworkIds: ['vitest', 'react-testing-library', 'xunit'],
      notes: [
        'Manually constructed foundation fixture',
        'Requirement req:only-draft-may-publish-v1 is NOT represented as satisfied',
      ],
    },
    approvedRequirementSnapshots: [
      {
        id: 'req:only-draft-may-publish-v1',
        revision: 1,
        statement: 'Only Draft content may be published.',
        acceptanceCriteria: [
          'Archived content is rejected',
          'Published content is rejected',
          'Draft content may be published by Admin',
        ],
        status: 'approved',
      },
    ],
    observedImplementationRules: [
      {
        id: 'rule:reject-archived-publish',
        description: 'Archived content is rejected with BadRequest on publish.',
        observationClassification: 'observed',
        approvalStatus: 'not-applicable',
      },
    ],
  };

  return snapshot;
}

export function buildFoundationTestIntelligenceArtifact(): TestIntelligenceArtifact {
  return {
    snapshot: buildFoundationTestIntelligenceSnapshot(),
    executionMetadata: {
      analyzedAt: '2026-12-05T00:00:00.000Z',
      durationMs: 0,
      host: 'fixture',
    },
  };
}

function subject(
  kind: TestSubjectReference['kind'],
  canonicalId: string,
  extra: Partial<TestSubjectReference> = {},
): TestSubjectReference {
  return {
    id: testSubjectLogicalId({ kind, canonicalId }),
    kind,
    canonicalId,
    ...extra,
  };
}

function testCase(input: {
  framework: TestCaseRecord['framework'];
  suiteId?: string;
  name: string;
  file: string;
  symbolName: string;
  evidenceIds: readonly string[];
  subjectRefIds: readonly string[];
  proposedTestLevel?: TestCaseRecord['proposedTestLevel'];
  parameterized?: TestCaseRecord['parameterized'];
  discoveryStatus?: TestCaseRecord['discoveryStatus'];
  analysisLimitations?: readonly string[];
}): TestCaseRecord {
  const suiteLogicalKey = input.suiteId;
  const logicalKey = testCaseLogicalKey({
    framework: input.framework,
    projectId: FIXTURE_PROJECT_ID,
    suiteLogicalKey,
    testName: input.name,
    file: input.file,
    parameterizedShapeFingerprint: input.parameterized?.parameterShapeFingerprint,
  });
  return {
    id: testCaseLogicalId({
      framework: input.framework,
      projectId: FIXTURE_PROJECT_ID,
      suiteLogicalKey,
      testName: input.name,
      file: input.file,
      parameterizedShapeFingerprint: input.parameterized?.parameterShapeFingerprint,
    }),
    revision: 1,
    logicalKey,
    name: input.name,
    framework: input.framework,
    projectId: FIXTURE_PROJECT_ID,
    suiteId: input.suiteId,
    file: input.file,
    symbolName: input.symbolName,
    span: { startLine: 1, startColumn: 1, endLine: 20, endColumn: 1 },
    contentHash: `content:${input.symbolName}`,
    sourceSnapshotId: FIXTURE_SOURCE_SNAPSHOT_ID,
    parameterized: input.parameterized,
    discoveryStatus: input.discoveryStatus ?? 'manually-constructed',
    assertionIds: [],
    subjectRefIds: input.subjectRefIds,
    evidenceIds: input.evidenceIds,
    coverageClaim: 'discovered-only',
    proposedTestLevel: input.proposedTestLevel,
    analysisLimitations: [
      'Manually constructed — not automatic discovery',
      ...(input.analysisLimitations ?? []),
    ],
  };
}

function assertion(
  testCaseId: string,
  category: TestAssertionRecord['category'],
  ordinal: number,
  extra: Partial<TestAssertionRecord> = {},
): TestAssertionRecord {
  return {
    id: testAssertionLogicalId({
      testCaseId,
      category,
      target: extra.target,
      expectedFingerprint: extra.expectedValueOrCondition ?? String(extra.expectedHttpStatus ?? ''),
      ordinal,
    }),
    testCaseId,
    category,
    polarity: extra.polarity ?? 'positive',
    evidenceIds: extra.evidenceIds ?? [],
    analysisClassification: extra.analysisClassification ?? 'manually-constructed',
    ...extra,
  };
}

function assoc(
  testCaseId: string,
  subjectRefId: string,
  classification: TestAssociationRecord['classification'],
  reason: string,
  evidenceIds: readonly string[],
  extra: Partial<TestAssociationRecord> = {},
): TestAssociationRecord {
  return {
    id: testAssociationLogicalId({ testCaseId, subjectRefId, classification }),
    testCaseId,
    subjectRefId,
    classification,
    reviewStatus: extra.reviewStatus ?? 'not-reviewed',
    reason,
    evidenceIds,
    sourceSnapshotId: FIXTURE_SOURCE_SNAPSHOT_ID,
    freshness: 'current',
    satisfactionClaim: 'unverified',
    ...extra,
  };
}
