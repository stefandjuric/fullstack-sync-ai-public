import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  abortCsnPersistAfterTempWrite,
  correlateProviders,
  DEFAULT_IMPORT_LIMITS,
  importCsnArtifact,
  importODataArtifact,
  importSarifArtifact,
  loadCorrelationSnapshot,
  loadCsnImportSnapshot,
  loadODataImportSnapshot,
  loadSarifImportSnapshot,
  persistCorrelationSnapshot,
  persistCsnImportSnapshot,
  persistODataImportSnapshot,
  persistSarifImportSnapshot,
  refreshIncrementalIntelligenceDeterministic,
  type IncrementalRefreshRequest,
} from './index.js';

const DEFAULT_IMPORT_BYTE_BUDGET = DEFAULT_IMPORT_LIMITS.maxBytesPerFile;

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureRoot = path.resolve(here, '../fixtures/lifecycle-discovery');
const odataFixture = path.resolve(here, '../fixtures/odata/bookshop.edmx.xml');
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tmp(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-orch-eq-'));
  tempDirs.push(root);
  return root;
}

const NOW = '2026-12-10T17:00:00.000Z';

function seed(root: string): void {
  fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
  fs.mkdirSync(path.join(root, 'model'), { recursive: true });
  fs.mkdirSync(path.join(root, 'srv/odata'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'reports/example.sarif'),
    JSON.stringify({
      version: '2.1.0',
      runs: [{ tool: { driver: { name: 'x', rules: [] } }, results: [] }],
    }),
  );
  fs.copyFileSync(
    path.join(fixtureRoot, 'model/bookshop.csn.json'),
    path.join(root, 'model/bookshop.csn.json'),
  );
  fs.copyFileSync(odataFixture, path.join(root, 'srv/odata/metadata.xml'));
}

function req(
  root: string,
  overrides: Partial<IncrementalRefreshRequest> = {},
): IncrementalRefreshRequest & { nowIso: string } {
  return {
    projectRoot: root,
    projectId: 'eq-1',
    sourceSnapshotId: 'snap-1',
    sourceSnapshotContentHash: 'inv-1',
    nowIso: NOW,
    enableAutomaticDiscovery: false,
    config: {
      providers: {
        sarif: { artifactPaths: ['reports/example.sarif'] },
        'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
        'sap-odata': { artifactPaths: ['srv/odata/metadata.xml'] },
      },
    },
    ...overrides,
  };
}

function normalizeEvidence(root: string, projectId: string) {
  const sarif = loadSarifImportSnapshot(root, { expectedProjectId: projectId }).snapshot;
  const csn = loadCsnImportSnapshot(root, { expectedProjectId: projectId }).snapshot;
  const odata = loadODataImportSnapshot(root, { expectedProjectId: projectId }).snapshot;
  const corr = loadCorrelationSnapshot(root, { expectedProjectId: projectId }).snapshot;
  return {
    sarifCacheKey: sarif?.cacheKey,
    csnCacheKey: csn?.cacheKey,
    odataCacheKey: odata?.cacheKey,
    correlationCacheKey: corr?.cacheKey,
    csnDefinitionIds: (csn?.definitions ?? []).map((d) => d.id).sort(),
    odataDefinitionIds: (odata?.definitions ?? []).map((d) => d.id).sort(),
    odataOperationSignatures: (odata?.operations ?? [])
      .map((o) => o.signature)
      .sort(),
    correlationRecordKeys: (corr?.records ?? [])
      .map(
        (r) =>
          `${r.relationshipType}:${r.sourceEvidenceId}:${r.targetEvidenceId}:${r.resolution}`,
      )
      .sort(),
    sarifFindingIds: (sarif?.findings ?? []).map((f) => f.id).sort(),
    docsProposalsUnapproved: (corr?.records ?? []).every(
      (r) => r.proposal === undefined || r.proposal.reviewStatus === 'suggested',
    ),
    testSatisfactionUnverified: (corr?.records ?? []).every(
      (r) =>
        r.proposal?.satisfactionClaim === undefined ||
        r.proposal.satisfactionClaim === 'unverified',
    ),
  };
}

