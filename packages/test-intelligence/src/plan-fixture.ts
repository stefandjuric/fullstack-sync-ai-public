import type { EvidenceReference } from '@fssync/docs';
import {
  COMPATIBLE_DOCUMENTATION_SCHEMA_VERSION,
  COMPATIBLE_GRAPH_SCHEMA_VERSION,
  COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
  TEST_INTELLIGENCE_SCHEMA_VERSION,
} from './schema-version.js';
import { TEST_GAP_SCHEMA_VERSION, type DerivedGapScenario, type TestGapFinding, type TestGapReport } from './gap-types.js';
import {
  TEST_IMPACT_SCHEMA_VERSION,
  type TestImpactFinding,
  type TestImpactReport,
  type TestSelectionRecommendation,
} from './impact-types.js';
import type {
  TestAssertionRecord,
  TestAssociationRecord,
  TestCaseRecord,
  TestIntelligenceSnapshot,
  TestSubjectReference,
} from './types.js';

export const PLAN_PROJECT_ID = 'fixture-test-intelligence-planning';
export const PLAN_SOURCE_SNAPSHOT_ID = 'snap:plan-eval-1';
export const PLAN_SOURCE_SNAPSHOT_HASH = 'hash:plan-eval-1';
export const PLAN_DOCS_SNAPSHOT_ID = 'docs:plan-eval-1';

function testCase(
  partial: Omit<
    TestCaseRecord,
    | 'revision'
    | 'logicalKey'
    | 'coverageClaim'
    | 'sourceSnapshotId'
    | 'projectId'
    | 'framework'
    | 'discoveryStatus'
  > &
    Partial<Pick<TestCaseRecord, 'framework' | 'discoveryStatus' | 'parameterized' | 'staticModifiers' | 'proposedTestLevel'>>,
): TestCaseRecord {
  return {
    revision: 1,
    logicalKey: partial.id,
    coverageClaim: 'discovered-only',
    sourceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
    projectId: PLAN_PROJECT_ID,
    framework: partial.framework ?? 'vitest',
    discoveryStatus: partial.discoveryStatus ?? 'manually-constructed',
    ...partial,
  };
}

function assertion(
  partial: Omit<TestAssertionRecord, 'analysisClassification' | 'polarity'> &
    Partial<Pick<TestAssertionRecord, 'analysisClassification' | 'polarity'>>,
): TestAssertionRecord {
  return {
    polarity: 'positive',
    analysisClassification: 'manually-constructed',
    ...partial,
  };
}

function assoc(
  partial: Omit<TestAssociationRecord, 'satisfactionClaim' | 'reviewStatus' | 'sourceSnapshotId' | 'freshness'> &
    Partial<Pick<TestAssociationRecord, 'reviewStatus' | 'sourceSnapshotId' | 'freshness' | 'originalSourceSnapshotId'>>,
): TestAssociationRecord {
  return {
    reviewStatus: 'not-reviewed',
    sourceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
    satisfactionClaim: 'unverified',
    ...partial,
    freshness: partial.freshness ?? 'current',
  };
}

function sub(
  id: string,
  kind: TestSubjectReference['kind'],
  canonicalId: string,
  extra?: Partial<TestSubjectReference>,
): TestSubjectReference {
  return { id, kind, canonicalId, ...extra };
}

function scenario(partial: DerivedGapScenario): DerivedGapScenario {
  return partial;
}

function finding(
  partial: Omit<TestGapFinding, 'satisfactionClaim' | 'executionStatusClaim'> &
    Partial<Pick<TestGapFinding, 'satisfactionClaim' | 'executionStatusClaim'>>,
): TestGapFinding {
  return {
    ...partial,
    satisfactionClaim: 'unverified',
    executionStatusClaim: null,
  };
}

/**
 * Isolated F10.6 planning-evaluation fixture (manually constructed).
 * Distinct from analyzer-derived end-to-end evaluation.
 */
