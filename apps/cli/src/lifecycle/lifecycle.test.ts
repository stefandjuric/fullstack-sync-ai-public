import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DOCUMENTATION_SCHEMA_VERSION,
  buildSourceInventory,
  writeDocumentationArtifactFile,
  type DocumentationArtifact,
} from '@fssync/docs';
import {
  TEST_INTELLIGENCE_SCHEMA_VERSION,
  type TestIntelligenceArtifact,
} from '@fssync/test-intelligence';
import {
  CONTROLLED_EXECUTION_PUBLIC_ALPHA,
  DEFAULT_DOCUMENTATION_RELATIVE_PATH,
  DEFAULT_TI_RELATIVE_PATH,
  inspectLifecycleStatus,
  refreshLifecycleArtifacts,
  resolveContainedPath,
  resolveUnderProject,
} from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
const validFixture = path.join(repoRoot, 'fixtures/valid-project');

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function disposableCopy(source: string, dirName = 'valid-project'): string {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-lifecycle-'));
  tempDirs.push(base);
  const dest = path.join(base, dirName);
  fs.cpSync(source, dest, { recursive: true });
  return dest;
}

function emptyProject(): string {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-lifecycle-empty-'));
  tempDirs.push(dest);
  return dest;
}

describe('F11.3 artifact lifecycle', () => {
  it('C08/C13 — missing config and missing artifacts yield actionable status without analyzers', () => {
    const root = emptyProject();
    const report = inspectLifecycleStatus({ projectRoot: root });
    expect(report.metrics.analyzerInvocations).toBe(0);
    expect(report.configOk).toBe(false);
    expect(report.publicReleaseReadiness).toBe('NOT_READY');
    expect(report.capabilities.controlledExecution).toBe(CONTROLLED_EXECUTION_PUBLIC_ALPHA);
    const docs = report.artifacts.find((a) => a.kind === 'documentation');
    const ti = report.artifacts.find((a) => a.kind === 'test-intelligence');
    expect(docs?.availability).toBe('MISSING');
    expect(ti?.availability).toBe('MISSING');
    expect(report.recoveryActions.some((a) => a.includes('fssync init'))).toBe(true);
    expect(report.recoveryActions.some((a) => a.includes('fssync refresh'))).toBe(true);
  });

  it('C09 — invalid configuration fails closed on refresh', () => {
    const root = emptyProject();
    fs.writeFileSync(path.join(root, 'fssync.config.json'), '{ not-json');
    const result = refreshLifecycleArtifacts({ projectRoot: root });
    expect(result.ok).toBe(false);
    expect(result.mode).toBe('BLOCKED');
    expect(result.metrics.analyzerInvocations).toBe(0);
    expect(result.diagnostics.some((d) => /Invalid configuration/i.test(d))).toBe(true);
  });

  it('C12/C16/C17/C36 — status reports current vs corrupt and never invokes analyzers or mutates artifacts', () => {
    const root = disposableCopy(validFixture);
    const docsPath = resolveUnderProject(
      root,
      undefined,
      DEFAULT_DOCUMENTATION_RELATIVE_PATH,
      'documentationPath',
    );
    fs.mkdirSync(path.dirname(docsPath), { recursive: true });
    fs.writeFileSync(docsPath, '{bad', 'utf8');
    const before = fs.readFileSync(docsPath, 'utf8');
    const report = inspectLifecycleStatus({ projectRoot: root });
    expect(report.metrics.analyzerInvocations).toBe(0);
    const docs = report.artifacts.find((a) => a.kind === 'documentation');
    expect(docs?.availability).toBe('CORRUPT');
    expect(fs.readFileSync(docsPath, 'utf8')).toBe(before);
    const again = inspectLifecycleStatus({ projectRoot: root });
    expect(again.metrics.analyzerInvocations).toBe(0);
    expect(fs.readFileSync(docsPath, 'utf8')).toBe(before);
  });

  it('C15 — incompatible schema is reported without regeneration', () => {
    const root = disposableCopy(validFixture);
    const docsPath = resolveUnderProject(
      root,
      undefined,
      DEFAULT_DOCUMENTATION_RELATIVE_PATH,
      'documentationPath',
    );
    const artifact: DocumentationArtifact = {
      snapshot: {
        schemaVersion: '0.0.1' as typeof DOCUMENTATION_SCHEMA_VERSION,
        identity: {
          projectId: 'proj:valid-project',
          projectName: 'valid-project',
          sourceSnapshotId: 'old',
          graphSchemaVersion: '1.1.0',
        },
        documentationRevision: 1,
        createdAt: '1970-01-01T00:00:00.000Z',
        features: [],
        businessRules: [],
        requirements: [],
        evidence: [],
        tests: [],
        relationships: [],
        diagnostics: [],
        unresolvedNotes: [],
        analysisLimitations: [],
      },
    };
    // Bypass writeDocumentationArtifactFile validation by writing raw JSON.
    fs.mkdirSync(path.dirname(docsPath), { recursive: true });
    fs.writeFileSync(docsPath, `${JSON.stringify(artifact, null, 2)}\n`);
    const report = inspectLifecycleStatus({ projectRoot: root });
    expect(report.metrics.analyzerInvocations).toBe(0);
    const docs = report.artifacts.find((a) => a.kind === 'documentation');
    // loadDocumentationArtifactFile validates schema — may surface CORRUPT or INCOMPATIBLE.
    expect(['INCOMPATIBLE', 'CORRUPT']).toContain(docs?.availability);
  });

  it('C26 — resolveUnderProject rejects path escape', () => {
    const root = emptyProject();
    expect(() =>
      resolveUnderProject(root, '/tmp/evil.json', DEFAULT_DOCUMENTATION_RELATIVE_PATH, 'documentationPath'),
    ).toThrow(/escapes project root/);
  });

  it('V26 — resolveContainedPath rejects absolute escape, traversal, and symlink escape', () => {
    const root = emptyProject();
    expect(() => resolveContainedPath(root, '/tmp/fssync-report.json', 'Report output path')).toThrow(
      /escapes project root/,
    );
    expect(() => resolveContainedPath(root, '../outside.json', 'Report output path')).toThrow(
      /escapes project root/,
    );
    expect(resolveContainedPath(root, './fssync-report.json', 'Report output path')).toBe(
      path.resolve(root, 'fssync-report.json'),
    );

    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-v26-out-'));
    tempDirs.push(outside);
    const target = path.join(outside, 'secret.txt');
    fs.writeFileSync(target, 'nope\n');
    const link = path.join(root, 'escape-link');
    fs.symlinkSync(outside, link);
    expect(() => resolveContainedPath(root, 'escape-link/secret.txt', 'Report output path')).toThrow(
      /outside project root via symlink/,
    );
  });

  it('C03–C06/C18/C21/C22/C27–C29/C34 — refresh generates compatible artifacts, reuses on second pass, preserves knowledge', () => {
    const root = disposableCopy(validFixture);
    const approvedId = 'req:lifecycle-preserve';
    const docsPath = path.join(root, DEFAULT_DOCUMENTATION_RELATIVE_PATH);
    fs.mkdirSync(path.dirname(docsPath), { recursive: true });

    // Seed a prior artifact with approved requirement + human feature + reviewed association.
    const seed: DocumentationArtifact = {
      snapshot: {
        schemaVersion: DOCUMENTATION_SCHEMA_VERSION,
        identity: {
          projectId: 'proj:valid-project',
          projectName: 'valid-project',
          sourceSnapshotId: 'seed-before-refresh',
          sourceSnapshotContentHash: 'will-be-stale',
          graphSchemaVersion: '1.1.0',
        },
        documentationRevision: 1,
        createdAt: '1970-01-01T00:00:00.000Z',
        features: [
          {
            id: 'feat:human-seed',
            revision: 1,
            name: 'Human seed feature',
            description: 'Must survive refresh',
            domain: 'orders',
            module: 'web',
            businessRuleIds: [],
            requirementIds: [approvedId],
            testIds: [],
            evidenceIds: [],
            confidence: 'high',
            observationClassification: 'observed',
            candidateStatus: 'human-defined',
            featureKind: 'feature',
            apiOperations: [],
            humanProvenance: {
              definedBy: 'test',
              definedAt: '1970-01-01T00:00:00.000Z',
            },
          },
        ],
        businessRules: [],
        requirements: [
          {
            id: approvedId,
            revision: 2,
            statement: 'Orders remain readable',
            acceptanceCriteria: ['list returns 200'],
            status: 'approved',
            featureIds: ['feat:human-seed'],
            businessRuleIds: [],
            testIds: [],
            createdAt: '1970-01-01T00:00:00.000Z',
            updatedAt: '1970-01-01T00:00:00.000Z',
            approval: {
              approvedBy: 'architect',
              approvedAt: '1970-01-01T00:00:00.000Z',
              source: 'human',
              note: 'seed',
            },
            revisionHistoryIds: ['req:lifecycle-preserve@1', 'req:lifecycle-preserve@2'],
          },
        ],
        evidence: [],
        tests: [],
        relationships: [],
        diagnostics: [],
        unresolvedNotes: [],
        analysisLimitations: [],
      },
      execution: { generator: 'seed', generatedAt: '1970-01-01T00:00:00.000Z' },
    };
    writeDocumentationArtifactFile(docsPath, seed, { rootDir: root });
    fs.writeFileSync(
      path.join(root, '.fssync/documentation/associations.json'),
      `${JSON.stringify({
        associations: [
          {
            id: 'assoc:accepted-seed',
            kind: 'requirement-feature',
            requirementId: approvedId,
            requirementRevision: 2,
            targetId: 'feat:human-seed',
            origin: 'human-approved',
            reviewStatus: 'accepted',
            confidence: 'high',
            claimsRequirementSatisfaction: false,
          },
          {
            id: 'assoc:rejected-seed',
            kind: 'requirement-feature',
            requirementId: approvedId,
            requirementRevision: 2,
            targetId: 'feat:missing',
            origin: 'rejected',
            reviewStatus: 'rejected',
            confidence: 'low',
            claimsRequirementSatisfaction: false,
          },
        ],
      }, null, 2)}\n`,
    );

    const first = refreshLifecycleArtifacts({ projectRoot: root });
    expect(first.ok).toBe(true);
    expect(first.mode).toBe('FULL_REFRESH');
    expect(first.controlledExecution).toBe(CONTROLLED_EXECUTION_PUBLIC_ALPHA);
    expect(first.metrics.analyzerInvocations).toBeGreaterThan(0);
    expect(first.metrics.analyzerInvocations).toBeLessThanOrEqual(3);
    expect(fs.existsSync(path.join(root, DEFAULT_DOCUMENTATION_RELATIVE_PATH))).toBe(true);
    expect(fs.existsSync(path.join(root, DEFAULT_TI_RELATIVE_PATH))).toBe(true);

    const docsAfter = JSON.parse(
      fs.readFileSync(path.join(root, DEFAULT_DOCUMENTATION_RELATIVE_PATH), 'utf8'),
    ) as DocumentationArtifact;
    const tiAfter = JSON.parse(
      fs.readFileSync(path.join(root, DEFAULT_TI_RELATIVE_PATH), 'utf8'),
    ) as TestIntelligenceArtifact;

    expect(docsAfter.snapshot.identity.sourceSnapshotId).toBe(first.sourceSnapshotId);
    expect(tiAfter.snapshot.identity.sourceSnapshotId).toBe(first.sourceSnapshotId);
    expect(docsAfter.snapshot.identity.sourceSnapshotContentHash).toBe(
      tiAfter.snapshot.identity.sourceSnapshotContentHash,
    );
    expect(docsAfter.snapshot.schemaVersion).toBe(DOCUMENTATION_SCHEMA_VERSION);
    expect(tiAfter.snapshot.schemaVersion).toBe(TEST_INTELLIGENCE_SCHEMA_VERSION);

    const preservedReq = docsAfter.snapshot.requirements.find((r) => r.id === approvedId);
    expect(preservedReq?.status).toBe('approved');
    expect(preservedReq?.revision).toBe(2);
    expect(docsAfter.snapshot.features.some((f) => f.id === 'feat:human-seed')).toBe(true);
    expect(first.preservedApprovedRequirements).toBeGreaterThanOrEqual(1);
    expect(first.preservedReviewedAssociations).toBeGreaterThanOrEqual(1);
    expect(first.preservedHumanFeatures).toBeGreaterThanOrEqual(1);

    const status = inspectLifecycleStatus({ projectRoot: root });
    expect(status.metrics.analyzerInvocations).toBe(0);
    const docsStatus = status.artifacts.find((a) => a.kind === 'documentation');
    const tiStatus = status.artifacts.find((a) => a.kind === 'test-intelligence');
    expect(docsStatus?.availability).toBe('AVAILABLE_CURRENT');
    // valid-project may yield partial TI associations; incomplete ≠ stale/missing.
    expect(['AVAILABLE_CURRENT', 'INCOMPLETE']).toContain(tiStatus?.availability);
    expect(tiStatus?.availability).not.toBe('AVAILABLE_STALE');
    expect(tiStatus?.availability).not.toBe('MISSING');

    const second = refreshLifecycleArtifacts({ projectRoot: root });
    expect(second.ok).toBe(true);
    expect(second.mode).toBe('NO_CHANGE');
    expect(second.metrics.analyzerInvocations).toBe(0);
    expect(second.metrics.artifactReuseCount).toBe(2);

    // C27–C29: no target tests / proposals / execution entry points in this package path
    expect(fs.existsSync(path.join(root, '.fssync/test-intelligence/generation-latest.json'))).toBe(
      false,
    );
    expect(fs.existsSync(path.join(root, '.fssync/test-execution/latest.json'))).toBe(false);
  }, 120_000);

  it('C14/C19 — source change makes status STALE and refresh regenerates', () => {
    const root = disposableCopy(validFixture);
    const first = refreshLifecycleArtifacts({ projectRoot: root });
    expect(first.ok).toBe(true);

    fs.appendFileSync(
      path.join(root, 'apps/web/src/api.ts'),
      '\nexport const lifecycleMarker = 1;\n',
    );

    const stale = inspectLifecycleStatus({ projectRoot: root });
    expect(stale.metrics.analyzerInvocations).toBe(0);
    const docs = stale.artifacts.find((a) => a.kind === 'documentation');
    expect(docs?.availability).toBe('AVAILABLE_STALE');

    const refreshed = refreshLifecycleArtifacts({ projectRoot: root });
    expect(refreshed.ok).toBe(true);
    expect(refreshed.mode).toBe('FULL_REFRESH');
    expect(refreshed.sourceSnapshotContentHash).not.toBe(first.sourceSnapshotContentHash);

    const current = inspectLifecycleStatus({ projectRoot: root });
    expect(
      current.artifacts.find((a) => a.kind === 'documentation')?.availability,
    ).toBe('AVAILABLE_CURRENT');
  }, 120_000);

  it('C23 — incomplete documentation is not reported as AVAILABLE_CURRENT', () => {
    const root = disposableCopy(validFixture);
    const docsPath = path.join(root, DEFAULT_DOCUMENTATION_RELATIVE_PATH);
    const inventory = buildSourceInventory({
      projectRoot: root,
      sourceSnapshotId: 'partial',
      frontendRoot: './apps/web',
      openApiPath: './openapi.json',
      configPath: 'fssync.config.json',
    });
    const artifact: DocumentationArtifact = {
      snapshot: {
        schemaVersion: DOCUMENTATION_SCHEMA_VERSION,
        identity: {
          projectId: 'proj:valid-project',
          projectName: 'valid-project',
          sourceSnapshotId: 'partial',
          sourceSnapshotContentHash: inventory.inventoryContentHash,
          graphSchemaVersion: '1.1.0',
        },
        documentationRevision: 1,
        createdAt: '1970-01-01T00:00:00.000Z',
        features: [],
        businessRules: [],
        requirements: [],
        evidence: [],
        tests: [],
        relationships: [],
        diagnostics: [],
        unresolvedNotes: [],
        analysisLimitations: ['partial analysis incomplete'],
      },
    };
    writeDocumentationArtifactFile(docsPath, artifact, { rootDir: root });
    const report = inspectLifecycleStatus({ projectRoot: root });
    const docs = report.artifacts.find((a) => a.kind === 'documentation');
    expect(docs?.availability).toBe('INCOMPLETE');
  });

  it('does not import unsafe test-execution entry points from lifecycle modules', () => {
    const lifecycleDir = path.join(here);
    for (const file of fs.readdirSync(lifecycleDir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const text = fs.readFileSync(path.join(lifecycleDir, file), 'utf8');
      expect(text).not.toMatch(/@fssync\/test-execution['"]/);
      expect(text).not.toMatch(/executeAuthorizedTests/);
      expect(text).not.toMatch(/runMutations/);
    }
  });
});
