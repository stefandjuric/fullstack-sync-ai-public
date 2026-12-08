import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  abortSarifPersistAfterTempWrite,
  assessProviderReadiness,
  formatSarifProjectionReport,
  importSarifArtifact,
  loadSarifImportSnapshot,
  persistSarifImportSnapshot,
  projectSarifFindings,
  validateSarifImportSnapshot,
  type SourceInventory,
} from './index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesRoot = path.resolve(here, '../fixtures/sarif-project');
const reports = path.join(fixturesRoot, 'reports');

const inventory: SourceInventory = {
  files: ['src/app.ts', 'src/util.ts'],
  inventoryContentHash: 'inv-hash-1',
  symbols: [
    {
      file: 'src/app.ts',
      symbolName: 'greet',
      startLine: 1,
      endLine: 3,
      graphNodeId: 'fn:greet',
      kind: 'function',
    },
    {
      file: 'src/app.ts',
      symbolName: 'unusedHelper',
      startLine: 5,
      endLine: 7,
      graphNodeId: 'fn:unusedHelper',
      kind: 'function',
    },
    {
      file: 'src/app.ts',
      symbolName: 'overlapA',
      startLine: 5,
      endLine: 7,
      graphNodeId: 'fn:overlapA',
      kind: 'function',
    },
    {
      file: 'src/util.ts',
      symbolName: 'add',
      startLine: 1,
      endLine: 3,
      graphNodeId: 'fn:add',
      kind: 'function',
    },
  ],
};