export function buildPlanningEvaluationFixture(): {
  readonly snapshot: TestIntelligenceSnapshot;
  readonly gapReport: TestGapReport;
  readonly impactReport: TestImpactReport;
  readonly evidence: EvidenceReference[];
  readonly kind: 'isolated-manual';
} {
  const subjects: TestSubjectReference[] = [
    sub('subj:calc', 'function', 'calc:add', { displayName: 'add' }),
    sub('subj:ui', 'react-component', 'ui:Editor', { displayName: 'Editor' }),
    sub('subj:api', 'api-operation', 'POST /api/items'),
    sub('subj:authz-pred', 'function', 'authz:canPublish', { displayName: 'canPublish' }),
    sub('subj:authz-endpoint', 'api-operation', 'POST /api/publish'),
    sub('subj:persist', 'persistence-behavior', 'repo:SaveAsync', { displayName: 'SaveAsync' }),
    sub('subj:rule-orphan', 'business-rule', 'rule:orphan-editorial-guard', {
      businessRuleId: 'rule:orphan-editorial-guard',
    }),
    sub('subj:rule-min', 'business-rule', 'rule:title-min-length', {
      businessRuleId: 'rule:title-min-length',
    }),
    sub('subj:rule-new', 'business-rule', 'rule:independent-business', {
      businessRuleId: 'rule:independent-business',
    }),
    sub('subj:shared-helper', 'function', 'helper:normalize', { displayName: 'normalize' }),
  ];

  const tests: TestCaseRecord[] = [
    testCase({
      id: 'tc:run-existing',
      name: 'runs when source changes',
      file: 'tests/run-existing.test.ts',
      symbolName: 'runs when source changes',
      assertionIds: ['as:run-1'],
      subjectRefIds: ['subj:calc'],
      evidenceIds: ['ev:plan-run'],
      proposedTestLevel: 'UNIT',
    }),
    testCase({
      id: 'tc:matching',
      name: 'matching assertion evidence',
      file: 'tests/matching.test.ts',
      symbolName: 'matching assertion evidence',
      assertionIds: ['as:match-1'],
      subjectRefIds: ['subj:rule-min'],
      evidenceIds: ['ev:plan-match'],
      proposedTestLevel: 'UNIT',
    }),
    testCase({
      id: 'tc:extendable',
      name: 'partial coverage of title rule',
      file: 'tests/extendable.test.ts',
      symbolName: 'partial coverage of title rule',
      assertionIds: ['as:extend-1'],
      subjectRefIds: ['subj:rule-min'],
      evidenceIds: ['ev:plan-extend'],
      proposedTestLevel: 'UNIT',
    }),
    testCase({
      id: 'tc:param-static',
      name: 'parameterized title lengths',
      file: 'tests/param-static.test.ts',
      symbolName: 'parameterized title lengths',
      assertionIds: ['as:param-1'],
      subjectRefIds: ['subj:rule-min'],
      evidenceIds: ['ev:plan-param'],
      proposedTestLevel: 'UNIT',
      parameterized: {
        isParameterized: true,
        theoryOrEachLabel: 'each',
        parameterNames: ['length'],
        parameterShapeFingerprint: 'length:number',
        caseCountKnown: 2,
      },
    }),
    testCase({
      id: 'tc:param-dynamic',
      name: 'parameterized from dynamic source',
      file: 'tests/param-dynamic.test.ts',
      symbolName: 'parameterized from dynamic source',
      assertionIds: ['as:param-dyn-1'],
      subjectRefIds: ['subj:rule-min'],
      evidenceIds: ['ev:plan-param-dyn'],
      proposedTestLevel: 'UNIT',
      parameterized: {
        isParameterized: true,
        unresolvedReason: 'Dynamic parameter provider not statically resolved',
      },
    }),
    testCase({
      id: 'tc:skipped',
      name: 'skipped change-related test',
      file: 'tests/skipped.test.ts',
      symbolName: 'skipped change-related test',
      assertionIds: ['as:skip-1'],
      subjectRefIds: ['subj:calc'],
      evidenceIds: ['ev:plan-skip'],
      proposedTestLevel: 'UNIT',
      staticModifiers: { skipped: true },
    }),
    testCase({
      id: 'tc:removed',
      name: 'removed test declaration',
      file: 'tests/removed.test.ts',
      symbolName: 'removed test declaration',
      assertionIds: [],
      subjectRefIds: ['subj:calc'],
      evidenceIds: ['ev:plan-removed'],
      proposedTestLevel: 'UNIT',
    }),
    testCase({
      id: 'tc:fe-enforce',
      name: 'frontend publish button disabled',
      file: 'tests/fe-enforce.test.tsx',
      symbolName: 'frontend publish button disabled',
      assertionIds: ['as:fe-1'],
      subjectRefIds: ['subj:ui'],
      evidenceIds: ['ev:plan-fe'],
      proposedTestLevel: 'COMPONENT',
    }),
    testCase({
      id: 'tc:be-enforce',
      name: 'backend publish authorization',
      file: 'tests/be-enforce.test.ts',
      symbolName: 'backend publish authorization',
      assertionIds: ['as:be-1'],
      subjectRefIds: ['subj:authz-endpoint'],
      evidenceIds: ['ev:plan-be'],
      proposedTestLevel: 'INTEGRATION',
      framework: 'xunit',
    }),
    testCase({
      id: 'tc:owner-a',
      name: 'owner may edit',
      file: 'tests/owner-a.test.ts',
      symbolName: 'owner may edit',
      assertionIds: ['as:owner-a'],
      subjectRefIds: ['subj:authz-pred'],
      evidenceIds: ['ev:plan-owner-a'],
      proposedTestLevel: 'UNIT',
    }),
    testCase({
      id: 'tc:owner-b',
      name: 'non-owner denied',
      file: 'tests/owner-b.test.ts',
      symbolName: 'non-owner denied',
      assertionIds: ['as:owner-b'],
      subjectRefIds: ['subj:authz-pred'],
      evidenceIds: ['ev:plan-owner-b'],
      proposedTestLevel: 'UNIT',
    }),
    testCase({
      id: 'tc:shared-a',
      name: 'shared helper consumer A',
      file: 'tests/shared-a.test.ts',
      symbolName: 'shared helper consumer A',
      assertionIds: ['as:shared-a'],
      subjectRefIds: ['subj:shared-helper'],
      evidenceIds: ['ev:plan-shared-a'],
      proposedTestLevel: 'UNIT',
    }),
    testCase({
      id: 'tc:shared-b',
      name: 'shared helper consumer B',
      file: 'tests/shared-b.test.ts',
      symbolName: 'shared helper consumer B',
      assertionIds: ['as:shared-b'],
      subjectRefIds: ['subj:shared-helper'],
      evidenceIds: ['ev:plan-shared-b'],
      proposedTestLevel: 'UNIT',
    }),
    testCase({
      id: 'tc:stale',
      name: 'historically associated test',
      file: 'tests/stale.test.ts',
      symbolName: 'historically associated test',
      assertionIds: ['as:stale-1'],
      subjectRefIds: ['subj:rule-min'],
      evidenceIds: ['ev:plan-stale'],
      proposedTestLevel: 'UNIT',
    }),
    testCase({
      id: 'tc:conflict',
      name: 'asserts draft-only while requirement says archived-only',
      file: 'tests/conflict.test.ts',
      symbolName: 'asserts draft-only while requirement says archived-only',
      assertionIds: ['as:conflict-1'],
      subjectRefIds: ['subj:rule-min'],
      evidenceIds: ['ev:plan-conflict'],
      proposedTestLevel: 'UNIT',
    }),
  ];

  const assertions: TestAssertionRecord[] = [
    assertion({
      id: 'as:run-1',
      testCaseId: 'tc:run-existing',
      category: 'equality',
      target: 'result',
      expectedValueOrCondition: '3',
      evidenceIds: ['ev:plan-run'],
    }),
    assertion({
      id: 'as:match-1',
      testCaseId: 'tc:matching',
      category: 'equality',
      target: 'accepted',
      expectedValueOrCondition: 'true',
      evidenceIds: ['ev:plan-match'],
    }),
    assertion({
      id: 'as:extend-1',
      testCaseId: 'tc:extendable',
      category: 'equality',
      target: 'accepted',
      expectedValueOrCondition: 'true',
      evidenceIds: ['ev:plan-extend'],
    }),
    assertion({
      id: 'as:param-1',
      testCaseId: 'tc:param-static',
      category: 'equality',
      target: 'accepted',
      expectedValueOrCondition: 'true',
      evidenceIds: ['ev:plan-param'],
    }),
    assertion({
      id: 'as:param-dyn-1',
      testCaseId: 'tc:param-dynamic',
      category: 'equality',
      target: 'accepted',
      expectedValueOrCondition: 'true',
      evidenceIds: ['ev:plan-param-dyn'],
    }),
    assertion({
      id: 'as:skip-1',
      testCaseId: 'tc:skipped',
      category: 'equality',
      target: 'result',
      expectedValueOrCondition: '1',
      evidenceIds: ['ev:plan-skip'],
    }),
    assertion({
      id: 'as:fe-1',
      testCaseId: 'tc:fe-enforce',
      category: 'ui-behavior',
      target: 'disabled',
      expectedValueOrCondition: 'true',
      evidenceIds: ['ev:plan-fe'],
    }),
    assertion({
      id: 'as:be-1',
      testCaseId: 'tc:be-enforce',
      category: 'http-status',
      target: 'StatusCode',
      expectedValueOrCondition: '403',
      evidenceIds: ['ev:plan-be'],
    }),
    assertion({
      id: 'as:owner-a',
      testCaseId: 'tc:owner-a',
      category: 'equality',
      target: 'allowed',
      expectedValueOrCondition: 'true',
      evidenceIds: ['ev:plan-owner-a'],
    }),
    assertion({
      id: 'as:owner-b',
      testCaseId: 'tc:owner-b',
      category: 'equality',
      target: 'allowed',
      expectedValueOrCondition: 'false',
      evidenceIds: ['ev:plan-owner-b'],
    }),
    assertion({
      id: 'as:shared-a',
      testCaseId: 'tc:shared-a',
      category: 'equality',
      target: 'out',
      expectedValueOrCondition: 'x',
      evidenceIds: ['ev:plan-shared-a'],
    }),
    assertion({
      id: 'as:shared-b',
      testCaseId: 'tc:shared-b',
      category: 'equality',
      target: 'out',
      expectedValueOrCondition: 'y',
      evidenceIds: ['ev:plan-shared-b'],
    }),
    assertion({
      id: 'as:stale-1',
      testCaseId: 'tc:stale',
      category: 'equality',
      target: 'accepted',
      expectedValueOrCondition: 'true',
      evidenceIds: ['ev:plan-stale'],
    }),
    assertion({
      id: 'as:conflict-1',
      testCaseId: 'tc:conflict',
      category: 'equality',
      target: 'status',
      expectedValueOrCondition: 'Draft',
      evidenceIds: ['ev:plan-conflict'],
    }),
  ];

  const associations: TestAssociationRecord[] = [
    assoc({
      id: 'tassoc:run',
      testCaseId: 'tc:run-existing',
      subjectRefId: 'subj:calc',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Direct subject association',
      evidenceIds: ['ev:plan-run'],
      relationshipType: 'invokes-symbol',
    }),
    assoc({
      id: 'tassoc:match',
      testCaseId: 'tc:matching',
      subjectRefId: 'subj:rule-min',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Rule association',
      evidenceIds: ['ev:plan-match'],
      relationshipType: 'related-to-business-rule',
      assertionId: 'as:match-1',
    }),
    assoc({
      id: 'tassoc:extend',
      testCaseId: 'tc:extendable',
      subjectRefId: 'subj:rule-min',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Partial rule association',
      evidenceIds: ['ev:plan-extend'],
      relationshipType: 'related-to-business-rule',
      assertionId: 'as:extend-1',
    }),
    assoc({
      id: 'tassoc:param',
      testCaseId: 'tc:param-static',
      subjectRefId: 'subj:rule-min',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Parameterized rule association',
      evidenceIds: ['ev:plan-param'],
      relationshipType: 'related-to-business-rule',
      assertionId: 'as:param-1',
    }),
    assoc({
      id: 'tassoc:param-dyn',
      testCaseId: 'tc:param-dynamic',
      subjectRefId: 'subj:rule-min',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Dynamic parameterized association',
      evidenceIds: ['ev:plan-param-dyn'],
      relationshipType: 'related-to-business-rule',
      assertionId: 'as:param-dyn-1',
    }),
    assoc({
      id: 'tassoc:skip',
      testCaseId: 'tc:skipped',
      subjectRefId: 'subj:calc',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Skipped test association',
      evidenceIds: ['ev:plan-skip'],
      relationshipType: 'invokes-symbol',
    }),
    assoc({
      id: 'tassoc:fe',
      testCaseId: 'tc:fe-enforce',
      subjectRefId: 'subj:ui',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Frontend enforcement',
      evidenceIds: ['ev:plan-fe'],
      relationshipType: 'renders-component',
    }),
    assoc({
      id: 'tassoc:be',
      testCaseId: 'tc:be-enforce',
      subjectRefId: 'subj:authz-endpoint',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Backend enforcement',
      evidenceIds: ['ev:plan-be'],
      relationshipType: 'calls-api-operation',
    }),
    assoc({
      id: 'tassoc:owner-a',
      testCaseId: 'tc:owner-a',
      subjectRefId: 'subj:authz-pred',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Owner actor',
      evidenceIds: ['ev:plan-owner-a'],
      relationshipType: 'invokes-symbol',
    }),
    assoc({
      id: 'tassoc:owner-b',
      testCaseId: 'tc:owner-b',
      subjectRefId: 'subj:authz-pred',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Non-owner actor',
      evidenceIds: ['ev:plan-owner-b'],
      relationshipType: 'invokes-symbol',
    }),
    assoc({
      id: 'tassoc:shared-a',
      testCaseId: 'tc:shared-a',
      subjectRefId: 'subj:shared-helper',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Shared helper A',
      evidenceIds: ['ev:plan-shared-a'],
      relationshipType: 'invokes-symbol',
    }),
    assoc({
      id: 'tassoc:shared-b',
      testCaseId: 'tc:shared-b',
      subjectRefId: 'subj:shared-helper',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Shared helper B',
      evidenceIds: ['ev:plan-shared-b'],
      relationshipType: 'invokes-symbol',
    }),
    assoc({
      id: 'tassoc:stale',
      testCaseId: 'tc:stale',
      subjectRefId: 'subj:rule-min',
      classification: 'STALE',
      reason: 'Historical association',
      evidenceIds: ['ev:plan-stale'],
      relationshipType: 'related-to-business-rule',
      freshness: 'historical',
      originalSourceSnapshotId: 'snap:plan-eval-0',
      assertionId: 'as:stale-1',
    }),
    assoc({
      id: 'tassoc:conflict',
      testCaseId: 'tc:conflict',
      subjectRefId: 'subj:rule-min',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Conflicting expectation',
      evidenceIds: ['ev:plan-conflict'],
      relationshipType: 'related-to-business-rule',
      assertionId: 'as:conflict-1',
    }),
  ];

  const frameworks = [
    { id: 'vitest' as const, displayName: 'Vitest', supportStatus: 'model-only' as const },
    { id: 'xunit' as const, displayName: 'xUnit', supportStatus: 'model-only' as const },
  ];

  const evidenceRecords: EvidenceReference[] = [
    {
      id: 'ev:plan-run',
      kind: 'test',
      directness: 'direct',
      confidence: 'high',
      freshness: 'current',
      sourceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
      note: 'Planning fixture evidence',
    },
  ];

  const snapshot: TestIntelligenceSnapshot = {
    schemaVersion: TEST_INTELLIGENCE_SCHEMA_VERSION,
    identity: {
      projectId: PLAN_PROJECT_ID,
      sourceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
      sourceSnapshotContentHash: PLAN_SOURCE_SNAPSHOT_HASH,
    },
    compatibility: {
      graphSchemaVersion: COMPATIBLE_GRAPH_SCHEMA_VERSION,
      documentationSchemaVersion: COMPATIBLE_DOCUMENTATION_SCHEMA_VERSION,
      sourceChunkSchemaVersion: COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
      analyzerCompatibilityNotes: [
        'F10.6 isolated manual planning-evaluation fixture — not analyzer-derived inventory',
      ],
    },
    configuration: {
      includeManuallyConstructed: true,
      frameworks,
      notes: ['Isolated planning fixture — no target test execution'],
    },
    completeness: {
      staticDiscovery: 'fixture-only',
      assertionExtraction: 'fixture-only',
      associations: 'fixture-only',
      execution: 'none',
      limitations: [
        'Manually constructed planning-evaluation fixture',
        'No requirement satisfaction claims',
        'No test execution results',
      ],
    },
    frameworks,
    suites: [],
    testCases: tests,
    assertions,
    subjects,
    evidenceLinks: [],
    evidence: evidenceRecords,
    associations,
    scenarios: [],
    executionReferences: [],
    diagnostics: [],
    coverage: {
      facets: {
        'test-inventory': { present: true, count: tests.length },
        'assertion-evidence': { present: true, count: assertions.length },
        'static-associations': { present: true, count: associations.length },
        'scenario-association': { present: false, count: 0 },
        'requirement-traceability': { present: true },
        'execution-results': { present: false, count: 0 },
        'instrumented-code-coverage': { present: false },
        'mutation-testing': { present: false },
        'requirement-satisfaction': {
          present: false,
          notes: 'Never claimed from planning',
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
      suiteCount: 0,
      testCaseCount: tests.length,
      assertionCount: assertions.length,
      associationCount: associations.length,
      unassignedTestCount: 0,
      ambiguousAssociationCount: 0,
      scenarioCount: 0,
      executionReferenceCount: 0,
      manuallyConstructedRecordCount: tests.length,
      frameworkIds: ['vitest', 'xunit'],
      notes: ['F10.6 isolated planning fixture'],
    },
  };

  const derivedScenarios: DerivedGapScenario[] = [
    sc('sc:matching', 'Matching static assertion evidence', 'backend', 'rule:title-min-length', {
      authority: 'approved-expectation',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'accepted',
      input: 'length=3',
    }),
    sc('sc:extend', 'Missing state assertion that can extend existing test', 'backend', 'rule:title-min-length', {
      authority: 'approved-expectation',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'state=saved',
      input: 'length=3',
      missingNote: 'state',
    }),
    sc('sc:param', 'Compatible parameterized missing case', 'backend', 'rule:title-min-length', {
      authority: 'approved-expectation',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'accepted',
      input: 'length=4',
      missingNote: 'parameter-row',
    }),
    sc('sc:param-dyn', 'Dynamic parameter source requiring investigation', 'backend', 'rule:title-min-length', {
      authority: 'approved-expectation',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'accepted',
      input: 'length=dynamic',
      missingNote: 'parameter-row',
    }),
    sc('sc:new-rule', 'Missing independent business-rule scenario requiring a new test', 'backend', 'rule:independent-business', {
      authority: 'approved-expectation',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'accepted',
      input: 'flag=true',
    }),
    sc('sc:calc', 'Pure calculation suitable for a unit test', 'backend', 'calc:add', {
      authority: 'observed-implementation',
      origin: 'explicit-source-condition',
      expectedOrObservedOutcome: '3',
      input: '1+2',
      titleOverride: 'Pure calculation suitable for a unit test',
    }),
    sc('sc:ui', 'React UI behavior suitable for a component test', 'frontend', 'ui:Editor', {
      authority: 'observed-implementation',
      origin: 'explicit-source-condition',
      expectedOrObservedOutcome: 'rendered',
      input: 'click save',
      titleOverride: 'React UI behavior suitable for a component test',
    }),
    sc('sc:contract', 'API schema compatibility requiring contract verification', 'api-contract', 'POST /api/items', {
      authority: 'api-contract',
      origin: 'api-contract',
      expectedOrObservedOutcome: 'schema-compatible',
      input: 'request body',
      titleOverride: 'API schema compatibility requiring contract verification',
    }),
    sc('sc:authz-pred', 'Authorization predicate suitable for a unit test', 'backend', 'authz:canPublish', {
      authority: 'observed-implementation',
      origin: 'explicit-source-condition',
      expectedOrObservedOutcome: 'true',
      input: 'role=admin',
      titleOverride: 'Authorization predicate suitable for a unit test',
    }),
    sc('sc:authz-endpoint', 'Actual endpoint authorization enforcement requiring integration verification', 'backend', 'POST /api/publish', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: '403',
      input: 'unauthorized publish',
      titleOverride: 'Actual endpoint authorization enforcement requiring integration verification',
    }),
    sc('sc:mock-persist', 'Mock repository assertion insufficient for real persistence verification', 'mock-interaction', 'repo:SaveAsync', {
      authority: 'observed-implementation',
      origin: 'explicit-source-condition',
      expectedOrObservedOutcome: 'persisted',
      input: 'save',
      titleOverride: 'Mock repository assertion insufficient for real persistence verification',
    }),
    sc('sc:db-tx', 'Database transaction behavior requiring integration verification', 'persistence', 'repo:SaveAsync', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: 'committed',
      input: 'transaction',
      titleOverride: 'Database transaction behavior requiring integration verification',
    }),
    sc('sc:e2e-required', 'Cross-layer workflow requiring an E2E test', 'unknown', 'workflow:publish', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: 'published end-to-end',
      input: 'user publishes',
      titleOverride: 'Cross-layer workflow requiring an E2E test (e2e required)',
    }),
    sc('sc:e2e-not-needed', 'Cross-layer feature adequately verifiable without additional E2E tests', 'backend', 'workflow:local', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: 'ok',
      input: 'local steps',
      titleOverride: 'Cross-layer feature adequately verifiable without additional E2E tests',
    }),
    sc('sc:conflict', 'Approved requirement versus conflicting existing assertion', 'backend', 'rule:title-min-length', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: 'Archived',
      input: 'status',
      relatedRequirementIds: ['req:status-policy'],
      relatedRequirementRevision: 2,
    }),
    sc('sc:impl-div', 'Observed implementation versus approved expectation divergence', 'backend', 'rule:independent-business', {
      authority: 'observed-implementation',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'observed-differs',
      input: 'flag=false',
      relatedRequirementIds: ['req:independent'],
      relatedRequirementRevision: 1,
    }),
    sc('sc:nl', 'Natural-language-only requirement requiring review', 'unknown', 'req:nl-only', {
      authority: 'approved-expectation',
      origin: 'approved-natural-language-requirement',
      expectedOrObservedOutcome: undefined,
      input: undefined,
      derivationMethod: 'natural-language-requirement-unresolved',
      relatedRequirementIds: ['req:nl-only'],
    }),
    sc('sc:critical-incomplete', 'High business criticality with incomplete evidence', 'backend', 'rule:admin-critical', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: 'denied',
      input: 'non-admin',
      relatedRequirementIds: ['req:critical-authz'],
      relatedFeatureIds: ['feat:critical'],
    }),
    sc('sc:unknown-crit', 'Unknown business criticality scenario', 'backend', 'rule:misc', {
      authority: 'derived-non-normative',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'ok',
      input: 'x',
    }),
    sc('sc:dup-a', 'Duplicate planning candidate scenario', 'backend', 'rule:independent-business', {
      authority: 'approved-expectation',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'accepted',
      input: 'dup',
    }),
    sc('sc:fe-gap', 'Frontend enforcement scenario', 'frontend', 'ui:Editor', {
      authority: 'observed-implementation',
      origin: 'explicit-source-condition',
      expectedOrObservedOutcome: 'disabled',
      input: 'not draft',
      titleOverride: 'Frontend enforcement must not merge with backend',
    }),
    sc('sc:be-gap', 'Backend enforcement scenario', 'backend', 'POST /api/publish', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: '403',
      input: 'not draft',
      titleOverride: 'Backend enforcement must not merge with frontend',
    }),
    sc('sc:actor-owner', 'Owner actor scenario', 'backend', 'authz:canPublish', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: 'allowed',
      input: 'actor=owner',
      actor: 'owner',
      titleOverride: 'Owner actor scenario must not merge',
    }),
    sc('sc:actor-other', 'Other actor scenario', 'backend', 'authz:canPublish', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: 'denied',
      input: 'actor=other',
      actor: 'other',
      titleOverride: 'Other actor scenario must not merge',
    }),
    sc('sc:stale', 'Stale historical test evidence scenario', 'backend', 'rule:title-min-length', {
      authority: 'approved-expectation',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'accepted',
      input: 'length=3',
    }),
    sc('sc:orphan', 'Business rule without graph membership', 'backend', 'rule:orphan-editorial-guard', {
      authority: 'observed-implementation',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: 'editorialOk true',
      input: 'editorial',
    }),
    sc('sc:gen-ready', 'Generation-ready proposal with sufficient evidence', 'backend', 'rule:independent-business', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: 'accepted',
      input: 'ready=true',
      relatedRequirementIds: ['req:independent'],
      relatedRequirementRevision: 1,
      titleOverride: 'Generation-ready proposal with sufficient evidence',
    }),
    sc('sc:gen-blocked', 'Generation-blocked proposal with unresolved semantics', 'backend', 'rule:misc', {
      authority: 'derived-non-normative',
      origin: 'observed-business-rule',
      expectedOrObservedOutcome: '???',
      input: 'opaque',
      derivationMethod: 'unsupported-semantics',
      derivationConfidence: 'unresolved',
      titleOverride: 'Generation-blocked proposal with unresolved semantics',
    }),
    sc('sc:review-first', 'Planning dependency requiring expectation review first', 'backend', 'rule:title-min-length', {
      authority: 'approved-expectation',
      origin: 'approved-structured-acceptance',
      expectedOrObservedOutcome: 'Archived',
      input: 'status',
      relatedRequirementIds: ['req:status-policy'],
      relatedRequirementRevision: 2,
      titleOverride: 'Planning dependency requiring expectation review first',
    }),
  ];

  const findings: TestGapFinding[] = [
    gf('gf:matching', 'sc:matching', 'MATCHING_STATIC_ASSERTION_EVIDENCE', 'backend', {
      rules: ['rule:title-min-length'],
      tests: ['tc:matching'],
      assertions: ['as:match-1'],
    }),
    gf('gf:extend', 'sc:extend', 'PARTIAL_SCENARIO_EVIDENCE', 'backend', {
      rules: ['rule:title-min-length'],
      tests: ['tc:extendable'],
      assertions: ['as:extend-1'],
      missing: ['state'],
    }),
    gf('gf:param', 'sc:param', 'POTENTIAL_TEST_GAP', 'backend', {
      rules: ['rule:title-min-length'],
      tests: ['tc:param-static'],
      assertions: ['as:param-1'],
      missing: ['parameter-row'],
    }),
    gf('gf:param-dyn', 'sc:param-dyn', 'POTENTIAL_TEST_GAP', 'backend', {
      rules: ['rule:title-min-length'],
      tests: ['tc:param-dynamic'],
      assertions: ['as:param-dyn-1'],
      missing: ['parameter-row'],
    }),
    gf('gf:new-rule', 'sc:new-rule', 'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE', 'backend', {
      rules: ['rule:independent-business'],
    }),
    gf('gf:calc', 'sc:calc', 'POTENTIAL_TEST_GAP', 'backend', {
      rules: [],
      apis: [],
    }),
    gf('gf:ui', 'sc:ui', 'POTENTIAL_TEST_GAP', 'frontend', {}),
    gf('gf:contract', 'sc:contract', 'POTENTIAL_TEST_GAP', 'api-contract', {
      apis: ['POST /api/items'],
    }),
    gf('gf:authz-pred', 'sc:authz-pred', 'POTENTIAL_TEST_GAP', 'backend', {}),
    gf('gf:authz-endpoint', 'sc:authz-endpoint', 'POTENTIAL_TEST_GAP', 'backend', {
      apis: ['POST /api/publish'],
    }),
    gf('gf:mock-persist', 'sc:mock-persist', 'PARTIAL_SCENARIO_EVIDENCE', 'mock-interaction', {
      missing: ['persistence'],
      limitations: ['Mock interaction is not real persistence'],
    }),
    gf('gf:db-tx', 'sc:db-tx', 'POTENTIAL_TEST_GAP', 'persistence', {}),
    gf('gf:e2e-required', 'sc:e2e-required', 'POTENTIAL_TEST_GAP', 'unknown', {
      features: ['feat:workflow'],
    }),
    gf('gf:e2e-not-needed', 'sc:e2e-not-needed', 'POTENTIAL_TEST_GAP', 'backend', {
      features: ['feat:local'],
    }),
    gf('gf:conflict', 'sc:conflict', 'CONFLICTING_TEST_EXPECTATION', 'backend', {
      rules: ['rule:title-min-length'],
      tests: ['tc:conflict'],
      assertions: ['as:conflict-1'],
      requirements: ['req:status-policy'],
      requirementRevision: 2,
    }),
    gf('gf:impl-div', 'sc:impl-div', 'CONFLICTING_TEST_EXPECTATION', 'backend', {
      rules: ['rule:independent-business'],
      requirements: ['req:independent'],
      requirementRevision: 1,
    }),
    gf('gf:nl', 'sc:nl', 'UNRESOLVED_SCENARIO', 'unknown', {
      requirements: ['req:nl-only'],
      origin: 'approved-natural-language-requirement',
    }),
    gf('gf:critical-incomplete', 'sc:critical-incomplete', 'UNRESOLVED_SCENARIO', 'backend', {
      requirements: ['req:critical-authz'],
      features: ['feat:critical'],
      rules: ['rule:admin-critical'],
    }),
    gf('gf:unknown-crit', 'sc:unknown-crit', 'POTENTIAL_TEST_GAP', 'backend', {
      rules: ['rule:misc'],
    }),
    gf('gf:dup-a', 'sc:dup-a', 'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE', 'backend', {
      rules: ['rule:independent-business'],
    }),
    gf('gf:dup-b', 'sc:dup-a', 'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE', 'backend', {
      rules: ['rule:independent-business'],
    }),
    gf('gf:fe-gap', 'sc:fe-gap', 'POTENTIAL_TEST_GAP', 'frontend', {
      tests: ['tc:fe-enforce'],
    }),
    gf('gf:be-gap', 'sc:be-gap', 'POTENTIAL_TEST_GAP', 'backend', {
      tests: ['tc:be-enforce'],
      apis: ['POST /api/publish'],
    }),
    gf('gf:actor-owner', 'sc:actor-owner', 'POTENTIAL_TEST_GAP', 'backend', {
      tests: ['tc:owner-a'],
      limitations: ['actor:owner'],
    }),
    gf('gf:actor-other', 'sc:actor-other', 'POTENTIAL_TEST_GAP', 'backend', {
      tests: ['tc:owner-b'],
      limitations: ['actor:other'],
    }),
    gf('gf:stale', 'sc:stale', 'STALE_EVIDENCE', 'backend', {
      rules: ['rule:title-min-length'],
      tests: ['tc:stale'],
      assertions: ['as:stale-1'],
      freshness: 'historical',
      originalSourceSnapshotIds: ['snap:plan-eval-0'],
    }),
    gf('gf:orphan', 'sc:orphan', 'POTENTIAL_TEST_GAP', 'backend', {
      rules: ['rule:orphan-editorial-guard'],
      limitations: ['No graph membership'],
    }),
    gf('gf:gen-ready', 'sc:gen-ready', 'NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE', 'backend', {
      rules: ['rule:independent-business'],
      requirements: ['req:independent'],
      requirementRevision: 1,
    }),
    gf('gf:gen-blocked', 'sc:gen-blocked', 'UNSUPPORTED_SEMANTIC_COMPARISON', 'backend', {
      rules: ['rule:misc'],
    }),
    gf('gf:review-first', 'sc:review-first', 'CONFLICTING_TEST_EXPECTATION', 'backend', {
      rules: ['rule:title-min-length'],
      tests: ['tc:conflict'],
      assertions: ['as:conflict-1'],
      requirements: ['req:status-policy'],
      requirementRevision: 2,
    }),
    gf('gf:review-first-gap', 'sc:review-first', 'POTENTIAL_TEST_GAP', 'backend', {
      rules: ['rule:title-min-length'],
      requirements: ['req:status-policy'],
      requirementRevision: 2,
    }),
    gf('gf:incomplete-discovery', 'sc:unknown-crit', 'INSUFFICIENT_TEST_DISCOVERY', 'backend', {
      rules: ['rule:misc'],
    }),
  ];

  const gapReport: TestGapReport = {
    schemaVersion: TEST_GAP_SCHEMA_VERSION,
    projectId: PLAN_PROJECT_ID,
    sourceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
    testIntelligenceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
    documentationSnapshotId: PLAN_DOCS_SNAPSHOT_ID,
    compatibility: {
      state: 'compatible',
      notes: [],
      blockers: [],
      testIntelligence: 'compatible',
      documentation: 'compatible',
      impact: 'compatible',
    },
    completeness: 'complete',
    note: 'Planning fixture gap report',
    derivedScenarios,
    evidenceAssessments: [],
    findings,
    derivationDiagnostics: [],
    coverage: {
      derivedScenarioCount: derivedScenarios.length,
      omittedScenarioCount: 0,
      truncatedDerivation: false,
      unsupportedCombinationCount: 0,
      findingsCount: findings.length,
      matchingEvidenceCount: 1,
      partialEvidenceCount: 2,
      potentialGapCount: findings.filter((f) => f.classification.includes('GAP') || f.classification.includes('NO_MATCHING')).length,
      conflictingExpectationCount: 3,
      unresolvedScenarioCount: 2,
      analysisComplete: true,
      notes: [],
    },
    summary: {
      schemaVersion: TEST_GAP_SCHEMA_VERSION,
      projectId: PLAN_PROJECT_ID,
      sourceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
      testIntelligenceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
      documentationSnapshotId: PLAN_DOCS_SNAPSHOT_ID,
      completeness: 'complete',
      coverage: {
        derivedScenarioCount: derivedScenarios.length,
        omittedScenarioCount: 0,
        truncatedDerivation: false,
        unsupportedCombinationCount: 0,
        findingsCount: findings.length,
        matchingEvidenceCount: 1,
        partialEvidenceCount: 2,
        potentialGapCount: 10,
        conflictingExpectationCount: 3,
        unresolvedScenarioCount: 2,
        analysisComplete: true,
        notes: [],
      },
      classificationCounts: {
        MATCHING_STATIC_ASSERTION_EVIDENCE: 1,
        PARTIAL_SCENARIO_EVIDENCE: 2,
        STRUCTURAL_TEST_ASSOCIATION_ONLY: 0,
        POTENTIAL_TEST_GAP: 14,
        NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE: 4,
        CONFLICTING_TEST_EXPECTATION: 3,
        INSUFFICIENT_TEST_DISCOVERY: 1,
        STALE_EVIDENCE: 1,
        AMBIGUOUS_ASSOCIATION: 0,
        UNSUPPORTED_SEMANTIC_COMPARISON: 1,
        UNRESOLVED_SCENARIO: 2,
      },
      note: 'Planning fixture',
    },
    associationsConsulted: associations.map((a) => ({
      id: a.id,
      testCaseId: a.testCaseId,
      subjectRefId: a.subjectRefId,
      freshness: a.freshness,
      originalSourceSnapshotId: a.originalSourceSnapshotId,
    })),
    assertionsConsulted: assertions.map((a) => ({
      id: a.id,
      testCaseId: a.testCaseId,
      category: a.category,
      polarity: a.polarity,
    })),
    testsConsulted: tests.map((t) => ({
      id: t.id,
      name: t.name,
      discoveryStatus: t.discoveryStatus,
    })),
  };

  const impactFindings: TestImpactFinding[] = [
    {
      id: 'if:run',
      classification: 'DIRECTLY_AFFECTED',
      testCaseId: 'tc:run-existing',
      testName: 'runs when source changes',
      subjectCanonicalId: 'calc:add',
      assertionIds: ['as:run-1'],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
      reasonCodes: ['changed-subject-directly-associated'],
      reasons: ['Changed source directly associated with existing test'],
      paths: [{ kind: 'direct-dependency', steps: ['calc:add', 'tc:run-existing'] }],
      evidenceIds: ['ev:plan-run'],
      freshness: 'current',
      satisfactionClaim: 'unverified',
      executionStatusClaim: null,
      limitations: [],
    },
    {
      id: 'if:shared',
      classification: 'DIRECTLY_AFFECTED',
      testCaseId: 'tc:shared-a',
      testName: 'shared helper consumer A',
      subjectCanonicalId: 'helper:normalize',
      assertionIds: ['as:shared-a'],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
      reasonCodes: ['changed-subject-directly-associated'],
      reasons: ['Shared helper changed'],
      paths: [{ kind: 'shared-dependency', steps: ['helper:normalize', 'tc:shared-a'], sharedInfrastructure: true }],
      evidenceIds: ['ev:plan-shared-a'],
      freshness: 'current',
      satisfactionClaim: 'unverified',
      executionStatusClaim: null,
      limitations: [],
    },
    {
      id: 'if:shared-b',
      classification: 'DIRECTLY_AFFECTED',
      testCaseId: 'tc:shared-b',
      testName: 'shared helper consumer B',
      subjectCanonicalId: 'helper:normalize',
      assertionIds: ['as:shared-b'],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
      reasonCodes: ['changed-subject-directly-associated'],
      reasons: ['Shared helper changed'],
      paths: [{ kind: 'shared-dependency', steps: ['helper:normalize', 'tc:shared-b'], sharedInfrastructure: true }],
      evidenceIds: ['ev:plan-shared-b'],
      freshness: 'current',
      satisfactionClaim: 'unverified',
      executionStatusClaim: null,
      limitations: [],
    },
    {
      id: 'if:skip',
      classification: 'DIRECTLY_AFFECTED',
      testCaseId: 'tc:skipped',
      testName: 'skipped change-related test',
      subjectCanonicalId: 'calc:add',
      assertionIds: ['as:skip-1'],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
      reasonCodes: ['changed-subject-directly-associated'],
      reasons: ['Skipped test impacted'],
      paths: [{ kind: 'direct-dependency', steps: ['calc:add', 'tc:skipped'] }],
      evidenceIds: ['ev:plan-skip'],
      freshness: 'current',
      satisfactionClaim: 'unverified',
      executionStatusClaim: null,
      limitations: [],
    },
    {
      id: 'if:removed',
      classification: 'TEST_SOURCE_CHANGED',
      testCaseId: 'tc:removed',
      testName: 'removed test declaration',
      assertionIds: [],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
      reasonCodes: ['removed-test-not-executable', 'changed-test-declaration'],
      reasons: ['Test declaration removed'],
      paths: [{ kind: 'test-source', steps: ['tc:removed'] }],
      evidenceIds: ['ev:plan-removed'],
      freshness: 'current',
      satisfactionClaim: 'unverified',
      executionStatusClaim: null,
      limitations: ['Removed test must not be executed'],
    },
    {
      id: 'if:global',
      classification: 'POTENTIALLY_AFFECTED',
      assertionIds: [],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
      reasonCodes: ['global-config-or-dependency-change', 'broader-verification-recommended'],
      reasons: ['Global configuration change'],
      paths: [{ kind: 'unresolved-dependency', steps: ['config'] }],
      evidenceIds: ['ev:plan-global'],
      freshness: 'current',
      satisfactionClaim: 'unverified',
      executionStatusClaim: null,
      limitations: ['Incomplete dependency analysis'],
    },
  ];

  const recommendations: TestSelectionRecommendation[] = [
    {
      testCaseId: 'tc:run-existing',
      testName: 'runs when source changes',
      category: 'recommended-direct',
      classification: 'DIRECTLY_AFFECTED',
      reasonCodes: ['changed-subject-directly-associated'],
      reasons: ['Changed source with relevant existing test'],
      findingIds: ['if:run'],
      executable: true,
      limitations: [],
    },
    {
      testCaseId: 'tc:shared-a',
      testName: 'shared helper consumer A',
      category: 'recommended-direct',
      classification: 'DIRECTLY_AFFECTED',
      reasonCodes: ['changed-subject-directly-associated'],
      reasons: ['Shared helper affecting multiple existing tests'],
      findingIds: ['if:shared'],
      executable: true,
      limitations: [],
    },
    {
      testCaseId: 'tc:shared-b',
      testName: 'shared helper consumer B',
      category: 'recommended-direct',
      classification: 'DIRECTLY_AFFECTED',
      reasonCodes: ['changed-subject-directly-associated'],
      reasons: ['Shared helper affecting multiple existing tests'],
      findingIds: ['if:shared-b'],
      executable: true,
      limitations: [],
    },
    {
      testCaseId: 'tc:skipped',
      testName: 'skipped change-related test',
      category: 'recommended-direct',
      classification: 'DIRECTLY_AFFECTED',
      reasonCodes: ['changed-subject-directly-associated'],
      reasons: ['Skipped test requires review'],
      findingIds: ['if:skip'],
      executable: true,
      limitations: ['statically skipped'],
    },
    {
      testCaseId: 'tc:removed',
      testName: 'removed test declaration',
      category: 'removed-test',
      classification: 'TEST_SOURCE_CHANGED',
      reasonCodes: ['removed-test-not-executable'],
      reasons: ['Removed test'],
      findingIds: ['if:removed'],
      executable: false,
      limitations: ['removed'],
    },
    {
      testCaseId: 'tc:run-existing',
      testName: 'broader context',
      category: 'broader-suite-verification',
      classification: 'POTENTIALLY_AFFECTED',
      reasonCodes: ['broader-verification-recommended', 'global-config-or-dependency-change'],
      reasons: ['Global configuration change requiring broader verification'],
      findingIds: ['if:global'],
      executable: true,
      limitations: [],
    },
  ];

  const impactReport: TestImpactReport = {
    schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
    projectId: PLAN_PROJECT_ID,
    changeId: 'change:plan-eval-1',
    baselineSourceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
    currentSourceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
    testIntelligenceSnapshotId: PLAN_SOURCE_SNAPSHOT_ID,
    compatibility: {
      state: 'compatible',
      notes: [],
      blockers: [],
      graph: 'compatible',
      testIntelligence: 'compatible',
      documentation: 'compatible',
    },
    completeness: 'complete',
    note: 'Planning fixture impact report',
    findings: impactFindings,
    recommendations,
    affectedAssertions: [],
    unresolvedPaths: [],
    coverage: {
      changedSubjectsResolved: 3,
      changedSubjectsUnresolved: 0,
      findingsCount: impactFindings.length,
      directlyAffectedTests: 4,
      indirectlyAffectedTests: 0,
      potentiallyAffectedTests: 1,
      unresolvedPaths: 0,
      recommendedTests: 3,
      removedTestsReported: 1,
      broaderVerificationRecommended: true,
      analysisComplete: true,
      notes: [],
    },
    diagnostics: [],
    associationsConsulted: associations.map((a) => ({
      id: a.id,
      testCaseId: a.testCaseId,
      subjectRefId: a.subjectRefId,
      freshness: a.freshness,
      originalSourceSnapshotId: a.originalSourceSnapshotId,
    })),
  };

  return { snapshot, gapReport, impactReport, evidence: evidenceRecords, kind: 'isolated-manual' };
}

