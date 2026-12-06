import { describe, expect, it } from 'vitest';
import type { BusinessRuleRecord } from '@fssync/docs';
import { GRAPH_SCHEMA_VERSION, type ProjectGraphSnapshot } from '@fssync/core';
import {
  apiOperationsLooselyEqual,
  canonicalizeRoutePath,
  extractHttpOperationsFromText,
} from './http-route-evidence.js';
import { normalizeObservationsToSnapshot } from './normalize.js';
import { analyzeTestImpact } from './impact.js';
import { TEST_IMPACT_SCHEMA_VERSION } from './impact-types.js';
import { associateTestsToIntelligence } from './traceability.js';
import { deriveGapScenarios } from './scenario-derivation.js';
import { generateTests } from './generation.js';
import { buildGenerationScenarioRequest } from './generation-fixture.js';
import { TEST_INTELLIGENCE_SCHEMA_VERSION } from './schema-version.js';
import type { TestIntelligenceSnapshot } from './types.js';

const PROJECT = 'f11-4-remediation';
const SNAP = 'snap:f11-4';

const PUBLISH_ENDPOINT =
  'backend:endpoint:aspnet-core:api/PublishEndpoint.cs:MinimalApi.POST_1';
const PUBLISH_OP = 'POST /api/admin/content/{id}/publish';
const UNRELATED_ENDPOINT =
  'backend:endpoint:aspnet-core:api/SearchEndpoint.cs:MinimalApi.GET_1';
const UNRELATED_OP = 'GET /api/search';

function emptySnap(partial?: Partial<TestIntelligenceSnapshot>): TestIntelligenceSnapshot {
  return {
    schemaVersion: TEST_INTELLIGENCE_SCHEMA_VERSION,
    identity: {
      projectId: PROJECT,
      sourceSnapshotId: SNAP,
    },
    compatibility: {
      documentationSchemaVersion: '1.0.0',
      graphSchemaVersion: '1.1.0',
      sourceChunkSchemaVersion: '1.0.0',
    },
    configuration: {
      includeManuallyConstructed: false,
      frameworks: [],
    },
    completeness: {
      staticDiscovery: 'full',
      assertionExtraction: 'partial',
      associations: 'none',
      execution: 'none',
      limitations: [],
    },
    frameworks: [],
    suites: [],
    testCases: [],
    assertions: [],
    subjects: [],
    evidenceLinks: [],
    evidence: [],
    associations: [],
    scenarios: [],
    executionReferences: [],
    diagnostics: [],
    lifecycleObservations: [],
    invocationObservations: [],
    coverage: {
      facets: {},
      forbiddenClaims: {
        featureFullyTested: false,
        requirementSatisfied: false,
        businessRuleCompletelyCovered: false,
        associatedTestPasses: false,
        aggregateCoveragePercent: null,
      },
    },
    summary: {
      suiteCount: 0,
      testCaseCount: 0,
      assertionCount: 0,
      associationCount: 0,
      unassignedTestCount: 0,
      ambiguousAssociationCount: 0,
      scenarioCount: 0,
      executionReferenceCount: 0,
      manuallyConstructedRecordCount: 0,
      frameworkIds: [],
      notes: [],
    },
    ...partial,
  };
}

function miniGraph(): ProjectGraphSnapshot {
  return {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    analysisDurationMs: 0,
    nodeCount: 4,
    edgeCount: 2,
    linkedCalls: 0,
    nodes: [
      {
        id: PUBLISH_ENDPOINT,
        type: 'FUNCTION',
        name: 'MinimalApi.Publish',
        filePath: 'api/PublishEndpoint.cs',
      },
      {
        id: `operation:${PUBLISH_OP}`,
        type: 'API_OPERATION',
        name: PUBLISH_OP,
      },
      {
        id: UNRELATED_ENDPOINT,
        type: 'FUNCTION',
        name: 'MinimalApi.Search',
        filePath: 'api/SearchEndpoint.cs',
      },
      {
        id: `operation:${UNRELATED_OP}`,
        type: 'API_OPERATION',
        name: UNRELATED_OP,
      },
    ],
    edges: [
      {
        source: PUBLISH_ENDPOINT,
        target: `operation:${PUBLISH_OP}`,
        type: 'DEPENDS_ON',
        evidence: ['aspnet-implements-operation'],
      },
      {
        source: UNRELATED_ENDPOINT,
        target: `operation:${UNRELATED_OP}`,
        type: 'DEPENDS_ON',
        evidence: ['aspnet-implements-operation'],
      },
    ],
    omissions: [],
    diagnostics: [],
    diagnosticCounts: {
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 0,
      unknown: 0,
    },
  };
}

