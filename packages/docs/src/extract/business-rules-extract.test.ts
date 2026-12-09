import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ApprovedRequirement } from '../types.js';
import {
  extractBusinessRulesToDocumentation,
  evaluateExtractionAgainstFrozen,
  meetsAccuracyGates,
  mergeObservationsPreservingRequirements,
  renderDocumentationMarkdown,
  serializeDocumentationArtifact,
  validateDocumentationArtifact,
  type FrozenExpectation,
} from '../index.js';
import {
  assertRoslynSemanticMode,
  requireRoslynAnalyzerForAccuracyGates,
} from '../test-support/require-roslyn-semantic.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixtureRoot = path.join(repoRoot, 'fixtures/docs-business-rules-fixture');

function loadExpectations(): FrozenExpectation[] {
  const raw = JSON.parse(
    fs.readFileSync(path.join(fixtureRoot, 'expected-observations.json'), 'utf8'),
  ) as { expectations: FrozenExpectation[] };
  return raw.expectations;
}

function loadApproved(): ApprovedRequirement {
  return JSON.parse(
    fs.readFileSync(
      path.join(fixtureRoot, 'approved-requirements/req-no-republish.json'),
      'utf8',
    ),
  ) as ApprovedRequirement;
}

describe('F9.2 business-rule extraction', () => {
  it('extracts validated observations from analyzer output without auto-approval', () => {
    const approved = loadApproved();
    const result = extractBusinessRulesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-business-rules-v1',
      projectId: 'proj:docs-business-rules',
      projectName: 'docs-business-rules-fixture',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });

    expect(result.frontendObservationCount).toBeGreaterThan(0);
    expect(result.backendObservationCount).toBeGreaterThan(0);
    expect(result.ruleCount).toBeGreaterThan(0);
    expect(result.artifact.snapshot.businessRules.every((r) => r.approvalStatus === 'not-applicable')).toBe(
      true,
    );
    expect(result.artifact.snapshot.requirements).toHaveLength(1);
    expect(result.artifact.snapshot.requirements[0]?.status).toBe('approved');
    expect(result.artifact.snapshot.requirements[0]?.statement).toBe(approved.statement);

    for (const rule of result.artifact.snapshot.businessRules) {
      if (rule.observationClassification === 'observed') {
        expect(rule.evidenceIds.length).toBeGreaterThan(0);
        for (const eid of rule.evidenceIds) {
          expect(result.artifact.snapshot.evidence.some((e) => e.id === eid)).toBe(true);
        }
      }
    }

    const md = renderDocumentationMarkdown(result.artifact);
    expect(md).toContain('## Approved requirements');
    expect(md).toContain(approved.id);
    expect(serializeDocumentationArtifact(result.artifact)).toContain('"approvalStatus": "not-applicable"');
  });

  it('meets supported-pattern precision/recall gates and negative controls', () => {
    requireRoslynAnalyzerForAccuracyGates();
    const approved = loadApproved();
    const result = extractBusinessRulesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-business-rules-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      csharpAnalyzer: 'auto',
      approvedRequirements: [approved],
    });
    assertRoslynSemanticMode(result.backendAnalysisMode);

    const metrics = evaluateExtractionAgainstFrozen(result.artifact, loadExpectations());
    const gates = meetsAccuracyGates(metrics);
    const precision =
      metrics.supportedPrecisionNumerator / metrics.supportedPrecisionDenominator;
    const recall = metrics.supportedRecallNumerator / metrics.supportedRecallDenominator;

    expect(metrics.falseNegatives, JSON.stringify(metrics, null, 2)).toEqual([]);
    expect(precision, JSON.stringify(metrics, null, 2)).toBeGreaterThanOrEqual(0.9);
    expect(recall, JSON.stringify(metrics, null, 2)).toBeGreaterThanOrEqual(0.85);
    expect(gates.negativesOk, JSON.stringify(metrics, null, 2)).toBe(true);
    expect(metrics.negativeControlsPassed).toBe(metrics.negativeControls);
  });

  it('preserves approved requirements when observations are refreshed', () => {
    const approved = loadApproved();
    const first = extractBusinessRulesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-business-rules-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      approvedRequirements: [approved],
    });

    const rewritten = structuredClone(first.artifact.snapshot);
    rewritten.requirements = [
      {
        ...approved,
        statement: 'AUTO FROM OBSERVATION — MUST NOT PERSIST',
        revision: 99,
      },
    ];
    const merged = mergeObservationsPreservingRequirements(rewritten, [approved]);
    expect(merged.requirements[0]?.statement).toBe(approved.statement);
    expect(merged.requirements[0]?.revision).toBe(1);
    validateDocumentationArtifact({ snapshot: merged });
  });

  it('rejects stale evidence marked current when hashes diverge', () => {
    const approved = loadApproved();
    const result = extractBusinessRulesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-business-rules-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      approvedRequirements: [approved],
    });
    const bad = structuredClone(result.artifact);
    const ev = bad.snapshot.evidence[0]!;
    bad.snapshot.evidence = [
      { ...ev, sourceFileHash: 'deadbeef', freshness: 'current' },
      ...bad.snapshot.evidence.slice(1),
    ];
    expect(() =>
      validateDocumentationArtifact(bad, {
        knownSourceFileHashes: { [ev.file!]: 'cafebabe' },
      }),
    ).toThrow();
  });

  it('produces deterministic serialization for the same fixture inputs', () => {
    const approved = loadApproved();
    const a = extractBusinessRulesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-business-rules-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      approvedRequirements: [approved],
      documentationRevision: 1,
    });
    const b = extractBusinessRulesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-business-rules-v1',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      approvedRequirements: [approved],
      documentationRevision: 1,
    });
    expect(serializeDocumentationArtifact(a.artifact)).toBe(
      serializeDocumentationArtifact(b.artifact),
    );
  });
});
