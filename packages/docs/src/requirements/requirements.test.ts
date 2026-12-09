import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  addRequirementAssociation,
  approveRequirementRevision,
  applySuggestionsAsProposed,
  buildTraceabilityReport,
  createEmptyRequirementStore,
  createRequirementDraft,
  createRequirementRevision,
  defineHumanFeature,
  discoverFeaturesToDocumentation,
  evaluateFeatureDiscovery,
  linkHumanFeatureToCandidate,
  meetsFeatureAccuracyGates,
  mergeDiscoveryPreservingHumanDecisions,
  renderTraceabilityReportMarkdown,
  reviewRequirementAssociation,
  suggestRequirementAssociations,
  validateDocumentationArtifact,
  validateRequirementDraft,
  type FrozenFeatureEvalSpec,
} from '../index.js';
import {
  assertRoslynSemanticMode,
  requireRoslynAnalyzerForAccuracyGates,
} from '../test-support/require-roslyn-semantic.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixtureRoot = path.join(repoRoot, 'fixtures/docs-feature-discovery-fixture');

function loadSpec(): FrozenFeatureEvalSpec {
  return JSON.parse(
    fs.readFileSync(path.join(fixtureRoot, 'expected-features.json'), 'utf8'),
  ) as FrozenFeatureEvalSpec;
}

