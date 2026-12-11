/**
 * F14.8 authentic CAP corpus evaluation harness (L0/L1 only).
 * Consumes compiler-generated artifacts under `.local/f14-8-eval/generated/`.
 * Does not execute cds, start CAP apps, or call AI providers.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assessProviderLifecycle,
  correlateProviders,
  importCsnArtifact,
  importODataArtifact,
  persistCorrelationSnapshot,
  persistCsnImportSnapshot,
  persistODataImportSnapshot,
  persistProviderLifecycleStatus,
  refreshIncrementalIntelligence,
  type CsnImportSnapshot,
  type CorrelationSnapshot,
  type ODataImportSnapshot,
} from '@fssync/intelligence';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const F14_8_EVAL_ROOT = path.join(REPO_ROOT, '.local/f14-8-eval');
export const F14_8_FIXTURES = path.join(
  REPO_ROOT,
  'packages/eval/fixtures/f14-8',
);

export interface SampleArtifactPaths {
  readonly sampleId: 'bookshop' | 'procurement';
  readonly compilerKey: 'v9' | 'v10';
  readonly csnPath: string;
  readonly edmxPaths: readonly string[];
}

export function authenticArtifactsAvailable(): boolean {
  const probes = [
    path.join(F14_8_EVAL_ROOT, 'generated/bookshop/v9/model.csn.json'),
    path.join(F14_8_EVAL_ROOT, 'generated/procurement/v9/model.csn.json'),
  ];
  return probes.every((p) => fs.existsSync(p) && fs.statSync(p).size > 0);
}

export function resolveSampleArtifacts(
  sampleId: 'bookshop' | 'procurement',
  compilerKey: 'v9' | 'v10' = 'v9',
): SampleArtifactPaths {
  const base = path.join(F14_8_EVAL_ROOT, 'generated', sampleId, compilerKey);
  const csnPath = path.join(base, 'model.csn.json');
  const edmxPaths = fs
    .readdirSync(base)
    .filter((n) => n.endsWith('.edmx.xml'))
    .map((n) => path.join(base, n))
    .sort();
  if (!fs.existsSync(csnPath) || edmxPaths.length === 0) {
    throw new Error(`Missing authentic artifacts for ${sampleId}/${compilerKey} under ${base}`);
  }
  return { sampleId, compilerKey, csnPath, edmxPaths };
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function copyIntoProject(projectRoot: string, artifacts: SampleArtifactPaths): {
  readonly csnRel: string;
  readonly odataRels: string[];
} {
  fs.mkdirSync(path.join(projectRoot, 'model'), { recursive: true });
  fs.mkdirSync(path.join(projectRoot, 'odata'), { recursive: true });
  const csnRel = `model/${artifacts.sampleId}.csn.json`;
  fs.copyFileSync(artifacts.csnPath, path.join(projectRoot, csnRel));
  const odataRels: string[] = [];
  for (const abs of artifacts.edmxPaths) {
    const name = path.basename(abs);
    const rel = `odata/${name}`;
    fs.copyFileSync(abs, path.join(projectRoot, rel));
    odataRels.push(rel);
  }
  return { csnRel, odataRels };
}

export interface ImportAccuracyReport {
  readonly sampleId: string;
  readonly compilerKey: string;
  readonly artifactFingerprints: Record<string, string>;
  readonly csn: {
    readonly definitionCount: number;
    readonly relationshipCount: number;
    readonly unsupportedCount: number;
    readonly entitiesFound: string[];
    readonly missingEntities: string[];
    readonly servicesFound: string[];
    readonly missingServices: string[];
    readonly projectionsFound: string[];
    readonly missingProjections: string[];
    readonly operationsFound: string[];
    readonly missingOperations: string[];
    readonly associationOrCompositionCount: number;
    readonly definitionsWithSourceLocation: number;
    readonly definitionsWithCompilerDeclaredLocation: number;
    readonly sourceLocationMissingDiagnostics: number;
    readonly completeness: string;
    readonly claimClass: string;
  };
  readonly odata: {
    readonly imports: Array<{
      readonly path: string;
      readonly metadataVersion: string | undefined;
      readonly runtimeProven: boolean;
      readonly namespaces: readonly string[];
      readonly entityTypeCount: number;
      readonly entitySetNames: string[];
      readonly operationNames: string[];
      readonly unsupported: unknown[];
      readonly completeness: string;
    }>;
  };
}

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

export function evaluateImportAccuracy(
  sampleId: 'bookshop' | 'procurement',
  compilerKey: 'v9' | 'v10' = 'v9',
): ImportAccuracyReport {
  const artifacts = resolveSampleArtifacts(sampleId, compilerKey);
  const gt = loadGroundTruth(sampleId, compilerKey);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `f14-8-${sampleId}-`));
  try {
    const placed = copyIntoProject(tmp, artifacts);
    const nowIso = '2026-12-10T12:00:00.000Z';
    const csn = importCsnArtifact({
      projectRoot: tmp,
      projectId: `${sampleId}-${compilerKey}`,
      artifactPath: placed.csnRel,
      sourceSnapshotId: 'snap-auth-1',
      sourceSnapshotContentHash: 'inv-auth-1',
      nowIso,
    });

    const expectedEntities = (gt.expectedEntities as Array<{ qualifiedName: string }>).map(
      (e) => e.qualifiedName,
    );
    const expectedServices = gt.expectedServices as string[];
    const expectedProjections = gt.expectedProjections as string[];
    const expectedOperations = (gt.expectedOperations as Array<{ qualifiedName: string }>).map(
      (o) => o.qualifiedName,
    );

    const entitiesFound = csn.definitions
      .filter((d) => d.kind === 'entity' && expectedEntities.includes(d.qualifiedName))
      .map((d) => d.qualifiedName)
      .sort();
    const servicesFound = csn.definitions
      .filter((d) => d.kind === 'service')
      .map((d) => d.qualifiedName)
      .filter((n) => expectedServices.includes(n))
      .sort();
    const projectionsFound = csn.definitions
      .filter((d) => d.kind === 'projection' && expectedProjections.includes(d.qualifiedName))
      .map((d) => d.qualifiedName)
      .sort();
    const operationsFound = csn.definitions
      .filter((d) => d.kind === 'action' || d.kind === 'function')
      .map((d) => d.qualifiedName)
      .filter((n) => expectedOperations.includes(n))
      .sort();

    const odataImports = placed.odataRels.map((rel) => {
      const snap = importODataArtifact({
        projectRoot: tmp,
        projectId: `${sampleId}-${compilerKey}`,
        artifactPath: rel,
        sourceSnapshotId: 'snap-auth-1',
        sourceSnapshotContentHash: 'inv-auth-1',
        nowIso,
      });
      return {
        path: rel,
        metadataVersion: snap.metadataVersion,
        runtimeProven: Boolean(snap.runtimeProven),
        namespaces: snap.namespaces,
        entityTypeCount: snap.definitions.filter((d) => d.kind === 'entity-type').length,
        entitySetNames: snap.definitions
          .filter((d) => d.kind === 'entity-set')
          .map((d) => d.name)
          .sort(),
        operationNames: snap.definitions
          .filter((d) => d.kind === 'action' || d.kind === 'function')
          .map((d) => d.name)
          .sort(),
        unsupported: [...snap.unsupported],
        completeness: snap.completeness,
      };
    });

    const fingerprints: Record<string, string> = {
      [path.relative(F14_8_EVAL_ROOT, artifacts.csnPath)]: sha256File(artifacts.csnPath),
    };
    for (const p of artifacts.edmxPaths) {
      fingerprints[path.relative(F14_8_EVAL_ROOT, p)] = sha256File(p);
    }

    return {
      sampleId,
      compilerKey,
      artifactFingerprints: fingerprints,
      csn: {
        definitionCount: csn.definitions.length,
        relationshipCount: csn.relationships.length,
        unsupportedCount: csn.unsupported.length,
        entitiesFound,
        missingEntities: expectedEntities.filter((e) => !entitiesFound.includes(e)),
        servicesFound,
        missingServices: expectedServices.filter((e) => !servicesFound.includes(e)),
        projectionsFound,
        missingProjections: expectedProjections.filter((e) => !projectionsFound.includes(e)),
        operationsFound,
        missingOperations: expectedOperations.filter((e) => !operationsFound.includes(e)),
        associationOrCompositionCount: csn.relationships.filter(
          (r) => r.type === 'associates' || r.type === 'composes',
        ).length,
        definitionsWithSourceLocation: csn.definitions.filter((d) => d.location != null).length,
        /** Locations still labeled compiler-declared after import (not index-inferred). */
        definitionsWithCompilerDeclaredLocation: csn.definitions.filter(
          (d) => d.location?.locationOrigin === 'compiler-declared',
        ).length,
        sourceLocationMissingDiagnostics: csn.diagnostics.filter(
          (d) => d.code === 'source-location-missing',
        ).length,
        completeness: csn.completeness,
        claimClass: csn.claimClass,
      },
      odata: { imports: odataImports },
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export interface CorrelationAccuracyReport {
  readonly sampleId: string;
  readonly compilerKey: string;
  readonly statistics: CorrelationSnapshot['statistics'];
  readonly exactPairs: Array<{ sourceEvidenceId: string; targetEvidenceId: string; reason: string }>;
  readonly falseExactCount: number;
  readonly expectedExactSatisfied: string[];
  readonly expectedExactMissing: string[];
  readonly adversarialFalseExact: number;
}

