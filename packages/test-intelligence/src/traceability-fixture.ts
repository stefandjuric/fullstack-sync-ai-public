import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ApprovedRequirement,
  BusinessRuleRecord,
  EvidenceReference,
  FeatureRecord,
  RequirementAssociationRecord,
} from '@fssync/docs';
import { discoverTestsToIntelligence } from './discover.js';
import { testAssociationLogicalId, testSubjectLogicalId } from './identity.js';
import type {
  TestAssociationRecord,
  TestIntelligenceSnapshot,
  TestSubjectReference,
} from './types.js';
import type {
  TraceabilityGraphView,
  TraceabilityInput,
  TraceabilitySourceCatalogEntry,
} from './traceability-types.js';

export const TRACEABILITY_PROJECT_ID = 'fixture-test-intelligence-traceability';
export const TRACEABILITY_SOURCE_SNAPSHOT_ID = 'snap:f10-3-traceability';
export const TRACEABILITY_SOURCE_SNAPSHOT_HASH = 'hash-f10-3-traceability';

const here = path.dirname(fileURLToPath(import.meta.url));
export const TRACEABILITY_FIXTURE_ROOT = path.resolve(
  here,
  '../../../fixtures/test-intelligence-traceability',
);

export function buildTraceabilitySourceCatalog(): TraceabilitySourceCatalogEntry[] {
  return [
    {
      canonicalId: 'fn:web/src/lib/validateTitle.ts:validateTitle',
      kind: 'function',
      displayName: 'validateTitle',
      file: 'web/src/lib/validateTitle.ts',
      symbolName: 'validateTitle',
      exportNames: ['validateTitle'],
      graphNodeId: 'FUNCTION:web/src/lib/validateTitle.ts:validateTitle',
      featureId: 'feat:content-create',
      businessRuleId: 'rule:title-min-length',
    },
    {
      canonicalId: 'fn:web/src/lib/validateTitle.ts:unusedImportedHelper',
      kind: 'function',
      displayName: 'unusedImportedHelper',
      file: 'web/src/lib/validateTitle.ts',
      symbolName: 'unusedImportedHelper',
      exportNames: ['unusedImportedHelper'],
    },
    {
      canonicalId: 'fn:web/src/lib/validateTitle.ts:formatLabel',
      kind: 'function',
      displayName: 'formatLabel',
      file: 'web/src/lib/validateTitle.ts',
      symbolName: 'formatLabel',
      exportNames: ['formatLabel'],
      aliases: ['formatLabelA'],
    },
    {
      canonicalId: 'fn:web/src/lib/formatLabelAlt.ts:formatLabel',
      kind: 'function',
      displayName: 'formatLabel',
      file: 'web/src/lib/formatLabelAlt.ts',
      symbolName: 'formatLabel',
      exportNames: ['formatLabel'],
      aliases: ['formatLabelB'],
    },
    {
      canonicalId: 'fn:web/src/lib/setupHelpers.ts:createDraftFixture',
      kind: 'function',
      displayName: 'createDraftFixture',
      file: 'web/src/lib/setupHelpers.ts',
      symbolName: 'createDraftFixture',
      exportNames: ['createDraftFixture'],
      defaultRole: 'setup-helper',
    },
    {
      canonicalId: 'component:web/src/components/PublishButton.tsx:PublishButton',
      kind: 'react-component',
      displayName: 'PublishButton',
      file: 'web/src/components/PublishButton.tsx',
      symbolName: 'PublishButton',
      exportNames: ['PublishButton'],
      graphNodeId: 'COMPONENT:web/src/components/PublishButton.tsx:PublishButton',
      featureId: 'feat:content-publish',
      businessRuleId: 'rule:frontend-publish-disabled',
    },
    {
      canonicalId: 'component:web/src/components/PublishButton.tsx:CreateContentForm',
      kind: 'react-component',
      displayName: 'CreateContentForm',
      file: 'web/src/components/PublishButton.tsx',
      symbolName: 'CreateContentForm',
      exportNames: ['CreateContentForm'],
      featureId: 'feat:content-create',
    },
    {
      canonicalId: 'hook:web/src/hooks/usePublishStatus.ts:usePublishStatus',
      kind: 'react-hook',
      displayName: 'usePublishStatus',
      file: 'web/src/hooks/usePublishStatus.ts',
      symbolName: 'usePublishStatus',
      exportNames: ['usePublishStatus'],
      graphNodeId: 'HOOK:web/src/hooks/usePublishStatus.ts:usePublishStatus',
      featureId: 'feat:content-publish',
      businessRuleId: 'rule:draft-only-publish',
    },
    {
      canonicalId: 'operation:POST /api/content/{id}/publish',
      kind: 'api-operation',
      displayName: 'POST /api/content/{id}/publish',
      apiOperation: 'POST /api/content/{id}/publish',
      graphNodeId: 'operation:POST /api/content/{id}/publish',
      featureId: 'feat:content-publish',
    },
    {
      canonicalId: 'operation:POST /api/content',
      kind: 'api-operation',
      displayName: 'POST /api/content',
      apiOperation: 'POST /api/content',
      featureId: 'feat:content-create',
    },
    {
      canonicalId: 'fn:web/src/api/contentClient.ts:publishContent',
      kind: 'function',
      displayName: 'publishContent',
      file: 'web/src/api/contentClient.ts',
      symbolName: 'publishContent',
      exportNames: ['publishContent'],
      apiOperation: 'POST /api/content/{id}/publish',
      featureId: 'feat:content-publish',
    },
    {
      canonicalId: 'service:api/Services/ContentService.cs:ContentService',
      kind: 'backend-service',
      displayName: 'ContentService',
      file: 'api/Services/ContentService.cs',
      symbolName: 'ContentService',
      graphNodeId: 'FUNCTION:api/Services/ContentService.cs:ContentService',
      featureId: 'feat:content-publish',
      businessRuleId: 'rule:draft-only-publish',
    },
    {
      canonicalId: 'handler:api/Handlers/PublishContentHandler.cs:PublishContentHandler',
      kind: 'aspnet-endpoint',
      displayName: 'PublishContentHandler',
      file: 'api/Handlers/PublishContentHandler.cs',
      symbolName: 'PublishContentHandler',
      graphNodeId: 'FUNCTION:api/Handlers/PublishContentHandler.cs:PublishContentHandler',
      featureId: 'feat:content-publish',
      businessRuleId: 'rule:reject-archived-publish',
    },
    {
      canonicalId: 'fn:api/Validation/TitleValidator.cs:TitleValidator',
      kind: 'validation-rule',
      displayName: 'TitleValidator',
      file: 'api/Validation/TitleValidator.cs',
      symbolName: 'TitleValidator',
      businessRuleId: 'rule:title-min-length',
      featureId: 'feat:content-create',
    },
    {
      canonicalId: 'fn:api/Authorization/OwnershipGuard.cs:OwnershipGuard',
      kind: 'authorization-rule',
      displayName: 'OwnershipGuard',
      file: 'api/Authorization/OwnershipGuard.cs',
      symbolName: 'OwnershipGuard',
      businessRuleId: 'rule:owner-can-edit',
    },
    {
      canonicalId: 'fn:api/Shared/AuthService.cs:AuthService',
      kind: 'function',
      displayName: 'AuthService',
      file: 'api/Shared/AuthService.cs',
      symbolName: 'AuthService',
      sharedInfrastructure: true,
      graphNodeId: 'FUNCTION:api/Shared/AuthService.cs:AuthService',
    },
  ];
}

