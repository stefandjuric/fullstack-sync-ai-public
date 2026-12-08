import type { OperationSeed, SymbolSeed, TaskDirection, TaskOperationContract } from '@fssync/context';
import {
  buildGraphChunkIndex,
  createProjectSourceProvider,
  extractProjectSourceChunks,
  projectGraphFingerprint,
  redactSourceText,
  type DiagnosticClassification,
  type EdgeType,
  type FssyncConfig,
  type GraphChunkIndex,
  type ImpactRelation,
  type ProjectGraphSnapshot,
  type SourceChunkIssue,
} from '@fssync/core';
import {
  assembleHybridContextWithReceipt,
  buildBm25Index,
  HYBRID_COMPACT_CONTEXT_VERSION,
  HybridContextError,
  validateHybridContextEnvelope,
  type Bm25Index,
  type HybridContextAssemblyResult,
  type HybridContextEnvelope,
  type HybridRetrievalRequest,
} from '@fssync/retrieval';
import { ToolInputError } from './paths.js';

export type { HybridContextEnvelope };

export const TASK_CONTEXT_MODES = [
  'production',
  'experimental-hybrid',
  /** F8.19 combined seed discovery + F8.20 adaptive-combined packing (opt-in; not production default). */
  'experimental-hybrid-combined',
  'experimental-adaptive-graph-first',
] as const;
export type TaskContextMode = (typeof TASK_CONTEXT_MODES)[number];

/** Modes that use the verified hybrid (graph + BM25 + RRF) assembly path. */
export const HYBRID_TASK_CONTEXT_MODES = [
  'experimental-hybrid',
  'experimental-hybrid-combined',
] as const;
export type HybridTaskContextMode = (typeof HYBRID_TASK_CONTEXT_MODES)[number];

/** Default serialized envelope budget for experimental hybrid MCP modes, in UTF-16 code units. */
export const EXPERIMENTAL_HYBRID_DEFAULT_CHARACTER_BUDGET = 16_000;

/**
 * Fixed F6.5c experimental defaults for F6.6a opt-in MCP hybrid mode.
 * Not tunable via MCP arguments in this iteration.
 */
export const EXPERIMENTAL_HYBRID_DEFAULTS = Object.freeze({
  representation: 'compact' as const,
  packingPolicy: 'rank-first' as const,
  diagnosticScopeHops: 1 as const,
  maxOneHopDiagnostics: 6,
  rrfK: 60,
  graphWeight: 0.55,
  bm25Weight: 0.45,
  enableOrphanPreservation: true,
  // Embeddings remain disabled: no embeddingWeight / embeddingCandidates.
});

/**
 * F8.22 production-candidate hybrid profile (still MCP opt-in):
 * F8.19 combined seed discovery + API anchoring and F8.20 adaptive-combined packing.
 * Equal RRF channel weights match the F8.19/F8.20 evaluation harness defaults.
 * Embeddings stay disabled — works without Ollama or a vector index.
 */
export const EXPERIMENTAL_HYBRID_COMBINED_DEFAULTS = Object.freeze({
  representation: 'compact' as const,
  packingPolicy: 'adaptive-combined' as const,
  seedDiscoveryMode: 'combined' as const,
  diagnosticScopeHops: 1 as const,
  maxOneHopDiagnostics: 6,
  rrfK: 60,
  graphWeight: 1.0,
  bm25Weight: 1.0,
  embeddingWeight: 0,
  enableOrphanPreservation: true,
});

export type HybridAssemblyProfileDefaults =
  | typeof EXPERIMENTAL_HYBRID_DEFAULTS
  | typeof EXPERIMENTAL_HYBRID_COMBINED_DEFAULTS;

export function isHybridTaskContextMode(mode: string | undefined): mode is HybridTaskContextMode {
  return (
    mode === 'experimental-hybrid' || mode === 'experimental-hybrid-combined'
  );
}

export function hybridProfileDefaultsForMode(
  mode: HybridTaskContextMode,
): HybridAssemblyProfileDefaults {
  return mode === 'experimental-hybrid-combined'
    ? EXPERIMENTAL_HYBRID_COMBINED_DEFAULTS
    : EXPERIMENTAL_HYBRID_DEFAULTS;
}

