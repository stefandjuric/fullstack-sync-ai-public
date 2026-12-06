import { createHash } from 'node:crypto';
import type { SourceReadStatus, SourceSnippetProvider } from '@fssync/core';
import { redactContextPath, redactSourceLines } from './redact.js';

/**
 * Experimental F6.6f.4 opt-in complete-file context representation with fail-closed
 * source freshness guarantees and native-read coalescing.
 *
 * Addresses F6.6c empirical Finding #4 (post-MCP native re-reads: 59.4% Arm B, 51.5% Arm C):
 * agents re-read entire files natively whenever MCP returns partial fragments of small or
 * heavily-covered files without an explicit completeness guarantee.
 *
 * Package boundary invariants:
 * - Pure and filesystem-free (reads only via injected read-only `SourceSnippetProvider`).
 * - Never modifies production `assemble.ts`, `compact.ts`, or default MCP responses.
 * - Never sets `fileComplete: true` unless freshness verification passes fail-closed.
 * - Preserves redaction, untrusted-data boundaries, and spill-safe UTF-8 byte caps.
 */
export const COMPLETE_FILE_CONTEXT_VERSION = '0.1.0-experimental-complete-file' as const;
export const DEFAULT_COMPLETE_FILE_MAX_LINES = 140;
export const DEFAULT_COMPLETE_FILE_MAX_UTF8_BYTES = 6_144;
export const DEFAULT_COALESCE_COVERAGE_RATIO = 0.55;
export const DEFAULT_COALESCED_MAX_UTF8_BYTES = 9_216;
export const DEFAULT_COMPLETE_FILE_ENVELOPE_MAX_UTF8_BYTES = 36_000;

export interface FragmentSpanInput {
  /** Stable identifier of the input snippet or chunk (for deterministic ordering & provenance). */
  id: string;
  /** Project-relative POSIX file path. */
  file: string;
  /** 1-based inclusive start line. */
  startLine: number;
  /** 1-based inclusive end line. */
  endLine: number;
  /** Original fragment source text (already or to-be redacted). */
  text: string;
  /** Optional priority rank (lower is higher priority, e.g. 1..N). */
  rank?: number;
  /** Optional graph or retrieval provenance tag. */
  provenance?: string;
}

export interface CompleteFileCoalescingOptions {
  /** Small-file ceiling: files <= this line count AND <= maxCompleteFileUtf8Bytes qualify directly. Default 140. */
  maxCompleteFileLines?: number;
  /** Small-file UTF-8 byte ceiling. Default 6,144 bytes. */
  maxCompleteFileUtf8Bytes?: number;
  /** Coverage ratio ceiling: if fragments cover >= this fraction of total lines, coalesce up to maxCoalescedFileUtf8Bytes. Default 0.55. */
  coalesceCoverageRatio?: number;
  /** Hard per-file UTF-8 byte ceiling even when coverage ratio qualifies. Default 9,216 bytes. */
  maxCoalescedFileUtf8Bytes?: number;
  /** Hard spill-safe total UTF-8 byte ceiling across all emitted context blocks (strictly < 40,000 Cursor CLI spill limit). Default 36,000. */
  maxTotalUtf8Bytes?: number;
  /** Require a valid 64-hex SHA-256 entry in `snapshotFileHashes[file]` before marking `fileComplete: true`. Default true (fail-closed). */
  requireSnapshotHash?: boolean;
  /**
   * Optional extra UTF-8 bytes reserved for surrounding envelope metadata (nodes, edges, operations, diagnostics)
   * so `envelopeMetadataUtf8Bytes + blocksUtf8Bytes <= maxTotalUtf8Bytes`. Default 0.
   */
  reservedMetadataUtf8Bytes?: number;
}

export type CompleteFileFallbackReason =
  | 'provider-missing'
  | 'missing-snapshot-hash'
  | 'stale-or-hash-mismatch'
  | 'provider-rejected'
  | 'exceeds-line-cap'
  | 'exceeds-byte-cap'
  | 'below-coverage-threshold'
  | 'budget-exceeded';

export interface CompleteFileBlock {
  representation: 'complete-file';
  file: string;
  fileComplete: true;
  lineCount: number;
  span: readonly [number, number];
  /** Verified SHA-256 hex digest from the analyzed snapshot (matches on-disk file verified by provider). */
  sourceSha256: string;
  /** SHA-256 hex digest of the emitted redacted UTF-8 text block. */
  contentSha256: string;
  freshnessVerified: true;
  /** Number of input snippets/chunks coalesced into this single complete-file block. */
  coalescedFromCount: number;
  /** Fraction of total file lines originally covered by input fragments (0..1). */
  fragmentCoverageRatio: number;
  /** Reason the file qualified for complete-file coalescing. */
  qualifiedBy: 'small-file' | 'coverage-ratio';
  untrustedData: true;
  redacted: boolean;
  utf8Bytes: number;
  text: string;
}

