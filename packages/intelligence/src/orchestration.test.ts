import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EXECUTABLE_PASSIVE_PROVIDERS,
  PROVIDER_ORCHESTRATION_DEPENDENCIES,
  correlateProviders,
  formatIncrementalRefreshReport,
  importCsnArtifact,
  importODataArtifact,
  importSarifArtifact,
  loadCsnImportSnapshot,
  loadCorrelationSnapshot,
  loadODataArtifactInventory,
  loadODataImportSnapshot,
  loadSarifImportSnapshot,
  persistCsnImportSnapshot,
  persistCorrelationSnapshot,
  persistODataImportSnapshot,
  persistSarifImportSnapshot,
  projectIncrementalRefresh,
  refreshIncrementalIntelligenceDeterministic,
  validateIncrementalRefreshResult,
  type IncrementalRefreshRequest,
} from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureRoot = path.resolve(here, '../fixtures/lifecycle-discovery');
const odataFixture = path.resolve(here, '../fixtures/odata/bookshop.edmx.xml');
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tmpProject(seed = true): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-orch-'));
  tempDirs.push(root);
  if (seed) copyDir(fixtureRoot, root);
  return root;
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}

const NOW = '2026-12-10T15:00:00.000Z';

function baseRequest(
  root: string,
  overrides: Partial<IncrementalRefreshRequest> = {},
): IncrementalRefreshRequest & { nowIso: string } {
  return {
    projectRoot: root,
    projectId: 'orch-1',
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

function seedMinimalProject(root: string): void {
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

describe('F14.6 provider dependency model', () => {
  it('distinguishes required and optional orchestration dependencies', () => {
    expect(EXECUTABLE_PASSIVE_PROVIDERS).toEqual(['sarif', 'sap-csn', 'sap-odata']);
    const corr = PROVIDER_ORCHESTRATION_DEPENDENCIES.filter(
      (e) => e.from === 'cross-provider-correlation',
    );
    expect(corr.some((e) => e.to === 'sap-csn' && e.requirement === 'required')).toBe(true);
    expect(corr.some((e) => e.to === 'sarif' && e.requirement === 'optional')).toBe(true);
    expect(corr.some((e) => e.to === 'sap-odata' && e.requirement === 'optional')).toBe(true);
  });
});

describe('F14.6 explicit refresh and NO_CHANGE', () => {
  it('A1/A2 — dryRun assesses plan without importing or persisting', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    const result = refreshIncrementalIntelligenceDeterministic({
      ...baseRequest(root),
      dryRun: true,
    });
    validateIncrementalRefreshResult(result);
    expect(result.plan.executed).toBe(false);
    expect(result.dryRun).toBe(true);
    expect(result.invocations.sarifImports).toBe(0);
    expect(result.invocations.csnImports).toBe(0);
    expect(result.invocations.odataImports).toBe(0);
    expect(result.invocations.correlationRuns).toBe(0);
    expect(result.invocations.providerPersists).toBe(0);
    expect(loadSarifImportSnapshot(root, { expectedProjectId: 'orch-1' }).availability).toBe(
      'MISSING',
    );
    expect(result.analyzerIncrementalClaim).toBe(false);
  });

  it('A3 — NO_CHANGE skips importer and correlation execution', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);

    const first = refreshIncrementalIntelligenceDeterministic(baseRequest(root));
    expect(first.invocations.sarifImports).toBe(1);
    expect(first.invocations.csnImports).toBe(1);
    expect(first.invocations.odataImports).toBe(1);
    expect(first.invocations.correlationRuns).toBeGreaterThanOrEqual(1);
    expect(first.generationConsistency).toBe('coherent');

    const second = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-2' }),
    );
    expect(second.invocations.sarifImports).toBe(0);
    expect(second.invocations.csnImports).toBe(0);
    expect(second.invocations.odataImports).toBe(0);
    expect(second.invocations.correlationRuns).toBe(0);
    expect(second.invocations.fingerprintValidations).toBeGreaterThan(0);
    expect(
      second.actions.filter((a) => a.action === 'no-change' || a.action === 'reuse').length,
    ).toBeGreaterThanOrEqual(3);
    expect(second.actions.find((a) => a.providerId === 'correlation')?.action).toBe('no-change');

    const sarifCache = loadSarifImportSnapshot(root, { expectedProjectId: 'orch-1' }).snapshot
      ?.cacheKey;
    expect(sarifCache).toBe(first.participatingCacheKeys.sarif);
  });
});

