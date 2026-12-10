import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  correlateProviders,
  deselectODataArtifactsNotIn,
  importCsnArtifact,
  importODataArtifact,
  importODataArtifacts,
  loadCorrelationSnapshot,
  loadODataArtifactInventory,
  loadODataImportSnapshot,
  odataArtifactIdForPath,
  odataArtifactSnapshotPath,
  odataCurrentPath,
  odataInventoryPath,
  persistCsnImportSnapshot,
  persistODataImportSnapshot,
  refreshIncrementalIntelligenceDeterministic,
  resolveODataArtifacts,
} from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, '../fixtures/odata');
const csnDir = path.resolve(here, '../fixtures/csn');
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tmpProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-odata-multi-'));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, 'srv/odata'), { recursive: true });
  fs.mkdirSync(path.join(root, 'model'), { recursive: true });
  return root;
}

function copy(name: string, destRel: string, root: string): void {
  const dest = path.join(root, destRel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(fixtureDir, name), dest);
}

const NOW = '2026-12-10T16:00:00.000Z';

describe('F15.1 multi-artifact OData inventory', () => {
  it('A1 — legacy single-artifact import still loads via current.json', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    const snap = importODataArtifact({
      projectRoot: root,
      projectId: 'legacy',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    persistODataImportSnapshot(root, snap);
    expect(fs.existsSync(odataCurrentPath(root))).toBe(true);
    expect(fs.existsSync(odataInventoryPath(root))).toBe(true);
    const loaded = loadODataImportSnapshot(root, { expectedProjectId: 'legacy' });
    expect(loaded.availability).toBe('AVAILABLE_CURRENT');
    expect(loaded.snapshot?.definitions.some((d) => d.name === 'Books')).toBe(true);
    expect(loaded.artifactCount).toBe(1);
  });

  it('A2/A5 — two valid artifacts persist independently with deterministic inventory order', () => {
    const root = tmpProject();
    copy('admin.edmx.xml', 'srv/odata/admin.xml', root);
    copy('bookshop.edmx.xml', 'srv/odata/catalog.xml', root);
    const result = importODataArtifacts({
      projectRoot: root,
      projectId: 'multi',
      artifactPaths: ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    expect(result.imported.length).toBe(2);
    expect(result.failedPaths).toEqual([]);
    expect(result.inventory.entries.map((e) => e.relativePath)).toEqual([
      'srv/odata/admin.xml',
      'srv/odata/catalog.xml',
    ]);
    const loaded = loadODataArtifactInventory(root, { expectedProjectId: 'multi' });
    expect(loaded.snapshots.length).toBe(2);
    expect(loaded.inventory?.entries.every((e) => e.state === 'current')).toBe(true);
    const catalogId = odataArtifactIdForPath('srv/odata/catalog.xml');
    const adminId = odataArtifactIdForPath('srv/odata/admin.xml');
    expect(fs.existsSync(odataArtifactSnapshotPath(root, catalogId))).toBe(true);
    expect(fs.existsSync(odataArtifactSnapshotPath(root, adminId))).toBe(true);
  });

  it('A3/A4 — duplicate short names keep distinct artifact provenance', () => {
    const root = tmpProject();
    copy('admin.edmx.xml', 'srv/odata/admin.xml', root);
    copy('bookshop.edmx.xml', 'srv/odata/catalog.xml', root);
    importODataArtifacts({
      projectRoot: root,
      projectId: 'names',
      artifactPaths: ['srv/odata/admin.xml', 'srv/odata/catalog.xml'],
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    const loaded = loadODataArtifactInventory(root, { expectedProjectId: 'names' });
    const books = loaded.snapshots.flatMap((s) =>
      s.definitions.filter((d) => d.kind === 'entity-type' && d.name === 'Books'),
    );
    expect(books.length).toBe(2);
    expect(new Set(books.map((b) => b.qualifiedName)).size).toBe(2);
    expect(new Set(books.map((b) => b.artifactId)).size).toBe(2);
    expect(books.every((b) => typeof b.artifactPath === 'string')).toBe(true);
  });

  it('A8 — failed secondary import preserves unrelated valid artifact', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/catalog.xml', root);
    importODataArtifacts({
      projectRoot: root,
      projectId: 'partial',
      artifactPaths: ['srv/odata/catalog.xml'],
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    fs.writeFileSync(path.join(root, 'srv/odata/bad.xml'), '<not-edmx/>');
    const result = importODataArtifacts({
      projectRoot: root,
      projectId: 'partial',
      artifactPaths: ['srv/odata/catalog.xml', 'srv/odata/bad.xml'],
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    expect(result.failedPaths.some((f) => f.path === 'srv/odata/bad.xml')).toBe(true);
    const loaded = loadODataArtifactInventory(root, { expectedProjectId: 'partial' });
    expect(
      loaded.snapshots.some((s) =>
        s.definitions.some((d) => d.qualifiedName === 'CatalogService.Books'),
      ),
    ).toBe(true);
  });

  it('A11 — artifact removal deselects and drops current evidence', () => {
    const root = tmpProject();
    copy('admin.edmx.xml', 'srv/odata/admin.xml', root);
    copy('bookshop.edmx.xml', 'srv/odata/catalog.xml', root);
    importODataArtifacts({
      projectRoot: root,
      projectId: 'rm',
      artifactPaths: ['srv/odata/admin.xml', 'srv/odata/catalog.xml'],
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    deselectODataArtifactsNotIn(root, ['srv/odata/catalog.xml'], {
      projectId: 'rm',
      sourceSnapshotId: 's2',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    const loaded = loadODataArtifactInventory(root, { expectedProjectId: 'rm' });
    expect(loaded.snapshots.length).toBe(1);
    expect(loaded.snapshots[0]!.artifactHashes[0]?.path).toContain('catalog');
    expect(
      loaded.inventory?.entries.some(
        (e) => e.relativePath === 'srv/odata/admin.xml' && e.state === 'deselected',
      ),
    ).toBe(true);
  });

  it('A26 legacy — inventory-less current.json still synthesizes inventory', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    const snap = importODataArtifact({
      projectRoot: root,
      projectId: 'synth',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    persistODataImportSnapshot(root, snap);
    fs.unlinkSync(odataInventoryPath(root));
    const loaded = loadODataArtifactInventory(root, { expectedProjectId: 'synth' });
    expect(loaded.inventory?.notes.some((n) => n.includes('legacy'))).toBe(true);
    expect(loaded.snapshots.length).toBe(1);
  });

  it('cross-project rejection on inventory', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    const snap = importODataArtifact({
      projectRoot: root,
      projectId: 'proj-a',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 's1',
      nowIso: NOW,
    });
    persistODataImportSnapshot(root, snap);
    expect(
      loadODataArtifactInventory(root, { expectedProjectId: 'proj-b' }).availability,
    ).toBe('INCOMPATIBLE');
  });
});

describe('F15.1 multi-artifact correlation', () => {
  it('A14/A15 — correlates across services; no false exact on short-name alone', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/catalog.xml', root);
    copy('admin.edmx.xml', 'srv/odata/admin.xml', root);
    copy('procurement.edmx.xml', 'srv/odata/proc.xml', root);
    fs.copyFileSync(path.join(csnDir, 'bookshop.csn.json'), path.join(root, 'model/bookshop.csn.json'));
    const csn = importCsnArtifact({
      projectRoot: root,
      projectId: 'corr-multi',
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    persistCsnImportSnapshot(root, csn);
    importODataArtifacts({
      projectRoot: root,
      projectId: 'corr-multi',
      artifactPaths: [
        'srv/odata/catalog.xml',
        'srv/odata/admin.xml',
        'srv/odata/proc.xml',
      ],
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
    });
    const corr = correlateProviders({
      projectRoot: root,
      projectId: 'corr-multi',
      loadPersistedProviders: true,
      nowIso: NOW,
    });
    expect(
      corr.diagnostics.some((d) => d.code === 'correlation-odata-multi-artifact'),
    ).toBe(true);
    const odataRecords = corr.correlations.filter((r) =>
      r.relationshipType.startsWith('csn-odata-'),
    );
    expect(odataRecords.length).toBeGreaterThan(0);
    const falseExact = odataRecords.filter(
      (r) => r.resolution === 'exact' && r.matchMechanism === 'name-hint',
    );
    expect(falseExact).toEqual([]);
    const targets = new Set(
      odataRecords.filter((r) => r.resolution === 'exact').map((r) => r.targetEvidenceId),
    );
    expect([...targets].some((t) => t.includes('#'))).toBe(true);
  });
});

describe('F15.1 selective refresh', () => {
  it('A6/A7/A9/A10 — explicit selection; selective import; NO_CHANGE zero odata imports', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/catalog.xml', root);
    copy('admin.edmx.xml', 'srv/odata/admin.xml', root);
    const resolved = resolveODataArtifacts([], {
      projectRoot: root,
      projectId: 'orch',
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      selectedArtifacts: {
        'sap-odata': ['srv/odata/admin.xml', 'srv/odata/catalog.xml'],
      },
    });
    expect('paths' in resolved).toBe(true);
    if ('paths' in resolved) {
      expect(resolved.paths).toEqual(['srv/odata/admin.xml', 'srv/odata/catalog.xml']);
    }

    const multiAmbiguous = resolveODataArtifacts(
      [
        {
          id: 'a',
          providerId: 'sap-odata',
          kind: 'odata-metadata',
          relativePath: 'srv/odata/catalog.xml',
          origin: 'discovered',
          detectionConfidence: 'high',
          contentFingerprint: 'x',
          validated: false,
          diagnostics: [],
        },
        {
          id: 'b',
          providerId: 'sap-odata',
          kind: 'odata-metadata',
          relativePath: 'srv/odata/admin.xml',
          origin: 'discovered',
          detectionConfidence: 'high',
          contentFingerprint: 'y',
          validated: false,
          diagnostics: [],
        },
      ],
      {
        projectRoot: root,
        projectId: 'orch',
        sourceSnapshotId: 's1',
        sourceSnapshotContentHash: 'h1',
      },
    );
    expect('error' in multiAmbiguous).toBe(true);

    const first = refreshIncrementalIntelligenceDeterministic({
      projectRoot: root,
      projectId: 'orch',
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
      enableAutomaticDiscovery: false,
      selectedArtifacts: {
        'sap-odata': ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
      },
      config: {
        providers: {
          'sap-odata': {
            artifactPaths: ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
          },
        },
      },
    });
    expect(first.invocations.odataImports).toBe(2);

    const second = refreshIncrementalIntelligenceDeterministic({
      projectRoot: root,
      projectId: 'orch',
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
      enableAutomaticDiscovery: false,
      selectedArtifacts: {
        'sap-odata': ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
      },
      config: {
        providers: {
          'sap-odata': {
            artifactPaths: ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
          },
        },
      },
    });
    expect(second.invocations.odataImports).toBe(0);

    const catalogPath = path.join(root, 'srv/odata/catalog.xml');
    const xml = fs.readFileSync(catalogPath, 'utf8');
    fs.writeFileSync(catalogPath, xml.replace('MaxLength="111"', 'MaxLength="120"'));

    const third = refreshIncrementalIntelligenceDeterministic({
      projectRoot: root,
      projectId: 'orch',
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
      enableAutomaticDiscovery: false,
      selectedArtifacts: {
        'sap-odata': ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
      },
      config: {
        providers: {
          'sap-odata': {
            artifactPaths: ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
          },
        },
      },
    });
    expect(third.invocations.odataImports).toBe(1);
    const after = loadODataArtifactInventory(root, { expectedProjectId: 'orch' });
    expect(after.snapshots.length).toBe(2);
  });

  it('A21 — selective OData refresh keeps correlation current; skipCorrelation stays incomplete', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/catalog.xml', root);
    copy('admin.edmx.xml', 'srv/odata/admin.xml', root);
    fs.mkdirSync(path.join(root, 'model'), { recursive: true });
    fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
    fs.copyFileSync(path.join(csnDir, 'bookshop.csn.json'), path.join(root, 'model/bookshop.csn.json'));
    fs.writeFileSync(
      path.join(root, 'reports/example.sarif'),
      JSON.stringify({
        version: '2.1.0',
        runs: [{ tool: { driver: { name: 'x', rules: [] } }, results: [] }],
      }),
    );

    const providers = {
      sarif: { artifactPaths: ['reports/example.sarif'] },
      'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
      'sap-odata': {
        artifactPaths: ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
      },
    };

    const first = refreshIncrementalIntelligenceDeterministic({
      projectRoot: root,
      projectId: 'orch-a21',
      sourceSnapshotId: 's1',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
      enableAutomaticDiscovery: false,
      selectedArtifacts: {
        'sap-odata': ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
      },
      config: { providers },
    });
    expect(first.generationConsistency).toBe('coherent');
    expect(first.correlationSnapshot?.freshness).toBe('current');
    const invBefore = loadODataArtifactInventory(root, { expectedProjectId: 'orch-a21' });
    const adminKeyBefore = invBefore.inventory?.entries.find(
      (e) => e.relativePath === 'srv/odata/admin.xml',
    )?.cacheKey;
    const catalogKeyBefore = invBefore.inventory?.entries.find(
      (e) => e.relativePath === 'srv/odata/catalog.xml',
    )?.cacheKey;
    expect(adminKeyBefore).toBeTruthy();
    expect(catalogKeyBefore).toBeTruthy();

    const catalogPath = path.join(root, 'srv/odata/catalog.xml');
    const xml = fs.readFileSync(catalogPath, 'utf8');
    fs.writeFileSync(catalogPath, xml.replace('MaxLength="111"', 'MaxLength="121"'));

    const selective = refreshIncrementalIntelligenceDeterministic({
      projectRoot: root,
      projectId: 'orch-a21',
      sourceSnapshotId: 's2',
      // Keep the same inventory hash so sibling providers remain reusable; only
      // the mutated OData artifact fingerprint should force a selective import.
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
      enableAutomaticDiscovery: false,
      selectedArtifacts: {
        'sap-odata': ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
      },
      config: { providers },
    });
    expect(selective.invocations.odataImports).toBe(1);
    expect(selective.invocations.sarifImports).toBe(0);
    expect(selective.invocations.csnImports).toBe(0);
    expect(selective.invocations.correlationRuns).toBe(1);
    expect(selective.generationConsistency).toBe('coherent');
    expect(selective.correlationSnapshot?.freshness).toBe('current');
    const invAfter = loadODataArtifactInventory(root, { expectedProjectId: 'orch-a21' });
    const adminKeyAfter = invAfter.inventory?.entries.find(
      (e) => e.relativePath === 'srv/odata/admin.xml',
    )?.cacheKey;
    const catalogKeyAfter = invAfter.inventory?.entries.find(
      (e) => e.relativePath === 'srv/odata/catalog.xml',
    )?.cacheKey;
    expect(adminKeyAfter).toBe(adminKeyBefore);
    expect(catalogKeyAfter).not.toBe(catalogKeyBefore);

    const loaded = loadCorrelationSnapshot(root, { expectedProjectId: 'orch-a21' });
    expect(loaded.availability).toBe('AVAILABLE_CURRENT');
    expect(loaded.snapshot?.freshness).toBe('current');

    // Explicit correlate (intrinsic freshness) remains current after selective refresh.
    // Passing a drifted inventory fingerprint as expectedSourceSnapshotContentHash would
    // falsely mark reused siblings AVAILABLE_STALE — that CLI/orchestration bug is fixed.
    const drifted = correlateProviders({
      projectRoot: root,
      projectId: 'orch-a21',
      loadPersistedProviders: true,
      expectedSourceSnapshotContentHash: 'h-drifted-fingerprint',
      nowIso: NOW,
    });
    expect(drifted.freshness).toBe('stale');

    const explicit = correlateProviders({
      projectRoot: root,
      projectId: 'orch-a21',
      loadPersistedProviders: true,
      nowIso: NOW,
    });
    expect(explicit.freshness).toBe('current');
    expect(explicit.completeness).not.toBe('failed');

    // Incomplete refresh must not claim a coherent current generation.
    fs.writeFileSync(catalogPath, xml.replace('MaxLength="111"', 'MaxLength="122"'));
    const incomplete = refreshIncrementalIntelligenceDeterministic({
      projectRoot: root,
      projectId: 'orch-a21',
      sourceSnapshotId: 's3',
      sourceSnapshotContentHash: 'h1',
      nowIso: NOW,
      enableAutomaticDiscovery: false,
      skipCorrelation: true,
      selectedArtifacts: {
        'sap-odata': ['srv/odata/catalog.xml', 'srv/odata/admin.xml'],
      },
      config: { providers },
    });
    expect(incomplete.invocations.odataImports).toBe(1);
    expect(incomplete.invocations.correlationRuns).toBe(0);
    expect(incomplete.generationConsistency).toBe('incomplete');
  });
});
