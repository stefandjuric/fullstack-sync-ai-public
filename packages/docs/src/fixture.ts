import { createHash } from 'node:crypto';
import { redactSourceText } from '@fssync/core';
import {
  businessRuleLogicalId,
  conditionFingerprint,
  evidenceLogicalId,
  featureLogicalId,
  relationshipLogicalId,
  testLogicalId,
} from './identity.js';
import { DOCUMENTATION_SCHEMA_VERSION, COMPATIBLE_GRAPH_SCHEMA_VERSION } from './schema-version.js';
import type {
  ApprovedRequirement,
  BusinessRuleRecord,
  DocumentationArtifact,
  DocumentationSnapshot,
  EvidenceReference,
  FeatureRecord,
  TestReference,
} from './types.js';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export const FIXTURE_SOURCE_SNAPSHOT_ID = 'docs-fixture-admin-publish-v1';
export const FIXTURE_PROJECT_ID = 'proj:docs-foundation-fixture';

/**
 * Controlled synthetic React + ASP.NET Core documentation artifact.
 * Does not claim automatic extraction — records are authored for foundation tests.
 */
export function buildFoundationFixtureArtifact(options?: {
  readonly documentationRevision?: number;
  readonly staleEvidence?: boolean;
  readonly observedAllowsForbiddenTransition?: boolean;
}): DocumentationArtifact {
  const sourceSnapshotId = FIXTURE_SOURCE_SNAPSHOT_ID;
  const feFile = 'web/src/features/admin/PublishForm.tsx';
  const beFile = 'api/Admin/PublishContentHandler.cs';
  const testFile = 'api.Tests/PublishContentHandlerTests.cs';

  const feText = redactSourceText(
    [
      'export function PublishForm({ canPublish, title }: Props) {',
      '  const disabled = !canPublish || !title.trim();',
      '  return <button disabled={disabled}>Publish</button>;',
      '}',
    ].join('\n'),
  );
  const beValidationText = redactSourceText(
    [
      'if (string.IsNullOrWhiteSpace(request.Title))',
      '    return Results.ValidationProblem(...);',
    ].join('\n'),
  );
  const beAuthText = redactSourceText(
    '[Authorize(Roles = "Admin")]\npublic async Task<IResult> Handle(...)',
  );
  const beTransitionForbidden = redactSourceText(
    'if (entity.Status == ContentStatus.Published)\n    return Results.Conflict("Already published");',
  );
  const beTransitionAllowed = redactSourceText(
    '// newer observation: republish permitted\nreturn Results.Ok();',
  );
  const transitionText = options?.observedAllowsForbiddenTransition
    ? beTransitionAllowed
    : beTransitionForbidden;

  const feHash = sha256(feText);
  const beValHash = sha256(beValidationText);
  const beAuthHash = sha256(beAuthText);
  const beTransHash = sha256(transitionText);
  const fileHashFe = sha256(`file:${feFile}`);
  const fileHashBe = sha256(`file:${beFile}`);

  const featureId = featureLogicalId({
    name: 'Admin content publish',
    domain: 'editorial',
    module: 'admin',
    entryPoints: ['PublishForm', 'POST /api/admin/content/{id}/publish'],
  });

  const evFe = evidenceLogicalId({
    kind: 'file-span',
    sourceSnapshotId,
    file: feFile,
    symbolName: 'PublishForm',
    contentHash: feHash,
    graphNodeId: 'n:fe:PublishForm',
  });
  const evVal = evidenceLogicalId({
    kind: 'file-span',
    sourceSnapshotId,
    file: beFile,
    symbolName: 'PublishContentHandler',
    contentHash: beValHash,
    graphNodeId: 'n:be:PublishContentHandler',
  });
  const evAuth = evidenceLogicalId({
    kind: 'file-span',
    sourceSnapshotId,
    file: beFile,
    symbolName: 'PublishContentHandler',
    contentHash: beAuthHash,
    graphNodeId: 'n:be:PublishContentHandler',
  });
  const evTrans = evidenceLogicalId({
    kind: 'file-span',
    sourceSnapshotId,
    file: beFile,
    symbolName: 'PublishContentHandler',
    contentHash: beTransHash,
    graphNodeId: 'n:be:PublishContentHandler',
  });
  const evUnresolved = evidenceLogicalId({
    kind: 'symbol',
    sourceSnapshotId,
    file: beFile,
    symbolName: 'UnknownPolicyHook',
  });

  const evidence: EvidenceReference[] = [
    {
      id: evFe,
      kind: 'file-span',
      directness: 'direct',
      confidence: 'high',
      freshness: 'current',
      file: feFile,
      symbolName: 'PublishForm',
      graphNodeId: 'n:fe:PublishForm',
      span: { startLine: 1, startColumn: 1, endLine: 4, endColumn: 2 },
      contentHash: feHash,
      sourceFileHash: fileHashFe,
      sourceSnapshotId,
      untrustedSourceData: true,
      redactedExcerpt: feText,
      redacted: feText.includes('[redacted]'),
    },
    {
      id: evVal,
      kind: 'file-span',
      directness: 'direct',
      confidence: 'high',
      freshness: 'current',
      file: beFile,
      symbolName: 'PublishContentHandler',
      graphNodeId: 'n:be:PublishContentHandler',
      span: { startLine: 10, startColumn: 1, endLine: 12, endColumn: 40 },
      contentHash: beValHash,
      sourceFileHash: fileHashBe,
      sourceSnapshotId,
      untrustedSourceData: true,
      redactedExcerpt: beValidationText,
    },
    {
      id: evAuth,
      kind: 'file-span',
      directness: 'direct',
      confidence: 'high',
      freshness: 'current',
      file: beFile,
      symbolName: 'PublishContentHandler',
      graphNodeId: 'n:be:PublishContentHandler',
      contentHash: beAuthHash,
      sourceFileHash: fileHashBe,
      sourceSnapshotId,
      untrustedSourceData: true,
      redactedExcerpt: beAuthText,
    },
    {
      id: evTrans,
      kind: 'file-span',
      directness: 'direct',
      confidence: options?.observedAllowsForbiddenTransition ? 'medium' : 'high',
      freshness: options?.staleEvidence ? 'stale' : 'current',
      file: beFile,
      symbolName: 'PublishContentHandler',
      graphNodeId: 'n:be:PublishContentHandler',
      contentHash: beTransHash,
      sourceFileHash: options?.staleEvidence ? sha256('file:stale') : fileHashBe,
      sourceSnapshotId,
      untrustedSourceData: true,
      redactedExcerpt: transitionText,
      note: options?.staleEvidence ? 'sourceFileHash diverges from current snapshot file hash' : undefined,
    },
    {
      id: evUnresolved,
      kind: 'symbol',
      directness: 'unresolved',
      confidence: 'unknown',
      freshness: 'unknown',
      file: beFile,
      symbolName: 'UnknownPolicyHook',
      sourceSnapshotId,
      unresolvedReason: 'Symbol referenced in comments but not resolved in graph.',
    },
  ];

  const validationFp = conditionFingerprint({
    structured: { kind: 'truthy', subject: 'request.Title', raw: 'not null/whitespace' },
  });
  const authFp = conditionFingerprint({
    structured: { kind: 'equals', subject: 'role', value: 'Admin' },
  });
  const transitionFp = conditionFingerprint({
    structured: {
      kind: 'equals',
      subject: 'entity.Status',
      value: options?.observedAllowsForbiddenTransition ? 'any' : 'Published',
      raw: options?.observedAllowsForbiddenTransition
        ? 'republish-allowed'
        : 'reject-when-already-published',
    },
  });
  const inferredFp = conditionFingerprint({
    description: 'owner may edit draft — inferred from naming only',
  });

  const ruleValidationId = businessRuleLogicalId({
    category: 'validation',
    featureIds: [featureId],
    conditionFingerprint: validationFp,
    evidenceContentHashes: [beValHash],
  });
  const ruleAuthId = businessRuleLogicalId({
    category: 'authorization',
    featureIds: [featureId],
    conditionFingerprint: authFp,
    evidenceContentHashes: [beAuthHash],
  });
  const ruleTransitionId = businessRuleLogicalId({
    category: 'state-transition',
    featureIds: [featureId],
    conditionFingerprint: transitionFp,
    evidenceContentHashes: [beTransHash],
  });
  const ruleInferredId = businessRuleLogicalId({
    category: 'ownership',
    featureIds: [featureId],
    conditionFingerprint: inferredFp,
  });
  const ruleUnresolvedId = businessRuleLogicalId({
    category: 'unresolved',
    featureIds: [featureId],
    conditionFingerprint: conditionFingerprint({ description: 'unknown policy hook' }),
    evidenceContentHashes: [],
  });

  const rules: BusinessRuleRecord[] = [
    {
      id: ruleValidationId,
      revision: 1,
      category: 'validation',
      description: 'Publish handler rejects empty titles.',
      trigger: 'POST publish',
      condition: { kind: 'truthy', subject: 'request.Title', raw: 'not null/whitespace' },
      rejectionOutcome: 'ValidationProblem',
      featureIds: [featureId],
      evidenceIds: [evVal],
      observationClassification: 'observed',
      confidence: 'high',
      approvalStatus: 'not-applicable',
    },
    {
      id: ruleAuthId,
      revision: 1,
      category: 'authorization',
      description: 'Publish endpoint requires Admin role.',
      actor: 'Admin',
      condition: { kind: 'equals', subject: 'role', value: 'Admin' },
      featureIds: [featureId],
      evidenceIds: [evAuth],
      observationClassification: 'observed',
      confidence: 'high',
      approvalStatus: 'not-applicable',
    },
    {
      id: ruleTransitionId,
      revision: options?.observedAllowsForbiddenTransition ? 2 : 1,
      category: 'state-transition',
      description: options?.observedAllowsForbiddenTransition
        ? 'Observed implementation permits republish of already-published content.'
        : 'Observed implementation rejects publish when content is already Published.',
      condition: {
        kind: 'equals',
        subject: 'entity.Status',
        value: options?.observedAllowsForbiddenTransition ? 'any' : 'Published',
        raw: options?.observedAllowsForbiddenTransition
          ? 'republish-allowed'
          : 'reject-when-already-published',
      },
      observedOutcome: options?.observedAllowsForbiddenTransition ? 'Ok' : 'Conflict',
      featureIds: [featureId],
      evidenceIds: [evTrans],
      observationClassification: 'observed',
      confidence: options?.observedAllowsForbiddenTransition ? 'medium' : 'high',
      approvalStatus: 'not-applicable',
      analysisLimitations: options?.observedAllowsForbiddenTransition
        ? ['Observation changed; does not rewrite approved requirements.']
        : undefined,
    },
    {
      id: ruleInferredId,
      revision: 1,
      category: 'ownership',
      description: 'Inferred: draft owner may edit — naming-only signal.',
      featureIds: [featureId],
      evidenceIds: [],
      observationClassification: 'inferred',
      confidence: 'low',
      approvalStatus: 'not-applicable',
      analysisLimitations: ['No direct authorization evidence for ownership edit path.'],
    },
    {
      id: ruleUnresolvedId,
      revision: 1,
      category: 'unresolved',
      description: 'Unresolved policy hook mentioned near handler.',
      featureIds: [featureId],
      evidenceIds: [evUnresolved],
      observationClassification: 'unresolved',
      confidence: 'unknown',
      approvalStatus: 'not-applicable',
    },
  ];

  const requirementId = 'req:admin-publish-no-republish-v1';
  const requirement: ApprovedRequirement = {
    id: requirementId,
    revision: 1,
    statement:
      'A content item that is already in Published status must not be published again via the admin publish operation.',
    acceptanceCriteria: [
      'When Status is Published, publish returns a conflict or equivalent rejection.',
      'No silent transition that leaves Status Published after a second publish call.',
    ],
    status: 'approved',
    approval: {
      approvedBy: 'architect@example.com',
      approvedAt: '2026-12-05T00:00:00.000Z',
      source: 'human',
      note: 'Explicit F9.1 foundation approval for fixture.',
    },
    featureIds: [featureId],
    businessRuleIds: [ruleTransitionId],
    testIds: [],
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
  };

  const testId = testLogicalId({
    framework: 'xunit',
    file: testFile,
    symbolName: 'Rejects_when_already_published',
  });
  // Fill requirement.testIds after test id known — rebuild requirement with test link
  const requirementFinal: ApprovedRequirement = {
    ...requirement,
    testIds: [testId],
  };

  const test: TestReference = {
    id: testId,
    framework: 'xunit',
    file: testFile,
    symbolName: 'Rejects_when_already_published',
    featureIds: [featureId],
    ruleIds: [ruleTransitionId],
    requirementIds: [requirementId],
    evidenceIds: [evTrans],
    confidence: 'medium',
    assertionNotes: ['Expects HTTP conflict when already published'],
    coverageClaim: 'discovered-only',
  };

  const feature: FeatureRecord = {
    id: featureId,
    revision: 1,
    name: 'Admin content publish',
    description:
      'Admin publishes content from the React editor through the ASP.NET publish handler.',
    domain: 'editorial',
    module: 'admin',
    scope: 'cross-layer',
    actors: ['Admin'],
    entryPoints: ['PublishForm', 'POST /api/admin/content/{id}/publish'],
    frontendSymbolRefs: ['PublishForm'],
    apiOperations: ['POST /api/admin/content/{id}/publish'],
    backendSymbolRefs: ['PublishContentHandler'],
    dtoRefs: ['PublishContentRequest'],
    persistenceRefs: ['ContentEntity'],
    businessRuleIds: rules.map((r) => r.id),
    requirementIds: [requirementId],
    testIds: [testId],
    evidenceIds: [evFe, evVal, evAuth, evTrans],
    confidence: 'high',
    observationClassification: 'observed',
  };

  const relationships = [
    {
      id: relationshipLogicalId({
        kind: 'feature-contains-rule',
        fromId: featureId,
        toId: ruleTransitionId,
      }),
      kind: 'feature-contains-rule' as const,
      fromId: featureId,
      toId: ruleTransitionId,
      origin: 'source-backed' as const,
      confidence: 'high' as const,
    },
    {
      id: relationshipLogicalId({
        kind: 'feature-references-operation',
        fromId: featureId,
        toId: featureId, // placeholder — operation is string on feature; use evidence for API
      }),
      kind: 'feature-references-operation' as const,
      fromId: featureId,
      toId: evVal,
      origin: 'source-backed' as const,
      confidence: 'high' as const,
      note: 'Operation linkage via handler evidence (foundation; F9.3 may refine).',
    },
    {
      id: relationshipLogicalId({
        kind: 'rule-supported-by-evidence',
        fromId: ruleTransitionId,
        toId: evTrans,
      }),
      kind: 'rule-supported-by-evidence' as const,
      fromId: ruleTransitionId,
      toId: evTrans,
      origin: 'source-backed' as const,
      confidence: 'high' as const,
    },
    {
      id: relationshipLogicalId({
        kind: 'requirement-associated-with-feature',
        fromId: requirementId,
        toId: featureId,
      }),
      kind: 'requirement-associated-with-feature' as const,
      fromId: requirementId,
      toId: featureId,
      origin: 'human-approved' as const,
      confidence: 'high' as const,
    },
    {
      id: relationshipLogicalId({
        kind: 'observed-rule-associated-with-requirement',
        fromId: ruleTransitionId,
        toId: requirementId,
      }),
      kind: 'observed-rule-associated-with-requirement' as const,
      fromId: ruleTransitionId,
      toId: requirementId,
      origin: 'human-approved' as const,
      confidence: 'medium' as const,
      claimsRequirementSatisfaction: false,
      note: 'Association for drift prep; does not claim satisfaction.',
    },
    {
      id: relationshipLogicalId({
        kind: 'test-associated-with-requirement',
        fromId: testId,
        toId: requirementId,
      }),
      kind: 'test-associated-with-requirement' as const,
      fromId: testId,
      toId: requirementId,
      origin: 'source-backed' as const,
      confidence: 'medium' as const,
    },
  ];

  const snapshot: DocumentationSnapshot = {
    schemaVersion: DOCUMENTATION_SCHEMA_VERSION,
    identity: {
      projectId: FIXTURE_PROJECT_ID,
      projectName: 'docs-foundation-fixture',
      sourceSnapshotId,
      sourceSnapshotContentHash: sha256('fixture-tree-v1'),
      graphSchemaVersion: COMPATIBLE_GRAPH_SCHEMA_VERSION,
      sourceChunkSchemaVersion: '1.0.0',
      analyzerVersions: {
        'docs-foundation': 'f9.1',
      },
    },
    documentationRevision: options?.documentationRevision ?? 1,
    createdAt: '2026-12-05T00:00:00.000Z',
    features: [feature],
    businessRules: rules,
    requirements: [requirementFinal],
    evidence,
    tests: [test],
    relationships,
    diagnostics: [],
    unresolvedNotes: [
      'UnknownPolicyHook could not be resolved to a graph node.',
    ],
    analysisLimitations: [
      'F9.1 foundation fixture — records are manually constructed, not auto-extracted.',
      'Static analysis does not prove runtime authorization or test passage.',
    ],
  };

  return {
    snapshot,
    execution: {
      generatedAt: '2026-12-05T00:00:00.000Z',
      generator: '@fssync/docs/fixture',
    },
  };
}
