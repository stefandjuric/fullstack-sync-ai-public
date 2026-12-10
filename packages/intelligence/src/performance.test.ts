import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assessProviderLifecycleDeterministic,
  discoverProviderArtifacts,
  importSarifArtifact,
  persistSarifImportSnapshot,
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
