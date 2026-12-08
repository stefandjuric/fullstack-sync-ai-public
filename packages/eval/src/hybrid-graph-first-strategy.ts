import type { GraphChunkIndex } from '@fssync/core';
import type { Bm25Index, HybridContextEnvelope, HybridGraphSeedInput, HybridRetrievalMode } from '@fssync/retrieval';
import {
  assembleGraphFirstHybridContext,
  DEFAULT_GRAPH_FIRST_SPILL_SAFE_UTF8_BYTES,
  type GraphFirstHybridOptions,
} from '@fssync/retrieval/graph-first';
import { resolveFrozenBm25Query } from './bm25-strategy.js';
import { hybridEnvelopeToStrategyResult } from './hybrid-strategy.js';
import type { RetrievalStrategy, StrategyInput, StrategyResult } from './types.js';

export interface GraphFirstHybridStrategyConfig {
  readonly id?: string;
  readonly label?: string;
  readonly graphChunkIndex: GraphChunkIndex;
  readonly bm25Index: Bm25Index;
  readonly mode?: HybridRetrievalMode;
  readonly seeded?: boolean;
  readonly frozenQueries?: Readonly<Record<string, string>>;
  readonly graphFirstOptions?: Omit<
    GraphFirstHybridOptions,
    'characterBudget' | 'operations' | 'classifications'
  >;
}

/**
 * Strictly opt-in `@fssync/eval` strategy adapter for F6.6f.3 `assembleGraphFirstHybridContext`.
 */
export function createGraphFirstHybridStrategy(
  config: GraphFirstHybridStrategyConfig,
): RetrievalStrategy {
  const seeded = config.seeded ?? true;
  const mode: HybridRetrievalMode = config.mode ?? 'hybrid';
  const id = config.id ?? 'hybrid-graph-first-v1';
  const label =
    config.label ??
    'F6.6f.3 experimental graph-first hybrid (graph node/chunk floor + deduped seeds + bounded lexical tail + UTF-8 byte budget)';

  return {
    id,
    label,
    supportsBudget: true,
    retrieve(input: StrategyInput): StrategyResult {
      const spillSafeMax =
        config.graphFirstOptions?.spillSafeMaxUtf8Bytes ??
        DEFAULT_GRAPH_FIRST_SPILL_SAFE_UTF8_BYTES;
      const requestedBudget = input.characterBudget ?? 16_000;
      const effectiveBudget = Math.min(requestedBudget, spillSafeMax);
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

      const res = assembleGraphFirstHybridContext(
        input.snapshot,
        config.graphChunkIndex,
        config.bm25Index,
        {
          mode,
          ...(mode !== 'graph-only' ? { query: queryText } : {}),
          ...(graphSeeds ? { graphSeeds } : {}),
        },
        {
          ...config.graphFirstOptions,
          characterBudget: effectiveBudget,
          maxUtf8Bytes: effectiveBudget,
          spillSafeMaxUtf8Bytes: spillSafeMax,
          operations: input.operations,
          ...(input.task.query.classifications
            ? { classifications: input.task.query.classifications }
            : {}),
        },
      );

      const compatEnvelope: HybridContextEnvelope = {
        ...res.envelope,
        version: '0.2.0-experimental-compact',
        seeds: {
          ...(res.envelope.seeds.explicit
            ? {
                explicit: {
                  resolved: res.envelope.seeds.explicit.resolvedRefs.map((ref) => ({
                    ref,
                    nodeId: ref,
                  })),
                  ...(res.envelope.seeds.explicit.ambiguous
                    ? { ambiguous: res.envelope.seeds.explicit.ambiguous }
                    : {}),
                  ...(res.envelope.seeds.explicit.missing
                    ? { missing: res.envelope.seeds.explicit.missing }
                    : {}),
                },
              }
            : {}),
          ...(res.envelope.seeds.discovered ? { discovered: res.envelope.seeds.discovered } : {}),
        },
      };

      const valid =
        res.serialized.length <= effectiveBudget &&
        Buffer.byteLength(res.serialized, 'utf8') <= effectiveBudget;

      return hybridEnvelopeToStrategyResult({
        strategyId: id,
        strategyLabel: label,
        budget: effectiveBudget,
        envelope: compatEnvelope,
        serialized: res.serialized,
        integrityCheck: {
          valid,
          errors: valid ? [] : ['UTF8_OR_CHAR_BUDGET_EXCEEDED'],
        },
        globalDiagnosticCount: input.snapshot.diagnostics.length,
      });
    },
  };
}
