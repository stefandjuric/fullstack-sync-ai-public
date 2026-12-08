import {
  analyzeChangeImpact,
  GRAPH_SCHEMA_VERSION,
  type ChangeImpact,
  type GraphEdge,
  type GraphNode,
  type NodeType,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import { createHash } from 'node:crypto';
import { assessTestImpactCompatibility } from './impact-compatibility.js';
import type {
  AffectedAssertionReference,
  ImpactAnalysisCoverage,
  ImpactAnalysisDiagnostic,
  ImpactCompatibilityReport,
  TestImpactChangeInput,
  TestImpactFinding,
  TestImpactPath,
  TestImpactReasonCode,
  TestImpactReport,
  TestImpactRequest,
  TestSelectionRecommendation,
  TestImpactExecutionMetrics,
  TestImpactClassification,
} from './impact-types.js';
import { TEST_IMPACT_SCHEMA_VERSION } from './impact-types.js';
import type {
  TestAssociationRecord,
  TestCaseRecord,
  TestIntelligenceSnapshot,
  TestSubjectReference,
} from './types.js';
import type { TraceabilityGraphView } from './traceability-types.js';

export const TEST_IMPACT_NOTE =
  'Impact identifies existing tests associated with changed subjects via static evidence. Reachability and association do not predict test failure, prove requirement satisfaction, or guarantee that unselected tests are safe to skip.';

const CLASSIFICATION_RANK: Record<TestImpactClassification, number> = {
  DIRECTLY_AFFECTED: 0,
  TEST_SOURCE_CHANGED: 1,
  INDIRECTLY_AFFECTED: 2,
  POTENTIALLY_AFFECTED: 3,
  HISTORICALLY_ASSOCIATED: 4,
  UNRESOLVED_IMPACT: 5,
  NO_IMPACT_IDENTIFIED: 6,
};

const SELECTION_FOR: Record<
  TestImpactClassification,
  TestSelectionRecommendation['category'] | null
> = {
  DIRECTLY_AFFECTED: 'recommended-direct',
  INDIRECTLY_AFFECTED: 'recommended-indirect',
  POTENTIALLY_AFFECTED: 'potential-review',
  TEST_SOURCE_CHANGED: 'changed-test-declaration',
  HISTORICALLY_ASSOCIATED: 'historical-or-unavailable',
  UNRESOLVED_IMPACT: 'potential-review',
  NO_IMPACT_IDENTIFIED: null,
};

/**
 * Deterministic evidence-backed test impact analysis.
 * Reuses `analyzeChangeImpact`, F10.3 associations, and documentation change/drift inputs.
 * Does not execute tests, generate tests, or mutate approved requirements.
 */
export function analyzeTestImpact(request: TestImpactRequest): TestImpactReport {
  const t0 = now();
  const diagnostics: ImpactAnalysisDiagnostic[] = [];
  const compatibility = assessTestImpactCompatibility(request);

  if (compatibility.state === 'incompatible') {
    return blockedReport(request, compatibility, diagnostics, [
      {
        code: 'INCOMPATIBLE_SNAPSHOTS',
        severity: 'error',
        message: compatibility.blockers.join('; ') || 'Incompatible impact inputs',
      },
    ]);
  }

  const tNorm = now();
  const normalized = normalizeChangeSeeds(request);
  const changeNormalizationMs = now() - tNorm;

  if (normalized.crossProjectRejected) {
    diagnostics.push({
      code: 'CROSS_PROJECT_REJECTED',
      severity: 'error',
      message: 'Cross-project evidence was rejected',
    });
    return blockedReport(request, compatibility, diagnostics, diagnostics);
  }

  const snap = request.testIntelligence;
  const subjectsById = new Map(snap.subjects.map((s) => [s.id, s]));
  const testsById = new Map(snap.testCases.map((t) => [t.id, t]));

  const tGraph = now();
  const graphDependentIds = collectGraphDependents(request, normalized.graphSeedNodeIds, diagnostics);
  const graphImpactMs = now() - tGraph;

  const tLookup = now();
  const findingMap = new Map<string, MutableFinding>();
  const unresolvedPaths: TestImpactPath[] = [];
  const associationsConsulted: Array<
    TestImpactReport['associationsConsulted'][number]
  > = [];

  // Formatting-only: explicit non-behavioral finding
  if (
    (request.change.formattingOnlyFiles?.length ?? 0) > 0 &&
    normalized.behavioralSeedsEmpty
  ) {
    addFinding(findingMap, {
      classification: 'NO_IMPACT_IDENTIFIED',
      reasonCodes: ['formatting-only-no-behavioral-impact'],
      reasons: [
        `Formatting-only change on ${request.change.formattingOnlyFiles!.join(', ')} — no confirmed behavioral impact`,
      ],
      paths: [],
      evidenceIds: [],
      freshness: 'current',
      limitations: [
        'Formatting-only changes are not treated as confirmed behavioral impact',
      ],
      assertionIds: [],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
    });
  }

  // Direct / historical association lookup for changed subjects
  for (const association of snap.associations) {
    if (association.classification === 'REJECTED') continue;
    const subject = subjectsById.get(association.subjectRefId);
    if (!subject) continue;

    const match = matchAssociationToChange(
      association,
      subject,
      request.change,
      normalized,
      graphDependentIds,
    );
    if (!match) continue;

    associationsConsulted.push({
      id: association.id,
      testCaseId: association.testCaseId,
      subjectRefId: association.subjectRefId,
      freshness: association.freshness,
      originalSourceSnapshotId: association.originalSourceSnapshotId,
    });

    const test = testsById.get(association.testCaseId);
    if (request.change.removedTestCaseIds?.includes(association.testCaseId)) {
      addFinding(findingMap, {
        classification: 'HISTORICALLY_ASSOCIATED',
        testCaseId: association.testCaseId,
        testName: test?.name,
        subjectCanonicalId: subject.canonicalId,
        associationId: association.id,
        reasonCodes: ['removed-test-not-executable', ...match.reasonCodes],
        reasons: [
          `Test ${association.testCaseId} no longer exists; historical association retained`,
          ...match.reasons,
        ],
        paths: match.paths,
        evidenceIds: [...association.evidenceIds],
        freshness: association.freshness,
        originalSourceSnapshotId: association.originalSourceSnapshotId,
        limitations: [
          ...(association.analysisLimitations ?? []),
          'Removed tests must not be recommended as executable',
          ...match.limitations,
        ],
        assertionIds: association.assertionId ? [association.assertionId] : [],
        apiOperationIds: subject.apiOperation
          ? [subject.apiOperation]
          : subject.kind === 'api-operation'
            ? [subject.canonicalId.replace(/^operation:/, '')]
            : [],
        businessRuleIds: subject.businessRuleId ? [subject.businessRuleId] : [],
        featureIds: subject.featureId ? [subject.featureId] : [],
        requirementKeys: subject.requirementId
          ? [
              `${subject.requirementId}@${association.requirementRevision ?? '?'}`,
            ]
          : [],
      });
      continue;
    }

    // Import-only: never promote to DIRECTLY_AFFECTED
    if (match.importOnly) {
      addFinding(findingMap, {
        classification: 'POTENTIALLY_AFFECTED',
        testCaseId: association.testCaseId,
        testName: test?.name,
        subjectCanonicalId: subject.canonicalId,
        associationId: association.id,
        reasonCodes: ['import-only-not-confirmed', ...match.reasonCodes],
        reasons: match.reasons,
        paths: match.paths,
        evidenceIds: [...association.evidenceIds],
        freshness: association.freshness,
        originalSourceSnapshotId: association.originalSourceSnapshotId,
        limitations: [
          'Import-only relationships are not confirmed semantic impact',
          ...match.limitations,
        ],
        assertionIds: association.assertionId ? [association.assertionId] : [],
        apiOperationIds: [],
        businessRuleIds: [],
        featureIds: [],
        requirementKeys: [],
      });
      continue;
    }

    // Mock path: keep as potential / indirect — not backend verification
    const mockLimitation =
      association.relationshipType === 'mock-interaction' ||
      association.subjectRole === 'mock-dependency'
        ? (['Mocked frontend response is not backend verification'] as const)
        : [];

    addFinding(findingMap, {
      classification: match.classification,
      testCaseId: association.testCaseId,
      testName: test?.name,
      subjectCanonicalId: subject.canonicalId,
      associationId: association.id,
      reasonCodes: [
        ...match.reasonCodes,
        ...(mockLimitation.length ? (['mock-not-backend-verification'] as const) : []),
      ],
      reasons: match.reasons,
      paths: match.paths,
      evidenceIds: [...association.evidenceIds],
      freshness: association.freshness,
      originalSourceSnapshotId: association.originalSourceSnapshotId,
      limitations: [
        ...(association.analysisLimitations ?? []),
        ...match.limitations,
        ...mockLimitation,
        'Direct structural impact does not prove the test will fail',
      ],
      assertionIds: association.assertionId ? [association.assertionId] : [],
      apiOperationIds: collectApiIds(subject, request.change),
      businessRuleIds: collectRuleIds(subject, request.change),
      featureIds: collectFeatureIds(subject, request.change),
      requirementKeys: collectRequirementKeys(subject, association, request.change),
    });
  }

  // Test-source changes (declarations / assertions / fixtures)
  applyTestSourceChanges(request, findingMap, testsById, snap);

  // Deleted subjects without current associations — baseline / historical
  for (const deleted of request.change.deletedCanonicalSymbols ?? []) {
    const hist = snap.associations.filter((a) => {
      const s = subjectsById.get(a.subjectRefId);
      return (
        s?.canonicalId === deleted &&
        (a.freshness === 'historical' || a.freshness === 'stale' || a.classification === 'STALE')
      );
    });
    if (hist.length === 0 && request.baselineTestIntelligence) {
      unresolvedPaths.push({
        kind: 'historical',
        steps: [deleted],
        limitations: [
          'Deleted subject has no preserved association in current snapshot; confirm against baseline carefully',
        ],
      });
      diagnostics.push({
        code: 'DELETED_SUBJECT_INCOMPLETE',
        severity: 'warning',
        message: `Incomplete analysis for deleted subject ${deleted} — not treated as confirmed empty impact`,
        relatedIds: [deleted],
      });
    }
  }

  // Ambiguous symbols
  for (const id of normalized.ambiguousCanonicalIds) {
    unresolvedPaths.push({
      kind: 'ambiguous-dependency',
      steps: [id],
      limitations: ['Ambiguous symbol identity — impact remains unresolved'],
    });
  }

  // Changed subjects with no matching findings → explicit NO_IMPACT_IDENTIFIED
  for (const changed of [
    ...normalized.changedCanonical,
    ...normalized.changedApi,
    ...normalized.changedRules,
  ]) {
    if ((request.change.addedCanonicalSymbols ?? []).includes(changed)) continue;
    if ((request.change.formattingOnlyFiles?.length ?? 0) > 0 && normalized.behavioralSeedsEmpty) {
      continue;
    }
    const hasFinding = [...findingMap.values()].some(
      (f) =>
        f.subjectCanonicalId === changed ||
        f.apiOperationIds.has(changed) ||
        f.apiOperationIds.has(changed.replace(/^operation:/, '')) ||
        f.businessRuleIds.has(changed) ||
        (f.subjectCanonicalId !== undefined &&
          (f.subjectCanonicalId.includes(changed) || changed.includes(f.subjectCanonicalId))),
    );
    if (!hasFinding && !request.change.globalConfigChanged) {
      addFinding(findingMap, {
        classification: 'NO_IMPACT_IDENTIFIED',
        subjectCanonicalId: changed,
        reasonCodes: ['changed-subject-directly-associated'],
        reasons: [
          `No supported impact path found for ${changed} within the analyzed association scope`,
        ],
        paths: [],
        evidenceIds: [],
        freshness: 'current',
        limitations: [
          'NO_IMPACT_IDENTIFIED is not a guarantee that unselected tests are safe to skip',
          'Absence of associations may reflect incomplete traceability',
        ],
        assertionIds: [],
        apiOperationIds: [],
        businessRuleIds: changed.startsWith('rule:') ? [changed] : [],
        featureIds: [],
        requirementKeys: [],
      });
    }
  }

  // Added subjects with no associations
  for (const added of request.change.addedCanonicalSymbols ?? []) {
    const hasAssoc = snap.associations.some((a) => {
      const s = subjectsById.get(a.subjectRefId);
      return s?.canonicalId === added;
    });
    if (!hasAssoc) {
      addFinding(findingMap, {
        classification: 'UNRESOLVED_IMPACT',
        subjectCanonicalId: added,
        reasonCodes: ['added-subject-insufficient-associations'],
        reasons: [`Added subject ${added} has no existing test associations`],
        paths: [{ kind: 'unresolved-dependency', steps: [added] }],
        evidenceIds: [],
        freshness: 'current',
        limitations: [
          'Insufficient associations for newly added subject; not a gap-detection engine result',
        ],
        assertionIds: [],
        apiOperationIds: [],
        businessRuleIds: [],
        featureIds: [],
        requirementKeys: [],
      });
    }
  }

  // Global / unsupported dependency → broader verification
  if (request.change.globalConfigChanged || request.change.unsupportedDependencyChange) {
    addFinding(findingMap, {
      classification: 'UNRESOLVED_IMPACT',
      reasonCodes: ['global-config-or-dependency-change', 'broader-verification-recommended'],
      reasons: [
        request.change.globalConfigChanged
          ? 'Global configuration change — impact cannot be bounded to associated tests'
          : 'Unsupported dependency change — recommend broader verification',
      ],
      paths: [{ kind: 'unresolved-dependency', steps: ['*'] }],
      evidenceIds: [],
      freshness: 'unknown',
      limitations: [
        'Empty impacted-test lists must not be interpreted as safe omission when analysis is incomplete',
      ],
      assertionIds: [],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
    });
  }

  if (request.change.incompleteCurrentAnalysis || compatibility.state === 'incomplete') {
    diagnostics.push({
      code: 'INCOMPLETE_ANALYSIS',
      severity: 'warning',
      message:
        'Analysis incomplete — recommend broader verification; empty impact is not a safe-to-skip guarantee',
    });
  }

  if (compatibility.state === 'stale') {
    diagnostics.push({
      code: 'STALE_TRACEABILITY',
      severity: 'warning',
      message: 'Stale test traceability snapshot — findings marked with stale/historical freshness',
    });
  }

  const tDoc = now();
  applyDocumentationInputs(request, findingMap, subjectsById, testsById, diagnostics);
  const documentationLookupMs = now() - tDoc;

  const tAsm = now();
  const findings = finalizeFindings(findingMap);
  const affectedAssertions = collectAffectedAssertions(findings, snap);
  const recommendations = buildRecommendations(findings, request.change);
  const coverage = buildCoverage(findings, recommendations, normalized, unresolvedPaths, request);
  const completeness = resolveCompleteness(compatibility, request, coverage);
  const reportAssemblyMs = now() - tAsm;

  const metrics: TestImpactExecutionMetrics = {
    changeNormalizationMs,
    graphImpactMs,
    traceabilityLookupMs: now() - tLookup - documentationLookupMs - reportAssemblyMs,
    documentationLookupMs,
    reportAssemblyMs,
    totalAnalysisMs: now() - t0,
    traversedNodes: graphDependentIds.traversedNodes,
    traversedEdges: graphDependentIds.traversedEdges,
    candidateTests: new Set(findings.map((f) => f.testCaseId).filter(Boolean)).size,
    selectedTests: recommendations.filter((r) => r.executable).length,
  };

  return {
    schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
    projectId: request.projectId,
    changeId: request.change.changeId,
    baselineSourceSnapshotId: request.baselineSourceSnapshotId,
    currentSourceSnapshotId: request.currentSourceSnapshotId,
    testIntelligenceSnapshotId: snap.identity.sourceSnapshotId,
    compatibility,
    completeness,
    note: TEST_IMPACT_NOTE,
    findings,
    recommendations,
    affectedAssertions,
    unresolvedPaths,
    coverage,
    diagnostics,
    associationsConsulted: associationsConsulted
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id)),
    executionMetrics: metrics,
  };
}

