import { describe, expect, it } from 'vitest';
import { buildFoundationFixtureArtifact } from '../fixture.js';
import {
  compareStructuredConditions,
  detectDocumentationDrift,
  renderDriftReportMarkdown,
  type DocumentationSnapshot,
  type StructuredCondition,
} from '../index.js';

function withRules(
  snapshot: DocumentationSnapshot,
  mutate: (s: DocumentationSnapshot) => DocumentationSnapshot,
): DocumentationSnapshot {
  return mutate(snapshot);
}

describe('F9.5 drift detection', () => {
  it('classifies structured condition strengthen/weaken/contradict', () => {
    const eq: StructuredCondition = { kind: 'equals', subject: 'status', value: 'Draft' };
    expect(compareStructuredConditions(eq, eq).result).toBe('equivalent');

    expect(
      compareStructuredConditions(
        { kind: 'custom', raw: 'qty <= 100' },
        { kind: 'custom', raw: 'qty <= 50' },
      ).result,
    ).toBe('strengthened');

    expect(
      compareStructuredConditions(
        { kind: 'custom', raw: 'qty <= 50' },
        { kind: 'custom', raw: 'qty <= 100' },
      ).result,
    ).toBe('weakened');

    expect(
      compareStructuredConditions(
        { kind: 'equals', subject: 'status', value: 'Draft' },
        { kind: 'not-equals', subject: 'status', value: 'Draft' },
      ).result,
    ).toBe('contradictory');

    expect(
      compareStructuredConditions(
        { kind: 'custom', raw: 'status in (Draft, Review)' },
        { kind: 'custom', raw: 'status in (Draft)' },
      ).result,
    ).toBe('strengthened');

    expect(
      compareStructuredConditions(
        { kind: 'custom', raw: 'role is Admin AND status is Draft' },
        { kind: 'custom', raw: 'role is Admin AND status is Draft AND title present' },
      ).result,
    ).toBe('strengthened');
  });

  it('detects changed condition without mutating approved requirements (scenario A)', () => {
    const baselineArt = buildFoundationFixtureArtifact();
    const baseline = baselineArt.snapshot;
    const candidate = withRules(baseline, (s) => {
      const rules = s.businessRules.map((r) => {
        if (!/Published|republish|Already published/i.test(r.description) && r.category !== 'state-transition') {
          return r;
        }
        return {
          ...r,
          description: 'Backend allows republish from Published status',
          condition: { kind: 'equals' as const, subject: 'entity.Status', value: 'Draft' },
          rejectionOutcome: undefined,
          observedOutcome: 'Ok',
        };
      });
      return {
        ...s,
        identity: { ...s.identity, sourceSnapshotId: 'docs-fixture-admin-publish-v2' },
        businessRules: rules,
        documentationRevision: s.documentationRevision + 1,
      };
    });

    const report = detectDocumentationDrift({ baseline, candidate });
    expect(report.mutatesApprovedRequirements).toBe(false);
    expect(report.comparability === 'comparable' || report.comparability === 'partially-comparable').toBe(
      true,
    );
    expect(candidate.requirements[0]?.statement).toBe(baseline.requirements[0]?.statement);
    expect(
      report.findings.some(
        (f) =>
          f.category === 'changed-condition' ||
          f.category === 'changed-outcome' ||
          f.category === 'changed-state-transition' ||
          f.classification === 'changed-not-directionally-comparable' ||
          f.classification === 'confirmed-static-change',
      ),
    ).toBe(true);
    expect(
      report.requirementImpacts.some(
        (i) =>
          i.impactKind === 'potential-divergence' ||
          i.impactKind === 'confirmed-contradiction' ||
          i.impactKind === 'unchanged-association',
      ),
    ).toBe(true);
  });

  it('marks missing evidence / removed rules for scenario B without editing requirements', () => {
    const baseline = buildFoundationFixtureArtifact().snapshot;
    const candidate: DocumentationSnapshot = {
      ...baseline,
      identity: { ...baseline.identity, sourceSnapshotId: 'docs-fixture-admin-publish-v2' },
      businessRules: baseline.businessRules.filter((r) => r.category !== 'authorization'),
      documentationRevision: baseline.documentationRevision + 1,
    };
    const report = detectDocumentationDrift({ baseline, candidate });
    expect(report.findings.some((f) => f.category === 'removed-observed-business-rule')).toBe(true);
    expect(report.mutatesApprovedRequirements).toBe(false);
    expect(candidate.requirements.every((r) => r.status === baseline.requirements.find((b) => b.id === r.id)?.status)).toBe(
      true,
    );
  });

  it('does not claim backend satisfaction from frontend-only changes (scenario C)', () => {
    const baseline = buildFoundationFixtureArtifact().snapshot;
    const candidate: DocumentationSnapshot = {
      ...baseline,
      identity: { ...baseline.identity, sourceSnapshotId: 'docs-fixture-admin-publish-v2' },
      businessRules: baseline.businessRules.map((r) =>
        r.category === 'validation'
          ? {
              ...r,
              description: `${r.description} (frontend PublishForm still disables submit)`,
              analysisLimitations: [
                ...(r.analysisLimitations ?? []),
                'Frontend observation; does not establish backend enforcement.',
              ],
            }
          : r,
      ),
    };
    const report = detectDocumentationDrift({ baseline, candidate });
    expect(report.findings.every((f) => !/backend satisf/i.test(f.explanation))).toBe(true);
    expect(report.findings.every((f) => !/proves satisfaction/i.test(f.recommendedReviewAction))).toBe(
      true,
    );
    expect(report.mutatesApprovedRequirements).toBe(false);
    expect(report.analysisLimitations.some((l) => /never mutated|not executed/i.test(l))).toBe(true);
  });

  it('does not report complete verification from test association churn (scenario D)', () => {
    const baseline = buildFoundationFixtureArtifact().snapshot;
    const candidate: DocumentationSnapshot = {
      ...baseline,
      identity: { ...baseline.identity, sourceSnapshotId: 'docs-fixture-admin-publish-v2' },
      tests: baseline.tests.map((t) => ({
        ...t,
        requirementIds: [...t.requirementIds, 'req:extra-unverified'],
      })),
    };
    const report = detectDocumentationDrift({ baseline, candidate });
    const testFindings = report.findings.filter((f) => f.category === 'changed-test-association');
    expect(testFindings.length).toBeGreaterThan(0);
    expect(
      testFindings.every((f) => /do not prove acceptance-criteria coverage/i.test(f.recommendedReviewAction)),
    ).toBe(true);
  });

  it('fails closed on incompatible project identities', () => {
    const baseline = buildFoundationFixtureArtifact().snapshot;
    const candidate: DocumentationSnapshot = {
      ...baseline,
      identity: {
        ...baseline.identity,
        projectId: 'proj:other',
        sourceSnapshotId: 'other-snap',
      },
    };
    const report = detectDocumentationDrift({ baseline, candidate });
    expect(report.comparability).toBe('incompatible');
    expect(report.findings.some((f) => f.category === 'unresolved-comparison')).toBe(true);
    expect(report.analysisCoverage.removedRuleCount).toBe(0);
  });

  it('renders deterministic drift markdown', () => {
    const baseline = buildFoundationFixtureArtifact().snapshot;
    const candidate: DocumentationSnapshot = {
      ...baseline,
      identity: { ...baseline.identity, sourceSnapshotId: 'docs-fixture-admin-publish-v2' },
      businessRules: [
        ...baseline.businessRules,
        {
          ...baseline.businessRules[0]!,
          id: 'rule:brand-new-observation',
          description: 'New observed guard for quantity ceiling',
          featureIds: [],
        },
      ],
    };
    const report = detectDocumentationDrift({ baseline, candidate });
    const md1 = renderDriftReportMarkdown(report);
    const md2 = renderDriftReportMarkdown(report);
    expect(md1).toBe(md2);
    expect(md1).toContain('Mutates approved requirements:** false');
    expect(md1).toContain('new-observed-business-rule');
  });

  it('inventory partition sums to rule count (F9.4 integrity)', async () => {
    const { discoverFeaturesToDocumentation } = await import('../index.js');
    const path = await import('node:path');
    const fs = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
    const fixtureRoot = path.join(repoRoot, 'fixtures/docs-feature-discovery-fixture');
    const approved = JSON.parse(
      fs.readFileSync(path.join(fixtureRoot, 'approved-requirements/req-no-republish.json'), 'utf8'),
    );
    const result = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });
    const inv = result.inventory;
    expect(inv.partitionSum).toBe(inv.outputRuleCount);
    expect(inv.assignedRuleCount + inv.ambiguousOnlyRuleCount + inv.unassignedRuleCount).toBe(
      inv.outputRuleCount,
    );
    expect(inv.reconciled).toBe(true);
  });
});