describe('F14.6 selective provider refresh', () => {
  function bootstrap(root: string) {
    seedMinimalProject(root);
    return refreshIncrementalIntelligenceDeterministic(baseRequest(root));
  }

  it('A4 — SARIF change reimports SARIF only', () => {
    const root = tmpProject(false);
    const first = bootstrap(root);
    const csnKey = first.participatingCacheKeys['sap-csn'];
    const odataKey = first.participatingCacheKeys['sap-odata'];

    fs.writeFileSync(
      path.join(root, 'reports/example.sarif'),
      JSON.stringify({
        version: '2.1.0',
        runs: [
          {
            tool: { driver: { name: 'x', rules: [{ id: 'r1' }] } },
            results: [{ ruleId: 'r1', message: { text: 'n' }, locations: [] }],
          },
        ],
      }),
    );

    const second = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-sarif' }),
    );
    expect(second.invocations.sarifImports).toBe(1);
    expect(second.invocations.csnImports).toBe(0);
    expect(second.invocations.odataImports).toBe(0);
    expect(second.participatingCacheKeys['sap-csn'] ?? csnKey).toBe(csnKey);
    expect(
      loadCsnImportSnapshot(root, { expectedProjectId: 'orch-1' }).snapshot?.cacheKey,
    ).toBe(csnKey);
    expect(
      loadODataArtifactInventory(root, { expectedProjectId: 'orch-1' }).inventory
        ?.inventoryCacheKey,
    ).toBe(odataKey);
    expect(second.invocations.correlationRuns).toBe(1);
  });

  it('A5 — CSN change reimports CSN only', () => {
    const root = tmpProject(false);
    const first = bootstrap(root);
    const sarifKey = loadSarifImportSnapshot(root, { expectedProjectId: 'orch-1' }).snapshot
      ?.cacheKey;
    const odataKey = first.participatingCacheKeys['sap-odata'];

    const raw = JSON.parse(
      fs.readFileSync(path.join(root, 'model/bookshop.csn.json'), 'utf8'),
    ) as { definitions: Record<string, unknown> };
    raw.definitions['demo.OrchMarker'] = { kind: 'entity', elements: {} };
    fs.writeFileSync(path.join(root, 'model/bookshop.csn.json'), JSON.stringify(raw));

    const second = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-csn' }),
    );
    expect(second.invocations.csnImports).toBe(1);
    expect(second.invocations.sarifImports).toBe(0);
    expect(second.invocations.odataImports).toBe(0);
    expect(
      loadSarifImportSnapshot(root, { expectedProjectId: 'orch-1' }).snapshot?.cacheKey,
    ).toBe(sarifKey);
    expect(
      loadODataArtifactInventory(root, { expectedProjectId: 'orch-1' }).inventory
        ?.inventoryCacheKey,
    ).toBe(odataKey);
    expect(second.invocations.correlationRuns).toBe(1);
  });

  it('A6 — OData change reimports OData only', () => {
    const root = tmpProject(false);
    const first = bootstrap(root);
    const sarifKey = loadSarifImportSnapshot(root, { expectedProjectId: 'orch-1' }).snapshot
      ?.cacheKey;
    const csnKey = first.participatingCacheKeys['sap-csn'];

    let xml = fs.readFileSync(path.join(root, 'srv/odata/metadata.xml'), 'utf8');
    xml = xml.replace('</Schema>', '<!-- orch-marker --></Schema>');
    fs.writeFileSync(path.join(root, 'srv/odata/metadata.xml'), xml);

    const second = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-odata' }),
    );
    expect(second.invocations.odataImports).toBe(1);
    expect(second.invocations.sarifImports).toBe(0);
    expect(second.invocations.csnImports).toBe(0);
    expect(
      loadSarifImportSnapshot(root, { expectedProjectId: 'orch-1' }).snapshot?.cacheKey,
    ).toBe(sarifKey);
    expect(
      loadCsnImportSnapshot(root, { expectedProjectId: 'orch-1' }).snapshot?.cacheKey,
    ).toBe(csnKey);
    expect(second.invocations.correlationRuns).toBe(1);
  });

  it('A7 — multiple provider changes refresh only affected providers', () => {
    const root = tmpProject(false);
    bootstrap(root);

    fs.writeFileSync(
      path.join(root, 'reports/example.sarif'),
      JSON.stringify({
        version: '2.1.0',
        runs: [{ tool: { driver: { name: 'y' } }, results: [] }],
      }),
    );
    const raw = JSON.parse(
      fs.readFileSync(path.join(root, 'model/bookshop.csn.json'), 'utf8'),
    ) as { definitions: Record<string, unknown> };
    raw.definitions['demo.Multi'] = { kind: 'entity', elements: {} };
    fs.writeFileSync(path.join(root, 'model/bookshop.csn.json'), JSON.stringify(raw));

    const second = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-multi' }),
    );
    expect(second.invocations.sarifImports).toBe(1);
    expect(second.invocations.csnImports).toBe(1);
    expect(second.invocations.odataImports).toBe(0);
  });
});

