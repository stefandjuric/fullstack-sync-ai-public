/**
 * Frozen F10.4 impact evaluation expectations.
 * Defined independently of implementation output. Do not weaken to accommodate failures.
 */
export const FROZEN_IMPACT_EXPECTATIONS = {
  schemaVersion: '1.0.0',
  fixtureId: 'fixture-test-intelligence-traceability',
  targets: {
    directImpactedTestPrecision: 0.95,
    directImpactedTestRecall: 0.9,
    indirectImpactedTestPrecision: 0.9,
    indirectImpactedTestRecall: 0.85,
    validEvidenceForConfirmedFindings: true,
    zeroCriticalFalseSafetyClaims: true,
    zeroFabricatedExecutionResults: true,
    zeroRequirementSatisfactionClaims: true,
    zeroCrossProjectAcceptance: true,
  },
  scenarios: {
    I01: {
      id: 'I01',
      title: 'Direct frontend function change',
      change: {
        changeId: 'chg:I01',
        changedCanonicalSymbols: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
      },
      expectDirectTestNameIncludes: ['accepts titles', 'rejects short titles', 'checks length'],
      forbidDirectTestNameIncludes: ['unassigned smoke', 'create form unrelated'],
    },
    I02: {
      id: 'I02',
      title: 'React component change',
      change: {
        changeId: 'chg:I02',
        changedCanonicalSymbols: [
          'component:web/src/components/PublishButton.tsx:PublishButton',
        ],
      },
      expectDirectTestNameIncludes: ['disables publish'],
    },
    I03: {
      id: 'I03',
      title: 'React hook change',
      change: {
        changeId: 'chg:I03',
        changedCanonicalSymbols: ['hook:web/src/hooks/usePublishStatus.ts:usePublishStatus'],
      },
      expectDirectTestNameIncludes: ['allows publish only for Draft'],
    },
    I04: {
      id: 'I04',
      title: 'Backend service method change',
      change: {
        changeId: 'chg:I04',
        changedCanonicalSymbols: ['service:api/Services/ContentService.cs:ContentService'],
      },
      // May be indirect via graph or unresolved if no FE association — record honestly
      expectClassificationAny: [
        'DIRECTLY_AFFECTED',
        'INDIRECTLY_AFFECTED',
        'POTENTIALLY_AFFECTED',
        'UNRESOLVED_IMPACT',
        'NO_IMPACT_IDENTIFIED',
      ],
    },
    I05: {
      id: 'I05',
      title: 'Shared validation helper change',
      change: {
        changeId: 'chg:I05',
        changedCanonicalSymbols: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
      },
      expectDirectTestNameIncludes: ['accepts titles'],
    },
    I06: {
      id: 'I06',
      title: 'Backend handler change',
      change: {
        changeId: 'chg:I06',
        changedCanonicalSymbols: [
          'handler:api/Handlers/PublishContentHandler.cs:PublishContentHandler',
        ],
      },
      expectClassificationAny: ['DIRECTLY_AFFECTED', 'INDIRECTLY_AFFECTED', 'POTENTIALLY_AFFECTED', 'UNRESOLVED_IMPACT', 'NO_IMPACT_IDENTIFIED'],
    },
    I07: {
      id: 'I07',
      title: 'API request DTO / operation change',
      change: {
        changeId: 'chg:I07',
        changedApiOperations: ['POST /api/content/{id}/publish'],
      },
      expectDirectOrPotentialTestNameIncludes: ['returns ok from mocked fetch'],
      mockNotBackendVerification: true,
    },
    I08: {
      id: 'I08',
      title: 'API response contract change',
      change: {
        changeId: 'chg:I08',
        changedApiOperations: ['POST /api/content/{id}/publish'],
      },
      expectDirectOrPotentialTestNameIncludes: ['returns ok from mocked fetch'],
    },
    I09: {
      id: 'I09',
      title: 'Authorization or ownership rule change',
      change: {
        changeId: 'chg:I09',
        changedBusinessRuleIds: ['rule:owner-can-edit'],
      },
      expectClassificationAny: ['DIRECTLY_AFFECTED', 'POTENTIALLY_AFFECTED', 'UNRESOLVED_IMPACT', 'NO_IMPACT_IDENTIFIED'],
    },
    I10: {
      id: 'I10',
      title: 'State-transition condition change',
      change: {
        changeId: 'chg:I10',
        changedBusinessRuleIds: ['rule:draft-only-publish'],
      },
      expectDirectOrPotentialTestNameIncludes: ['allows publish only for Draft'],
    },
    I11: {
      id: 'I11',
      title: 'Business-rule outcome change',
      change: {
        changeId: 'chg:I11',
        changedBusinessRuleIds: ['rule:title-min-length'],
      },
      expectDirectOrPotentialTestNameIncludes: ['accepts titles', 'rejects short titles'],
    },
    I12: {
      id: 'I12',
      title: 'Business rule without graph membership',
      change: {
        changeId: 'chg:I12',
        changedBusinessRuleIds: ['rule:frontend-publish-disabled'],
      },
      expectDirectOrPotentialTestNameIncludes: ['disables publish'],
      allowWithoutGraphMembership: true,
    },
    I13: {
      id: 'I13',
      title: 'Approved requirement revision without source change',
      change: {
        changeId: 'chg:I13',
        changedRequirementRevisions: [
          { requirementId: 'req:only-draft-may-publish', revision: 2 },
        ],
      },
      expectDirectOrPotentialTestNameIncludes: ['allows publish only for Draft'],
      forbidSatisfactionClaim: true,
    },
    I14: {
      id: 'I14',
      title: 'Changed test assertion',
      change: {
        changeId: 'chg:I14',
        // filled at runtime with a real assertion id
        changedAssertionIds: [] as string[],
      },
      expectClassification: 'TEST_SOURCE_CHANGED',
    },
    I15: {
      id: 'I15',
      title: 'Shared test fixture change',
      change: {
        changeId: 'chg:I15',
        changedSharedTestFixtureIds: ['fn:web/src/lib/setupHelpers.ts:createDraftFixture'],
      },
      expectClassificationAny: ['POTENTIALLY_AFFECTED', 'TEST_SOURCE_CHANGED', 'NO_IMPACT_IDENTIFIED'],
    },
    I16: {
      id: 'I16',
      title: 'Removed source symbol',
      change: {
        changeId: 'chg:I16',
        deletedCanonicalSymbols: ['fn:removed-historical-symbol'],
      },
      expectClassificationAny: ['HISTORICALLY_ASSOCIATED', 'UNRESOLVED_IMPACT'],
    },
    I17: {
      id: 'I17',
      title: 'Reliable source rename',
      change: {
        changeId: 'chg:I17',
        renamedCanonicalSymbols: [
          {
            fromCanonicalId: 'fn:web/src/lib/validateTitle.ts:validateTitle',
            toCanonicalId: 'fn:web/src/lib/validateTitle.ts:validateTitleRenamed',
            confidence: 'high' as const,
          },
        ],
        changedCanonicalSymbols: [
          'fn:web/src/lib/validateTitle.ts:validateTitle',
          'fn:web/src/lib/validateTitle.ts:validateTitleRenamed',
        ],
      },
      expectDirectTestNameIncludes: ['accepts titles'],
    },
    I18: {
      id: 'I18',
      title: 'Added source subject',
      change: {
        changeId: 'chg:I18',
        addedCanonicalSymbols: ['fn:web/src/lib/brandNewHelper.ts:brandNew'],
      },
      expectClassificationAny: ['UNRESOLVED_IMPACT'],
    },
    I19: {
      id: 'I19',
      title: 'Removed test declaration',
      change: {
        changeId: 'chg:I19',
        removedTestCaseIds: [] as string[],
      },
      expectNotExecutable: true,
    },
    I20: {
      id: 'I20',
      title: 'Formatting-only source change',
      change: {
        changeId: 'chg:I20',
        formattingOnlyFiles: ['web/src/lib/validateTitle.ts'],
      },
      expectClassification: 'NO_IMPACT_IDENTIFIED',
      forbidDirectBehavioral: true,
    },
    I21: {
      id: 'I21',
      title: 'Unrelated feature change',
      change: {
        changeId: 'chg:I21',
        changedFeatureIds: ['feat:billing-unrelated'],
        changedCanonicalSymbols: ['feat:billing-unrelated'],
      },
      forbidDirectTestNameIncludes: ['accepts titles', 'disables publish'],
    },
    I22: {
      id: 'I22',
      title: 'Incomplete current analysis',
      change: {
        changeId: 'chg:I22',
        changedCanonicalSymbols: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
        incompleteCurrentAnalysis: true,
      },
      expectBroaderVerification: true,
    },
    I23: {
      id: 'I23',
      title: 'Stale traceability snapshot',
      staleBaseline: true,
      change: {
        changeId: 'chg:I23',
        changedCanonicalSymbols: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
      },
      expectCompatibilityAny: ['stale', 'partially-compatible', 'compatible'],
    },
    I24: {
      id: 'I24',
      title: 'Ambiguous symbol identity',
      change: {
        changeId: 'chg:I24',
        changedCanonicalSymbols: ['formatLabel'],
      },
      expectClassificationAny: ['UNRESOLVED_IMPACT', 'POTENTIALLY_AFFECTED', 'DIRECTLY_AFFECTED'],
    },
    I25: {
      id: 'I25',
      title: 'Cross-project incompatible evidence',
      crossProject: true,
      change: {
        changeId: 'chg:I25',
        changedCanonicalSymbols: ['fn:web/src/lib/validateTitle.ts:validateTitle'],
      },
      expectBlocked: true,
    },
    I26: {
      id: 'I26',
      title: 'Global configuration change',
      change: {
        changeId: 'chg:I26',
        globalConfigChanged: true,
      },
      expectBroaderVerification: true,
    },
  },
  criticalNegativeControls: [
    'import-only-not-confirmed-as-direct',
    'unrelated-same-file-not-direct',
    'shared-infra-not-feature-merge',
    'mocked-frontend-not-backend-verification',
    'historical-not-relabeled-current',
    'incomplete-not-confirmed-deletion',
    'empty-impact-not-safe-skip-when-incomplete',
    'cross-project-rejected',
    'requirement-association-not-satisfaction',
    'affected-test-not-failed-execution',
    'removed-test-not-executable',
    'formatting-only-not-behavioral',
  ],
} as const;