// ── internals ──────────────────────────────────────────────────────────────

interface NormalizedSeeds {
  readonly changedCanonical: ReadonlySet<string>;
  readonly changedFiles: ReadonlySet<string>;
  readonly changedApi: ReadonlySet<string>;
  readonly changedRules: ReadonlySet<string>;
  readonly changedFeatures: ReadonlySet<string>;
  readonly changedRequirements: ReadonlySet<string>;
  readonly graphSeedNodeIds: readonly string[];
  readonly ambiguousCanonicalIds: readonly string[];
  readonly behavioralSeedsEmpty: boolean;
  readonly crossProjectRejected: boolean;
  readonly renamedToFrom: ReadonlyMap<string, string>;
}

interface GraphDependentIndex {
  readonly dependentNodeIds: ReadonlySet<string>;
  readonly pathsByNode: ReadonlyMap<string, TestImpactPath>;
  readonly traversedNodes: number;
  readonly traversedEdges: number;
}

interface MatchResult {
  readonly classification: TestImpactClassification;
  readonly reasonCodes: TestImpactReasonCode[];
  readonly reasons: string[];
  readonly paths: TestImpactPath[];
  readonly limitations: string[];
  readonly importOnly: boolean;
}

interface MutableFinding {
  classification: TestImpactClassification;
  testCaseId?: string;
  testName?: string;
  subjectCanonicalId?: string;
  associationId?: string;
  assertionIds: Set<string>;
  apiOperationIds: Set<string>;
  businessRuleIds: Set<string>;
  featureIds: Set<string>;
  requirementKeys: Set<string>;
  reasonCodes: Set<TestImpactReasonCode>;
  reasons: string[];
  paths: TestImpactPath[];
  evidenceIds: Set<string>;
  freshness: TestImpactFinding['freshness'];
  originalSourceSnapshotId?: string;
  limitations: string[];
}

