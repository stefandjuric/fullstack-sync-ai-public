import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  authenticArtifactsAvailable,
  evaluateCorrelationAccuracy,
  evaluateImportAccuracy,
  evaluateIncrementalMutation,
  F14_8_FIXTURES,
  measureImportPerformance,
  resolveSampleArtifacts,
} from './f14-8-authentic-eval.js';

const hasArtifacts = authenticArtifactsAvailable();

describe('F14.8 authentic corpus provisioning fixtures', () => {
  it('ships independently authored procurement CDS and frozen ground truth', () => {
    expect(
      fs.existsSync(path.join(F14_8_FIXTURES, 'samples/procurement/db/schema.cds')),
    ).toBe(true);
    expect(fs.existsSync(path.join(F14_8_FIXTURES, 'ground-truth/bookshop-v9.json'))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(F14_8_FIXTURES, 'ground-truth/procurement-v9.json'))).toBe(
      true,
    );
    const tasks = JSON.parse(
      fs.readFileSync(path.join(F14_8_FIXTURES, 'ground-truth/tasks.json'), 'utf8'),
    ) as { taskCount: number; tasks: unknown[] };
    expect(tasks.taskCount).toBe(32);
    expect(tasks.tasks).toHaveLength(32);
  });
});

describe.skipIf(!hasArtifacts)('F14.8 authentic compiler artifact evaluation', () => {
  it('imports authentic bookshop CSN/EDMX against independent ground truth', () => {
    const report = evaluateImportAccuracy('bookshop', 'v9');
    expect(report.csn.missingEntities).toEqual([]);
    expect(report.csn.missingServices).toEqual([]);
    expect(report.csn.missingProjections).toEqual([]);
    expect(report.csn.missingOperations).toEqual([]);
    expect(report.csn.associationOrCompositionCount).toBeGreaterThan(0);
    expect(report.csn.claimClass).toBe('imported-tool-claim');
    // Default cds compile omits $location. F15.3.1 may attach index-backed
    // locations; compiler-declared origin count on the default artifact stays 0.
    expect(report.csn.definitionsWithCompilerDeclaredLocation).toBe(0);
    expect(report.odata.imports.length).toBeGreaterThanOrEqual(1);
    for (const imp of report.odata.imports) {
      expect(imp.runtimeProven).toBe(false);
      expect(imp.metadataVersion).toBe('4.0');
      expect(imp.namespaces.length).toBeGreaterThan(0);
    }
  });

  it('imports authentic procurement CSN/EDMX against independent ground truth', () => {
    const report = evaluateImportAccuracy('procurement', 'v9');
    expect(report.csn.missingEntities).toEqual([]);
    expect(report.csn.missingServices).toEqual([]);
    expect(report.csn.missingOperations).toEqual([]);
    expect(report.odata.imports.every((i) => i.runtimeProven === false)).toBe(true);
  });

  it('correlates authentic CSN↔OData with zero adversarial false exact short-name hits', () => {
    const bookshop = evaluateCorrelationAccuracy('bookshop', 'v9', {
      odataBasename: 'CatalogService.edmx.xml',
    });
    const procurementCatalog = evaluateCorrelationAccuracy('procurement', 'v9', {
      odataBasename: 'ProcurementCatalogService.edmx.xml',
    });
    const procurementAdmin = evaluateCorrelationAccuracy('procurement', 'v9', {
      odataBasename: 'ProcurementAdminService.edmx.xml',
    });
    expect(bookshop.expectedExactMissing).toEqual([]);
    expect(procurementCatalog.expectedExactSatisfied).toContain(
      'ProcurementCatalogService.Suppliers',
    );
    expect(procurementAdmin.expectedExactSatisfied).toContain(
      'ProcurementAdminService.Contracts',
    );
    expect(bookshop.adversarialFalseExact).toBe(0);
    expect(procurementCatalog.adversarialFalseExact).toBe(0);
    expect(bookshop.falseExactCount).toBe(0);
    expect(bookshop.statistics.exact).toBeGreaterThan(0);
  });

  it('verifies incremental refresh reuse and mutation reimport on authentic artifacts', () => {
    const report = evaluateIncrementalMutation('procurement');
    expect(report.notes.some((n) => n.includes('noChangeReuse=true'))).toBe(true);
    expect(report.fullRebuildEquivalent).toBe(true);
    expect(report.notes.some((n) => n.includes('afterMutationCsnImports=1'))).toBe(true);
  });

  it('records reproducible authentic import/correlation timings', () => {
    const samples = measureImportPerformance('bookshop', 3);
    expect(samples.map((s) => s.label).sort()).toEqual([
      'correlation',
      'csn-import',
      'odata-import-first',
    ]);
    for (const sample of samples) {
      expect(sample.p50Ms).toBeGreaterThan(0);
      expect(sample.timesMs).toHaveLength(3);
    }
  });

  it('resolves both compiler pins when provisioned', () => {
    const v9 = resolveSampleArtifacts('bookshop', 'v9');
    const v10 = resolveSampleArtifacts('bookshop', 'v10');
    expect(fs.existsSync(v9.csnPath)).toBe(true);
    expect(fs.existsSync(v10.csnPath)).toBe(true);
    expect(v9.edmxPaths.length).toBeGreaterThan(0);
    expect(v10.edmxPaths.length).toBeGreaterThan(0);
  });
});
