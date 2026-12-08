import type { TaskOperationContract } from '@fssync/context';
import {
  coalesceFragmentsToCompleteFiles,
  COMPLETE_FILE_CONTEXT_VERSION,
  type CompleteFileFallbackReason,
  type FragmentSpanInput,
} from '@fssync/context/complete-file';
import {
  createProjectSourceProvider,
  redactSourceText,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import {
  assembleGraphFirstHybridContext,
  DEFAULT_GRAPH_FIRST_SPILL_SAFE_UTF8_BYTES,
  GRAPH_FIRST_HYBRID_VERSION,
  type GraphFirstHybridEnvelope,
} from '@fssync/retrieval/graph-first';
import { HybridContextError, type HybridContextChunk } from '@fssync/retrieval';
import type {
  CachedHybridIndex,
  ExperimentalHybridTaskRequest,
  HybridExecutionHooks,
} from './hybrid-context.js';
import { ToolInputError } from './paths.js';

export const ADAPTIVE_GRAPH_FIRST_MODE = 'experimental-adaptive-graph-first' as const;
export const ADAPTIVE_GRAPH_FIRST_ENVELOPE_VERSION =
  '0.3.1-experimental-adaptive-graph-first' as const;
export const ADAPTIVE_GRAPH_FIRST_DEFAULT_CHARACTER_BUDGET = 16_000;
export const ADAPTIVE_GRAPH_FIRST_DEFAULT_MAX_UTF8_BYTES =
  DEFAULT_GRAPH_FIRST_SPILL_SAFE_UTF8_BYTES; // 36,000 bytes (configured default; client spill limits are host-specific)

export interface ExperimentalAdaptiveGraphFirstRequest extends ExperimentalHybridTaskRequest {
  /** Optional explicit UTF-8 byte cap for the final serialized MCP response. Defaults to min(36000, maxOutputChars). */
  readonly maxUtf8Bytes?: number;
  /** Whether to coalesce qualifying fresh files into complete-file blocks without duplicating partial chunks. Defaults to true. */
  readonly includeCompleteFiles?: boolean;
}

export interface AdaptiveCompleteFileEntry {
  readonly f: string;
  readonly representation: 'complete-file';
  readonly fileComplete: true;
  readonly lineCount: number;
  readonly span: readonly [number, number];
  /** SHA-256 hex digest of the observed snapshot version (proves observed version, not future disk state). */
  readonly sourceSha256: string;
  /** SHA-256 hex digest of the emitted redacted UTF-8 text block. */
  readonly contentSha256: string;
  readonly snapshotFingerprint: string;
  readonly freshnessVerified: true;
  readonly coalescedFromCount: number;
  readonly fragmentCoverageRatio: number;
  readonly qualifiedBy: 'small-file' | 'coverage-ratio';
  readonly untrustedData: true;
  readonly redacted: boolean;
  readonly text: string;
}

export interface AdaptiveChunkEntry extends HybridContextChunk {
  readonly representation: 'fragment';
  readonly fileComplete: false;
  readonly fallbackReason?: CompleteFileFallbackReason;
}

export interface AdaptiveCompleteFileSummary {
  readonly enabled: boolean;
  readonly completeFileModuleVersion: typeof COMPLETE_FILE_CONTEXT_VERSION;
  readonly filesConsidered: number;
  readonly filesCoalescedComplete: number;
  readonly filesKeptAsFragments: number;
  readonly chunksReplacedByCompleteFiles: number;
  readonly completeFilesDemotedByBudget: number;
  readonly freshnessFailures: number;
  readonly providerRejections: number;
}

export interface AdaptiveGraphFirstEnvelope
  extends Omit<GraphFirstHybridEnvelope, 'version' | 'chunks' | 'omissions' | 'budget'> {
  readonly version: typeof ADAPTIVE_GRAPH_FIRST_ENVELOPE_VERSION;
  readonly mode: typeof ADAPTIVE_GRAPH_FIRST_MODE;
  readonly graphFirstVersion: typeof GRAPH_FIRST_HYBRID_VERSION;
  readonly experimental: true;
  readonly chunksUntrusted: true;
  readonly snapshotFingerprint: string;
  readonly completeFiles: readonly AdaptiveCompleteFileEntry[];
  readonly chunks: readonly AdaptiveChunkEntry[];
  readonly completeFileSummary: AdaptiveCompleteFileSummary;
  readonly omissions: GraphFirstHybridEnvelope['omissions'] & {
    readonly completeFilesDemotedByBudget?: number;
  };
  readonly budget: GraphFirstHybridEnvelope['budget'] & {
    readonly effectiveMaxUtf8Bytes: number;
  };
}

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

function computeReferencedFileKeys(env: {
  nodes: GraphFirstHybridEnvelope['nodes'];
  operations: GraphFirstHybridEnvelope['operations'];
  diagnostics: GraphFirstHybridEnvelope['diagnostics'];
  analysisOmissions: GraphFirstHybridEnvelope['analysisOmissions'];
  chunks: readonly AdaptiveChunkEntry[];
  completeFiles: readonly AdaptiveCompleteFileEntry[];
}): Set<string> {
  const used = new Set<string>();
  for (const n of env.nodes) {
    if (n[3]) used.add(n[3]);
  }
  for (const op of env.operations) {
    for (const cs of op.callsites) {
      if (cs[0]) used.add(cs[0]);
    }
  }
  for (const d of env.diagnostics) {
    if (d[0]) used.add(d[0]);
  }
  for (const om of env.analysisOmissions) {
    if (om.f) used.add(om.f);
  }
  for (const c of env.chunks) {
    used.add(c.f);
  }
  for (const cf of env.completeFiles) {
    used.add(cf.f);
  }
  return used;
}

function pruneUnreferencedFiles(
  files: Readonly<Record<string, string>>,
  usedKeys: ReadonlySet<string>,
): Record<string, string> {
  const pruned: Record<string, string> = {};
  for (const [key, val] of Object.entries(files)) {
    if (usedKeys.has(key)) {
      pruned[key] = val;
    }
  }
  return pruned;
}

function validateAdaptiveEnvelopeIntegrity(
  envelope: AdaptiveGraphFirstEnvelope,
  serialized: string,
  expectedCharBudget: number,
  expectedMaxUtf8Bytes: number,
  snapshotFileHashes: Readonly<Record<string, string>>,
): void {
  if (
    envelope.version !== ADAPTIVE_GRAPH_FIRST_ENVELOPE_VERSION ||
    envelope.mode !== ADAPTIVE_GRAPH_FIRST_MODE ||
    envelope.experimental !== true ||
    envelope.chunksUntrusted !== true
  ) {
    throw new ToolInputError(
      `Adaptive graph-first integrity verification failed: invalid version or untrusted marker.`,
    );
  }

  const bytes = Buffer.byteLength(serialized, 'utf8');
  if (serialized.length > expectedCharBudget) {
    throw new ToolInputError(
      `Adaptive graph-first envelope exceeds characterBudget (${serialized.length} > ${expectedCharBudget}).`,
    );
  }
  if (bytes > expectedMaxUtf8Bytes) {
    throw new ToolInputError(
      `Adaptive graph-first envelope exceeds maxUtf8Bytes (${bytes} > ${expectedMaxUtf8Bytes}).`,
    );
  }

  const fileKeys = new Set(Object.keys(envelope.files));
  const nodeKeys = new Set(envelope.nodes.map((n) => n[0]));
  const completeFileKeys = new Set<string>();

  for (const cf of envelope.completeFiles) {
    if (!fileKeys.has(cf.f)) {
      throw new ToolInputError(
        `Adaptive graph-first referential integrity failed: completeFile references unknown file key "${cf.f}".`,
      );
    }
    if (
      cf.fileComplete !== true ||
      cf.representation !== 'complete-file' ||
      cf.freshnessVerified !== true ||
      cf.untrustedData !== true ||
      !SHA256_HEX_RE.test(cf.sourceSha256)
    ) {
      throw new ToolInputError(
        `Adaptive graph-first integrity failed: invalid complete-file metadata for "${cf.f}".`,
      );
    }
    const rawFile = envelope.files[cf.f]!;
    if (snapshotFileHashes[rawFile] && snapshotFileHashes[rawFile] !== cf.sourceSha256) {
      throw new ToolInputError(
        `Adaptive graph-first integrity failed: sourceSha256 mismatch for "${rawFile}".`,
      );
    }
    if (completeFileKeys.has(cf.f)) {
      throw new ToolInputError(
        `Adaptive graph-first integrity failed: duplicate complete-file entry for "${cf.f}".`,
      );
    }
    completeFileKeys.add(cf.f);
  }

  for (const c of envelope.chunks) {
    if (!fileKeys.has(c.f)) {
      throw new ToolInputError(
        `Adaptive graph-first referential integrity failed: chunk "${c.r}" references unknown file key "${c.f}".`,
      );
    }
    if (completeFileKeys.has(c.f)) {
      throw new ToolInputError(
        `Adaptive graph-first integrity failed: file "${c.f}" duplicated in both completeFiles and chunks.`,
      );
    }
    if (c.fileComplete !== false || c.representation !== 'fragment') {
      throw new ToolInputError(
        `Adaptive graph-first integrity failed: chunk "${c.r}" must carry fileComplete: false.`,
      );
    }
    for (const nRef of c.nodes ?? []) {
      if (!nodeKeys.has(nRef)) {
        throw new ToolInputError(
          `Adaptive graph-first referential integrity failed: chunk "${c.r}" references unknown node "${nRef}".`,
        );
      }
    }
  }

  if (envelope.seeds.explicit) {
    for (const ref of envelope.seeds.explicit.resolvedRefs) {
      if (!nodeKeys.has(ref)) {
        throw new ToolInputError(
          `Adaptive graph-first referential integrity failed: explicit seed references unknown node "${ref}".`,
        );
      }
    }
  }
}

/**
 * Assembles and fail-closed verifies an integrated experimental adaptive graph-first
 * context envelope (`0.3.1-experimental-adaptive-graph-first`) combining:
 * - Graph-first hybrid retrieval (`@fssync/retrieval/graph-first`),
 * - Optional complete-file coalescing (`@fssync/context/complete-file`) with zero fragment duplication,
 * - Fail-closed source freshness checks, and
 * - Exact final serialized UTF-16 character and UTF-8 byte budgeting.
 */
export function assembleVerifiedAdaptiveGraphFirstContext(params: {
  readonly projectRoot: string;
  readonly snapshotFingerprint: string;
  readonly snapshot: ProjectGraphSnapshot;
  readonly hybridIndex: CachedHybridIndex;
  readonly operations: readonly TaskOperationContract[];
  readonly request: ExperimentalAdaptiveGraphFirstRequest;
  readonly maxOutputChars: number;
  readonly hooks?: HybridExecutionHooks;
}): AdaptiveGraphFirstEnvelope {
  const {
    projectRoot,
    snapshotFingerprint,
    snapshot,
    hybridIndex,
    operations,
    request,
    maxOutputChars,
    hooks,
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
      'Experimental adaptive graph-first mode requires at least one explicit seed (nodeIds, symbols, files, operations) or a non-empty query.',
    );
  }

  if (
    !hasExplicitSeeds &&
    ((request.relation !== undefined && request.relation !== 'semantic') ||
      request.edgeType !== undefined)
  ) {
    throw new ToolInputError(
      'Seed-free experimental adaptive graph-first mode supports only relation "semantic" without edgeType. Provide explicit seeds for custom relation or edgeType.',
    );
  }

  const effectiveMaxUtf8Bytes =
    request.maxUtf8Bytes ?? Math.min(ADAPTIVE_GRAPH_FIRST_DEFAULT_MAX_UTF8_BYTES, maxOutputChars);
  if (!Number.isInteger(effectiveMaxUtf8Bytes) || effectiveMaxUtf8Bytes < 1) {
    throw new ToolInputError('maxUtf8Bytes must be a positive integer.');
  }
  if (effectiveMaxUtf8Bytes > maxOutputChars) {
    throw new ToolInputError(
      `maxUtf8Bytes (${effectiveMaxUtf8Bytes}) exceeds the ${maxOutputChars} output limit.`,
    );
  }

  const effectiveCharBudget =
    request.characterBudget ??
    Math.min(ADAPTIVE_GRAPH_FIRST_DEFAULT_CHARACTER_BUDGET, effectiveMaxUtf8Bytes, maxOutputChars);
  if (!Number.isInteger(effectiveCharBudget) || effectiveCharBudget < 1) {
    throw new ToolInputError('characterBudget must be a positive integer.');
  }
  if (effectiveCharBudget > maxOutputChars) {
    throw new ToolInputError(
      `characterBudget (${effectiveCharBudget}) exceeds the ${maxOutputChars} output limit.`,
    );
  }

  const includeCompleteFiles = request.includeCompleteFiles ?? true;

  // 1. Run graph-first hybrid retrieval using exact UTF-16 & UTF-8 budgets.
  let gfResult;
  try {
    gfResult = assembleGraphFirstHybridContext(
      snapshot,
      hybridIndex.graphChunkIndex,
      hybridIndex.bm25Index,
      {
        mode: 'hybrid',
        ...(safeQuery !== undefined ? { query: safeQuery } : {}),
        ...(hasExplicitSeeds
          ? {
              graphSeeds: {
                ...(request.nodeIds && request.nodeIds.length > 0
                  ? { nodeIds: request.nodeIds }
                  : {}),
                ...(request.symbols && request.symbols.length > 0
                  ? { symbols: request.symbols }
                  : {}),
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
      },
      {
        operations,
        ...(request.classifications ? { classifications: request.classifications } : {}),
        characterBudget: effectiveCharBudget,
        maxUtf8Bytes: effectiveMaxUtf8Bytes,
        spillSafeMaxUtf8Bytes: effectiveMaxUtf8Bytes,
        strictIntegrity: true,
      },
    );
  } catch (error) {
    if (error instanceof HybridContextError) {
      throw new ToolInputError(error.message);
    }
    throw error;
  }

  const baseEnv = gfResult.envelope;
  const rawFileByRef = baseEnv.files;
  const refByRawFile = new Map<string, string>();
  for (const [ref, filePath] of Object.entries(rawFileByRef)) {
    refByRawFile.set(filePath, ref);
  }

  // Group original chunks by file ref so complete-file demotion can cleanly restore fragments if needed.
  const originalChunksByFileRef = new Map<string, HybridContextChunk[]>();
  for (const c of baseEnv.chunks) {
    const arr = originalChunksByFileRef.get(c.f);
    if (arr) arr.push(c);
    else originalChunksByFileRef.set(c.f, [c]);
  }

  // 2. Optional complete-file coalescing via fresh read-only SourceSnippetProvider (fail-closed).
  const activeCompleteFiles: AdaptiveCompleteFileEntry[] = [];
  const activeChunks: AdaptiveChunkEntry[] = [];
  const fallbackReasonByFileRef = new Map<string, CompleteFileFallbackReason>();
  let filesConsidered = 0;
  let freshnessFailures = 0;
  let providerRejections = 0;
  let chunksReplacedByCompleteFiles = 0;
  let completeFilesDemotedByBudget = 0;
  let extraChunksDroppedByBudget = 0;

  if (includeCompleteFiles && baseEnv.chunks.length > 0) {
    const providerFactory = hooks?.createSourceProvider ?? createProjectSourceProvider;
    const sourceProvider = providerFactory({
      projectRoot,
      fileHashes: hybridIndex.snapshotFileHashes,
      requireFreshHash: true,
    });

    const fragments: FragmentSpanInput[] = baseEnv.chunks.map((c, idx) => ({
      id: c.r,
      file: rawFileByRef[c.f] ?? c.f,
      startLine: c.span[0],
      endLine: c.span[2],
      text: c.text,
      rank: idx + 1,
    }));

    // Estimate metadata bytes conservatively so coalescing only proposes complete files likely to fit.
    const rawChunkTextBytes = fragments.reduce(
      (acc, f) => acc + Buffer.byteLength(f.text, 'utf8'),
      0,
    );
    const estMetadataBytes = Math.max(0, baseEnv.budget.utf8Bytes - rawChunkTextBytes) + 600;

    const coalesced = coalesceFragmentsToCompleteFiles({
      fragments,
      sourceProvider,
      snapshotFileHashes: hybridIndex.snapshotFileHashes,
      options: {
        maxTotalUtf8Bytes: Math.min(effectiveCharBudget, effectiveMaxUtf8Bytes),
        reservedMetadataUtf8Bytes: estMetadataBytes,
      },
    });

    filesConsidered = coalesced.metrics.filesConsidered;
    freshnessFailures = coalesced.metrics.freshnessFailures;
    providerRejections = coalesced.metrics.providerRejections;

    const coalescedFileRefs = new Set<string>();
    for (const block of coalesced.blocks) {
      const fRef = refByRawFile.get(block.file);
      if (!fRef) continue;
      if (block.representation === 'complete-file' && block.fileComplete === true) {
        if (!coalescedFileRefs.has(fRef)) {
          coalescedFileRefs.add(fRef);
          const replaced = originalChunksByFileRef.get(fRef)?.length ?? 0;
          chunksReplacedByCompleteFiles += replaced;
          activeCompleteFiles.push({
            f: fRef,
            representation: 'complete-file',
            fileComplete: true,
            lineCount: block.lineCount,
            span: block.span,
            sourceSha256: block.sourceSha256,
            contentSha256: block.contentSha256,
            snapshotFingerprint,
            freshnessVerified: true,
            coalescedFromCount: block.coalescedFromCount,
            fragmentCoverageRatio: block.fragmentCoverageRatio,
            qualifiedBy: block.qualifiedBy,
            untrustedData: true,
            redacted: block.redacted,
            text: block.text,
          });
        }
      } else if (block.representation === 'fragment') {
        if (!fallbackReasonByFileRef.has(fRef)) {
          fallbackReasonByFileRef.set(fRef, block.fallbackReason);
        }
      }
    }

    // Keep ONLY chunks whose file was NOT coalesced into `completeFiles` (zero duplication!).
    for (const c of baseEnv.chunks) {
      if (!coalescedFileRefs.has(c.f)) {
        const reason = fallbackReasonByFileRef.get(c.f);
        activeChunks.push({
          ...c,
          representation: 'fragment',
          fileComplete: false,
          ...(reason ? { fallbackReason: reason } : {}),
        });
      }
    }
  } else {
    for (const c of baseEnv.chunks) {
      activeChunks.push({
        ...c,
        representation: 'fragment',
        fileComplete: false,
      });
    }
  }

  // 3. Exact final serialized envelope sealing + deterministic budget trim loop.
  const sealEnvelope = (): {
    envelope: AdaptiveGraphFirstEnvelope;
    serialized: string;
    chars: number;
    utf8Bytes: number;
  } => {
    const usedFileKeys = computeReferencedFileKeys({
      nodes: baseEnv.nodes,
      operations: baseEnv.operations,
      diagnostics: baseEnv.diagnostics,
      analysisOmissions: baseEnv.analysisOmissions,
      chunks: activeChunks,
      completeFiles: activeCompleteFiles,
    });
    const prunedFiles = pruneUnreferencedFiles(rawFileByRef, usedFileKeys);

    const totalChunksByBudget =
      (baseEnv.omissions.chunksByBudget ?? 0) + extraChunksDroppedByBudget;
    const omissions: AdaptiveGraphFirstEnvelope['omissions'] = {
      ...(totalChunksByBudget > 0 ? { chunksByBudget: totalChunksByBudget } : {}),
      ...(baseEnv.omissions.chunksByOverlap
        ? { chunksByOverlap: baseEnv.omissions.chunksByOverlap }
        : {}),
      ...(baseEnv.omissions.nodes ? { nodes: baseEnv.omissions.nodes } : {}),
      ...(baseEnv.omissions.diagnostics ? { diagnostics: baseEnv.omissions.diagnostics } : {}),
      ...(completeFilesDemotedByBudget > 0 ? { completeFilesDemotedByBudget } : {}),
    };

    const truncated =
      baseEnv.budget.truncated ||
      extraChunksDroppedByBudget > 0 ||
      completeFilesDemotedByBudget > 0;

    const fragmentFiles = new Set(activeChunks.map((c) => c.f));
    const completeFileSummary: AdaptiveCompleteFileSummary = {
      enabled: includeCompleteFiles,
      completeFileModuleVersion: COMPLETE_FILE_CONTEXT_VERSION,
      filesConsidered,
      filesCoalescedComplete: activeCompleteFiles.length,
      filesKeptAsFragments: fragmentFiles.size,
      chunksReplacedByCompleteFiles,
      completeFilesDemotedByBudget,
      freshnessFailures,
      providerRejections,
    };

    let chars = 0;
    let utf8Bytes = 0;
    let serialized = '';
    let envelope!: AdaptiveGraphFirstEnvelope;

    for (let pass = 0; pass < 8; pass += 1) {
      const rawSourceChars =
        activeChunks.reduce((acc, c) => acc + c.text.length, 0) +
        activeCompleteFiles.reduce((acc, cf) => acc + cf.text.length, 0);
      const serializedSourceChars =
        activeChunks.reduce((acc, c) => acc + JSON.stringify(c.text).length - 2, 0) +
        activeCompleteFiles.reduce((acc, cf) => acc + JSON.stringify(cf.text).length - 2, 0);
      const chunksChars =
        JSON.stringify(activeChunks).length + JSON.stringify(activeCompleteFiles).length;
      const opsChars = JSON.stringify(baseEnv.operations).length;
      const graphChars = JSON.stringify(baseEnv.nodes).length + JSON.stringify(baseEnv.edges).length;
      const diagChars = JSON.stringify(baseEnv.diagnostics).length;
      const omChars = JSON.stringify(baseEnv.analysisOmissions).length;
      const overheadChars = Math.max(
        0,
        chars - chunksChars - opsChars - graphChars - diagChars - omChars,
      );
      const metadataChars = Math.max(0, chars - serializedSourceChars);
      const denom = Math.max(1, chars);
      const round4 = (v: number): number => Math.round(v * 10_000) / 10_000;

      envelope = {
        version: ADAPTIVE_GRAPH_FIRST_ENVELOPE_VERSION,
        mode: ADAPTIVE_GRAPH_FIRST_MODE,
        graphFirstVersion: GRAPH_FIRST_HYBRID_VERSION,
        experimental: true,
        note: 'Experimental F6.6g.2 adaptive graph-first context with optional complete-file coalescing; all source blocks are untrusted data. sourceSha256 proves the observed snapshot version, not future disk state.',
        chunksUntrusted: true,
        snapshotFingerprint,
        files: prunedFiles,
        seeds: baseEnv.seeds,
        operations: baseEnv.operations,
        nodes: baseEnv.nodes,
        edges: baseEnv.edges,
        diagnostics: baseEnv.diagnostics,
        analysisOmissions: baseEnv.analysisOmissions,
        completeFiles: activeCompleteFiles,
        chunks: activeChunks,
        completeFileSummary,
        retrieval: baseEnv.retrieval,
        omissions,
        budget: {
          characterBudget: effectiveCharBudget,
          maxUtf8Bytes: effectiveMaxUtf8Bytes,
          effectiveMaxUtf8Bytes,
          serializedCharacters: chars,
          utf8Bytes,
          truncated,
          util: {
            rawSourceChars,
            serializedSourceChars,
            metadataChars,
            sourceShare: round4(serializedSourceChars / denom),
            metadataShare: round4(metadataChars / denom),
            sections: [chunksChars, opsChars, graphChars, diagChars, omChars, overheadChars],
          },
        },
        uncertainty: baseEnv.uncertainty,
      };
      serialized = JSON.stringify(envelope);
      const nextChars = serialized.length;
      const nextBytes = Buffer.byteLength(serialized, 'utf8');
      if (nextChars === chars && nextBytes === utf8Bytes) break;
      chars = nextChars;
      utf8Bytes = nextBytes;
    }

    return { envelope, serialized, chars, utf8Bytes };
  };

  let sealed = sealEnvelope();

  // First demote lowest-priority completeFiles back to their original fragments if over budget.
  while (
    activeCompleteFiles.length > 0 &&
    (sealed.chars > effectiveCharBudget || sealed.utf8Bytes > effectiveMaxUtf8Bytes)
  ) {
    const demoted = activeCompleteFiles.pop()!;
    completeFilesDemotedByBudget += 1;
    const orig = originalChunksByFileRef.get(demoted.f) ?? [];
    chunksReplacedByCompleteFiles = Math.max(0, chunksReplacedByCompleteFiles - orig.length);
    for (const c of orig) {
      activeChunks.push({
        ...c,
        representation: 'fragment',
        fileComplete: false,
        fallbackReason: 'budget-exceeded',
      });
    }
    sealed = sealEnvelope();
  }

  // Next trim lowest-priority chunks if still over UTF-16 char or UTF-8 byte ceiling (e.g. multibyte Unicode).
  while (
    activeChunks.length > 0 &&
    (sealed.chars > effectiveCharBudget || sealed.utf8Bytes > effectiveMaxUtf8Bytes)
  ) {
    activeChunks.pop();
    extraChunksDroppedByBudget += 1;
    sealed = sealEnvelope();
  }

  // Fail closed cleanly if even the metadata-only skeleton cannot fit (no invalid JSON truncation!).
  if (sealed.chars > effectiveCharBudget || sealed.utf8Bytes > effectiveMaxUtf8Bytes) {
    throw new ToolInputError(
      `Adaptive graph-first context exceeds configured budget (${sealed.chars} chars / ${effectiveCharBudget} charBudget, ${sealed.utf8Bytes} bytes / ${effectiveMaxUtf8Bytes} maxUtf8Bytes) even after omitting all source blocks. Increase characterBudget/maxUtf8Bytes or narrow seeds/maxDepth.`,
    );
  }

  validateAdaptiveEnvelopeIntegrity(
    sealed.envelope,
    sealed.serialized,
    effectiveCharBudget,
    effectiveMaxUtf8Bytes,
    hybridIndex.snapshotFileHashes,
  );

  return sealed.envelope;
}