function normalizeChangeSeeds(request: TestImpactRequest): NormalizedSeeds {
  const change = request.change;
  const changedCanonical = new Set<string>([
    ...(change.changedCanonicalSymbols ?? []),
    ...(change.deletedCanonicalSymbols ?? []),
    ...(change.addedCanonicalSymbols ?? []),
    ...(change.renamedCanonicalSymbols?.flatMap((r) => [r.fromCanonicalId, r.toCanonicalId]) ??
      []),
  ]);
  const changedFiles = new Set([
    ...(change.changedFiles ?? []),
    ...(change.changedTestFiles ?? []),
  ]);
  const changedApi = new Set(
    (change.changedApiOperations ?? []).map((op) =>
      op.startsWith('operation:') ? op : `operation:${op}`,
    ),
  );
  for (const op of change.changedApiOperations ?? []) {
    changedApi.add(op);
  }
  const changedRules = new Set(change.changedBusinessRuleIds ?? []);
  const changedFeatures = new Set(change.changedFeatureIds ?? []);
  const changedRequirements = new Set(
    (change.changedRequirementRevisions ?? []).map((r) => `${r.requirementId}@${r.revision}`),
  );

  if (change.documentationChangeSet) {
    for (const f of change.documentationChangeSet.modifiedFiles) changedFiles.add(f);
    for (const f of change.documentationChangeSet.addedFiles) changedFiles.add(f);
    for (const f of change.documentationChangeSet.deletedFiles) changedFiles.add(f);
  }

  const renamedToFrom = new Map<string, string>();
  for (const r of change.renamedCanonicalSymbols ?? []) {
    if (r.confidence !== 'high') continue;
    renamedToFrom.set(r.toCanonicalId, r.fromCanonicalId);
  }

  const catalog = request.sourceCatalog ?? [];
  const ambiguousCanonicalIds = catalog
    .filter((c) => (c.aliases?.length ?? 0) > 0)
    .filter((c) => {
      const peers = catalog.filter((o) => o.symbolName === c.symbolName && o.canonicalId !== c.canonicalId);
      return peers.length > 0 && changedCanonical.has(c.canonicalId);
    })
    .map((c) => c.canonicalId);

  // Ambiguous when caller passes bare symbol that matches multiple catalog entries
  for (const raw of change.changedCanonicalSymbols ?? []) {
    if (raw.includes(':')) continue;
    const hits = catalog.filter(
      (c) => c.symbolName === raw || c.displayName === raw || c.exportNames?.includes(raw),
    );
    if (hits.length > 1) {
      for (const h of hits) ambiguousCanonicalIds.push(h.canonicalId);
    }
  }

  const graphSeedNodeIds: string[] = [];
  for (const id of changedCanonical) {
    const entry = catalog.find((c) => c.canonicalId === id);
    if (entry?.graphNodeId) graphSeedNodeIds.push(entry.graphNodeId);
    else if (id.includes(':') && !id.startsWith('rule:') && !id.startsWith('feat:') && !id.startsWith('req:')) {
      // Try canonical as graph node id
      graphSeedNodeIds.push(id);
    }
    // Endpoint → implemented API operation expansion (evidence-backed via graph edges or catalog).
    if (id.startsWith('backend:endpoint:') || entry?.kind === 'aspnet-endpoint') {
      if (entry?.apiOperation) {
        changedApi.add(entry.apiOperation);
        changedApi.add(
          entry.apiOperation.startsWith('operation:')
            ? entry.apiOperation
            : `operation:${entry.apiOperation}`,
        );
      }
    }
  }
  for (const op of changedApi) {
    graphSeedNodeIds.push(op.startsWith('operation:') ? op : `operation:${op}`);
  }
  for (const pre of change.graphImpactResults ?? []) {
    graphSeedNodeIds.push(pre.seedNodeId);
  }

  // Walk supplied graph for endpoint→operation DEPENDS_ON edges when catalog lacked apiOperation.
  const edgeLists: ReadonlyArray<{ source: string; target: string; type: string }>[] = [];
  if (request.traceabilityGraph) edgeLists.push(request.traceabilityGraph.edges);
  if (request.graph) edgeLists.push(request.graph.edges);
  for (const edges of edgeLists) {
    for (const id of [...changedCanonical]) {
      if (!id.startsWith('backend:endpoint:')) continue;
      for (const edge of edges) {
        if (edge.type !== 'DEPENDS_ON' || edge.source !== id) continue;
        if (!edge.target.startsWith('operation:')) continue;
        const op = edge.target.slice('operation:'.length);
        changedApi.add(op);
        changedApi.add(edge.target);
        graphSeedNodeIds.push(edge.target);
      }
    }
  }

  const behavioralSeedsEmpty =
    changedCanonical.size === 0 &&
    changedApi.size === 0 &&
    changedRules.size === 0 &&
    changedFeatures.size === 0 &&
    changedRequirements.size === 0 &&
    (change.changedTestCaseIds?.length ?? 0) === 0 &&
    (change.changedAssertionIds?.length ?? 0) === 0 &&
    (change.changedTestFiles?.length ?? 0) === 0 &&
    !change.globalConfigChanged &&
    !change.unsupportedDependencyChange &&
    (change.driftFindings?.length ?? 0) === 0 &&
    !change.documentationChangeSet?.changedRequirementRevisions;

  // File-only changes still count as behavioral seeds when not formatting-only
  const formatting = new Set(change.formattingOnlyFiles ?? []);
  const nonFormattingFiles = [...changedFiles].filter((f) => !formatting.has(f));
  const trulyEmpty = behavioralSeedsEmpty && nonFormattingFiles.length === 0;

  void request;
  return {
    changedCanonical,
    changedFiles,
    changedApi,
    changedRules,
    changedFeatures,
    changedRequirements,
    graphSeedNodeIds: [...new Set(graphSeedNodeIds)].sort(),
    ambiguousCanonicalIds: [...new Set(ambiguousCanonicalIds)].sort(),
    behavioralSeedsEmpty: trulyEmpty,
    crossProjectRejected: false,
    renamedToFrom,
  };
}

