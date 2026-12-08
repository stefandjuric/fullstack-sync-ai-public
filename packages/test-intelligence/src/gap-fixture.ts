import type {
  ApprovedRequirement,
  BusinessRuleRecord,
  EvidenceReference,
  FeatureRecord,
} from '@fssync/docs';
import {
  COMPATIBLE_DOCUMENTATION_SCHEMA_VERSION,
  COMPATIBLE_GRAPH_SCHEMA_VERSION,
  COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
  TEST_INTELLIGENCE_SCHEMA_VERSION,
} from './schema-version.js';
import type {
  TestAssertionRecord,
  TestAssociationRecord,
  TestCaseRecord,
  TestIntelligenceSnapshot,
  TestSubjectReference,
} from './types.js';

export const GAP_PROJECT_ID = 'fixture-test-intelligence-gaps';
export const GAP_SOURCE_SNAPSHOT_ID = 'snap:gap-eval-1';
export const GAP_SOURCE_SNAPSHOT_HASH = 'hash:gap-eval-1';

type AssocInput = Omit<
  TestAssociationRecord,
  'satisfactionClaim' | 'reviewStatus' | 'sourceSnapshotId'
> & {
  readonly reviewStatus?: TestAssociationRecord['reviewStatus'];
  readonly sourceSnapshotId?: string;
  readonly originalSourceSnapshotId?: string;
};

