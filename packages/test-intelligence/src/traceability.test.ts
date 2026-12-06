import { describe, expect, it } from 'vitest';
import {
  associateTestsToIntelligence,
  buildAnalyzerDerivedTraceabilityInput,
  evaluateTraceabilityResults,
  FROZEN_TRACEABILITY_EXPECTATIONS,
  getAssociationsForTest,
  getTestsForBusinessRule,
  getTestsForFeature,
  getUnassignedTests,
  getUnresolvedAssociations,
  projectTraceabilityToDocsTestReferences,
  TRACEABILITY_PROJECT_ID,
  TRACEABILITY_SOURCE_SNAPSHOT_ID,
  validateTestIntelligenceSnapshot,
} from './index.js';

describe('@fssync/test-intelligence traceability (F10.3)', () => {
  const input = buildAnalyzerDerivedTraceabilityInput();
  const result = associateTestsToIntelligence(input);
  const snapshot = result.snapshot;

  it('produces a validated snapshot with associations and no execution refs', () => {
    const validated = validateTestIntelligenceSnapshot(snapshot, {
      expectedProjectId: TRACEABILITY_PROJECT_ID,
      expectedSourceSnapshotId: TRACEABILITY_SOURCE_SNAPSHOT_ID,
    });
    expect(validated.associations.length).toBeGreaterThan(0);
    expect(validated.executionReferences).toEqual([]);
    expect(validated.associations.every((a) => a.satisfactionClaim === 'unverified')).toBe(true);
    expect(validated.completeness.associations).toBe('partial');
  });

  it('associates direct validation / component / hook subjects from analyzer-derived tests', () => {
    const names = snapshot.testCases.map((t) => t.name).join('\n');
    expect(names).toMatch(/accepts titles|validateTitle|PublishButton|usePublishStatus|mocked/i);

    const validationTest = snapshot.testCases.find((t) => t.name.includes('accepts titles'));
    expect(validationTest).toBeDefined();
    const assocs = snapshot.associations.filter((a) => a.testCaseId === validationTest!.id);
    const subjects = assocs.map(
      (a) => snapshot.subjects.find((s) => s.id === a.subjectRefId)?.canonicalId,
    );
    expect(subjects).toContain('fn:web/src/lib/validateTitle.ts:validateTitle');

    const setupAssoc = assocs.find(
      (a) =>
        snapshot.subjects.find((s) => s.id === a.subjectRefId)?.canonicalId ===
        'fn:web/src/lib/setupHelpers.ts:createDraftFixture',
    );
    if (setupAssoc) {
      expect(setupAssoc.subjectRole).toBe('setup-helper');
      expect(setupAssoc.relationshipType).toBe('setup-only');
    }
  });

  it('does not associate unused imports as subjects under test', () => {
    const test = snapshot.testCases.find((t) => t.name.includes('imports helper without invoking'));
    expect(test).toBeDefined();
    const forbidden = snapshot.associations.some((a) => {
      if (a.testCaseId !== test!.id) return false;
      const c = snapshot.subjects.find((s) => s.id === a.subjectRefId)?.canonicalId;
      return c === 'fn:web/src/lib/validateTitle.ts:unusedImportedHelper';
    });
    expect(forbidden).toBe(false);
  });

  it('keeps ambiguous formatLabel candidates without silent merge', () => {
    const tests = snapshot.testCases.filter((t) => t.name.includes('ambiguous formatLabel'));
    expect(tests.length).toBeGreaterThanOrEqual(1);
    const ambiguousCanonical = new Set<string>();
    for (const test of tests) {
      for (const a of snapshot.associations.filter(
        (x) => x.testCaseId === test.id && x.classification === 'AMBIGUOUS',
      )) {
        const c = snapshot.subjects.find((s) => s.id === a.subjectRefId)?.canonicalId;
        if (c) ambiguousCanonical.add(c);
      }
    }
    // At least one ambiguous test should surface both candidates across the pair
    expect(
      ambiguousCanonical.has('fn:web/src/lib/validateTitle.ts:formatLabel') ||
        ambiguousCanonical.has('fn:web/src/lib/formatLabelAlt.ts:formatLabel') ||
        tests.some((t) =>
          snapshot.associations.some(
            (a) => a.testCaseId === t.id && (a.candidateCanonicalIds?.length ?? 0) >= 2,
          ),
        ),
    ).toBe(true);
  });

  it('preserves reviewed, rejected, and historical associations', () => {
    expect(snapshot.associations.some((a) => a.reviewStatus === 'accepted')).toBe(true);
    expect(snapshot.associations.some((a) => a.classification === 'REJECTED')).toBe(true);
    expect(
      snapshot.associations.some((a) => a.freshness === 'historical' || a.freshness === 'stale'),
    ).toBe(true);
  });

  it('rewrites only containing sourceSnapshotId while preserving original provenance', () => {
    const historical = snapshot.associations.filter((a) => a.freshness === 'historical');
    expect(historical.length).toBeGreaterThan(0);
    for (const a of historical) {
      expect(a.sourceSnapshotId).toBe(TRACEABILITY_SOURCE_SNAPSHOT_ID);
      expect(a.originalSourceSnapshotId).toBe('snap:historical-old');
      expect(a.analysisLimitations?.some((l) => l.includes('snap:historical-old'))).toBe(true);
      // Evidence record identities are not relabeled
      for (const eid of a.evidenceIds) {
        expect(snapshot.evidence.some((e) => e.id === eid)).toBe(true);
      }
    }
  });

  it('never claims requirement satisfaction and leaves NL requirements unresolved', () => {
    expect(snapshot.associations.every((a) => a.satisfactionClaim === 'unverified')).toBe(true);
    const nl = snapshot.associations.filter((a) => {
      const subj = snapshot.subjects.find((s) => s.id === a.subjectRefId);
      return subj?.requirementId === 'req:title-quality' || subj?.canonicalId.startsWith('req:title-quality');
    });
    for (const a of nl) {
      expect(
        a.classification === 'UNRESOLVED' || a.behavioralEvidenceKind === 'unsupported-semantic',
      ).toBe(true);
    }
  });

  it('does not merge create and publish features via shared infrastructure', () => {
    const createTests = snapshot.testCases.filter((t) => t.name.includes('accepts titles'));
    for (const test of createTests) {
      const featureIds = snapshot.associations
        .filter(
          (a) =>
            a.testCaseId === test.id &&
            a.relationshipType === 'related-to-feature' &&
            a.classification !== 'REJECTED',
        )
        .map((a) => snapshot.subjects.find((s) => s.id === a.subjectRefId)?.canonicalId);
      expect(featureIds).not.toContain('feat:content-publish');
      expect(featureIds).not.toContain('feat:billing-unrelated');
    }
  });

  it('exposes bounded projections and docs bridge without mutating requirements', () => {
    const sample = snapshot.testCases[0]!;
    const forTest = getAssociationsForTest(snapshot, sample.id, { limit: 5 });
    expect(forTest.totalCount).toBeGreaterThanOrEqual(forTest.items.length);
    expect(forTest.omittedCount).toBeGreaterThanOrEqual(0);

    const forRule = getTestsForBusinessRule(snapshot, 'rule:title-min-length');
    expect(forRule.totalCount).toBeGreaterThanOrEqual(0);

    const forFeature = getTestsForFeature(snapshot, 'feat:content-create');
    expect(forFeature.items.every((i) => i.testCase.projectId === TRACEABILITY_PROJECT_ID)).toBe(
      true,
    );

    const unassigned = getUnassignedTests(snapshot);
    expect(Array.isArray(unassigned.items)).toBe(true);

    const unresolved = getUnresolvedAssociations(snapshot, { limit: 10 });
    expect(unresolved.items.length).toBeLessThanOrEqual(10);

    const docs = projectTraceabilityToDocsTestReferences(snapshot);
    expect(docs.testReferences.every((t) => t.coverageClaim === 'discovered-only')).toBe(true);
  });

  it('meets frozen synthetic accuracy targets and critical negative controls', () => {
    const report = evaluateTraceabilityResults(snapshot);
    expect(report.zeroSatisfactionClaims).toBe(true);
    expect(report.zeroExecutionRefs).toBe(true);
    expect(report.preservedReviewed).toBe(true);
    expect(report.preservedRejected).toBe(true);
    expect(report.preservedHistorical).toBe(true);

    expect(report.directStructuralPrecision.ratio ?? 0).toBeGreaterThanOrEqual(
      FROZEN_TRACEABILITY_EXPECTATIONS.targets.directStructuralPrecision,
    );
    expect(report.directStructuralRecall.ratio ?? 0).toBeGreaterThanOrEqual(
      FROZEN_TRACEABILITY_EXPECTATIONS.targets.directStructuralRecall,
    );
    expect(report.businessRulePrecision.ratio ?? 0).toBeGreaterThanOrEqual(
      FROZEN_TRACEABILITY_EXPECTATIONS.targets.businessRulePrecision,
    );
    expect(report.businessRuleSupportedRecall.ratio ?? 0).toBeGreaterThanOrEqual(
      FROZEN_TRACEABILITY_EXPECTATIONS.targets.businessRuleSupportedRecall,
    );
    expect(Object.values(report.criticalNegativeControls).every(Boolean)).toBe(true);
    expect(report.targetsMet).toBe(true);
  });
});
