import type {
  ApprovedRequirement,
  BusinessRuleRecord,
  EvidenceReference,
  FeatureRecord,
  RequirementAssociationRecord,
  StructuredCondition,
} from '@fssync/docs';
import { testAssociationLogicalId, testSubjectLogicalId } from './identity.js';
import {
  apiOperationsLooselyEqual,
  extractHttpOperationsFromText,
} from './http-route-evidence.js';
import type {
  BehavioralEvidenceKind,
  TestAssociationClassification,
  TestAssociationRecord,
  TestAssertionRecord,
  TestCaseRecord,
  TestIntelligenceSnapshot,
  TestInvocationObservation,
  TestRelationshipType,
  TestSubjectReference,
  TestSubjectRole,
} from './types.js';
import { validateTestIntelligenceSnapshot } from './validate.js';
import type {
  TraceabilityGraphView,
  TraceabilityInput,
  TraceabilityOptions,
  TraceabilityResult,
  TraceabilitySourceCatalogEntry,
} from './traceability-types.js';

const DEFAULT_INDIRECT_EDGE_TYPES = [
  'CALLS',
  'USES_HOOK',
  'RENDERS',
  'REFERENCES',
  'DEPENDS_ON',
  'CONSUMES_API',
  'USES_DTO',
  'ENCLOSED_BY',
] as const;

const SETUP_NAME_HINTS = /^(create|build|make|setup|arrange|with|given|fixture)/i;
const CLEANUP_NAME_HINTS = /^(cleanup|teardown|reset|dispose|after)/i;

/**
 * Build evidence-backed test↔subject associations from a discovered snapshot
 * plus optional catalog / graph / Living Documentation inputs.
 *
 * Does not execute tests, invent graph nodes, claim requirement satisfaction,
 * or mutate approved requirements. When a graph is supplied without an explicit
 * sourceCatalog, catalog entries are seeded from graph nodes (F10.10) so
 * structural name resolution works in real-world eval/MCP pipelines.
 */
export function associateTestsToIntelligence(input: TraceabilityInput): TraceabilityResult {
  const snapshot = input.snapshot;
  const sourceSnapshotId = snapshot.identity.sourceSnapshotId;
  const catalog = [
    ...(input.sourceCatalog ?? []),
    // When callers supply a graph without an explicit source catalog (common in
    // real-world MCP/eval pipelines), seed catalog entries from graph nodes so
    // same-file function invocations can resolve structurally. Duplicate
    // symbol names across files remain multi-hit → AMBIGUOUS (prefer miss over guess).
    ...seedCatalogFromGraph(input.graph, input.sourceCatalog ?? []),
  ];
  const options: Required<Pick<TraceabilityOptions, 'maxIndirectDepth' | 'maxIndirectFanOut'>> & {
    readonly indirectEdgeTypes: ReadonlySet<string>;
  } = {
    maxIndirectDepth: input.options?.maxIndirectDepth ?? 2,
    maxIndirectFanOut: input.options?.maxIndirectFanOut ?? 8,
    indirectEdgeTypes: new Set(input.options?.indirectEdgeTypes ?? DEFAULT_INDIRECT_EDGE_TYPES),
  };

  const subjectsByCanonical = new Map<string, TestSubjectReference>();
  const associations: TestAssociationRecord[] = [];
  const diagnostics: Array<{
    code: string;
    message: string;
    testCaseId?: string;
  }> = [];
  const evidencePool: EvidenceReference[] = [
    ...snapshot.evidence,
    ...(input.documentationEvidence ?? []).filter(
      (e) => !snapshot.evidence.some((s) => s.id === e.id),
    ),
  ];

  const upsertSubject = (entry: {
    readonly kind: TestSubjectReference['kind'];
    readonly canonicalId: string;
    readonly displayName?: string;
    readonly graphNodeId?: string;
    readonly featureId?: string;
    readonly businessRuleId?: string;
    readonly requirementId?: string;
    readonly apiOperation?: string;
    readonly unresolvedReason?: string;
  }): TestSubjectReference => {
    const existing = subjectsByCanonical.get(entry.canonicalId);
    if (existing) return existing;
    const subject: TestSubjectReference = {
      id: testSubjectLogicalId({ kind: entry.kind, canonicalId: entry.canonicalId }),
      kind: entry.kind,
      canonicalId: entry.canonicalId,
      displayName: entry.displayName,
      graphNodeId: entry.graphNodeId,
      featureId: entry.featureId,
      businessRuleId: entry.businessRuleId,
      requirementId: entry.requirementId,
      apiOperation: entry.apiOperation,
      unresolvedReason: entry.unresolvedReason,
    };
    subjectsByCanonical.set(entry.canonicalId, subject);
    return subject;
  };

  const pushAssoc = (
    partial: Omit<TestAssociationRecord, 'id' | 'satisfactionClaim' | 'sourceSnapshotId'> & {
      readonly sourceSnapshotId?: string;
    },
  ): void => {
    const id = testAssociationLogicalId({
      testCaseId: partial.testCaseId,
      subjectRefId: partial.subjectRefId,
      classification: partial.classification,
      relationshipType: partial.relationshipType,
      assertionId: partial.assertionId,
      requirementRevision: partial.requirementRevision,
    });
    if (associations.some((a) => a.id === id)) return;
    associations.push({
      ...partial,
      id,
      sourceSnapshotId: partial.sourceSnapshotId ?? sourceSnapshotId,
      satisfactionClaim: 'unverified',
    });
  };

  const invocationsByTest = groupBy(
    snapshot.invocationObservations ?? [],
    (i) => i.testCaseId ?? '',
  );
  const assertionsByTest = groupBy(snapshot.assertions, (a) => a.testCaseId);

  for (const testCase of snapshot.testCases) {
    const invocations = (invocationsByTest.get(testCase.id) ?? []).filter((i) => i.testCaseId);
    const structural = resolveStructuralAssociations({
      testCase,
      invocations,
      catalog,
      upsertSubject,
      pushAssoc,
      diagnostics,
    });

    if (input.graph) {
      addIndirectAssociations({
        testCase,
        directSubjects: structural.directSubjects,
        graph: input.graph,
        options,
        catalog,
        upsertSubject,
        pushAssoc,
      });
    }

    associateAssertions({
      testCase,
      assertions: assertionsByTest.get(testCase.id) ?? [],
      directSubjects: structural.directSubjects,
      catalog,
      businessRules: input.businessRules ?? [],
      upsertSubject,
      pushAssoc,
    });

    associateBusinessRules({
      testCase,
      directSubjects: structural.directSubjects,
      associations,
      businessRules: input.businessRules ?? [],
      evidencePool,
      upsertSubject,
      pushAssoc,
    });

    associateFeatures({
      testCase,
      associations,
      subjectsByCanonical,
      features: input.features ?? [],
      businessRules: input.businessRules ?? [],
      upsertSubject,
      pushAssoc,
    });

    associateRequirements({
      testCase,
      associations,
      subjectsByCanonical,
      requirements: input.requirements ?? [],
      requirementAssociations: input.requirementAssociations ?? [],
      upsertSubject,
      pushAssoc,
      diagnostics,
    });
  }

  const preserved = mergePreservedAssociations({
    current: associations,
    previous: input.previousAssociations ?? [],
    previousSubjects: input.previousSubjects ?? [],
    subjectsByCanonical,
    sourceSnapshotId,
  });

  const subjects = [...subjectsByCanonical.values()].sort((a, b) =>
    a.canonicalId.localeCompare(b.canonicalId),
  );
  const mergedAssociations = [...preserved.associations].sort((a, b) => a.id.localeCompare(b.id));

  const testCases = snapshot.testCases.map((tc) => {
    const subjectRefIds = [
      ...new Set(
        mergedAssociations
          .filter((a) => a.testCaseId === tc.id && a.classification !== 'REJECTED')
          .map((a) => a.subjectRefId),
      ),
    ].sort();
    return { ...tc, subjectRefIds };
  });

  const ambiguousAssociationCount = mergedAssociations.filter(
    (a) => a.classification === 'AMBIGUOUS',
  ).length;
  const unassignedTestCount = testCases.filter((t) => t.subjectRefIds.length === 0).length;

  const nextSnapshot: TestIntelligenceSnapshot = {
    ...snapshot,
    testCases,
    subjects,
    evidence: evidencePool,
    associations: mergedAssociations,
    diagnostics: [
      ...snapshot.diagnostics,
      ...diagnostics.map((d, index) => ({
        id: `diag:traceability:${index}:${d.code}`,
        severity: 'info' as const,
        code: d.code,
        message: d.message,
        testCaseId: d.testCaseId,
      })),
    ],
    completeness: {
      ...snapshot.completeness,
      associations: mergedAssociations.length > 0 ? 'partial' : snapshot.completeness.associations,
      limitations: [
        ...new Set([
          ...snapshot.completeness.limitations,
          'F10.3 associations are evidence-backed proposals — not requirement satisfaction',
          'Static associations are not execution results',
          'Indirect associations establish relevance, not behavioral verification',
        ]),
      ],
    },
    coverage: {
      ...snapshot.coverage,
      facets: {
        ...snapshot.coverage.facets,
        'static-associations': {
          present: mergedAssociations.length > 0,
          count: mergedAssociations.length,
        },
        'requirement-traceability': {
          present: mergedAssociations.some(
            (a) => a.relationshipType === 'related-to-requirement-revision',
          ),
          count: mergedAssociations.filter(
            (a) => a.relationshipType === 'related-to-requirement-revision',
          ).length,
          notes: 'Proposed associations only; satisfaction never claimed',
        },
        'requirement-satisfaction': {
          present: false,
          notes: 'Never claimed from test traceability',
        },
      },
      forbiddenClaims: {
        featureFullyTested: false,
        requirementSatisfied: false,
        businessRuleCompletelyCovered: false,
        associatedTestPasses: false,
        aggregateCoveragePercent: null,
      },
    },
    summary: {
      ...snapshot.summary,
      associationCount: mergedAssociations.length,
      unassignedTestCount,
      ambiguousAssociationCount,
      notes: [
        ...(snapshot.summary.notes ?? []),
        'F10.3 evidence-backed associations',
        'Requirement satisfaction NOT claimed',
        'No execution references fabricated',
      ],
    },
  };

  const validated = validateTestIntelligenceSnapshot(nextSnapshot, {
    expectedProjectId: snapshot.identity.projectId,
    expectedSourceSnapshotId: sourceSnapshotId,
  });

  return {
    snapshot: validated,
    subjects,
    associations: mergedAssociations,
    diagnostics,
    preservedHistoricalAssociationCount: preserved.preservedCount,
    newlyProposedAssociationCount: mergedAssociations.length - preserved.preservedCount,
  };
}

