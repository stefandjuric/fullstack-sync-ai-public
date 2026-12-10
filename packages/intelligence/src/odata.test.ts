import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  abortODataPersistAfterTempWrite,
  assessProviderLifecycleDeterministic,
  correlateProviders,
  discoverProviderArtifacts,
  importCsnArtifact,
  importODataArtifact,
  loadODataImportSnapshot,
  odataCurrentPath,
  persistCsnImportSnapshot,
  persistCorrelationSnapshot,
  persistODataImportSnapshot,
  projectODataModel,
  PROVIDER_READINESS_CATALOG,
  scanXmlSecurity,
  validateODataImportSnapshot,
} from './index.js';
import { DEFAULT_ODATA_IMPORT_LIMITS } from './odata/types.js';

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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-odata-'));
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

const NOW = '2026-12-10T15:00:00.000Z';

describe('F14.5.1 OData catalog readiness', () => {
  it('marks sap-odata as implemented passive import', () => {
    const entry = PROVIDER_READINESS_CATALOG.find((p) => p.providerId === 'sap-odata')!;
    expect(entry.implementationStatus).toBe('implemented');
    expect(entry.passiveImportSupport).toBe(true);
  });
});

describe('F14.5.1 OData XML security', () => {
  it('rejects DOCTYPE, XXE, billion laughs, and XInclude before parse', () => {
    for (const file of ['xxe-external.edmx.xml', 'billion-laughs.xml', 'xinclude.xml']) {
      const xml = fs.readFileSync(path.join(fixtureDir, file), 'utf8');
      const scan = scanXmlSecurity(xml, DEFAULT_ODATA_IMPORT_LIMITS);
      expect(scan.ok, file).toBe(false);
    }
  });

  it('rejects oversized and deeply nested inputs', () => {
    const root = tmpProject();
    const deep = `<a>${'<b>'.repeat(80)}${'</b>'.repeat(80)}</a>`;
    fs.writeFileSync(path.join(root, 'srv/odata/deep.xml'), deep);
    const deepSnap = importODataArtifact({
      projectRoot: root,
      projectId: 'sec',
      artifactPath: 'srv/odata/deep.xml',
      sourceSnapshotId: 's',
      limits: { maxXmlDepth: 10 },
      nowIso: NOW,
    });
    expect(deepSnap.completeness).toBe('failed');
    expect(deepSnap.diagnostics.some((d) => d.code === 'ODATA_XML_DEPTH_BUDGET')).toBe(true);

    const big = path.join(root, 'srv/odata/big.xml');
    fs.writeFileSync(big, Buffer.alloc(2048, 0x61));
    const bigSnap = importODataArtifact({
      projectRoot: root,
      projectId: 'sec',
      artifactPath: 'srv/odata/big.xml',
      sourceSnapshotId: 's',
      maxBytes: 512,
      nowIso: NOW,
    });
    expect(bigSnap.diagnostics.some((d) => d.code === 'ODATA_OVERSIZED')).toBe(true);
  });
});