function fullRebuild(root: string, projectId: string, nowIso: string) {
  const sarif = importSarifArtifact({
    projectRoot: root,
    projectId,
    artifactPaths: ['reports/example.sarif'],
    sourceSnapshotId: 'full',
    sourceSnapshotContentHash: 'inv-1',
  });
  persistSarifImportSnapshot(root, sarif);
  const csn = importCsnArtifact({
    projectRoot: root,
    projectId,
    artifactPath: 'model/bookshop.csn.json',
    sourceSnapshotId: 'full',
    sourceSnapshotContentHash: 'inv-1',
    nowIso,
  });
  persistCsnImportSnapshot(root, csn);
  const odata = importODataArtifact({
    projectRoot: root,
    projectId,
    artifactPath: 'srv/odata/metadata.xml',
    sourceSnapshotId: 'full',
    sourceSnapshotContentHash: 'inv-1',
    nowIso,
  });
  persistODataImportSnapshot(root, odata);
  const corr = correlateProviders({
    projectRoot: root,
    projectId,
    loadPersistedProviders: true,
    nowIso,
  });
  persistCorrelationSnapshot(root, corr);
  return normalizeEvidence(root, projectId);
}

describe('F14.6 full-rebuild equivalence', () => {
  it('incremental after SARIF mutation matches full rebuild semantics', () => {
    const rootA = tmp();
    const rootB = tmp();
    seed(rootA);
    seed(rootB);

    refreshIncrementalIntelligenceDeterministic(req(rootA));
    fullRebuild(rootB, 'eq-1', NOW);

    const mutated = JSON.stringify({
      version: '2.1.0',
      runs: [
        {
          tool: { driver: { name: 'x', rules: [{ id: 'r1' }] } },
          results: [{ ruleId: 'r1', message: { text: 'finding' }, locations: [] }],
        },
      ],
    });
    fs.writeFileSync(path.join(rootA, 'reports/example.sarif'), mutated);
    fs.writeFileSync(path.join(rootB, 'reports/example.sarif'), mutated);

    refreshIncrementalIntelligenceDeterministic(
      req(rootA, { sourceSnapshotId: 'snap-sarif' }),
    );
    const incremental = normalizeEvidence(rootA, 'eq-1');
    const full = fullRebuild(rootB, 'eq-1', NOW);

    expect(incremental.sarifFindingIds).toEqual(full.sarifFindingIds);
    expect(incremental.csnDefinitionIds).toEqual(full.csnDefinitionIds);
    expect(incremental.odataDefinitionIds).toEqual(full.odataDefinitionIds);
    expect(incremental.odataOperationSignatures).toEqual(full.odataOperationSignatures);
    expect(incremental.correlationRecordKeys).toEqual(full.correlationRecordKeys);
    expect(incremental.docsProposalsUnapproved).toBe(true);
    expect(incremental.testSatisfactionUnverified).toBe(true);
  });

  it('incremental after CSN entity add matches full rebuild', () => {
    const rootA = tmp();
    const rootB = tmp();
    seed(rootA);
    seed(rootB);
    refreshIncrementalIntelligenceDeterministic(req(rootA));
    fullRebuild(rootB, 'eq-1', NOW);

    for (const root of [rootA, rootB]) {
      const raw = JSON.parse(
        fs.readFileSync(path.join(root, 'model/bookshop.csn.json'), 'utf8'),
      ) as { definitions: Record<string, unknown> };
      raw.definitions['demo.EqMarker'] = { kind: 'entity', elements: {} };
      fs.writeFileSync(path.join(root, 'model/bookshop.csn.json'), JSON.stringify(raw));
    }

    refreshIncrementalIntelligenceDeterministic(req(rootA, { sourceSnapshotId: 'snap-csn' }));
    const incremental = normalizeEvidence(rootA, 'eq-1');
    const full = fullRebuild(rootB, 'eq-1', NOW);
    expect(incremental.csnDefinitionIds).toEqual(full.csnDefinitionIds);
    expect(incremental.correlationRecordKeys).toEqual(full.correlationRecordKeys);
    expect(incremental.sarifCacheKey).toBe(
      loadSarifImportSnapshot(rootA, { expectedProjectId: 'eq-1' }).snapshot?.cacheKey,
    );
  });

  it('incremental after OData comment mutation preserves unrelated provider keys vs full rebuild defs', () => {
    const rootA = tmp();
    seed(rootA);
    const first = refreshIncrementalIntelligenceDeterministic(req(rootA));
    const sarifKey = first.participatingCacheKeys.sarif;
    const csnKey = first.participatingCacheKeys['sap-csn'];

    let xml = fs.readFileSync(path.join(rootA, 'srv/odata/metadata.xml'), 'utf8');
    xml = xml.replace('</Schema>', '<!-- eq --></Schema>');
    fs.writeFileSync(path.join(rootA, 'srv/odata/metadata.xml'), xml);

    const second = refreshIncrementalIntelligenceDeterministic(
      req(rootA, { sourceSnapshotId: 'snap-odata' }),
    );
    expect(second.invocations.odataImports).toBe(1);
    expect(second.invocations.sarifImports).toBe(0);
    expect(second.invocations.csnImports).toBe(0);
    expect(loadSarifImportSnapshot(rootA, { expectedProjectId: 'eq-1' }).snapshot?.cacheKey).toBe(
      sarifKey,
    );
    expect(loadCsnImportSnapshot(rootA, { expectedProjectId: 'eq-1' }).snapshot?.cacheKey).toBe(
      csnKey,
    );
  });
});