function assoc(input: AssocInput): TestAssociationRecord {
  return {
    reviewStatus: 'not-reviewed',
    sourceSnapshotId: GAP_SOURCE_SNAPSHOT_ID,
    satisfactionClaim: 'unverified',
    ...input,
  };
}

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
    Partial<Pick<TestCaseRecord, 'framework' | 'parameterized' | 'discoveryStatus'>>,
): TestCaseRecord {
  const { framework, discoveryStatus, parameterized, ...rest } = partial;
  return {
    revision: 1,
    logicalKey: partial.id,
    coverageClaim: 'discovered-only',
    sourceSnapshotId: GAP_SOURCE_SNAPSHOT_ID,
    projectId: GAP_PROJECT_ID,
    framework: framework ?? 'vitest',
    discoveryStatus: discoveryStatus ?? 'manually-constructed',
    parameterized,
    ...rest,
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

/**
 * Isolated F10.5 gap-evaluation fixture.
 * Clearly manually constructed for contract/comparison/failure-mode evaluation.
 * Distinct from end-to-end analyzer-derived traceability fixture reuse.
 */
export function buildGapEvaluationFixture(): {
  readonly snapshot: TestIntelligenceSnapshot;
  readonly businessRules: BusinessRuleRecord[];
  readonly features: FeatureRecord[];
  readonly requirements: ApprovedRequirement[];
  readonly evidence: EvidenceReference[];
  readonly kind: 'isolated-manual';
} {
  const subjects: TestSubjectReference[] = [
    sub('subj:rule-required-title', 'business-rule', 'rule:required-title', {
      businessRuleId: 'rule:required-title',
      featureId: 'feat:content-create',
    }),
    sub('subj:rule-title-min', 'business-rule', 'rule:title-min-length', {
      businessRuleId: 'rule:title-min-length',
      featureId: 'feat:content-create',
    }),
    sub('subj:rule-title-min-pos', 'business-rule', 'rule:title-min-length-pos-only', {
      businessRuleId: 'rule:title-min-length-pos-only',
      featureId: 'feat:content-create',
    }),
    sub('subj:rule-title-exclusive', 'business-rule', 'rule:title-min-exclusive', {
      businessRuleId: 'rule:title-min-exclusive',
      featureId: 'feat:content-create',
    }),
    sub('subj:rule-price-decimal', 'business-rule', 'rule:price-min-decimal', {
      businessRuleId: 'rule:price-min-decimal',
    }),
    sub('subj:rule-reject-whitespace', 'business-rule', 'rule:title-non-empty', {
      businessRuleId: 'rule:title-non-empty',
    }),
    sub('subj:rule-draft-only', 'business-rule', 'rule:draft-only-publish', {
      businessRuleId: 'rule:draft-only-publish',
      featureId: 'feat:content-publish',
    }),
    sub('subj:rule-reject-archived', 'business-rule', 'rule:reject-archived-publish', {
      businessRuleId: 'rule:reject-archived-publish',
      featureId: 'feat:content-publish',
    }),
    sub('subj:rule-authz', 'business-rule', 'rule:admin-publish', {
      businessRuleId: 'rule:admin-publish',
      featureId: 'feat:content-publish',
    }),
    sub('subj:rule-ui-disabled', 'business-rule', 'rule:frontend-publish-disabled', {
      businessRuleId: 'rule:frontend-publish-disabled',
      featureId: 'feat:content-publish',
    }),
    sub('subj:rule-owner', 'business-rule', 'rule:owner-can-edit', {
      businessRuleId: 'rule:owner-can-edit',
    }),
    sub('subj:rule-persist', 'business-rule', 'rule:save-persists', {
      businessRuleId: 'rule:save-persists',
    }),
    sub('subj:rule-http-mock', 'business-rule', 'rule:publish-http', {
      businessRuleId: 'rule:publish-http',
      apiOperation: 'POST /api/content/{id}/publish',
      featureId: 'feat:content-publish',
    }),
    sub('subj:rule-compound', 'business-rule', 'rule:compound-draft-and-owner', {
      businessRuleId: 'rule:compound-draft-and-owner',
      featureId: 'feat:content-publish',
    }),
    sub('subj:rule-orphan', 'business-rule', 'rule:orphan-editorial-guard', {
      businessRuleId: 'rule:orphan-editorial-guard',
    }),
    sub('subj:rule-shared', 'business-rule', 'rule:shared-validation', {
      businessRuleId: 'rule:shared-validation',
      featureId: 'feat:content-create',
    }),
    sub('subj:rule-shared-b', 'business-rule', 'rule:shared-validation', {
      businessRuleId: 'rule:shared-validation',
      featureId: 'feat:content-publish',
    }),
    sub('subj:fn-ambiguous', 'function', 'fn:web/src/lib/formatLabel.ts:formatLabel', {
      displayName: 'formatLabel',
    }),
    sub('subj:req-draft', 'approved-requirement', 'req:only-draft-may-publish', {
      requirementId: 'req:only-draft-may-publish',
      featureId: 'feat:content-publish',
    }),
    sub('subj:req-title-nl', 'approved-requirement', 'req:title-quality', {
      requirementId: 'req:title-quality',
      featureId: 'feat:content-create',
    }),
    sub('subj:feat-billing', 'feature', 'feat:billing-unrelated', {
      featureId: 'feat:billing-unrelated',
    }),
    sub('subj:api-publish', 'api-operation', 'POST /api/content/{id}/publish', {
      apiOperation: 'POST /api/content/{id}/publish',
      featureId: 'feat:content-publish',
    }),
  ];

  const testCases: TestCaseRecord[] = [
    testCase({
      id: 'tc:required-pos',
      name: 'accepts non-empty title',
      file: 'web/src/lib/requiredTitle.test.ts',
      symbolName: 'accepts non-empty title',
      assertionIds: ['ta:required-pos'],
      subjectRefIds: ['subj:rule-required-title'],
      evidenceIds: ['ev:gap-required'],
    }),
    testCase({
      id: 'tc:required-neg',
      name: 'rejects empty title',
      file: 'web/src/lib/requiredTitle.test.ts',
      symbolName: 'rejects empty title',
      assertionIds: ['ta:required-neg'],
      subjectRefIds: ['subj:rule-required-title'],
      evidenceIds: ['ev:gap-required'],
    }),
    testCase({
      id: 'tc:min-boundary',
      name: 'accepts title length 3 and rejects 2',
      file: 'web/src/lib/validateTitle.test.ts',
      symbolName: 'accepts title length 3 and rejects 2',
      assertionIds: ['ta:min-ok', 'ta:min-reject'],
      subjectRefIds: ['subj:rule-title-min'],
      evidenceIds: ['ev:gap-min'],
    }),
    testCase({
      id: 'tc:min-partial',
      name: 'accepts title length 3 only',
      file: 'web/src/lib/validateTitlePartial.test.ts',
      symbolName: 'accepts title length 3 only',
      assertionIds: ['ta:min-only-ok'],
      subjectRefIds: ['subj:rule-title-min', 'subj:rule-title-min-pos'],
      evidenceIds: ['ev:gap-min'],
    }),
    testCase({
      id: 'tc:exclusive-bound',
      name: 'rejects length exactly 3 for exclusive min',
      file: 'web/src/lib/validateTitleExclusive.test.ts',
      symbolName: 'rejects length exactly 3 for exclusive min',
      assertionIds: ['ta:exclusive-reject'],
      subjectRefIds: ['subj:rule-title-exclusive'],
      evidenceIds: ['ev:gap-exclusive'],
    }),
    testCase({
      id: 'tc:draft-ok',
      name: 'allows publish for Draft status',
      file: 'web/src/hooks/usePublishStatus.test.ts',
      symbolName: 'allows publish for Draft status',
      assertionIds: ['ta:draft-ok'],
      subjectRefIds: ['subj:rule-draft-only'],
      evidenceIds: ['ev:gap-draft'],
    }),
    testCase({
      id: 'tc:authz-backend',
      name: 'admin publish returns 200',
      file: 'api/PublishAuthTests.cs',
      symbolName: 'Admin_Publish_Returns_Ok',
      framework: 'xunit',
      assertionIds: ['ta:authz-ok'],
      subjectRefIds: ['subj:rule-authz'],
      evidenceIds: ['ev:gap-authz'],
    }),
    testCase({
      id: 'tc:ui-disabled',
      name: 'publish button disabled when not draft',
      file: 'web/src/components/PublishButton.test.tsx',
      symbolName: 'publish button disabled when not draft',
      assertionIds: ['ta:ui-disabled'],
      subjectRefIds: ['subj:rule-ui-disabled'],
      evidenceIds: ['ev:gap-ui'],
    }),
    testCase({
      id: 'tc:mock-repo',
      name: 'save calls repository mock',
      file: 'api/SaveContentTests.cs',
      symbolName: 'Save_Calls_Repository',
      framework: 'xunit',
      assertionIds: ['ta:mock-repo'],
      subjectRefIds: ['subj:rule-persist'],
      evidenceIds: ['ev:gap-persist'],
    }),
    testCase({
      id: 'tc:mock-http',
      name: 'returns ok from mocked fetch',
      file: 'web/src/api/publish.test.ts',
      symbolName: 'returns ok from mocked fetch',
      assertionIds: ['ta:mock-http'],
      subjectRefIds: ['subj:rule-http-mock', 'subj:api-publish'],
      evidenceIds: ['ev:gap-http'],
    }),
    testCase({
      id: 'tc:wrong-input',
      name: 'returns 400 for Published status',
      file: 'api/PublishTests.cs',
      symbolName: 'Publish_Published_Returns_400',
      framework: 'xunit',
      assertionIds: ['ta:wrong-input'],
      subjectRefIds: ['subj:rule-reject-archived'],
      evidenceIds: ['ev:gap-archived'],
    }),
    testCase({
      id: 'tc:input-only',
      name: 'builds Archived payload',
      file: 'api/PublishInputTests.cs',
      symbolName: 'Builds_Archived_Payload',
      framework: 'xunit',
      assertionIds: ['ta:input-only'],
      subjectRefIds: ['subj:rule-reject-archived'],
      evidenceIds: ['ev:gap-archived'],
    }),
    testCase({
      id: 'tc:multi-dim',
      name: 'Archived publish returns 400 and state Archived',
      file: 'api/PublishMultiTests.cs',
      symbolName: 'Archived_Publish_Multi',
      framework: 'xunit',
      assertionIds: ['ta:multi-status', 'ta:multi-state'],
      subjectRefIds: ['subj:rule-reject-archived'],
      evidenceIds: ['ev:gap-archived'],
    }),
    testCase({
      id: 'tc:param-static',
      name: 'title lengths each',
      file: 'web/src/lib/validateTitle.each.test.ts',
      symbolName: 'title lengths each',
      assertionIds: ['ta:param-static'],
      subjectRefIds: ['subj:rule-title-min'],
      evidenceIds: ['ev:gap-min'],
      parameterized: {
        isParameterized: true,
        theoryOrEachLabel: 'each',
        // Static rows known for the assertion under evaluation (length=3 accepted).
        parameterNames: ['length=3'],
        parameterShapeFingerprint: 'length:number',
        caseCountKnown: 2,
      },
    }),
    testCase({
      id: 'tc:param-dynamic',
      name: 'title lengths from MemberData',
      file: 'api/TitleTheoryTests.cs',
      symbolName: 'Title_Lengths_MemberData',
      framework: 'xunit',
      assertionIds: ['ta:param-dynamic'],
      subjectRefIds: ['subj:rule-title-min'],
      evidenceIds: ['ev:gap-min'],
      parameterized: {
        isParameterized: true,
        theoryOrEachLabel: 'MemberData',
        parameterShapeFingerprint: 'dynamic',
        unresolvedReason: 'Dynamic parameter source unresolved — rows not statically known',
      },
    }),
    testCase({
      id: 'tc:req-match',
      name: 'Draft publish returns success',
      file: 'api/RequirementPublishTests.cs',
      symbolName: 'Draft_Publish_Success',
      framework: 'xunit',
      assertionIds: ['ta:req-match'],
      subjectRefIds: ['subj:req-draft', 'subj:rule-draft-only'],
      evidenceIds: ['ev:gap-req'],
    }),
    testCase({
      id: 'tc:req-partial',
      name: 'Draft status used in setup',
      file: 'api/RequirementPartialTests.cs',
      symbolName: 'Draft_Setup_Only',
      framework: 'xunit',
      assertionIds: ['ta:req-partial'],
      subjectRefIds: ['subj:req-draft'],
      evidenceIds: ['ev:gap-req'],
    }),
    testCase({
      id: 'tc:conflict-approved',
      name: 'Archived publish unexpectedly succeeds',
      file: 'api/ConflictApprovedTests.cs',
      symbolName: 'Archived_Succeeds',
      framework: 'xunit',
      assertionIds: ['ta:conflict-approved'],
      subjectRefIds: ['subj:req-draft', 'subj:rule-reject-archived'],
      evidenceIds: ['ev:gap-conflict'],
    }),
    testCase({
      id: 'tc:conflict-observed',
      name: 'Draft publish returns 500',
      file: 'api/ConflictObservedTests.cs',
      symbolName: 'Draft_Returns_500',
      framework: 'xunit',
      assertionIds: ['ta:conflict-observed'],
      subjectRefIds: ['subj:rule-draft-only'],
      evidenceIds: ['ev:gap-conflict'],
    }),
    testCase({
      id: 'tc:orphan-rule',
      name: 'editorialOk must be true',
      file: 'web/src/lib/editorial.test.ts',
      symbolName: 'editorialOk must be true',
      assertionIds: ['ta:orphan'],
      subjectRefIds: ['subj:rule-orphan'],
      evidenceIds: ['ev:gap-orphan'],
    }),
    testCase({
      id: 'tc:shared-rule',
      name: 'shared validation accepts',
      file: 'web/src/lib/sharedValidation.test.ts',
      symbolName: 'shared validation accepts',
      assertionIds: ['ta:shared'],
      subjectRefIds: ['subj:rule-shared', 'subj:rule-shared-b'],
      evidenceIds: ['ev:gap-shared'],
    }),
    testCase({
      id: 'tc:ambiguous',
      name: 'ambiguous formatLabel B',
      file: 'web/src/lib/formatLabel.test.ts',
      symbolName: 'ambiguous formatLabel B',
      assertionIds: ['ta:ambiguous'],
      subjectRefIds: ['subj:fn-ambiguous'],
      evidenceIds: ['ev:gap-ambiguous'],
    }),
    testCase({
      id: 'tc:stale',
      name: 'historical archived rejection',
      file: 'api/HistoricalPublishTests.cs',
      symbolName: 'Historical_Archived_400',
      framework: 'xunit',
      assertionIds: ['ta:stale'],
      subjectRefIds: ['subj:rule-reject-archived'],
      evidenceIds: ['ev:gap-stale'],
    }),
    testCase({
      id: 'tc:structural-only',
      name: 'invokes validateTitle helper',
      file: 'web/src/lib/structural.test.ts',
      symbolName: 'invokes validateTitle helper',
      assertionIds: [],
      subjectRefIds: ['subj:rule-title-min'],
      evidenceIds: ['ev:gap-structural'],
    }),
    testCase({
      id: 'tc:billing',
      name: 'billing invoice totals',
      file: 'web/src/billing/invoice.test.ts',
      symbolName: 'billing invoice totals',
      assertionIds: ['ta:billing'],
      subjectRefIds: ['subj:feat-billing'],
      evidenceIds: ['ev:gap-billing'],
    }),
    testCase({
      id: 'tc:owner-missing-actor',
      name: 'edit returns forbidden',
      file: 'api/OwnerTests.cs',
      symbolName: 'Edit_Returns_Forbidden',
      framework: 'xunit',
      assertionIds: ['ta:owner-outcome'],
      subjectRefIds: ['subj:rule-owner'],
      evidenceIds: ['ev:gap-owner'],
    }),
    testCase({
      id: 'tc:compound',
      name: 'draft and owner may publish',
      file: 'api/CompoundTests.cs',
      symbolName: 'Draft_And_Owner_Publish',
      framework: 'xunit',
      assertionIds: ['ta:compound'],
      subjectRefIds: ['subj:rule-compound'],
      evidenceIds: ['ev:gap-compound'],
    }),
  ];

  const assertions: TestAssertionRecord[] = [
    assertion({
      id: 'ta:required-pos',
      testCaseId: 'tc:required-pos',
      category: 'validation',
      expectedValueOrCondition: 'title=non-empty accepted',
      actualExpression: 'title',
      evidenceIds: ['ev:gap-required'],
    }),
    assertion({
      id: 'ta:required-neg',
      testCaseId: 'tc:required-neg',
      category: 'validation',
      polarity: 'negative',
      expectedValueOrCondition: 'title=empty rejected',
      actualExpression: 'title',
      evidenceIds: ['ev:gap-required'],
    }),
    assertion({
      id: 'ta:min-ok',
      testCaseId: 'tc:min-boundary',
      category: 'equality',
      expectedValueOrCondition: 'accepted',
      actualExpression: 'length=3',
      expectedState: 'length=3',
      evidenceIds: ['ev:gap-min'],
    }),
    assertion({
      id: 'ta:min-reject',
      testCaseId: 'tc:min-boundary',
      category: 'equality',
      polarity: 'negative',
      expectedValueOrCondition: 'rejected',
      actualExpression: 'length=2',
      expectedState: 'length=2',
      evidenceIds: ['ev:gap-min'],
    }),
    assertion({
      id: 'ta:min-only-ok',
      testCaseId: 'tc:min-partial',
      category: 'equality',
      expectedValueOrCondition: 'accepted',
      actualExpression: 'length=3',
      evidenceIds: ['ev:gap-min'],
    }),
    assertion({
      id: 'ta:exclusive-reject',
      testCaseId: 'tc:exclusive-bound',
      category: 'equality',
      polarity: 'negative',
      expectedValueOrCondition: 'rejected',
      actualExpression: 'length=3',
      evidenceIds: ['ev:gap-exclusive'],
    }),
    assertion({
      id: 'ta:draft-ok',
      testCaseId: 'tc:draft-ok',
      category: 'state',
      expectedValueOrCondition: 'canPublish true',
      expectedState: 'Draft',
      actualExpression: 'status=Draft',
      evidenceIds: ['ev:gap-draft'],
    }),
    assertion({
      id: 'ta:authz-ok',
      testCaseId: 'tc:authz-backend',
      category: 'authorization',
      expectedHttpStatus: 200,
      expectedValueOrCondition: '200',
      actualExpression: 'role=admin',
      evidenceIds: ['ev:gap-authz'],
    }),
    assertion({
      id: 'ta:ui-disabled',
      testCaseId: 'tc:ui-disabled',
      category: 'ui-behavior',
      expectedUiBehavior: 'disabled true',
      expectedValueOrCondition: 'disabled true',
      actualExpression: 'disabled',
      evidenceIds: ['ev:gap-ui'],
    }),
    assertion({
      id: 'ta:mock-repo',
      testCaseId: 'tc:mock-repo',
      category: 'mock-interaction',
      expectedMockInteraction: 'repository.Save called',
      expectedValueOrCondition: 'repository.Save called',
      evidenceIds: ['ev:gap-persist'],
    }),
    assertion({
      id: 'ta:mock-http',
      testCaseId: 'tc:mock-http',
      category: 'mock-interaction',
      expectedMockInteraction: 'fetch mocked 200',
      expectedHttpStatus: 200,
      expectedValueOrCondition: '200',
      evidenceIds: ['ev:gap-http'],
    }),
    assertion({
      id: 'ta:wrong-input',
      testCaseId: 'tc:wrong-input',
      category: 'http-status',
      expectedHttpStatus: 400,
      expectedValueOrCondition: '400',
      expectedState: 'Published',
      actualExpression: 'status=Published',
      evidenceIds: ['ev:gap-archived'],
    }),
    assertion({
      id: 'ta:input-only',
      testCaseId: 'tc:input-only',
      category: 'state',
      expectedState: 'Archived',
      actualExpression: 'status=Archived',
      expectedValueOrCondition: 'Archived payload',
      evidenceIds: ['ev:gap-archived'],
    }),
    assertion({
      id: 'ta:multi-status',
      testCaseId: 'tc:multi-dim',
      category: 'http-status',
      expectedHttpStatus: 400,
      expectedValueOrCondition: '400',
      actualExpression: 'status=Archived',
      evidenceIds: ['ev:gap-archived'],
    }),
    assertion({
      id: 'ta:multi-state',
      testCaseId: 'tc:multi-dim',
      category: 'state',
      expectedState: 'Archived',
      expectedValueOrCondition: 'StatusCode 400',
      actualExpression: 'status=Archived',
      evidenceIds: ['ev:gap-archived'],
    }),
    assertion({
      id: 'ta:param-static',
      testCaseId: 'tc:param-static',
      category: 'equality',
      expectedValueOrCondition: 'accepted when length=3',
      actualExpression: 'length=3',
      evidenceIds: ['ev:gap-min'],
    }),
    assertion({
      id: 'ta:param-dynamic',
      testCaseId: 'tc:param-dynamic',
      category: 'equality',
      expectedValueOrCondition: 'accepted',
      actualExpression: 'length',
      evidenceIds: ['ev:gap-min'],
    }),
    assertion({
      id: 'ta:req-match',
      testCaseId: 'tc:req-match',
      category: 'state',
      expectedState: 'Draft',
      expectedValueOrCondition: 'success',
      actualExpression: 'status=Draft',
      evidenceIds: ['ev:gap-req'],
    }),
    assertion({
      id: 'ta:req-partial',
      testCaseId: 'tc:req-partial',
      category: 'state',
      expectedState: 'Draft',
      actualExpression: 'status=Draft',
      expectedValueOrCondition: 'Draft setup',
      evidenceIds: ['ev:gap-req'],
    }),
    assertion({
      id: 'ta:conflict-approved',
      testCaseId: 'tc:conflict-approved',
      category: 'http-status',
      expectedHttpStatus: 200,
      expectedValueOrCondition: '200 success',
      expectedState: 'Archived',
      actualExpression: 'status=Archived',
      evidenceIds: ['ev:gap-conflict'],
    }),
    assertion({
      id: 'ta:conflict-observed',
      testCaseId: 'tc:conflict-observed',
      category: 'http-status',
      expectedHttpStatus: 500,
      expectedValueOrCondition: '500',
      expectedState: 'Draft',
      actualExpression: 'status=Draft',
      evidenceIds: ['ev:gap-conflict'],
    }),
    assertion({
      id: 'ta:orphan',
      testCaseId: 'tc:orphan-rule',
      category: 'truthiness',
      expectedValueOrCondition: 'editorialOk true',
      actualExpression: 'editorialOk',
      evidenceIds: ['ev:gap-orphan'],
    }),
    assertion({
      id: 'ta:shared',
      testCaseId: 'tc:shared-rule',
      category: 'validation',
      expectedValueOrCondition: 'accepted',
      actualExpression: 'shared',
      evidenceIds: ['ev:gap-shared'],
    }),
    assertion({
      id: 'ta:ambiguous',
      testCaseId: 'tc:ambiguous',
      category: 'equality',
      expectedValueOrCondition: 'label',
      evidenceIds: ['ev:gap-ambiguous'],
    }),
    assertion({
      id: 'ta:stale',
      testCaseId: 'tc:stale',
      category: 'http-status',
      expectedHttpStatus: 400,
      expectedValueOrCondition: '400',
      expectedState: 'Archived',
      actualExpression: 'status=Archived',
      evidenceIds: ['ev:gap-stale'],
    }),
    assertion({
      id: 'ta:billing',
      testCaseId: 'tc:billing',
      category: 'equality',
      expectedValueOrCondition: 'total',
      evidenceIds: ['ev:gap-billing'],
    }),
    assertion({
      id: 'ta:owner-outcome',
      testCaseId: 'tc:owner-missing-actor',
      category: 'authorization',
      expectedHttpStatus: 403,
      expectedValueOrCondition: '403',
      evidenceIds: ['ev:gap-owner'],
    }),
    assertion({
      id: 'ta:compound',
      testCaseId: 'tc:compound',
      category: 'state',
      expectedValueOrCondition: 'canPublish true',
      actualExpression: 'status=Draft AND actor=owner',
      evidenceIds: ['ev:gap-compound'],
    }),
  ];

  const associations: TestAssociationRecord[] = [
    ruleAssoc('tc:required-pos', 'subj:rule-required-title', 'ta:required-pos'),
    ruleAssoc('tc:required-neg', 'subj:rule-required-title', 'ta:required-neg'),
    ruleAssoc('tc:min-boundary', 'subj:rule-title-min', 'ta:min-ok'),
    ruleAssoc('tc:min-boundary', 'subj:rule-title-min', 'ta:min-reject'),
    ruleAssoc('tc:min-partial', 'subj:rule-title-min', 'ta:min-only-ok'),
    ruleAssoc('tc:min-partial', 'subj:rule-title-min-pos', 'ta:min-only-ok'),
    ruleAssoc('tc:exclusive-bound', 'subj:rule-title-exclusive', 'ta:exclusive-reject'),
    ruleAssoc('tc:draft-ok', 'subj:rule-draft-only', 'ta:draft-ok'),
    ruleAssoc('tc:authz-backend', 'subj:rule-authz', 'ta:authz-ok'),
    ruleAssoc('tc:ui-disabled', 'subj:rule-ui-disabled', 'ta:ui-disabled'),
    ruleAssoc('tc:mock-repo', 'subj:rule-persist', 'ta:mock-repo', {
      relationshipType: 'mock-interaction',
    }),
    ruleAssoc('tc:mock-http', 'subj:rule-http-mock', 'ta:mock-http', {
      relationshipType: 'mock-interaction',
    }),
    ruleAssoc('tc:mock-http', 'subj:api-publish', 'ta:mock-http', {
      relationshipType: 'calls-api-operation',
    }),
    ruleAssoc('tc:wrong-input', 'subj:rule-reject-archived', 'ta:wrong-input'),
    ruleAssoc('tc:input-only', 'subj:rule-reject-archived', 'ta:input-only'),
    ruleAssoc('tc:multi-dim', 'subj:rule-reject-archived', 'ta:multi-status'),
    ruleAssoc('tc:multi-dim', 'subj:rule-reject-archived', 'ta:multi-state'),
    ruleAssoc('tc:param-static', 'subj:rule-title-min', 'ta:param-static'),
    ruleAssoc('tc:param-dynamic', 'subj:rule-title-min', 'ta:param-dynamic'),
    ruleAssoc('tc:req-match', 'subj:req-draft', 'ta:req-match', {
      relationshipType: 'related-to-requirement-revision',
      requirementRevision: 2,
    }),
    ruleAssoc('tc:req-match', 'subj:rule-draft-only', 'ta:req-match'),
    ruleAssoc('tc:req-partial', 'subj:req-draft', 'ta:req-partial', {
      relationshipType: 'related-to-requirement-revision',
      requirementRevision: 2,
    }),
    ruleAssoc('tc:conflict-approved', 'subj:req-draft', 'ta:conflict-approved', {
      relationshipType: 'related-to-requirement-revision',
      requirementRevision: 2,
    }),
    ruleAssoc('tc:conflict-approved', 'subj:rule-reject-archived', 'ta:conflict-approved'),
    ruleAssoc('tc:conflict-observed', 'subj:rule-draft-only', 'ta:conflict-observed'),
    ruleAssoc('tc:orphan-rule', 'subj:rule-orphan', 'ta:orphan'),
    ruleAssoc('tc:shared-rule', 'subj:rule-shared', 'ta:shared'),
    ruleAssoc('tc:shared-rule', 'subj:rule-shared-b', 'ta:shared'),
    assoc({
      id: 'tassoc:ambiguous',
      testCaseId: 'tc:ambiguous',
      subjectRefId: 'subj:fn-ambiguous',
      classification: 'AMBIGUOUS',
      reason: 'Ambiguous formatLabel candidates',
      evidenceIds: ['ev:gap-ambiguous'],
      freshness: 'current',
      relationshipType: 'invokes-symbol',
      assertionId: 'ta:ambiguous',
      candidateCanonicalIds: [
        'fn:web/src/lib/formatLabel.ts:formatLabel',
        'fn:web/src/lib/other.ts:formatLabel',
      ],
      behavioralEvidenceKind: 'ambiguous',
    }),
    assoc({
      id: 'tassoc:stale',
      testCaseId: 'tc:stale',
      subjectRefId: 'subj:rule-reject-archived',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Historical association preserved',
      evidenceIds: ['ev:gap-stale'],
      freshness: 'historical',
      sourceSnapshotId: GAP_SOURCE_SNAPSHOT_ID,
      originalSourceSnapshotId: 'snap:historical-gap',
      relationshipType: 'related-to-business-rule',
      assertionId: 'ta:stale',
      behavioralEvidenceKind: 'assertion-outcome-supported',
      subjectRole: 'subject-under-test',
    }),
    assoc({
      id: 'tassoc:structural',
      testCaseId: 'tc:structural-only',
      subjectRefId: 'subj:rule-title-min',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reason: 'Invokes validateTitle — structural only',
      evidenceIds: ['ev:gap-structural'],
      freshness: 'current',
      relationshipType: 'invokes-symbol',
      behavioralEvidenceKind: 'structural-only',
      subjectRole: 'subject-under-test',
    }),
    assoc({
      id: 'tassoc:billing',
      testCaseId: 'tc:billing',
      subjectRefId: 'subj:feat-billing',
      classification: 'INFERRED',
      reason: 'Feature association only',
      evidenceIds: ['ev:gap-billing'],
      freshness: 'current',
      relationshipType: 'related-to-feature',
      assertionId: 'ta:billing',
      behavioralEvidenceKind: 'structural-only',
    }),
    ruleAssoc('tc:owner-missing-actor', 'subj:rule-owner', 'ta:owner-outcome'),
    ruleAssoc('tc:compound', 'subj:rule-compound', 'ta:compound'),
  ];

  const businessRules = buildGapBusinessRules();
  const features = buildGapFeatures();
  const requirements = buildGapRequirements();
  const evidence = buildGapEvidence();

  const frameworks = [
    { id: 'vitest' as const, displayName: 'Vitest', supportStatus: 'partial-observation' as const },
    { id: 'xunit' as const, displayName: 'xUnit', supportStatus: 'partial-observation' as const },
  ];

  const snapshot: TestIntelligenceSnapshot = {
    schemaVersion: TEST_INTELLIGENCE_SCHEMA_VERSION,
    identity: {
      projectId: GAP_PROJECT_ID,
      sourceSnapshotId: GAP_SOURCE_SNAPSHOT_ID,
      sourceSnapshotContentHash: GAP_SOURCE_SNAPSHOT_HASH,
    },
    compatibility: {
      graphSchemaVersion: COMPATIBLE_GRAPH_SCHEMA_VERSION,
      documentationSchemaVersion: COMPATIBLE_DOCUMENTATION_SCHEMA_VERSION,
      sourceChunkSchemaVersion: COMPATIBLE_SOURCE_CHUNK_SCHEMA_VERSION,
      analyzerCompatibilityNotes: [
        'F10.5 isolated manual gap-evaluation fixture — not analyzer-derived inventory',
      ],
    },
    configuration: {
      includeManuallyConstructed: true,
      frameworks,
      notes: ['Isolated gap fixture — no target test execution'],
    },
    completeness: {
      staticDiscovery: 'fixture-only',
      assertionExtraction: 'fixture-only',
      associations: 'fixture-only',
      execution: 'none',
      limitations: [
        'Manually constructed gap-evaluation fixture',
        'No requirement satisfaction claims',
        'No test execution results',
      ],
    },
    frameworks,
    suites: [],
    testCases,
    assertions,
    subjects,
    evidenceLinks: [],
    evidence,
    associations,
    scenarios: [],
    executionReferences: [],
    diagnostics: [],
    coverage: {
      facets: {
        'test-inventory': { present: true, count: testCases.length },
        'assertion-evidence': { present: true, count: assertions.length },
        'static-associations': { present: true, count: associations.length },
        'scenario-association': { present: false, count: 0 },
        'requirement-traceability': { present: true },
        'execution-results': { present: false, count: 0 },
        'instrumented-code-coverage': { present: false },
        'mutation-testing': { present: false },
        'requirement-satisfaction': {
          present: false,
          notes: 'Never claimed from gap analysis',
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
      testCaseCount: testCases.length,
      assertionCount: assertions.length,
      associationCount: associations.length,
      unassignedTestCount: 0,
      ambiguousAssociationCount: 1,
      scenarioCount: 0,
      executionReferenceCount: 0,
      manuallyConstructedRecordCount: testCases.length,
      frameworkIds: ['vitest', 'xunit'],
      notes: ['F10.5 isolated gap fixture'],
    },
  };

  return {
    snapshot,
    businessRules,
    features,
    requirements,
    evidence,
    kind: 'isolated-manual',
  };
}

function ruleAssoc(
  testCaseId: string,
  subjectRefId: string,
  assertionId: string,
  extra?: Partial<TestAssociationRecord>,
): TestAssociationRecord {
  return assoc({
    id: `tassoc:${testCaseId}:${subjectRefId}:${assertionId}`,
    testCaseId,
    subjectRefId,
    classification: 'DIRECT_STATIC_EVIDENCE',
    reason: `Associated to ${subjectRefId}`,
    evidenceIds: ['ev:gap-generic'],
    freshness: 'current',
    relationshipType: 'related-to-business-rule',
    assertionId,
    behavioralEvidenceKind: 'assertion-outcome-supported',
    subjectRole: 'subject-under-test',
    ...extra,
  });
}

function sub(
  id: string,
  kind: TestSubjectReference['kind'],
  canonicalId: string,
  extra?: Partial<TestSubjectReference>,
): TestSubjectReference {
  return { id, kind, canonicalId, ...extra };
}

export function buildGapBusinessRules(): BusinessRuleRecord[] {
  return [
    rule('rule:required-title', 'validation', 'Title is required', {
      condition: { kind: 'not-equals', subject: 'title', value: '' },
      observedOutcome: 'accepted',
      rejectionOutcome: 'rejected',
      featureIds: ['feat:content-create'],
    }),
    rule('rule:title-min-length', 'validation', 'Title length must be at least 3', {
      condition: { kind: 'custom', raw: 'length >= 3' },
      observedOutcome: 'accepted',
      rejectionOutcome: 'rejected',
      featureIds: ['feat:content-create'],
    }),
    rule('rule:title-min-length-pos-only', 'validation', 'Title length must be at least 3 (pos-only evidence)', {
      condition: { kind: 'custom', raw: 'length >= 3' },
      observedOutcome: 'accepted',
      rejectionOutcome: 'rejected',
      featureIds: ['feat:content-create'],
    }),
    rule('rule:title-min-exclusive', 'validation', 'Title length must be greater than 3', {
      condition: { kind: 'custom', raw: 'length > 3' },
      observedOutcome: 'accepted',
      rejectionOutcome: 'rejected',
      featureIds: ['feat:content-create'],
    }),
    rule('rule:price-min-decimal', 'validation', 'Price must be at least 0.01', {
      condition: { kind: 'custom', raw: 'price >= 0.01' },
      observedOutcome: 'accepted',
      rejectionOutcome: 'rejected',
    }),
    rule('rule:title-non-empty', 'validation', 'Title must be non-empty string', {
      condition: { kind: 'not-equals', subject: 'title', value: '' },
      observedOutcome: 'accepted',
      rejectionOutcome: 'rejected',
      analysisLimitations: [
        'Empty-string rejection does not imply whitespace rejection unless source supports it',
      ],
    }),
    rule('rule:draft-only-publish', 'state-transition', 'Only Draft may be published', {
      condition: { kind: 'equals', subject: 'status', value: 'Draft' },
      observedOutcome: 'canPublish true',
      rejectionOutcome: '403',
      featureIds: ['feat:content-publish'],
    }),
    rule('rule:reject-archived-publish', 'state-transition', 'Archived content cannot be published', {
      condition: { kind: 'equals', subject: 'status', value: 'Archived' },
      observedOutcome: 'StatusCode 400',
      rejectionOutcome: '400',
      featureIds: ['feat:content-publish'],
    }),
    rule('rule:admin-publish', 'authorization', 'Admin may publish', {
      condition: { kind: 'equals', subject: 'role', value: 'admin' },
      observedOutcome: '200',
      featureIds: ['feat:content-publish'],
      actor: 'admin',
    }),
    rule('rule:frontend-publish-disabled', 'validation', 'Publish button disabled when not draft', {
      condition: { kind: 'truthy', subject: 'disabled' },
      observedOutcome: 'disabled true',
      featureIds: ['feat:content-publish'],
      analysisLimitations: ['Frontend UI restriction — not backend enforcement'],
    }),
    rule('rule:owner-can-edit', 'ownership', 'Only owner may edit', {
      condition: { kind: 'equals', subject: 'actorId', value: 'ownerId' },
      observedOutcome: 'allowed',
      rejectionOutcome: '403',
      actor: 'owner',
      featureIds: [],
    }),
    rule('rule:save-persists', 'persistence-constraint', 'Save persists content', {
      condition: { kind: 'truthy', subject: 'saved' },
      observedOutcome: 'persisted',
      analysisLimitations: ['Persistence rule'],
    }),
    rule('rule:publish-http', 'other', 'Publish HTTP contract', {
      condition: { kind: 'equals', subject: 'StatusCode', value: '200' },
      observedOutcome: '200',
      featureIds: ['feat:content-publish'],
    }),
    rule('rule:compound-draft-and-owner', 'state-transition', 'Draft AND owner may publish', {
      condition: { kind: 'custom', raw: 'status=Draft AND actor=owner' },
      observedOutcome: 'canPublish true',
      featureIds: ['feat:content-publish'],
    }),
    rule('rule:orphan-editorial-guard', 'validation', 'Orphan editorial guard without graph membership', {
      condition: { kind: 'truthy', subject: 'editorialOk' },
      observedOutcome: 'editorialOk true',
      featureIds: [],
      analysisLimitations: ['No graph membership'],
    }),
    rule('rule:shared-validation', 'validation', 'Shared validation across features', {
      condition: { kind: 'truthy', subject: 'shared' },
      observedOutcome: 'accepted',
      featureIds: ['feat:content-create', 'feat:content-publish'],
    }),
  ];
}

export function buildGapFeatures(): FeatureRecord[] {
  return [
    {
      id: 'feat:content-create',
      revision: 1,
      name: 'Content Create',
      description: 'Create draft content',
      businessRuleIds: ['rule:required-title', 'rule:title-min-length', 'rule:shared-validation'],
      requirementIds: ['req:title-quality'],
      testIds: [],
      evidenceIds: ['ev:gap-required'],
      confidence: 'high',
      observationClassification: 'observed',
      candidateStatus: 'human-defined',
      featureKind: 'feature',
    },
    {
      id: 'feat:content-publish',
      revision: 1,
      name: 'Content Publish',
      description: 'Publish draft content',
      apiOperations: ['POST /api/content/{id}/publish'],
      businessRuleIds: [
        'rule:draft-only-publish',
        'rule:reject-archived-publish',
        'rule:frontend-publish-disabled',
        'rule:admin-publish',
        'rule:shared-validation',
      ],
      requirementIds: ['req:only-draft-may-publish'],
      testIds: [],
      evidenceIds: ['ev:gap-draft'],
      confidence: 'high',
      observationClassification: 'observed',
      candidateStatus: 'human-defined',
      featureKind: 'feature',
    },
    {
      id: 'feat:billing-unrelated',
      revision: 1,
      name: 'Billing Unrelated',
      description: 'Unrelated workflow',
      businessRuleIds: [],
      requirementIds: [],
      testIds: [],
      evidenceIds: [],
      confidence: 'low',
      observationClassification: 'inferred',
      candidateStatus: 'human-defined',
      featureKind: 'feature',
    },
  ];
}

export function buildGapRequirements(): ApprovedRequirement[] {
  const now = '2026-12-05T00:00:00.000Z';
  return [
    {
      id: 'req:only-draft-may-publish',
      revision: 2,
      statement: 'Only Draft content may be published; Archived must be rejected with 400',
      acceptanceCriteria: [
        'Draft publish returns success',
        'Archived publish returns 400',
        'Published state also rejected',
      ],
      structuredAcceptance: [
        { kind: 'equals', subject: 'status', value: 'Draft' },
        { kind: 'equals', subject: 'status', value: 'Archived' },
      ],
      expectedBehavior: 'success',
      rejectedBehavior: '400',
      nonMachineComparableCriteriaIndexes: [2],
      status: 'approved',
      featureIds: ['feat:content-publish'],
      businessRuleIds: ['rule:draft-only-publish', 'rule:reject-archived-publish'],
      testIds: [],
      createdAt: now,
      updatedAt: now,
      title: 'Draft-only publish (rev 2)',
    },
    {
      id: 'req:title-quality',
      revision: 1,
      statement: 'Titles should feel high quality to editors',
      acceptanceCriteria: ['Editors like the title'],
      nonMachineComparableCriteriaIndexes: [0],
      status: 'approved',
      featureIds: ['feat:content-create'],
      businessRuleIds: ['rule:title-min-length'],
      testIds: [],
      createdAt: now,
      updatedAt: now,
      title: 'Natural-language-only title quality',
    },
  ];
}

function buildGapEvidence(): EvidenceReference[] {
  return [
    ev('ev:gap-required'),
    ev('ev:gap-min'),
    ev('ev:gap-exclusive'),
    ev('ev:gap-draft'),
    ev('ev:gap-authz'),
    ev('ev:gap-ui'),
    ev('ev:gap-persist'),
    ev('ev:gap-http'),
    ev('ev:gap-archived'),
    ev('ev:gap-req'),
    ev('ev:gap-conflict'),
    ev('ev:gap-orphan'),
    ev('ev:gap-shared'),
    ev('ev:gap-ambiguous'),
    ev('ev:gap-stale'),
    ev('ev:gap-structural'),
    ev('ev:gap-billing'),
    ev('ev:gap-owner'),
    ev('ev:gap-compound'),
    ev('ev:gap-generic'),
  ];
}

function rule(
  id: string,
  category: BusinessRuleRecord['category'],
  description: string,
  extra: Partial<BusinessRuleRecord>,
): BusinessRuleRecord {
  return {
    id,
    revision: 1,
    category,
    description,
    featureIds: [],
    evidenceIds: [`ev:${id}`],
    observationClassification: 'observed',
    confidence: 'high',
    approvalStatus: 'not-applicable',
    ...extra,
  };
}

function ev(id: string): EvidenceReference {
  return {
    id,
    kind: 'file-span',
    directness: 'direct',
    confidence: 'high',
    freshness: 'current',
    file: 'fixtures/gap-eval.ts',
    symbolName: id,
    contentHash: `hash:${id}`,
    sourceSnapshotId: GAP_SOURCE_SNAPSHOT_ID,
    untrustedSourceData: true,
  };
}