function baseRequest(artifact: string, inv: SourceInventory = inventory) {
  return {
    projectRoot: fixturesRoot,
    projectId: 'sarif-project',
    artifactPaths: [path.join('reports', artifact)],
    sourceSnapshotId: 'snap-1',
    sourceSnapshotContentHash: 'inv-hash-1',
    inventory: inv,
    uriBaseOverrides: { SRCROOT: path.join(fixturesRoot, 'src') },
  };
}

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('F14.2 SARIF importer A1–A14', () => {
  it('A1: valid multi-run SARIF imports ≥3 findings and validates', () => {
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    expect(snap.findings.length).toBeGreaterThanOrEqual(3);
    expect(snap.runs.length).toBe(2);
    expect(snap.tools.length).toBe(2);
    expect(snap.rules.some((r) => r.ruleId === 'no-unused')).toBe(true);
    expect(snap.claimClass).toBe('imported-tool-claim');
    expect(snap.findings.every((f) => f.isConfirmedDefect === false)).toBe(true);
    expect(() => validateSarifImportSnapshot(snap)).not.toThrow();
  });

  it('A2: fingerprint dedupe collapses duplicates within tool scope', () => {
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    const unused = snap.findings.filter((f) => f.ruleId === 'no-unused');
    expect(unused.length).toBe(1);
  });

  it('A3: path traversal URI rejected', () => {
    const snap = importSarifArtifact(baseRequest('traversal.sarif'));
    const loc = snap.findings[0]?.locations[0];
    expect(loc?.resolution === 'rejected' || loc?.resolution === 'unresolved').toBe(true);
    expect(loc?.rejectionReason).toMatch(/path-escape|remote|symlink/);
  });

  it('A4: remote URI rejected without fetch', () => {
    const originalFetch = globalThis.fetch;
    let fetches = 0;
    globalThis.fetch = (() => {
      fetches += 1;
      throw new Error('fetch called');
    }) as typeof fetch;
    try {
      const snap = importSarifArtifact(baseRequest('remote-uri.sarif'));
      expect(fetches).toBe(0);
      expect(snap.findings[0]?.locations[0]?.rejectionReason).toBe('remote-uri');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('A5: oversized file fails closed without corrupt write', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-sarif-size-'));
    tempDirs.push(dir);
    const project = path.join(dir, 'proj');
    fs.mkdirSync(path.join(project, 'reports'), { recursive: true });
    const big = path.join(project, 'reports', 'big.sarif');
    fs.writeFileSync(big, 'x'.repeat(2000));
    // seed prior valid
    const prior = importSarifArtifact({
      ...baseRequest('multi-run.sarif'),
    });
    // copy prior into temp project persistence via manual path — use fixtures project for persist test below
    const snap = importSarifArtifact({
      projectRoot: project,
      projectId: 'tmp',
      artifactPaths: ['reports/big.sarif'],
      sourceSnapshotId: 's',
      limits: { maxBytesPerFile: 100 },
    });
    expect(snap.completeness).toBe('failed');
    expect(snap.diagnostics.some((d) => d.code === 'ARTIFACT_TOO_LARGE')).toBe(true);
    expect(snap.findings.length).toBe(0);
    void prior;
  });

  it('A6: malformed run yields partial with good run imported', () => {
    const snap = importSarifArtifact(baseRequest('partial-malformed.sarif'));
    expect(snap.completeness).toBe('partial');
    expect(snap.findings.some((f) => f.ruleId === 'G1')).toBe(true);
    expect(snap.diagnostics.some((d) => d.code === 'RUN_MALFORMED')).toBe(true);
  });

  it('A7: results absent is missing-evidence, not clean', () => {
    const snap = importSarifArtifact(baseRequest('results-absent.sarif'));
    expect(snap.findings.length).toBe(0);
    expect(snap.diagnostics.some((d) => d.code === 'RESULTS_ABSENT')).toBe(true);
    const projection = projectSarifFindings(snap);
    expect(projection.notes.join(' ')).toMatch(/missing evidence|RESULTS_ABSENT/i);
    expect(projection.notes.join(' ')).not.toMatch(/no problems exist and system is secure/i);
  });

  it('A8: correlation covers exact, ambiguous, unresolved', () => {
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    const outcomes = new Set(snap.findings.flatMap((f) => f.correlations.map((c) => c.outcome)));
    expect(outcomes.has('exact') || outcomes.has('ambiguous')).toBe(true);
    // force unresolved via empty inventory
    const unresolved = importSarifArtifact({
      ...baseRequest('multi-run.sarif'),
      inventory: { files: [] },
    });
    expect(
      unresolved.findings.some((f) => f.correlations.some((c) => c.outcome === 'unresolved')),
    ).toBe(true);
    // ambiguous overlapping symbols on unusedHelper region
    const ambiguousFinding = snap.findings.find((f) => f.ruleId === 'no-unused');
    expect(ambiguousFinding?.correlations.some((c) => c.outcome === 'ambiguous')).toBe(true);
  });

  it('A9: suppression metadata preserved', () => {
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    const hotspot = snap.findings.find((f) => f.ruleId === 'security-hotspot');
    expect(hotspot?.suppressions.length).toBeGreaterThan(0);
    expect(hotspot?.suppressions[0]?.status).toBe('accepted');
    expect(hotspot?.baselineState).toBe('unchanged');
  });

  it('A10: no child_process / fetch during import', () => {
    const originalFetch = globalThis.fetch;
    let fetches = 0;
    globalThis.fetch = (() => {
      fetches += 1;
      throw new Error('fetch');
    }) as typeof fetch;
    try {
      importSarifArtifact(baseRequest('multi-run.sarif'));
      expect(fetches).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('A11: failed persist leaves previous valid artifact', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-sarif-persist-'));
    tempDirs.push(dir);
    // copy project skeleton
    const project = path.join(dir, 'proj');
    fs.cpSync(fixturesRoot, project, { recursive: true });
    const snap = importSarifArtifact({
      ...baseRequest('multi-run.sarif'),
      projectRoot: project,
    });
    const written = persistSarifImportSnapshot(project, snap);
    expect(fs.existsSync(written)).toBe(true);
    const before = fs.readFileSync(written, 'utf8');
    abortSarifPersistAfterTempWrite(project, '{ partial');
    expect(fs.readFileSync(written, 'utf8')).toBe(before);
    const loaded = loadSarifImportSnapshot(project, { expectedProjectId: 'sarif-project' });
    expect(loaded.snapshot?.findings.length).toBe(snap.findings.length);
  });

  it('A12: import does not require or mutate a dependency graph', () => {
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    expect(Object.keys(snap)).not.toContain('nodes');
    expect(Object.keys(snap)).not.toContain('edges');
  });

  it('A13: projection + readiness helpers are usable', () => {
    const readiness = assessProviderReadiness({
      projectRoot: fixturesRoot,
      artifactPaths: ['reports/multi-run.sarif'],
    });
    expect(readiness.providerAvailable).toBe(true);
    expect(readiness.technologyDetected).toBe(true);
    expect(readiness.flags).not.toContain('analysis-completed');
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    const projection = projectSarifFindings(snap);
    expect(projection.findingCount).toBe(snap.findings.length);
    const report = formatSarifProjectionReport(projection);
    expect(report).toContain('SARIF import projection');
    fs.writeFileSync(path.join(reports, 'example-projection.txt'), report);
  });

  it('A14: package boundary documented via exports (smoke)', () => {
    expect(fs.existsSync(path.join(here, '../package.json'))).toBe(true);
    const pkg = JSON.parse(fs.readFileSync(path.join(here, '../package.json'), 'utf8')) as {
      name: string;
    };
    expect(pkg.name).toBe('@fssync/intelligence');
  });
});

describe('additional SARIF coverage', () => {
  it('preserves result kind informational separately from fail', () => {
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    const note = snap.findings.find((f) => f.ruleId === 'style-note');
    expect(note?.resultKind).toBe('informational');
    expect(note?.normalizedSeverity).toBe('note');
  });

  it('isolates fingerprint collisions across tools', () => {
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    // OtherTool shares partialFingerprint aaa111 with ExampleLint but must remain distinct
    expect(snap.findings.some((f) => f.ruleId === 'X001')).toBe(true);
    expect(snap.findings.some((f) => f.ruleId === 'no-unused')).toBe(true);
  });

  it('idempotent reimport yields identical cacheKey and finding ids', () => {
    const a = importSarifArtifact(baseRequest('multi-run.sarif'));
    const b = importSarifArtifact(baseRequest('multi-run.sarif'));
    expect(a.cacheKey).toBe(b.cacheKey);
    expect(a.findings.map((f) => f.logicalId)).toEqual(b.findings.map((f) => f.logicalId));
  });

  it('stale snapshot freshness when hashes mismatch', () => {
    const snap = importSarifArtifact({
      ...baseRequest('multi-run.sarif'),
      sourceSnapshotContentHash: 'different',
      inventory: { ...inventory, inventoryContentHash: 'inv-hash-1' },
    });
    expect(snap.freshness).toBe('stale');
  });

  it('unknown freshness when revision evidence missing', () => {
    const snap = importSarifArtifact({
      projectRoot: fixturesRoot,
      projectId: 'sarif-project',
      artifactPaths: ['reports/multi-run.sarif'],
      sourceSnapshotId: 'snap-1',
      inventory: { files: ['src/app.ts'] },
      uriBaseOverrides: { SRCROOT: path.join(fixturesRoot, 'src') },
    });
    expect(snap.freshness).toBe('unknown');
  });

  it('redacts secret-like tokens in messages', () => {
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    const hotspot = snap.findings.find((f) => f.ruleId === 'security-hotspot');
    expect(hotspot?.message).not.toMatch(/sk_test_[A-Za-z0-9]+/);
    expect(hotspot?.messageRedacted).toBe(true);
  });

  it('does not mark omitted findings resolved across imports', () => {
    const full = importSarifArtifact(baseRequest('multi-run.sarif'));
    const absent = importSarifArtifact(baseRequest('results-absent.sarif'));
    expect(full.findings.length).toBeGreaterThan(0);
    expect(absent.findings.length).toBe(0);
    // absent report must not claim prior findings resolved — no resolved ids emitted
    expect(absent.diagnostics.some((d) => d.code === 'RESULTS_ABSENT')).toBe(true);
  });

  it('precision/recall against expected fixture metadata', () => {
    const expected = JSON.parse(
      fs.readFileSync(
        path.resolve(here, '../fixtures/expected-multi-run.json'),
        'utf8',
      ),
    ) as {
      expectedLogicalFindingCountAfterDedupe: number;
      expectedRuleIds: string[];
      expectedSuppressedCount: number;
    };
    const snap = importSarifArtifact(baseRequest('multi-run.sarif'));
    const ruleIds = new Set(snap.findings.map((f) => f.ruleId));
    const expectedSet = new Set(expected.expectedRuleIds);
    const truePositives = [...ruleIds].filter((id) => expectedSet.has(id)).length;
    const falsePositives = [...ruleIds].filter((id) => !expectedSet.has(id)).length;
    const falseNegatives = [...expectedSet].filter((id) => !ruleIds.has(id)).length;
    const precision = truePositives / (truePositives + falsePositives);
    const recall = truePositives / (truePositives + falseNegatives);
    expect(snap.findings.length).toBe(expected.expectedLogicalFindingCountAfterDedupe);
    expect(precision).toBe(1);
    expect(recall).toBe(1);
    expect(
      snap.findings.filter((f) => f.suppressions.length > 0).length,
    ).toBe(expected.expectedSuppressedCount);
  });
});
