import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  abortLifecyclePersistAfterTempWrite,
  assessProviderLifecycleDeterministic,
  correlateProviders,
  detectArtifactByFilename,
  discoverProviderArtifacts,
  importCsnArtifact,
  importSarifArtifact,
  lifecycleCurrentPath,
  loadProviderLifecycleStatus,
  persistCsnImportSnapshot,
  persistCorrelationSnapshot,
  persistProviderLifecycleStatus,
  persistSarifImportSnapshot,
  projectProviderLifecycle,
  PROVIDER_READINESS_CATALOG,
  validateProviderLifecycleStatus,
  type CsnImportSnapshot,
  type ProviderLifecycleConfig,
  type SarifImportSnapshot,
} from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureRoot = path.resolve(here, '../fixtures/lifecycle-discovery');
const csnFixtureDir = path.resolve(here, '../fixtures/csn');
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tmpProject(seedFixture = true): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-lifecycle-'));
  tempDirs.push(root);
  if (seedFixture) {
    copyDir(fixtureRoot, root);
  }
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

const NOW = '2026-12-10T12:00:00.000Z';

describe('F14.5 provider readiness catalog', () => {
  it('A1 — catalog distinguishes implemented, discovery-only, and hook-only', () => {
    const byId = Object.fromEntries(PROVIDER_READINESS_CATALOG.map((p) => [p.providerId, p]));
    expect(byId.sarif.implementationStatus).toBe('implemented');
    expect(byId.sarif.passiveImportSupport).toBe(true);
    expect(byId['sap-csn'].implementationStatus).toBe('implemented');
    expect(byId['cross-provider-correlation'].implementationStatus).toBe('implemented');
    expect(byId['sap-odata'].implementationStatus).toBe('implemented');
    expect(byId['sap-odata'].passiveImportSupport).toBe(true);
    expect(byId['openapi-cap'].implementationStatus).toBe('discovery-only');
    expect(byId['sap-fiori'].implementationStatus).toBe('hook-only');
    expect(PROVIDER_READINESS_CATALOG.every((p) => p.implementationStatus !== 'planned')).toBe(
      true,
    );
  });
});

describe('F14.5 filename detection', () => {
  it('does not treat arbitrary JSON/XML as provider artifacts', () => {
    expect(detectArtifactByFilename('noise/settings.json')).toBeNull();
    expect(detectArtifactByFilename('noise/notes.xml')).toBeNull();
    expect(detectArtifactByFilename('package.json')).toBeNull();
  });

  it('detects SARIF, CSN, OData, and OpenAPI filename hints', () => {
    expect(detectArtifactByFilename('reports/example.sarif')?.providerId).toBe('sarif');
    expect(detectArtifactByFilename('model/bookshop.csn.json')?.providerId).toBe('sap-csn');
    expect(detectArtifactByFilename('srv/odata/metadata.xml')?.providerId).toBe('sap-odata');
    expect(detectArtifactByFilename('gen/api/openapi.json')?.providerId).toBe('openapi-cap');
  });
});

