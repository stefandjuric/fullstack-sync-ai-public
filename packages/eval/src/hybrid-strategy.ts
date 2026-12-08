import type { GraphChunkIndex, GraphNode } from '@fssync/core';
import {
  assembleHybridContextWithReceipt,
  validateHybridContextEnvelope,
  type AssembleHybridContextOptions,
  type Bm25Index,
  type HybridContextEnvelope,
  type HybridGraphSeedInput,
  type HybridRetrievalMode,
  type RrfEmbeddingCandidateInput,
} from '@fssync/retrieval';
import { resolveFrozenBm25Query } from './bm25-strategy.js';
import type {
  CanonicalUnitId,
  RetrievalStrategy,
  RetrievedItem,
  ReturnedSourceSnippet,
  StrategyInput,
  StrategyResult,
  StrategySnippetTelemetry,
} from './types.js';
import { diagnosticUnit, nodeToUnitId, operationUnit } from './units.js';

const DEFAULT_MAX_OUTPUT_CHARS = 256 * 1024;

export interface HybridContextStrategyConfig {
  id?: string;
  label?: string;
  graphChunkIndex: GraphChunkIndex;
  bm25Index: Bm25Index;
  /** Retrieval mode (`'hybrid'` default; `'graph-only'` or `'bm25-only'` for controlled ablations). */
  mode?: HybridRetrievalMode;
  /** Whether to supply the task's explicit graph seeds (default true). */
  seeded?: boolean;
  /** Frozen natural-language query overrides per task ID (never ground-truth answers). */
  frozenQueries?: Readonly<Record<string, string>>;
  /** Optional assembly options (packingPolicy, representation, diagnosticScopeHops, RRF params, orphan preservation, etc.). */
  assemblyOptions?: Omit<
    AssembleHybridContextOptions,
    'characterBudget' | 'operations' | 'classifications'
  >;
  /**
   * Optional precomputed embedding candidates per task id (F8.21 experimental).
   * Looked up synchronously so strategy.retrieve stays sync.
   */
  embeddingCandidatesByTaskId?: Readonly<
    Record<string, readonly RrfEmbeddingCandidateInput[]>
  >;
  /** RRF weight for the embedding channel when candidates are supplied (default 1.0). */
  embeddingWeight?: number;
}

/**
 * Offline `RetrievalStrategy` wrapping `assembleHybridContextWithReceipt` (F6.5b/c).
 *
 * Supports explicit-seed and seed-free hybrid assembly, `'full'` and `'compact'` wire
 * representations (with full internal SHA-256 receipt verification), `'rank-first'` vs
 * `'size-aware'` packing, and controlled ablation modes (`'graph-only'`, `'bm25-only'`, `'hybrid'`).
 */
