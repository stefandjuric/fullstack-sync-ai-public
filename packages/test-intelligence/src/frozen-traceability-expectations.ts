/**
 * Frozen F10.3 traceability evaluation expectations.
 * Do not weaken these to accommodate implementation failures — fix associations instead.
 */
export const FROZEN_TRACEABILITY_EXPECTATIONS = {
  schemaVersion: '1.0.0',
  fixtureId: 'fixture-test-intelligence-traceability',
  targets: {
    directStructuralPrecision: 0.95,
    directStructuralRecall: 0.9,
    businessRulePrecision: 0.9,
    businessRuleSupportedRecall: 0.85,
    assertionOutcomePrecision: 0.9,
    assertionOutcomeSupportedRecall: 0.85,
    zeroCriticalFalseBehavioralClaims: true,
    zeroFalseRequirementSatisfactionClaims: true,
    zeroIncorrectFeatureMerges: true,
    validEvidenceForConfirmedAssociations: true,
  },
  /**
   * Ground truth keyed by test name substring → expected structural subjects (canonical ids).
   * Defined independently of implementation output.
   */
  structural: {
    required: [
      {
        testNameIncludes: 'accepts titles',
        canonicalIds: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
        relationshipTypes: ['invokes-symbol'],
      },
      {
        testNameIncludes: 'rejects short titles',
        canonicalIds: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
        relationshipTypes: ['invokes-symbol'],
      },
      {
        testNameIncludes: 'disables publish',
        canonicalIds: ['component:web/src/components/PublishButton.tsx:PublishButton'],
        relationshipTypes: ['renders-component'],
      },
      {
        testNameIncludes: 'allows publish only for Draft',
        canonicalIds: ['hook:web/src/hooks/usePublishStatus.ts:usePublishStatus'],
        relationshipTypes: ['renders-hook'],
      },
      {
        testNameIncludes: 'returns ok from mocked fetch',
        canonicalIds: [
          'fn:web/src/api/contentClient.ts:publishContent',
          'operation:POST /api/content/{id}/publish',
        ],
        relationshipTypes: ['invokes-symbol', 'mock-interaction', 'calls-api-operation'],
      },
      {
        testNameIncludes: 'checks length and truthiness',
        canonicalIds: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
        relationshipTypes: ['invokes-symbol'],
      },
    ],
    /** Must NOT appear as subject-under-test for the named test. */
    negatives: [
      {
        testNameIncludes: 'imports helper without invoking',
        forbiddenCanonicalIds: ['fn:web/src/lib/validateTitle.ts:unusedImportedHelper'],
      },
      {
        testNameIncludes: 'accepts titles',
        forbiddenAsPrimarySut: ['fn:web/src/lib/setupHelpers.ts:createDraftFixture'],
      },
      {
        testNameIncludes: 'unassigned smoke',
        expectUnassigned: true,
      },
    ],
  },
  businessRules: {
    required: [
      {
        testNameIncludes: 'accepts titles',
        ruleIds: ['rule:title-min-length'],
      },
      {
        testNameIncludes: 'rejects short titles',
        ruleIds: ['rule:title-min-length'],
      },
      {
        testNameIncludes: 'disables publish',
        ruleIds: ['rule:frontend-publish-disabled'],
      },
      {
        testNameIncludes: 'allows publish only for Draft',
        ruleIds: ['rule:draft-only-publish'],
      },
    ],
    negatives: [
      {
        testNameIncludes: 'disables publish',
        forbiddenRuleIds: ['rule:reject-archived-publish'],
        note: 'Frontend UI must not claim backend archived rejection',
      },
      {
        testNameIncludes: 'create form unrelated',
        forbiddenRuleIds: ['rule:draft-only-publish', 'rule:reject-archived-publish'],
      },
    ],
  },
  features: {
    required: [
      {
        testNameIncludes: 'accepts titles',
        featureIds: ['feat:content-create'],
      },
      {
        testNameIncludes: 'disables publish',
        featureIds: ['feat:content-publish'],
      },
    ],
    negatives: [
      {
        testNameIncludes: 'accepts titles',
        forbiddenFeatureIds: ['feat:billing-unrelated', 'feat:content-publish'],
        note: 'Create must not merge into publish or billing via shared infra',
      },
      {
        testNameIncludes: 'disables publish',
        forbiddenFeatureIds: ['feat:content-create', 'feat:billing-unrelated'],
      },
    ],
  },
  requirements: {
    requiredProposed: [
      {
        testNameIncludes: 'allows publish only for Draft',
        requirementId: 'req:only-draft-may-publish',
        revision: 2,
      },
    ],
    negatives: [
      {
        testNameIncludes: 'accepts titles',
        requirementId: 'req:title-quality',
        mustBeUnresolvedOrAbsentSatisfaction: true,
      },
      {
        anyTest: true,
        forbiddenSatisfactionClaim: true,
        forbiddenSupersededAsCurrent: {
          requirementId: 'req:only-draft-may-publish',
          revision: 1,
        },
      },
    ],
  },
  ambiguous: {
    requiredCandidatePairs: [
      {
        testNameIncludes: 'ambiguous formatLabel',
        canonicalIds: [
          'fn:web/src/lib/validateTitle.ts:formatLabel',
          'fn:web/src/lib/formatLabelAlt.ts:formatLabel',
        ],
      },
    ],
  },
  lifecycle: {
    mustPreserveReviewed: true,
    mustPreserveRejected: true,
    mustPreserveHistoricalStale: true,
  },
} as const;