describe('F11.4 http-route-evidence helpers', () => {
  it('R04/R05: normalizes interpolated publish routes without duplicating identities', () => {
    const ops = extractHttpOperationsFromText(
      '(await authorClient.PostAsync($"/api/admin/content/{draft.Id}/publish", null)).StatusCode',
    );
    expect(ops).toHaveLength(1);
    expect(ops[0]!.apiOperation).toBe(PUBLISH_OP);
    expect(canonicalizeRoutePath('/api/admin/content/{content.Id}/publish')).toBe(
      '/api/admin/content/{id}/publish',
    );
    expect(apiOperationsLooselyEqual(PUBLISH_OP, 'POST /api/admin/content/{draftId}/publish')).toBe(
      true,
    );
  });
});

describe('F11.4 discovery → association → impact (R01–R06, R34)', () => {
  it('R01/R04/R05: changed publish endpoint produces direct impact from HTTP assertion evidence', () => {
    const discovery = normalizeObservationsToSnapshot({
      projectId: PROJECT,
      sourceSnapshotId: SNAP,
      roslynTests: [
        {
          framework: 'xunit',
          className: 'EditorialWorkflowTests',
          methodName: 'Administrator_can_publish_content',
          span: { file: 'api.Tests/EditorialWorkflowTests.cs', line: 10, column: 5 },
          referencedSymbols: ['HttpClient'],
          assertions: [
            'Assert.Equal(HttpStatusCode.OK, (await client.PostAsync($"/api/admin/content/{draft.Id}/publish", null)).StatusCode)',
          ],
          structuredAssertions: [
            {
              api: 'Assert.Equal',
              category: 'http-status',
              polarity: 'positive',
              actual:
                '(await client.PostAsync($"/api/admin/content/{draft.Id}/publish", null)).StatusCode',
              expected: 'HttpStatusCode.OK',
              text: 'Assert.Equal(HttpStatusCode.OK, publish)',
              span: { file: 'api.Tests/EditorialWorkflowTests.cs', line: 20, column: 9 },
            },
          ],
          mockInteractions: [],
          lifecycleNotes: [],
          provenance: 'observed',
        },
      ],
    });

    const httpInv = (discovery.invocationObservations ?? []).filter((i) => i.kind === 'http-request');
    expect(httpInv.length).toBeGreaterThan(0);
    expect(httpInv.some((i) => i.expression.includes('/publish'))).toBe(true);

    const graph = miniGraph();
    const traced = associateTestsToIntelligence({
      snapshot: discovery,
      graph: {
        nodes: graph.nodes.map((n) => ({
          id: n.id,
          type: n.type,
          name: n.name,
          file: n.filePath,
        })),
        edges: graph.edges.map((e) => ({
          source: e.source,
          target: e.target,
          type: e.type,
        })),
      },
    });

    const subjectById = new Map(traced.subjects.map((s) => [s.id, s]));
    const publishAssocs = traced.associations.filter((a) => {
      const s = subjectById.get(a.subjectRefId);
      return (
        s?.canonicalId === PUBLISH_ENDPOINT ||
        s?.canonicalId === `operation:${PUBLISH_OP}` ||
        s?.apiOperation === PUBLISH_OP
      );
    });
    expect(publishAssocs.length).toBeGreaterThan(0);
    expect(publishAssocs.some((a) => a.classification === 'DIRECT_STATIC_EVIDENCE')).toBe(true);

    const impact = analyzeTestImpact({
      schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
      projectId: PROJECT,
      baselineSourceSnapshotId: SNAP,
      currentSourceSnapshotId: SNAP,
      change: {
        changedCanonicalSymbols: [PUBLISH_ENDPOINT],
      },
      testIntelligence: traced.snapshot,
      graph,
      sourceCatalog: [
        {
          canonicalId: PUBLISH_ENDPOINT,
          kind: 'aspnet-endpoint',
          displayName: 'Publish',
          graphNodeId: PUBLISH_ENDPOINT,
          apiOperation: PUBLISH_OP,
        },
        {
          canonicalId: `operation:${PUBLISH_OP}`,
          kind: 'api-operation',
          displayName: PUBLISH_OP,
          graphNodeId: `operation:${PUBLISH_OP}`,
          apiOperation: PUBLISH_OP,
        },
      ],
    });

    const direct = impact.findings.filter((f) => f.classification === 'DIRECTLY_AFFECTED');
    expect(direct.length).toBeGreaterThan(0);
    expect(
      impact.findings.some(
        (f) =>
          f.classification === 'NO_IMPACT_IDENTIFIED' &&
          f.subjectCanonicalId === PUBLISH_ENDPOINT,
      ),
    ).toBe(false);

    // R06: unrelated endpoint not pulled in via file fanout
    expect(
      direct.every((f) => {
        const sid = f.subjectCanonicalId ?? '';
        return !sid.includes('SearchEndpoint') && sid !== UNRELATED_ENDPOINT;
      }),
    ).toBe(true);
  });

  it('R03: missing policy membership does not fabricate impact paths', () => {
    const snap = emptySnap({
      testCases: [
        {
          id: 'tc:orphan',
          revision: 1,
          logicalKey: 'orphan',
          name: 'unrelated',
          framework: 'xunit',
          projectId: PROJECT,
          file: 'api.Tests/Other.cs',
          discoveryStatus: 'observed-static',
          assertionIds: [],
          subjectRefIds: [],
          evidenceIds: [],
          coverageClaim: 'discovered-only',
          sourceSnapshotId: SNAP,
          contentHash: 'x',
          span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 1 },
        },
      ],
    });
    const impact = analyzeTestImpact({
      schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
      projectId: PROJECT,
      baselineSourceSnapshotId: SNAP,
      currentSourceSnapshotId: SNAP,
      change: {
        changedCanonicalSymbols: ['aspnet:policy:EditorialPolicy.CanPublish'],
      },
      testIntelligence: snap,
    });
    const fabricated = impact.findings.filter(
      (f) =>
        f.classification === 'DIRECTLY_AFFECTED' || f.classification === 'INDIRECTLY_AFFECTED',
    );
    expect(fabricated).toHaveLength(0);
    expect(impact.findings.some((f) => f.classification === 'NO_IMPACT_IDENTIFIED')).toBe(true);
    expect(
      impact.findings.some((f) =>
        (f.limitations ?? []).some((l) => /not a guarantee|incomplete traceability/i.test(l)),
      ),
    ).toBe(true);
  });

  it('R02: publish API operation change yields evidence-backed impact', () => {
    const discovery = normalizeObservationsToSnapshot({
      projectId: PROJECT,
      sourceSnapshotId: SNAP,
      roslynTests: [
        {
          framework: 'xunit',
          className: 'EditorialWorkflowTests',
          methodName: 'Author_cannot_publish',
          span: { file: 'api.Tests/EditorialWorkflowTests.cs', line: 40, column: 5 },
          referencedSymbols: ['EditorialPolicy'],
          assertions: [
            'Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsync("/api/admin/content/{id}/publish", null)).StatusCode)',
          ],
          structuredAssertions: [
            {
              api: 'Assert.Equal',
              category: 'authorization',
              polarity: 'negative',
              actual:
                '(await client.PostAsync("/api/admin/content/{id}/publish", null)).StatusCode',
              expected: 'HttpStatusCode.Forbidden',
              text: 'Assert.Equal Forbidden publish',
              span: { file: 'api.Tests/EditorialWorkflowTests.cs', line: 44, column: 9 },
            },
          ],
          mockInteractions: [],
          lifecycleNotes: [],
          provenance: 'observed',
        },
      ],
    });
    const graph = miniGraph();
    const traced = associateTestsToIntelligence({
      snapshot: discovery,
      graph: {
        nodes: graph.nodes.map((n) => ({
          id: n.id,
          type: n.type,
          name: n.name,
          file: n.filePath,
        })),
        edges: graph.edges.map((e) => ({
          source: e.source,
          target: e.target,
          type: e.type,
        })),
      },
    });
    const impact = analyzeTestImpact({
      schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
      projectId: PROJECT,
      baselineSourceSnapshotId: SNAP,
      currentSourceSnapshotId: SNAP,
      change: { changedApiOperations: [PUBLISH_OP] },
      testIntelligence: traced.snapshot,
      graph,
    });
    expect(impact.findings.some((f) => f.classification === 'DIRECTLY_AFFECTED')).toBe(true);
  });
});

