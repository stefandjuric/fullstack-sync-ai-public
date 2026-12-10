import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assessProviderLifecycleDeterministic,
  discoverProviderArtifacts,
  importODataArtifact,
  importSarifArtifact,
  persistODataImportSnapshot,
  persistSarifImportSnapshot,
  refreshIncrementalIntelligenceDeterministic,
} from './index.js';

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function generateSarif(findingCount: number): object {
  const results = Array.from({ length: findingCount }, (_, i) => ({
    ruleId: `R${i % 50}`,
    level: i % 5 === 0 ? 'error' : 'warning',
    kind: 'fail',
    message: { text: `finding ${i}` },
    partialFingerprints: { id: `fp-${i}` },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: 'src/app.ts' },
          region: {
            startLine: (i % 200) + 1,
            startColumn: 1,
            endLine: (i % 200) + 1,
            endColumn: 10,
          },
        },
      },
    ],
  }));
  return {
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'PerfTool',
            version: '1.0.0',
            rules: Array.from({ length: 50 }, (_, i) => ({ id: `R${i}` })),
          },
        },
        results,
      },
    ],
  };
}

describe('F14.2 SARIF performance (synthetic)', () => {
  it.each([100, 1000, 10_000])(
    'imports %s findings within bounded time',
    (count) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-sarif-perf-'));
      tempDirs.push(dir);
      fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'src/app.ts'), 'export const x = 1;\n');
      fs.mkdirSync(path.join(dir, 'reports'), { recursive: true });
      const artifact = path.join(dir, 'reports', `n${count}.sarif`);
      fs.writeFileSync(artifact, JSON.stringify(generateSarif(count)));

      const files = ['src/app.ts'];
      const t0 = performance.now();
      const snap = importSarifArtifact({
        projectRoot: dir,
        projectId: 'perf',
        artifactPaths: [`reports/n${count}.sarif`],
        sourceSnapshotId: 'snap',
        inventory: { files },
        limits: { maxResults: count + 10 },
      });
      const importMs = performance.now() - t0;

      const t1 = performance.now();
      persistSarifImportSnapshot(dir, snap);
      const persistMs = performance.now() - t1;

      const artifactBytes = fs.statSync(
        path.join(dir, '.fssync/intelligence/providers/sarif/current.json'),
      ).size;

      const t2 = performance.now();
      const again = importSarifArtifact({
        projectRoot: dir,
        projectId: 'perf',
        artifactPaths: [`reports/n${count}.sarif`],
        sourceSnapshotId: 'snap',
        inventory: { files },
        limits: { maxResults: count + 10 },
      });
      const reimportMs = performance.now() - t2;

      expect(snap.findings.length).toBe(count);
      expect(again.cacheKey).toBe(snap.cacheKey);

      // Soft bounds — synthetic only; fail only on extreme regressions.
      const softLimitMs = count <= 100 ? 5_000 : count <= 1000 ? 15_000 : 60_000;
      expect(importMs).toBeLessThan(softLimitMs);

      // Measurable fields for docs/iterations/f14-2-performance-baseline.json collection.
      process.stdout.write(
        `${JSON.stringify({
          findingCount: count,
          importMs: Math.round(importMs),
          persistMs: Math.round(persistMs),
          reimportMs: Math.round(reimportMs),
          artifactBytes,
          peakMemoryHintRss: process.memoryUsage().rss,
        })}\n`,
      );
    },
    120_000,
  );
});

