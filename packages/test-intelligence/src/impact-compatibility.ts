import type { ProjectGraphSnapshot } from '@fssync/core';
import { COMPATIBLE_GRAPH_SCHEMA_VERSION } from './schema-version.js';
import type {
  ImpactCompatibilityReport,
  ImpactCompatibilityState,
  TestImpactRequest,
} from './impact-types.js';

/**
 * Validate snapshot / project compatibility for test impact analysis.
 * Rejects cross-project evidence. Does not silently relabel historical evidence.
 */
export function assessTestImpactCompatibility(
  request: TestImpactRequest,
): ImpactCompatibilityReport {
  const notes: string[] = [];
  const blockers: string[] = [];

  if (request.projectId !== request.testIntelligence.identity.projectId) {
    blockers.push(
      `Project identity mismatch: request ${request.projectId} vs test intelligence ${request.testIntelligence.identity.projectId}`,
    );
  }

  if (
    request.baselineTestIntelligence &&
    request.baselineTestIntelligence.identity.projectId !== request.projectId
  ) {
    blockers.push(
      `Baseline Test Intelligence project mismatch: ${request.baselineTestIntelligence.identity.projectId}`,
    );
  }

  if (
    request.change.documentationChangeSet &&
    request.change.documentationChangeSet.previousSourceSnapshotId !==
      request.baselineSourceSnapshotId &&
    request.change.documentationChangeSet.currentSourceSnapshotId !==
      request.currentSourceSnapshotId
  ) {
    notes.push('Documentation ChangeSet snapshot ids differ from request baseline/current ids.');
  }

  const tiState = assessTestIntelligenceState(request);
  const graphState = assessGraphState(request.graph, request.baselineGraph, notes, blockers);
  const docState = assessDocumentationState(request, notes);

  if (request.change.incompleteCurrentAnalysis) {
    notes.push('Caller marked current analysis incomplete.');
  }

  if (
    request.testIntelligence.identity.sourceSnapshotId !== request.currentSourceSnapshotId &&
    request.testIntelligence.identity.sourceSnapshotId !== request.baselineSourceSnapshotId
  ) {
    notes.push(
      `Test Intelligence sourceSnapshotId ${request.testIntelligence.identity.sourceSnapshotId} differs from baseline/current change snapshots.`,
    );
  }

  let state: ImpactCompatibilityState = 'compatible';
  if (blockers.length > 0) {
    state = 'incompatible';
  } else if (
    tiState === 'stale' ||
    graphState === 'stale' ||
    request.change.incompleteCurrentAnalysis
  ) {
    state = tiState === 'stale' || graphState === 'stale' ? 'stale' : 'incomplete';
  } else if (
    tiState === 'incomplete' ||
    graphState === 'unavailable' ||
    graphState === 'incomplete' ||
    docState === 'unavailable' ||
    docState === 'partially-compatible' ||
    notes.length > 0
  ) {
    state =
      graphState === 'unavailable' && !request.traceabilityGraph && !request.change.graphImpactResults
        ? 'incomplete'
        : tiState === 'incomplete'
          ? 'incomplete'
          : 'partially-compatible';
  }

  return {
    state,
    notes,
    blockers,
    graph: graphState,
    testIntelligence: tiState,
    documentation: docState,
  };
}

function assessTestIntelligenceState(request: TestImpactRequest): ImpactCompatibilityState {
  const snap = request.testIntelligence;
  if (snap.completeness.associations === 'none') return 'incomplete';
  if (snap.associations.length === 0) return 'incomplete';

  if (request.baselineTestIntelligence) {
    const base = request.baselineTestIntelligence;
    if (base.identity.sourceSnapshotId !== request.baselineSourceSnapshotId) {
      return 'stale';
    }
    if (base.identity.projectId !== snap.identity.projectId) {
      return 'incompatible';
    }
  }

  const staleAssocs = snap.associations.filter(
    (a) => a.freshness === 'stale' || a.freshness === 'historical',
  ).length;
  if (staleAssocs > 0 && staleAssocs === snap.associations.length) return 'stale';
  if (snap.completeness.associations === 'partial') return 'partially-compatible';
  return 'compatible';
}

function assessGraphState(
  graph: ProjectGraphSnapshot | undefined,
  baseline: ProjectGraphSnapshot | undefined,
  notes: string[],
  blockers: string[],
): ImpactCompatibilityState {
  if (!graph && !baseline) return 'unavailable';
  if (!graph) {
    notes.push('Current graph unavailable; baseline-only or association-only impact may apply.');
    return 'incomplete';
  }
  if (graph.schemaVersion !== COMPATIBLE_GRAPH_SCHEMA_VERSION) {
    notes.push(
      `Graph schema ${graph.schemaVersion} differs from expected ${COMPATIBLE_GRAPH_SCHEMA_VERSION}`,
    );
    return 'partially-compatible';
  }
  if (baseline && baseline.schemaVersion !== graph.schemaVersion) {
    notes.push('Baseline and current graph schema versions differ.');
    return 'partially-compatible';
  }
  if (graph.nodeCount === 0) {
    notes.push('Current graph has zero nodes.');
    return 'incomplete';
  }
  void blockers;
  return 'compatible';
}

function assessDocumentationState(
  request: TestImpactRequest,
  notes: string[],
): ImpactCompatibilityState {
  const cs = request.change.documentationChangeSet;
  const drift = request.change.driftFindings;
  if (!cs && (!drift || drift.length === 0)) return 'unavailable';
  if (cs) {
    if (
      cs.changedAnalyzerVersions ||
      cs.changedFrameworkCompatibility ||
      cs.reasons.includes('analysis-incomplete')
    ) {
      notes.push('Documentation ChangeSet indicates analyzer/framework/incomplete invalidation.');
      return 'partially-compatible';
    }
  }
  return 'compatible';
}
