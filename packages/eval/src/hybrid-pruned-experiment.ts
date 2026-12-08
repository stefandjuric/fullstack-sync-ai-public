import {
  assembleHybridContextWithReceipt,
  decodeHybridChunkProvenance,
  type AssembleHybridContextOptions,
  type Bm25Index,
  type HybridBudgetUtilization,
  type HybridContextAssemblyResult,
  type HybridContextChunk,
  type HybridContextEnvelope,
  type HybridGraphSeedInput,
  type HybridRetrievalMode,
} from '@fssync/retrieval';
import type { GraphChunkIndex } from '@fssync/core';
import { resolveFrozenBm25Query } from './bm25-strategy.js';
import { hybridEnvelopeToStrategyResult } from './hybrid-strategy.js';
import type { RetrievalStrategy, StrategyInput, StrategyResult } from './types.js';

/**
 * Isolated F6.6e experimental optimization candidate (`hybrid-compact-pruned-v1`).
 *
 * Strictly opt-in inside `@fssync/eval` — does NOT modify production MCP defaults,
 * `@fssync/context`, `@fssync/retrieval`, or the previously benchmarked
 * `experimental-hybrid` mode.
 *
 * Addresses two concrete defects quantified in Phase F (F6.6d):
 * 1. `RC2` — Redundant `seeds.explicit.resolved` full `nodeId` serialization in compact
 *    envelopes when every resolved `ref` is already present in `nodes` tuples (up to
 *    29.1% of payload on P2_C and 19.7% on T5_C).
 * 2. `RC3` — Unbounded pure-BM25 (`b`-only, non-graph, non-rescued) lexical-tail fill
 *    saturating 99.9% of `characterBudget` with unrelated noise chunks and spilling past
 *    Cursor CLI's 40,000-byte inline output threshold (`fileOutputThresholdBytes = 4e4`).
 */
export const PRUNED_HYBRID_EXPERIMENT_VERSION = '0.2.1-experimental-compact-pruned' as const;
export const DEFAULT_SPILL_SAFE_MAX_BYTES = 36_000;
export const DEFAULT_MAX_BM25_ONLY_TAIL_CHUNKS = 2;
export const DEFAULT_MIN_BM25_TAIL_RELATIVE_SCORE = 0.65;

export interface PrunedHybridOptions {
  /** Compact `seeds.explicit.resolved` to ref-only strings when refs exist in `nodes` (default true). */
  readonly compactExplicitSeeds?: boolean;
  /** Maximum pure-BM25 (`b`-only, non-graph, non-orphan-rescued) tail chunks in seeded mode (default 2). */
  readonly maxBm25OnlyTailChunks?: number;
  /** Minimum ratio to top BM25 score required for a pure-BM25 tail chunk to be kept (default 0.65). */
  readonly minBm25TailRelativeScore?: number;
  /** Hard UTF-8 byte ceiling to stay below Cursor CLI's 40,000-byte spill limit (default 36,000). */
  readonly spillSafeMaxUtf8Bytes?: number;
  /** Reclaim bytes freed by compact explicit seeds during initial assembly (default true). */
  readonly reclaimSeedBudget?: boolean;
}

export interface PrunedHybridCompactEnvelope
  extends Omit<HybridContextEnvelope, 'version' | 'seeds'> {
  readonly version: typeof PRUNED_HYBRID_EXPERIMENT_VERSION;
  readonly seeds: {
    readonly explicit?: {
      readonly resolvedRefs: readonly string[];
      readonly unresolvedNodeRefs?: readonly { readonly ref: string; readonly nodeId: string }[];
      readonly ambiguous?: NonNullable<HybridContextEnvelope['seeds']['explicit']>['ambiguous'];
      readonly missing?: NonNullable<HybridContextEnvelope['seeds']['explicit']>['missing'];
    };
    readonly discovered?: HybridContextEnvelope['seeds']['discovered'];
  };
}

export interface PruneHybridStats {
  readonly seedBytesSaved: number;
  readonly bm25TailChunksPruned: number;
  readonly unreferencedFilesPruned: number;
  readonly budgetTrimmedChunks: number;
  readonly originalBytes: number;
  readonly prunedBytes: number;
  readonly spillSafeCapped: boolean;
}