export interface FragmentFallbackBlock {
  representation: 'fragment';
  file: string;
  fileComplete: false;
  lineCount: number;
  span: readonly [number, number];
  sourceSha256: string | null;
  contentSha256: string;
  freshnessVerified: boolean;
  coalescedFromCount: 1;
  fallbackReason: CompleteFileFallbackReason;
  providerStatus?: SourceReadStatus;
  untrustedData: true;
  redacted: boolean;
  utf8Bytes: number;
  sourceFragmentId: string;
  text: string;
}

export type ContextSourceBlock = CompleteFileBlock | FragmentFallbackBlock;

export interface CompleteFileCoalescingMetrics {
  version: typeof COMPLETE_FILE_CONTEXT_VERSION;
  filesConsidered: number;
  filesCoalescedComplete: number;
  filesKeptAsFragments: number;
  inputFragmentCount: number;
  emittedBlockCount: number;
  fragmentsEliminated: number;
  rawFragmentsUtf8Bytes: number;
  emittedBlocksUtf8Bytes: number;
  reservedMetadataUtf8Bytes: number;
  totalAccountedUtf8Bytes: number;
  maxTotalUtf8Bytes: number;
  spillSafeCompliant: boolean;
  freshnessFailures: number;
  providerRejections: number;
  budgetFallbacks: number;
  sizeCapFallbacks: number;
}

export interface CompleteFileCoalescingResult {
  version: typeof COMPLETE_FILE_CONTEXT_VERSION;
  untrustedData: true;
  blocks: readonly ContextSourceBlock[];
  metrics: CompleteFileCoalescingMetrics;
}

const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function computeUniqueCoveredLines(fragments: readonly FragmentSpanInput[], totalLines: number): number {
  const covered = new Set<number>();
  for (const frag of fragments) {
    const start = Math.max(1, Math.min(totalLines, Math.floor(frag.startLine)));
    const end = Math.max(start, Math.min(totalLines, Math.floor(frag.endLine)));
    for (let ln = start; ln <= end; ln += 1) {
      covered.add(ln);
    }
  }
  return covered.size;
}

/**
 * Coalesces retrieved fragments into optional verified complete-file blocks whenever a file
 * passes fail-closed freshness checks, size/coverage thresholds, and the spill-safe UTF-8 budget.
 *
 * Deterministic: groups files by best (lowest) input rank, then lexicographical file path,
 * and orders fallback fragments by `(startLine, endLine, id)`.
 */