export function createHybridContextStrategy(
  config: HybridContextStrategyConfig,
): RetrievalStrategy {
  const seeded = config.seeded ?? true;
  const mode: HybridRetrievalMode = config.mode ?? 'hybrid';
  const id = config.id ?? (seeded ? 'hybrid-context-seeded' : 'hybrid-context-seed-free');
  const label =
    config.label ??
    (seeded
      ? 'Experimental hybrid context assembly with explicit seeds (F6.5b)'
      : 'Experimental hybrid context assembly without explicit seeds (F6.5b)');

  return {
    id,
    label,
    supportsBudget: true,
    retrieve(input: StrategyInput): StrategyResult {
      const budget = input.characterBudget ?? DEFAULT_MAX_OUTPUT_CHARS;
      const queryText = resolveFrozenBm25Query(input.task, config.frozenQueries);

      const graphSeeds: HybridGraphSeedInput | undefined = seeded
        ? {
            ...(input.task.query.nodeIds ? { nodeIds: input.task.query.nodeIds } : {}),
            ...(input.task.query.symbols ? { symbols: input.task.query.symbols } : {}),
            ...(input.task.query.files ? { files: input.task.query.files } : {}),
            ...(input.task.query.operations ? { operations: input.task.query.operations } : {}),
            direction: input.task.query.direction,
            maxDepth: input.task.query.maxDepth,
            relation: input.task.query.relation,
            ...(input.task.query.edgeType ? { edgeType: input.task.query.edgeType } : {}),
          }
        : undefined;

      const embeddingCandidates = config.embeddingCandidatesByTaskId?.[input.task.id];
      const embeddingWeight =
        config.embeddingWeight ??
        (embeddingCandidates && embeddingCandidates.length > 0 ? 1.0 : 0);

      const assembled = assembleHybridContextWithReceipt(
        input.snapshot,
        config.graphChunkIndex,
        config.bm25Index,
        {
          mode,
          ...(mode !== 'graph-only' ? { query: queryText } : {}),
          ...(graphSeeds ? { graphSeeds } : {}),
        },
        {
          ...config.assemblyOptions,
          characterBudget: budget,
          maxSerializedChars: Math.max(DEFAULT_MAX_OUTPUT_CHARS, budget),
          operations: input.operations,
          ...(input.task.query.classifications
            ? { classifications: input.task.query.classifications }
            : {}),
          ...(embeddingCandidates && embeddingCandidates.length > 0
            ? { embeddingCandidates, embeddingWeight }
            : embeddingWeight > 0
              ? { embeddingWeight }
              : {}),
        },
      );
      const { envelope, receipt, serialized } = assembled;

      const integrity = validateHybridContextEnvelope(envelope, {
        ...(config.assemblyOptions?.maxUtf8Bytes !== undefined
          ? { maxUtf8Bytes: config.assemblyOptions.maxUtf8Bytes }
          : {}),
        snapshot: input.snapshot,
        graphChunkIndex: config.graphChunkIndex,
        bm25Index: config.bm25Index,
        receipt,
      });

      return hybridEnvelopeToStrategyResult({
        strategyId: id,
        strategyLabel: label,
        budget,
        envelope,
        serialized,
        integrityCheck: {
          valid: integrity.valid,
          errors: [...integrity.errors],
        },
        globalDiagnosticCount: input.snapshot.diagnostics.length,
      });
    },
  };
}