describe('F14.6 correlation and consistency', () => {
  it('A8 — correlation recomputed only when plan requires', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    const first = refreshIncrementalIntelligenceDeterministic(baseRequest(root));
    expect(first.invocations.correlationRuns).toBe(1);

    const second = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-2' }),
    );
    expect(second.plan.requiredCorrelationRecomputation).toBe(false);
    expect(second.invocations.correlationRuns).toBe(0);
  });

  it('A11/A12 — provider success with skipped required correlation is incomplete', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    const result = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { skipCorrelation: true }),
    );
    expect(result.invocations.sarifImports + result.invocations.csnImports).toBeGreaterThan(0);
    expect(result.invocations.correlationRuns).toBe(0);
    expect(result.generationConsistency).toBe('incomplete');
    expect(result.diagnostics.some((d) => d.code === 'ORCHESTRATION_GENERATION_INCONSISTENT')).toBe(
      true,
    );
  });

  it('A10 — failed import retains previous-valid snapshot', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    const first = refreshIncrementalIntelligenceDeterministic(baseRequest(root));
    const previous = loadCsnImportSnapshot(root, { expectedProjectId: 'orch-1' }).snapshot;
    expect(previous).not.toBeNull();

    fs.writeFileSync(path.join(root, 'model/bookshop.csn.json'), '{ not-valid-csn');
    const second = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-bad', forceReimport: ['sap-csn'] }),
    );
    const csnAction = second.actions.find((a) => a.providerId === 'sap-csn');
    expect(csnAction?.status).toBe('failed');
    const loaded = loadCsnImportSnapshot(root, { expectedProjectId: 'orch-1' });
    expect(loaded.availability === 'AVAILABLE_CURRENT' || loaded.availability === 'AVAILABLE_STALE').toBe(
      true,
    );
    expect(loaded.snapshot?.cacheKey).toBe(previous?.cacheKey);
    void first;
  });

  it('correlation failure after provider refresh does not claim coherent current correlation', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    refreshIncrementalIntelligenceDeterministic(baseRequest(root));

    // Remove CSN so correlation cannot produce useful current results after OData-only change
    fs.rmSync(path.join(root, '.fssync/intelligence/providers/sap-csn'), {
      recursive: true,
      force: true,
    });
    let xml = fs.readFileSync(path.join(root, 'srv/odata/metadata.xml'), 'utf8');
    xml = xml.replace('</Schema>', '<!-- after-csn-gone --></Schema>');
    fs.writeFileSync(path.join(root, 'srv/odata/metadata.xml'), xml);

    const result = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, {
        sourceSnapshotId: 'snap-corr-fail',
        forceRecorrelate: true,
        config: {
          providers: {
            sarif: { artifactPaths: ['reports/example.sarif'] },
            'sap-odata': { artifactPaths: ['srv/odata/metadata.xml'] },
          },
        },
      }),
    );
    const corr = result.actions.find((a) => a.providerId === 'correlation');
    expect(corr?.action).toBe('recorrelate');
    // Without CSN, correlation completeness is failed
    expect(result.correlationSnapshot?.completeness).toBe('failed');
    expect(result.generationConsistency === 'incomplete' || result.generationConsistency === 'failed' || result.generationConsistency === 'partial').toBe(
      true,
    );
  });
});