function seedSyntheticTree(root: string, fileCount: number): void {
  fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
  fs.mkdirSync(path.join(root, 'model'), { recursive: true });
  fs.mkdirSync(path.join(root, 'noise'), { recursive: true });
  for (let i = 0; i < fileCount; i += 1) {
    const dir = path.join(root, 'noise', `bucket-${i % 50}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `file-${i}.txt`), `noise ${i}\n`);
  }
  fs.writeFileSync(
    path.join(root, 'reports/example.sarif'),
    JSON.stringify({ version: '2.1.0', runs: [] }),
  );
  fs.writeFileSync(
    path.join(root, 'model/demo.csn.json'),
    JSON.stringify({ definitions: { 'demo.A': { kind: 'entity', elements: {} } } }),
  );
}

function generateEdmx(definitionCount: number): string {
  const types = Array.from({ length: definitionCount }, (_, i) => {
    return `<EntityType Name="E${i}">
      <Key><PropertyRef Name="ID"/></Key>
      <Property Name="ID" Type="Edm.Int32" Nullable="false"/>
      <Property Name="name" Type="Edm.String"/>
    </EntityType>
    <EntitySet Placeholder="skip"/>`;
  }).join('\n');
  // EntitySets must live in container — build separately
  const entityTypes = Array.from({ length: definitionCount }, (_, i) => {
    return `<EntityType Name="E${i}"><Key><PropertyRef Name="ID"/></Key><Property Name="ID" Type="Edm.Int32" Nullable="false"/><Property Name="name" Type="Edm.String"/></EntityType>`;
  }).join('');
  const entitySets = Array.from({ length: definitionCount }, (_, i) => {
    return `<EntitySet Name="E${i}" EntityType="Perf.E${i}"/>`;
  }).join('');
  void types;
  return `<?xml version="1.0"?><edmx:Edmx Version="4.0" xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx"><edmx:DataServices><Schema Namespace="Perf" xmlns="http://docs.oasis-open.org/odata/ns/edm">${entityTypes}<EntityContainer Name="EntityContainer">${entitySets}</EntityContainer></Schema></edmx:DataServices></edmx:Edmx>`;
}

describe('F14.5.1 OData import performance (synthetic)', () => {
  it.each([100, 1000, 10_000])(
    'imports %s entity definitions within soft bounds',
    (count) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-odata-perf-'));
      tempDirs.push(dir);
      fs.mkdirSync(path.join(dir, 'srv/odata'), { recursive: true });
      const artifact = path.join(dir, 'srv/odata/metadata.xml');
      const xml = generateEdmx(count);
      fs.writeFileSync(artifact, xml);

      const memBefore = process.memoryUsage().rss;
      const t0 = performance.now();
      const snap = importODataArtifact({
        projectRoot: dir,
        projectId: 'odata-perf',
        artifactPath: 'srv/odata/metadata.xml',
        sourceSnapshotId: 'snap',
        limits: { maxDefinitions: count * 3 + 10, maxElementCount: count * 20 + 100 },
        nowIso: '2026-12-10T15:00:00.000Z',
      });
      const importMs = performance.now() - t0;
      const t1 = performance.now();
      persistODataImportSnapshot(dir, snap);
      const persistMs = performance.now() - t1;
      const memAfter = process.memoryUsage().rss;
      const artifactBytes = fs.statSync(path.join(dir, '.fssync/intelligence/providers/sap-odata/current.json')).size;

      expect(snap.completeness === 'complete' || snap.completeness === 'partial').toBe(true);
      expect(snap.definitions.filter((d) => d.kind === 'entity-type').length).toBe(count);

      const softLimitMs = count <= 100 ? 5_000 : count <= 1000 ? 15_000 : 90_000;
      expect(importMs).toBeLessThan(softLimitMs);

      process.stdout.write(
        `${JSON.stringify({
          odataDefinitions: count,
          importMs: Math.round(importMs),
          persistMs: Math.round(persistMs),
          artifactBytes,
          rssBefore: memBefore,
          rssAfter: memAfter,
          definitionCount: snap.definitions.length,
        })}\n`,
      );
    },
    120_000,
  );
});

describe('F14.5 discovery performance (synthetic)', () => {
  it.each([100, 1000, 10_000])(
    'discovers in a %s-file tree within soft bounds',
    (fileCount) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-lifecycle-perf-'));
      tempDirs.push(dir);
      seedSyntheticTree(dir, fileCount);

      const memBefore = process.memoryUsage().rss;
      const t0 = performance.now();
      const discovery = discoverProviderArtifacts({
        projectRoot: dir,
        config: {
          limits: {
            maxDepth: 12,
            maxExaminedPaths: fileCount + 500,
            maxCandidates: 64,
          },
        },
      });
      const discoverMs = performance.now() - t0;

      const t1 = performance.now();
      const status = assessProviderLifecycleDeterministic({
        projectRoot: dir,
        projectId: 'perf-lifecycle',
        nowIso: '2026-12-10T12:00:00.000Z',
        config: {
          limits: {
            maxDepth: 12,
            maxExaminedPaths: fileCount + 500,
            maxCandidates: 64,
          },
        },
      });
      const assessMs = performance.now() - t1;
      const memAfter = process.memoryUsage().rss;

      expect(discovery.candidates.length).toBeGreaterThan(0);
      expect(status.analysisCompleted).toBe(false);

      const softLimitMs = fileCount <= 100 ? 5_000 : fileCount <= 1000 ? 15_000 : 60_000;
      expect(discoverMs).toBeLessThan(softLimitMs);

      process.stdout.write(
        `${JSON.stringify({
          fileCount,
          discoverMs: Math.round(discoverMs),
          assessMs: Math.round(assessMs),
          examinedPaths: discovery.stats.examinedPaths,
          candidateCount: discovery.stats.candidateCount,
          rssBefore: memBefore,
          rssAfter: memAfter,
        })}\n`,
      );
    },
    120_000,
  );
});