export function buildTraceabilityGraph(): TraceabilityGraphView {
  return {
    nodes: [
      {
        id: 'COMPONENT:web/src/components/PublishButton.tsx:PublishButton',
        type: 'COMPONENT',
        name: 'PublishButton',
      },
      {
        id: 'HOOK:web/src/hooks/usePublishStatus.ts:usePublishStatus',
        type: 'HOOK',
        name: 'usePublishStatus',
      },
      {
        id: 'operation:POST /api/content/{id}/publish',
        type: 'API_OPERATION',
        name: 'POST /api/content/{id}/publish',
      },
      {
        id: 'FUNCTION:api/Handlers/PublishContentHandler.cs:PublishContentHandler',
        type: 'FUNCTION',
        name: 'PublishContentHandler',
      },
      {
        id: 'FUNCTION:api/Services/ContentService.cs:ContentService',
        type: 'FUNCTION',
        name: 'ContentService',
      },
      {
        id: 'FUNCTION:api/Shared/AuthService.cs:AuthService',
        type: 'FUNCTION',
        name: 'AuthService',
        sharedInfrastructure: true,
      },
    ],
    edges: [
      {
        source: 'COMPONENT:web/src/components/PublishButton.tsx:PublishButton',
        target: 'HOOK:web/src/hooks/usePublishStatus.ts:usePublishStatus',
        type: 'USES_HOOK',
      },
      {
        source: 'HOOK:web/src/hooks/usePublishStatus.ts:usePublishStatus',
        target: 'operation:POST /api/content/{id}/publish',
        type: 'CONSUMES_API',
      },
      {
        source: 'FUNCTION:api/Handlers/PublishContentHandler.cs:PublishContentHandler',
        target: 'operation:POST /api/content/{id}/publish',
        type: 'DEPENDS_ON',
      },
      {
        source: 'FUNCTION:api/Handlers/PublishContentHandler.cs:PublishContentHandler',
        target: 'FUNCTION:api/Services/ContentService.cs:ContentService',
        type: 'CALLS',
      },
      {
        source: 'FUNCTION:api/Services/ContentService.cs:ContentService',
        target: 'FUNCTION:api/Shared/AuthService.cs:AuthService',
        type: 'CALLS',
      },
    ],
  };
}

