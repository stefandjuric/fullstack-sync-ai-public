import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { importCsnArtifact } from './import-csn.js';
import { resolveCsnLineage } from './lineage.js';
import { projectCsnModel } from './project.js';
import { validateCsnImportSnapshot } from './validate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureRoot = path.resolve(here, '../../fixtures/csn');
const lineageCsn = path.join(fixtureRoot, 'lineage-model.csn.json');
const lineageSrc = path.join(fixtureRoot, 'lineage-src');

function stageLineageProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-lineage-'));
  fs.cpSync(lineageSrc, root, { recursive: true });
  fs.mkdirSync(path.join(root, 'model'), { recursive: true });
  fs.copyFileSync(lineageCsn, path.join(root, 'model', 'lineage.csn.json'));
  return root;
}

describe('F15.4 CSN semantic lineage', () => {
  it('resolves aspect includes and element origins', () => {
    const root = stageLineageProject();
    const snap = importCsnArtifact({
      projectRoot: root,
      projectId: 'lineage-1',
      artifactPath: 'model/lineage.csn.json',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'abc',
      inventory: {
        inventoryContentHash: 'abc',
        files: new Set([
          'db/schema.cds',
          'db/extra-aspects.cds',
          'extensions/products-extend.cds',
          'srv/catalog-service.cds',
          'model/lineage.csn.json',
        ]),
      },
      nowIso: '2026-12-13T00:00:00.000Z',
    });
    validateCsnImportSnapshot(snap);
    expect(snap.lineage?.length).toBeGreaterThan(10);

    const products = snap.definitions.find((d) => d.qualifiedName === 'fssync.lineage.Products');
    expect(products?.kind).toBe('entity');
    expect(products?.includes).toEqual([
      'fssync.lineage.Audited',
      'fssync.lineage.Named',
    ]);

    const includeEdges = (snap.lineage ?? []).filter(
      (e) => e.from === 'fssync.lineage.Products' && e.kind === 'includes-aspect',
    );
    expect(includeEdges.map((e) => e.to).sort()).toEqual([
      'fssync.lineage.Audited',
      'fssync.lineage.Named',
    ]);
    expect(includeEdges.every((e) => e.resolution === 'exact')).toBe(true);

    const createdAt = products?.elementOrigins?.find((o) => o.elementName === 'createdAt');
    expect(createdAt?.originKind).toBe('aspect-contributed');
    expect(createdAt?.originQualifiedName).toBe('fssync.lineage.Audited');
    expect(createdAt?.resolution).toBe('exact');

    const idOrigin = products?.elementOrigins?.find((o) => o.elementName === 'ID');
    expect(idOrigin?.originKind).toBe('direct');

    const priceOrigin = products?.elementOrigins?.find((o) => o.elementName === 'price');
    expect(priceOrigin?.originKind).toBe('direct');
    const priceType = (snap.lineage ?? []).find(
      (e) =>
        e.kind === 'uses-type' &&
        e.from === 'fssync.lineage.Products' &&
        e.elementName === 'price',
    );
    expect(priceType?.to).toBe('fssync.lineage.Money');

    const sku = products?.elementOrigins?.find((o) => o.elementName === 'sku');
    expect(sku?.originKind).toBe('extension-contributed');

    const fk = products?.elementOrigins?.find((o) => o.elementName === 'category_ID');
    expect(fk?.originKind).toBe('generated');
  });

  it('resolves transitive includes and preserves ambiguous origins', () => {
    const root = stageLineageProject();
    const snap = importCsnArtifact({
      projectRoot: root,
      projectId: 'lineage-1',
      artifactPath: 'model/lineage.csn.json',
      sourceSnapshotId: 'snap-1',
      nowIso: '2026-12-13T00:00:00.000Z',
    });

    const nested = snap.definitions.find((d) => d.qualifiedName === 'fssync.lineage.WithNested');
    const nameOrigin = nested?.elementOrigins?.find((o) => o.elementName === 'name');
    expect(nameOrigin?.originKind).toBe('aspect-contributed');
    expect(nameOrigin?.originQualifiedName).toBe('fssync.lineage.NestedInclude');

    const transitiveInclude = (snap.lineage ?? []).find(
      (e) =>
        e.kind === 'includes-aspect' &&
        e.from === 'fssync.lineage.NestedInclude' &&
        e.to === 'fssync.lineage.Named',
    );
    expect(transitiveInclude?.resolution).toBe('exact');

    const ambiguous = snap.definitions.find(
      (d) => d.qualifiedName === 'fssync.lineage.AmbiguousBase',
    );
    const shared = ambiguous?.elementOrigins?.find((o) => o.elementName === 'shared');
    expect(shared?.resolution).toBe('ambiguous');
    expect(shared?.candidates?.length).toBeGreaterThanOrEqual(2);
    expect(shared?.originKind).toBe('unknown');
  });

  it('resolves projection aliases, chains, and association redirects', () => {
    const root = stageLineageProject();
    const snap = importCsnArtifact({
      projectRoot: root,
      projectId: 'lineage-1',
      artifactPath: 'model/lineage.csn.json',
      sourceSnapshotId: 'snap-1',
      nowIso: '2026-12-13T00:00:00.000Z',
    });

    const catalogProducts = snap.definitions.find(
      (d) => d.qualifiedName === 'CatalogService.Products',
    );
    expect(catalogProducts?.kind).toBe('projection');
    expect(catalogProducts?.projectionSource).toBe('fssync.lineage.Products');
    expect(catalogProducts?.projectionColumns?.some((c) => c.name === 'productName')).toBe(
      true,
    );
    expect(catalogProducts?.projectionColumns?.some((c) => c.excluded)).toBe(true);

    const projectedFrom = (snap.lineage ?? []).find(
      (e) =>
        e.kind === 'projected-from' &&
        e.from === 'CatalogService.Products' &&
        e.to === 'fssync.lineage.Products',
    );
    expect(projectedFrom?.resolution).toBe('exact');

    const renamed = (snap.lineage ?? []).find(
      (e) =>
        e.kind === 'renamed-from' &&
        e.from === 'CatalogService.Products' &&
        e.elementName === 'productName',
    );
    expect(renamed?.resolution).toBe('exact');

    const productNameOrigin = catalogProducts?.elementOrigins?.find(
      (o) => o.elementName === 'productName',
    );
    expect(productNameOrigin?.originKind).toBe('renamed');

    const chain = (snap.lineage ?? []).find(
      (e) =>
        e.kind === 'projected-from' &&
        e.from === 'CatalogService.ProductsView' &&
        e.to === 'CatalogService.Products',
    );
    expect(chain?.resolution).toBe('exact');
    const chainStep = (snap.lineage ?? []).find(
      (e) =>
        e.kind === 'projected-from' &&
        e.from === 'CatalogService.Products' &&
        e.to === 'fssync.lineage.Products' &&
        // emitted both directly and via chain walk — presence is enough
        true,
    );
    expect(chainStep).toBeTruthy();

    const redirect = (snap.lineage ?? []).find(
      (e) =>
        e.kind === 'redirected-to' &&
        e.elementName === 'category' &&
        e.to === 'CatalogService.Categories',
    );
    expect(redirect?.resolution).toBe('inferred');

    const assoc = (snap.lineage ?? []).find(
      (e) =>
        e.kind === 'association-target' &&
        e.from === 'fssync.lineage.Products' &&
        e.elementName === 'category',
    );
    expect(assoc?.to).toBe('fssync.lineage.Categories');
  });

  it('handles cycles without unbounded recursion and marks join projections unresolved', () => {
    const root = stageLineageProject();
    const snap = importCsnArtifact({
      projectRoot: root,
      projectId: 'lineage-1',
      artifactPath: 'model/lineage.csn.json',
      sourceSnapshotId: 'snap-1',
      nowIso: '2026-12-13T00:00:00.000Z',
    });

    expect(
      snap.diagnostics.some(
        (d) => d.code === 'csn-lineage-include-cycle' || d.code === 'csn-lineage-include-depth',
      ),
    ).toBe(true);

    const joinView = snap.definitions.find((d) => d.qualifiedName === 'UnsupportedJoinView');
    expect(joinView?.projectionSource).toBeUndefined();
  });

  it('never labels stale lineage as current', () => {
    const root = stageLineageProject();
    const snap = importCsnArtifact({
      projectRoot: root,
      projectId: 'lineage-1',
      artifactPath: 'model/lineage.csn.json',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'current-hash',
      inventory: {
        inventoryContentHash: 'stale-hash',
        files: new Set(['model/lineage.csn.json']),
      },
      nowIso: '2026-12-13T00:00:00.000Z',
    });
    expect(snap.freshness).toBe('stale');
    expect((snap.lineage ?? []).every((e) => e.freshness !== 'current')).toBe(true);
  });

  it('projects lineage into compact CSN projection', () => {
    const root = stageLineageProject();
    const snap = importCsnArtifact({
      projectRoot: root,
      projectId: 'lineage-1',
      artifactPath: 'model/lineage.csn.json',
      sourceSnapshotId: 'snap-1',
      nowIso: '2026-12-13T00:00:00.000Z',
    });
    const proj = projectCsnModel(snap);
    expect(proj.lineageCount).toBeGreaterThan(0);
    expect(proj.lineage.length).toBe(proj.lineageCount);
    const products = proj.definitions.find((d) => d.qualifiedName === 'fssync.lineage.Products');
    expect(products?.includes?.length).toBe(2);
    expect(products?.elementOrigins?.length).toBeGreaterThan(0);
    expect(products?.lineage?.some((e) => e.kind === 'includes-aspect')).toBe(true);
  });

  it('resolveCsnLineage is pure over definitions', () => {
    const result = resolveCsnLineage(
      [
        {
          id: 'csn:A',
          qualifiedName: 'A',
          kind: 'aspect',
          localName: 'A',
          elements: [
            {
              name: 'x',
              id: 'csn:A.elements.x',
              declaredType: 'cds.String',
              annotations: [],
            },
          ],
          operations: [],
          serviceExposedEntities: [],
          annotations: [],
        },
        {
          id: 'csn:B',
          qualifiedName: 'B',
          kind: 'entity',
          localName: 'B',
          includes: ['A'],
          elements: [
            {
              name: 'x',
              id: 'csn:B.elements.x',
              declaredType: 'cds.String',
              annotations: [],
            },
            {
              name: 'y',
              id: 'csn:B.elements.y',
              declaredType: 'cds.String',
              annotations: [],
            },
          ],
          operations: [],
          serviceExposedEntities: [],
          annotations: [],
        },
      ],
      { freshness: 'current', evidenceIds: ['ev:test'] },
    );
    expect(result.lineage.some((e) => e.kind === 'includes-aspect' && e.to === 'A')).toBe(true);
    const x = result.definitions
      .find((d) => d.qualifiedName === 'B')
      ?.elementOrigins?.find((o) => o.elementName === 'x');
    expect(x?.originKind).toBe('aspect-contributed');
    expect(x?.originQualifiedName).toBe('A');
  });
});