export function hybridEnvelopeToStrategyResult(params: {
  readonly strategyId: string;
  readonly strategyLabel: string;
  readonly budget: number;
  readonly envelope: HybridContextEnvelope;
  readonly serialized: string;
  readonly integrityCheck: { valid: boolean; errors: readonly string[] };
  readonly globalDiagnosticCount: number;
}): StrategyResult {
  const {
    strategyId,
    strategyLabel,
    budget,
    envelope,
    serialized,
    integrityCheck,
    globalDiagnosticCount,
  } = params;

  const resolveFile = (ref: string | null): string | undefined =>
    ref ? (envelope.files[ref] ?? ref) : undefined;

  const edgeCountByRef = new Map<string, number>();
  for (const byTarget of Object.values(envelope.edges)) {
    for (const [targetRef, sourceRefs] of Object.entries(byTarget)) {
      edgeCountByRef.set(targetRef, (edgeCountByRef.get(targetRef) ?? 0) + sourceRefs.length);
      for (const srcRef of sourceRefs) {
        edgeCountByRef.set(srcRef, (edgeCountByRef.get(srcRef) ?? 0) + 1);
      }
    }
  }

  const rankedItems: RetrievedItem[] = [];
  const seedUnitIds: CanonicalUnitId[] = [];
  const seenSeedUnits = new Set<CanonicalUnitId>();

  for (const node of envelope.nodes) {
    const [ref, type, name, fileRef, , distance, seedFlag] = node;
    const filePath = resolveFile(fileRef);
    const mapped = nodeToUnitId({
      id: `${type.toLowerCase()}:${filePath ?? ''}:${name}`,
      type: type as GraphNode['type'],
      name,
      ...(filePath ? { filePath } : {}),
    });
    const isSeed = seedFlag === 1;
    if (isSeed && !seenSeedUnits.has(mapped.unitId)) {
      seenSeedUnits.add(mapped.unitId);
      seedUnitIds.push(mapped.unitId);
    }
    const evidenceCount = edgeCountByRef.get(ref) ?? 0;
    rankedItems.push({
      unitId: mapped.unitId,
      kind: mapped.kind,
      rank: rankedItems.length + 1,
      distance,
      isSeed,
      hasEvidence: isSeed || evidenceCount > 0,
      evidenceCount,
      nodeId: ref,
    });
  }

  const returnedOperationUnits = envelope.operations.map((op) =>
    operationUnit(op.method, op.path),
  );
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
    const [fRef, ln, , reason, cls, owner] = diag;
    const file = resolveFile(fRef) ?? fRef;
    const unitId = diagnosticUnit(file, ln, reason);
    returnedDiagnosticUnits.push(unitId);
    rankedItems.push({
      unitId,
      kind: 'diagnostic',
      rank: rankedItems.length + 1,
      distance: null,
      hasEvidence: owner !== null || cls !== null,
      evidenceCount: owner !== null ? 1 : 0,
    });
  }

  const snippets: ReturnedSourceSnippet[] = envelope.chunks.map((chunk) => ({
    file: resolveFile(chunk.f) ?? chunk.f,
    startLine: chunk.span[0],
    endLine: chunk.span[2],
    status:
      chunk.st === undefined || chunk.st === 'complete'
        ? 'complete'
        : chunk.st === 'decomposed-header'
          ? 'decomposed-header'
          : 'truncated-lines',
    redacted: chunk.red === true,
    code: chunk.text,
  }));

  const chunksByBudget = envelope.omissions.chunksByBudget ?? 0;
  const chunksByOverlap = envelope.omissions.chunksByOverlap ?? 0;

  const snippetTelemetry: StrategySnippetTelemetry = {
    requested: true,
    candidates: envelope.chunks.length + chunksByBudget + chunksByOverlap,
    retained: envelope.chunks.length,
    omittedByBudget: chunksByBudget,
    omittedByOverlap: chunksByOverlap,
    unavailable: 0,
    stale: 0,
    rejected: 0,
    redacted: envelope.chunks.filter((c) => c.red === true).length,
    missing: 0,
    snippets,
  };

  return {
    strategyId,
    strategyLabel,
    characterBudget: budget,
    seedUnitIds,
    rankedItems,
    returnedOperationUnits,
    returnedDiagnosticUnits,
    returnedNodeCount: envelope.nodes.length,
    returnedDiagnosticCount: envelope.diagnostics.length,
    globalDiagnosticCount,
    ambiguousSeedCount: envelope.seeds.explicit?.ambiguous?.length ?? 0,
    missingSeedCount: envelope.seeds.explicit?.missing?.length ?? 0,
    boundedByDepth: envelope.retrieval.boundedByDepth === true,
    unretrievedBeyondDepth: envelope.retrieval.unretrievedBeyondDepth ?? 0,
    budgetTruncated: envelope.budget.truncated,
    omittedByBudget: {
      nodes: envelope.omissions.nodes ?? 0,
      relationships: 0,
      diagnostics: envelope.omissions.diagnostics ?? 0,
      operations: envelope.omissions.operations ?? 0,
      analysisOmissions: envelope.omissions.analysisOmissions ?? 0,
      snippets: chunksByBudget,
    },
    integrityCheck: {
      valid: integrityCheck.valid,
      errors: [...integrityCheck.errors],
    },
    snippetTelemetry,
    serializedCharacters: serialized.length,
    utf8Bytes: Buffer.byteLength(serialized, 'utf8'),
    serializedPayload: serialized,
    rawPayload: envelope,
  };
}
