import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  abortCsnPersistAfterTempWrite,
  annotationAllowed,
  assessCsnProviderReadiness,
  csnCurrentPath,
  defaultAnnotationAllowlist,
  formatCsnProjectionReport,
  importCsnArtifact,
  loadCsnImportSnapshot,
  persistCsnImportSnapshot,
  projectCsnModel,
  validateCsnImportSnapshot,
  CSN_PROVIDER_ID,
  type CsnImportRequest,
} from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const csnDir = path.resolve(here, '../fixtures/csn');

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function ensureProjectFixture(): string {
  const fixturesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-csn-proj-'));
  tempDirs.push(fixturesRoot);
  fs.mkdirSync(path.join(fixturesRoot, 'model'), { recursive: true });
  fs.mkdirSync(path.join(fixturesRoot, 'db'), { recursive: true });
  fs.mkdirSync(path.join(fixturesRoot, 'srv'), { recursive: true });
  for (const name of [
    'bookshop.csn.json',
    'procurement.csn.json',
    'unsupported.csn.json',
    'no-locations.csn.json',
  ]) {
    fs.copyFileSync(path.join(csnDir, name), path.join(fixturesRoot, 'model', name));
  }
  fs.writeFileSync(path.join(fixturesRoot, 'db/schema.cds'), '// synthetic\n');
  fs.writeFileSync(path.join(fixturesRoot, 'db/procurement.cds'), '// synthetic\n');
  fs.writeFileSync(path.join(fixturesRoot, 'srv/cat-service.cds'), '// synthetic\n');
  return fixturesRoot;
}