describe('F9.4 precise ownership and requirements lifecycle', () => {
  it('associates distinct handlers in the same C# file by span ownership', () => {
    requireRoslynAnalyzerForAccuracyGates();
    const approved = JSON.parse(
      fs.readFileSync(path.join(fixtureRoot, 'approved-requirements/req-no-republish.json'), 'utf8'),
    );
    const result = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });
    assertRoslynSemanticMode(result.artifact.snapshot.identity.analyzerVersions.backend);

    const published = result.artifact.snapshot.businessRules.find((r) =>
      /ContentStatus\.Published/.test(r.description),
    );
    const createTitle = result.artifact.snapshot.businessRules.find((r) =>
      /CreateContentRequest|Create\b.*Title|early-return: string.IsNullOrWhiteSpace\(request.Title\)/.test(
        r.description,
      ),
    );
    expect(published).toBeTruthy();
    const pubAssoc = result.associations.filter((a) => a.ruleId === published!.id);
    expect(pubAssoc.some((a) => a.membership === 'direct')).toBe(true);
    const pubFeature = result.artifact.snapshot.features.find((f) =>
      pubAssoc.some((a) => a.featureId === f.id),
    );
    expect(pubFeature?.name).toMatch(/publish/i);
    expect(pubFeature?.name).not.toMatch(/admin content$/i);

    if (createTitle) {
      const createAssoc = result.associations.filter((a) => a.ruleId === createTitle.id);
      const createFeature = result.artifact.snapshot.features.find((f) =>
        createAssoc.some((a) => a.featureId === f.id && a.membership === 'direct'),
      );
      if (createFeature) {
        expect(createFeature.id).not.toBe(pubFeature?.id);
      }
    }
  });

  it('keeps synthetic feature gates after precise association', () => {
    requireRoslynAnalyzerForAccuracyGates();
    const approved = JSON.parse(
      fs.readFileSync(path.join(fixtureRoot, 'approved-requirements/req-no-republish.json'), 'utf8'),
    );
    const result = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });
    assertRoslynSemanticMode(result.artifact.snapshot.identity.analyzerVersions.backend);
    const metrics = evaluateFeatureDiscovery(result, loadSpec(), result);
    const gates = meetsFeatureAccuracyGates(metrics);
    expect(gates.precisionOk).toBe(true);
    expect(gates.recallOk).toBe(true);
    expect(gates.negativesOk).toBe(true);
    expect(gates.noIncorrectMerges).toBe(true);
    expect(result.inventory.reconciled).toBe(true);
  });

  it('supports draft → approve → revise → supersede with immutable approved revisions', () => {
    let store = createEmptyRequirementStore();
    store = defineHumanFeature(
      store,
      {
        name: 'Admin content publishing',
        description: 'Human-defined publishing capability.',
        domain: 'editorial',
        entryPoints: ['POST /api/admin/content/{id}/publish'],
        apiOperations: ['POST /api/admin/content/{id}/publish'],
        exclusions: ['billing'],
      },
      { definedBy: 'fixture-reviewer', note: 'Synthetic human feature' },
    );
    const humanId = store.humanFeatures[0]!.id;

    const draft = createRequirementDraft({
      id: 'req:publish-draft-only-v1',
      title: 'Publish only from Draft',
      statement: 'An admin must not publish content unless it is in Draft status.',
      acceptanceCriteria: [
        'When status is not Draft, publish is rejected.',
        'Reviewer judgment of UX wording is non-machine-comparable.',
      ],
      nonMachineComparableCriteriaIndexes: [1],
      featureIds: [humanId],
      expectedBehavior: 'Conflict when already published',
      rejectedBehavior: 'Silent success from Published status',
      priority: 'critical',
    });
    expect(validateRequirementDraft(draft)).toEqual([]);
    store = {
      ...store,
      requirements: [...store.requirements, draft],
    };

    store = approveRequirementRevision(store, draft.id, {
      approvedBy: 'fixture-reviewer',
      approvedAt: '2026-01-02T00:00:00.000Z',
      source: 'human',
      note: 'Synthetic approval metadata — not cryptographic identity',
    });
    const approved = store.requirements.find((r) => r.id === draft.id)!;
    expect(approved.status).toBe('approved');
    expect(approved.approval?.approvedBy).toBe('fixture-reviewer');

    const beforeStatement = approved.statement;
    store = createRequirementRevision(store, draft.id, {
      statement: 'An admin must not publish content unless it is in Draft or InReview status.',
    });
    const history = store.requirements.filter((r) => r.id.includes('publish-draft-only'));
    expect(history.some((r) => r.status === 'superseded' && r.statement === beforeStatement)).toBe(
      true,
    );
    const newDraft = store.requirements.find((r) => r.id === draft.id)!;
    expect(newDraft.status).toBe('draft');
    expect(newDraft.revision).toBe(2);
    expect(newDraft.approval).toBeUndefined();

    store = approveRequirementRevision(store, draft.id, {
      approvedBy: 'fixture-reviewer',
      approvedAt: '2026-01-03T00:00:00.000Z',
      source: 'human',
    });
    expect(store.requirements.find((r) => r.id === draft.id)?.status).toBe('approved');
  });

  it('preserves rejected associations and marks stale evidence across refresh', () => {
    const approvedReq = JSON.parse(
      fs.readFileSync(path.join(fixtureRoot, 'approved-requirements/req-no-republish.json'), 'utf8'),
    );
    const discovery = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approvedReq],
    });

    let store = createEmptyRequirementStore();
    store = defineHumanFeature(
      store,
      {
        name: 'Admin content publishing',
        description: 'Human-defined',
        entryPoints: ['POST /api/admin/content/{id}/publish'],
      },
      { definedBy: 'fixture-reviewer' },
    );
    const humanId = store.humanFeatures[0]!.id;
    const candidate = discovery.artifact.snapshot.features.find((f) => /publish/i.test(f.name))!;
    store = linkHumanFeatureToCandidate(store, humanId, candidate.id, {
      reviewStatus: 'accepted',
      reviewedBy: 'fixture-reviewer',
    });

    const draft = createRequirementDraft({
      id: 'req:no-evidence-v1',
      statement: 'Requirement without sufficient implementation evidence.',
      acceptanceCriteria: ['No backend handler exists for this capability yet.'],
      featureIds: [humanId],
    });
    store = { ...store, requirements: [...store.requirements, draft] };
    store = approveRequirementRevision(store, draft.id, {
      approvedBy: 'fixture-reviewer',
      approvedAt: '2026-01-02T00:00:00.000Z',
      source: 'human',
    });

    store = applySuggestionsAsProposed(store, draft.id, discovery.artifact.snapshot);
    const proposed = store.associations.find(
      (a) => a.requirementId === draft.id && a.reviewStatus === 'proposed',
    );
    expect(proposed).toBeTruthy();
    store = reviewRequirementAssociation(store, proposed!.id, {
      reviewStatus: 'rejected',
      reviewedBy: 'fixture-reviewer',
      note: 'Rejected synthetic association',
    });

    // Attach an evidence-backed accepted association then refresh with missing evidence → stale
    const evId = discovery.artifact.snapshot.evidence[0]?.id;
    expect(evId).toBeTruthy();
    store = addRequirementAssociation(store, {
      kind: 'requirement-evidence',
      requirementId: draft.id,
      targetId: evId!,
      origin: 'human-approved',
      reviewStatus: 'accepted',
      evidenceIds: [evId!],
    });

    // Simulate source refresh that drops the linked evidence id → stale association.
    const refreshedSnapshot = {
      ...discovery.artifact.snapshot,
      evidence: discovery.artifact.snapshot.evidence.filter((e) => e.id !== evId),
    };
    const { snapshot, store: refreshed } = mergeDiscoveryPreservingHumanDecisions(
      refreshedSnapshot,
      store,
    );
    expect(refreshed.associations.some((a) => a.reviewStatus === 'rejected')).toBe(true);
    expect(snapshot.requirements.some((r) => r.id === draft.id && r.status === 'approved')).toBe(
      true,
    );
    expect(
      refreshed.associations.some(
        (a) => a.kind === 'requirement-evidence' && a.reviewStatus === 'stale',
      ),
    ).toBe(true);

    const report = buildTraceabilityReport(snapshot, refreshed);
    const md = renderTraceabilityReportMarkdown(report);
    expect(md).toContain('Traceability ≠ satisfaction');
    expect(report.requirements.every((r) => r.satisfactionClaim === 'unverified')).toBe(true);
    expect(report.requirements.every((r) => r.verificationClaim === 'unverified')).toBe(true);
    // Full discovery artifact remains valid; refreshed snapshot intentionally dropped evidence.
    validateDocumentationArtifact(discovery.artifact);
  });

  it('prepares F9.5 drift-readiness relationship states without detecting drift', () => {
    // Scenario A: approved req unchanged while implementation observation differs — prepared only
    const reqA = createRequirementDraft({
      id: 'req:drift-prep-a',
      statement: 'Publishing is prohibited unless content status is Draft.',
      acceptanceCriteria: ['Published status must reject publish.'],
    });
    let store = createEmptyRequirementStore();
    store = { ...store, requirements: [reqA] };
    store = approveRequirementRevision(store, reqA.id, {
      approvedBy: 'fixture-reviewer',
      approvedAt: '2026-01-01T00:00:00.000Z',
      source: 'human',
    });
    expect(store.requirements.find((r) => r.id === reqA.id)?.statement).toContain('Draft');

    // Scenario B: reviewed association becomes stale when evidence disappears
    store = addRequirementAssociation(store, {
      kind: 'requirement-symbol',
      requirementId: reqA.id,
      targetId: 'backend:endpoint:missing-handler',
      origin: 'human-approved',
      reviewStatus: 'accepted',
      evidenceIds: ['ev:missing'],
    });
    const emptySnap = {
      schemaVersion: '1.0.0' as const,
      identity: {
        projectId: 'proj:drift-prep',
        projectName: 'drift-prep',
        sourceSnapshotId: 'drift-prep-v1',
        graphSchemaVersion: '1.1.0',
      },
      documentationRevision: 1,
      createdAt: '1970-01-01T00:00:00.000Z',
      features: [],
      businessRules: [],
      requirements: store.requirements,
      evidence: [],
      tests: [],
      relationships: [],
      diagnostics: [],
      unresolvedNotes: [],
      analysisLimitations: [],
    };
    const merged = mergeDiscoveryPreservingHumanDecisions(emptySnap, store);
    expect(
      merged.store.associations.some((a) => a.targetId.includes('missing-handler') && a.reviewStatus === 'stale'),
    ).toBe(true);

    // Scenario C/D: suggestions must not claim backend satisfaction or complete test verification
    const suggestions = suggestRequirementAssociations(
      store.requirements.find((r) => r.id === reqA.id)!,
      merged.snapshot,
    );
    expect(suggestions.every((s) => s.reasons.every((r) => !/satisf/i.test(r)))).toBe(true);
    const report = buildTraceabilityReport(merged.snapshot, merged.store);
    expect(report.requirements[0]?.satisfactionClaim).toBe('unverified');
    expect(report.requirements[0]?.verificationClaim).toBe('unverified');
  });

  it('rejects invalid approval provenance on drafts', () => {
    const draft = createRequirementDraft({
      id: 'req:bad-approval',
      statement: 'x',
      acceptanceCriteria: ['y'],
    });
    expect(() =>
      approveRequirementRevision(
        { requirements: [{ ...draft, approval: undefined }], associations: [], humanFeatures: [] },
        draft.id,
        { approvedBy: '', approvedAt: '2026-01-01T00:00:00.000Z', source: 'human' },
      ),
    ).toThrow(/approvedBy/);
  });
});
