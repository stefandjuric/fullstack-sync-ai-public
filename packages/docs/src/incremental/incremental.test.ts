import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ApprovedRequirement } from '../types.js';
import {
  approveRequirementRevision,
  buildSourceInventory,
  compareDocumentationSemanticEquivalence,
  createEmptyRequirementStore,
  createRequirementDraft,
  detectDocumentationSourceChanges,
  discoverFeaturesToDocumentation,
  DocumentationUpdatePersistenceError,
  evidenceIsFresh,
  executeDocumentationUpdate,
  mergeIncrementalObservations,
  persistDocumentationUpdate,
  planDocumentationUpdate,
  serializeDocumentationArtifact,
  verifyReusableRecords,
  writeDocumentationArtifactFile,
  writeInterruptedUpdateTemp,
  type DocumentationSnapshot,
  type SourceInventory,
} from '../index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixtureRoot = path.join(repoRoot, 'fixtures/docs-feature-discovery-fixture');

function loadApproved(): ApprovedRequirement {
  return JSON.parse(
    fs.readFileSync(
      path.join(fixtureRoot, 'approved-requirements/req-no-republish.json'),
      'utf8',
    ),
  ) as ApprovedRequirement;
}

function copyFixture(): string {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f96-'));
  fs.cpSync(fixtureRoot, dest, { recursive: true });
  return dest;
}

function inventoryFor(root: string, sourceSnapshotId: string): SourceInventory {
  return buildSourceInventory({
    projectRoot: root,
    sourceSnapshotId,
    frontendRoot: 'web',
    backendRoot: 'api',
    openApiPath: 'openapi.json',
    configPath: 'fssync.config.json',
  });
}

function discover(root: string, sourceSnapshotId: string, approved: ApprovedRequirement) {
  return discoverFeaturesToDocumentation({
    projectRoot: root,
    sourceSnapshotId,
    projectId: 'proj:docs-feature-discovery',
    projectName: 'docs-feature-discovery-fixture',
    frontendRoot: 'web',
    frontendTsconfig: 'web/tsconfig.json',
    backendRoot: path.join(root, 'api'),
    openApiPath: 'openapi.json',
    csharpAnalyzer: 'auto',
    approvedRequirements: [approved],
  });
}