describe('F11.4 business-rule association integrity (R07–R12)', () => {
  it('R07/R08: source-backed rule without graph membership remains identifiable', () => {
    const rule: BusinessRuleRecord = {
      id: 'rule:no-graph',
      revision: 1,
      category: 'authorization',
      description: 'Only administrators may publish',
      condition: { kind: 'custom', raw: 'actor.IsAdmin' },
      featureIds: [],
      evidenceIds: ['ev:1'],
      observationClassification: 'observed',
      confidence: 'high',
      analysisLimitations: [
        'Source-backed rule evidence has no canonical graph membership; associations may remain source-backed without inventing graph nodes.',
      ],
      approvalStatus: 'not-applicable',
    };
    expect(rule.analysisLimitations?.some((l) => /no canonical graph membership/.test(l))).toBe(
      true,
    );
    const derived = deriveGapScenarios({
      projectId: PROJECT,
      businessRules: [rule],
      requirements: [],
      existingScenarios: [],
      scope: { businessRuleIds: [rule.id] },
    });
    expect(derived.scenarios.length).toBeGreaterThan(0);
    expect(derived.scenarios[0]!.relatedBusinessRuleIds).toContain(rule.id);
  });

  it('R10: unrelated routes do not inherit publish associations', () => {
    const discovery = normalizeObservationsToSnapshot({
      projectId: PROJECT,
      sourceSnapshotId: SNAP,
      roslynTests: [
        {
          framework: 'xunit',
          className: 'SearchTests',
          methodName: 'Search_returns_ok',
          span: { file: 'api.Tests/SearchTests.cs', line: 5, column: 5 },
          referencedSymbols: [],
          assertions: [
            'Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/search")).StatusCode)',
          ],
          structuredAssertions: [
            {
              api: 'Assert.Equal',
              category: 'http-status',
              polarity: 'positive',
              actual: '(await client.GetAsync("/api/search")).StatusCode',
              expected: 'HttpStatusCode.OK',
              text: 'search ok',
              span: { file: 'api.Tests/SearchTests.cs', line: 8, column: 9 },
            },
          ],
          mockInteractions: [],
          lifecycleNotes: [],
          provenance: 'observed',
        },
      ],
    });
    const graph = miniGraph();
    const traced = associateTestsToIntelligence({
      snapshot: discovery,
      graph: {
        nodes: graph.nodes.map((n) => ({
          id: n.id,
          type: n.type,
          name: n.name,
          file: n.filePath,
        })),
        edges: graph.edges.map((e) => ({
          source: e.source,
          target: e.target,
          type: e.type,
        })),
      },
    });
    const subjectById = new Map(traced.subjects.map((s) => [s.id, s]));
    const publishHit = traced.associations.some((a) => {
      const s = subjectById.get(a.subjectRefId);
      return s?.canonicalId === PUBLISH_ENDPOINT || s?.apiOperation === PUBLISH_OP;
    });
    expect(publishHit).toBe(false);
  });
});