export interface PrunedHybridResult {
  readonly envelope: PrunedHybridCompactEnvelope;
  readonly serialized: string;
  readonly stats: PruneHybridStats;
}

function computeReferencedFileRefs(
  envelope: Pick<
    HybridContextEnvelope,
    'nodes' | 'operations' | 'diagnostics' | 'analysisOmissions'
  >,
  chunks: readonly HybridContextChunk[],
): Set<string> {
  const used = new Set<string>();
  for (const node of envelope.nodes) {
    if (node[3] !== null) used.add(node[3]);
  }
  for (const op of envelope.operations) {
    for (const cs of op.callsites) {
      used.add(cs[0]);
    }
  }
  for (const diag of envelope.diagnostics) {
    used.add(diag[0]);
  }
  for (const om of envelope.analysisOmissions) {
    used.add(om.f);
  }
  for (const ch of chunks) {
    used.add(ch.f);
  }
  return used;
}

function estimateCompactSeedSavings(envelope: HybridContextEnvelope): number {
  const explicit = envelope.seeds.explicit;
  if (!explicit || explicit.resolved.length === 0) return 0;
  const nodeRefs = new Set(envelope.nodes.map((n) => n[0]));
  const keptRefs: string[] = [];
  const fallback: { ref: string; nodeId: string }[] = [];
  for (const item of explicit.resolved) {
    if (nodeRefs.has(item.ref)) keptRefs.push(item.ref);
    else fallback.push(item);
  }
  if (keptRefs.length === 0) return 0;
  const oldJson = JSON.stringify({ resolved: explicit.resolved });
  const newJson = JSON.stringify({
    resolvedRefs: keptRefs,
    ...(fallback.length > 0 ? { unresolvedNodeRefs: fallback } : {}),
  });
  return Math.max(0, oldJson.length - newJson.length);
}

function computeUtilization(
  envelope: Pick<
    PrunedHybridCompactEnvelope,
    'chunks' | 'operations' | 'nodes' | 'edges' | 'diagnostics' | 'analysisOmissions'
  >,
  serializedCharacters: number,
): HybridBudgetUtilization {
  const rawSourceChars = envelope.chunks.reduce((sum, c) => sum + c.text.length, 0);
  const serializedSourceChars = envelope.chunks.reduce(
    (sum, c) => sum + JSON.stringify(c.text).length - 2,
    0,
  );
  const chunksChars = JSON.stringify(envelope.chunks).length;
  const opsChars = JSON.stringify(envelope.operations).length;
  const graphChars =
    JSON.stringify(envelope.nodes).length + JSON.stringify(envelope.edges).length;
  const diagChars = JSON.stringify(envelope.diagnostics).length;
  const omChars = JSON.stringify(envelope.analysisOmissions).length;
  const overheadChars = Math.max(
    0,
    serializedCharacters - chunksChars - opsChars - graphChars - diagChars - omChars,
  );
  const metadataChars = Math.max(0, serializedCharacters - serializedSourceChars);
  const denom = Math.max(1, serializedCharacters);
  return {
    rawSourceChars,
    serializedSourceChars,
    metadataChars,
    sourceShare: Math.round((serializedSourceChars / denom) * 10_000) / 10_000,
    metadataShare: Math.round((metadataChars / denom) * 10_000) / 10_000,
    sections: [chunksChars, opsChars, graphChars, diagChars, omChars, overheadChars],
  };
}

/**
 * Deterministically prunes a compact hybrid context envelope (`0.2.0-experimental-compact`):
 * 1. Deduplicates `seeds.explicit.resolved` to ref-only strings when refs exist in `nodes`.
 * 2. Bounds pure-BM25 (`b`-only, non-graph, non-orphan-rescued) tail chunks in seeded mode.
 * 3. Removes unreferenced `files` entries and enforces the target character & spill-safe byte cap.
 */