function resolveStructuralAssociations(input: {
  readonly testCase: TestCaseRecord;
  readonly invocations: readonly TestInvocationObservation[];
  readonly catalog: readonly TraceabilitySourceCatalogEntry[];
  readonly upsertSubject: (entry: {
    readonly kind: TestSubjectReference['kind'];
    readonly canonicalId: string;
    readonly displayName?: string;
    readonly graphNodeId?: string;
    readonly featureId?: string;
    readonly businessRuleId?: string;
    readonly requirementId?: string;
    readonly apiOperation?: string;
    readonly unresolvedReason?: string;
  }) => TestSubjectReference;
  readonly pushAssoc: (
    partial: Omit<TestAssociationRecord, 'id' | 'satisfactionClaim' | 'sourceSnapshotId'> & {
      readonly sourceSnapshotId?: string;
    },
  ) => void;
  readonly diagnostics: Array<{ code: string; message: string; testCaseId?: string }>;
}): { readonly directSubjects: TestSubjectReference[] } {
  const directSubjects: TestSubjectReference[] = [];
  const seenCanonical = new Set<string>();

  for (const inv of input.invocations) {
    const extracted = extractInvocationTargets(inv);
    if (extracted.names.length === 0 && !extracted.apiOperation && !extracted.httpHint) {
      continue;
    }

    const role = classifySubjectRole(inv, extracted.names[0], input.catalog);
    const relationshipType = relationshipForInvocation(inv, role);

    if (extracted.apiOperation || extracted.httpHint) {
      const opKey = extracted.apiOperation ?? extracted.httpHint;
      const catalogHits = input.catalog.filter(
        (c) =>
          Boolean(opKey) &&
          (c.apiOperation === opKey ||
            c.canonicalId === `operation:${opKey}` ||
            (c.apiOperation !== undefined && apiOperationsLooselyEqual(c.apiOperation, opKey!)) ||
            apiOperationsLooselyEqual(c.canonicalId.replace(/^operation:/, ''), opKey!)),
      );
      const operationHits = catalogHits.filter(
        (c) =>
          c.kind === 'api-operation' ||
          c.canonicalId.startsWith('operation:') ||
          (c.apiOperation !== undefined && !c.canonicalId.startsWith('backend:endpoint:')),
      );
      const endpointHits = catalogHits.filter(
        (c) => c.canonicalId.startsWith('backend:endpoint:') || c.kind === 'aspnet-endpoint',
      );
      // Prefer canonical operation identities; endpoint implementers associate alongside.
      const primaryPool = operationHits.length > 0 ? operationHits : catalogHits;
      const uniqueOps = dedupeCatalogByCanonical(primaryPool.filter((c) => !c.canonicalId.startsWith('backend:endpoint:')));
      if (uniqueOps.length === 1) {
        const hit = uniqueOps[0]!;
        associateHttpHit({
          hit,
          inv,
          role,
          testCaseId: input.testCase.id,
          upsertSubject: input.upsertSubject,
          pushAssoc: input.pushAssoc,
          seenCanonical,
          directSubjects,
        });
        for (const ep of dedupeCatalogByCanonical(endpointHits)) {
          associateHttpHit({
            hit: ep,
            inv,
            role,
            testCaseId: input.testCase.id,
            upsertSubject: input.upsertSubject,
            pushAssoc: input.pushAssoc,
            seenCanonical,
            directSubjects,
            endpointNote: `Endpoint implementer of ${hit.apiOperation ?? hit.canonicalId}`,
          });
        }
      } else if (uniqueOps.length > 1) {
        const candidates = uniqueOps.map((c) => c.canonicalId).sort();
        for (const hit of uniqueOps) {
          const subject = input.upsertSubject({
            kind: 'api-operation',
            canonicalId: hit.canonicalId,
            displayName: hit.displayName,
            apiOperation: hit.apiOperation,
            unresolvedReason: 'Ambiguous API operation resolution',
          });
          input.pushAssoc({
            testCaseId: input.testCase.id,
            subjectRefId: subject.id,
            classification: 'AMBIGUOUS',
            reviewStatus: 'unresolved',
            reason: `Ambiguous API operation match for ${opKey}`,
            evidenceIds: [...inv.evidenceIds],
            freshness: 'current',
            relationshipType: 'calls-api-operation',
            subjectRole: 'unresolved',
            candidateCanonicalIds: candidates,
            behavioralEvidenceKind: 'ambiguous',
          });
        }
      } else if (endpointHits.length === 1) {
        associateHttpHit({
          hit: endpointHits[0]!,
          inv,
          role,
          testCaseId: input.testCase.id,
          upsertSubject: input.upsertSubject,
          pushAssoc: input.pushAssoc,
          seenCanonical,
          directSubjects,
        });
      } else if (extracted.apiOperation) {
        // Do not invent operation identities for unmatched routes.
        input.diagnostics.push({
          code: 'UNRESOLVED_API_OPERATION',
          message: `No catalog match for API operation ${extracted.apiOperation}`,
          testCaseId: input.testCase.id,
        });
      }
    }

    for (const name of extracted.names) {
      const hits = resolveNameAgainstCatalog(name, input.catalog);
      if (hits.length === 0) {
        input.diagnostics.push({
          code: 'UNRESOLVED_INVOCATION',
          message: `No catalog match for invocation target ${name}`,
          testCaseId: input.testCase.id,
        });
        continue;
      }
      if (hits.length > 1) {
        const candidates = hits.map((h) => h.canonicalId).sort();
        for (const hit of hits) {
          const subject = input.upsertSubject({
            kind: hit.kind,
            canonicalId: hit.canonicalId,
            displayName: hit.displayName,
            graphNodeId: hit.graphNodeId,
            unresolvedReason: 'Ambiguous unqualified name',
          });
          input.pushAssoc({
            testCaseId: input.testCase.id,
            subjectRefId: subject.id,
            classification: 'AMBIGUOUS',
            reviewStatus: 'unresolved',
            reason: `Ambiguous source identity for '${name}' — multiple candidates`,
            evidenceIds: [...inv.evidenceIds],
            freshness: 'current',
            relationshipType,
            subjectRole: 'unresolved',
            candidateCanonicalIds: candidates,
            behavioralEvidenceKind: 'ambiguous',
          });
        }
        continue;
      }

      const hit = hits[0]!;
      const subject = input.upsertSubject({
        kind: hit.kind,
        canonicalId: hit.canonicalId,
        displayName: hit.displayName,
        graphNodeId: hit.graphNodeId,
        featureId: hit.featureId,
        businessRuleId: hit.businessRuleId,
        apiOperation: hit.apiOperation,
      });
      if (!seenCanonical.has(subject.canonicalId) && role === 'subject-under-test') {
        seenCanonical.add(subject.canonicalId);
        directSubjects.push(subject);
      } else if (!seenCanonical.has(subject.canonicalId) && role !== 'setup-helper') {
        seenCanonical.add(subject.canonicalId);
        directSubjects.push(subject);
      }

      const classification: TestAssociationClassification =
        role === 'setup-helper' || role === 'fixture-factory' || role === 'cleanup'
          ? 'INDIRECT_STATIC_EVIDENCE'
          : inv.kind.startsWith('mock')
            ? 'INDIRECT_STATIC_EVIDENCE'
            : 'DIRECT_STATIC_EVIDENCE';

      input.pushAssoc({
        testCaseId: input.testCase.id,
        subjectRefId: subject.id,
        classification,
        reviewStatus: 'proposed',
        reason: describeStructuralReason(inv, hit, role),
        evidenceIds: [...inv.evidenceIds],
        freshness: 'current',
        relationshipType:
          role === 'setup-helper' || role === 'fixture-factory' || role === 'cleanup'
            ? 'setup-only'
            : relationshipType,
        subjectRole: role,
        behavioralEvidenceKind: 'structural-only',
        analysisLimitations:
          role === 'setup-helper'
            ? ['Setup helper is not classified as the primary subject under test']
            : undefined,
      });

      // Client wrappers that declare a canonical API operation also link that operation.
      if (hit.apiOperation && role === 'subject-under-test') {
        const opCanonical = hit.apiOperation.startsWith('operation:')
          ? hit.apiOperation
          : `operation:${hit.apiOperation}`;
        const opEntry =
          input.catalog.find((c) => c.canonicalId === opCanonical || c.apiOperation === hit.apiOperation) ??
          null;
        const opSubject = input.upsertSubject({
          kind: 'api-operation',
          canonicalId: opEntry?.canonicalId ?? opCanonical,
          displayName: opEntry?.displayName ?? hit.apiOperation,
          graphNodeId: opEntry?.graphNodeId,
          apiOperation: hit.apiOperation,
          featureId: opEntry?.featureId ?? hit.featureId,
        });
        if (!seenCanonical.has(opSubject.canonicalId)) {
          seenCanonical.add(opSubject.canonicalId);
          directSubjects.push(opSubject);
        }
        input.pushAssoc({
          testCaseId: input.testCase.id,
          subjectRefId: opSubject.id,
          classification: 'INDIRECT_STATIC_EVIDENCE',
          reviewStatus: 'proposed',
          reason: `API client ${hit.displayName} maps to ${hit.apiOperation}`,
          evidenceIds: [...inv.evidenceIds],
          freshness: 'current',
          relationshipType: 'calls-api-operation',
          subjectRole: 'subject-under-test',
          behavioralEvidenceKind: 'structural-only',
          analysisLimitations: inv.kind.startsWith('mock')
            ? ['Mocked client path is not backend execution evidence']
            : undefined,
        });
      }
    }
  }

  return { directSubjects };
}