function sc(
  id: string,
  title: string,
  layer: DerivedGapScenario['layer'],
  subject: string,
  extra: {
    authority: DerivedGapScenario['authority'];
    origin: DerivedGapScenario['origin'];
    expectedOrObservedOutcome?: string;
    input?: string;
    missingNote?: string;
    titleOverride?: string;
    relatedRequirementIds?: string[];
    relatedRequirementRevision?: number;
    relatedFeatureIds?: string[];
    actor?: string;
    derivationMethod?: DerivedGapScenario['derivationMethod'];
    derivationConfidence?: DerivedGapScenario['derivationConfidence'];
  },
): DerivedGapScenario {
  const ruleId = subject.startsWith('rule:') ? subject : undefined;
  return scenario({
    id,
    title: extra.titleOverride ?? title,
    origin: extra.origin,
    authority: extra.authority,
    derivationMethod: extra.derivationMethod ?? 'business-rule-condition',
    relatedBusinessRuleIds: ruleId ? [ruleId] : [],
    relatedRequirementIds: extra.relatedRequirementIds ?? [],
    relatedRequirementRevision: extra.relatedRequirementRevision,
    relatedFeatureIds: extra.relatedFeatureIds ?? [],
    relatedApiOperations: subject.includes('/') ? [subject] : [],
    actor: extra.actor,
    preconditions: [],
    input: extra.input,
    expectedOrObservedOutcome: extra.expectedOrObservedOutcome,
    layer,
    complementaryInvented: false,
    derivationConfidence: extra.derivationConfidence ?? 'high',
    evidenceIds: [`ev:${id}`],
    analysisLimitations: extra.missingNote ? [`missing:${extra.missingNote}`] : [],
    normativeStatus: 'not-a-requirement',
    satisfactionClaim: 'unverified',
  });
}

