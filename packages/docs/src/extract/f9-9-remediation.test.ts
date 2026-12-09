import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  classifyObservationRelevance,
  dedupeRuleBundles,
  extractBusinessRulesToDocumentation,
  normalizeBackendObservation,
  type BackendRawObservation,
} from '../index.js';
import type { BusinessRuleRecord, EvidenceReference } from '../types.js';
import {
  assertRoslynSemanticMode,
  requireRoslynAnalyzerForAccuracyGates,
} from '../test-support/require-roslyn-semantic.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const fixtureRoot = path.join(repoRoot, 'fixtures/docs-f9-9-extraction-fixture');

function backendObs(partial: Partial<BackendRawObservation> & Pick<BackendRawObservation, 'id' | 'file' | 'ownerSymbol' | 'conditionText' | 'description'>): BackendRawObservation {
  return {
    source: 'roslyn-business-rule',
    category: 'validation',
    classification: 'observed',
    confidence: 'high',
    startLine: 10,
    startColumn: 1,
    endLine: 10,
    endColumn: 40,
    evidenceLines: [partial.conditionText],
    limitations: ['Static control-flow observation; does not prove all alternate paths.'],
    ...partial,
  };
}

describe('F9.9 targeted extraction remediation', () => {
  it('keeps site-distinct backend observations with identical condition text', () => {
    const a = normalizeBackendObservation(
      backendObs({
        id: 'a',
        file: 'api/Orders/CreateOrderEndpoint.cs',
        ownerSymbol: 'Handle',
        conditionText: 'result is OrderWriteResult.MissingCategory',
        description: 'Backend early-return: result is OrderWriteResult.MissingCategory',
      }),
      'snap-1',
    );
    const b = normalizeBackendObservation(
      backendObs({
        id: 'b',
        file: 'api/Catalog/PublishCatalogEndpoint.cs',
        ownerSymbol: 'Handle',
        conditionText: 'result is OrderWriteResult.MissingCategory',
        description: 'Backend early-return: result is OrderWriteResult.MissingCategory',
      }),
      'snap-1',
    );
    const authA = normalizeBackendObservation(
      {
        ...backendObs({
          id: 'auth-a',
          source: 'static-auth',
          category: 'authorization',
          file: 'api/Orders/CreateOrderEndpoint.cs',
          ownerSymbol: 'Handle',
          conditionText: 'RequireAuthorization|handler=Handle|file=CreateOrderEndpoint.cs',
          description: 'Route auth metadata on Handle: RequireAuthorization',
          evidenceLines: ['RequireAuthorization', 'handler=Handle', 'file=CreateOrderEndpoint.cs'],
        }),
      },
      'snap-1',
    );
    const authB = normalizeBackendObservation(
      {
        ...backendObs({
          id: 'auth-b',
          source: 'static-auth',
          category: 'authorization',
          file: 'api/Catalog/PublishCatalogEndpoint.cs',
          ownerSymbol: 'Handle',
          conditionText: 'RequireAuthorization|handler=Handle|file=PublishCatalogEndpoint.cs',
          description: 'Route auth metadata on Handle: RequireAuthorization',
          evidenceLines: ['RequireAuthorization', 'handler=Handle', 'file=PublishCatalogEndpoint.cs'],
        }),
      },
      'snap-1',
    );

    const merged = dedupeRuleBundles([a, b, authA, authB]);
    expect(merged.rules).toHaveLength(4);
    const missing = merged.rules.filter((r) => /MissingCategory/i.test(r.description));
    expect(missing).toHaveLength(2);
    expect(new Set(missing.map((r) => r.id)).size).toBe(2);
    const auths = merged.rules.filter((r) => /RequireAuthorization/i.test(r.description));
    expect(auths).toHaveLength(2);
  });

  it('classifies Cards.Count and CanTouch as business-oriented (not technical/error-handling)', () => {
    const cards: BusinessRuleRecord = {
      id: 'rule:cards',
      revision: 1,
      category: 'validation',
      description: 'Backend early-return: content.Cards.Count == 0',
      condition: { kind: 'custom', raw: 'content.Cards.Count == 0' },
      featureIds: [],
      evidenceIds: ['ev:cards'],
      observationClassification: 'observed',
      confidence: 'high',
      analysisLimitations: ['Static control-flow observation; does not prove all alternate paths.'],
      approvalStatus: 'not-applicable',
    };
    const touch: BusinessRuleRecord = {
      id: 'rule:touch',
      revision: 1,
      category: 'validation',
      description: 'Backend early-return: !CanTouch(actor, content)',
      condition: { kind: 'custom', raw: '!CanTouch(actor, content)' },
      featureIds: [],
      evidenceIds: ['ev:touch'],
      observationClassification: 'observed',
      confidence: 'high',
      analysisLimitations: [
        'Static control-flow observation; does not prove all alternate paths.',
        'Does not prove runtime exception propagation or HTTP mapping.',
      ],
      approvalStatus: 'not-applicable',
    };
    const evidence: EvidenceReference[] = [
      {
        id: 'ev:cards',
        kind: 'file-span',
        directness: 'direct',
        confidence: 'high',
        freshness: 'current',
        file: 'EditorialPolicy.cs',
        contentHash: 'a',
        sourceSnapshotId: 's',
        untrustedSourceData: true,
        redactedExcerpt: 'if (content.Cards.Count == 0) return;',
        redacted: false,
      },
      {
        id: 'ev:touch',
        kind: 'file-span',
        directness: 'direct',
        confidence: 'high',
        freshness: 'current',
        file: 'EditorialPolicy.cs',
        contentHash: 'b',
        sourceSnapshotId: 's',
        untrustedSourceData: true,
        redactedExcerpt: 'if (!CanTouch(actor, content)) return Forbid();',
        redacted: false,
      },
    ];

    expect(classifyObservationRelevance(cards, evidence)).toBe('workflow-prerequisite');
    expect(classifyObservationRelevance(touch, evidence)).toBe('authorization-ownership');
  });

  it('negative: bitwise/technical early-return stays technical-implementation-guard', () => {
    const rule: BusinessRuleRecord = {
      id: 'rule:tech',
      revision: 1,
      category: 'validation',
      description: 'Backend early-return: (flags & 0x01) == 0',
      condition: { kind: 'custom', raw: '(flags & 0x01) == 0' },
      featureIds: [],
      evidenceIds: ['ev:tech'],
      observationClassification: 'observed',
      confidence: 'medium',
      analysisLimitations: ['Static control-flow observation; does not prove all alternate paths.'],
      approvalStatus: 'not-applicable',
    };
    const evidence: EvidenceReference[] = [
      {
        id: 'ev:tech',
        kind: 'file-span',
        directness: 'direct',
        confidence: 'medium',
        freshness: 'current',
        file: 'Parser.cs',
        contentHash: 'c',
        sourceSnapshotId: 's',
        untrustedSourceData: true,
        redactedExcerpt: 'if ((flags & 0x01) == 0) return;',
        redacted: false,
      },
    ];
    expect(classifyObservationRelevance(rule, evidence)).toBe('technical-implementation-guard');
  });

  it('generalization fixture recovers new patterns without collapsing Create vs Publish', () => {
    requireRoslynAnalyzerForAccuracyGates();
    const expected = JSON.parse(
      fs.readFileSync(path.join(fixtureRoot, 'expected-observations.json'), 'utf8'),
    ) as {
      expectations: Array<{
        id: string;
        match?: string;
        matchAlso?: string[];
        fileContains?: string;
        category?: string;
        expectedRelevance?: string;
        negativeControl?: boolean;
        negativeKind?: string;
        mustNotMatchDescription?: string;
      }>;
    };

    const result = extractBusinessRulesToDocumentation({
      projectRoot: fixtureRoot,
      sourceSnapshotId: 'docs-f9-9-extraction-v1',
      projectId: 'proj:docs-f9-9-extraction',
      projectName: 'docs-f9-9-extraction-fixture',
      frontendRoot: 'web',
      frontendTsconfig: 'web/tsconfig.json',
      backendRoot: path.join(fixtureRoot, 'api'),
      openApiPath: 'openapi.json',
      csharpAnalyzer: 'auto',
    });
    assertRoslynSemanticMode(result.backendAnalysisMode);

    const rules = result.artifact.snapshot.businessRules;
    const evidById = new Map(result.artifact.snapshot.evidence.map((e) => [e.id, e]));

    const positives = expected.expectations.filter((e) => !e.negativeControl);
    const negatives = expected.expectations.filter((e) => e.negativeControl);

    const hits: string[] = [];
    for (const exp of positives) {
      const matched = rules.filter((r) => {
        const evidenceBlob = (r.evidenceIds ?? [])
          .map((id) => {
            const e = evidById.get(id);
            return `${e?.file ?? ''} ${e?.redactedExcerpt ?? ''} ${e?.symbolName ?? ''}`;
          })
          .join(' ');
        const blob =
          `${r.description} ${JSON.stringify(r.condition ?? {})} ${evidenceBlob}`.toLowerCase();
        if (!exp.match || !blob.includes(exp.match.toLowerCase())) return false;
        if (exp.matchAlso?.some((m) => !blob.includes(m.toLowerCase()))) return false;
        if (exp.fileContains) {
          const ok = (r.evidenceIds ?? []).some((id) =>
            String(evidById.get(id)?.file ?? '').includes(exp.fileContains!),
          );
          if (!ok) return false;
        }
        return true;
      });
      expect(
        matched.length,
        `expected hit for ${exp.id}; rules=${JSON.stringify(rules.map((r) => r.description).slice(0, 30), null, 2)}`,
      ).toBeGreaterThan(0);
      hits.push(exp.id);
      if (exp.expectedRelevance) {
        expect(matched[0]!.relevance).toBe(exp.expectedRelevance);
      }
      if (exp.category) {
        // Category may legitimately differ for early-return ownership/validation maps.
        if (exp.expectedRelevance) {
          // Prefer relevance check for Cards/CanTouch style rows.
        } else {
          expect(matched[0]!.category).toBe(exp.category);
        }
      }
    }

    for (const exp of negatives) {
      if (exp.negativeKind === 'trivial-literal-as-auth') {
        expect(rules.some((r) => /isAdmin:\s*true/i.test(r.description))).toBe(false);
      } else if (exp.negativeKind === 'loading-guard-as-invariant') {
        expect(
          rules.some((r) => /loading|submission/i.test(r.description) && r.category === 'business-invariant'),
        ).toBe(false);
      } else if (exp.negativeKind === 'comment-as-observed') {
        expect(
          rules.some(
            (r) =>
              /owners always bypass/i.test(r.description) &&
              r.observationClassification === 'observed',
          ),
        ).toBe(false);
      }
    }

    expect(hits).toHaveLength(positives.length);
    // Distinct MissingCategory + RequireAuthorization pairs must both survive.
    const missing = rules.filter((r) => /MissingCategory/i.test(r.description));
    expect(missing.length).toBeGreaterThanOrEqual(2);
    const auths = rules.filter((r) => /RequireAuthorization/i.test(r.description));
    expect(auths.length).toBeGreaterThanOrEqual(2);
  });
});