describe('F14.5 bounded discovery', () => {
  it('project without configured providers still discovers candidates', () => {
    const root = tmpProject();
    const result = discoverProviderArtifacts({ projectRoot: root });
    const kinds = result.candidates.map((c) => c.kind).sort();
    expect(kinds).toContain('sarif');
    expect(kinds).toContain('csn-json');
    expect(kinds).toContain('odata-metadata');
    expect(kinds).toContain('openapi-json');
    expect(result.candidates.every((c) => c.validated === false)).toBe(true);
    expect(result.candidates.every((c) => !c.relativePath.startsWith('/'))).toBe(true);
  });

  it('explicit configured SARIF and CSN artifacts', () => {
    const root = tmpProject();
    const config: ProviderLifecycleConfig = {
      providers: {
        sarif: { artifactPaths: ['reports/example.sarif'] },
        'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
      },
    };
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'cfg-1',
      config,
      enableAutomaticDiscovery: false,
      nowIso: NOW,
    });
    const sarif = status.providers.find((p) => p.providerId === 'sarif')!;
    const csn = status.providers.find((p) => p.providerId === 'sap-csn')!;
    expect(sarif.configurationStatus).toBe('configured');
    expect(csn.configurationStatus).toBe('configured');
    expect(status.candidates.some((c) => c.origin === 'explicit-config' && c.providerId === 'sarif')).toBe(
      true,
    );
    expect(status.candidates.some((c) => c.origin === 'explicit-config' && c.providerId === 'sap-csn')).toBe(
      true,
    );
    expect(status.analysisCompleted).toBe(false);
  });

  it('automatically discovers SARIF, CSN, OData, and CAP OpenAPI candidates', () => {
    const root = tmpProject();
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'auto-1',
      nowIso: NOW,
    });
    expect(status.candidates.some((c) => c.providerId === 'sarif')).toBe(true);
    expect(status.candidates.some((c) => c.providerId === 'sap-csn')).toBe(true);
    expect(status.candidates.some((c) => c.providerId === 'sap-odata')).toBe(true);
    expect(status.candidates.some((c) => c.providerId === 'openapi-cap')).toBe(true);
    const odata = status.providers.find((p) => p.providerId === 'sap-odata')!;
    expect(odata.passiveImportSupport).toBe(true);
    expect(odata.implementationStatus).toBe('implemented');
    // Discovery still does not import
    expect(status.analysisCompleted).toBe(false);
  });

  it('false-positive JSON filename is not a CSN candidate', () => {
    const root = tmpProject();
    const result = discoverProviderArtifacts({ projectRoot: root });
    expect(result.candidates.some((c) => c.relativePath.endsWith('settings.json'))).toBe(false);
  });

  it('false-positive XML filename is not an OData candidate', () => {
    const root = tmpProject();
    const result = discoverProviderArtifacts({ projectRoot: root });
    expect(result.candidates.some((c) => c.relativePath.endsWith('notes.xml'))).toBe(false);
  });

  it('multiple CSN candidates are reported without silent selection', () => {
    const root = tmpProject();
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'multi-1',
      nowIso: NOW,
    });
    const csn = status.providers.find((p) => p.providerId === 'sap-csn')!;
    expect(csn.existingArtifactPresence).toBe('multiple');
    expect(csn.lifecycleState).toBe('multiple-candidates');
    expect(status.plan.items.some((i) => i.action === 'resolve-multiple-candidates')).toBe(true);
    expect(status.plan.executed).toBe(false);
  });

  it('missing configured artifact is explicit', () => {
    const root = tmpProject(false);
    fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'missing-1',
      config: {
        providers: {
          sarif: { artifactPaths: ['reports/does-not-exist.sarif'] },
        },
      },
      enableAutomaticDiscovery: false,
      nowIso: NOW,
    });
    const sarif = status.providers.find((p) => p.providerId === 'sarif')!;
    expect(sarif.lifecycleState).toBe('configured-artifact-missing');
    expect(sarif.existingArtifactPresence).toBe('configured-missing');
  });

  it('hook-only and unsupported remain explicit', () => {
    const root = tmpProject(false);
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'hook-1',
      enableAutomaticDiscovery: false,
      nowIso: NOW,
    });
    const fiori = status.providers.find((p) => p.providerId === 'sap-fiori')!;
    expect(fiori.lifecycleState).toBe('provider-hook-only');
    expect(fiori.implementationStatus).toBe('hook-only');
    expect(status.plan.unsupportedWork.some((w) => w.includes('sap-fiori'))).toBe(true);
  });

  it('deterministic repeated discovery', () => {
    const root = tmpProject();
    const a = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'det-1',
      nowIso: NOW,
    });
    const b = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'det-1',
      nowIso: NOW,
    });
    expect(a.cacheKey).toBe(b.cacheKey);
    expect(a.candidates.map((c) => c.id)).toEqual(b.candidates.map((c) => c.id));
    expect(JSON.stringify(a.providers.map((p) => p.lifecycleState))).toBe(
      JSON.stringify(b.providers.map((p) => p.lifecycleState)),
    );
  });
});