export function buildTraceabilityEvidence(): EvidenceReference[] {
  const snap = TRACEABILITY_SOURCE_SNAPSHOT_ID;
  return [
    {
      id: 'ev:rule-title',
      kind: 'file-span',
      directness: 'direct',
      confidence: 'high',
      freshness: 'current',
      file: 'web/src/lib/validateTitle.ts',
      symbolName: 'validateTitle',
      sourceSnapshotId: snap,
      contentHash: 'h-title',
    },
    {
      id: 'ev:rule-draft',
      kind: 'file-span',
      directness: 'direct',
      confidence: 'high',
      freshness: 'current',
      file: 'api/Services/ContentService.cs',
      symbolName: 'ContentService',
      sourceSnapshotId: snap,
      contentHash: 'h-draft',
    },
    {
      id: 'ev:rule-archived',
      kind: 'file-span',
      directness: 'direct',
      confidence: 'high',
      freshness: 'current',
      file: 'api/Handlers/PublishContentHandler.cs',
      symbolName: 'PublishContentHandler',
      sourceSnapshotId: snap,
      contentHash: 'h-archived',
    },
    {
      id: 'ev:rule-frontend-disabled',
      kind: 'file-span',
      directness: 'direct',
      confidence: 'medium',
      freshness: 'current',
      file: 'web/src/components/PublishButton.tsx',
      symbolName: 'PublishButton',
      sourceSnapshotId: snap,
      contentHash: 'h-ui',
    },
    {
      id: 'ev:rule-owner',
      kind: 'file-span',
      directness: 'direct',
      confidence: 'high',
      freshness: 'current',
      file: 'api/Authorization/OwnershipGuard.cs',
      symbolName: 'OwnershipGuard',
      sourceSnapshotId: snap,
      contentHash: 'h-owner',
    },
    {
      id: 'ev:rule-orphan',
      kind: 'file-span',
      directness: 'direct',
      confidence: 'medium',
      freshness: 'current',
      file: 'api/Validation/orphan-editorial.ts',
      symbolName: 'orphanEditorialGuard',
      sourceSnapshotId: snap,
      contentHash: 'h-orphan',
      note: 'No graph membership — source-backed only',
    },
  ];
}