function gf(
  id: string,
  scenarioId: string,
  classification: TestGapFinding['classification'],
  layer: TestGapFinding['layer'],
  extra: {
    rules?: string[];
    tests?: string[];
    assertions?: string[];
    requirements?: string[];
    requirementRevision?: number;
    features?: string[];
    apis?: string[];
    missing?: TestGapFinding['missingEvidenceDimensions'];
    limitations?: string[];
    freshness?: TestGapFinding['freshness'];
    originalSourceSnapshotIds?: string[];
    origin?: TestGapFinding['scenarioOrigin'];
  },
): TestGapFinding {
  return finding({
    id,
    classification,
    scenarioId,
    scenarioOrigin: extra.origin ?? 'observed-business-rule',
    scenarioAuthority:
      classification === 'CONFLICTING_TEST_EXPECTATION'
        ? 'approved-expectation'
        : extra.origin === 'approved-natural-language-requirement'
          ? 'approved-expectation'
          : 'derived-non-normative',
    relatedBusinessRuleIds: extra.rules ?? [],
    relatedRequirementIds: extra.requirements ?? [],
    relatedRequirementRevision: extra.requirementRevision,
    relatedFeatureIds: extra.features ?? [],
    relatedApiOperations: extra.apis ?? [],
    candidateTestCaseIds: extra.tests ?? [],
    relevantAssertionIds: extra.assertions ?? [],
    missingEvidenceDimensions: extra.missing ?? [],
    evidenceIds: [`ev:${id}`],
    reasons: [`Fixture finding ${id}`],
    freshness: extra.freshness ?? 'current',
    originalSourceSnapshotIds: extra.originalSourceSnapshotIds ?? [],
    layer,
    limitations: extra.limitations ?? [],
  });
}
