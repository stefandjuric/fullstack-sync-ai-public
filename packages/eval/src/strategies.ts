import { analyzeChangeImpact, type GraphNode, type ProjectGraphSnapshot } from '@fssync/core';
import {
  assembleTaskContext,
  resolveDiagnosticEvidence,
  resolveNodeProvenance,
} from '@fssync/context';
import type {
  CanonicalUnitId,
  EvalTaskQuery,
  RetrievedItem,
  RetrievalStrategy,
  StrategyInput,
  StrategyResult,
} from './types.js';
import { contractToUnitId, diagnosticToUnitId, nodeToUnitId } from './units.js';

const DEFAULT_MAX_OUTPUT_CHARS = 256 * 1024;

/**
 * Baseline strategy mirroring the pre-F6.1 MCP workflow:
 * exact node lookup + `analyzeChangeImpact` for dependents (with project-wide diagnostics).
 *
 * `analyzeChangeImpact` only walks outgoing edges (`dependents`). When a task asks for
 * `dependencies`, this strategy returns the looked-up seed node(s) plus the project-wide
 * diagnostic list, reflecting the exact pre-F6.1 capability boundary.
 */
export const legacyGraphImpactStrategy: RetrievalStrategy = {
  id: 'legacy-graph-impact',
  label: 'Existing graph lookup + change impact',
  supportsBudget: false,
  retrieve(input: StrategyInput): StrategyResult {
    const resolved = resolveLegacySeeds(input.snapshot, input.task.query);
    const rankedItems: RetrievedItem[] = [];
    const seenNodeIds = new Set<string>();
    const impactPages: unknown[] = [];
    let boundedByDepth = false;

    const seedUnitIds: CanonicalUnitId[] = [];
    const seenSeedUnits = new Set<CanonicalUnitId>();

    const pushNode = (
      node: GraphNode,
      distance: number | null,
      evidenceCount: number,
      isSeed: boolean,
    ): void => {
      const mapped = nodeToUnitId(node);
      if (isSeed && !seenSeedUnits.has(mapped.unitId)) {
        seenSeedUnits.add(mapped.unitId);
        seedUnitIds.push(mapped.unitId);
      }
      rankedItems.push({
        unitId: mapped.unitId,
        kind: mapped.kind,
        rank: rankedItems.length + 1,
        distance,
        isSeed,
        hasEvidence: isSeed || evidenceCount > 0,
        evidenceCount,
        nodeId: node.id,
      });
    };

    const byId = new Map(input.snapshot.nodes.map((node) => [node.id, node]));
    for (const seedId of resolved.expandNodeIds) {
      const node = byId.get(seedId);
      if (!node || seenNodeIds.has(node.id)) continue;
      seenNodeIds.add(node.id);
      pushNode(node, 0, 0, true);
    }

    const walkDependents =
      input.task.query.direction === 'dependents' || input.task.query.direction === 'both';

    if (walkDependents) {
      for (const seedId of resolved.expandNodeIds) {
        const impact = analyzeChangeImpact(input.snapshot, {
          nodeId: seedId,
          maxDepth: input.task.query.maxDepth,
          relation: input.task.query.relation,
          ...(input.task.query.edgeType ? { edgeType: input.task.query.edgeType } : {}),
          limit: 100,
        });
        impactPages.push(impact);
        if (impact.boundedByDepth) boundedByDepth = true;
        for (const item of impact.impacted) {
          const graphNode = byId.get(item.id);
          if (!graphNode) continue;
          const evidenceCount = item.edges.reduce((sum, edge) => sum + edge.evidence.length, 0);
          pushNode(graphNode, item.distance, evidenceCount, false);
        }
      }
    } else {
      // Legacy MCP had no dependency walk; only node lookup + project-wide diagnostics.
      impactPages.push({
        mode: 'graph-lookup-only',
        seeds: resolved.expandNodeIds,
        diagnostics: input.snapshot.diagnostics,
      });
    }

    const returnedOperationUnits: CanonicalUnitId[] = [];
    const seenOps = new Set<CanonicalUnitId>();
    for (const item of rankedItems) {
      if (item.kind === 'operation' && !seenOps.has(item.unitId)) {
        seenOps.add(item.unitId);
        returnedOperationUnits.push(item.unitId);
      }
    }

    const returnedDiagnosticUnits: CanonicalUnitId[] = [];
    for (const diag of input.snapshot.diagnostics) {
      const unitId = diagnosticToUnitId(diag);
      returnedDiagnosticUnits.push(unitId);
      rankedItems.push({
        unitId,
        kind: 'diagnostic',
        rank: rankedItems.length + 1,
        distance: null,
        hasEvidence: (diag.classificationEvidence?.length ?? 0) > 0,
        evidenceCount: diag.classificationEvidence?.length ?? 0,
      });
    }

    const rawPayload = {
      strategy: 'legacy-graph-impact',
      seeds: resolved.expandNodeIds,
      ambiguousSeeds: resolved.ambiguousCount,
      missingSeeds: resolved.missingCount,
      pages: impactPages,
    };
    const serialized = JSON.stringify(rawPayload);

    return {
      strategyId: this.id,
      strategyLabel: this.label,
      characterBudget: null,
      seedUnitIds,
      rankedItems,
      returnedOperationUnits,
      returnedDiagnosticUnits,
      returnedNodeCount: rankedItems.filter((item) => item.kind !== 'diagnostic').length,
      returnedDiagnosticCount: input.snapshot.diagnostics.length,
      globalDiagnosticCount: input.snapshot.diagnostics.length,
      ambiguousSeedCount: resolved.ambiguousCount,
      missingSeedCount: resolved.missingCount,
      boundedByDepth,
      unretrievedBeyondDepth: 0,
      budgetTruncated: false,
      omittedByBudget: {
        nodes: 0,
        relationships: 0,
        diagnostics: 0,
        operations: 0,
        analysisOmissions: 0,
      },
      serializedCharacters: serialized.length,
      utf8Bytes: Buffer.byteLength(serialized, 'utf8'),
      serializedPayload: serialized,
      rawPayload,
    };
  },
};