describe('F9.6 incremental documentation updates', () => {
  it('detects adds/modifies/deletes/renames by content hash (not mtime)', () => {
    const root = copyFixture();
    const prev = inventoryFor(root, 'snap-a');
    const target = path.join(root, 'web/src/shared/validationHelper.ts');
    const original = fs.readFileSync(target, 'utf8');
    fs.writeFileSync(target, `${original}\nexport function extra() { return true; }\n`);
    fs.writeFileSync(path.join(root, 'web/src/shared/brandNew.ts'), 'export const x = 1;\n');
    fs.unlinkSync(path.join(root, 'web/src/features/local/DraftPreviewPage.tsx'));

    const renamedFrom = path.join(root, 'web/src/features/billing/OrdersPage.tsx');
    const renamedTo = path.join(root, 'web/src/features/billing/OrdersPageRenamed.tsx');
    fs.renameSync(renamedFrom, renamedTo);

    const cs = detectDocumentationSourceChanges({
      projectRoot: root,
      previousSourceSnapshotId: 'snap-a',
      currentSourceSnapshotId: 'snap-b',
      previousInventory: prev,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
    });

    expect(cs.modifiedFiles).toContain('web/src/shared/validationHelper.ts');
    expect(cs.addedFiles).toContain('web/src/shared/brandNew.ts');
    expect(cs.deletedFiles).toContain('web/src/features/local/DraftPreviewPage.tsx');
    expect(cs.renames.some((r) => r.fromPath.endsWith('OrdersPage.tsx') && r.toPath.endsWith('OrdersPageRenamed.tsx'))).toBe(
      true,
    );
    expect(cs.reasons).toEqual(expect.arrayContaining(['source-content-changed', 'source-file-added', 'source-file-deleted', 'source-file-renamed']));
  });

  it('plans NO_CHANGE when inventory is identical', () => {
    const root = copyFixture();
    const approved = loadApproved();
    const inv = inventoryFor(root, 'snap-a');
    const discovery = discover(root, 'snap-a', approved);
    const { plan } = planDocumentationUpdate({
      projectRoot: root,
      previousSnapshot: discovery.artifact.snapshot,
      currentSourceSnapshotId: 'snap-a',
      previousInventory: inv,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
      dryRun: true,
    });
    expect(plan.mode).toBe('NO_CHANGE');
    expect(plan.analyzerExecutionScope).toBe('none');
    expect(plan.dryRun).toBe(true);
  });

  it('plans REQUIREMENT_ONLY_UPDATE without source reanalysis', () => {
    const root = copyFixture();
    const approved = loadApproved();
    const inv = inventoryFor(root, 'snap-a');
    const discovery = discover(root, 'snap-a', approved);
    let store = createEmptyRequirementStore();
    const draft = createRequirementDraft({
      id: 'req:incremental-only',
      statement: 'Authors may not republish after publish.',
      acceptanceCriteria: ['Conflict when already published'],
    });
    store = { ...store, requirements: [draft] };
    store = approveRequirementRevision(store, draft.id, {
      approvedBy: 'tester',
      approvedAt: '1970-01-01T00:00:00.000Z',
      source: 'human',
    });
    const { plan } = planDocumentationUpdate({
      projectRoot: root,
      previousSnapshot: discovery.artifact.snapshot,
      currentSourceSnapshotId: 'snap-a',
      previousInventory: inv,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
      currentRequirements: store.requirements,
    });
    expect(plan.mode).toBe('REQUIREMENT_ONLY_UPDATE');
    expect(plan.requiredReanalysis).toBe(false);
    expect(plan.analyzerExecutionScope).toBe('none');
  });

  it('invalidates shared helper dependents and falls back to full analyzer scope', () => {
    const root = copyFixture();
    const approved = loadApproved();
    const inv = inventoryFor(root, 'snap-a');
    const discovery = discover(root, 'snap-a', approved);
    fs.writeFileSync(
      path.join(root, 'web/src/shared/validationHelper.ts'),
      `export function isNonEmpty(value: string): boolean {\n  return value.trim().length > 1;\n}\n`,
    );
    const { plan } = planDocumentationUpdate({
      projectRoot: root,
      previousSnapshot: discovery.artifact.snapshot,
      currentSourceSnapshotId: 'snap-b',
      previousInventory: inv,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
      currentGraph: undefined,
    });
    expect(plan.mode).toBe('FULL_ANALYSIS_FALLBACK');
    expect(plan.analyzerExecutionScope).toBe('full-project');
    expect(plan.changeSet.modifiedFiles).toContain('web/src/shared/validationHelper.ts');
    expect(
      plan.affectedScope.invalidations.some((i) => i.reasons.includes('shared-helper-impact')) ||
        plan.affectedScope.filePaths.includes('web/src/shared/validationHelper.ts'),
    ).toBe(true);
  });

  it('detects OpenAPI and config invalidation', () => {
    const root = copyFixture();
    const approved = loadApproved();
    const inv = inventoryFor(root, 'snap-a');
    const discovery = discover(root, 'snap-a', approved);

    const openapi = JSON.parse(fs.readFileSync(path.join(root, 'openapi.json'), 'utf8')) as {
      paths: Record<string, unknown>;
    };
    openapi.paths['/api/admin/content/{id}/publish'] = {
      post: { operationId: 'publishContentV2', responses: { '200': { description: 'ok' } } },
    };
    fs.writeFileSync(path.join(root, 'openapi.json'), JSON.stringify(openapi, null, 2));

    const cfgPlan = planDocumentationUpdate({
      projectRoot: root,
      previousSnapshot: discovery.artifact.snapshot,
      currentSourceSnapshotId: 'snap-b',
      previousInventory: inv,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
    });
    expect(cfgPlan.plan.changeSet.changedOpenApi).toBe(true);
    expect(cfgPlan.plan.mode).toBe('FULL_ANALYSIS_FALLBACK');

    // restore openapi hash baseline via new inventory then tweak config
    const inv2 = inventoryFor(root, 'snap-b');
    const cfg = JSON.parse(fs.readFileSync(path.join(root, 'fssync.config.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    cfg.backend = { ...(cfg.backend as object), csharpAnalyzer: 'static-subset' };
    fs.writeFileSync(path.join(root, 'fssync.config.json'), JSON.stringify(cfg, null, 2));
    const configPlan = planDocumentationUpdate({
      projectRoot: root,
      previousSnapshot: {
        ...discovery.artifact.snapshot,
        identity: { ...discovery.artifact.snapshot.identity, sourceSnapshotId: 'snap-b' },
      },
      currentSourceSnapshotId: 'snap-c',
      previousInventory: inv2,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
    });
    expect(configPlan.plan.changeSet.changedProjectConfig).toBe(true);
    expect(configPlan.plan.mode).toBe('FULL_ANALYSIS_FALLBACK');
  });

  it('rejects stale evidence reuse and preserves observations under failed analysis', () => {
    const root = copyFixture();
    const approved = loadApproved();
    const discovery = discover(root, 'snap-a', approved);
    const snap = discovery.artifact.snapshot;
    const ev = snap.evidence.find((e) => e.file && e.sourceFileHash);
    expect(ev).toBeTruthy();
    expect(
      evidenceIsFresh(ev!, { [ev!.file!]: '0'.repeat(64) }),
    ).toBe(false);

    const freshness = verifyReusableRecords({
      previous: snap,
      currentSourceSnapshotId: 'snap-b',
      currentFileHashes: { [ev!.file!]: '0'.repeat(64) },
      invalidatedIds: new Set(),
      allowReuse: true,
    });
    expect(freshness.staleEvidenceIds).toContain(ev!.id);

    const merge = mergeIncrementalObservations({
      previous: snap,
      discovered: {
        ...snap,
        businessRules: [],
        evidence: [],
        identity: { ...snap.identity, sourceSnapshotId: 'snap-b' },
      },
      currentSourceSnapshotId: 'snap-b',
      currentFileHashes: Object.fromEntries(
        inventoryFor(root, 'snap-b').files.map((f) => [f.path, f.contentHash]),
      ),
      affectedRuleIds: new Set(snap.businessRules.map((r) => r.id)),
      affectedFeatureIds: new Set(snap.features.map((f) => f.id)),
      affectedEvidenceIds: new Set(snap.evidence.map((e) => e.id)),
      affectedTestIds: new Set(),
      analysisCompleteness: 'failed',
      documentationRevision: snap.documentationRevision + 1,
    });
    expect(merge.removedRuleIds).toHaveLength(0);
    expect(merge.preservedRuleIds.length).toBe(snap.businessRules.length);

    const partial = mergeIncrementalObservations({
      previous: snap,
      discovered: {
        ...snap,
        businessRules: snap.businessRules.slice(0, 1),
        identity: { ...snap.identity, sourceSnapshotId: 'snap-b' },
      },
      currentSourceSnapshotId: 'snap-b',
      currentFileHashes: Object.fromEntries(
        inventoryFor(root, 'snap-b').files.map((f) => [f.path, f.contentHash]),
      ),
      affectedRuleIds: new Set(snap.businessRules.map((r) => r.id)),
      affectedFeatureIds: new Set(),
      affectedEvidenceIds: new Set(),
      affectedTestIds: new Set(),
      analysisCompleteness: 'partial',
      documentationRevision: snap.documentationRevision + 1,
    });
    expect(partial.removedRuleIds).toHaveLength(0);
    expect(partial.snapshot.businessRules.length).toBeGreaterThanOrEqual(snap.businessRules.length);
  });

  // Roslyn-semantic full regeneration + equivalence is heavier than the static-subset
  // path; keep the contract assertions and allow headroom under parallel suite load.
  it('executes incremental update with full-regeneration equivalence and requirement immutability', { timeout: 120_000 }, () => {
    const root = copyFixture();
    const approved = loadApproved();
    const inv = inventoryFor(root, 'snap-a');
    const baseline = discover(root, 'snap-a', approved);

    fs.writeFileSync(
      path.join(root, 'api/Admin/ContentApi.cs'),
      fs
        .readFileSync(path.join(root, 'api/Admin/ContentApi.cs'), 'utf8')
        .replace('Already published', 'Already published — blocked'),
    );

    const statement = approved.statement;
    const result = executeDocumentationUpdate({
      projectRoot: root,
      previousSnapshot: baseline.artifact.snapshot,
      currentSourceSnapshotId: 'snap-b',
      previousInventory: inv,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
      currentRequirements: [approved],
      measureEquivalence: true,
      dryRun: true,
    });

    expect(result.mutatesApprovedRequirements).toBe(false);
    expect(result.plan.mode).toBe('FULL_ANALYSIS_FALLBACK');
    expect(result.analyzerExecutionScope).toBe('full-project');
    expect(result.snapshot?.requirements[0]?.statement).toBe(statement);
    expect(result.driftReport?.mutatesApprovedRequirements).toBe(false);
    expect(result.equivalence?.compared).toBe(true);
    expect(result.equivalence?.equivalent, JSON.stringify(result.equivalence?.mismatches)).toBe(true);
  });

  it('preserves reviewed associations and generates incremental drift', () => {
    const root = copyFixture();
    const approved = loadApproved();
    const inv = inventoryFor(root, 'snap-a');
    const baseline = discover(root, 'snap-a', approved);
    const ruleId = baseline.artifact.snapshot.businessRules[0]?.id;
    expect(ruleId).toBeTruthy();

    const store = {
      requirements: [approved],
      humanFeatures: [],
      associations: [
        {
          id: 'assoc:reviewed-1',
          kind: 'requirement-rule' as const,
          requirementId: approved.id,
          requirementRevision: approved.revision,
          targetId: ruleId!,
          origin: 'human-approved' as const,
          reviewStatus: 'accepted' as const,
          confidence: 'high' as const,
          evidenceIds: baseline.artifact.snapshot.businessRules[0]?.evidenceIds.slice(0, 1),
          claimsRequirementSatisfaction: false as const,
        },
      ],
    };

    fs.appendFileSync(
      path.join(root, 'web/src/features/admin/PublishContentPage.tsx'),
      '\n// presentation comment only\n',
    );

    const result = executeDocumentationUpdate({
      projectRoot: root,
      previousSnapshot: baseline.artifact.snapshot,
      currentSourceSnapshotId: 'snap-b',
      previousInventory: inv,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
      requirementStore: store,
      previousAssociations: store.associations,
      dryRun: true,
    });

    expect(result.associations?.some((a) => a.id === 'assoc:reviewed-1')).toBe(true);
    expect(result.driftReport).toBeTruthy();
    expect(result.snapshot?.requirements.find((r) => r.id === approved.id)?.statement).toBe(
      approved.statement,
    );
  });

  it('atomically persists, rejects stale base revision, and survives interrupted updates', () => {
    const root = copyFixture();
    const approved = loadApproved();
    const discovery = discover(root, 'snap-a', approved);
    const docsDir = path.join(root, '.fssync-docs');
    const artifactPath = path.join(docsDir, 'documentation.json');
    const backupPath = path.join(docsDir, 'documentation.prev.json');

    writeDocumentationArtifactFile(artifactPath, discovery.artifact, { rootDir: root });
    const before = serializeDocumentationArtifact(discovery.artifact);

    const interrupted = writeInterruptedUpdateTemp({
      artifactPath,
      partialPayload: '{ "broken": true',
    });
    expect(fs.existsSync(interrupted)).toBe(true);
    expect(fs.readFileSync(artifactPath, 'utf8')).toBe(before);
    fs.unlinkSync(interrupted);

    const next: DocumentationSnapshot = {
      ...discovery.artifact.snapshot,
      documentationRevision: discovery.artifact.snapshot.documentationRevision + 1,
      identity: {
        ...discovery.artifact.snapshot.identity,
        sourceSnapshotId: 'snap-b',
      },
    };
    persistDocumentationUpdate({
      artifactPath,
      artifact: { snapshot: next },
      expectedBaseRevision: discovery.artifact.snapshot.documentationRevision,
      rootDir: root,
      backupPath,
    });
    expect(fs.existsSync(backupPath)).toBe(true);

    expect(() =>
      persistDocumentationUpdate({
        artifactPath,
        artifact: {
          snapshot: { ...next, documentationRevision: next.documentationRevision + 1 },
        },
        expectedBaseRevision: discovery.artifact.snapshot.documentationRevision,
        rootDir: root,
      }),
    ).toThrow(DocumentationUpdatePersistenceError);
  });

  it('reports deterministic plans for the same inputs', () => {
    const root = copyFixture();
    const approved = loadApproved();
    const inv = inventoryFor(root, 'snap-a');
    const discovery = discover(root, 'snap-a', approved);
    fs.appendFileSync(path.join(root, 'api/Shared/NoteDto.cs'), '\n// touch\n');
    const a = planDocumentationUpdate({
      projectRoot: root,
      previousSnapshot: discovery.artifact.snapshot,
      currentSourceSnapshotId: 'snap-b',
      previousInventory: inv,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
    });
    const b = planDocumentationUpdate({
      projectRoot: root,
      previousSnapshot: discovery.artifact.snapshot,
      currentSourceSnapshotId: 'snap-b',
      previousInventory: inv,
      frontendRoot: 'web',
      backendRoot: 'api',
      openApiPath: 'openapi.json',
      configPath: 'fssync.config.json',
    });
    expect(JSON.stringify(a.plan.changeSet)).toBe(JSON.stringify(b.plan.changeSet));
    expect(a.plan.mode).toBe(b.plan.mode);
    expect(a.plan.affectedScope.ruleIds).toEqual(b.plan.affectedScope.ruleIds);
  });

  it('canonical equivalence helper flags semantic mismatches', () => {
    const root = copyFixture();
    const approved = loadApproved();
    const discovery = discover(root, 'snap-a', approved);
    const a = discovery.artifact.snapshot;
    const b: DocumentationSnapshot = {
      ...a,
      businessRules: a.businessRules.slice(1),
    };
    const report = compareDocumentationSemanticEquivalence(a, b);
    expect(report.equivalent).toBe(false);
    expect(report.mismatches.length).toBeGreaterThan(0);
  });
});
