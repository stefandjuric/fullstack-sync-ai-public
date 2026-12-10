import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { F14_8_FIXTURES } from './f14-8-authentic-eval.js';
import {
  authenticArtifactsAvailable,
  evaluateMultiServiceCorrelation,
  evaluateMultiServiceInventory,
  evaluateMultiServiceSelectiveRefresh,
} from './f15-1-multi-service-eval.js';

const hasArtifacts = authenticArtifactsAvailable();

describe('F15.1 multi-service ground truth fixtures', () => {
  it('preserves F14.8 32-task corpus and adds multi-service tasks', () => {
    const base = JSON.parse(
      fs.readFileSync(path.join(F14_8_FIXTURES, 'ground-truth/tasks.json'), 'utf8'),
    ) as { taskCount: number };
    expect(base.taskCount).toBe(32);
    const multi = JSON.parse(
      fs.readFileSync(
        path.join(F14_8_FIXTURES, 'ground-truth/f15-1-multi-service-tasks.json'),
        'utf8',
      ),
    ) as { taskCount: number; preservedF14_8TaskCount: number; tasks: unknown[] };
    expect(multi.preservedF14_8TaskCount).toBe(32);
    expect(multi.taskCount).toBe(8);
    expect(multi.tasks).toHaveLength(8);
  });
});

describe.skipIf(!hasArtifacts)('F15.1 authentic multi-service evaluation', () => {
  it('imports multiple authentic EDMX artifacts into one inventory', () => {
    const procurement = evaluateMultiServiceInventory('procurement', 'v9');
    expect(procurement.artifactCount).toBeGreaterThanOrEqual(2);
    expect(['complete', 'partial']).toContain(procurement.aggregateCompleteness);
    expect(procurement.duplicateShortNames).toContain('Suppliers');
    expect(procurement.namespaces.some((n) => n.includes('Catalog'))).toBe(true);
    expect(procurement.namespaces.some((n) => n.includes('Admin'))).toBe(true);

    const bookshop = evaluateMultiServiceInventory('bookshop', 'v9');
    expect(bookshop.artifactCount).toBeGreaterThanOrEqual(2);
    expect(bookshop.duplicateShortNames).toContain('Books');
  });

  it('correlates across multi-service artifacts with zero false exact short-name hits', () => {
    const report = evaluateMultiServiceCorrelation('procurement', 'v9');
    expect(report.multiArtifact).toBe(true);
    expect(report.odataArtifactCount).toBeGreaterThanOrEqual(2);
    expect(report.expectedExactMissing).toEqual([]);
    expect(report.expectedExactSatisfied).toContain('ProcurementCatalogService.Suppliers');
    expect(report.expectedExactSatisfied).toContain('ProcurementAdminService.Contracts');
    expect(report.adversarialFalseExact).toBe(0);
    expect(report.falseExactCount).toBe(0);
    expect(report.exactTargetsWithProvenance).toBeGreaterThan(0);
  });

  it('selectively refreshes one changed OData artifact and reuses others', () => {
    const report = evaluateMultiServiceSelectiveRefresh('procurement');
    expect(report.selectedArtifactCount).toBeGreaterThanOrEqual(2);
    expect(report.firstOdataImports).toBe(report.selectedArtifactCount);
    expect(report.noChangeOdataImports).toBe(0);
    expect(report.selectiveOdataImports).toBe(1);
    expect(report.remainingArtifactCount).toBe(report.selectedArtifactCount);
    expect(report.fullRebuildEquivalent).toBe(true);
    expect(report.correlationRunsAfterSelective).toBeGreaterThanOrEqual(1);
  });
});