/**
 * Deterministic task-context strategy calling `assembleTaskContext` directly.
 */
export const taskContextStrategy: RetrievalStrategy = {
  id: 'deterministic-task-context',
  label: 'Deterministic task context (F6.3)',
  supportsBudget: true,
  retrieve(input: StrategyInput): StrategyResult {
    const budget = input.characterBudget ?? DEFAULT_MAX_OUTPUT_CHARS;
    const envelope = assembleTaskContext(
      input.snapshot,
      {
        ...(input.task.query.description ? { description: input.task.query.description } : {}),
        ...(input.task.query.nodeIds ? { nodeIds: input.task.query.nodeIds } : {}),
        ...(input.task.query.symbols ? { symbols: input.task.query.symbols } : {}),
        ...(input.task.query.files ? { files: input.task.query.files } : {}),
        ...(input.task.query.operations ? { operations: input.task.query.operations } : {}),
        direction: input.task.query.direction,
        maxDepth: input.task.query.maxDepth,
        relation: input.task.query.relation,
        ...(input.task.query.edgeType ? { edgeType: input.task.query.edgeType } : {}),
        ...(input.task.query.classifications
          ? { classifications: input.task.query.classifications }
          : {}),
        characterBudget: budget,
      },
      {
        operations: input.operations,
        maxSerializedChars: DEFAULT_MAX_OUTPUT_CHARS,
        maxUtf8Bytes: DEFAULT_MAX_OUTPUT_CHARS,
      },
    );

    const rankedItems: RetrievedItem[] = [];
    const seedUnitIds: CanonicalUnitId[] = [];
    const seenSeedUnits = new Set<CanonicalUnitId>();
    for (const node of envelope.nodes) {
      const mapped = nodeToUnitId(node);
      const isSeed = node.role === 'seed';
      if (isSeed && !seenSeedUnits.has(mapped.unitId)) {
        seenSeedUnits.add(mapped.unitId);
        seedUnitIds.push(mapped.unitId);
      }
      const resolvedProv = resolveNodeProvenance(envelope, node);
      const evidenceCount = resolvedProv.reduce(
        (sum, prov) =>
          sum + prov.edges.reduce((edgeSum, edge) => edgeSum + edge.evidence.length, 0),
        0,
      );
      rankedItems.push({
        unitId: mapped.unitId,
        kind: mapped.kind,
        rank: rankedItems.length + 1,
        distance: node.distance,
        isSeed,
        hasEvidence: isSeed || evidenceCount > 0 || node.provenance.length > 0,
        evidenceCount,
        nodeId: node.id,
      });
    }

    const returnedOperationUnits = envelope.operations.map((op) => contractToUnitId(op));
    for (const opUnit of returnedOperationUnits) {
      rankedItems.push({
        unitId: opUnit,
        kind: 'operation',
        rank: rankedItems.length + 1,
        distance: null,
        hasEvidence: true,
        evidenceCount: 1,
      });
    }

    const returnedDiagnosticUnits: CanonicalUnitId[] = [];
    for (const diag of envelope.diagnostics) {
      const unitId = diagnosticToUnitId(diag);
      returnedDiagnosticUnits.push(unitId);
      const diagEvidence = resolveDiagnosticEvidence(envelope, diag);
      rankedItems.push({
        unitId,
        kind: 'diagnostic',
        rank: rankedItems.length + 1,
        distance: null,
        hasEvidence: diagEvidence.length > 0 || diag.ownerNodeId !== null,
        evidenceCount: diagEvidence.length,
      });
    }

    const serialized = JSON.stringify(envelope);

    return {
      strategyId: this.id,
      strategyLabel: this.label,
      characterBudget: budget,
      seedUnitIds,
      rankedItems,
      returnedOperationUnits,
      returnedDiagnosticUnits,
      returnedNodeCount: envelope.nodes.length,
      returnedDiagnosticCount: envelope.diagnostics.length,
      globalDiagnosticCount: envelope.diagnosticSummary.globalCount,
      ambiguousSeedCount: envelope.seeds.ambiguous.length,
      missingSeedCount: envelope.seeds.missing.length,
      boundedByDepth: envelope.retrieval.boundedByDepth,
      unretrievedBeyondDepth: envelope.retrieval.unretrievedBeyondDepth,
      budgetTruncated: envelope.retrieval.budgetTruncated,
      omittedByBudget: { ...envelope.retrieval.omittedByBudget },
      serializedCharacters: serialized.length,
      utf8Bytes: Buffer.byteLength(serialized, 'utf8'),
      serializedPayload: serialized,
      rawPayload: envelope,
    };
  },
};

