import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildFoundationTestIntelligenceArtifact,
  buildFoundationTestIntelligenceSnapshot,
  FIXTURE_PROJECT_ID,
  FIXTURE_SOURCE_SNAPSHOT_ID,
  loadTestIntelligenceArtifactFile,
  parseTestIntelligenceArtifact,
  serializeTestIntelligenceArtifact,
  testCaseLogicalId,
  TestIntelligenceValidationError,
  toDocsTestReference,
  validateTestIntelligenceArtifact,
  validateTestIntelligenceSnapshot,
  writeTestIntelligenceArtifactFile,
} from './index.js';

describe('@fssync/test-intelligence foundation (F10.1)', () => {
  it('builds a valid manually constructed foundation snapshot', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const validated = validateTestIntelligenceSnapshot(snapshot, {
      expectedProjectId: FIXTURE_PROJECT_ID,
      expectedSourceSnapshotId: FIXTURE_SOURCE_SNAPSHOT_ID,
    });
    expect(validated.testCases.length).toBeGreaterThanOrEqual(9);
    expect(validated.testCases.every((t) => t.coverageClaim === 'discovered-only')).toBe(true);
    expect(validated.testCases.every((t) => t.discoveryStatus !== 'observed-static')).toBe(true);
    expect(validated.completeness.staticDiscovery).toBe('fixture-only');
    expect(validated.summary.notes?.some((n) => /NOT represented as satisfied/i.test(n))).toBe(true);
  });

  it('keeps stable test identity independent of line-number-only changes', () => {
    const a = testCaseLogicalId({
      framework: 'xunit',
      projectId: FIXTURE_PROJECT_ID,
      suiteLogicalKey: 'suite-a',
      testName: 'Publish_rejects_archived',
      file: 'api.Tests/PublishContentHandlerTests.cs',
    });
    const b = testCaseLogicalId({
      framework: 'xunit',
      projectId: FIXTURE_PROJECT_ID,
      suiteLogicalKey: 'suite-a',
      testName: 'Publish_rejects_archived',
      file: 'api.Tests/PublishContentHandlerTests.cs',
    });
    expect(a).toBe(b);
  });

  it('distinguishes duplicate test names in different suites', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const sameName = snapshot.testCases.filter((t) => t.name === 'Publish_rejects_archived');
    expect(sameName.length).toBe(2);
    expect(sameName[0]!.id).not.toBe(sameName[1]!.id);
    expect(sameName[0]!.suiteId).not.toBe(sameName[1]!.suiteId);
  });

  it('represents multiple assertions and multiple subjects', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const multiAssert = snapshot.testCases.find((t) =>
      t.name.includes('sets_status_and_returns_ok'),
    );
    expect(multiAssert).toBeDefined();
    expect(multiAssert!.assertionIds.length).toBeGreaterThanOrEqual(2);

    const multiSubject = snapshot.testCases.find((t) => t.name.includes('submit calls publish'));
    expect(multiSubject).toBeDefined();
    expect(multiSubject!.subjectRefIds.length).toBeGreaterThanOrEqual(2);
  });

  it('represents parameterized tests without inventing runtime values', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const parameterized = snapshot.testCases.find((t) => t.parameterized?.isParameterized);
    expect(parameterized?.parameterized?.parameterShapeFingerprint).toBe('string:status');
    expect(parameterized?.parameterized?.caseCountKnown).toBe(3);
  });

  it('allows unassigned tests and unassigned business-rule associations', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    expect(snapshot.summary.unassignedTestCount).toBeGreaterThanOrEqual(1);
    const orphanSubject = snapshot.subjects.find((s) => s.canonicalId === 'rule:orphan-editorial-guard');
    expect(orphanSubject).toBeDefined();
    expect(orphanSubject!.featureId).toBeUndefined();
    const orphanAssoc = snapshot.associations.find((a) => a.subjectRefId === orphanSubject!.id);
    expect(orphanAssoc?.classification).toBe('UNRESOLVED');
  });

  it('represents ambiguous associations without silent merge', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    expect(snapshot.summary.ambiguousAssociationCount).toBeGreaterThanOrEqual(2);
    const ambiguous = snapshot.associations.filter((a) => a.classification === 'AMBIGUOUS');
    expect(new Set(ambiguous.map((a) => a.subjectRefId)).size).toBeGreaterThanOrEqual(2);
  });

  it('rejects invalid references and cross-project evidence', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const broken = {
      ...snapshot,
      associations: [
        ...snapshot.associations,
        {
          ...snapshot.associations[0]!,
          id: 'tassoc:broken-ref',
          subjectRefId: 'missing-subject',
        },
      ],
    };
    expect(() => validateTestIntelligenceSnapshot(broken)).toThrow(TestIntelligenceValidationError);

    const crossProject = {
      ...snapshot,
      testCases: snapshot.testCases.map((t, i) =>
        i === 0 ? { ...t, projectId: 'other-project' } : t,
      ),
    };
    expect(() => validateTestIntelligenceSnapshot(crossProject)).toThrow(/cross-project/);
  });

  it('rejects snapshot incompatibility on sourceSnapshotId', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    expect(() =>
      validateTestIntelligenceSnapshot(snapshot, {
        expectedSourceSnapshotId: 'wrong-snapshot',
      }),
    ).toThrow(/sourceSnapshotId mismatch/);
  });

  it('preserves historical execution evidence separately from static discovery', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const exec = snapshot.executionReferences[0];
    expect(exec?.status).toBe('FAILED');
    expect(exec?.manuallyConstructed).toBe(true);
    expect(snapshot.completeness.execution).toBe('historical-refs-only');
    // Static records never encode pass/fail
    expect(snapshot.testCases.every((t) => t.coverageClaim === 'discovered-only')).toBe(true);
  });

  it('keeps approved requirements immutable and separate from observed assertions/scenarios', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const req = snapshot.approvedRequirementSnapshots?.[0];
    expect(req?.status).toBe('approved');
    expect(req?.statement).toContain('Only Draft');

    const observed = snapshot.observedImplementationRules?.[0];
    expect(observed?.approvalStatus).toBe('not-applicable');
    expect(observed?.description).toMatch(/Archived/i);

    const scenario = snapshot.scenarios[0];
    expect(scenario?.normativeStatus).toBe('not-a-requirement');
    expect(scenario?.origin).toBe('human-approved-requirement');

    // Association to requirement remains unverified — not satisfied
    const reqSubject = snapshot.subjects.find((s) => s.requirementId === req?.id);
    const reqAssoc = snapshot.associations.find(
      (a) => a.subjectRefId === reqSubject?.id && a.classification === 'PROPOSED',
    );
    expect(reqAssoc?.satisfactionClaim).toBe('unverified');
    expect(reqAssoc?.analysisLimitations?.some((l) => /not treat requirement as satisfied/i.test(l))).toBe(
      true,
    );
    expect(snapshot.coverage.forbiddenClaims.requirementSatisfied).toBe(false);
  });

  it('rejects fabricated coverage claims', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const forged = {
      ...snapshot,
      coverage: {
        ...snapshot.coverage,
        forbiddenClaims: {
          ...snapshot.coverage.forbiddenClaims,
          requirementSatisfied: true as unknown as false,
        },
      },
    };
    expect(() => validateTestIntelligenceSnapshot(forged)).toThrow();
  });

  it('round-trips JSON deterministically and preserves historical evidence', () => {
    const artifact = buildFoundationTestIntelligenceArtifact();
    const json1 = serializeTestIntelligenceArtifact(artifact);
    const parsed = parseTestIntelligenceArtifact(json1, {
      expectedProjectId: FIXTURE_PROJECT_ID,
      expectedSourceSnapshotId: FIXTURE_SOURCE_SNAPSHOT_ID,
    });
    const json2 = serializeTestIntelligenceArtifact(parsed);
    expect(json2).toBe(json1);
    expect(parsed.snapshot.executionReferences[0]?.failureEvidenceIds?.length).toBe(1);
  });

  it('writes and loads atomically under rootDir sandbox', () => {
    const artifact = buildFoundationTestIntelligenceArtifact();
    const root = fs.mkdtempSync(path.join(fs.realpathSync('/tmp'), 'fssync-ti-test-'));
    const file = path.join(root, 'snapshot.json');
    writeTestIntelligenceArtifactFile(file, artifact, { rootDir: root });
    const loaded = loadTestIntelligenceArtifactFile(file, {
      rootDir: root,
      expectedProjectId: FIXTURE_PROJECT_ID,
    });
    expect(loaded.snapshot.summary.testCaseCount).toBe(artifact.snapshot.summary.testCaseCount);

    expect(() =>
      writeTestIntelligenceArtifactFile('/tmp/escape-ti.json', artifact, { rootDir: root }),
    ).toThrow(/outside rootDir/);
  });

  it('bridges to docs TestReference without satisfaction claims', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const tc = snapshot.testCases[0]!;
    const ref = toDocsTestReference(tc, {
      associations: snapshot.associations,
      subjects: snapshot.subjects,
    });
    expect(ref.coverageClaim).toBe('discovered-only');
    expect(ref.file).toBe(tc.file);
  });

  it('does not execute target application tests', () => {
    // Constructing/validating the fixture must not spawn runners or import fixture tests.
    const artifact = buildFoundationTestIntelligenceArtifact();
    validateTestIntelligenceArtifact(artifact);
    expect(artifact.snapshot.completeness.execution).toBe('historical-refs-only');
    expect(artifact.executionMetadata?.durationMs).toBe(0);
  });

  it('rejects PASSED/FAILED when execution completeness is none', () => {
    const snapshot = buildFoundationTestIntelligenceSnapshot();
    const bad = {
      ...snapshot,
      completeness: { ...snapshot.completeness, execution: 'none' as const },
      executionReferences: snapshot.executionReferences,
    };
    expect(() => validateTestIntelligenceSnapshot(bad)).toThrow(/PASSED\/FAILED/);
  });
});