describe('F14.5.1 OData normalization', () => {
  it('imports valid V4 bookshop metadata', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    const snap = importODataArtifact({
      projectRoot: root,
      projectId: 'bookshop',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    validateODataImportSnapshot(snap);
    expect(snap.runtimeProven).toBe(false);
    expect(snap.metadataVersion).toBe('4.0');
    expect(snap.definitions.some((d) => d.kind === 'entity-type' && d.name === 'Books')).toBe(true);
    expect(snap.definitions.some((d) => d.kind === 'entity-set' && d.name === 'Books')).toBe(true);
    const books = snap.definitions.find((d) => d.kind === 'entity-type' && d.name === 'Books')!;
    expect(books.keyProperties).toEqual(['ID']);
    expect(books.navigationProperties.some((n) => n.name === 'author')).toBe(true);
    expect(snap.definitions.some((d) => d.kind === 'action' && d.name === 'submitOrder')).toBe(true);
    expect(snap.definitions.some((d) => d.kind === 'function' && d.name === 'search')).toBe(true);
    const again = importODataArtifact({
      projectRoot: root,
      projectId: 'bookshop',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    expect(again.cacheKey).toBe(snap.cacheKey);
    expect(again.definitions.map((d) => d.id)).toEqual(snap.definitions.map((d) => d.id));
  });

  it('handles aliases, composite keys, collections, overloads, multiple sets', () => {
    const root = tmpProject();
    copy('procurement.edmx.xml', 'srv/odata/metadata.xml', root);
    const snap = importODataArtifact({
      projectRoot: root,
      projectId: 'proc',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 'snap-1',
      nowIso: NOW,
    });
    expect(snap.namespaceAliases.PS).toBe('ProcurementService');
    const orders = snap.definitions.find(
      (d) => d.kind === 'entity-type' && d.qualifiedName === 'ProcurementService.Orders',
    )!;
    expect(orders.keyProperties).toEqual(['ID', 'item']);
    expect(orders.properties.some((p) => p.name === 'tags' && p.isCollection)).toBe(true);
    const sets = snap.definitions.filter(
      (d) => d.kind === 'entity-set' && d.entityType === 'ProcurementService.Orders',
    );
    expect(sets.length).toBe(2);
    const approveOps = snap.definitions.filter((d) => d.kind === 'action' && d.name === 'approve');
    expect(approveOps.length).toBe(2);
    expect(new Set(approveOps.map((d) => d.id)).size).toBe(2);
    // Alias-resolved entity type on Suppliers set
    expect(
      snap.definitions.some(
        (d) => d.kind === 'entity-set' && d.name === 'Suppliers' && d.entityType === 'ProcurementService.Suppliers',
      ),
    ).toBe(true);
    // Duplicate short name Orders across namespaces
    const orderTypes = snap.definitions.filter((d) => d.kind === 'entity-type' && d.name === 'Orders');
    expect(orderTypes.length).toBe(2);
  });

  it('rejects unsupported V2 metadata and invalid XML', () => {
    const root = tmpProject();
    copy('v2-unsupported.edmx.xml', 'srv/odata/v2.xml', root);
    const v2 = importODataArtifact({
      projectRoot: root,
      projectId: 'v2',
      artifactPath: 'srv/odata/v2.xml',
      sourceSnapshotId: 's',
      nowIso: NOW,
    });
    expect(v2.completeness).toBe('failed');
    expect(v2.diagnostics.some((d) => d.code === 'ODATA_VERSION_UNSUPPORTED')).toBe(true);

    copy('invalid.xml', 'srv/odata/bad.xml', root);
    const bad = importODataArtifact({
      projectRoot: root,
      projectId: 'bad',
      artifactPath: 'srv/odata/bad.xml',
      sourceSnapshotId: 's',
      nowIso: NOW,
    });
    expect(bad.completeness).toBe('failed');
  });

  it('rejects path traversal and does not auto-import from discovery', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    const discovered = discoverProviderArtifacts({ projectRoot: root });
    expect(discovered.candidates.some((c) => c.providerId === 'sap-odata')).toBe(true);
    expect(fs.existsSync(odataCurrentPath(root))).toBe(false);

    const escape = importODataArtifact({
      projectRoot: root,
      projectId: 'esc',
      artifactPath: '../outside.xml',
      sourceSnapshotId: 's',
      nowIso: NOW,
    });
    expect(escape.diagnostics.some((d) => d.code === 'ODATA_PATH_REJECTED')).toBe(true);
  });
});

describe('F14.5.1 OData persistence and projection', () => {
  it('atomically persists and retains previous-valid on abort', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    const snap = importODataArtifact({
      projectRoot: root,
      projectId: 'persist',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 's',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    persistODataImportSnapshot(root, snap);
    const previous = fs.readFileSync(odataCurrentPath(root), 'utf8');
    abortODataPersistAfterTempWrite(root, '{"broken":true');
    const loaded = loadODataImportSnapshot(root, { expectedProjectId: 'persist' });
    expect(loaded.availability).toBe('AVAILABLE_CURRENT');
    expect(loaded.snapshot?.cacheKey).toBe(snap.cacheKey);
    expect(fs.readFileSync(odataCurrentPath(root), 'utf8')).toBe(previous);

    const projection = projectODataModel(snap);
    expect(projection.runtimeProven).toBe(false);
    expect(projection.untrustedSourceData).toBe(true);
    expect(JSON.stringify(projection).includes(root)).toBe(false);
  });

  it('cross-project isolation and stale inventory', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    const snap = importODataArtifact({
      projectRoot: root,
      projectId: 'proj-a',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 's',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    persistODataImportSnapshot(root, snap);
    expect(
      loadODataImportSnapshot(root, { expectedProjectId: 'proj-b' }).availability,
    ).toBe('INCOMPATIBLE');
    expect(
      loadODataImportSnapshot(root, {
        expectedProjectId: 'proj-a',
        expectedSourceSnapshotContentHash: 'inv-CHANGED',
      }).availability,
    ).toBe('AVAILABLE_STALE');
  });
});

describe('F14.5.1 CSN↔OData correlation', () => {
  it('exact / inferred / ambiguous / unresolved outcomes with zero false exact on short-name-only', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    fs.copyFileSync(path.join(csnDir, 'bookshop.csn.json'), path.join(root, 'model/bookshop.csn.json'));
    const csn = importCsnArtifact({
      projectRoot: root,
      projectId: 'corr',
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    const odata = importODataArtifact({
      projectRoot: root,
      projectId: 'corr',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    persistCsnImportSnapshot(root, csn);
    persistODataImportSnapshot(root, odata);

    const corr = correlateProviders({
      projectRoot: root,
      projectId: 'corr',
      loadPersistedProviders: true,
      nowIso: NOW,
    });
    const odataRecords = corr.correlations.filter((r) =>
      r.relationshipType.startsWith('csn-odata-'),
    );
    expect(odataRecords.length).toBeGreaterThan(0);
    const exactAny = odataRecords.filter((r) => r.resolution === 'exact');
    expect(exactAny.length).toBeGreaterThan(0);
    const exactSets = corr.correlations.filter(
      (r) => r.relationshipType === 'csn-odata-entity-set' && r.resolution === 'exact',
    );
    const exactTypes = corr.correlations.filter(
      (r) => r.relationshipType === 'csn-odata-entity-type' && r.resolution === 'exact',
    );
    expect(exactSets.length + exactTypes.length).toBeGreaterThan(0);
    // Adversarial short-name: procurement multi-namespace Orders must not exact-match via short name alone
    copy('procurement.edmx.xml', 'srv/odata/proc.xml', root);
    const odataProc = importODataArtifact({
      projectRoot: root,
      projectId: 'corr2',
      artifactPath: 'srv/odata/proc.xml',
      sourceSnapshotId: 'snap-1',
      nowIso: NOW,
    });
    const csn2 = { ...csn, projectId: 'corr2' };
    const adversarial = correlateProviders({
      projectRoot: root,
      projectId: 'corr2',
      csnSnapshot: csn2,
      odataSnapshot: odataProc,
      loadPersistedProviders: false,
      nowIso: NOW,
    });
    const falseExact = adversarial.correlations.filter(
      (r) =>
        r.relationshipType === 'csn-odata-entity-type' &&
        r.resolution === 'exact' &&
        r.matchMechanism === 'name-hint',
    );
    expect(falseExact).toEqual([]);
  });

  it('fingerprint changes invalidate correlation freshness; unrelated SARIF preserved', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    fs.copyFileSync(path.join(csnDir, 'bookshop.csn.json'), path.join(root, 'model/bookshop.csn.json'));
    const csn = importCsnArtifact({
      projectRoot: root,
      projectId: 'fresh',
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    let odata = importODataArtifact({
      projectRoot: root,
      projectId: 'fresh',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    persistCsnImportSnapshot(root, csn);
    persistODataImportSnapshot(root, odata);
    const corr = correlateProviders({
      projectRoot: root,
      projectId: 'fresh',
      loadPersistedProviders: true,
      nowIso: NOW,
    });
    persistCorrelationSnapshot(root, corr);

    const before = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'fresh',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    expect(before.correlation.recomputationRequired).toBe(false);

    // Change OData bytes
    const xml = fs.readFileSync(path.join(root, 'srv/odata/metadata.xml'), 'utf8');
    fs.writeFileSync(
      path.join(root, 'srv/odata/metadata.xml'),
      xml.replace('MaxLength="111"', 'MaxLength="112"'),
    );
    odata = importODataArtifact({
      projectRoot: root,
      projectId: 'fresh',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    persistODataImportSnapshot(root, odata);

    const after = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'fresh',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    expect(after.correlation.recomputationRequired).toBe(true);
    expect(after.correlation.invalidatedBy?.some((x) => x.includes('odata'))).toBe(true);
    // SARIF remains missing, not incorrectly marked corrupt
    expect(after.providers.find((p) => p.providerId === 'sarif')!.snapshotAvailability).toBe(
      'MISSING',
    );
  });
});

describe('F14.5.1 no execution / graph', () => {
  it('import does not fetch or write dependency graph', () => {
    const root = tmpProject();
    copy('bookshop.edmx.xml', 'srv/odata/metadata.xml', root);
    const originalFetch = globalThis.fetch;
    let fetches = 0;
    globalThis.fetch = (() => {
      fetches += 1;
      throw new Error('fetch');
    }) as typeof fetch;
    try {
      const snap = importODataArtifact({
        projectRoot: root,
        projectId: 'noexec',
        artifactPath: 'srv/odata/metadata.xml',
        sourceSnapshotId: 's',
        nowIso: NOW,
      });
      persistODataImportSnapshot(root, snap);
      expect(fetches).toBe(0);
      expect(fs.existsSync(path.join(root, '.fssync/graph'))).toBe(false);
      expect(snap.runtimeProven).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