function resolveLegacySeeds(
  snapshot: ProjectGraphSnapshot,
  query: EvalTaskQuery,
): { expandNodeIds: string[]; ambiguousCount: number; missingCount: number } {
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const expand: string[] = [];
  const seen = new Set<string>();
  let ambiguousCount = 0;
  let missingCount = 0;

  const add = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    expand.push(id);
  };

  for (const nodeId of query.nodeIds ?? []) {
    if (byId.has(nodeId)) add(nodeId);
    else missingCount += 1;
  }
  for (const operation of query.operations ?? []) {
    const text =
      typeof operation === 'string'
        ? operation.trim()
        : `${operation.method.trim().toUpperCase()} ${operation.path.trim()}`;
    const nodeId = `operation:${text}`;
    const node = byId.get(nodeId);
    if (node && node.type === 'API_OPERATION') add(node.id);
    else missingCount += 1;
  }
  for (const file of query.files ?? []) {
    const normalized = file.replaceAll('\\', '/').replace(/^\.\/+/, '');
    const matches = snapshot.nodes
      .filter((node) => node.filePath === normalized)
      .sort((a, b) => a.id.localeCompare(b.id));
    if (matches.length === 0) missingCount += 1;
    else for (const node of matches) add(node.id);
  }
  for (const symbol of query.symbols ?? []) {
    const name = typeof symbol === 'string' ? symbol : symbol.name;
    const file =
      typeof symbol === 'string' || symbol.file === undefined
        ? undefined
        : symbol.file.replaceAll('\\', '/').replace(/^\.\/+/, '');
    const matches = snapshot.nodes
      .filter((node) => node.name === name && (file === undefined || node.filePath === file))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (matches.length === 0) missingCount += 1;
    else if (matches.length > 1) ambiguousCount += 1;
    else if (matches[0]) add(matches[0].id);
  }

  return { expandNodeIds: expand, ambiguousCount, missingCount };
}