function collectGraphDependents(
  request: TestImpactRequest,
  seedNodeIds: readonly string[],
  diagnostics: ImpactAnalysisDiagnostic[],
): GraphDependentIndex {
  const dependentNodeIds = new Set<string>();
  const pathsByNode = new Map<string, TestImpactPath>();
  let traversedNodes = 0;
  let traversedEdges = 0;
  const maxDepth = request.options?.maxGraphDepth ?? 5;
  const relation = request.options?.graphRelation ?? 'semantic';

  // Prefer precomputed impacts
  for (const pre of request.change.graphImpactResults ?? []) {
    ingestChangeImpact(pre.impact, dependentNodeIds, pathsByNode);
    traversedNodes += pre.impact.traversedCount;
  }

  const projectGraph =
    request.graph ??
    (request.traceabilityGraph
      ? traceabilityViewToImpactGraph(request.traceabilityGraph)
      : undefined);

  if (projectGraph) {
    for (const seed of seedNodeIds) {
      try {
        const impact = analyzeChangeImpact(projectGraph, {
          nodeId: seed,
          maxDepth,
          relation,
          limit: request.options?.maxFanOut ?? 50,
        });
        ingestChangeImpact(impact, dependentNodeIds, pathsByNode);
        traversedNodes += impact.traversedCount;
        traversedEdges += impact.impacted.reduce((n, i) => n + i.edges.length, 0);
      } catch (err) {
        diagnostics.push({
          code: 'GRAPH_IMPACT_ERROR',
          severity: 'warning',
          message: err instanceof Error ? err.message : String(err),
          relatedIds: [seed],
        });
      }
    }
  } else if (seedNodeIds.length > 0 && (request.change.graphImpactResults?.length ?? 0) === 0) {
    diagnostics.push({
      code: 'GRAPH_UNAVAILABLE',
      severity: 'info',
      message: 'No graph available for indirect impact; direct association lookup only',
    });
  }

  return { dependentNodeIds, pathsByNode, traversedNodes, traversedEdges };
}

function ingestChangeImpact(
  impact: ChangeImpact,
  dependentNodeIds: Set<string>,
  pathsByNode: Map<string, TestImpactPath>,
): void {
  for (const node of impact.impacted) {
    dependentNodeIds.add(node.id);
    if (!pathsByNode.has(node.id)) {
      const shared = node.edges.some((e) =>
        (e.evidence ?? []).some((x) => /shared/i.test(x)),
      );
      pathsByNode.set(node.id, {
        kind: node.distance <= 1 ? 'direct-dependency' : 'indirect-dependency',
        steps: node.path.map((p) => p.id),
        edgeTypes: node.edges.map((e) => e.type),
        sharedInfrastructure: shared,
        limitations:
          impact.relation === 'module'
            ? ['Module/IMPORTS walk is not confirmed semantic impact']
            : undefined,
      });
    }
  }
}

/**
 * Reverse usage-oriented TraceabilityGraphView edges into dependency→dependent
 * orientation expected by `analyzeChangeImpact`, without inventing a second store.
 */