export function coalesceFragmentsToCompleteFiles(params: {
  fragments: readonly FragmentSpanInput[];
  sourceProvider: SourceSnippetProvider | undefined;
  snapshotFileHashes: Readonly<Record<string, string>> | undefined;
  options?: CompleteFileCoalescingOptions;
}): CompleteFileCoalescingResult {
  const opts = params.options ?? {};
  const maxLines = opts.maxCompleteFileLines ?? DEFAULT_COMPLETE_FILE_MAX_LINES;
  const maxSmallBytes = opts.maxCompleteFileUtf8Bytes ?? DEFAULT_COMPLETE_FILE_MAX_UTF8_BYTES;
  const minCoverage = opts.coalesceCoverageRatio ?? DEFAULT_COALESCE_COVERAGE_RATIO;
  const maxCoalescedBytes = opts.maxCoalescedFileUtf8Bytes ?? DEFAULT_COALESCED_MAX_UTF8_BYTES;
  const maxTotalBytes =
    opts.maxTotalUtf8Bytes ?? DEFAULT_COMPLETE_FILE_ENVELOPE_MAX_UTF8_BYTES;
  const requireSnapshotHash = opts.requireSnapshotHash ?? true;
  const reservedMetadataBytes = Math.max(0, opts.reservedMetadataUtf8Bytes ?? 0);

  // Group fragments deterministically by file path.
  const byFile = new Map<string, FragmentSpanInput[]>();
  for (const frag of params.fragments) {
    const list = byFile.get(frag.file);
    if (list) list.push(frag);
    else byFile.set(frag.file, [frag]);
  }

  const orderedFiles = [...byFile.entries()]
    .map(([file, frags]) => {
      const sortedFrags = [...frags].sort(
        (a, b) =>
          a.startLine - b.startLine ||
          a.endLine - b.endLine ||
          a.id.localeCompare(b.id),
      );
      const bestRank = Math.min(...sortedFrags.map((f) => f.rank ?? Number.MAX_SAFE_INTEGER));
      return { file, frags: sortedFrags, bestRank };
    })
    .sort((a, b) => a.bestRank - b.bestRank || a.file.localeCompare(b.file));

  // Pre-build sanitized fragment fallback blocks for each file so baseline byte costs are exact.
  const buildFallbackBlocks = (
    file: string,
    frags: readonly FragmentSpanInput[],
    reason: CompleteFileFallbackReason,
    providerStatus: SourceReadStatus | undefined,
    verifiedSha256: string | null,
    freshnessVerified: boolean,
  ): FragmentFallbackBlock[] => {
    const safeFile = redactContextPath(file);
    return frags.map((frag) => {
      const redRes = redactSourceLines(frag.text.split(/\r?\n/));
      const safeText = redRes.lines.join('\n');
      const lineCount = Math.max(1, frag.endLine - frag.startLine + 1);
      return {
        representation: 'fragment',
        file: safeFile,
        fileComplete: false,
        lineCount,
        span: [frag.startLine, frag.endLine] as const,
        sourceSha256: verifiedSha256,
        contentSha256: sha256Hex(safeText),
        freshnessVerified,
        coalescedFromCount: 1,
        fallbackReason: reason,
        ...(providerStatus ? { providerStatus } : {}),
        untrustedData: true,
        redacted: redRes.redactedCount > 0,
        utf8Bytes: Buffer.byteLength(safeText, 'utf8'),
        sourceFragmentId: frag.id,
        text: safeText,
      };
    });
  };

  let rawFragmentsUtf8Bytes = 0;
  for (const { frags } of orderedFiles) {
    for (const frag of frags) {
      rawFragmentsUtf8Bytes += Buffer.byteLength(frag.text, 'utf8');
    }
  }

  // First pass: determine per-file eligibility and candidate complete-file block vs fragment fallback.
  interface FileDecision {
    file: string;
    frags: readonly FragmentSpanInput[];
    candidateComplete: CompleteFileBlock | null;
    fallbackBlocks: readonly FragmentFallbackBlock[];
    fallbackReason: CompleteFileFallbackReason | null;
    providerStatus?: SourceReadStatus;
    verifiedSha256: string | null;
    freshnessVerified: boolean;
  }

  let freshnessFailures = 0;
  let providerRejections = 0;
  let sizeCapFallbacks = 0;
  const decisions: FileDecision[] = [];

  for (const { file, frags } of orderedFiles) {
    const snapshotHash = params.snapshotFileHashes?.[file];
    const hasValidHash = typeof snapshotHash === 'string' && SHA256_HEX_RE.test(snapshotHash);

    if (!params.sourceProvider) {
      decisions.push({
        file,
        frags,
        candidateComplete: null,
        fallbackBlocks: buildFallbackBlocks(file, frags, 'provider-missing', undefined, null, false),
        fallbackReason: 'provider-missing',
        verifiedSha256: null,
        freshnessVerified: false,
      });
      continue;
    }

    if (requireSnapshotHash && !hasValidHash) {
      freshnessFailures += 1;
      decisions.push({
        file,
        frags,
        candidateComplete: null,
        fallbackBlocks: buildFallbackBlocks(
          file,
          frags,
          'missing-snapshot-hash',
          undefined,
          null,
          false,
        ),
        fallbackReason: 'missing-snapshot-hash',
        verifiedSha256: null,
        freshnessVerified: false,
      });
      continue;
    }

    const readRes = params.sourceProvider.readFile(file);
    if (readRes.status !== 'ok' || !readRes.lines) {
      const isStale = readRes.status === 'stale' || readRes.status === 'missing';
      if (isStale) freshnessFailures += 1;
      else providerRejections += 1;
      const reason: CompleteFileFallbackReason = isStale
        ? 'stale-or-hash-mismatch'
        : 'provider-rejected';
      decisions.push({
        file,
        frags,
        candidateComplete: null,
        fallbackBlocks: buildFallbackBlocks(file, frags, reason, readRes.status, null, false),
        fallbackReason: reason,
        providerStatus: readRes.status,
        verifiedSha256: null,
        freshnessVerified: false,
      });
      continue;
    }

    // Provider returned 'ok' (and when using ProjectSourceProvider with requireFreshHash=true,
    // verified raw disk bytes === snapshotFileHashes[file]). Apply redaction to full file lines.
    const rawLines = readRes.lines;
    const lineCount = rawLines.length;
    const redRes = redactSourceLines(rawLines);
    const fullText = redRes.lines.join('\n');
    const fullUtf8Bytes = Buffer.byteLength(fullText, 'utf8');
    const coveredLines = computeUniqueCoveredLines(frags, Math.max(1, lineCount));
    const coverageRatio = lineCount > 0 ? round4(coveredLines / lineCount) : 0;
    const verifiedHash = hasValidHash ? snapshotHash! : sha256Hex(rawLines.join('\n'));

    const qualifiesSmallFile = lineCount <= maxLines && fullUtf8Bytes <= maxSmallBytes;
    const qualifiesByCoverage =
      coverageRatio >= minCoverage && fullUtf8Bytes <= maxCoalescedBytes;

    if (!qualifiesSmallFile && !qualifiesByCoverage) {
      sizeCapFallbacks += 1;
      const reason: CompleteFileFallbackReason =
        fullUtf8Bytes > maxCoalescedBytes
          ? 'exceeds-byte-cap'
          : lineCount > maxLines && coverageRatio < minCoverage
            ? 'exceeds-line-cap'
            : fullUtf8Bytes > maxSmallBytes
              ? 'exceeds-byte-cap'
              : 'below-coverage-threshold';
      decisions.push({
        file,
        frags,
        candidateComplete: null,
        fallbackBlocks: buildFallbackBlocks(file, frags, reason, 'ok', verifiedHash, true),
        fallbackReason: reason,
        providerStatus: 'ok',
        verifiedSha256: verifiedHash,
        freshnessVerified: true,
      });
      continue;
    }

    const completeBlock: CompleteFileBlock = {
      representation: 'complete-file',
      file: redactContextPath(file),
      fileComplete: true,
      lineCount,
      span: [1, Math.max(1, lineCount)] as const,
      sourceSha256: verifiedHash,
      contentSha256: sha256Hex(fullText),
      freshnessVerified: true,
      coalescedFromCount: frags.length,
      fragmentCoverageRatio: coverageRatio,
      qualifiedBy: qualifiesSmallFile ? 'small-file' : 'coverage-ratio',
      untrustedData: true,
      redacted: redRes.redactedCount > 0,
      utf8Bytes: fullUtf8Bytes,
      text: fullText,
    };

    decisions.push({
      file,
      frags,
      candidateComplete: completeBlock,
      fallbackBlocks: buildFallbackBlocks(file, frags, 'budget-exceeded', 'ok', verifiedHash, true),
      fallbackReason: null,
      providerStatus: 'ok',
      verifiedSha256: verifiedHash,
      freshnessVerified: true,
    });
  }

  // Second pass: enforce spill-safe total UTF-8 budget.
  // Start with the baseline cost of keeping every file as its fallback fragments,
  // then greedily upgrade highest-ranked eligible files to complete-file blocks
  // while `reservedMetadataBytes + totalBlocksUtf8Bytes <= maxTotalBytes`.
  const fallbackBytesPerFile = decisions.map((d) =>
    d.fallbackBlocks.reduce((acc, b) => acc + b.utf8Bytes, 0),
  );
  let currentBlocksBytes = fallbackBytesPerFile.reduce((a, b) => a + b, 0);

  const emittedBlocks: ContextSourceBlock[] = [];
  let filesCoalescedComplete = 0;
  let filesKeptAsFragments = 0;
  let budgetFallbacks = 0;

  for (let i = 0; i < decisions.length; i += 1) {
    const d = decisions[i]!;
    const fallbackBytes = fallbackBytesPerFile[i]!;
    if (d.candidateComplete) {
      const upgradedDelta = d.candidateComplete.utf8Bytes - fallbackBytes;
      if (reservedMetadataBytes + currentBlocksBytes + upgradedDelta <= maxTotalBytes) {
        currentBlocksBytes += upgradedDelta;
        emittedBlocks.push(d.candidateComplete);
        filesCoalescedComplete += 1;
      } else {
        budgetFallbacks += 1;
        filesKeptAsFragments += 1;
        emittedBlocks.push(...d.fallbackBlocks);
      }
    } else {
      filesKeptAsFragments += 1;
      emittedBlocks.push(...d.fallbackBlocks);
    }
  }

  const emittedBlocksUtf8Bytes = emittedBlocks.reduce((acc, b) => acc + b.utf8Bytes, 0);
  const totalAccountedUtf8Bytes = reservedMetadataBytes + emittedBlocksUtf8Bytes;

  return {
    version: COMPLETE_FILE_CONTEXT_VERSION,
    untrustedData: true,
    blocks: emittedBlocks,
    metrics: {
      version: COMPLETE_FILE_CONTEXT_VERSION,
      filesConsidered: decisions.length,
      filesCoalescedComplete,
      filesKeptAsFragments,
      inputFragmentCount: params.fragments.length,
      emittedBlockCount: emittedBlocks.length,
      fragmentsEliminated: Math.max(0, params.fragments.length - emittedBlocks.length),
      rawFragmentsUtf8Bytes,
      emittedBlocksUtf8Bytes,
      reservedMetadataUtf8Bytes: reservedMetadataBytes,
      totalAccountedUtf8Bytes,
      maxTotalUtf8Bytes: maxTotalBytes,
      spillSafeCompliant: totalAccountedUtf8Bytes <= maxTotalBytes,
      freshnessFailures,
      providerRejections,
      budgetFallbacks,
      sizeCapFallbacks,
    },
  };
}
