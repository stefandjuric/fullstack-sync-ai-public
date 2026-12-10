/**
 * F15.1 multi-artifact / multi-service OData evaluation over the F14.8 authentic corpus.
 * Evaluation-only — does not execute cds or call AI providers.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  correlateProviders,
  importCsnArtifact,
  importODataArtifacts,
  loadODataArtifactInventory,
  persistCsnImportSnapshot,
  persistCorrelationSnapshot,
  refreshIncrementalIntelligence,
  type CorrelationSnapshot,
} from '@fssync/intelligence';
import {
  authenticArtifactsAvailable,
  F14_8_FIXTURES,
  resolveSampleArtifacts,
  type CorrelationAccuracyReport,
} from './f14-8-authentic-eval.js';

export { authenticArtifactsAvailable };

function loadGroundTruth(sampleId: string, compilerKey: string): Record<string, unknown> {
  const primary = path.join(
    F14_8_FIXTURES,
    'ground-truth',
    `${sampleId}-${compilerKey}.json`,
  );
  const fallback = path.join(F14_8_FIXTURES, 'ground-truth', `${sampleId}-v9.json`);
  const file = fs.existsSync(primary) ? primary : fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
}

export interface MultiServiceInventoryReport {
  readonly sampleId: string;
  readonly compilerKey: string;
  readonly artifactCount: number;
  readonly artifactPaths: readonly string[];
  readonly inventoryCacheKey: string | undefined;
  readonly aggregateCompleteness: string | undefined;
  readonly definitionCounts: readonly number[];
  readonly duplicateShortNames: readonly string[];
  readonly namespaces: readonly string[];
}

export function evaluateMultiServiceInventory(
  sampleId: 'bookshop' | 'procurement' = 'procurement',
  compilerKey: 'v9' | 'v10' = 'v9',
): MultiServiceInventoryReport {
  const artifacts = resolveSampleArtifacts(sampleId, compilerKey);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `f15-1-inv-${sampleId}-`));
  try {
    fs.mkdirSync(path.join(tmp, 'model'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'odata'), { recursive: true });
    const csnRel = `model/${sampleId}.csn.json`;
    fs.copyFileSync(artifacts.csnPath, path.join(tmp, csnRel));
    const odataRels = artifacts.edmxPaths.map((abs) => {
      const rel = `odata/${path.basename(abs)}`;
      fs.copyFileSync(abs, path.join(tmp, rel));
      return rel;
    });
    const nowIso = '2026-12-10T16:30:00.000Z';
    const projectId = `${sampleId}-multi-${compilerKey}`;
    persistCsnImportSnapshot(
      tmp,
      importCsnArtifact({
        projectRoot: tmp,
        projectId,
        artifactPath: csnRel,
        sourceSnapshotId: 'snap-multi-1',
        sourceSnapshotContentHash: 'inv-multi-1',
        nowIso,
      }),
    );
    const imported = importODataArtifacts({
      projectRoot: tmp,
      projectId,
      artifactPaths: odataRels,
      sourceSnapshotId: 'snap-multi-1',
      sourceSnapshotContentHash: 'inv-multi-1',
      nowIso,
    });
    const loaded = loadODataArtifactInventory(tmp, { expectedProjectId: projectId });
    const shortNameCounts = new Map<string, number>();
    for (const snap of loaded.snapshots) {
      for (const d of snap.definitions.filter((x) => x.kind === 'entity-type')) {
        shortNameCounts.set(d.name, (shortNameCounts.get(d.name) ?? 0) + 1);
      }
    }
    const duplicateShortNames = [...shortNameCounts.entries()]
      .filter(([, n]) => n > 1)
      .map(([name]) => name)
      .sort();
    const namespaces = [...new Set(loaded.snapshots.flatMap((s) => [...s.namespaces]))].sort();
    return {
      sampleId,
      compilerKey,
      artifactCount: loaded.snapshots.length,
      artifactPaths: imported.inventory.entries.map((e) => e.relativePath),
      inventoryCacheKey: loaded.inventory?.inventoryCacheKey,
      aggregateCompleteness: loaded.inventory?.aggregateCompleteness,
      definitionCounts: loaded.snapshots.map((s) => s.definitions.length),
      duplicateShortNames,
      namespaces,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export function evaluateMultiServiceCorrelation(
  sampleId: 'bookshop' | 'procurement' = 'procurement',
  compilerKey: 'v9' | 'v10' = 'v9',
): CorrelationAccuracyReport & {
  readonly multiArtifact: true;
  readonly odataArtifactCount: number;
  readonly exactTargetsWithProvenance: number;
} {
  const artifacts = resolveSampleArtifacts(sampleId, compilerKey);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `f15-1-corr-${sampleId}-`));
  try {
    fs.mkdirSync(path.join(tmp, 'model'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'odata'), { recursive: true });
    const csnRel = `model/${sampleId}.csn.json`;
    fs.copyFileSync(artifacts.csnPath, path.join(tmp, csnRel));
    const odataRels = artifacts.edmxPaths.map((abs) => {
      const rel = `odata/${path.basename(abs)}`;
      fs.copyFileSync(abs, path.join(tmp, rel));
      return rel;
    });
    const nowIso = '2026-12-10T16:30:00.000Z';
    const projectId = `${sampleId}-multi-corr-${compilerKey}`;
    persistCsnImportSnapshot(
      tmp,
      importCsnArtifact({
        projectRoot: tmp,
        projectId,
        artifactPath: csnRel,
        sourceSnapshotId: 'snap-multi-1',
        sourceSnapshotContentHash: 'inv-multi-1',
        nowIso,
      }),
    );
    importODataArtifacts({
      projectRoot: tmp,
      projectId,
      artifactPaths: odataRels,
      sourceSnapshotId: 'snap-multi-1',
      sourceSnapshotContentHash: 'inv-multi-1',
      nowIso,
    });
    const corr = correlateProviders({
      projectRoot: tmp,
      projectId,
      loadPersistedProviders: true,
      nowIso,
    });
    persistCorrelationSnapshot(tmp, corr);

    const gt = loadGroundTruth(sampleId, compilerKey);
    const expectedExact = (
      gt.expectedCsnODataExact as Array<{ csn: string }>
    ).map((e) => e.csn);
    const exact = corr.correlations.filter((c) => c.resolution === 'exact');
    const exactCsnIds = new Set(
      exact
        .filter((c) => c.relationshipType.startsWith('csn-odata-'))
        .map((c) => c.sourceEvidenceId.replace(/^csn:/, '')),
    );
    const expectedExactSatisfied = expectedExact.filter((q) => exactCsnIds.has(q));
    const expectedExactMissing = expectedExact.filter((q) => !exactCsnIds.has(q));
    const exactTargetsWithProvenance = exact.filter((c) =>
      c.targetEvidenceId.includes('#'),
    ).length;
    const adversarialFalseExact = exact.filter((c) => {
      const src = c.sourceEvidenceId.replace(/^csn:/, '');
      return (
        (src === 'sap.capire.bookshop.Books' || src === 'fssync.eval.procurement.Suppliers') &&
        c.relationshipType === 'csn-odata-entity-set' &&
        (c.matchMechanism === 'name-hint' || c.reason.includes('short-name'))
      );
    }).length;

    return {
      sampleId,
      compilerKey,
      statistics: corr.statistics,
      exactPairs: exact.map((c) => ({
        sourceEvidenceId: c.sourceEvidenceId,
        targetEvidenceId: c.targetEvidenceId,
        reason: c.reason,
      })),
      falseExactCount: adversarialFalseExact,
      expectedExactSatisfied,
      expectedExactMissing,
      adversarialFalseExact,
      multiArtifact: true,
      odataArtifactCount: odataRels.length,
      exactTargetsWithProvenance,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export interface MultiServiceIncrementalReport {
  readonly sampleId: string;
  readonly selectedArtifactCount: number;
  readonly firstOdataImports: number;
  readonly noChangeOdataImports: number;
  readonly selectiveOdataImports: number;
  readonly correlationRunsAfterSelective: number;
  readonly remainingArtifactCount: number;
  readonly fullRebuildEquivalent: boolean;
  readonly notes: readonly string[];
}

export function evaluateMultiServiceSelectiveRefresh(
  sampleId: 'bookshop' | 'procurement' = 'procurement',
): MultiServiceIncrementalReport {
  const artifacts = resolveSampleArtifacts(sampleId, 'v9');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `f15-1-incr-${sampleId}-`));
  const notes: string[] = [];
  try {
    fs.mkdirSync(path.join(tmp, 'model'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'odata'), { recursive: true });
    const csnRel = `model/${sampleId}.csn.json`;
    fs.copyFileSync(artifacts.csnPath, path.join(tmp, csnRel));
    const odataRels = artifacts.edmxPaths.map((abs) => {
      const rel = `odata/${path.basename(abs)}`;
      fs.copyFileSync(abs, path.join(tmp, rel));
      return rel;
    });
    const nowIso = '2026-12-10T16:30:00.000Z';
    const projectId = `${sampleId}-multi-incr`;
    const config = {
      providers: {
        'sap-csn': { artifactPath: csnRel },
        'sap-odata': { artifactPaths: odataRels },
      },
    };
    const selectedArtifacts = {
      'sap-csn': csnRel,
      'sap-odata': odataRels,
    };

    const first = refreshIncrementalIntelligence({
      projectRoot: tmp,
      projectId,
      sourceSnapshotId: 'snap-multi-1',
      sourceSnapshotContentHash: 'inv-multi-1',
      nowIso,
      config,
      selectedArtifacts,
      enableAutomaticDiscovery: false,
    });
    notes.push(`firstOdataImports=${first.invocations.odataImports}`);

    const noChange = refreshIncrementalIntelligence({
      projectRoot: tmp,
      projectId,
      sourceSnapshotId: 'snap-multi-1',
      sourceSnapshotContentHash: 'inv-multi-1',
      nowIso: '2026-12-10T16:35:00.000Z',
      config,
      selectedArtifacts,
      enableAutomaticDiscovery: false,
    });
    notes.push(`noChangeOdataImports=${noChange.invocations.odataImports}`);

    const target = odataRels[0]!;
    const abs = path.join(tmp, target);
    const xml = fs.readFileSync(abs, 'utf8');
    fs.writeFileSync(abs, xml.replace('</Schema>', '<!-- f15-1-marker --></Schema>'));

    const selective = refreshIncrementalIntelligence({
      projectRoot: tmp,
      projectId,
      sourceSnapshotId: 'snap-multi-2',
      sourceSnapshotContentHash: 'inv-multi-1',
      nowIso: '2026-12-10T16:40:00.000Z',
      config,
      selectedArtifacts,
      enableAutomaticDiscovery: false,
    });
    notes.push(`selectiveOdataImports=${selective.invocations.odataImports}`);
    notes.push(`selectiveCorrRuns=${selective.invocations.correlationRuns}`);

    const after = loadODataArtifactInventory(tmp, { expectedProjectId: projectId });
    const full = importODataArtifacts({
      projectRoot: tmp,
      projectId: `${projectId}-rebuild`,
      artifactPaths: odataRels,
      sourceSnapshotId: 'snap-multi-2',
      sourceSnapshotContentHash: 'inv-multi-1',
      nowIso: '2026-12-10T16:40:00.000Z',
    });
    const rebuiltPaths = new Set(full.imported.map((s) => s.artifactHashes[0]?.path));
    const currentPaths = new Set(
      after.inventory?.entries.filter((e) => e.state === 'current').map((e) => e.relativePath) ??
        [],
    );
    const fullRebuildEquivalent =
      after.snapshots.length === odataRels.length &&
      [...currentPaths].every((p) => rebuiltPaths.has(p) || odataRels.includes(p));

    return {
      sampleId,
      selectedArtifactCount: odataRels.length,
      firstOdataImports: first.invocations.odataImports,
      noChangeOdataImports: noChange.invocations.odataImports,
      selectiveOdataImports: selective.invocations.odataImports,
      correlationRunsAfterSelective: selective.invocations.correlationRuns,
      remainingArtifactCount: after.snapshots.length,
      fullRebuildEquivalent,
      notes,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export type { CorrelationSnapshot };