export function buildTraceabilityBusinessRules(): BusinessRuleRecord[] {
  return [
    {
      id: 'rule:title-min-length',
      revision: 1,
      category: 'validation',
      description: 'Title length must be at least 3',
      condition: { kind: 'equals', subject: 'validateTitle', value: 'true' },
      observedOutcome: 'true when length >= 3',
      featureIds: ['feat:content-create'],
      evidenceIds: ['ev:rule-title'],
      observationClassification: 'observed',
      confidence: 'high',
      approvalStatus: 'not-applicable',
    },
    {
      id: 'rule:draft-only-publish',
      revision: 1,
      category: 'state-transition',
      description: 'Only Draft may be published',
      condition: { kind: 'equals', subject: 'status', value: 'Draft' },
      observedOutcome: 'canPublish true',
      rejectionOutcome: '403',
      featureIds: ['feat:content-publish'],
      evidenceIds: ['ev:rule-draft'],
      observationClassification: 'observed',
      confidence: 'high',
      approvalStatus: 'not-applicable',
    },
    {
      id: 'rule:reject-archived-publish',
      revision: 1,
      category: 'state-transition',
      description: 'Archived content cannot be published',
      condition: { kind: 'equals', subject: 'status', value: 'Archived' },
      rejectionOutcome: '400',
      observedOutcome: 'StatusCode 400',
      featureIds: ['feat:content-publish'],
      evidenceIds: ['ev:rule-archived'],
      observationClassification: 'observed',
      confidence: 'high',
      approvalStatus: 'not-applicable',
    },
    {
      id: 'rule:frontend-publish-disabled',
      revision: 1,
      category: 'validation',
      description: 'Publish button disabled when not draft',
      condition: { kind: 'truthy', subject: 'disabled' },
      observedOutcome: 'disabled true',
      featureIds: ['feat:content-publish'],
      evidenceIds: ['ev:rule-frontend-disabled'],
      observationClassification: 'observed',
      confidence: 'medium',
      approvalStatus: 'not-applicable',
      analysisLimitations: ['Frontend UI restriction — not backend enforcement'],
    },
    {
      id: 'rule:owner-can-edit',
      revision: 1,
      category: 'ownership',
      description: 'Only owner may edit',
      condition: { kind: 'equals', subject: 'actorId', value: 'ownerId' },
      featureIds: [],
      evidenceIds: ['ev:rule-owner'],
      observationClassification: 'observed',
      confidence: 'high',
      approvalStatus: 'not-applicable',
    },
    {
      id: 'rule:orphan-editorial-guard',
      revision: 1,
      category: 'validation',
      description: 'Orphan editorial guard without graph membership',
      condition: { kind: 'truthy', subject: 'editorialOk' },
      featureIds: [],
      evidenceIds: ['ev:rule-orphan'],
      observationClassification: 'observed',
      confidence: 'medium',
      approvalStatus: 'not-applicable',
      analysisLimitations: ['No graph membership'],
    },
  ];
}