export function pruneHybridCompactEnvelope(
  assembled: Pick<HybridContextAssemblyResult, 'envelope' | 'receipt' | 'serialized'>,
  options: PrunedHybridOptions & {
    readonly targetCharacterBudget?: number;
  } = {},
): PrunedHybridResult {
  const compactExplicitSeeds = options.compactExplicitSeeds ?? true;
  const maxBm25OnlyTailChunks = options.maxBm25OnlyTailChunks ?? DEFAULT_MAX_BM25_ONLY_TAIL_CHUNKS;
  const minBm25TailRelativeScore =
    options.minBm25TailRelativeScore ?? DEFAULT_MIN_BM25_TAIL_RELATIVE_SCORE;
  const spillSafeMaxUtf8Bytes =
    options.spillSafeMaxUtf8Bytes ?? DEFAULT_SPILL_SAFE_MAX_BYTES;
  const originalBytes = Buffer.byteLength(assembled.serialized, 'utf8');
  const envelope = assembled.envelope;
  const effectiveCharBudget = Math.min(
    options.targetCharacterBudget ?? envelope.budget.characterBudget,
    spillSafeMaxUtf8Bytes,
  );

  // Step 1: Compact explicit seeds when all refs already exist in `nodes`.
  const nodeRefs = new Set(envelope.nodes.map((n) => n[0]));
  let seedBytesSaved = 0;
  let nextExplicit: PrunedHybridCompactEnvelope['seeds']['explicit'] | undefined;
  if (envelope.seeds.explicit) {
    if (compactExplicitSeeds) {
      const resolvedRefs: string[] = [];
      const unresolvedNodeRefs: { ref: string; nodeId: string }[] = [];
      for (const item of envelope.seeds.explicit.resolved) {
        if (nodeRefs.has(item.ref)) resolvedRefs.push(item.ref);
        else unresolvedNodeRefs.push(item);
      }
      seedBytesSaved = estimateCompactSeedSavings(envelope);
      nextExplicit = {
        resolvedRefs,
        ...(unresolvedNodeRefs.length > 0 ? { unresolvedNodeRefs } : {}),
        ...(envelope.seeds.explicit.ambiguous
          ? { ambiguous: envelope.seeds.explicit.ambiguous }
          : {}),
        ...(envelope.seeds.explicit.missing ? { missing: envelope.seeds.explicit.missing } : {}),
      };
    } else {
      nextExplicit = {
        resolvedRefs: [],
        unresolvedNodeRefs: envelope.seeds.explicit.resolved,
        ...(envelope.seeds.explicit.ambiguous
          ? { ambiguous: envelope.seeds.explicit.ambiguous }
          : {}),
        ...(envelope.seeds.explicit.missing ? { missing: envelope.seeds.explicit.missing } : {}),
      };
    }
  }

  // Step 2: Bounded pure-BM25 tail pruning in seeded mode when graph chunks are present.
  let topBm25Score = 0;
  for (const ch of envelope.chunks) {
    const score = assembled.receipt.chunks[ch.r]?.bm25Score ?? null;
    if (score !== null && score > topBm25Score) {
      topBm25Score = score;
    }
  }

  const hasGraphChunk = envelope.chunks.some((ch) => {
    const decoded = decodeHybridChunkProvenance(ch.prov, assembled.receipt.chunks[ch.r]);
    return decoded.sources.includes('graph') || decoded.sources.includes('graph-expansion');
  });

  let retainedChunks: HybridContextChunk[] = [];
  let bm25TailChunksPruned = 0;
  let bm25OnlyKept = 0;

  for (const ch of envelope.chunks) {
    const receiptEntry = assembled.receipt.chunks[ch.r];
    const decoded = decodeHybridChunkProvenance(ch.prov, receiptEntry);
    const isPureBm25Tail =
      envelope.retrieval.seeded &&
      hasGraphChunk &&
      decoded.sources.length === 1 &&
      decoded.sources[0] === 'bm25' &&
      !decoded.rescued;

    if (isPureBm25Tail) {
      const score = receiptEntry?.bm25Score ?? null;
      const passesScore =
        topBm25Score <= 0 || score === null || score >= topBm25Score * minBm25TailRelativeScore;
      if (bm25OnlyKept >= maxBm25OnlyTailChunks || !passesScore) {
        bm25TailChunksPruned += 1;
        continue;
      }
      bm25OnlyKept += 1;
    }
    retainedChunks.push(ch);
  }

  // Step 3: Build final envelope & trim lowest-priority tail chunks if above budget or spill-safe cap.
  let budgetTrimmedChunks = 0;
  let finalEnvelope!: PrunedHybridCompactEnvelope;
  let finalSerialized!: string;
  let unreferencedFilesPruned!: number;

  const buildCandidate = (chunks: readonly HybridContextChunk[]): {
    env: PrunedHybridCompactEnvelope;
    ser: string;
    prunedFiles: number;
  } => {
    const usedFileRefs = computeReferencedFileRefs(envelope, chunks);
    const nextFiles: Record<string, string> = {};
    let prunedFiles = 0;
    for (const [fRef, filePath] of Object.entries(envelope.files)) {
      if (usedFileRefs.has(fRef)) nextFiles[fRef] = filePath;
      else prunedFiles += 1;
    }

    const totalExtraOmitted = bm25TailChunksPruned + budgetTrimmedChunks;
    const prevOmittedChunks = envelope.omissions.chunksByBudget ?? 0;
    const nextOmittedChunks = prevOmittedChunks + totalExtraOmitted;
    const nextOmissions = {
      ...envelope.omissions,
      ...(nextOmittedChunks > 0 ? { chunksByBudget: nextOmittedChunks } : {}),
    };

    const nextSeeds: PrunedHybridCompactEnvelope['seeds'] = {
      ...(nextExplicit ? { explicit: nextExplicit } : {}),
      ...(envelope.seeds.discovered ? { discovered: envelope.seeds.discovered } : {}),
    };

    const truncated =
      nextOmittedChunks > 0 ||
      (nextOmissions.operations ?? 0) > 0 ||
      (nextOmissions.nodes ?? 0) > 0 ||
      (nextOmissions.diagnostics ?? 0) > 0 ||
      (nextOmissions.analysisOmissions ?? 0) > 0;

    // Two-pass exact budget sealing so `budget.serializedCharacters` and `utf8Bytes` match output exactly.
    let chars = 0;
    let bytes = 0;
    let ser = '';
    let env!: PrunedHybridCompactEnvelope;
    for (let pass = 0; pass < 3; pass += 1) {
      const util = computeUtilization(
        {
          chunks,
          operations: envelope.operations,
          nodes: envelope.nodes,
          edges: envelope.edges,
          diagnostics: envelope.diagnostics,
          analysisOmissions: envelope.analysisOmissions,
        },
        chars,
      );
      env = {
        ...envelope,
        version: PRUNED_HYBRID_EXPERIMENT_VERSION,
        files: nextFiles,
        seeds: nextSeeds,
        chunks,
        omissions: nextOmissions,
        budget: {
          characterBudget: effectiveCharBudget,
          maxUtf8Bytes: spillSafeMaxUtf8Bytes,
          serializedCharacters: chars,
          utf8Bytes: bytes,
          truncated,
          util,
        },
      };
      ser = JSON.stringify(env);
      const nextChars = ser.length;
      const nextBytes = Buffer.byteLength(ser, 'utf8');
      if (nextChars === chars && nextBytes === bytes) break;
      chars = nextChars;
      bytes = nextBytes;
    }
    return { env, ser, prunedFiles };
  };

  while (true) {
    const built = buildCandidate(retainedChunks);
    finalEnvelope = built.env;
    finalSerialized = built.ser;
    unreferencedFilesPruned = built.prunedFiles;
    const fitsChars = finalSerialized.length <= effectiveCharBudget;
    const fitsBytes = Buffer.byteLength(finalSerialized, 'utf8') <= spillSafeMaxUtf8Bytes;
    if ((fitsChars && fitsBytes) || retainedChunks.length === 0) {
      break;
    }
    retainedChunks = retainedChunks.slice(0, -1);
    budgetTrimmedChunks += 1;
  }

  const prunedBytes = Buffer.byteLength(finalSerialized, 'utf8');
  return {
    envelope: finalEnvelope,
    serialized: finalSerialized,
    stats: {
      seedBytesSaved,
      bm25TailChunksPruned,
      unreferencedFilesPruned,
      budgetTrimmedChunks,
      originalBytes,
      prunedBytes,
      spillSafeCapped:
        (options.targetCharacterBudget ?? envelope.budget.characterBudget) > spillSafeMaxUtf8Bytes ||
        originalBytes > spillSafeMaxUtf8Bytes,
    },
  };
}

