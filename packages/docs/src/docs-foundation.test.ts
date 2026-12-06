import fs from 'node:fs';
import path from 'node:path';
import { redactSourceText } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import {
  assertExplicitRequirementId,
  buildFoundationFixtureArtifact,
  businessRuleLogicalId,
  conditionFingerprint,
  featureLogicalId,
  loadDocumentationArtifactFile,
  mergeObservationsPreservingRequirements,
  parseDocumentationArtifact,
  renderDocumentationMarkdown,
  serializeDocumentationArtifact,
  validateDocumentationArtifact,
  writeDocumentationArtifactFile,
  DocumentationValidationError,
  FIXTURE_SOURCE_SNAPSHOT_ID,
} from './index.js';

describe('@fssync/docs foundation (F9.1)', () => {
  it('builds a valid synthetic cross-layer fixture artifact', () => {
    const artifact = buildFoundationFixtureArtifact();
    const validated = validateDocumentationArtifact(artifact, {
      expectedSourceSnapshotId: FIXTURE_SOURCE_SNAPSHOT_ID,
    });
    expect(validated.snapshot.features).toHaveLength(1);
    expect(validated.snapshot.requirements[0]?.status).toBe('approved');
    expect(validated.snapshot.businessRules.some((r) => r.observationClassification === 'inferred')).toBe(
      true,
    );
    expect(
      validated.snapshot.businessRules.some((r) => r.observationClassification === 'unresolved'),
    ).toBe(true);
    expect(validated.snapshot.businessRules.every((r) => r.approvalStatus === 'not-applicable')).toBe(
      true,
    );
  });

  it('uses deterministic identities independent of line-number-only changes', () => {
    const a = featureLogicalId({
      name: 'Admin content publish',
      domain: 'editorial',
      module: 'admin',
      entryPoints: ['PublishForm', 'POST /api/admin/content/{id}/publish'],
    });
    const b = featureLogicalId({
      name: 'Admin content publish',
      domain: 'editorial',
      module: 'admin',
      entryPoints: ['POST /api/admin/content/{id}/publish', 'PublishForm'],
    });
    expect(a).toBe(b);

    const fp = conditionFingerprint({
      structured: { kind: 'equals', subject: 'role', value: 'Admin' },
    });
    const r1 = businessRuleLogicalId({
      category: 'authorization',
      featureIds: [a],
      conditionFingerprint: fp,
      evidenceContentHashes: ['abc'],
    });
    const r2 = businessRuleLogicalId({
      category: 'authorization',
      featureIds: [a],
      conditionFingerprint: fp,
      evidenceContentHashes: ['abc'],
    });
    expect(r1).toBe(r2);
  });

  it('rejects implicit requirement ids that are not explicitly req:-prefixed', () => {
    expect(() => assertExplicitRequirementId('auto-from-observation')).toThrow(/req:/);
  });

  it('round-trips JSON stably and renders deterministic Markdown', () => {
    const artifact = buildFoundationFixtureArtifact();
    const json1 = serializeDocumentationArtifact(artifact);
    const json2 = serializeDocumentationArtifact(parseDocumentationArtifact(json1));
    expect(json2).toBe(json1);

    const md1 = renderDocumentationMarkdown(artifact);
    const md2 = renderDocumentationMarkdown(parseDocumentationArtifact(json1));
    expect(md2).toBe(md1);
    expect(md1).toContain('## Approved requirements');
    expect(md1).toContain('OBSERVED');
    expect(md1).toContain('INFERRED');
    expect(md1).toContain('req:admin-publish-no-republish-v1');
    expect(md1).toContain('untrusted source data');
  });

  it('persists atomically and loads with rootDir bounds', () => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync('/tmp'), 'fssync-docs-'));
    const file = path.join(root, 'docs', 'snapshot.json');
    const artifact = buildFoundationFixtureArtifact();
    writeDocumentationArtifactFile(file, artifact, { rootDir: root });
    const loaded = loadDocumentationArtifactFile(file, { rootDir: root });
    expect(loaded.snapshot.identity.projectId).toBe(artifact.snapshot.identity.projectId);

    expect(() =>
      writeDocumentationArtifactFile('/tmp/outside-fssync-docs.json', artifact, { rootDir: root }),
    ).toThrow(/outside rootDir/);
  });

  it('rejects duplicate identities and missing references', () => {
    const artifact = buildFoundationFixtureArtifact();
    const dup = structuredClone(artifact);
    dup.snapshot.features = [
      ...dup.snapshot.features,
      { ...dup.snapshot.features[0]!, name: 'Other' },
    ];
    expect(() => validateDocumentationArtifact(dup)).toThrow(DocumentationValidationError);

    const missing = structuredClone(artifact);
    missing.snapshot.features = [
      {
        ...missing.snapshot.features[0]!,
        businessRuleIds: ['rule:does-not-exist'],
      },
    ];
    try {
      validateDocumentationArtifact(missing);
      expect.unreachable('expected validation failure');
    } catch (error) {
      expect(error).toBeInstanceOf(DocumentationValidationError);
      expect((error as DocumentationValidationError).issues.join('\n')).toMatch(/missing id/);
    }
  });

  it('rejects approved requirements without provenance and draft with approval', () => {
    const artifact = buildFoundationFixtureArtifact();
    const noProv = structuredClone(artifact);
    const req = { ...noProv.snapshot.requirements[0]! };
    delete (req as { approval?: unknown }).approval;
    noProv.snapshot.requirements = [req];
    try {
      validateDocumentationArtifact(noProv);
      expect.unreachable('expected validation failure');
    } catch (error) {
      expect(error).toBeInstanceOf(DocumentationValidationError);
      expect((error as DocumentationValidationError).issues.join('\n')).toMatch(
        /approval provenance/i,
      );
    }

    const draftApproved = structuredClone(artifact);
    draftApproved.snapshot.requirements = [
      {
        ...draftApproved.snapshot.requirements[0]!,
        status: 'draft',
      },
    ];
    try {
      validateDocumentationArtifact(draftApproved);
      expect.unreachable('expected validation failure');
    } catch (error) {
      expect(error).toBeInstanceOf(DocumentationValidationError);
      expect((error as DocumentationValidationError).issues.join('\n')).toMatch(
        /Draft requirements/i,
      );
    }
  });

  it('detects stale evidence when hashes diverge without stale freshness', () => {
    const staleOk = buildFoundationFixtureArtifact({ staleEvidence: true });
    expect(() => validateDocumentationArtifact(staleOk)).not.toThrow();
    expect(staleOk.snapshot.evidence.some((e) => e.freshness === 'stale')).toBe(true);

    const notMarked = buildFoundationFixtureArtifact();
    const bad = structuredClone(notMarked);
    const file = bad.snapshot.evidence[0]!.file!;
    bad.snapshot.evidence = bad.snapshot.evidence.map((e, i) =>
      i === 0 ? { ...e, sourceFileHash: 'deadbeef', freshness: 'current' as const } : e,
    );
    try {
      validateDocumentationArtifact(bad, {
        knownSourceFileHashes: { [file]: 'cafebabe' },
      });
      expect.unreachable('expected validation failure');
    } catch (error) {
      expect(error).toBeInstanceOf(DocumentationValidationError);
      expect((error as DocumentationValidationError).issues.join('\n')).toMatch(
        /freshness is current/,
      );
    }
  });

  it('rejects snapshot mismatches', () => {
    const artifact = buildFoundationFixtureArtifact();
    try {
      validateDocumentationArtifact(artifact, { expectedSourceSnapshotId: 'other-snap' });
      expect.unreachable('expected validation failure');
    } catch (error) {
      expect(error).toBeInstanceOf(DocumentationValidationError);
      expect((error as DocumentationValidationError).issues.join('\n')).toMatch(
        /Source snapshot mismatch/,
      );
    }
  });

  it('preserves approved requirements when observations change (drift prep regression)', () => {
    const baseline = buildFoundationFixtureArtifact();
    const approved = baseline.snapshot.requirements;
    const newerObs = buildFoundationFixtureArtifact({
      observedAllowsForbiddenTransition: true,
      documentationRevision: 2,
    });

    // Simulate a buggy observation updater that also rewrote the requirement statement
    const corrupted = structuredClone(newerObs);
    corrupted.snapshot.requirements = [
      {
        ...corrupted.snapshot.requirements[0]!,
        statement: 'AUTO-REWRITTEN FROM OBSERVATION — MUST NOT STICK',
        revision: 99,
      },
    ];

    const merged = mergeObservationsPreservingRequirements(corrupted.snapshot, approved);
    expect(merged.requirements[0]?.statement).toBe(approved[0]?.statement);
    expect(merged.requirements[0]?.revision).toBe(1);
    expect(merged.requirements[0]?.statement).not.toContain('AUTO-REWRITTEN');

    const observedTransition = merged.businessRules.find((r) => r.category === 'state-transition');
    expect(observedTransition?.description).toMatch(/permits republish/i);

    // Future drift detector can compare approved vs observed without conflation
    expect(merged.requirements[0]?.statement).toMatch(/must not be published again/i);
    expect(observedTransition?.observedOutcome).toBe('Ok');
  });

  it('rejects satisfaction claims without human-approved relationship origin', () => {
    const artifact = buildFoundationFixtureArtifact();
    const bad = structuredClone(artifact);
    bad.snapshot.relationships = bad.snapshot.relationships.map((r) =>
      r.kind === 'observed-rule-associated-with-requirement'
        ? {
            ...r,
            origin: 'inferred' as const,
            claimsRequirementSatisfaction: true,
          }
        : r,
    );
    try {
      validateDocumentationArtifact(bad);
      expect.unreachable('expected validation failure');
    } catch (error) {
      expect(error).toBeInstanceOf(DocumentationValidationError);
      expect((error as DocumentationValidationError).issues.join('\n')).toMatch(
        /claim requirement satisfaction/,
      );
    }
  });

  it('applies core redaction when constructing evidence excerpts', () => {
    const raw = 'const key = "fssync_syn_secret_abcdefghijklmnopqrstuvwxyz";';
    const redacted = redactSourceText(raw);
    expect(redacted).not.toContain('fssync_syn_secret_abcdefghijklmnopqrstuvwxyz');
    expect(redacted).toContain('[redacted]');

    const artifact = buildFoundationFixtureArtifact();
    for (const ev of artifact.snapshot.evidence) {
      if (ev.redactedExcerpt) {
        expect(ev.untrustedSourceData).toBe(true);
      }
    }
    const md = renderDocumentationMarkdown(artifact);
    expect(md).toContain('untrusted source data');
    expect(md).not.toMatch(/\bfssync_syn_secret_[A-Za-z0-9]+\b/);
  });

  it('does not execute target application code while building fixture', () => {
    const trap = path.join(fs.realpathSync('/tmp'), `fssync-docs-trap-${process.pid}`);
    if (fs.existsSync(trap)) fs.unlinkSync(trap);
    // Building docs must not import or eval fixture app code that would write trap
    buildFoundationFixtureArtifact();
    expect(fs.existsSync(trap)).toBe(false);
  });
});
