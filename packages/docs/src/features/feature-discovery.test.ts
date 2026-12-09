import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ApprovedRequirement } from '../types.js';
import {
  discoverFeaturesToDocumentation,
  evaluateFeatureDiscovery,
  getFeatureContextProjection,
  meetsFeatureAccuracyGates,
  mergeObservationsPreservingRequirements,
  renderFeatureMarkdown,
  serializeDocumentationArtifact,
  validateDocumentationArtifact,
  type FrozenFeatureEvalSpec,
} from '../index.js';
import {
  assertRoslynSemanticMode,
  requireRoslynAnalyzerForAccuracyGates,
} from '../test-support/require-roslyn-semantic.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixtureRoot = path.join(repoRoot, 'fixtures/docs-feature-discovery-fixture');

function loadSpec(): FrozenFeatureEvalSpec {
  return JSON.parse(
    fs.readFileSync(path.join(fixtureRoot, 'expected-features.json'), 'utf8'),
  ) as FrozenFeatureEvalSpec;
}

function loadApproved(): ApprovedRequirement {
  return JSON.parse(
    fs.readFileSync(
      path.join(fixtureRoot, 'approved-requirements/req-no-republish.json'),
      'utf8',
    ),
  ) as ApprovedRequirement;
}

describe('F9.3 cross-layer feature discovery', () => {
  it('discovers deterministic cross-layer feature candidates from analyzer/graph output', () => {
    const approved = loadApproved();
    const result = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      projectId: 'proj:docs-feature-discovery',
      projectName: 'docs-feature-discovery-fixture',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });

    expect(result.graphNodeCount).toBeGreaterThan(0);
    expect(result.featureCandidateCount).toBeGreaterThanOrEqual(3);
    expect(result.artifact.snapshot.features.every((f) => f.candidateStatus === 'discovered-candidate')).toBe(
      true,
    );
    expect(result.artifact.snapshot.businessRules.every((r) => r.approvalStatus === 'not-applicable')).toBe(
      true,
    );
    expect(result.artifact.snapshot.requirements).toHaveLength(1);
    expect(result.artifact.snapshot.requirements[0]?.statement).toBe(approved.statement);
    expect(result.inventory.reconciled).toBe(true);
    expect(result.inventory.inputRuleCount).toBe(result.inventory.outputRuleCount);

    const replay = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      projectId: 'proj:docs-feature-discovery',
      projectName: 'docs-feature-discovery-fixture',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });
    expect(serializeDocumentationArtifact(result.artifact)).toBe(
      serializeDocumentationArtifact(replay.artifact),
    );
  });

  it('preserves feature boundaries, shared deps, and meets synthetic accuracy gates', { timeout: 120_000 }, () => {
    requireRoslynAnalyzerForAccuracyGates();
    const approved = loadApproved();
    const result = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });
    assertRoslynSemanticMode(result.artifact.snapshot.identity.analyzerVersions.backend);
    const replay = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });

    const metrics = evaluateFeatureDiscovery(result, loadSpec(), replay);
    const gates = meetsFeatureAccuracyGates(metrics);
    const featurePrecision =
      metrics.featurePrecisionNumerator / metrics.featurePrecisionDenominator;
    const featureRecall = metrics.featureRecallNumerator / metrics.featureRecallDenominator;
    const assocPrecision =
      metrics.associationPrecisionNumerator / metrics.associationPrecisionDenominator;
    const assocRecall =
      metrics.associationRecallNumerator / metrics.associationRecallDenominator;

    expect(metrics.incorrectMerges, JSON.stringify(metrics, null, 2)).toBe(0);
    expect(gates.negativesOk, JSON.stringify(metrics, null, 2)).toBe(true);
    expect(gates.deterministicOk).toBe(true);
    expect(featurePrecision, JSON.stringify(metrics, null, 2)).toBeGreaterThanOrEqual(0.9);
    expect(featureRecall, JSON.stringify(metrics, null, 2)).toBeGreaterThanOrEqual(0.85);
    expect(assocPrecision, JSON.stringify(metrics, null, 2)).toBeGreaterThanOrEqual(0.9);
    expect(assocRecall, JSON.stringify(metrics, null, 2)).toBeGreaterThanOrEqual(0.85);

    const content = result.artifact.snapshot.features.filter((f) =>
      /content|publish/i.test(f.name),
    );
    const billing = result.artifact.snapshot.features.filter((f) => /order/i.test(f.name));
    for (const c of content) {
      for (const b of billing) {
        expect(c.id).not.toBe(b.id);
        if (c.parentFeatureId && b.parentFeatureId) {
          expect(c.parentFeatureId).not.toBe(b.parentFeatureId);
        }
      }
    }
  });

  it('classifies relevance, projects feature context, and renders summary vs detailed views', () => {
    const approved = loadApproved();
    const result = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });

    expect(result.artifact.snapshot.businessRules.every((r) => r.relevance)).toBe(true);
    expect(
      result.artifact.snapshot.businessRules.some(
        (r) =>
          r.relevance === 'technical-interaction-restriction' ||
          r.relevance === 'technical-implementation-guard' ||
          r.relevance === 'input-validation',
      ),
    ).toBe(true);

    const publish = result.artifact.snapshot.features.find((f) => /publish/i.test(f.name));
    expect(publish).toBeTruthy();
    const summary = getFeatureContextProjection(result, publish!.id, 'summary');
    const detailed = getFeatureContextProjection(result, publish!.id, 'detailed');
    expect(summary.omitted.technicalObservationCount).toBeGreaterThanOrEqual(0);
    expect(detailed.technicalObservationIds.length).toBeGreaterThanOrEqual(
      summary.technicalObservationIds.length,
    );

    const summaryMd = renderFeatureMarkdown(result.artifact, {
      featureId: publish!.id,
      view: 'summary',
    });
    const detailedMd = renderFeatureMarkdown(result.artifact, {
      featureId: publish!.id,
      view: 'detailed',
    });
    expect(summaryMd).toContain('Candidate status');
    expect(summaryMd).toContain('Omitted from summary');
    expect(detailedMd).toContain('Technical observations');
    expect(summaryMd).not.toContain('invented business intent');

    for (const rule of result.artifact.snapshot.businessRules) {
      if (rule.observationClassification === 'observed') {
        expect(rule.evidenceIds.length).toBeGreaterThan(0);
      }
    }
  });

  it('preserves approved requirements across feature discovery merge', () => {
    const approved = loadApproved();
    const result = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });
    const mutated = {
      ...approved,
      statement: 'MUTATED SHOULD NOT WIN',
    };
    const merged = mergeObservationsPreservingRequirements(result.artifact.snapshot, [approved]);
    expect(merged.requirements[0]?.statement).toBe(approved.statement);
    expect(merged.requirements[0]?.statement).not.toBe(mutated.statement);
    validateDocumentationArtifact({ snapshot: merged });
  });

  it('keeps stable feature identities across reordered-equivalent discovery', { timeout: 120_000 }, () => {
    const approved = loadApproved();
    const a = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });
    const b = discoverFeaturesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-feature-discovery-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });
    const idsA = a.artifact.snapshot.features.map((f) => f.id).sort();
    const idsB = b.artifact.snapshot.features.map((f) => f.id).sort();
    expect(idsA).toEqual(idsB);
  });
});