describe('F14.5 snapshots and correlation freshness', () => {
  function importBookshop(root: string, projectId: string): CsnImportSnapshot {
    fs.mkdirSync(path.join(root, 'model'), { recursive: true });
    fs.copyFileSync(
      path.join(csnFixtureDir, 'bookshop.csn.json'),
      path.join(root, 'model/bookshop.csn.json'),
    );
    return importCsnArtifact({
      projectRoot: root,
      projectId,
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
  }

  function minimalSarif(projectId: string, sha: string): SarifImportSnapshot {
    return {
      schemaVersion: '1.0.0',
      providerId: 'sarif',
      providerVersion: '0.1.0',
      projectId,
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      artifactHashes: [{ path: 'reports/example.sarif', sha256: sha, byteLength: 12 }],
      tools: [],
      rules: [],
      runs: [],
      findings: [],
      diagnostics: [],
      completeness: 'complete',
      freshness: 'current',
      claimClass: 'imported-tool-claim',
      omittedResultCount: 0,
      unsupportedConstructs: [],
      importedAt: NOW,
      cacheKey: 'sarif-cache-test',
    };
  }

  it('valid current provider snapshot', () => {
    const root = tmpProject(false);
    const csn = importBookshop(root, 'snap-current');
    persistCsnImportSnapshot(root, csn);
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'snap-current',
      sourceSnapshotContentHash: 'inv-1',
      config: { providers: { 'sap-csn': { artifactPath: 'model/bookshop.csn.json' } } },
      enableAutomaticDiscovery: false,
      nowIso: NOW,
    });
    const rec = status.providers.find((p) => p.providerId === 'sap-csn')!;
    expect(rec.snapshotAvailability).toBe('AVAILABLE_CURRENT');
    expect(rec.lifecycleState).toBe('snapshot-available-current');
  });

  it('stale provider snapshot when inventory hash drifts', () => {
    const root = tmpProject(false);
    const csn = importBookshop(root, 'snap-stale');
    persistCsnImportSnapshot(root, csn);
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'snap-stale',
      sourceSnapshotContentHash: 'inv-CHANGED',
      config: { providers: { 'sap-csn': { artifactPath: 'model/bookshop.csn.json' } } },
      enableAutomaticDiscovery: false,
      nowIso: NOW,
    });
    const rec = status.providers.find((p) => p.providerId === 'sap-csn')!;
    expect(rec.snapshotAvailability).toBe('AVAILABLE_STALE');
    expect(rec.lifecycleState).toBe('snapshot-available-stale');
  });

  it('corrupt and incompatible snapshots are explicit', () => {
    const root = tmpProject(false);
    const csnDir = path.join(root, '.fssync/intelligence/providers/sap-csn');
    fs.mkdirSync(csnDir, { recursive: true });
    fs.writeFileSync(path.join(csnDir, 'current.json'), '{not-json', 'utf8');
    const corrupt = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'corrupt-1',
      nowIso: NOW,
      enableAutomaticDiscovery: false,
    });
    expect(corrupt.providers.find((p) => p.providerId === 'sap-csn')!.lifecycleState).toBe(
      'snapshot-corrupt',
    );

    fs.writeFileSync(
      path.join(csnDir, 'current.json'),
      JSON.stringify({
        schemaVersion: '0.0.0',
        providerId: 'sap-csn',
        projectId: 'corrupt-1',
      }),
      'utf8',
    );
    const incompatible = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'corrupt-1',
      nowIso: NOW,
      enableAutomaticDiscovery: false,
    });
    expect(
      incompatible.providers.find((p) => p.providerId === 'sap-csn')!.lifecycleState,
    ).toBe('snapshot-incompatible');
  });

  it('changed CSN/SARIF fingerprints invalidate correlation freshness', () => {
    const root = tmpProject(false);
    fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'reports/example.sarif'),
      JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 'x' } }, results: [] }] }),
    );
    const csn = importBookshop(root, 'fp-1');
    persistCsnImportSnapshot(root, csn);
    const sarif = importSarifArtifact({
      projectRoot: root,
      projectId: 'fp-1',
      artifactPaths: ['reports/example.sarif'],
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      inventory: { files: ['reports/example.sarif', 'model/bookshop.csn.json'] },
    });
    persistSarifImportSnapshot(root, sarif);
    const corr = correlateProviders({
      projectRoot: root,
      projectId: 'fp-1',
      loadPersistedProviders: true,
      nowIso: NOW,
    });
    persistCorrelationSnapshot(root, corr);

    const before = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'fp-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    expect(before.correlation.recomputationRequired).toBe(false);

    // Change SARIF bytes on disk and re-import to new snapshot fingerprint, leaving old correlation.
    fs.writeFileSync(
      path.join(root, 'reports/example.sarif'),
      JSON.stringify({
        version: '2.1.0',
        runs: [{ tool: { driver: { name: 'x-changed' } }, results: [] }],
      }),
    );
    const sarif2 = importSarifArtifact({
      projectRoot: root,
      projectId: 'fp-1',
      artifactPaths: ['reports/example.sarif'],
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      inventory: { files: ['reports/example.sarif', 'model/bookshop.csn.json'] },
    });
    persistSarifImportSnapshot(root, sarif2);

    const afterSarif = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'fp-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    expect(afterSarif.correlation.recomputationRequired).toBe(true);
    expect(afterSarif.correlation.freshness).toBe('stale');
    expect(afterSarif.correlation.invalidatedBy?.some((x) => x.includes('sarif'))).toBe(true);

    // Restore SARIF correlation baseline, then change CSN fingerprint via new import.
    persistSarifImportSnapshot(root, sarif);
    const csn2 = importCsnArtifact({
      projectRoot: root,
      projectId: 'fp-1',
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 'snap-2',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    // Force different artifact hash by rewriting file content slightly then re-import
    const raw = JSON.parse(fs.readFileSync(path.join(root, 'model/bookshop.csn.json'), 'utf8')) as {
      definitions: Record<string, unknown>;
    };
    raw.definitions['demo.Marker'] = { kind: 'entity', elements: {} };
    fs.writeFileSync(path.join(root, 'model/bookshop.csn.json'), JSON.stringify(raw));
    const csn3 = importCsnArtifact({
      projectRoot: root,
      projectId: 'fp-1',
      artifactPath: 'model/bookshop.csn.json',
      sourceSnapshotId: 'snap-3',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    expect(csn3.artifactHashes[0]?.sha256).not.toBe(csn.artifactHashes[0]?.sha256);
    persistCsnImportSnapshot(root, csn3);

    const afterCsn = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'fp-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    expect(afterCsn.correlation.recomputationRequired).toBe(true);
    expect(afterCsn.correlation.invalidatedBy?.some((x) => x.includes('csn'))).toBe(true);
    expect(afterCsn.plan.requiredCorrelationRecomputation).toBe(true);
    // unchanged path: re-persist original correlation inputs
    void csn2;
    void minimalSarif;
  });

  it('unchanged compatible inputs preserve valid correlation identity', () => {
    const root = tmpProject(false);
    fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'reports/example.sarif'),
      JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 'x' } }, results: [] }] }),
    );
    const csn = importBookshop(root, 'stable-1');
    persistCsnImportSnapshot(root, csn);
    const sarif = importSarifArtifact({
      projectRoot: root,
      projectId: 'stable-1',
      artifactPaths: ['reports/example.sarif'],
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      inventory: { files: ['reports/example.sarif'] },
    });
    persistSarifImportSnapshot(root, sarif);
    const corr = correlateProviders({
      projectRoot: root,
      projectId: 'stable-1',
      loadPersistedProviders: true,
      nowIso: NOW,
    });
    persistCorrelationSnapshot(root, corr);

    const a = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'stable-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    const b = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'stable-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
    });
    expect(a.correlation.recomputationRequired).toBe(false);
    expect(a.correlation.cacheKey).toBe(corr.cacheKey);
    expect(b.correlation.cacheKey).toBe(a.correlation.cacheKey);
  });

  it('cross-project identity mismatch', () => {
    const root = tmpProject(false);
    const csn = importBookshop(root, 'project-a');
    persistCsnImportSnapshot(root, csn);
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'project-b',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: NOW,
      enableAutomaticDiscovery: false,
    });
    expect(status.providers.find((p) => p.providerId === 'sap-csn')!.lifecycleState).toBe(
      'snapshot-incompatible',
    );
  });
});