function addIndirectAssociations(input: {
  readonly testCase: TestCaseRecord;
  readonly directSubjects: readonly TestSubjectReference[];
  readonly graph: TraceabilityGraphView;
  readonly options: {
    readonly maxIndirectDepth: number;
    readonly maxIndirectFanOut: number;
    readonly indirectEdgeTypes: ReadonlySet<string>;
  };
  readonly catalog: readonly TraceabilitySourceCatalogEntry[];
  readonly upsertSubject: (entry: {
    readonly kind: TestSubjectReference['kind'];
    readonly canonicalId: string;
    readonly displayName?: string;
    readonly graphNodeId?: string;
    readonly featureId?: string;
    readonly businessRuleId?: string;
    readonly requirementId?: string;
    readonly apiOperation?: string;
  }) => TestSubjectReference;
  readonly pushAssoc: (
    partial: Omit<TestAssociationRecord, 'id' | 'satisfactionClaim' | 'sourceSnapshotId'> & {
      readonly sourceSnapshotId?: string;
    },
  ) => void;
}): void {
  const nodeById = new Map(input.graph.nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, { target: string; type: string }[]>();
  for (const edge of input.graph.edges) {
    if (!input.options.indirectEdgeTypes.has(edge.type)) continue;
    const list = outgoing.get(edge.source) ?? [];
    list.push({ target: edge.target, type: edge.type });
    outgoing.set(edge.source, list);
  }

  for (const direct of input.directSubjects) {
    const startId = direct.graphNodeId;
    if (!startId || !nodeById.has(startId)) continue;

    type Frame = { id: string; depth: number; path: string[] };
    const queue: Frame[] = [{ id: startId, depth: 0, path: [startId] }];
    const visited = new Set<string>([startId]);

    while (queue.length > 0) {
      const frame = queue.shift()!;
      if (frame.depth >= input.options.maxIndirectDepth) continue;
      const neighbors = (outgoing.get(frame.id) ?? [])
        .slice()
        .sort((a, b) => a.target.localeCompare(b.target))
        .slice(0, input.options.maxIndirectFanOut);
      for (const neighbor of neighbors) {
        if (visited.has(neighbor.target)) continue;
        visited.add(neighbor.target);
        const path = [...frame.path, neighbor.target];
        const node = nodeById.get(neighbor.target);
        if (!node) continue;

        const catalogHit =
          input.catalog.find((c) => c.graphNodeId === neighbor.target) ??
          input.catalog.find((c) => c.canonicalId === neighbor.target);

        // Shared infrastructure: record relevance but do not promote as primary SUT merge key.
        const subject = input.upsertSubject({
          kind: catalogHit?.kind ?? mapGraphNodeType(node.type),
          canonicalId: catalogHit?.canonicalId ?? neighbor.target,
          displayName: catalogHit?.displayName ?? node.name ?? neighbor.target,
          graphNodeId: neighbor.target,
          featureId: catalogHit?.featureId,
          apiOperation: catalogHit?.apiOperation,
        });

        input.pushAssoc({
          testCaseId: input.testCase.id,
          subjectRefId: subject.id,
          classification: 'INDIRECT_STATIC_EVIDENCE',
          reviewStatus: 'proposed',
          reason: `Bounded indirect relevance via ${path.join(' → ')} (not behavioral verification)`,
          evidenceIds: [...input.testCase.evidenceIds],
          freshness: 'current',
          relationshipType: 'indirect-dependency',
          subjectRole: catalogHit?.sharedInfrastructure || node.sharedInfrastructure
            ? 'unresolved'
            : 'subject-under-test',
          relationshipPath: path,
          behavioralEvidenceKind: 'structural-only',
          analysisLimitations: [
            'Indirect relationship establishes relevance, not verification of every dependency',
            ...(catalogHit?.sharedInfrastructure || node.sharedInfrastructure
              ? ['Shared infrastructure must not merge unrelated features']
              : []),
          ],
        });

        queue.push({ id: neighbor.target, depth: frame.depth + 1, path });
      }
    }
  }
}

function associateAssertions(input: {
  readonly testCase: TestCaseRecord;
  readonly assertions: readonly TestAssertionRecord[];
  readonly directSubjects: readonly TestSubjectReference[];
  readonly catalog: readonly TraceabilitySourceCatalogEntry[];
  readonly businessRules: readonly BusinessRuleRecord[];
  readonly upsertSubject: (entry: {
    readonly kind: TestSubjectReference['kind'];
    readonly canonicalId: string;
    readonly displayName?: string;
    readonly graphNodeId?: string;
    readonly featureId?: string;
    readonly businessRuleId?: string;
    readonly requirementId?: string;
    readonly apiOperation?: string;
  }) => TestSubjectReference;
  readonly pushAssoc: (
    partial: Omit<TestAssociationRecord, 'id' | 'satisfactionClaim' | 'sourceSnapshotId'> & {
      readonly sourceSnapshotId?: string;
    },
  ) => void;
}): void {
  for (const assertion of input.assertions) {
    if (
      assertion.category === 'unsupported' ||
      assertion.analysisClassification === 'unsupported-framework'
    ) {
      // Keep unsupported semantics explicit without fabricating a subject identity.
      continue;
    }

    // Link assertion only to relevant SUT subjects (expression overlap or single primary SUT).
    const relevantSubjects = selectAssertionSubjects(assertion, input.directSubjects);
    for (const subject of relevantSubjects) {
      if (subject.kind === 'api-operation' && assertion.category === 'mock-interaction') {
        input.pushAssoc({
          testCaseId: input.testCase.id,
          subjectRefId: subject.id,
          classification: 'INDIRECT_STATIC_EVIDENCE',
          reviewStatus: 'proposed',
          reason: 'Mock interaction assertion — not real dependency execution',
          evidenceIds: [...assertion.evidenceIds],
          freshness: 'current',
          relationshipType: 'mock-interaction',
          assertionId: assertion.id,
          subjectRole: 'mock-dependency',
          behavioralEvidenceKind: 'structural-only',
          analysisLimitations: [
            'Verified mock call is not proof that the real dependency executed',
          ],
        });
        continue;
      }

      input.pushAssoc({
        testCaseId: input.testCase.id,
        subjectRefId: subject.id,
        classification: 'DIRECT_STATIC_EVIDENCE',
        reviewStatus: 'proposed',
        reason: `Assertion ${assertion.category} owned by test; structural link to ${subject.canonicalId}`,
        evidenceIds: [...assertion.evidenceIds],
        freshness: 'current',
        relationshipType: 'asserts-observed-outcome',
        assertionId: assertion.id,
        subjectRole: 'subject-under-test',
        behavioralEvidenceKind: 'structural-only',
      });
    }

    for (const rule of input.businessRules) {
      const comparison = compareAssertionToRule(assertion, rule);
      if (comparison.kind === 'none') continue;

      const subject = input.upsertSubject({
        kind: mapRuleCategoryToSubjectKind(rule.category),
        canonicalId: rule.id,
        displayName: rule.description,
        businessRuleId: rule.id,
        featureId: rule.featureIds[0],
      });

      input.pushAssoc({
        testCaseId: input.testCase.id,
        subjectRefId: subject.id,
        classification: comparison.classification,
        reviewStatus: comparison.reviewStatus,
        reason: comparison.reason,
        evidenceIds: [...assertion.evidenceIds, ...rule.evidenceIds].slice(0, 8),
        freshness: 'current',
        relationshipType: 'related-to-business-rule',
        assertionId: assertion.id,
        subjectRole: 'subject-under-test',
        behavioralEvidenceKind: comparison.behavioral,
        analysisLimitations: comparison.limitations,
      });
    }
  }
}

function associateBusinessRules(input: {
  readonly testCase: TestCaseRecord;
  readonly directSubjects: readonly TestSubjectReference[];
  readonly associations: readonly TestAssociationRecord[];
  readonly businessRules: readonly BusinessRuleRecord[];
  readonly evidencePool: readonly EvidenceReference[];
  readonly upsertSubject: (entry: {
    readonly kind: TestSubjectReference['kind'];
    readonly canonicalId: string;
    readonly displayName?: string;
    readonly graphNodeId?: string;
    readonly featureId?: string;
    readonly businessRuleId?: string;
  }) => TestSubjectReference;
  readonly pushAssoc: (
    partial: Omit<TestAssociationRecord, 'id' | 'satisfactionClaim' | 'sourceSnapshotId'> & {
      readonly sourceSnapshotId?: string;
    },
  ) => void;
}): void {
  const evidenceById = new Map(input.evidencePool.map((e) => [e.id, e]));

  for (const rule of input.businessRules) {
    // Structural rule links from exact tested symbols / ownership — graph membership optional.
    const ruleSymbols = rule.evidenceIds
      .map((id) => evidenceById.get(id))
      .filter((e): e is EvidenceReference => Boolean(e))
      .flatMap((e) => [e.symbolName, e.file].filter((x): x is string => Boolean(x)));

    const structuralHit = input.directSubjects.some((subject) => {
      if (subject.businessRuleId === rule.id || subject.canonicalId === rule.id) return true;
      return ruleSymbols.some(
        (sym) =>
          subject.displayName === sym ||
          subject.canonicalId.endsWith(`:${sym}`) ||
          subject.canonicalId.includes(sym),
      );
    });

    if (!structuralHit) continue;

    const subject = input.upsertSubject({
      kind: mapRuleCategoryToSubjectKind(rule.category),
      canonicalId: rule.id,
      displayName: rule.description,
      businessRuleId: rule.id,
      featureId: rule.featureIds[0],
    });
    if (
      input.associations.some(
        (a) =>
          a.testCaseId === input.testCase.id &&
          a.subjectRefId === subject.id &&
          a.relationshipType === 'related-to-business-rule',
      )
    ) {
      continue;
    }

    input.pushAssoc({
      testCaseId: input.testCase.id,
      subjectRefId: subject.id,
      classification: 'DIRECT_STATIC_EVIDENCE',
      reviewStatus: 'proposed',
      reason: `Structural relationship: tested subject overlaps rule owner evidence for ${rule.id}`,
      evidenceIds: [...rule.evidenceIds.slice(0, 4), ...input.testCase.evidenceIds.slice(0, 2)],
      freshness: 'current',
      relationshipType: 'related-to-business-rule',
      subjectRole: 'subject-under-test',
      behavioralEvidenceKind: 'structural-only',
      analysisLimitations:
        rule.featureIds.length === 0
          ? ['Business rule has no feature membership; association kept without graph requirement']
          : undefined,
    });
  }
}

function associateFeatures(input: {
  readonly testCase: TestCaseRecord;
  readonly associations: readonly TestAssociationRecord[];
  readonly subjectsByCanonical: Map<string, TestSubjectReference>;
  readonly features: readonly FeatureRecord[];
  readonly businessRules: readonly BusinessRuleRecord[];
  readonly upsertSubject: (entry: {
    readonly kind: TestSubjectReference['kind'];
    readonly canonicalId: string;
    readonly displayName?: string;
    readonly featureId?: string;
  }) => TestSubjectReference;
  readonly pushAssoc: (
    partial: Omit<TestAssociationRecord, 'id' | 'satisfactionClaim' | 'sourceSnapshotId'> & {
      readonly sourceSnapshotId?: string;
    },
  ) => void;
}): void {
  const subjectIds = new Set(
    input.associations
      .filter((a) => a.testCaseId === input.testCase.id && a.classification !== 'REJECTED')
      .map((a) => a.subjectRefId),
  );
  const subjects = [...input.subjectsByCanonical.values()].filter((s) => subjectIds.has(s.id));
  const ruleIds = new Set(
    subjects.filter((s) => s.businessRuleId).map((s) => s.businessRuleId!),
  );
  for (const a of input.associations) {
    if (a.testCaseId !== input.testCase.id) continue;
    if (a.relationshipType === 'related-to-business-rule') {
      const subj = [...input.subjectsByCanonical.values()].find((s) => s.id === a.subjectRefId);
      if (subj?.canonicalId) ruleIds.add(subj.canonicalId);
    }
  }

  for (const feature of input.features) {
    const reasons: string[] = [];
    let direct = false;

    for (const subject of subjects) {
      if (subject.featureId === feature.id) {
        reasons.push(`Subject ${subject.canonicalId} carries feature id`);
        direct = true;
      }
      if (feature.frontendSymbolRefs?.includes(subject.canonicalId)) {
        reasons.push(`Feature frontend symbol ref ${subject.canonicalId}`);
        direct = true;
      }
      if (feature.backendSymbolRefs?.includes(subject.canonicalId)) {
        reasons.push(`Feature backend symbol ref ${subject.canonicalId}`);
        direct = true;
      }
      if (
        subject.apiOperation &&
        feature.apiOperations?.includes(subject.apiOperation)
      ) {
        reasons.push(`API operation ${subject.apiOperation} in feature scope`);
        direct = true;
      }
      if (
        subject.graphNodeId &&
        feature.sharedDependencyRefs?.includes(subject.graphNodeId)
      ) {
        // Shared infra must not create a feature merge claim.
        continue;
      }
    }

    for (const ruleId of ruleIds) {
      if (feature.businessRuleIds.includes(ruleId)) {
        reasons.push(`Business rule ${ruleId} listed on feature`);
        direct = true;
      }
      const rule = input.businessRules.find((r) => r.id === ruleId);
      if (rule?.featureIds.includes(feature.id)) {
        reasons.push(`Rule ${ruleId} membership includes feature`);
        direct = true;
      }
    }

    if (!direct || reasons.length === 0) continue;

    const subject = input.upsertSubject({
      kind: 'feature',
      canonicalId: feature.id,
      displayName: feature.name,
      featureId: feature.id,
    });

    input.pushAssoc({
      testCaseId: input.testCase.id,
      subjectRefId: subject.id,
      classification: 'INFERRED',
      reviewStatus: 'proposed',
      reason: reasons.slice(0, 3).join('; '),
      evidenceIds: [...feature.evidenceIds.slice(0, 4), ...input.testCase.evidenceIds.slice(0, 2)],
      freshness: 'current',
      relationshipType: 'related-to-feature',
      subjectRole: 'subject-under-test',
      behavioralEvidenceKind: 'structural-only',
      analysisLimitations: [
        'Feature association is not a feature coverage claim',
        'Do not merge distinct features that only share infrastructure',
      ],
    });
  }
}

function associateRequirements(input: {
  readonly testCase: TestCaseRecord;
  readonly associations: readonly TestAssociationRecord[];
  readonly subjectsByCanonical: Map<string, TestSubjectReference>;
  readonly requirements: readonly ApprovedRequirement[];
  readonly requirementAssociations: readonly RequirementAssociationRecord[];
  readonly upsertSubject: (entry: {
    readonly kind: TestSubjectReference['kind'];
    readonly canonicalId: string;
    readonly displayName?: string;
    readonly requirementId?: string;
    readonly featureId?: string;
    readonly businessRuleId?: string;
  }) => TestSubjectReference;
  readonly pushAssoc: (
    partial: Omit<TestAssociationRecord, 'id' | 'satisfactionClaim' | 'sourceSnapshotId'> & {
      readonly sourceSnapshotId?: string;
    },
  ) => void;
  readonly diagnostics: Array<{ code: string; message: string; testCaseId?: string }>;
}): void {
  const relatedRuleIds = new Set<string>();
  const relatedFeatureIds = new Set<string>();
  for (const a of input.associations) {
    if (a.testCaseId !== input.testCase.id) continue;
    const subj = [...input.subjectsByCanonical.values()].find((s) => s.id === a.subjectRefId);
    if (!subj) continue;
    if (subj.businessRuleId) relatedRuleIds.add(subj.businessRuleId);
    if (subj.kind === 'business-rule' || subj.kind === 'validation-rule' || subj.kind === 'authorization-rule' || subj.kind === 'state-transition' || subj.kind === 'ownership-restriction') {
      relatedRuleIds.add(subj.canonicalId);
    }
    if (subj.featureId) relatedFeatureIds.add(subj.featureId);
    if (subj.kind === 'feature') relatedFeatureIds.add(subj.canonicalId);
  }

  for (const req of input.requirements) {
    if (req.status === 'superseded' || req.supersededByRequirementId) {
      // Superseded revisions stay historical — do not propose as current.
      continue;
    }

    const reviewedLinks = input.requirementAssociations.filter(
      (ra) =>
        ra.requirementId === req.id &&
        ra.requirementRevision === req.revision &&
        (ra.reviewStatus === 'accepted' || ra.reviewStatus === 'proposed') &&
        !ra.claimsRequirementSatisfaction,
    );

    const viaRule = reviewedLinks.some(
      (ra) =>
        (ra.kind === 'requirement-rule' || ra.targetId.startsWith('rule:')) &&
        relatedRuleIds.has(ra.targetId),
    );
    const viaFeature = reviewedLinks.some(
      (ra) =>
        (ra.kind === 'requirement-feature' || ra.targetId.startsWith('feat:')) &&
        relatedFeatureIds.has(ra.targetId),
    );
    const viaDirectIds =
      req.businessRuleIds.some((id) => relatedRuleIds.has(id)) ||
      req.featureIds.some((id) => relatedFeatureIds.has(id));

    if (!viaRule && !viaFeature && !viaDirectIds) continue;

    const hasStructured =
      (req.structuredAcceptance && req.structuredAcceptance.length > 0) ||
      req.acceptanceCriteria.length > 0;
    const nonComparable =
      !req.structuredAcceptance?.length ||
      (req.nonMachineComparableCriteriaIndexes?.length ?? 0) ===
        req.acceptanceCriteria.length;

    const subject = input.upsertSubject({
      kind: 'approved-requirement',
      canonicalId: `${req.id}@${req.revision}`,
      displayName: req.title ?? req.statement.slice(0, 80),
      requirementId: req.id,
    });

    if (nonComparable && !req.structuredAcceptance?.length) {
      input.pushAssoc({
        testCaseId: input.testCase.id,
        subjectRefId: subject.id,
        classification: 'UNRESOLVED',
        reviewStatus: 'unresolved',
        reason:
          'Natural-language requirement without reliably comparable structured criteria — not machine-verifiable',
        evidenceIds: [...input.testCase.evidenceIds.slice(0, 2)],
        freshness: 'current',
        relationshipType: 'related-to-requirement-revision',
        requirementRevision: req.revision,
        behavioralEvidenceKind: 'unsupported-semantic',
        subjectRole: 'unresolved',
        analysisLimitations: [
          'Lexical similarity alone is not proof of requirement satisfaction',
          'Do not treat natural-language-only requirements as machine-verifiable',
        ],
      });
      input.diagnostics.push({
        code: 'NON_MACHINE_COMPARABLE_REQUIREMENT',
        message: `Requirement ${req.id}@${req.revision} lacks structured comparable criteria`,
        testCaseId: input.testCase.id,
      });
      continue;
    }

    // Assertion-to-criterion: at most partial — never full satisfaction.
    const matchedCriteria = matchStructuredCriteria(
      input.associations,
      input.testCase.id,
      req.structuredAcceptance ?? [],
    );

    input.pushAssoc({
      testCaseId: input.testCase.id,
      subjectRefId: subject.id,
      classification: 'PROPOSED',
      reviewStatus: 'proposed',
      reason: hasStructured
        ? `Proposed requirement relevance via reviewed rule/feature links; matched structured criteria ${matchedCriteria}/${req.structuredAcceptance?.length ?? req.acceptanceCriteria.length} — not full satisfaction`
        : 'Structural requirement relevance only',
      evidenceIds: [...input.testCase.evidenceIds.slice(0, 3)],
      freshness: 'current',
      relationshipType: 'related-to-requirement-revision',
      requirementRevision: req.revision,
      behavioralEvidenceKind:
        matchedCriteria > 0 ? 'potential-behavioral' : 'structural-only',
      subjectRole: 'subject-under-test',
      analysisLimitations: [
        'One matched acceptance criterion must not be treated as full requirement satisfaction',
        'Proposed associations are not auto-approved',
        'Approved requirement text is not mutated',
      ],
    });
  }
}

function mergePreservedAssociations(input: {
  readonly current: TestAssociationRecord[];
  readonly previous: readonly TestAssociationRecord[];
  readonly previousSubjects: readonly TestSubjectReference[];
  readonly subjectsByCanonical: Map<string, TestSubjectReference>;
  readonly sourceSnapshotId: string;
}): { readonly associations: TestAssociationRecord[]; readonly preservedCount: number } {
  const byId = new Map(input.current.map((a) => [a.id, a]));
  let preservedCount = 0;

  for (const prev of input.previous) {
    const keepReview =
      prev.reviewStatus === 'accepted' ||
      prev.reviewStatus === 'rejected' ||
      prev.classification === 'HUMAN_REVIEWED' ||
      prev.classification === 'REJECTED';

    if (!keepReview) continue;

    // Ensure subject exists.
    const prevSubject =
      input.previousSubjects.find((s) => s.id === prev.subjectRefId) ??
      [...input.subjectsByCanonical.values()].find((s) => s.id === prev.subjectRefId);
    if (prevSubject && !input.subjectsByCanonical.has(prevSubject.canonicalId)) {
      input.subjectsByCanonical.set(prevSubject.canonicalId, prevSubject);
    }

    const existing = byId.get(prev.id);
    if (existing) {
      byId.set(prev.id, {
        ...existing,
        reviewStatus: prev.reviewStatus,
        reviewedBy: prev.reviewedBy,
        reviewedAt: prev.reviewedAt,
        classification:
          prev.classification === 'REJECTED' || prev.classification === 'HUMAN_REVIEWED'
            ? prev.classification
            : existing.classification,
        satisfactionClaim: 'unverified',
      });
      preservedCount += 1;
      continue;
    }

    byId.set(prev.id, {
      ...prev,
      freshness: prev.freshness === 'historical' ? 'historical' : 'stale',
      // Containing-snapshot referential integrity only — evidence ids stay unchanged.
      sourceSnapshotId: input.sourceSnapshotId,
      originalSourceSnapshotId:
        prev.originalSourceSnapshotId ??
        (prev.sourceSnapshotId !== input.sourceSnapshotId
          ? prev.sourceSnapshotId
          : prev.originalSourceSnapshotId),
      satisfactionClaim: 'unverified',
      analysisLimitations: [
        ...(prev.analysisLimitations ?? []),
        'Preserved reviewed/rejected association; current analyzer output incomplete for this link',
        prev.sourceSnapshotId !== input.sourceSnapshotId
          ? `Original sourceSnapshotId was ${prev.sourceSnapshotId}`
          : 'Freshness marks evidence as non-current',
      ],
    });
    preservedCount += 1;
  }

  // Also preserve explicitly historical freshness records.
  for (const prev of input.previous) {
    if (prev.freshness !== 'historical' && prev.freshness !== 'stale') continue;
    if (byId.has(prev.id)) continue;
    if (prev.reviewStatus === 'accepted' || prev.reviewStatus === 'rejected') continue;
    const prevSubject = input.previousSubjects.find((s) => s.id === prev.subjectRefId);
    if (prevSubject && !input.subjectsByCanonical.has(prevSubject.canonicalId)) {
      input.subjectsByCanonical.set(prevSubject.canonicalId, prevSubject);
    }
    byId.set(prev.id, {
      ...prev,
      sourceSnapshotId: input.sourceSnapshotId,
      originalSourceSnapshotId:
        prev.originalSourceSnapshotId ??
        (prev.sourceSnapshotId !== input.sourceSnapshotId
          ? prev.sourceSnapshotId
          : prev.originalSourceSnapshotId),
      satisfactionClaim: 'unverified',
      analysisLimitations: [
        ...(prev.analysisLimitations ?? []),
        'Historical/stale evidence must not be presented as current',
        prev.sourceSnapshotId !== input.sourceSnapshotId
          ? `Original sourceSnapshotId was ${prev.sourceSnapshotId}`
          : 'Historical freshness preserved',
      ],
    });
    preservedCount += 1;
  }

  return { associations: [...byId.values()], preservedCount };
}

function extractInvocationTargets(inv: TestInvocationObservation): {
  readonly names: string[];
  readonly apiOperation?: string;
  readonly httpHint?: string;
} {
  const text = inv.expression;
  const names: string[] = [];

  if (inv.kind === 'render') {
    const jsx = text.match(/<([A-Z][A-Za-z0-9_]*)\b/);
    if (jsx) names.push(jsx[1]!);
    const ident = text.match(/render\(\s*([A-Z][A-Za-z0-9_]*)\s*\)/);
    if (ident) names.push(ident[1]!);
  } else if (inv.kind === 'hook-render') {
    const hook = text.match(/renderHook\(\s*\(\s*\)\s*=>\s*([A-Za-z_][A-Za-z0-9_]*)/);
    if (hook) names.push(hook[1]!);
    const bare = text.match(/\b(use[A-Z][A-Za-z0-9_]*)\b/);
    if (bare) names.push(bare[1]!);
  } else if (inv.kind === 'function-call' || inv.kind === 'service-call') {
    // Bare Roslyn MinimallyQualified names: Type, Type.Method, Namespace.Type
    if (!text.includes('(') && /^[A-Za-z_][A-Za-z0-9_.]*$/.test(text.trim())) {
      const parts = text.trim().split('.');
      names.push(parts[parts.length - 1]!);
      if (parts.length >= 2) names.push(parts[parts.length - 2]!);
    } else {
      const propCall = text.match(/\b([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      if (propCall) {
        names.push(propCall[2]!);
        names.push(propCall[1]!);
      } else {
        const call = text.match(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
        if (call && !['expect', 'render', 'renderHook', 'describe', 'it', 'test'].includes(call[1]!)) {
          names.push(call[1]!);
        }
      }
    }
  } else if (inv.kind === 'http-request' || inv.kind.startsWith('mock')) {
    const fromHelper = extractHttpOperationsFromText(text);
    if (fromHelper.length > 0) {
      return {
        names,
        apiOperation: fromHelper[0]!.apiOperation,
        httpHint: fromHelper[0]!.apiOperation,
      };
    }
    const client = text.match(/\b([A-Za-z_][A-Za-z0-9_]*)\.(get|post|put|patch|delete)\b/i);
    if (client) names.push(client[1]!);
  }

  return { names: [...new Set(names)], httpHint: undefined };
}

function resolveNameAgainstCatalog(
  name: string,
  catalog: readonly TraceabilitySourceCatalogEntry[],
): TraceabilitySourceCatalogEntry[] {
  const normalized = name.trim();
  // Namespace roots are not subjects.
  const byExact = catalog.filter((entry) => {
    if (entry.symbolName === normalized) return true;
    if (entry.displayName === normalized) return true;
    if (entry.exportNames?.includes(normalized)) return true;
    if (entry.aliases?.includes(normalized)) return true;
    return false;
  });
  if (byExact.length > 0) return byExact;
  return [];
}

function classifySubjectRole(
  inv: TestInvocationObservation,
  name: string | undefined,
  catalog: readonly TraceabilitySourceCatalogEntry[],
): TestSubjectRole {
  if (inv.kind === 'mock-setup' || inv.kind === 'mock-return' || inv.kind === 'mock-verify') {
    return 'mock-dependency';
  }
  if (name) {
    const hit = resolveNameAgainstCatalog(name, catalog)[0];
    if (hit?.defaultRole) return hit.defaultRole;
    if (SETUP_NAME_HINTS.test(name)) return 'setup-helper';
    if (CLEANUP_NAME_HINTS.test(name)) return 'cleanup';
  }
  if (inv.kind === 'render' || inv.kind === 'hook-render' || inv.kind === 'service-call') {
    return 'subject-under-test';
  }
  if (inv.kind === 'function-call') return 'subject-under-test';
  return 'unresolved';
}

function relationshipForInvocation(
  inv: TestInvocationObservation,
  role: TestSubjectRole,
): TestRelationshipType {
  if (role === 'setup-helper' || role === 'fixture-factory' || role === 'cleanup') return 'setup-only';
  if (inv.kind === 'render') return 'renders-component';
  if (inv.kind === 'hook-render') return 'renders-hook';
  if (inv.kind === 'http-request') return 'calls-api-operation';
  if (inv.kind.startsWith('mock')) return 'mock-interaction';
  return 'invokes-symbol';
}

function describeStructuralReason(
  inv: TestInvocationObservation,
  hit: TraceabilitySourceCatalogEntry,
  role: TestSubjectRole,
): string {
  if (role === 'setup-helper') {
    return `Setup helper invocation of ${hit.displayName} (${inv.kind}) — not primary SUT`;
  }
  if (inv.kind === 'render') return `Component render of ${hit.displayName}`;
  if (inv.kind === 'hook-render') return `Hook render of ${hit.displayName}`;
  if (inv.kind === 'service-call') return `Service invocation of ${hit.displayName}`;
  return `Direct static invocation of ${hit.displayName} via ${inv.kind}`;
}

function mapGraphNodeType(type: string): TestSubjectReference['kind'] {
  switch (type) {
    case 'COMPONENT':
      return 'react-component';
    case 'HOOK':
      return 'react-hook';
    case 'FUNCTION':
      return 'function';
    case 'API_OPERATION':
      return 'api-operation';
    default:
      return 'graph-node';
  }
}

function mapRuleCategoryToSubjectKind(
  category: BusinessRuleRecord['category'],
): TestSubjectReference['kind'] {
  switch (category) {
    case 'validation':
      return 'validation-rule';
    case 'authorization':
      return 'authorization-rule';
    case 'ownership':
      return 'ownership-restriction';
    case 'state-transition':
      return 'state-transition';
    case 'persistence-constraint':
      return 'persistence-behavior';
    default:
      return 'business-rule';
  }
}

function selectAssertionSubjects(
  assertion: TestAssertionRecord,
  directSubjects: readonly TestSubjectReference[],
): TestSubjectReference[] {
  if (directSubjects.length === 0) return [];
  if (directSubjects.length === 1) return [...directSubjects];
  const hay = normalizeExpr(
    [assertion.actualExpression, assertion.expectedValueOrCondition, assertion.target]
      .filter(Boolean)
      .join(' '),
  );
  const overlapped = directSubjects.filter((s) => {
    const token = normalizeExpr(s.displayName ?? s.canonicalId);
    return token && hay.includes(token.split(':').pop() ?? token);
  });
  if (overlapped.length > 0) return overlapped;
  // Prefer non-api primary subjects when no expression overlap.
  const nonApi = directSubjects.filter((s) => s.kind !== 'api-operation');
  return nonApi.length > 0 ? [nonApi[0]!] : [directSubjects[0]!];
}

function compareAssertionToRule(
  assertion: TestAssertionRecord,
  rule: BusinessRuleRecord,
): {
  readonly kind: 'none' | 'match' | 'polarity-conflict' | 'potential';
  readonly classification: TestAssociationClassification;
  readonly reviewStatus: TestAssociationRecord['reviewStatus'];
  readonly reason: string;
  readonly behavioral: BehavioralEvidenceKind;
  readonly limitations?: readonly string[];
} {
  const condition = rule.condition;
  if (!condition || condition.kind === 'opaque') {
    return { kind: 'none', classification: 'UNRESOLVED', reviewStatus: 'unresolved', reason: '', behavioral: 'unsupported-semantic' };
  }

  const actual = normalizeExpr(assertion.actualExpression);
  const expected = normalizeExpr(assertion.expectedValueOrCondition);
  const subject = normalizeExpr(condition.subject);
  const value = 'value' in condition ? normalizeExpr(String(condition.value)) : '';

  const subjectOverlap =
    (actual && subject && (actual.includes(subject) || subject.includes(actual))) ||
    (expected && subject && (expected.includes(subject) || subject.includes(expected)));

  const outcomeText = normalizeExpr(
    [rule.observedOutcome, rule.rejectionOutcome, rule.description].filter(Boolean).join(' '),
  );
  const expectedOverlap =
    expected &&
    outcomeText &&
    (outcomeText.includes(expected) || expected.includes(normalizeExpr(rule.rejectionOutcome ?? '')));

  if (assertion.polarity === 'negative' && condition.kind === 'equals' && expectedOverlap) {
    // Assertion verifies opposite polarity of a positive rule outcome.
    return {
      kind: 'polarity-conflict',
      classification: 'AMBIGUOUS',
      reviewStatus: 'unresolved',
      reason: `Assertion polarity conflicts with rule ${rule.id} outcome — not treated as verification`,
      behavioral: 'ambiguous',
      limitations: [
        'Opposite polarity must not be counted as supporting the business rule outcome',
      ],
    };
  }

  if (
    assertion.category === 'http-status' &&
    assertion.expectedHttpStatus !== undefined &&
    (rule.rejectionOutcome?.includes(String(assertion.expectedHttpStatus)) ||
      rule.observedOutcome?.includes(String(assertion.expectedHttpStatus)))
  ) {
    return {
      kind: 'match',
      classification: 'DIRECT_STATIC_EVIDENCE',
      reviewStatus: 'proposed',
      reason: `Assertion HTTP status ${assertion.expectedHttpStatus} consistent with rule ${rule.id} outcome`,
      behavioral: 'assertion-outcome-supported',
      limitations: [
        'Frontend UI/status assertion does not establish backend enforcement by itself',
        'Consistency is not proof the implementation is correct',
      ],
    };
  }

  if (condition.kind === 'equals' || condition.kind === 'not-equals') {
    const valueMatch = expected && value && expected === value;
    if (subjectOverlap && valueMatch) {
      const polarityOk =
        (condition.kind === 'equals' && assertion.polarity !== 'negative') ||
        (condition.kind === 'not-equals' && assertion.polarity === 'negative');
      if (!polarityOk && assertion.polarity !== 'unknown') {
        return {
          kind: 'polarity-conflict',
          classification: 'AMBIGUOUS',
          reviewStatus: 'unresolved',
          reason: `Assertion polarity does not align with rule condition ${rule.id}`,
          behavioral: 'ambiguous',
        };
      }
      return {
        kind: 'match',
        classification: 'DIRECT_STATIC_EVIDENCE',
        reviewStatus: 'proposed',
        reason: `Assertion operands consistent with structured condition on rule ${rule.id}`,
        behavioral: 'assertion-outcome-supported',
        limitations: ['Supported assertion match does not prove implementation correctness'],
      };
    }
  }

  if (condition.kind === 'truthy' || condition.kind === 'falsy') {
    if (subjectOverlap && (assertion.category === 'truthiness' || assertion.category === 'ui-behavior')) {
      const wantsTruthy = condition.kind === 'truthy';
      const assertsNegative = assertion.polarity === 'negative';
      if (wantsTruthy === assertsNegative) {
        return {
          kind: 'polarity-conflict',
          classification: 'AMBIGUOUS',
          reviewStatus: 'unresolved',
          reason: `UI/truthiness assertion polarity conflicts with rule ${rule.id}`,
          behavioral: 'ambiguous',
          limitations: [
            'Frontend UI assertion must not be treated as backend enforcement evidence',
          ],
        };
      }
      return {
        kind: 'match',
        classification: 'DIRECT_STATIC_EVIDENCE',
        reviewStatus: 'proposed',
        reason: `UI/truthiness assertion consistent with rule ${rule.id} (layer-scoped)`,
        behavioral: 'assertion-outcome-supported',
        limitations: [
          'Frontend publishing restriction assertion does not establish backend authorization rejection',
        ],
      };
    }
  }

  // Prefer miss over weak textual co-occurrence. Potential links require both
  // subject token overlap and a shared outcome/value token.
  if (subjectOverlap && expectedOverlap) {
    return {
      kind: 'potential',
      classification: 'INFERRED',
      reviewStatus: 'proposed',
      reason: `Potential behavioral relationship to rule ${rule.id}; evidence incomplete`,
      behavioral: 'potential-behavioral',
      limitations: ['Incomplete evidence — not a confirmed scenario match'],
    };
  }

  return { kind: 'none', classification: 'UNRESOLVED', reviewStatus: 'unresolved', reason: '', behavioral: 'unsupported-semantic' };
}

function matchStructuredCriteria(
  associations: readonly TestAssociationRecord[],
  testCaseId: string,
  criteria: readonly StructuredCondition[],
): number {
  if (criteria.length === 0) return 0;
  let matched = 0;
  for (const criterion of criteria) {
    const value = 'value' in criterion ? normalizeExpr(String(criterion.value)) : '';
    const subject = normalizeExpr(criterion.subject);
    const hit = associations.some((a) => {
      if (a.testCaseId !== testCaseId) return false;
      if (a.behavioralEvidenceKind !== 'assertion-outcome-supported') return false;
      const hay = normalizeExpr(a.reason);
      return (
        (value && hay.includes(value)) ||
        (subject && hay.includes(subject)) ||
        a.relationshipType === 'related-to-business-rule'
      );
    });
    if (hit) matched += 1;
  }
  return matched;
}

function normalizeExpr(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/['"`]/g, '').replace(/\s+/g, ' ');
}

function seedCatalogFromGraph(
  graph: TraceabilityGraphView | undefined,
  existing: readonly TraceabilitySourceCatalogEntry[],
): TraceabilitySourceCatalogEntry[] {
  if (!graph) return [];
  const existingIds = new Set(existing.map((e) => e.canonicalId));
  const existingGraphIds = new Set(
    existing.map((e) => e.graphNodeId).filter((id): id is string => Boolean(id)),
  );
  const seeded: TraceabilitySourceCatalogEntry[] = [];
  for (const node of graph.nodes) {
    if (!node.name || !node.id) continue;
    if (existingIds.has(node.id) || existingGraphIds.has(node.id)) continue;
    const kind = graphNodeTypeToSubjectKind(node.type);
    if (!kind) continue;
    // Skip opaque ASP.NET test-method nodes — they are not production subjects.
    if (node.id.startsWith('aspnet:test:')) continue;
    const apiOperation =
      node.type === 'API_OPERATION'
        ? node.name.startsWith('operation:')
          ? node.name.slice('operation:'.length)
          : node.id.startsWith('operation:')
            ? node.id.slice('operation:'.length)
            : node.name
        : undefined;
    const resolvedKind =
      node.id.startsWith('backend:endpoint:') && kind === 'function' ? 'aspnet-endpoint' : kind;
    seeded.push({
      canonicalId: node.id,
      kind: resolvedKind,
      displayName: node.name,
      symbolName: node.name.includes('.') ? node.name.split('.').pop() : node.name,
      exportNames: [node.name.includes('.') ? (node.name.split('.').pop() as string) : node.name],
      file: node.file,
      graphNodeId: node.id,
      apiOperation,
      sharedInfrastructure: node.sharedInfrastructure,
    });
  }

  // Attach apiOperation onto endpoint catalog entries from DEPENDS_ON → operation edges.
  const byId = new Map(seeded.map((e) => [e.canonicalId, e]));
  for (const edge of graph.edges) {
    if (edge.type !== 'DEPENDS_ON') continue;
    if (!edge.source.startsWith('backend:endpoint:')) continue;
    if (!edge.target.startsWith('operation:')) continue;
    const ep = byId.get(edge.source);
    if (!ep || ep.apiOperation) continue;
    const op = edge.target.slice('operation:'.length);
    byId.set(edge.source, { ...ep, apiOperation: op, kind: 'aspnet-endpoint' });
  }

  return [...byId.values()];
}

function dedupeCatalogByCanonical(
  entries: readonly TraceabilitySourceCatalogEntry[],
): TraceabilitySourceCatalogEntry[] {
  const seen = new Set<string>();
  const out: TraceabilitySourceCatalogEntry[] = [];
  for (const e of entries) {
    if (seen.has(e.canonicalId)) continue;
    seen.add(e.canonicalId);
    out.push(e);
  }
  return out;
}

function associateHttpHit(input: {
  readonly hit: TraceabilitySourceCatalogEntry;
  readonly inv: TestInvocationObservation;
  readonly role: TestSubjectRole;
  readonly testCaseId: string;
  readonly upsertSubject: (entry: {
    readonly kind: TestSubjectReference['kind'];
    readonly canonicalId: string;
    readonly displayName?: string;
    readonly graphNodeId?: string;
    readonly featureId?: string;
    readonly businessRuleId?: string;
    readonly requirementId?: string;
    readonly apiOperation?: string;
    readonly unresolvedReason?: string;
  }) => TestSubjectReference;
  readonly pushAssoc: (
    partial: Omit<TestAssociationRecord, 'id' | 'satisfactionClaim' | 'sourceSnapshotId'> & {
      readonly sourceSnapshotId?: string;
    },
  ) => void;
  readonly seenCanonical: Set<string>;
  readonly directSubjects: TestSubjectReference[];
  readonly endpointNote?: string;
}): void {
  const { hit, inv } = input;
  const subject = input.upsertSubject({
    kind:
      hit.kind === 'other'
        ? hit.canonicalId.startsWith('backend:endpoint:')
          ? 'aspnet-endpoint'
          : 'api-operation'
        : hit.kind,
    canonicalId: hit.canonicalId,
    displayName: hit.displayName,
    graphNodeId: hit.graphNodeId,
    apiOperation: hit.apiOperation,
    featureId: hit.featureId,
  });
  if (!input.seenCanonical.has(subject.canonicalId)) {
    input.seenCanonical.add(subject.canonicalId);
    input.directSubjects.push(subject);
  }
  const isMock = inv.kind === 'mock-setup' || inv.kind === 'mock-return' || inv.kind === 'mock-verify';
  input.pushAssoc({
    testCaseId: input.testCaseId,
    subjectRefId: subject.id,
    classification: isMock ? 'INDIRECT_STATIC_EVIDENCE' : 'DIRECT_STATIC_EVIDENCE',
    reviewStatus: 'proposed',
    reason: isMock
      ? `Mocked API interaction for ${hit.apiOperation ?? hit.canonicalId} — not backend execution evidence`
      : input.endpointNote
        ? `${input.endpointNote} via HTTP evidence`
        : `Direct HTTP/API invocation evidence for ${hit.apiOperation ?? hit.canonicalId}`,
    evidenceIds: [...inv.evidenceIds],
    freshness: 'current',
    relationshipType: isMock ? 'mock-interaction' : 'calls-api-operation',
    subjectRole: isMock ? 'mock-dependency' : input.role,
    behavioralEvidenceKind: 'structural-only',
    analysisLimitations: isMock
      ? [
          'Mocked HTTP response is not evidence that the backend produced that response',
          'Do not infer API contract compliance from mock setup alone',
        ]
      : hit.canonicalId.startsWith('backend:endpoint:')
        ? [
            'Endpoint association derived from HTTP route evidence matching the operation the endpoint implements',
            'Not a guarantee the handler body executed',
          ]
        : undefined,
  });
}

function graphNodeTypeToSubjectKind(
  type: string,
): TraceabilitySourceCatalogEntry['kind'] | undefined {
  switch (type) {
    case 'FUNCTION':
      return 'function';
    case 'REACT_COMPONENT':
      return 'react-component';
    case 'REACT_HOOK':
      return 'react-hook';
    case 'API_OPERATION':
      return 'api-operation';
    case 'DTO':
      return 'dto';
    case 'MODULE':
      return 'other';
    case 'API_CALL':
      return 'other';
    default:
      return undefined;
  }
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    if (!key) continue;
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }
  return map;
}