export function traceabilityViewToImpactGraph(view: TraceabilityGraphView): ProjectGraphSnapshot {
  const nodes: GraphNode[] = view.nodes.map((n) => ({
    id: n.id,
    type: mapNodeType(n.type),
    name: n.name ?? n.id,
    filePath: n.file,
  }));
  // Traceability views store usage edges (dependent → dependency). Reverse into
  // the dependency → dependent orientation required by `analyzeChangeImpact`.
  const edges: GraphEdge[] = view.edges.map((e) => ({
    source: e.target,
    target: e.source,
    type: mapEdgeType(e.type),
    evidence: [`reversed-from-traceability-view:${e.type}`],
  }));
  return {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    analysisDurationMs: 0,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    linkedCalls: 0,
    nodes,
    edges,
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

function mapNodeType(type: string): NodeType {
  switch (type) {
    case 'API_OPERATION':
    case 'DTO':
    case 'API_CALL':
    case 'FUNCTION':
    case 'REACT_HOOK':
    case 'REACT_COMPONENT':
    case 'MODULE':
    case 'TEST':
      return type;
    case 'HOOK':
      return 'REACT_HOOK';
    case 'COMPONENT':
      return 'REACT_COMPONENT';
    default:
      return 'FUNCTION';
  }
}

function mapEdgeType(type: string): GraphEdge['type'] {
  const allowed = new Set([
    'CALLS',
    'USES_HOOK',
    'RENDERS',
    'REFERENCES',
    'DEPENDS_ON',
    'CONSUMES_API',
    'USES_DTO',
    'ENCLOSED_BY',
    'IMPORTS',
  ]);
  if (allowed.has(type)) return type as GraphEdge['type'];
  return 'DEPENDS_ON';
}

function matchAssociationToChange(
  association: TestAssociationRecord,
  subject: TestSubjectReference,
  change: TestImpactChangeInput,
  seeds: NormalizedSeeds,
  graphDeps: GraphDependentIndex,
): MatchResult | null {
  const reasonCodes: TestImpactReasonCode[] = [];
  const reasons: string[] = [];
  const paths: TestImpactPath[] = [];
  const limitations: string[] = [];
  let classification: TestImpactClassification | null = null;
  let importOnly = false;

  const subjectKeys = [
    subject.canonicalId,
    subject.graphNodeId,
    subject.businessRuleId,
    subject.featureId,
    subject.requirementId,
    subject.apiOperation,
    subject.apiOperation ? `operation:${subject.apiOperation}` : undefined,
  ].filter((x): x is string => Boolean(x));

  const directHit = subjectKeys.some(
    (k) =>
      seeds.changedCanonical.has(k) ||
      seeds.changedApi.has(k) ||
      seeds.changedRules.has(k) ||
      seeds.changedFeatures.has(k) ||
      (subject.requirementId &&
        [...seeds.changedRequirements].some((r) => r.startsWith(`${subject.requirementId}@`))),
  );

  const deletedHit = (change.deletedCanonicalSymbols ?? []).some((d) => subjectKeys.includes(d));
  const renamedHit = subjectKeys.some((k) => seeds.renamedToFrom.has(k) || seeds.changedCanonical.has(k));

  const fileHit =
    subject.canonicalId &&
    [...seeds.changedFiles].some(
      (f) => subject.canonicalId.includes(f) || f.includes(extractFile(subject.canonicalId)),
    );

  if (association.relationshipType === 'setup-only' && !directHit) {
    return null;
  }

  // Module-only indirect path from precomputed import relation
  if (
    association.relationshipType === 'indirect-dependency' &&
    association.relationshipPath?.every(() => true) &&
    change.graphImpactResults?.some((g) => g.impact.relation === 'module')
  ) {
    importOnly = true;
  }

  if (directHit || deletedHit || (renamedHit && (change.renamedCanonicalSymbols?.length ?? 0) > 0)) {
    if (association.freshness === 'historical' || association.freshness === 'stale') {
      classification = 'HISTORICALLY_ASSOCIATED';
      reasonCodes.push('deleted-subject-historically-associated');
      reasons.push(`Historical/stale association to ${subject.canonicalId}`);
      paths.push({ kind: 'historical', steps: [subject.canonicalId] });
    } else if (deletedHit) {
      classification = 'HISTORICALLY_ASSOCIATED';
      reasonCodes.push('deleted-subject-historically-associated');
      reasons.push(`Deleted subject ${subject.canonicalId} retained via association`);
      paths.push({ kind: 'historical', steps: [subject.canonicalId] });
    } else if (association.relationshipType === 'indirect-dependency') {
      // F10.3 indirect relevance must not become DIRECT when the dependency changes.
      classification = 'INDIRECTLY_AFFECTED';
      reasonCodes.push('graph-dependent-subject-associated');
      reasons.push(
        `Indirect association to changed subject ${subject.canonicalId} (not a direct SUT invocation)`,
      );
      paths.push({
        kind: 'indirect-dependency',
        steps: [...(association.relationshipPath ?? [subject.canonicalId])],
      });
      limitations.push('Indirect relationship establishes relevance, not direct verification');
    } else if (seeds.changedRequirements.size > 0 && subject.requirementId) {
      classification = 'POTENTIALLY_AFFECTED';
      reasonCodes.push('changed-requirement-revision');
      reasons.push(
        `Approved requirement revision change may affect test expectations for ${subject.requirementId}`,
      );
      paths.push({
        kind: 'requirement-revision',
        steps: [`${subject.requirementId}@${association.requirementRevision ?? '?'}`],
      });
      limitations.push('Requirement revision impact does not claim satisfaction or dictate assertion rewrites');
    } else if (seeds.changedRules.has(subject.businessRuleId ?? '') || seeds.changedRules.has(subject.canonicalId)) {
      classification = 'DIRECTLY_AFFECTED';
      reasonCodes.push('changed-business-rule');
      reasons.push(`Business rule ${subject.businessRuleId ?? subject.canonicalId} changed`);
      paths.push({ kind: 'direct-dependency', steps: [subject.canonicalId] });
    } else if (
      seeds.changedApi.has(subject.canonicalId) ||
      (subject.apiOperation &&
        (seeds.changedApi.has(subject.apiOperation) ||
          seeds.changedApi.has(`operation:${subject.apiOperation}`)))
    ) {
      classification =
        association.relationshipType === 'mock-interaction' ? 'POTENTIALLY_AFFECTED' : 'DIRECTLY_AFFECTED';
      reasonCodes.push('changed-api-operation');
      reasons.push(`API operation associated with ${subject.canonicalId} changed`);
      paths.push({ kind: 'direct-dependency', steps: [subject.canonicalId] });
    } else if (change.renamedCanonicalSymbols?.some((r) => subjectKeys.includes(r.fromCanonicalId) || subjectKeys.includes(r.toCanonicalId))) {
      classification = 'DIRECTLY_AFFECTED';
      reasonCodes.push('renamed-subject-mapped');
      reasons.push(`Reliable rename mapping involves ${subject.canonicalId}`);
      paths.push({ kind: 'direct-dependency', steps: [subject.canonicalId] });
    } else {
      classification = 'DIRECTLY_AFFECTED';
      reasonCodes.push('changed-subject-directly-associated');
      reasons.push(`Test directly associated with changed subject ${subject.canonicalId}`);
      paths.push({ kind: 'direct-dependency', steps: [subject.canonicalId] });
    }
  } else if (
    subject.graphNodeId &&
    graphDeps.dependentNodeIds.has(subject.graphNodeId)
  ) {
    const gPath = graphDeps.pathsByNode.get(subject.graphNodeId);
    if (gPath?.edgeTypes?.every((t) => t === 'IMPORTS')) {
      importOnly = true;
      classification = 'POTENTIALLY_AFFECTED';
      reasonCodes.push('import-only-not-confirmed');
      reasons.push(`Import-only graph path to ${subject.canonicalId}`);
    } else if (gPath?.sharedInfrastructure) {
      classification = 'POTENTIALLY_AFFECTED';
      reasonCodes.push('graph-dependent-subject-associated');
      reasons.push(`Shared infrastructure dependency may affect ${subject.canonicalId}`);
      limitations.push('Shared infrastructure must not merge unrelated features');
    } else {
      classification = 'INDIRECTLY_AFFECTED';
      reasonCodes.push('graph-dependent-subject-associated');
      reasons.push(`Graph-dependent subject ${subject.canonicalId} associated with test`);
    }
    if (gPath) paths.push(gPath);
  } else if (
    association.relationshipType === 'indirect-dependency' &&
    association.relationshipPath?.some((step) =>
      seeds.changedCanonical.has(step) ||
      graphDeps.dependentNodeIds.has(step) ||
      seeds.graphSeedNodeIds.includes(step),
    )
  ) {
    classification = 'INDIRECTLY_AFFECTED';
    reasonCodes.push('graph-dependent-subject-associated');
    reasons.push(`Indirect association path involves changed subject`);
    paths.push({
      kind: 'indirect-dependency',
      steps: [...(association.relationshipPath ?? [])],
    });
  } else if (fileHit && association.subjectRole === 'subject-under-test') {
    // File-level hit without symbol confirmation → potential only (no same-file fan-out as direct)
    classification = 'POTENTIALLY_AFFECTED';
    reasonCodes.push('changed-subject-directly-associated');
    reasons.push(`File-level change may relate to ${subject.canonicalId}`);
    limitations.push('File-level match is not a confirmed symbol-level direct impact');
    paths.push({ kind: 'ambiguous-dependency', steps: [subject.canonicalId] });
  } else if (
    association.classification === 'AMBIGUOUS' &&
    subjectKeys.some((k) => seeds.changedCanonical.has(k) || seeds.ambiguousCanonicalIds.includes(k))
  ) {
    classification = 'UNRESOLVED_IMPACT';
    reasonCodes.push('ambiguous-symbol');
    reasons.push(`Ambiguous association for ${subject.canonicalId}`);
    paths.push({ kind: 'ambiguous-dependency', steps: [subject.canonicalId] });
  }

  if (!classification) return null;

  if (seeds.changedRules.size > 0 && !subject.graphNodeId && subject.businessRuleId) {
    limitations.push('Rule impact established without graph membership via source-backed association');
  }

  return {
    classification,
    reasonCodes,
    reasons,
    paths,
    limitations,
    importOnly,
  };
}

function applyTestSourceChanges(
  request: TestImpactRequest,
  findingMap: Map<string, MutableFinding>,
  testsById: Map<string, TestCaseRecord>,
  snap: TestIntelligenceSnapshot,
): void {
  const change = request.change;
  for (const testId of change.changedTestCaseIds ?? []) {
    const test = testsById.get(testId);
    if (!test) {
      addFinding(findingMap, {
        classification: 'HISTORICALLY_ASSOCIATED',
        testCaseId: testId,
        reasonCodes: ['removed-test-not-executable', 'changed-test-declaration'],
        reasons: [`Changed test declaration ${testId} not present in current snapshot`],
        paths: [{ kind: 'test-source', steps: [testId] }],
        evidenceIds: [],
        freshness: 'historical',
        limitations: ['Removed/missing tests are not recommended as executable'],
        assertionIds: [],
        apiOperationIds: [],
        businessRuleIds: [],
        featureIds: [],
        requirementKeys: [],
      });
      continue;
    }
    addFinding(findingMap, {
      classification: 'TEST_SOURCE_CHANGED',
      testCaseId: testId,
      testName: test.name,
      reasonCodes: ['changed-test-declaration'],
      reasons: [`Test declaration ${test.name} changed`],
      paths: [{ kind: 'test-source', steps: [testId] }],
      evidenceIds: [...test.evidenceIds],
      freshness: 'current',
      limitations: [
        'A changed test should be verified; assertion quality change is not claimed without comparison evidence',
      ],
      assertionIds: [],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
    });
  }

  for (const assertionId of change.changedAssertionIds ?? []) {
    const assertion = snap.assertions.find((a) => a.id === assertionId);
    if (!assertion) continue;
    const test = testsById.get(assertion.testCaseId);
    addFinding(findingMap, {
      classification: 'TEST_SOURCE_CHANGED',
      testCaseId: assertion.testCaseId,
      testName: test?.name,
      reasonCodes: ['changed-assertion'],
      reasons: [`Assertion ${assertionId} changed`],
      paths: [{ kind: 'test-source', steps: [assertion.testCaseId, assertionId] }],
      evidenceIds: [...assertion.evidenceIds],
      freshness: 'current',
      limitations: [
        'Assertion change does not claim improved or weakened quality without supported comparison',
      ],
      assertionIds: [assertionId],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
    });
  }

  for (const file of change.changedTestFiles ?? []) {
    const tests = snap.testCases.filter((t) => t.file === file || t.file.endsWith(file));
    for (const test of tests) {
      addFinding(findingMap, {
        classification: 'TEST_SOURCE_CHANGED',
        testCaseId: test.id,
        testName: test.name,
        reasonCodes: ['changed-test-file'],
        reasons: [`Test file ${file} changed`],
        paths: [{ kind: 'test-source', steps: [file, test.id] }],
        evidenceIds: [...test.evidenceIds],
        freshness: 'current',
        limitations: [],
        assertionIds: [],
        apiOperationIds: [],
        businessRuleIds: [],
        featureIds: [],
        requirementKeys: [],
      });
    }
  }

  for (const fixtureId of change.changedSharedTestFixtureIds ?? []) {
    // Shared fixture → potential for tests that reference setup helpers / same file
    for (const test of snap.testCases) {
      const usesSetup = snap.associations.some(
        (a) =>
          a.testCaseId === test.id &&
          (a.relationshipType === 'setup-only' ||
            a.subjectRole === 'setup-helper' ||
            a.subjectRole === 'fixture-factory'),
      );
      if (!usesSetup && !test.file.includes('fixture')) continue;
      addFinding(findingMap, {
        classification: 'POTENTIALLY_AFFECTED',
        testCaseId: test.id,
        testName: test.name,
        reasonCodes: ['changed-shared-test-fixture'],
        reasons: [`Shared test fixture ${fixtureId} changed`],
        paths: [{ kind: 'test-source', steps: [fixtureId, test.id] }],
        evidenceIds: [...test.evidenceIds],
        freshness: 'current',
        limitations: [
          'Shared fixture changes require review; do not merge unrelated feature impact',
        ],
        assertionIds: [],
        apiOperationIds: [],
        businessRuleIds: [],
        featureIds: [],
        requirementKeys: [],
      });
    }
  }

  for (const removed of change.removedTestCaseIds ?? []) {
    addFinding(findingMap, {
      classification: 'HISTORICALLY_ASSOCIATED',
      testCaseId: removed,
      reasonCodes: ['removed-test-not-executable'],
      reasons: [`Test ${removed} was removed`],
      paths: [{ kind: 'historical', steps: [removed] }],
      evidenceIds: [],
      freshness: 'historical',
      limitations: ['Removed tests must not be recommended as executable'],
      assertionIds: [],
      apiOperationIds: [],
      businessRuleIds: [],
      featureIds: [],
      requirementKeys: [],
    });
  }
}

function applyDocumentationInputs(
  request: TestImpactRequest,
  findingMap: Map<string, MutableFinding>,
  subjectsById: Map<string, TestSubjectReference>,
  testsById: Map<string, TestCaseRecord>,
  diagnostics: ImpactAnalysisDiagnostic[],
): void {
  const change = request.change;
  if (change.documentationChangeSet?.changedRequirementRevisions) {
    diagnostics.push({
      code: 'DOC_REQUIREMENT_REVISION',
      severity: 'info',
      message: 'Documentation ChangeSet reports requirement revision changes',
    });
  }

  for (const finding of change.driftFindings ?? []) {
    const relatedRules = [
      finding.ruleIdCurrent,
      finding.ruleIdPrevious,
    ].filter((x): x is string => Boolean(x));

    if (relatedRules.length === 0) {
      diagnostics.push({
        code: 'DRIFT_UNLINKED',
        severity: 'info',
        message: `Drift finding ${finding.id} has no linked rule for test impact`,
        relatedIds: [finding.id],
      });
      continue;
    }

    for (const relatedRule of relatedRules) {
    for (const association of request.testIntelligence.associations) {
      if (association.classification === 'REJECTED') continue;
      const subject = subjectsById.get(association.subjectRefId);
      if (!subject) continue;
      if (subject.canonicalId !== relatedRule && subject.businessRuleId !== relatedRule) continue;
      const test = testsById.get(association.testCaseId);
      addFinding(findingMap, {
        classification: 'POTENTIALLY_AFFECTED',
        testCaseId: association.testCaseId,
        testName: test?.name,
        subjectCanonicalId: subject.canonicalId,
        associationId: association.id,
        reasonCodes: ['documentation-drift', 'changed-business-rule'],
        reasons: [`Documentation drift ${finding.id} affects rule ${relatedRule}`],
        paths: [{ kind: 'documentation', steps: [finding.id, relatedRule] }],
        evidenceIds: [...association.evidenceIds],
        freshness: association.freshness,
        originalSourceSnapshotId: association.originalSourceSnapshotId,
        limitations: [
          'Observed rule drift is not proof of a requirement violation',
          'Do not modify approved requirements from drift',
        ],
        assertionIds: association.assertionId ? [association.assertionId] : [],
        apiOperationIds: [],
        businessRuleIds: [relatedRule],
        featureIds: subject.featureId ? [subject.featureId] : [],
        requirementKeys: [],
      });
    }
    }
  }
}

function addFinding(
  map: Map<string, MutableFinding>,
  partial: {
    classification: TestImpactClassification;
    testCaseId?: string;
    testName?: string;
    subjectCanonicalId?: string;
    associationId?: string;
    reasonCodes: readonly TestImpactReasonCode[];
    reasons: readonly string[];
    paths: readonly TestImpactPath[];
    evidenceIds: readonly string[];
    freshness: TestImpactFinding['freshness'];
    originalSourceSnapshotId?: string;
    limitations: readonly string[];
    assertionIds: readonly string[];
    apiOperationIds: readonly string[];
    businessRuleIds: readonly string[];
    featureIds: readonly string[];
    requirementKeys: readonly string[];
  },
): void {
  // One finding per test+subject — stronger classification wins on merge.
  const key = [partial.testCaseId ?? '', partial.subjectCanonicalId ?? ''].join('\0');
  const existing = map.get(key);
  if (!existing) {
    map.set(key, {
      classification: partial.classification,
      testCaseId: partial.testCaseId,
      testName: partial.testName,
      subjectCanonicalId: partial.subjectCanonicalId,
      associationId: partial.associationId,
      assertionIds: new Set(partial.assertionIds),
      apiOperationIds: new Set(partial.apiOperationIds),
      businessRuleIds: new Set(partial.businessRuleIds),
      featureIds: new Set(partial.featureIds),
      requirementKeys: new Set(partial.requirementKeys),
      reasonCodes: new Set(partial.reasonCodes),
      reasons: [...partial.reasons],
      paths: [...partial.paths],
      evidenceIds: new Set(partial.evidenceIds),
      freshness: partial.freshness,
      originalSourceSnapshotId: partial.originalSourceSnapshotId,
      limitations: [...partial.limitations],
    });
    return;
  }
  // Prefer stronger classification; merge reasons
  if (CLASSIFICATION_RANK[partial.classification] < CLASSIFICATION_RANK[existing.classification]) {
    existing.classification = partial.classification;
  }
  for (const c of partial.reasonCodes) existing.reasonCodes.add(c);
  for (const r of partial.reasons) {
    if (!existing.reasons.includes(r)) existing.reasons.push(r);
  }
  for (const p of partial.paths) existing.paths.push(p);
  for (const e of partial.evidenceIds) existing.evidenceIds.add(e);
  for (const a of partial.assertionIds) existing.assertionIds.add(a);
  for (const a of partial.apiOperationIds) existing.apiOperationIds.add(a);
  for (const a of partial.businessRuleIds) existing.businessRuleIds.add(a);
  for (const a of partial.featureIds) existing.featureIds.add(a);
  for (const a of partial.requirementKeys) existing.requirementKeys.add(a);
  for (const l of partial.limitations) {
    if (!existing.limitations.includes(l)) existing.limitations.push(l);
  }
  if (
    freshnessRank(partial.freshness) < freshnessRank(existing.freshness)
  ) {
    existing.freshness = partial.freshness;
  }
  existing.originalSourceSnapshotId =
    existing.originalSourceSnapshotId ?? partial.originalSourceSnapshotId;
  existing.associationId = existing.associationId ?? partial.associationId;
}

function freshnessRank(f: TestImpactFinding['freshness']): number {
  return { current: 0, unknown: 1, stale: 2, historical: 3 }[f];
}

function finalizeFindings(map: Map<string, MutableFinding>): TestImpactFinding[] {
  const findings: TestImpactFinding[] = [];
  for (const m of map.values()) {
    const id = findingId(m);
    findings.push({
      id,
      classification: m.classification,
      testCaseId: m.testCaseId,
      testName: m.testName,
      subjectCanonicalId: m.subjectCanonicalId,
      associationId: m.associationId,
      assertionIds: [...m.assertionIds].sort(),
      apiOperationIds: [...m.apiOperationIds].sort(),
      businessRuleIds: [...m.businessRuleIds].sort(),
      featureIds: [...m.featureIds].sort(),
      requirementKeys: [...m.requirementKeys].sort(),
      reasonCodes: [...m.reasonCodes].sort(),
      reasons: m.reasons.slice().sort((a, b) => a.localeCompare(b)),
      paths: m.paths,
      evidenceIds: [...m.evidenceIds].sort(),
      freshness: m.freshness,
      originalSourceSnapshotId: m.originalSourceSnapshotId,
      satisfactionClaim: 'unverified',
      executionStatusClaim: null,
      limitations: m.limitations.slice().sort((a, b) => a.localeCompare(b)),
    });
  }
  return findings.sort((a, b) => {
    const rank = CLASSIFICATION_RANK[a.classification] - CLASSIFICATION_RANK[b.classification];
    if (rank !== 0) return rank;
    return (
      (a.testCaseId ?? '').localeCompare(b.testCaseId ?? '') ||
      (a.subjectCanonicalId ?? '').localeCompare(b.subjectCanonicalId ?? '') ||
      a.id.localeCompare(b.id)
    );
  });
}

function findingId(m: MutableFinding): string {
  const h = createHash('sha256');
  h.update(
    [
      m.classification,
      m.testCaseId ?? '',
      m.subjectCanonicalId ?? '',
      m.associationId ?? '',
      [...m.reasonCodes].sort().join(','),
    ].join('\0'),
  );
  return `timpact:${h.digest('hex').slice(0, 16)}`;
}

function collectAffectedAssertions(
  findings: readonly TestImpactFinding[],
  snap: TestIntelligenceSnapshot,
): AffectedAssertionReference[] {
  const byAssertion = new Map<string, AffectedAssertionReference>();
  for (const f of findings) {
    for (const assertionId of f.assertionIds) {
      const assertion = snap.assertions.find((a) => a.id === assertionId);
      const existing = byAssertion.get(assertionId);
      if (!existing) {
        byAssertion.set(assertionId, {
          assertionId,
          testCaseId: f.testCaseId ?? assertion?.testCaseId ?? '',
          associationId: f.associationId,
          reasonCodes: f.reasonCodes,
          limitations: [
            'Structurally affected tests may leave exact assertion impact unknown',
            ...(f.limitations.filter((l) => /assertion/i.test(l))),
          ],
        });
      } else {
        byAssertion.set(assertionId, {
          ...existing,
          reasonCodes: [...new Set([...existing.reasonCodes, ...f.reasonCodes])].sort(),
        });
      }
    }
  }
  return [...byAssertion.values()].sort((a, b) => a.assertionId.localeCompare(b.assertionId));
}

function buildRecommendations(
  findings: readonly TestImpactFinding[],
  change: TestImpactChangeInput,
): TestSelectionRecommendation[] {
  const byTest = new Map<string, TestSelectionRecommendation>();
  const broader =
    change.globalConfigChanged ||
    change.unsupportedDependencyChange ||
    change.incompleteCurrentAnalysis;

  for (const f of findings) {
    if (!f.testCaseId) continue;
    const category = SELECTION_FOR[f.classification];
    if (!category) continue;
    const executable =
      category !== 'removed-test' &&
      category !== 'historical-or-unavailable' &&
      !(change.removedTestCaseIds?.includes(f.testCaseId));
    const existing = byTest.get(f.testCaseId);
    if (!existing) {
      byTest.set(f.testCaseId, {
        testCaseId: f.testCaseId,
        testName: f.testName,
        category: executable ? category : 'removed-test',
        classification: f.classification,
        reasonCodes: f.reasonCodes,
        reasons: f.reasons,
        findingIds: [f.id],
        executable,
        limitations: [
          ...f.limitations,
          'Selection is not an optimal or sufficient test plan',
          'Unselected tests are not guaranteed safe to skip',
        ],
      });
      continue;
    }
    const nextClass =
      CLASSIFICATION_RANK[f.classification] < CLASSIFICATION_RANK[existing.classification]
        ? f.classification
        : existing.classification;
    const nextCat = SELECTION_FOR[nextClass] ?? existing.category;
    byTest.set(f.testCaseId, {
      ...existing,
      classification: nextClass,
      category: existing.executable ? nextCat : 'removed-test',
      reasonCodes: [...new Set([...existing.reasonCodes, ...f.reasonCodes])].sort(),
      reasons: [...new Set([...existing.reasons, ...f.reasons])].sort((a, b) =>
        a.localeCompare(b),
      ),
      findingIds: [...new Set([...existing.findingIds, f.id])].sort(),
      limitations: [...new Set([...existing.limitations, ...f.limitations])].sort((a, b) =>
        a.localeCompare(b),
      ),
    });
  }

  if (broader) {
    byTest.set('__broader__', {
      testCaseId: '__broader_verification__',
      testName: 'Broader suite verification',
      category: 'broader-suite-verification',
      classification: 'UNRESOLVED_IMPACT',
      reasonCodes: ['broader-verification-recommended'],
      reasons: ['Analysis incomplete or unbounded — broader verification recommended'],
      findingIds: [],
      executable: false,
      limitations: [
        'No exact executable suite invented when framework/project boundary is unknown',
        'Empty impacted-test list must not imply tests are unnecessary',
      ],
    });
  }

  return [...byTest.values()].sort((a, b) => {
    const order = (c: TestSelectionRecommendation['category']): number =>
      (
        [
          'recommended-direct',
          'changed-test-declaration',
          'recommended-indirect',
          'potential-review',
          'broader-suite-verification',
          'historical-or-unavailable',
          'removed-test',
        ] as const
      ).indexOf(c);
    return (
      order(a.category) - order(b.category) || a.testCaseId.localeCompare(b.testCaseId)
    );
  });
}

function buildCoverage(
  findings: readonly TestImpactFinding[],
  recommendations: readonly TestSelectionRecommendation[],
  seeds: NormalizedSeeds,
  unresolvedPaths: readonly TestImpactPath[],
  request: TestImpactRequest,
): ImpactAnalysisCoverage {
  const tests = (c: TestImpactClassification) =>
    new Set(
      findings.filter((f) => f.classification === c && f.testCaseId).map((f) => f.testCaseId!),
    ).size;
  const broader = recommendations.some((r) => r.category === 'broader-suite-verification');
  const analysisComplete =
    !request.change.incompleteCurrentAnalysis &&
    !broader &&
    unresolvedPaths.length === 0 &&
    seeds.ambiguousCanonicalIds.length === 0;

  return {
    changedSubjectsResolved: seeds.changedCanonical.size + seeds.changedApi.size + seeds.changedRules.size,
    changedSubjectsUnresolved: seeds.ambiguousCanonicalIds.length,
    findingsCount: findings.length,
    directlyAffectedTests: tests('DIRECTLY_AFFECTED'),
    indirectlyAffectedTests: tests('INDIRECTLY_AFFECTED'),
    potentiallyAffectedTests: tests('POTENTIALLY_AFFECTED'),
    unresolvedPaths: unresolvedPaths.length + tests('UNRESOLVED_IMPACT'),
    recommendedTests: recommendations.filter((r) => r.executable).length,
    removedTestsReported: recommendations.filter((r) => r.category === 'removed-test').length,
    broaderVerificationRecommended: broader,
    analysisComplete,
    notes: [
      TEST_IMPACT_NOTE,
      ...(analysisComplete ? [] : ['Analysis incomplete or partially bounded']),
    ],
  };
}

function resolveCompleteness(
  compatibility: ImpactCompatibilityReport,
  request: TestImpactRequest,
  coverage: ImpactAnalysisCoverage,
): TestImpactReport['completeness'] {
  if (compatibility.state === 'incompatible') return 'blocked';
  if (
    request.change.incompleteCurrentAnalysis ||
    compatibility.state === 'incomplete' ||
    coverage.broaderVerificationRecommended
  ) {
    return 'incomplete';
  }
  if (compatibility.state === 'stale' || compatibility.state === 'partially-compatible') {
    return 'partial';
  }
  return coverage.analysisComplete ? 'complete' : 'partial';
}

function blockedReport(
  request: TestImpactRequest,
  compatibility: ImpactCompatibilityReport,
  diagnostics: ImpactAnalysisDiagnostic[],
  extra: ImpactAnalysisDiagnostic[],
): TestImpactReport {
  const all = [...diagnostics, ...extra];
  return {
    schemaVersion: TEST_IMPACT_SCHEMA_VERSION,
    projectId: request.projectId,
    changeId: request.change.changeId,
    baselineSourceSnapshotId: request.baselineSourceSnapshotId,
    currentSourceSnapshotId: request.currentSourceSnapshotId,
    testIntelligenceSnapshotId: request.testIntelligence.identity.sourceSnapshotId,
    compatibility,
    completeness: 'blocked',
    note: TEST_IMPACT_NOTE,
    findings: [],
    recommendations: [
      {
        testCaseId: '__broader_verification__',
        testName: 'Broader suite verification',
        category: 'broader-suite-verification',
        classification: 'UNRESOLVED_IMPACT',
        reasonCodes: ['incompatible-snapshots', 'broader-verification-recommended'],
        reasons: ['Incompatible or cross-project evidence — do not combine snapshots'],
        findingIds: [],
        executable: false,
        limitations: [
          'Empty impacted-test list must not imply tests are unnecessary',
          'Cross-project evidence rejected',
        ],
      },
    ],
    affectedAssertions: [],
    unresolvedPaths: [
      {
        kind: 'unresolved-dependency',
        steps: [],
        limitations: compatibility.blockers,
      },
    ],
    coverage: {
      changedSubjectsResolved: 0,
      changedSubjectsUnresolved: 0,
      findingsCount: 0,
      directlyAffectedTests: 0,
      indirectlyAffectedTests: 0,
      potentiallyAffectedTests: 0,
      unresolvedPaths: 1,
      recommendedTests: 0,
      removedTestsReported: 0,
      broaderVerificationRecommended: true,
      analysisComplete: false,
      notes: ['Blocked by incompatible inputs'],
    },
    diagnostics: all,
    associationsConsulted: [],
  };
}

function collectApiIds(
  subject: TestSubjectReference,
  change: TestImpactChangeInput,
): string[] {
  const ids: string[] = [];
  if (subject.apiOperation) ids.push(subject.apiOperation);
  if (subject.kind === 'api-operation') ids.push(subject.canonicalId.replace(/^operation:/, ''));
  if (
    subject.canonicalId &&
    (change.changedApiOperations ?? []).some(
      (op) => subject.canonicalId.includes(op) || op.includes(subject.canonicalId),
    )
  ) {
    ids.push(subject.canonicalId);
  }
  return [...new Set(ids)];
}

function collectRuleIds(
  subject: TestSubjectReference,
  change: TestImpactChangeInput,
): string[] {
  const ids: string[] = [];
  if (subject.businessRuleId) ids.push(subject.businessRuleId);
  if (subject.canonicalId.startsWith('rule:')) ids.push(subject.canonicalId);
  for (const r of change.changedBusinessRuleIds ?? []) {
    if (subject.businessRuleId === r || subject.canonicalId === r) ids.push(r);
  }
  return [...new Set(ids)];
}

function collectFeatureIds(
  subject: TestSubjectReference,
  change: TestImpactChangeInput,
): string[] {
  const ids: string[] = [];
  if (subject.featureId) ids.push(subject.featureId);
  if (subject.canonicalId.startsWith('feat:')) ids.push(subject.canonicalId);
  for (const f of change.changedFeatureIds ?? []) {
    if (subject.featureId === f || subject.canonicalId === f) ids.push(f);
  }
  return [...new Set(ids)];
}

function collectRequirementKeys(
  subject: TestSubjectReference,
  association: TestAssociationRecord,
  change: TestImpactChangeInput,
): string[] {
  if (!subject.requirementId && !subject.canonicalId.startsWith('req:')) return [];
  const reqId = subject.requirementId ?? subject.canonicalId.split('@')[0]!;
  const rev = association.requirementRevision;
  const keys: string[] = [];
  if (rev !== undefined) keys.push(`${reqId}@${rev}`);
  for (const r of change.changedRequirementRevisions ?? []) {
    if (r.requirementId === reqId) keys.push(`${r.requirementId}@${r.revision}`);
  }
  return [...new Set(keys)];
}

function extractFile(canonicalId: string): string {
  const parts = canonicalId.split(':');
  if (parts.length >= 2 && parts[1]?.includes('/')) return parts[1]!;
  return canonicalId;
}

function now(): number {
  return Date.now();
}