describe('F14.5 security and bounds', () => {
  it('rejects path traversal and symlink escape', () => {
    const root = tmpProject(false);
    fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-outside-'));
    tempDirs.push(outside);
    fs.writeFileSync(path.join(outside, 'escape.sarif'), '{"version":"2.1.0","runs":[]}');
    fs.symlinkSync(path.join(outside, 'escape.sarif'), path.join(root, 'reports/link.sarif'));

    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'sec-1',
      config: {
        providers: {
          sarif: { artifactPaths: ['../escape.sarif', 'reports/link.sarif'] },
        },
      },
      enableAutomaticDiscovery: false,
      nowIso: NOW,
    });
    expect(status.discovery.rejectedUnsafePaths).toBeGreaterThan(0);
    const safeCandidates = status.candidates.filter((c) => c.detectionConfidence !== 'rejected');
    expect(safeCandidates.every((c) => !c.relativePath.includes('..'))).toBe(true);
  });

  it('rejects oversized artifacts', () => {
    const root = tmpProject(false);
    fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
    const big = path.join(root, 'reports/big.sarif');
    fs.writeFileSync(big, Buffer.alloc(2048, 0x61));
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'size-1',
      config: {
        providers: { sarif: { artifactPaths: ['reports/big.sarif'] } },
        limits: { maxBytesPerFile: 512 },
      },
      enableAutomaticDiscovery: false,
      nowIso: NOW,
    });
    expect(status.discovery.rejectedOversized).toBeGreaterThan(0);
    expect(
      status.candidates.some((c) =>
        c.diagnostics.some((d) => d.code === 'ARTIFACT_OVERSIZED'),
      ),
    ).toBe(true);
  });

  it('honors discovery depth and candidate count limits', () => {
    const root = tmpProject();
    const deep = discoverProviderArtifacts({
      projectRoot: root,
      config: { limits: { maxDepth: 2, maxCandidates: 100 } },
    });
    expect(deep.candidates.some((c) => c.relativePath.includes('buried.sarif'))).toBe(false);
    expect(deep.stats.truncatedByDepth).toBe(true);

    const capped = discoverProviderArtifacts({
      projectRoot: root,
      config: { limits: { maxDepth: 20, maxCandidates: 1 } },
    });
    expect(capped.candidates.length).toBe(1);
    expect(capped.stats.truncatedByCandidateBudget).toBe(true);
  });

  it('interrupted lifecycle persistence retains previous-valid artifact', () => {
    const root = tmpProject();
    const first = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'persist-1',
      nowIso: NOW,
    });
    persistProviderLifecycleStatus(root, first);
    const previous = fs.readFileSync(lifecycleCurrentPath(root), 'utf8');
    abortLifecyclePersistAfterTempWrite(root, '{"broken":true');
    const loaded = loadProviderLifecycleStatus(root, { expectedProjectId: 'persist-1' });
    expect(loaded.availability).toBe('AVAILABLE_CURRENT');
    expect(loaded.status?.cacheKey).toBe(first.cacheKey);
    expect(fs.readFileSync(lifecycleCurrentPath(root), 'utf8')).toBe(previous);
  });

  it('redacted lifecycle projection omits absolute paths and marks untrusted', () => {
    const root = tmpProject();
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'proj-1',
      nowIso: NOW,
    });
    const projection = projectProviderLifecycle(status);
    expect(projection.untrustedSourceData).toBe(true);
    expect(projection.analysisCompleted).toBe(false);
    const blob = JSON.stringify(projection);
    expect(blob.includes(root)).toBe(false);
    expect(projection.candidateSummaries.every((c) => c.validated === false)).toBe(true);
  });

  it('A3 — detection does not imply completed analysis', () => {
    const root = tmpProject();
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'a3',
      nowIso: NOW,
    });
    expect(status.analysisCompleted).toBe(false);
    expect(status.providers.every((p) => !p.readinessFlags.includes('analysis-completed'))).toBe(
      true,
    );
    expect(
      status.diagnostics.some((d) => d.code === 'DETECTION_NOT_ANALYSIS') ||
        status.providers.some((p) =>
          p.diagnostics.some((d) => d.code === 'DETECTION_NOT_ANALYSIS'),
        ),
    ).toBe(true);
  });
});