export interface PrunedHybridStrategyConfig {
  readonly id?: string;
  readonly label?: string;
  readonly graphChunkIndex: GraphChunkIndex;
  readonly bm25Index: Bm25Index;
  readonly mode?: HybridRetrievalMode;
  readonly seeded?: boolean;
  readonly frozenQueries?: Readonly<Record<string, string>>;
  readonly assemblyOptions?: Omit<
    AssembleHybridContextOptions,
    'characterBudget' | 'operations' | 'classifications'
  >;
  readonly pruneOptions?: PrunedHybridOptions;
}

/**
 * Strictly opt-in `@fssync/eval` RetrievalStrategy implementing F6.6e Hypothesis H1
 * (`hybrid-compact-pruned-v1`). Never changes production defaults or baseline hybrid mode.
 */
export function createPrunedHybridContextStrategy(
  config: PrunedHybridStrategyConfig,
): RetrievalStrategy {
  const seeded = config.seeded ?? true;
  const mode: HybridRetrievalMode = config.mode ?? 'hybrid';
  const id = config.id ?? 'hybrid-compact-pruned-v1';
  const label =
    config.label ??
    'F6.6e experimental pruned compact hybrid (ref-only seeds + bounded BM25 tail + spill-safe cap)';
  const pruneOpts = config.pruneOptions ?? {};
  const spillSafeMax = pruneOpts.spillSafeMaxUtf8Bytes ?? DEFAULT_SPILL_SAFE_MAX_BYTES;
  const reclaimSeedBudget = pruneOpts.reclaimSeedBudget ?? true;

  return {
    id,
    label,
    supportsBudget: true,
    retrieve(input: StrategyInput): StrategyResult {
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

      const baseAssemble = (budget: number): HybridContextAssemblyResult =>
        assembleHybridContextWithReceipt(
          input.snapshot,
          config.graphChunkIndex,
          config.bm25Index,
          {
            mode,
            ...(mode !== 'graph-only' ? { query: queryText } : {}),
            ...(graphSeeds ? { graphSeeds } : {}),
          },
          {
            representation: 'compact',
            packingPolicy: 'rank-first',
            diagnosticScopeHops: 1,
            maxOneHopDiagnostics: 6,
            ...config.assemblyOptions,
            characterBudget: budget,
            maxSerializedChars: Math.max(256 * 1024, budget),
            operations: input.operations,
            ...(input.task.query.classifications
              ? { classifications: input.task.query.classifications }
              : {}),
          },
        );

      let assembled = baseAssemble(effectiveBudget);
      if (reclaimSeedBudget) {
        const seedSavings = estimateCompactSeedSavings(assembled.envelope);
        if (seedSavings >= 128 && assembled.envelope.budget.truncated) {
          assembled = baseAssemble(effectiveBudget + seedSavings);
        }
      }

      const pruned = pruneHybridCompactEnvelope(assembled, {
        ...pruneOpts,
        targetCharacterBudget: effectiveBudget,
      });

      // Bridge pruned envelope into the standard `hybridEnvelopeToStrategyResult` metric adapter.
      const compatEnvelope: HybridContextEnvelope = {
        ...pruned.envelope,
        version: assembled.envelope.version,
        seeds: {
          ...(pruned.envelope.seeds.explicit
            ? {
                explicit: {
                  resolved: pruned.envelope.seeds.explicit.resolvedRefs.map((ref) => ({
                    ref,
                    nodeId: ref,
                  })),
                  ...(pruned.envelope.seeds.explicit.ambiguous
                    ? { ambiguous: pruned.envelope.seeds.explicit.ambiguous }
                    : {}),
                  ...(pruned.envelope.seeds.explicit.missing
                    ? { missing: pruned.envelope.seeds.explicit.missing }
                    : {}),
                },
              }
            : {}),
          ...(pruned.envelope.seeds.discovered
            ? { discovered: pruned.envelope.seeds.discovered }
            : {}),
        },
      };

      const isValid =
        pruned.serialized.length <= effectiveBudget &&
        Buffer.byteLength(pruned.serialized, 'utf8') <= spillSafeMax;

      return hybridEnvelopeToStrategyResult({
        strategyId: id,
        strategyLabel: label,
        budget: effectiveBudget,
        envelope: compatEnvelope,
        serialized: pruned.serialized,
        integrityCheck: {
          valid: isValid,
          errors: isValid ? [] : ['PRUNED_BUDGET_OR_SPILL_LIMIT_EXCEEDED'],
        },
        globalDiagnosticCount: input.snapshot.diagnostics.length,
      });
    },
  };
}