describe('F14.6 recovery and security mutations', () => {
  it('artifact removed marks plan work without discarding unrelated providers', () => {
    const root = tmp();
    seed(root);
    const first = refreshIncrementalIntelligenceDeterministic(req(root));
    expect(first.generationConsistency).toBe('coherent');
    fs.rmSync(path.join(root, 'reports/example.sarif'));
    const second = refreshIncrementalIntelligenceDeterministic(
      req(root, { sourceSnapshotId: 'snap-rm' }),
    );
    expect(second.invocations.csnImports).toBe(0);
    expect(second.invocations.odataImports).toBe(0);
    expect(
      loadCsnImportSnapshot(root, { expectedProjectId: 'eq-1' }).snapshot?.cacheKey,
    ).toBe(first.participatingCacheKeys['sap-csn']);
  });

  it('artifact added after missing enables import', () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, 'model'), { recursive: true });
    fs.copyFileSync(
      path.join(fixtureRoot, 'model/bookshop.csn.json'),
      path.join(root, 'model/bookshop.csn.json'),
    );
    const missing = refreshIncrementalIntelligenceDeterministic(
      req(root, {
        config: {
          providers: {
            'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
            sarif: { artifactPaths: ['reports/example.sarif'] },
          },
        },
      }),
    );
    expect(missing.blockedWork.some((w) => w.includes('sarif')) || missing.actions.some((a) => a.providerId === 'sarif' && (a.action === 'blocked' || a.action === 'skipped'))).toBe(
      true,
    );

    fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'reports/example.sarif'),
      JSON.stringify({
        version: '2.1.0',
        runs: [{ tool: { driver: { name: 'x' } }, results: [] }],
      }),
    );
    const added = refreshIncrementalIntelligenceDeterministic(
      req(root, {
        sourceSnapshotId: 'snap-add',
        config: {
          providers: {
            'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
            sarif: { artifactPaths: ['reports/example.sarif'] },
          },
        },
      }),
    );
    expect(added.invocations.sarifImports).toBe(1);
    expect(added.invocations.csnImports).toBe(0);
  });

  it('cross-project identity mismatch does not reuse foreign snapshots', () => {
    const root = tmp();
    seed(root);
    refreshIncrementalIntelligenceDeterministic(req(root, { projectId: 'project-a' }));
    const foreign = refreshIncrementalIntelligenceDeterministic(
      req(root, { projectId: 'project-b', sourceSnapshotId: 'snap-b' }),
    );
    const sarif = loadSarifImportSnapshot(root, { expectedProjectId: 'project-b' });
    expect(
      sarif.availability === 'MISSING' ||
        sarif.availability === 'INCOMPATIBLE' ||
        sarif.snapshot?.projectId === 'project-b',
    ).toBe(true);
    expect(foreign.projectId).toBe('project-b');
  });

  it('interrupted CSN persistence retains previous-valid on next refresh', () => {
    const root = tmp();
    seed(root);
    const first = refreshIncrementalIntelligenceDeterministic(req(root));
    const previous = loadCsnImportSnapshot(root, { expectedProjectId: 'eq-1' }).snapshot?.cacheKey;
    abortCsnPersistAfterTempWrite(root, '{partial');
    const afterAbort = loadCsnImportSnapshot(root, { expectedProjectId: 'eq-1' });
    expect(afterAbort.snapshot?.cacheKey).toBe(previous);

    const second = refreshIncrementalIntelligenceDeterministic(
      req(root, { sourceSnapshotId: 'snap-retry' }),
    );
    expect(second.invocations.csnImports).toBe(0);
    expect(loadCsnImportSnapshot(root, { expectedProjectId: 'eq-1' }).snapshot?.cacheKey).toBe(
      previous,
    );
    expect(first.generationConsistency).toBe('coherent');
  });

  it('oversized SARIF import fails closed and retains previous-valid via orchestration', () => {
    const root = tmp();
    seed(root);
    const first = refreshIncrementalIntelligenceDeterministic(req(root));
    const previousSarif = loadSarifImportSnapshot(root, { expectedProjectId: 'eq-1' }).snapshot
      ?.cacheKey;
    // Replace configured artifact with content that exceeds default importer byte budget.
    fs.writeFileSync(
      path.join(root, 'reports/example.sarif'),
      Buffer.alloc(DEFAULT_IMPORT_BYTE_BUDGET + 1024, 0x20),
    );
    const second = refreshIncrementalIntelligenceDeterministic(
      req(root, {
        sourceSnapshotId: 'snap-huge',
        forceReimport: ['sarif'],
      }),
    );
    const sarifAction = second.actions.find((a) => a.providerId === 'sarif');
    expect(
      sarifAction?.status === 'failed' ||
        sarifAction?.action === 'blocked' ||
        sarifAction?.completeness === 'failed',
    ).toBe(true);
    expect(
      loadSarifImportSnapshot(root, { expectedProjectId: 'eq-1' }).snapshot?.cacheKey,
    ).toBe(previousSarif);
    expect(
      loadCsnImportSnapshot(root, { expectedProjectId: 'eq-1' }).snapshot?.cacheKey,
    ).toBe(first.participatingCacheKeys['sap-csn']);
  });

  it('config path change invalidates only the reconfigured provider', () => {
    const root = tmp();
    seed(root);
    fs.mkdirSync(path.join(root, 'reports-alt'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'reports-alt/other.sarif'),
      JSON.stringify({
        version: '2.1.0',
        runs: [{ tool: { driver: { name: 'alt' } }, results: [] }],
      }),
    );
    const first = refreshIncrementalIntelligenceDeterministic(req(root));
    const second = refreshIncrementalIntelligenceDeterministic(
      req(root, {
        sourceSnapshotId: 'snap-cfg',
        config: {
          providers: {
            sarif: { artifactPaths: ['reports-alt/other.sarif'] },
            'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
            'sap-odata': { artifactPaths: ['srv/odata/metadata.xml'] },
          },
        },
      }),
    );
    expect(second.invocations.sarifImports).toBe(1);
    expect(second.invocations.csnImports).toBe(0);
    expect(second.invocations.odataImports).toBe(0);
    expect(
      loadCsnImportSnapshot(root, { expectedProjectId: 'eq-1' }).snapshot?.cacheKey,
    ).toBe(first.participatingCacheKeys['sap-csn']);
  });

  it('repeated identical refresh remains NO_CHANGE', () => {
    const root = tmp();
    seed(root);
    refreshIncrementalIntelligenceDeterministic(req(root));
    const a = refreshIncrementalIntelligenceDeterministic(req(root, { sourceSnapshotId: 'r1' }));
    const b = refreshIncrementalIntelligenceDeterministic(req(root, { sourceSnapshotId: 'r2' }));
    expect(a.invocations.sarifImports + a.invocations.csnImports + a.invocations.odataImports).toBe(
      0,
    );
    expect(b.invocations.sarifImports + b.invocations.csnImports + b.invocations.odataImports).toBe(
      0,
    );
    expect(a.invocations.correlationRuns).toBe(0);
    expect(b.invocations.correlationRuns).toBe(0);
  });

  it('dependency graph directory is not created by orchestration', () => {
    const root = tmp();
    seed(root);
    refreshIncrementalIntelligenceDeterministic(req(root));
    expect(fs.existsSync(path.join(root, '.fssync/graph'))).toBe(false);
  });
});