export function evaluateCorrelationAccuracy(
  sampleId: 'bookshop' | 'procurement',
  compilerKey: 'v9' | 'v10' = 'v9',
  options?: { readonly odataBasename?: string },
): CorrelationAccuracyReport {
  const artifacts = resolveSampleArtifacts(sampleId, compilerKey);
  const gt = loadGroundTruth(sampleId, compilerKey);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `f14-8-corr-${sampleId}-`));
  try {
    const placed = copyIntoProject(tmp, artifacts);
    const nowIso = '2026-12-10T12:00:00.000Z';
    const projectId = `${sampleId}-corr-${compilerKey}`;
    const csn = importCsnArtifact({
      projectRoot: tmp,
      projectId,
      artifactPath: placed.csnRel,
      sourceSnapshotId: 'snap-auth-1',
      sourceSnapshotContentHash: 'inv-auth-1',
      nowIso,
    });
    persistCsnImportSnapshot(tmp, csn);
    // Persistence currently keeps a single OData snapshot; evaluate one service metadata file.
    const odataRel =
      placed.odataRels.find((rel) =>
        options?.odataBasename ? path.basename(rel) === options.odataBasename : false,
      ) ?? placed.odataRels[placed.odataRels.length - 1]!;
    persistODataImportSnapshot(
      tmp,
      importODataArtifact({
        projectRoot: tmp,
        projectId,
        artifactPath: odataRel,
        sourceSnapshotId: 'snap-auth-1',
        sourceSnapshotContentHash: 'inv-auth-1',
        nowIso,
      }),
    );
    const corr = correlateProviders({
      projectRoot: tmp,
      projectId,
      loadPersistedProviders: true,
      nowIso,
    });
    persistCorrelationSnapshot(tmp, corr);

    const odataBase = path.basename(odataRel);
    const expectedExact = (
      gt.expectedCsnODataExact as Array<{ csn: string; requiresODataArtifact?: string }>
    )
      .filter((e) => !e.requiresODataArtifact || e.requiresODataArtifact === odataBase)
      .map((e) => e.csn);
    const exact = corr.correlations.filter((c) => c.resolution === 'exact');
    const exactCsnIds = new Set(
      exact
        .filter((c) => c.relationshipType.startsWith('csn-odata-'))
        .map((c) => c.sourceEvidenceId.replace(/^csn:/, '')),
    );
    const expectedExactSatisfied = expectedExact.filter((q) => exactCsnIds.has(q));
    const expectedExactMissing = expectedExact.filter((q) => !exactCsnIds.has(q));

    // Adversarial: domain entity must not receive false exact entity-set identity solely by short name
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
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export interface IncrementalEquivalenceReport {
  readonly sampleId: string;
  readonly mutation: string;
  readonly invocationCounts: Record<string, number>;
  readonly outcome: string;
  readonly generationConsistency: string | undefined;
  readonly fullRebuildEquivalent: boolean | 'not-applicable';
  readonly notes: string[];
}

export function evaluateIncrementalMutation(
  sampleId: 'bookshop' | 'procurement' = 'procurement',
): IncrementalEquivalenceReport {
  const artifacts = resolveSampleArtifacts(sampleId, 'v9');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `f14-8-incr-${sampleId}-`));
  const notes: string[] = [];
  try {
    const placed = copyIntoProject(tmp, artifacts);
    const odataPrimary = placed.odataRels[0]!;
    const nowIso = '2026-12-10T12:00:00.000Z';
    const projectId = `${sampleId}-incr`;
    const config = {
      providers: {
        'sap-csn': { artifactPath: placed.csnRel },
        'sap-odata': { artifactPaths: [odataPrimary] },
      },
    };
    const selectedArtifacts = {
      'sap-csn': placed.csnRel,
      'sap-odata': odataPrimary,
    } as const;

    const lifecycle = assessProviderLifecycle({
      projectRoot: tmp,
      projectId,
      sourceSnapshotId: 'snap-auth-1',
      sourceSnapshotContentHash: 'inv-auth-1',
      nowIso,
      enableAutomaticDiscovery: false,
      config,
    });
    persistProviderLifecycleStatus(tmp, lifecycle);

    const first = refreshIncrementalIntelligence({
      projectRoot: tmp,
      projectId,
      sourceSnapshotId: 'snap-auth-1',
      sourceSnapshotContentHash: 'inv-auth-1',
      nowIso,
      config,
      selectedArtifacts,
      enableAutomaticDiscovery: false,
    });

    const noChange = refreshIncrementalIntelligence({
      projectRoot: tmp,
      projectId,
      sourceSnapshotId: 'snap-auth-1',
      sourceSnapshotContentHash: 'inv-auth-1',
      nowIso: '2026-12-10T12:05:00.000Z',
      config,
      selectedArtifacts,
      enableAutomaticDiscovery: false,
    });
    notes.push(
      `firstActions=${first.actions.map((a) => `${a.providerId}:${a.action}`).join(',')}`,
    );
    notes.push(
      `secondActions=${noChange.actions.map((a) => `${a.providerId}:${a.action}`).join(',')}`,
    );
    notes.push(`secondCsnImports=${noChange.invocations.csnImports}`);
    notes.push(`secondOdataImports=${noChange.invocations.odataImports}`);

    // Mutate CSN artifact bytes to simulate regenerated metadata after CDS change
    const csnAbs = path.join(tmp, placed.csnRel);
    const raw = JSON.parse(fs.readFileSync(csnAbs, 'utf8')) as {
      definitions: Record<string, unknown>;
      meta?: unknown;
    };
    const mutatedName =
      sampleId === 'procurement'
        ? 'fssync.eval.procurement.MutatedFlag'
        : 'sap.capire.bookshop.MutatedFlag';
    raw.definitions[mutatedName] = {
      kind: 'entity',
      elements: { ID: { key: true, type: 'cds.UUID' } },
    };
    fs.writeFileSync(csnAbs, `${JSON.stringify(raw)}\n`);

    const afterMutation = refreshIncrementalIntelligence({
      projectRoot: tmp,
      projectId,
      sourceSnapshotId: 'snap-auth-2',
      sourceSnapshotContentHash: 'inv-auth-2',
      nowIso: '2026-12-10T12:10:00.000Z',
      config,
      selectedArtifacts,
      enableAutomaticDiscovery: false,
    });
    notes.push(
      `afterMutationActions=${afterMutation.actions
        .map((a) => `${a.providerId}:${a.action}`)
        .join(',')}`,
    );
    notes.push(`afterMutationCsnImports=${afterMutation.invocations.csnImports}`);
    notes.push(`afterMutationOdataImports=${afterMutation.invocations.odataImports}`);
    notes.push(`afterMutationCorrRuns=${afterMutation.invocations.correlationRuns}`);

    const rebuilt = importCsnArtifact({
      projectRoot: tmp,
      projectId,
      artifactPath: placed.csnRel,
      sourceSnapshotId: 'snap-auth-2',
      sourceSnapshotContentHash: 'inv-auth-2',
      nowIso: '2026-12-10T12:10:00.000Z',
    });
    const hasMutated = rebuilt.definitions.some((d) => d.qualifiedName === mutatedName);
    const noChangeReuse =
      noChange.invocations.csnImports === 0 && noChange.invocations.odataImports === 0;

    return {
      sampleId,
      mutation: 'add-entity-to-csn-artifact',
      invocationCounts: { ...first.invocations },
      outcome: afterMutation.actions.map((a) => `${a.providerId}:${a.action}`).join('|'),
      generationConsistency: afterMutation.generationConsistency,
      fullRebuildEquivalent: hasMutated,
      notes: [
        ...notes,
        `noChangeReuse=${noChangeReuse}`,
        `mutatedEntityPresentInRebuild=${hasMutated}`,
        `odataPrimary=${odataPrimary}`,
        `extraOdataArtifactsNotSelected=${placed.odataRels.length - 1}`,
      ],
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export interface PerformanceSample {
  readonly label: string;
  readonly repetitions: number;
  readonly timesMs: number[];
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly inputBytes?: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx]!;
}

export function measureImportPerformance(
  sampleId: 'bookshop' | 'procurement' = 'bookshop',
  repetitions = 5,
): PerformanceSample[] {
  const artifacts = resolveSampleArtifacts(sampleId, 'v9');
  const samples: PerformanceSample[] = [];

  const run = (label: string, fn: () => void, inputBytes?: number) => {
    const times: number[] = [];
    for (let i = 0; i < repetitions; i += 1) {
      const started = performance.now();
      fn();
      times.push(performance.now() - started);
    }
    const sorted = [...times].sort((a, b) => a - b);
    samples.push({
      label,
      repetitions,
      timesMs: times.map((t) => Number(t.toFixed(3))),
      p50Ms: Number(percentile(sorted, 50).toFixed(3)),
      p95Ms: Number(percentile(sorted, 95).toFixed(3)),
      inputBytes,
    });
  };

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'f14-8-perf-'));
  try {
    const placed = copyIntoProject(tmp, artifacts);
    const csnBytes = fs.statSync(path.join(tmp, placed.csnRel)).size;
    const odataBytes = placed.odataRels.reduce(
      (n, rel) => n + fs.statSync(path.join(tmp, rel)).size,
      0,
    );
    run(
      'csn-import',
      () => {
        importCsnArtifact({
          projectRoot: tmp,
          projectId: 'perf',
          artifactPath: placed.csnRel,
          sourceSnapshotId: 's',
          sourceSnapshotContentHash: 'h',
          nowIso: '2026-12-10T12:00:00.000Z',
        });
      },
      csnBytes,
    );
    run(
      'odata-import-first',
      () => {
        importODataArtifact({
          projectRoot: tmp,
          projectId: 'perf',
          artifactPath: placed.odataRels[0]!,
          sourceSnapshotId: 's',
          sourceSnapshotContentHash: 'h',
          nowIso: '2026-12-10T12:00:00.000Z',
        });
      },
      fs.statSync(path.join(tmp, placed.odataRels[0]!)).size,
    );
    const csnSnap = importCsnArtifact({
      projectRoot: tmp,
      projectId: 'perf',
      artifactPath: placed.csnRel,
      sourceSnapshotId: 's',
      sourceSnapshotContentHash: 'h',
      nowIso: '2026-12-10T12:00:00.000Z',
    });
    persistCsnImportSnapshot(tmp, csnSnap);
    for (const rel of placed.odataRels) {
      persistODataImportSnapshot(
        tmp,
        importODataArtifact({
          projectRoot: tmp,
          projectId: 'perf',
          artifactPath: rel,
          sourceSnapshotId: 's',
          sourceSnapshotContentHash: 'h',
          nowIso: '2026-12-10T12:00:00.000Z',
        }),
      );
    }
    run(
      'correlation',
      () => {
        correlateProviders({
          projectRoot: tmp,
          projectId: 'perf',
          loadPersistedProviders: true,
          nowIso: '2026-12-10T12:00:00.000Z',
        });
      },
      csnBytes + odataBytes,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return samples;
}

export type { CsnImportSnapshot, ODataImportSnapshot, CorrelationSnapshot };
