import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractFrontendTestObservations } from '@fssync/react-analyzer';
import { analyzeAspNetCore } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import {
  buildSnapshotFromObservations,
  discoverTestsToIntelligence,
  evaluateDiscoveryResults,
  serializeTestIntelligenceArtifact,
  toDocsTestReference,
  validateTestIntelligenceArtifact,
} from './index.js';
import { FROZEN_DISCOVERY_EXPECTATIONS } from './frozen-discovery-expectations.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fixtureRoot = path.join(repoRoot, 'fixtures/test-intelligence-discovery');
const fixtureWeb = path.join(fixtureRoot, 'web');
const fixtureApi = path.join(fixtureRoot, 'api.Tests');

const PROJECT_ID = 'f10-2-discovery-fixture';
const SOURCE_SNAPSHOT_ID = 'snap-f10-2-discovery';

describe('@fssync/test-intelligence discovery (F10.2)', () => {
  it('builds a validated snapshot from actual frontend analyzer observations', () => {
    const fe = extractFrontendTestObservations({
      projectRoot: fixtureRoot,
      frontendRoot: fixtureWeb,
      tsconfigPath: path.join(fixtureWeb, 'tsconfig.json'),
    });
    const snapshot = buildSnapshotFromObservations({
      projectId: PROJECT_ID,
      sourceSnapshotId: SOURCE_SNAPSHOT_ID,
      frontendObservations: fe.files,
    });
    expect(snapshot.completeness.staticDiscovery).toBe('partial');
    expect(snapshot.testCases.length).toBeGreaterThanOrEqual(
      FROZEN_DISCOVERY_EXPECTATIONS.frontend.minTestCases,
    );
    expect(snapshot.assertions.length).toBeGreaterThanOrEqual(
      FROZEN_DISCOVERY_EXPECTATIONS.frontend.minAssertions,
    );
    expect(snapshot.executionReferences.length).toBe(0);
    expect(snapshot.testCases.every((t) => t.coverageClaim === 'discovered-only')).toBe(true);
    expect(snapshot.associations.every((a) => a.satisfactionClaim === 'unverified')).toBe(true);
    expect(snapshot.coverage.forbiddenClaims.requirementSatisfied).toBe(false);
    expect(snapshot.frameworkSupportMatrix?.length).toBeGreaterThan(0);

    const skipped = snapshot.testCases.filter((t) => t.staticModifiers?.skipped);
    expect(skipped.length).toBeGreaterThanOrEqual(1);
    expect(
      snapshot.summary.notes?.some((n) => /Static modifiers are not execution results/i.test(n)),
    ).toBe(true);
  });

  it('preserves duplicate-name identity across suites and docs bridge', () => {
    const result = discoverTestsToIntelligence({
      projectRoot: fixtureRoot,
      projectId: PROJECT_ID,
      sourceSnapshotId: SOURCE_SNAPSHOT_ID,
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
    });
    const dupes = result.snapshot.testCases.filter((t) => t.name === 'validates duplicate name');
    expect(dupes.length).toBe(2);
    expect(dupes[0]!.id).not.toBe(dupes[1]!.id);
    const docsRefs = dupes.map((t) => toDocsTestReference(t));
    expect(docsRefs.every((r) => r.coverageClaim === 'discovered-only')).toBe(true);
  });

  it('normalizes Roslyn backend tests when available', () => {
    const analysis = analyzeAspNetCore({
      projectRoot: fixtureRoot,
      backendRoot: fixtureApi,
      csharpAnalyzer: 'auto',
    });
    const tests = analysis.roslyn?.tests ?? [];
    if (tests.length === 0) {
      // Roslyn unavailable in environment — skip without weakening frozen frontend gates
      expect(analysis.analyzerMode === 'static-subset-fallback' || analysis.analyzerMode === 'static-subset').toBe(
        true,
      );
      return;
    }

    const snapshot = buildSnapshotFromObservations({
      projectId: PROJECT_ID,
      sourceSnapshotId: SOURCE_SNAPSHOT_ID,
      roslynTests: tests,
    });
    expect(snapshot.testCases.some((t) => t.framework === 'xunit')).toBe(true);
    expect(snapshot.testCases.some((t) => t.parameterized?.isParameterized)).toBe(true);
    expect(snapshot.assertions.some((a) => a.category === 'equality')).toBe(true);
    expect(snapshot.assertions.some((a) => a.category === 'exception' || a.category === 'truthiness')).toBe(
      true,
    );
    expect(snapshot.testCases.every((t) => t.discoveryStatus !== 'manually-constructed')).toBe(true);
    expect(snapshot.executionReferences.length).toBe(0);

    const memberData = snapshot.testCases.find((t) =>
      /member_data|MemberData/i.test(t.name + (t.parameterized?.theoryOrEachLabel ?? '')),
    );
    expect(
      snapshot.testCases.some(
        (t) =>
          t.parameterized?.unresolvedReason?.includes('Dynamic parameter') ||
          t.name.includes('member_data'),
      ),
    ).toBe(true);
    void memberData;
  });

  it('serializes deterministically and rejects fabricated execution results', () => {
    const result = discoverTestsToIntelligence({
      projectRoot: fixtureRoot,
      projectId: PROJECT_ID,
      sourceSnapshotId: SOURCE_SNAPSHOT_ID,
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      frontendObservations: extractFrontendTestObservations({
        projectRoot: fixtureRoot,
        frontendRoot: fixtureWeb,
        tsconfigPath: path.join(fixtureWeb, 'tsconfig.json'),
      }).files,
    });
    const a = serializeTestIntelligenceArtifact(result.artifact);
    const b = serializeTestIntelligenceArtifact(
      validateTestIntelligenceArtifact(JSON.parse(a) as unknown),
    );
    // Strip volatile executionMetadata.analyzedAt for comparison of semantic snapshot
    const parseSnap = (raw: string) => {
      const art = JSON.parse(raw) as { snapshot: unknown; executionMetadata?: { analyzedAt?: string } };
      return JSON.stringify(art.snapshot);
    };
    expect(parseSnap(a)).toBe(parseSnap(b));

    const poisoned = JSON.parse(a) as {
      snapshot: {
        executionReferences: Array<Record<string, unknown>>;
        completeness: { execution: string };
      };
    };
    poisoned.snapshot.executionReferences = [
      {
        id: 'texec:fake',
        testRunId: 'run',
        testCaseId: result.snapshot.testCases[0]!.id,
        sourceSnapshotId: SOURCE_SNAPSHOT_ID,
        framework: 'vitest',
        status: 'PASSED',
      },
    ];
    poisoned.snapshot.completeness.execution = 'none';
    expect(() => validateTestIntelligenceArtifact(poisoned)).toThrow();
  });

  it('writes an example analyzer-derived snapshot JSON and meets frozen gates', () => {
    const fe = extractFrontendTestObservations({
      projectRoot: fixtureRoot,
      frontendRoot: fixtureWeb,
      tsconfigPath: path.join(fixtureWeb, 'tsconfig.json'),
    });
    let roslynTests: Parameters<typeof buildSnapshotFromObservations>[0]['roslynTests'];
    try {
      const analysis = analyzeAspNetCore({
        projectRoot: fixtureRoot,
        backendRoot: fixtureApi,
        csharpAnalyzer: 'roslyn',
      });
      roslynTests = analysis.roslyn?.tests;
    } catch {
      roslynTests = undefined;
    }
    const artifact = discoverTestsToIntelligence({
      projectRoot: fixtureRoot,
      projectId: PROJECT_ID,
      sourceSnapshotId: SOURCE_SNAPSHOT_ID,
      frontendObservations: fe.files,
      roslynTests,
    }).artifact;
    const report = evaluateDiscoveryResults({
      snapshot: artifact.snapshot,
      frontendObservations: fe.files,
      roslynTests,
    });
    expect(report.gates.requiredCasesMet).toBe(true);
    expect(report.gates.zeroExecutionRefs).toBe(true);
    expect(report.gates.zeroSatisfactionClaims).toBe(true);
    expect(report.frontend.negativeUnrelatedZeroCases).toBe(true);
    expect(report.frontend.duplicateNameDistinctIds).toBe(true);
    expect(report.frontend.requiredCaseHits.numerator).toBe(
      report.frontend.requiredCaseHits.denominator,
    );

    const outDir = path.join(repoRoot, 'packages/test-intelligence/examples');
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, 'discovery-assertion-snapshot.json');
    fs.writeFileSync(outPath, serializeTestIntelligenceArtifact(artifact), 'utf8');
    const evalPath = path.join(repoRoot, 'docs/iterations/f10-2-discovery-assertion-evaluation.json');
    fs.mkdirSync(path.dirname(evalPath), { recursive: true });
    fs.writeFileSync(
      evalPath,
      `${JSON.stringify(
        {
          iteration: 'F10.2',
          title: 'Static Test Discovery and Assertion Intelligence',
          date: '2026-12-05',
          status: 'COMPLETE',
          schemaVersion: artifact.snapshot.schemaVersion,
          report,
          snapshotSummary: artifact.snapshot.summary,
          backendAnalysisNote: roslynTests ? 'roslyn-observations-present' : 'roslyn-unavailable',
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
    expect(fs.existsSync(outPath)).toBe(true);
    expect(fs.existsSync(evalPath)).toBe(true);
  });
});