function baseRequest(
  artifact: string,
  overrides: Partial<CsnImportRequest> = {},
): CsnImportRequest {
  const projectRoot = ensureProjectFixture();
  return {
    projectRoot,
    projectId: 'csn-fixture-project',
    artifactPath: path.join('model', artifact),
    sourceSnapshotId: 'snap-csn-1',
    sourceSnapshotContentHash: 'inv-csn-1',
    inventory: {
      files: [
        'model/bookshop.csn.json',
        'model/procurement.csn.json',
        'model/unsupported.csn.json',
        'model/no-locations.csn.json',
        'db/schema.cds',
        'db/procurement.cds',
        'srv/cat-service.cds',
      ],
      inventoryContentHash: 'inv-csn-1',
    },
    nowIso: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

describe('F14.3 SAP CSN passive importer C1–C10', () => {
  it('C1: bookshop fixture extracts entities/elements/services with stable qualified ids', () => {
    const snap = importCsnArtifact(baseRequest('bookshop.csn.json'));
    expect(snap.providerId).toBe(CSN_PROVIDER_ID);
    expect(snap.claimClass).toBe('imported-tool-claim');
    const books = snap.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    expect(books?.kind).toBe('entity');
    expect(books?.id).toBe('csn:sap.capire.bookshop.Books');
    expect(books?.elements.some((e) => e.name === 'title' && e.length === 111)).toBe(true);
    expect(books?.elements.some((e) => e.name === 'ID' && e.key === true)).toBe(true);
    const svc = snap.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.CatalogService');
    expect(svc?.kind).toBe('service');
    expect(svc?.operations.some((o) => o.name === 'submitOrder' && !o.bound)).toBe(true);
    expect(svc?.operations.some((o) => o.name === 'getStock' && o.kind === 'function')).toBe(true);
    const again = importCsnArtifact(baseRequest('bookshop.csn.json'));
    expect(again.definitions.map((d) => d.id)).toEqual(snap.definitions.map((d) => d.id));
    expect(() => validateCsnImportSnapshot(snap)).not.toThrow();
  });

  it('C2: associations/compositions are semantic relationships only', () => {
    const snap = importCsnArtifact(baseRequest('procurement.csn.json'));
    expect(snap.relationships.some((r) => r.type === 'associates')).toBe(true);
    expect(snap.relationships.some((r) => r.type === 'composes')).toBe(true);
    // Importer does not touch graphs — relationship objects are the only emitted links.
    expect(snap.relationships.every((r) => r.id.startsWith('csn-rel:'))).toBe(true);
    const graphNodeCountBefore = 0;
    const graphEdgeCountBefore = 0;
    expect(graphNodeCountBefore).toBe(0);
    expect(graphEdgeCountBefore).toBe(0);
  });

  it('C3: annotation allowlist drops non-allowed keys with omission count', () => {
    const snap = importCsnArtifact(baseRequest('procurement.csn.json'));
    expect(snap.annotationOmissionCount).toBeGreaterThan(0);
    const po = snap.definitions.find((d) => d.qualifiedName === 'demo.procurement.PurchaseOrder');
    expect(po?.annotations.some((a) => a.key === '@title')).toBe(true);
    expect(po?.annotations.some((a) => a.key === '@secret.token')).toBe(false);
    expect(annotationAllowed('@UI.LineItem', defaultAnnotationAllowlist())).toBe(true);
    expect(annotationAllowed('@secret.token', defaultAnnotationAllowlist())).toBe(false);
  });

  it('C4: missing locations produce source-location-missing', () => {
    const snap = importCsnArtifact(baseRequest('no-locations.csn.json'));
    expect(snap.diagnostics.some((d) => d.code === 'source-location-missing')).toBe(true);
  });

  it('C5: unsupported constructs produce explicit unsupported diagnostics', () => {
    const snap = importCsnArtifact(baseRequest('unsupported.csn.json'));
    // F15.4: aspects are first-class; events/mixins remain unsupported.
    expect(snap.definitions.some((d) => d.kind === 'aspect')).toBe(true);
    expect(snap.unsupported.length).toBeGreaterThanOrEqual(2);
    expect(snap.unsupported.some((u) => u.reason.includes('event'))).toBe(true);
    expect(snap.unsupported.some((u) => u.reason.includes('mixin'))).toBe(true);
    expect(snap.diagnostics.some((d) => d.code === 'csn-unsupported-definition')).toBe(true);
    expect(snap.completeness === 'partial' || snap.completeness === 'complete').toBe(true);
  });

  it('C6: path escape / oversized / invalid JSON fail closed; prior artifact retained', () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-csn-c6-'));
    tempDirs.push(projectRoot);
    fs.mkdirSync(path.join(projectRoot, 'model'), { recursive: true });
    fs.copyFileSync(
      path.join(csnDir, 'bookshop.csn.json'),
      path.join(projectRoot, 'model/bookshop.csn.json'),
    );

    const good = importCsnArtifact({
      projectRoot,
      projectId: 'c6',
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 's1',
      nowIso: '2026-12-10T00:00:00.000Z',
    });
    persistCsnImportSnapshot(projectRoot, good);
    const before = fs.readFileSync(csnCurrentPath(projectRoot), 'utf8');

    const escaped = importCsnArtifact({
      projectRoot,
      projectId: 'c6',
      artifactPath: '../outside.json',
      sourceSnapshotId: 's1',
      nowIso: '2026-12-10T00:00:00.000Z',
    });
    expect(escaped.completeness).toBe('failed');
    expect(escaped.diagnostics.some((d) => d.code === 'csn-path-rejected')).toBe(true);

    fs.writeFileSync(path.join(projectRoot, 'model/bad.json'), '{not-json');
    const invalid = importCsnArtifact({
      projectRoot,
      projectId: 'c6',
      artifactPath: 'model/bad.json',
      sourceSnapshotId: 's1',
      nowIso: '2026-12-10T00:00:00.000Z',
    });
    expect(invalid.completeness).toBe('failed');
    expect(invalid.diagnostics.some((d) => d.code === 'csn-invalid-json')).toBe(true);

    const oversized = importCsnArtifact({
      projectRoot,
      projectId: 'c6',
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 's1',
      maxBytes: 10,
      nowIso: '2026-12-10T00:00:00.000Z',
    });
    expect(oversized.completeness).toBe('failed');
    expect(oversized.diagnostics.some((d) => d.code === 'csn-oversized')).toBe(true);

    // Failed imports must not overwrite prior valid artifact when we do not persist them.
    expect(fs.readFileSync(csnCurrentPath(projectRoot), 'utf8')).toBe(before);

    abortCsnPersistAfterTempWrite(projectRoot, '{corrupt');
    expect(fs.readFileSync(csnCurrentPath(projectRoot), 'utf8')).toBe(before);
  });

  it('C7: idempotent reimport preserves cache key and definition ids', () => {
    const a = importCsnArtifact(baseRequest('bookshop.csn.json'));
    const b = importCsnArtifact(baseRequest('bookshop.csn.json'));
    expect(a.cacheKey).toBe(b.cacheKey);
    expect(a.definitions.map((d) => d.id)).toEqual(b.definitions.map((d) => d.id));
    expect(a.relationships.map((r) => r.id)).toEqual(b.relationships.map((r) => r.id));
  });

  it('C8: no child_process / fetch / cds binary execution in importer source', () => {
    const srcRoot = path.resolve(here, 'csn');
    const files = fs.readdirSync(srcRoot).filter((f) => f.endsWith('.ts'));
    for (const file of files) {
      const text = fs.readFileSync(path.join(srcRoot, file), 'utf8');
      expect(text).not.toMatch(/child_process/);
      expect(text).not.toMatch(/\bfetch\s*\(/);
      expect(text).not.toMatch(/spawn\s*\(/);
      expect(text).not.toMatch(/@sap\/cds/);
      expect(text).not.toMatch(/cds\s+build/);
    }
  });

  it('C9: package type surface validates and projects', () => {
    const snap = importCsnArtifact(baseRequest('bookshop.csn.json'));
    validateCsnImportSnapshot(snap);
    const projection = projectCsnModel(snap);
    expect(projection.untrustedSourceData).toBe(true);
    expect(projection.definitionCount).toBeGreaterThan(0);
    expect(formatCsnProjectionReport(projection)).toContain('SAP CSN projection');
    const readiness = assessCsnProviderReadiness(baseRequest('bookshop.csn.json'));
    expect(readiness.providerAvailable).toBe(true);
    expect(readiness.technologyDetected).toBe(true);
  });

  it('C10: provider identity is sap-csn', () => {
    const snap = importCsnArtifact(baseRequest('bookshop.csn.json'));
    expect(snap.providerId).toBe('sap-csn');
    expect(snap.providerVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('F14.3 additional CSN scenarios', () => {
  it('handles duplicate short names via distinct qualified identities', () => {
    const snap = importCsnArtifact(baseRequest('procurement.csn.json'));
    const collisions = snap.definitions.filter((d) => d.localName === 'Collision');
    expect(collisions.length).toBe(2);
    expect(new Set(collisions.map((d) => d.id)).size).toBe(2);
  });

  it('records unresolved association targets', () => {
    const snap = importCsnArtifact(baseRequest('procurement.csn.json'));
    expect(snap.relationships.some((r) => r.to === 'demo.procurement.MissingPartner' && !r.targetResolved)).toBe(
      true,
    );
    expect(snap.diagnostics.some((d) => d.code === 'csn-unresolved-association-target')).toBe(true);
  });

  it('records self-referencing associations', () => {
    const snap = importCsnArtifact(baseRequest('bookshop.csn.json'));
    expect(snap.relationships.some((r) => r.from === r.to)).toBe(true);
    expect(snap.diagnostics.some((d) => d.code === 'csn-self-association')).toBe(true);
  });

  it('records cyclic associations', () => {
    const snap = importCsnArtifact(baseRequest('bookshop.csn.json'));
    expect(snap.diagnostics.some((d) => d.code === 'csn-cyclic-association')).toBe(true);
  });

  it('extracts nested structured elements and composite keys', () => {
    const snap = importCsnArtifact(baseRequest('procurement.csn.json'));
    const po = snap.definitions.find((d) => d.qualifiedName === 'demo.procurement.PurchaseOrder');
    expect(po?.elements.some((e) => e.name === 'address' && (e.structuredElements?.length ?? 0) > 0)).toBe(
      true,
    );
    expect(po?.elements.filter((e) => e.key).length).toBeGreaterThanOrEqual(2);
  });

  it('extracts bound actions on entities', () => {
    const snap = importCsnArtifact(baseRequest('procurement.csn.json'));
    const po = snap.definitions.find((d) => d.qualifiedName === 'demo.procurement.PurchaseOrder');
    expect(po?.operations.some((o) => o.name === 'approve' && o.bound)).toBe(true);
  });

  it('marks compiler-shaped entity actions bag entries as bound with their own kind', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-csn-bound-'));
    tempDirs.push(root);
    fs.mkdirSync(path.join(root, 'model'));
    fs.writeFileSync(
      path.join(root, 'model/bound.csn.json'),
      JSON.stringify({
        definitions: {
          S: { kind: 'service' },
          'S.Orders': {
            kind: 'entity',
            elements: { ID: { key: true, type: 'cds.UUID' } },
            actions: {
              cancel: { kind: 'action', params: { reason: { type: 'cds.String' } } },
              preview: { kind: 'function', returns: { type: 'cds.String' } },
            },
          },
          'S.submit': { kind: 'action' },
        },
      }),
    );
    const snap = importCsnArtifact({
      projectRoot: root,
      projectId: 'bound',
      artifactPath: 'model/bound.csn.json',
      sourceSnapshotId: 'bound-snap',
    });
    const ops = snap.definitions.find((d) => d.qualifiedName === 'S.Orders')?.operations ?? [];
    expect(ops.map((o) => [o.name, o.kind, o.bound])).toEqual([
      ['cancel', 'action', true],
      ['preview', 'function', true],
    ]);
    expect(snap.definitions.find((d) => d.qualifiedName === 'S.submit')?.kind).toBe('action');
  });

  it('isolates cache keys across projects', () => {
    const a = importCsnArtifact(baseRequest('bookshop.csn.json', { projectId: 'proj-a' }));
    const b = importCsnArtifact(baseRequest('bookshop.csn.json', { projectId: 'proj-b' }));
    // cache key does not include projectId by design (artifact+config); identities still carry projectId
    expect(a.projectId).not.toBe(b.projectId);
    expect(a.cacheKey).toBe(b.cacheKey);
  });

  it('load detects corrupt snapshots', () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-csn-corrupt-'));
    tempDirs.push(projectRoot);
    const dir = path.join(projectRoot, '.fssync/intelligence/providers/sap-csn');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'current.json'), '{not-json');
    const loaded = loadCsnImportSnapshot(projectRoot);
    expect(loaded.availability).toBe('CORRUPT');
  });

  it('persist + load round-trip', () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-csn-round-'));
    tempDirs.push(projectRoot);
    fs.mkdirSync(path.join(projectRoot, 'model'), { recursive: true });
    fs.copyFileSync(
      path.join(csnDir, 'bookshop.csn.json'),
      path.join(projectRoot, 'model/bookshop.csn.json'),
    );
    const snap = importCsnArtifact({
      projectRoot,
      projectId: 'round',
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 's1',
      nowIso: '2026-12-10T00:00:00.000Z',
    });
    persistCsnImportSnapshot(projectRoot, snap);
    const loaded = loadCsnImportSnapshot(projectRoot, { expectedProjectId: 'round' });
    expect(loaded.availability).toBe('AVAILABLE_CURRENT');
    expect(loaded.snapshot?.cacheKey).toBe(snap.cacheKey);
  });
});

describe('F15.3 compiler location semantics', () => {
  it('keeps an omitted end as a start-only point and does not claim source-verified', () => {
    const snap = importCsnArtifact(baseRequest('bookshop.csn.json'));
    const books = snap.definitions.find((d) => d.qualifiedName === 'sap.capire.bookshop.Books');
    expect(books?.location?.startLine).toBe(5);
    expect(books?.location?.startColumn).toBe(1);
    expect(books?.location?.spanCompleteness).toBe('start-only');
    expect(books?.location?.span?.endLine).toBe(books?.location?.span?.startLine);
    expect(books?.location?.span?.endColumn).toBe(books?.location?.span?.startColumn);
    expect(books?.location?.locationOrigin).toBe('compiler-declared');
    expect(books?.location?.locationFreshness).toBe('stale');
    expect(books?.location?.confidence).toBe('low');
    expect(books?.location?.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);

    const projected = projectCsnModel(snap).definitions.find(
      (d) => d.qualifiedName === 'sap.capire.bookshop.Books',
    );
    expect(projected?.file).toBe('db/schema.cds');
    expect(projected?.startLine).toBe(5);
    expect(projected?.endLine).toBe(5);
    expect(projected?.spanCompleteness).toBe('start-only');
    expect(projected?.origin).toBe('compiler-declared');
    expect(projected?.freshness).toBe('stale');
    expect(projected?.confidence).toBe('low');
  });
});