describe('F11.4 GenerationSemantics (R13–R20)', () => {
  it('R13/R16: complete semantics produce deterministic generation; negative polarity preserved', () => {
    const { request } = buildGenerationScenarioRequest('T01');
    const planItemId = Object.keys(request.semanticsByPlanItemId!)[0]!;
    const sem = request.semanticsByPlanItemId![planItemId]!;
    const result = generateTests({
      ...request,
      semanticsByPlanItemId: {
        [planItemId]: { ...sem, polarity: 'negative', expectedOutcome: 'true' },
      },
    });
    const item = result.items[0];
    expect(item?.mode).toBe('DETERMINISTIC');
    expect(item?.status).toBe('GENERATED_PROPOSAL');
    const content = item?.proposal?.fileChanges?.[0]?.proposedContent ?? '';
    expect(content).toMatch(/\.not\.toBe\(/);
  });

  it('R14: missing expected outcome blocks deterministic generation', () => {
    const { request } = buildGenerationScenarioRequest('T25');
    const result = generateTests(request);
    expect(result.items.every((i) => i.mode !== 'DETERMINISTIC')).toBe(true);
  });

  it('R19/R20: integration requirements are not silently downgraded', () => {
    const { request } = buildGenerationScenarioRequest('T20');
    const result = generateTests(request);
    const item = result.items[0];
    expect(item?.mode).not.toBe('DETERMINISTIC');
    expect(item?.testLevel === 'INTEGRATION' || item?.mode === 'AGENT_ASSISTED').toBe(true);
  });
});

describe('F11.4 gap relevance (R21–R28)', () => {
  it('R24: technical-implementation-guard becomes unsupported comparison, not confirmed gap', () => {
    const rule: BusinessRuleRecord = {
      id: 'rule:tech-guard',
      revision: 1,
      category: 'validation',
      description: 'Backend early-return: (flags & 0x01) == 0',
      condition: { kind: 'custom', raw: '(flags & 0x01) == 0' },
      featureIds: [],
      evidenceIds: ['ev:t'],
      observationClassification: 'observed',
      confidence: 'medium',
      relevance: 'technical-implementation-guard',
      analysisLimitations: [],
      approvalStatus: 'not-applicable',
    };
    const derived = deriveGapScenarios({
      projectId: PROJECT,
      businessRules: [rule],
      requirements: [],
      existingScenarios: [],
    });
    expect(derived.scenarios.every((s) => s.derivationMethod === 'unsupported-semantics')).toBe(
      true,
    );
    expect(derived.diagnostics.some((d) => d.code === 'TECHNICAL_RULE_NOT_EXPANDED')).toBe(true);
  });

  it('R27: duplicate equivalent scenarios dedupe while merging provenance', () => {
    const rule: BusinessRuleRecord = {
      id: 'rule:status',
      revision: 1,
      category: 'state-transition',
      description: 'status must be Draft',
      condition: { kind: 'equals', subject: 'status', value: 'Draft' },
      featureIds: ['feat:a', 'feat:b'],
      evidenceIds: ['ev:a'],
      observationClassification: 'observed',
      confidence: 'high',
      analysisLimitations: [],
      approvalStatus: 'not-applicable',
    };
    const once = deriveGapScenarios({
      projectId: PROJECT,
      businessRules: [rule, { ...rule, evidenceIds: ['ev:b'] }],
      requirements: [],
      existingScenarios: [],
    });
    const ids = once.scenarios.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('F11.4 error/recovery intelligence (R29–R33)', () => {
  it('R29/R30/R31: explicit rejection and HTTP error assertions are represented', () => {
    const discovery = normalizeObservationsToSnapshot({
      projectId: PROJECT,
      sourceSnapshotId: SNAP,
      roslynTests: [
        {
          framework: 'xunit',
          className: 'EditorialWorkflowTests',
          methodName: 'Invalid_transitions_return_conflict',
          span: { file: 'api.Tests/EditorialWorkflowTests.cs', line: 60, column: 5 },
          referencedSymbols: [],
          assertions: [],
          structuredAssertions: [
            {
              api: 'Assert.Equal',
              category: 'http-status',
              polarity: 'negative',
              actual:
                '(await client.PostAsync("/api/admin/content/{id}/publish", null)).StatusCode',
              expected: 'HttpStatusCode.Conflict',
              text: 'conflict on publish',
              span: { file: 'api.Tests/EditorialWorkflowTests.cs', line: 66, column: 9 },
            },
            {
              api: 'Assert.Throws',
              category: 'exception',
              polarity: 'negative',
              expectedException: 'InvalidOperationException',
              text: 'Assert.Throws<InvalidOperationException>',
              span: { file: 'api.Tests/EditorialWorkflowTests.cs', line: 70, column: 9 },
            },
          ],
          mockInteractions: [],
          lifecycleNotes: [],
          provenance: 'observed',
        },
      ],
    });
    const httpStatus = discovery.assertions.filter((a) => a.category === 'http-status');
    const exceptions = discovery.assertions.filter((a) => a.category === 'exception');
    expect(httpStatus.some((a) => a.expectedValueOrCondition?.includes('Conflict'))).toBe(true);
    expect(httpStatus.some((a) => a.polarity === 'negative')).toBe(true);
    expect(exceptions.some((a) => a.expectedException === 'InvalidOperationException')).toBe(
      true,
    );
    expect(exceptions.every((a) => !/HttpStatusCode/.test(a.expectedException ?? ''))).toBe(true);
  });
});

describe('F11.4 safety invariants (R37–R40)', () => {
  it('R37–R40: generation never claims execution, apply, approval, or satisfaction', () => {
    const { request } = buildGenerationScenarioRequest('T01');
    const result = generateTests(request);
    expect(JSON.stringify(result).includes('"PASSED"')).toBe(false);
    expect(JSON.stringify(result).includes('"FAILED"')).toBe(false);
    for (const item of result.items) {
      expect(item.generatedTestExecuted).toBe(false);
      expect(item.targetApplicationModified).toBe(false);
      expect(item.satisfactionClaim).toBe('unverified');
      expect(item.executionStatusClaim).toBe(null);
    }
  });
});