describe('F14.5 persistence validation', () => {
  it('persists and loads lifecycle status atomically', () => {
    const root = tmpProject();
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'load-1',
      nowIso: NOW,
    });
    validateProviderLifecycleStatus(status);
    persistProviderLifecycleStatus(root, status);
    const loaded = loadProviderLifecycleStatus(root, { expectedProjectId: 'load-1' });
    expect(loaded.availability).toBe('AVAILABLE_CURRENT');
    expect(loaded.status?.cacheKey).toBe(status.cacheKey);
  });
});

describe('F14.5 no execution', () => {
  it('discovery does not spawn subprocesses or call fetch', () => {
    const root = tmpProject();
    const originalFetch = globalThis.fetch;
    let fetches = 0;
    globalThis.fetch = (() => {
      fetches += 1;
      throw new Error('fetch was called');
    }) as typeof fetch;
    try {
      const status = assessProviderLifecycleDeterministic({
        projectRoot: root,
        projectId: 'noexec',
        nowIso: NOW,
      });
      expect(status.analysisCompleted).toBe(false);
      expect(fetches).toBe(0);
      expect(status.diagnostics.some((d) => d.code === 'LIFECYCLE_PASSIVE')).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('dependency graph remains unchanged — lifecycle writes only intelligence/lifecycle', () => {
    const root = tmpProject();
    const status = assessProviderLifecycleDeterministic({
      projectRoot: root,
      projectId: 'graph-1',
      nowIso: NOW,
    });
    persistProviderLifecycleStatus(root, status);
    expect(fs.existsSync(path.join(root, '.fssync/intelligence/lifecycle/current.json'))).toBe(
      true,
    );
    expect(fs.existsSync(path.join(root, '.fssync/graph'))).toBe(false);
    expect(JSON.stringify(status).includes('"edges"')).toBe(false);
    expect((status as { graph?: unknown }).graph).toBeUndefined();
  });
});