export interface ExperimentalHybridTaskRequest {
  readonly query?: string;
  readonly nodeIds?: readonly string[];
  readonly symbols?: readonly (string | SymbolSeed)[];
  readonly files?: readonly string[];
  readonly operations?: readonly (string | OperationSeed)[];
  readonly direction: TaskDirection;
  readonly maxDepth?: number;
  readonly relation?: ImpactRelation;
  readonly edgeType?: EdgeType;
  readonly classifications?: readonly DiagnosticClassification[];
  readonly characterBudget?: number;
}

export interface CachedHybridIndex {
  readonly graphChunkIndex: GraphChunkIndex;
  readonly bm25Index: Bm25Index;
  readonly sourceIssues: readonly SourceChunkIssue[];
  readonly snapshotFileHashes: Readonly<Record<string, string>>;
}

/**
 * Internal constructor-level hooks for deterministic integration testing of
 * fail-closed freshness and integrity-receipt rejection paths. Never exposed on MCP inputs.
 */
export interface HybridExecutionHooks {
  readonly createSourceProvider?: typeof createProjectSourceProvider;
  readonly transformAssemblyResult?: (
    result: HybridContextAssemblyResult,
  ) => HybridContextAssemblyResult;
  readonly onAfterHybridIndexBuild?: () => void;
  readonly onBeforeFinalFreshnessCheck?: () => void;
}

const FAIL_CLOSED_SOURCE_ISSUE_STATUSES = new Set<SourceChunkIssue['status']>([
  'stale',
  'missing',
  'rejected-path',
  'unavailable',
]);

const FAIL_CLOSED_BM25_SKIP_REASONS = new Set([
  'stale-file-hash',
  'content-hash-mismatch',
  'invalid-schema-version',
  'missing-untrusted-marker',
]);

/**
 * Builds verified `GraphChunkIndex` and `Bm25Index` instances bound to an existing
 * cached `ProjectGraphSnapshot` under strict source-provider freshness rules.
 */
export function buildVerifiedHybridIndex(params: {
  readonly projectRoot: string;
  readonly config: FssyncConfig;
  readonly snapshot: ProjectGraphSnapshot;
  readonly createSourceProvider?: typeof createProjectSourceProvider;
}): CachedHybridIndex {
  const snapshotFileHashes = params.snapshot.fileHashes ?? {};
  const providerFactory = params.createSourceProvider ?? createProjectSourceProvider;
  const sourceProvider = providerFactory({
    projectRoot: params.projectRoot,
    fileHashes: snapshotFileHashes,
    requireFreshHash: true,
  });

  const extracted = extractProjectSourceChunks({
    projectRoot: params.projectRoot,
    config: params.config,
    graphSnapshot: params.snapshot,
    sourceProvider,
  });

  const freshnessFailure = extracted.issues.find((issue) =>
    FAIL_CLOSED_SOURCE_ISSUE_STATUSES.has(issue.status),
  );
  if (freshnessFailure) {
    throw new ToolInputError(
      `Hybrid context source freshness check failed (${freshnessFailure.status}) for "${freshnessFailure.file}": ${freshnessFailure.reason}`,
    );
  }

  const graphChunkIndex = buildGraphChunkIndex(params.snapshot, extracted.chunks);
  if (graphChunkIndex.diagnostics.invalidReferences.length > 0) {
    const sample = graphChunkIndex.diagnostics.invalidReferences[0]!;
    throw new ToolInputError(
      `Hybrid context graph-chunk index integrity check failed on "${sample.chunkId}" (${sample.reason}: ${sample.targetId}).`,
    );
  }

  const bm25Index = buildBm25Index(extracted.chunks, {
    expectedFileHashes: snapshotFileHashes,
    sourceIssues: extracted.issues,
  });
  const bm25IntegrityFailure = bm25Index.diagnostics.skippedChunks.find((entry) =>
    FAIL_CLOSED_BM25_SKIP_REASONS.has(entry.reason),
  );
  if (bm25IntegrityFailure) {
    throw new ToolInputError(
      `Hybrid context BM25 index integrity check failed (${bm25IntegrityFailure.reason}) for chunk "${bm25IntegrityFailure.chunkId}".`,
    );
  }

  return {
    graphChunkIndex,
    bm25Index,
    sourceIssues: extracted.issues,
    snapshotFileHashes,
  };
}

/**
 * Revalidates project fingerprint and SHA-256 content hashes of analyzed/referenced source files
 * against the snapshot using a fresh source provider (never a cached read). Fails closed on any
 * drift during initial construction or on a cached call.
 *
 * Remaining observation window: filesystem checks prove freshness up to this verification point,
 * not after the MCP response leaves the process.
 */