describe('F14.6 orchestration performance (synthetic)', () => {
  it('measures initial refresh vs NO_CHANGE reuse', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-orch-perf-'));
    tempDirs.push(dir);
    fs.mkdirSync(path.join(dir, 'reports'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'model'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'reports/example.sarif'),
      JSON.stringify({
        version: '2.1.0',
        runs: [{ tool: { driver: { name: 'x' } }, results: [] }],
      }),
    );
    fs.writeFileSync(
      path.join(dir, 'model/bookshop.csn.json'),
      JSON.stringify({
        definitions: {
          'demo.Books': {
            kind: 'entity',
            elements: { ID: { key: true, type: 'cds.UUID' }, title: { type: 'cds.String' } },
          },
        },
      }),
    );

    const req = {
      projectRoot: dir,
      projectId: 'orch-perf',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: '2026-12-10T16:00:00.000Z' as const,
      enableAutomaticDiscovery: false,
      config: {
        providers: {
          sarif: { artifactPaths: ['reports/example.sarif'] },
          'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
        },
      },
    };

    const t0 = performance.now();
    const first = refreshIncrementalIntelligenceDeterministic(req);
    const initialMs = performance.now() - t0;

    const t1 = performance.now();
    const second = refreshIncrementalIntelligenceDeterministic({
      ...req,
      sourceSnapshotId: 'snap-2',
    });
    const noChangeMs = performance.now() - t1;

    expect(first.invocations.correlationRuns).toBe(1);
    expect(second.invocations.sarifImports).toBe(0);
    expect(second.invocations.csnImports).toBe(0);
    expect(second.invocations.correlationRuns).toBe(0);
    expect(second.invocations.fingerprintValidations).toBeGreaterThan(0);

    process.stdout.write(
      `${JSON.stringify({
        orchestration: 'initial-vs-no-change',
        initialMs: Math.round(initialMs),
        noChangeMs: Math.round(noChangeMs),
        initialImports:
          first.invocations.sarifImports +
          first.invocations.csnImports +
          first.invocations.odataImports,
        noChangeImports:
          second.invocations.sarifImports +
          second.invocations.csnImports +
          second.invocations.odataImports,
        avoidedCorrelationRuns: first.invocations.correlationRuns - second.invocations.correlationRuns,
        fingerprintValidationsOnNoChange: second.invocations.fingerprintValidations,
      })}\n`,
    );

    // Soft bound only — machines vary; NO_CHANGE should still avoid importer work.
    expect(initialMs).toBeLessThan(30_000);
    expect(noChangeMs).toBeLessThan(15_000);
  });

  it('measures selective SARIF refresh vs full reimport force', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-orch-sel-'));
    tempDirs.push(dir);
    fs.mkdirSync(path.join(dir, 'reports'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'model'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'reports/example.sarif'),
      JSON.stringify({
        version: '2.1.0',
        runs: [{ tool: { driver: { name: 'x' } }, results: [] }],
      }),
    );
    fs.writeFileSync(
      path.join(dir, 'model/bookshop.csn.json'),
      JSON.stringify({
        definitions: {
          'demo.Books': {
            kind: 'entity',
            elements: { ID: { key: true, type: 'cds.UUID' }, title: { type: 'cds.String' } },
          },
        },
      }),
    );

    const req = {
      projectRoot: dir,
      projectId: 'orch-sel',
      sourceSnapshotId: 'snap-1',
      sourceSnapshotContentHash: 'inv-1',
      nowIso: '2026-12-10T16:30:00.000Z' as const,
      enableAutomaticDiscovery: false,
      config: {
        providers: {
          sarif: { artifactPaths: ['reports/example.sarif'] },
          'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
        },
      },
    };

    refreshIncrementalIntelligenceDeterministic(req);

    fs.writeFileSync(
      path.join(dir, 'reports/example.sarif'),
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

    const tSel = performance.now();
    const selective = refreshIncrementalIntelligenceDeterministic({
      ...req,
      sourceSnapshotId: 'snap-sarif',
    });
    const selectiveMs = performance.now() - tSel;

    const tForce = performance.now();
    const forced = refreshIncrementalIntelligenceDeterministic({
      ...req,
      sourceSnapshotId: 'snap-force',
      forceReimport: ['sarif', 'sap-csn'],
      forceRecorrelate: true,
    });
    const forcedMs = performance.now() - tForce;

    expect(selective.invocations.sarifImports).toBe(1);
    expect(selective.invocations.csnImports).toBe(0);
    expect(forced.invocations.sarifImports + forced.invocations.csnImports).toBe(2);

    process.stdout.write(
      `${JSON.stringify({
        orchestration: 'selective-vs-forced',
        selectiveMs: Math.round(selectiveMs),
        forcedMs: Math.round(forcedMs),
        selectiveImports:
          selective.invocations.sarifImports +
          selective.invocations.csnImports +
          selective.invocations.odataImports,
        forcedImports:
          forced.invocations.sarifImports +
          forced.invocations.csnImports +
          forced.invocations.odataImports,
        selectiveCorrelationRuns: selective.invocations.correlationRuns,
        forcedCorrelationRuns: forced.invocations.correlationRuns,
      })}\n`,
    );

    expect(selectiveMs).toBeLessThan(30_000);
    expect(forcedMs).toBeLessThan(30_000);
  });
});