export function buildTraceabilityFeatures(): FeatureRecord[] {
  return [
    {
      id: 'feat:content-create',
      revision: 1,
      name: 'Content Create',
      description: 'Create draft content',
      frontendSymbolRefs: [
        'fn:web/src/lib/validateTitle.ts:validateTitle',
        'component:web/src/components/PublishButton.tsx:CreateContentForm',
      ],
      apiOperations: ['POST /api/content'],
      businessRuleIds: ['rule:title-min-length'],
      requirementIds: ['req:title-quality'],
      testIds: [],
      evidenceIds: ['ev:rule-title'],
      confidence: 'high',
      observationClassification: 'observed',
      candidateStatus: 'human-defined',
      featureKind: 'feature',
      sharedDependencyRefs: ['FUNCTION:api/Shared/AuthService.cs:AuthService'],
    },
    {
      id: 'feat:content-publish',
      revision: 1,
      name: 'Content Publish',
      description: 'Publish draft content',
      frontendSymbolRefs: [
        'component:web/src/components/PublishButton.tsx:PublishButton',
        'hook:web/src/hooks/usePublishStatus.ts:usePublishStatus',
      ],
      backendSymbolRefs: [
        'handler:api/Handlers/PublishContentHandler.cs:PublishContentHandler',
        'service:api/Services/ContentService.cs:ContentService',
      ],
      apiOperations: ['POST /api/content/{id}/publish'],
      businessRuleIds: [
        'rule:draft-only-publish',
        'rule:reject-archived-publish',
        'rule:frontend-publish-disabled',
      ],
      requirementIds: ['req:only-draft-may-publish'],
      testIds: [],
      evidenceIds: ['ev:rule-draft', 'ev:rule-archived'],
      confidence: 'high',
      observationClassification: 'observed',
      candidateStatus: 'human-defined',
      featureKind: 'feature',
      sharedDependencyRefs: ['FUNCTION:api/Shared/AuthService.cs:AuthService'],
    },
    {
      id: 'feat:billing-unrelated',
      revision: 1,
      name: 'Billing Unrelated',
      description: 'Unrelated workflow for negative control',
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

export function buildTraceabilityRequirements(): ApprovedRequirement[] {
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
        { kind: 'equals', subject: 'StatusCode', value: '400' },
      ],
      nonMachineComparableCriteriaIndexes: [2],
      status: 'approved',
      featureIds: ['feat:content-publish'],
      businessRuleIds: ['rule:draft-only-publish', 'rule:reject-archived-publish'],
      testIds: [],
      supersedesRequirementId: 'req:only-draft-may-publish',
      createdAt: now,
      updatedAt: now,
      title: 'Draft-only publish (rev 2)',
    },
    {
      id: 'req:only-draft-may-publish',
      revision: 1,
      statement: 'Only Draft may publish (superseded)',
      acceptanceCriteria: ['Draft only'],
      status: 'superseded',
      featureIds: ['feat:content-publish'],
      businessRuleIds: ['rule:draft-only-publish'],
      testIds: [],
      supersededByRequirementId: 'req:only-draft-may-publish',
      createdAt: now,
      updatedAt: now,
      title: 'Draft-only publish (rev 1 superseded)',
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

export function buildTraceabilityRequirementAssociations(): RequirementAssociationRecord[] {
  return [
    {
      id: 'ra:req-rule-draft',
      kind: 'requirement-rule',
      requirementId: 'req:only-draft-may-publish',
      requirementRevision: 2,
      targetId: 'rule:draft-only-publish',
      origin: 'human-approved',
      reviewStatus: 'accepted',
      confidence: 'high',
      claimsRequirementSatisfaction: false,
    },
    {
      id: 'ra:req-rule-archived',
      kind: 'requirement-rule',
      requirementId: 'req:only-draft-may-publish',
      requirementRevision: 2,
      targetId: 'rule:reject-archived-publish',
      origin: 'human-approved',
      reviewStatus: 'accepted',
      confidence: 'high',
      claimsRequirementSatisfaction: false,
    },
    {
      id: 'ra:req-feat-publish',
      kind: 'requirement-feature',
      requirementId: 'req:only-draft-may-publish',
      requirementRevision: 2,
      targetId: 'feat:content-publish',
      origin: 'human-approved',
      reviewStatus: 'accepted',
      confidence: 'high',
      claimsRequirementSatisfaction: false,
    },
    {
      id: 'ra:req-nl-rule',
      kind: 'requirement-rule',
      requirementId: 'req:title-quality',
      requirementRevision: 1,
      targetId: 'rule:title-min-length',
      origin: 'human-approved',
      reviewStatus: 'accepted',
      confidence: 'medium',
      claimsRequirementSatisfaction: false,
    },
  ];
}

export function buildPreservedAssociationSeed(snapshot: TestIntelligenceSnapshot): {
  readonly previousSubjects: TestSubjectReference[];
  readonly previousAssociations: TestAssociationRecord[];
} {
  const reviewedSubject: TestSubjectReference = {
    id: testSubjectLogicalId({
      kind: 'function',
      canonicalId: 'fn:web/src/lib/validateTitle.ts:validateTitle',
    }),
    kind: 'function',
    canonicalId: 'fn:web/src/lib/validateTitle.ts:validateTitle',
    displayName: 'validateTitle',
  };
  const rejectedSubject: TestSubjectReference = {
    id: testSubjectLogicalId({
      kind: 'feature',
      canonicalId: 'feat:billing-unrelated',
    }),
    kind: 'feature',
    canonicalId: 'feat:billing-unrelated',
    displayName: 'Billing Unrelated',
  };
  const staleSubject: TestSubjectReference = {
    id: testSubjectLogicalId({
      kind: 'function',
      canonicalId: 'fn:removed-historical-symbol',
    }),
    kind: 'function',
    canonicalId: 'fn:removed-historical-symbol',
    displayName: 'removedHistorical',
    unresolvedReason: 'Subject removed from current catalog',
  };

  const seedTest =
    snapshot.testCases.find((t) => t.name.includes('accepts titles')) ?? snapshot.testCases[0]!;

  const reviewed: TestAssociationRecord = {
    id: testAssociationLogicalId({
      testCaseId: seedTest.id,
      subjectRefId: reviewedSubject.id,
      classification: 'HUMAN_REVIEWED',
      relationshipType: 'invokes-symbol',
    }),
    testCaseId: seedTest.id,
    subjectRefId: reviewedSubject.id,
    classification: 'HUMAN_REVIEWED',
    reviewStatus: 'accepted',
    reason: 'Human-reviewed direct validation association',
    evidenceIds: [...seedTest.evidenceIds.slice(0, 1)],
    sourceSnapshotId: TRACEABILITY_SOURCE_SNAPSHOT_ID,
    reviewedBy: 'architect',
    reviewedAt: '2026-12-01T00:00:00.000Z',
    freshness: 'current',
    satisfactionClaim: 'unverified',
    relationshipType: 'invokes-symbol',
    subjectRole: 'subject-under-test',
  };

  const rejected: TestAssociationRecord = {
    id: testAssociationLogicalId({
      testCaseId: seedTest.id,
      subjectRefId: rejectedSubject.id,
      classification: 'REJECTED',
      relationshipType: 'related-to-feature',
    }),
    testCaseId: seedTest.id,
    subjectRefId: rejectedSubject.id,
    classification: 'REJECTED',
    reviewStatus: 'rejected',
    reason: 'Rejected unrelated billing feature association',
    evidenceIds: [...seedTest.evidenceIds.slice(0, 1)],
    sourceSnapshotId: TRACEABILITY_SOURCE_SNAPSHOT_ID,
    reviewedBy: 'architect',
    reviewedAt: '2026-12-01T00:00:00.000Z',
    freshness: 'current',
    satisfactionClaim: 'unverified',
    relationshipType: 'related-to-feature',
  };

  const stale: TestAssociationRecord = {
    id: testAssociationLogicalId({
      testCaseId: seedTest.id,
      subjectRefId: staleSubject.id,
      classification: 'STALE',
      relationshipType: 'invokes-symbol',
    }),
    testCaseId: seedTest.id,
    subjectRefId: staleSubject.id,
    classification: 'STALE',
    reviewStatus: 'stale',
    reason: 'Stale evidence for removed symbol',
    evidenceIds: [...seedTest.evidenceIds.slice(0, 1)],
    sourceSnapshotId: 'snap:historical-old',
    freshness: 'historical',
    satisfactionClaim: 'unverified',
    relationshipType: 'invokes-symbol',
    analysisLimitations: ['Historical evidence must not be presented as current'],
  };

  return {
    previousSubjects: [reviewedSubject, rejectedSubject, staleSubject],
    previousAssociations: [reviewed, rejected, stale],
  };
}

/**
 * Run frontend discovery against the traceability fixture and assemble a full
 * TraceabilityInput (catalog + docs + graph + preserved history).
 */
export function buildAnalyzerDerivedTraceabilityInput(options?: {
  readonly includeBackend?: boolean;
}): TraceabilityInput {
  const discovered = discoverTestsToIntelligence({
    projectRoot: TRACEABILITY_FIXTURE_ROOT,
    projectId: TRACEABILITY_PROJECT_ID,
    sourceSnapshotId: TRACEABILITY_SOURCE_SNAPSHOT_ID,
    sourceSnapshotContentHash: TRACEABILITY_SOURCE_SNAPSHOT_HASH,
    frontendRoot: 'web',
    frontendTsconfig: 'web/tsconfig.json',
    backendRoot: options?.includeBackend ? 'api' : undefined,
    csharpAnalyzer: options?.includeBackend ? 'auto' : undefined,
  });

  const preserved = buildPreservedAssociationSeed(discovered.snapshot);
  return {
    snapshot: discovered.snapshot,
    sourceCatalog: buildTraceabilitySourceCatalog(),
    graph: buildTraceabilityGraph(),
    businessRules: buildTraceabilityBusinessRules(),
    features: buildTraceabilityFeatures(),
    requirements: buildTraceabilityRequirements(),
    requirementAssociations: buildTraceabilityRequirementAssociations(),
    documentationEvidence: buildTraceabilityEvidence(),
    previousAssociations: preserved.previousAssociations,
    previousSubjects: preserved.previousSubjects,
    options: { maxIndirectDepth: 2, maxIndirectFanOut: 8 },
  };
}