export function verifyHybridInputsFresh(params: {
  readonly projectRoot: string;
  readonly configPath: string;
  readonly config: FssyncConfig;
  readonly expectedFingerprint: string;
  readonly snapshotFileHashes: Readonly<Record<string, string>>;
  readonly envelopeFiles?: readonly string[];
  readonly stage: 'post-construction' | 'pre-return';
  readonly createSourceProvider?: typeof createProjectSourceProvider;
}): void {
  const providerFactory = params.createSourceProvider ?? createProjectSourceProvider;
  const freshProvider = providerFactory({
    projectRoot: params.projectRoot,
    fileHashes: params.snapshotFileHashes,
    requireFreshHash: true,
  });

  const filesToCheck = new Set<string>(Object.keys(params.snapshotFileHashes));
  if (params.envelopeFiles) {
    for (const file of params.envelopeFiles) {
      filesToCheck.add(file);
    }
  }

  for (const file of [...filesToCheck].sort()) {
    const read = freshProvider.readFile(file);
    if (read.status !== 'ok') {
      throw new ToolInputError(
        `Hybrid context freshness verification failed (${params.stage}, ${read.status}) for "${file}": ${read.reason}`,
      );
    }
  }

  let currentFingerprint: string;
  try {
    currentFingerprint = projectGraphFingerprint(
      { projectRoot: params.projectRoot, config: params.config },
      params.configPath,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new ToolInputError(
      `Hybrid context freshness verification failed (${params.stage}): unable to revalidate project fingerprint (${message}).`,
    );
  }

  if (currentFingerprint !== params.expectedFingerprint) {
    throw new ToolInputError(
      `Hybrid context freshness verification failed (${params.stage}): project inputs changed since graph snapshot was built.`,
    );
  }
}

/**
 * Assembles and fail-closed verifies a compact experimental hybrid context envelope
 * (`0.2.0-experimental-compact`) using a fixed hybrid profile and its internal integrity receipt.
 * Never invokes embedding inference: profiles do not supply embedding candidates.
 */
export function assembleVerifiedHybridContext(params: {
  readonly snapshot: ProjectGraphSnapshot;
  readonly hybridIndex: CachedHybridIndex;
  readonly operations: readonly TaskOperationContract[];
  readonly request: ExperimentalHybridTaskRequest;
  readonly maxOutputChars: number;
  readonly hooks?: HybridExecutionHooks;
  /** Assembly defaults; defaults to legacy F6.5c experimental-hybrid profile. */
  readonly profileDefaults?: HybridAssemblyProfileDefaults;
}): HybridContextEnvelope {
  const {
    snapshot,
    hybridIndex,
    operations,
    request,
    maxOutputChars,
    hooks,
    profileDefaults = EXPERIMENTAL_HYBRID_DEFAULTS,
  } = params;

  const hasExplicitSeeds = Boolean(
    (request.nodeIds && request.nodeIds.length > 0) ||
      (request.symbols && request.symbols.length > 0) ||
      (request.files && request.files.length > 0) ||
      (request.operations && request.operations.length > 0),
  );

  const safeQuery = request.query !== undefined ? redactSourceText(request.query) : undefined;
  if (!hasExplicitSeeds && (!safeQuery || safeQuery.trim().length === 0)) {
    throw new ToolInputError(
      'Experimental hybrid mode requires at least one explicit seed (nodeIds, symbols, files, operations) or a non-empty query.',
    );
  }

  if (
    !hasExplicitSeeds &&
    ((request.relation !== undefined && request.relation !== 'semantic') ||
      request.edgeType !== undefined)
  ) {
    throw new ToolInputError(
      'Seed-free experimental hybrid mode supports only relation "semantic" without edgeType. Provide explicit seeds for custom relation or edgeType.',
    );
  }

  const effectiveBudget =
    request.characterBudget ?? Math.min(EXPERIMENTAL_HYBRID_DEFAULT_CHARACTER_BUDGET, maxOutputChars);
  if (!Number.isInteger(effectiveBudget) || effectiveBudget < 1) {
    throw new ToolInputError('characterBudget must be a positive integer.');
  }
  if (effectiveBudget > maxOutputChars) {
    throw new ToolInputError(
      `characterBudget (${effectiveBudget}) exceeds the ${maxOutputChars} output limit.`,
    );
  }

  const retrievalRequest: HybridRetrievalRequest = {
    mode: 'hybrid',
    ...(safeQuery !== undefined ? { query: safeQuery } : {}),
    ...(hasExplicitSeeds
      ? {
          graphSeeds: {
            ...(request.nodeIds && request.nodeIds.length > 0 ? { nodeIds: request.nodeIds } : {}),
            ...(request.symbols && request.symbols.length > 0 ? { symbols: request.symbols } : {}),
            ...(request.files && request.files.length > 0 ? { files: request.files } : {}),
            ...(request.operations && request.operations.length > 0
              ? { operations: request.operations }
              : {}),
            direction: request.direction,
            ...(request.maxDepth !== undefined ? { maxDepth: request.maxDepth } : {}),
            ...(request.relation !== undefined ? { relation: request.relation } : {}),
            ...(request.edgeType !== undefined ? { edgeType: request.edgeType } : {}),
          },
        }
      : {}),
  };

  let assembled: HybridContextAssemblyResult;
  try {
    assembled = assembleHybridContextWithReceipt(
      snapshot,
      hybridIndex.graphChunkIndex,
      hybridIndex.bm25Index,
      retrievalRequest,
      {
        ...profileDefaults,
        // Hard-disable embeddings for MCP hybrid profiles (F8.21 PARTIAL; F8.22).
        embeddingWeight: 0,
        characterBudget: effectiveBudget,
        maxSerializedChars: maxOutputChars,
        maxUtf8Bytes: maxOutputChars,
        operations,
        ...(request.classifications ? { classifications: request.classifications } : {}),
        ...(!hasExplicitSeeds
          ? {
              seedFreeDirection: request.direction,
              ...(request.maxDepth !== undefined ? { seedFreeMaxDepth: request.maxDepth } : {}),
            }
          : {}),
        strictIntegrity: true,
        verifyFreshness: true,
      },
    );
  } catch (error) {
    if (error instanceof HybridContextError) {
      if (error.code === 'INSUFFICIENT_BUDGET' && error.message.startsWith('maxUtf8Bytes')) {
        throw new ToolInputError(
          `Task context exceeds the ${maxOutputChars} byte output limit: ${error.message} Lower characterBudget or maxDepth.`,
        );
      }
      throw new ToolInputError(error.message);
    }
    throw error;
  }

  if (hooks?.transformAssemblyResult) {
    assembled = hooks.transformAssemblyResult(assembled);
  }

  if (!assembled || typeof assembled !== 'object' || !assembled.envelope) {
    throw new ToolInputError(
      'Hybrid context integrity verification failed: assembly produced no envelope.',
    );
  }

  if (
    assembled.envelope.version !== HYBRID_COMPACT_CONTEXT_VERSION ||
    assembled.envelope.experimental !== true ||
    assembled.envelope.chunksUntrusted !== true
  ) {
    throw new ToolInputError(
      `Hybrid context integrity verification failed: expected experimental compact envelope ${HYBRID_COMPACT_CONTEXT_VERSION} with chunksUntrusted: true.`,
    );
  }

  const validation = validateHybridContextEnvelope(assembled.envelope, {
    maxUtf8Bytes: maxOutputChars,
    snapshot,
    graphChunkIndex: hybridIndex.graphChunkIndex,
    bm25Index: hybridIndex.bm25Index,
    receipt: assembled.receipt,
  });
  if (!validation.valid) {
    throw new ToolInputError(
      `Hybrid context integrity verification failed: ${validation.errors.join('; ')}`,
    );
  }

  const text = JSON.stringify(assembled.envelope);
  if (typeof assembled.serialized !== 'string' || text !== assembled.serialized) {
    throw new ToolInputError(
      'Hybrid context integrity verification failed: serialized payload diverged from canonical envelope.',
    );
  }

  const bytes = Buffer.byteLength(text, 'utf8');
  if (text.length > effectiveBudget) {
    throw new ToolInputError(
      `Hybrid context exceeds characterBudget (${text.length} > ${effectiveBudget} UTF-16 code units).`,
    );
  }
  if (text.length > maxOutputChars || bytes > maxOutputChars) {
    throw new ToolInputError(
      `Task context exceeds the ${maxOutputChars} byte output limit (${text.length} characters, ${bytes} UTF-8 bytes). Lower characterBudget or maxDepth.`,
    );
  }

  return assembled.envelope;
}