describe('F14.6 blocked and unsupported work', () => {
  it('A13/A14 — discovery-only and hook-only are unsupported, not executed', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    const result = refreshIncrementalIntelligenceDeterministic(baseRequest(root));
    expect(result.actions.find((a) => a.providerId === 'openapi-cap')?.action).toBe('unsupported');
    expect(result.actions.find((a) => a.providerId === 'sap-fiori')?.action).toBe('unsupported');
    expect(result.invocations.sarifImports + result.invocations.csnImports).toBeGreaterThan(0);
  });

  it('multiple candidates without selection are blocked', () => {
    const root = tmpProject();
    // lifecycle-discovery has multiple CSN files
    const result = refreshIncrementalIntelligenceDeterministic({
      projectRoot: root,
      projectId: 'multi-1',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
      enableAutomaticDiscovery: true,
      forceReimport: ['sap-csn'],
    });
    const csn = result.actions.find((a) => a.providerId === 'sap-csn');
    expect(csn?.status === 'blocked' || csn?.action === 'blocked').toBe(true);
  });

  it('A16 — path escape is rejected', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    const result = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, {
        selectedArtifacts: { 'sap-csn': '../outside.csn.json' },
        forceReimport: ['sap-csn'],
      }),
    );
    const csn = result.actions.find((a) => a.providerId === 'sap-csn');
    expect(csn?.status === 'failed' || csn?.action === 'blocked').toBe(true);
  });
});

describe('F14.6 projection and determinism', () => {
  it('A16 projection is redacted and marks untrusted', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    const result = refreshIncrementalIntelligenceDeterministic(baseRequest(root));
    const projection = projectIncrementalRefresh(result);
    expect(projection.untrustedSourceData).toBe(true);
    expect(projection.analysisCompleted).toBe(false);
    expect(projection.analyzerIncrementalClaim).toBe(false);
    expect(JSON.stringify(projection).includes(root)).toBe(false);
    expect(formatIncrementalRefreshReport(result)).toContain('generationConsistency=');
  });

  it('deterministic re-run produces stable cache keys on NO_CHANGE', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    refreshIncrementalIntelligenceDeterministic(baseRequest(root));
    const a = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-x' }),
    );
    const b = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-x' }),
    );
    expect(a.participatingCacheKeys.sarif).toBe(b.participatingCacheKeys.sarif);
    expect(a.participatingCacheKeys['sap-csn']).toBe(b.participatingCacheKeys['sap-csn']);
    expect(a.invocations.correlationRuns).toBe(0);
    expect(b.invocations.correlationRuns).toBe(0);
  });

  it('manual importer bootstrap remains compatible with orchestration reuse', () => {
    const root = tmpProject(false);
    seedMinimalProject(root);
    const csn = importCsnArtifact({
      projectRoot: root,
      projectId: 'orch-1',
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    persistCsnImportSnapshot(root, csn);
    const sarif = importSarifArtifact({
      projectRoot: root,
      projectId: 'orch-1',
      artifactPaths: ['reports/example.sarif'],
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
    });
    persistSarifImportSnapshot(root, sarif);
    const odata = importODataArtifact({
      projectRoot: root,
      projectId: 'orch-1',
      artifactPath: 'srv/odata/metadata.xml',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    persistODataImportSnapshot(root, odata);
    const corr = correlateProviders({
      projectRoot: root,
      projectId: 'orch-1',
      loadPersistedProviders: true,
      nowIso: NOW,
    });
    persistCorrelationSnapshot(root, corr);

    const result = refreshIncrementalIntelligenceDeterministic(
      baseRequest(root, { sourceSnapshotId: 'snap-reuse' }),
    );
    expect(result.invocations.sarifImports).toBe(0);
    expect(result.invocations.csnImports).toBe(0);
    expect(result.invocations.odataImports).toBe(0);
    expect(result.invocations.correlationRuns).toBe(0);
    expect(loadCorrelationSnapshot(root, { expectedProjectId: 'orch-1' }).snapshot?.cacheKey).toBe(
      corr.cacheKey,
    );
  });
});
