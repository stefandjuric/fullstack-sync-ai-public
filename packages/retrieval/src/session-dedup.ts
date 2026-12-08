import { createHash } from 'node:crypto';
import type { SourceChunkSpan } from '@fssync/core';
import {
  reconstructHybridChunkId,
  type HybridContextChunk,
  type HybridContextEnvelope,
  type HybridOmissionSummary,
} from './hybrid-context.js';

/**
 * F14-R6 experimental session-scoped evidence deduplication.
 *
 * Opt-in library / evaluation-harness layer only. Does not register MCP tools or
 * change production defaults. Unsafe history-only suppression exists for diagnostics
 * and must never be treated as an accepted feature.
 *
 * Inspiration (methodology only): CodeGraph CG-20 explore-dedup — measure duplicate
 * fraction and unique evidence; reclaim for unseen evidence rather than assuming
 * smaller responses; never silent omission.
 */

export const SESSION_DEDUP_VERSION = '1.0.0-experimental' as const;

export type SessionDedupPolicy =
  | 'off'
  | 'detect-only'
  | 'ack-pointer'
  | 'ack-realloc'
  | 'ack-reserved'
  /** Diagnostic only — suppress from server delivery history without caller ack. */
  | 'unsafe-history';

export interface SessionEvidenceIdentityParts {
  readonly projectId: string;
  readonly snapshotFingerprint: string;
  readonly file: string;
  readonly sourceFileHash: string | null;
  readonly chunkId: string;
  readonly contentHash: string;
  readonly span: SourceChunkSpan;
  readonly representation: 'full' | 'compact';
  readonly redactionPolicy: string;
}

export interface SessionDeliveredEvidence {
  readonly evidenceId: string;
  readonly parts: SessionEvidenceIdentityParts;
  readonly deliveredAt: number;
  readonly partial: boolean;
  readonly textChars: number;
  readonly status: 'returned' | 'acknowledged';
}

export interface SessionCallerReceipt {
  readonly version: typeof SESSION_DEDUP_VERSION;
  readonly sessionId: string;
  readonly projectId: string;
  readonly snapshotFingerprint: string;
  /** Evidence ids the caller asserts are still available in their context. */
  readonly acknowledgedEvidenceIds: readonly string[];
  /** Force complete source for these ids (or all when requestFullSource). */
  readonly forceFullSourceIds?: readonly string[];
  readonly requestFullSource?: boolean;
  readonly contextReset?: boolean;
  readonly issuedAt: number;
  readonly expiresAt?: number;
}

export interface SessionDedupStoreOptions {
  readonly maxEntries?: number;
  readonly defaultTtlMs?: number;
}

export interface SessionDedupApplyOptions {
  readonly policy: SessionDedupPolicy;
  readonly store: SessionEvidenceStore;
  readonly sessionId: string;
  readonly projectId: string;
  readonly snapshotFingerprint: string;
  readonly representation?: 'full' | 'compact';
  readonly redactionPolicy?: string;
  /** Snapshot fileHashes keyed by canonical relative path. */
  readonly fileHashes?: Readonly<Record<string, string>>;
  readonly nowMs?: number;
  /** Caller acknowledgement; required for safe suppression policies. */
  readonly callerReceipt?: SessionCallerReceipt | null;
  /**
   * Extra packed-ready chunks (already retrieved) available to fill reclaimed budget
   * under ack-realloc / ack-reserved. Must not invent source.
   */
  readonly overflowChunks?: readonly HybridContextChunk[];
  /** Approximate pointer stub size used when estimating freed budget. */
  readonly pointerChars?: number;
}

export interface SessionDedupPointer {
  readonly evidenceId: string;
  readonly chunkId: string;
  readonly file: string;
  readonly span: readonly [number, number, number, number];
  readonly contentHash: string;
  readonly reason: string;
}

export interface SessionDedupReport {
  readonly version: typeof SESSION_DEDUP_VERSION;
  readonly policy: SessionDedupPolicy;
  readonly sessionId: string;
  readonly projectId: string;
  readonly snapshotFingerprint: string;
  readonly detectedDuplicates: number;
  readonly suppressedFullSource: number;
  readonly pointerChars: number;
  readonly freedSourceChars: number;
  readonly reallocAdded: number;
  readonly reallocAddedChars: number;
  readonly incorrectSuppressionBlocked: number;
  readonly receiptAccepted: boolean;
  readonly receiptRejectReason: string | null;
  readonly crossSessionLeakAttempts: number;
  readonly pointers: readonly SessionDedupPointer[];
  readonly deliveredEvidenceIds: readonly string[];
  readonly storeSize: number;
}

export interface SessionDedupApplyResult {
  readonly envelope: HybridContextEnvelope;
  readonly report: SessionDedupReport;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function buildSessionEvidenceId(parts: SessionEvidenceIdentityParts): string {
  const span = `${parts.span.startLine}:${parts.span.startColumn}-${parts.span.endLine}:${parts.span.endColumn}`;
  const material = [
    parts.projectId,
    parts.snapshotFingerprint,
    parts.file,
    parts.sourceFileHash ?? '',
    parts.chunkId,
    parts.contentHash,
    span,
    parts.representation,
    parts.redactionPolicy,
  ].join('\0');
  return `sev:${sha256Hex(material)}`;
}

export function spanFromTuple(
  span: readonly [number, number, number, number],
): SourceChunkSpan {
  return {
    startLine: span[0],
    startColumn: span[1],
    endLine: span[2],
    endColumn: span[3],
  };
}

function defaultPointerText(pointer: SessionDedupPointer): string {
  return [
    '[session-dedup:previously-delivered]',
    `evidenceId=${pointer.evidenceId}`,
    `chunkId=${pointer.chunkId}`,
    `file=${pointer.file}`,
    `span=${pointer.span.join(':')}`,
    `contentHash=${pointer.contentHash}`,
    'requestFullSource=true to recover',
  ].join(' ');
}

function isSafeSuppressPolicy(policy: SessionDedupPolicy): boolean {
  return policy === 'ack-pointer' || policy === 'ack-realloc' || policy === 'ack-reserved';
}

function allowsRealloc(policy: SessionDedupPolicy): boolean {
  return policy === 'ack-realloc' || policy === 'ack-reserved';
}

export class SessionEvidenceStore {
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly bySession = new Map<string, Map<string, SessionDeliveredEvidence>>();

  constructor(options?: SessionDedupStoreOptions) {
    this.maxEntries = Math.max(1, options?.maxEntries ?? 2_048);
    this.defaultTtlMs = Math.max(1_000, options?.defaultTtlMs ?? 60 * 60 * 1000);
  }

  private sessionKey(sessionId: string, projectId: string): string {
    return `${sessionId}\0${projectId}`;
  }

  clearSession(sessionId: string, projectId: string): void {
    this.bySession.delete(this.sessionKey(sessionId, projectId));
  }

  size(sessionId?: string, projectId?: string): number {
    if (sessionId && projectId) {
      return this.bySession.get(this.sessionKey(sessionId, projectId))?.size ?? 0;
    }
    let total = 0;
    for (const map of this.bySession.values()) total += map.size;
    return total;
  }

  get(
    sessionId: string,
    projectId: string,
    evidenceId: string,
  ): SessionDeliveredEvidence | undefined {
    return this.bySession.get(this.sessionKey(sessionId, projectId))?.get(evidenceId);
  }

  remember(
    sessionId: string,
    projectId: string,
    entry: SessionDeliveredEvidence,
    nowMs: number = Date.now(),
  ): void {
    const key = this.sessionKey(sessionId, projectId);
    let map = this.bySession.get(key);
    if (!map) {
      map = new Map();
      this.bySession.set(key, map);
    }
    map.set(entry.evidenceId, entry);
    this.evictIfNeeded(map, nowMs);
  }

  acknowledge(
    sessionId: string,
    projectId: string,
    evidenceIds: readonly string[],
    nowMs: number = Date.now(),
  ): number {
    const map = this.bySession.get(this.sessionKey(sessionId, projectId));
    if (!map) return 0;
    let n = 0;
    for (const id of evidenceIds) {
      const prev = map.get(id);
      if (!prev) continue;
      map.set(id, { ...prev, status: 'acknowledged', deliveredAt: nowMs });
      n += 1;
    }
    return n;
  }

  private evictIfNeeded(map: Map<string, SessionDeliveredEvidence>, nowMs: number): void {
    // Drop expired first (deliveredAt + defaultTtl).
    for (const [id, entry] of map) {
      if (nowMs - entry.deliveredAt > this.defaultTtlMs) map.delete(id);
    }
    while (map.size > this.maxEntries) {
      // Deterministic eviction: oldest deliveredAt, then evidenceId.
      let victim: string | null = null;
      let victimAt = Number.POSITIVE_INFINITY;
      for (const [id, entry] of map) {
        if (
          entry.deliveredAt < victimAt ||
          (entry.deliveredAt === victimAt && (victim === null || id.localeCompare(victim) < 0))
        ) {
          victim = id;
          victimAt = entry.deliveredAt;
        }
      }
      if (!victim) break;
      map.delete(victim);
    }
  }
}

export function validateCallerReceipt(
  receipt: SessionCallerReceipt | null | undefined,
  expected: {
    sessionId: string;
    projectId: string;
    snapshotFingerprint: string;
    nowMs: number;
  },
): { ok: boolean; reason: string | null } {
  if (!receipt) return { ok: false, reason: 'missing-receipt' };
  if (receipt.version !== SESSION_DEDUP_VERSION) {
    return { ok: false, reason: 'unsupported-receipt-version' };
  }
  if (receipt.sessionId !== expected.sessionId) {
    return { ok: false, reason: 'session-mismatch' };
  }
  if (receipt.projectId !== expected.projectId) {
    return { ok: false, reason: 'project-mismatch' };
  }
  if (receipt.snapshotFingerprint !== expected.snapshotFingerprint) {
    return { ok: false, reason: 'snapshot-mismatch' };
  }
  if (receipt.expiresAt !== undefined && receipt.expiresAt < expected.nowMs) {
    return { ok: false, reason: 'expired-receipt' };
  }
  if (!Array.isArray(receipt.acknowledgedEvidenceIds)) {
    return { ok: false, reason: 'invalid-ack-list' };
  }
  return { ok: true, reason: null };
}

function chunkIdentityParts(
  envelope: HybridContextEnvelope,
  chunk: HybridContextChunk,
  opts: {
    projectId: string;
    snapshotFingerprint: string;
    representation: 'full' | 'compact';
    redactionPolicy: string;
    fileHashes?: Readonly<Record<string, string>>;
  },
): SessionEvidenceIdentityParts {
  const file = envelope.files[chunk.f] ?? chunk.f;
  const chunkId = reconstructHybridChunkId(envelope, chunk);
  const contentHash = chunk.hash ?? sha256Hex(chunk.text);
  const sourceFileHash = opts.fileHashes?.[file] ?? null;
  return {
    projectId: opts.projectId,
    snapshotFingerprint: opts.snapshotFingerprint,
    file,
    sourceFileHash,
    chunkId,
    contentHash,
    span: spanFromTuple(chunk.span),
    representation: opts.representation,
    redactionPolicy: opts.redactionPolicy,
  };
}

/**
 * Apply experimental session deduplication to an already-assembled hybrid envelope.
 * Stateless when policy is `off` or store/receipt conditions fail closed to full source.
 */
export function applySessionDeduplication(
  envelope: HybridContextEnvelope,
  options: SessionDedupApplyOptions,
): SessionDedupApplyResult {
  const policy = options.policy;
  const nowMs = options.nowMs ?? Date.now();
  const representation = options.representation ?? 'full';
  const redactionPolicy = options.redactionPolicy ?? 'default';
  const pointerBudgetHint = options.pointerChars ?? 180;

  const emptyReport = (
    extras?: Partial<SessionDedupReport>,
  ): SessionDedupReport => ({
    version: SESSION_DEDUP_VERSION,
    policy,
    sessionId: options.sessionId,
    projectId: options.projectId,
    snapshotFingerprint: options.snapshotFingerprint,
    detectedDuplicates: 0,
    suppressedFullSource: 0,
    pointerChars: 0,
    freedSourceChars: 0,
    reallocAdded: 0,
    reallocAddedChars: 0,
    incorrectSuppressionBlocked: 0,
    receiptAccepted: false,
    receiptRejectReason: policy === 'off' ? null : 'not-applicable',
    crossSessionLeakAttempts: 0,
    pointers: [],
    deliveredEvidenceIds: [],
    storeSize: options.store.size(options.sessionId, options.projectId),
    ...extras,
  });

  if (policy === 'off') {
    return { envelope, report: emptyReport({ receiptRejectReason: null }) };
  }

  if (options.callerReceipt?.contextReset) {
    options.store.clearSession(options.sessionId, options.projectId);
  }

  let receiptAccepted = false;
  let receiptRejectReason: string | null = null;
  let crossSessionLeakAttempts = 0;

  if (options.callerReceipt) {
    if (
      options.callerReceipt.sessionId !== options.sessionId ||
      options.callerReceipt.projectId !== options.projectId
    ) {
      crossSessionLeakAttempts += 1;
    }
  }

  const receiptCheck = validateCallerReceipt(options.callerReceipt, {
    sessionId: options.sessionId,
    projectId: options.projectId,
    snapshotFingerprint: options.snapshotFingerprint,
    nowMs,
  });
  receiptAccepted = receiptCheck.ok;
  receiptRejectReason = receiptCheck.reason;

  if (receiptAccepted && options.callerReceipt) {
    options.store.acknowledge(
      options.sessionId,
      options.projectId,
      options.callerReceipt.acknowledgedEvidenceIds,
      nowMs,
    );
  }

  const forceAll = Boolean(options.callerReceipt?.requestFullSource);
  const forceIds = new Set(options.callerReceipt?.forceFullSourceIds ?? []);

  const pointers: SessionDedupPointer[] = [];
  const deliveredEvidenceIds: string[] = [];
  let detectedDuplicates = 0;
  let suppressedFullSource = 0;
  let pointerChars = 0;
  let freedSourceChars = 0;
  let incorrectSuppressionBlocked = 0;

  const nextChunks: HybridContextChunk[] = [];

  for (const chunk of envelope.chunks) {
    const parts = chunkIdentityParts(envelope, chunk, {
      projectId: options.projectId,
      snapshotFingerprint: options.snapshotFingerprint,
      representation,
      redactionPolicy,
      fileHashes: options.fileHashes,
    });
    const evidenceId = buildSessionEvidenceId(parts);
    const prior = options.store.get(options.sessionId, options.projectId, evidenceId);
    const isDuplicate = Boolean(prior);
    if (isDuplicate) detectedDuplicates += 1;

    const forceFull = forceAll || forceIds.has(evidenceId);
    const ackOk =
      receiptAccepted &&
      prior?.status === 'acknowledged' &&
      prior.parts.snapshotFingerprint === options.snapshotFingerprint &&
      prior.parts.contentHash === parts.contentHash &&
      prior.parts.file === parts.file &&
      !prior.partial;

    let suppress = false;
    if (!forceFull && isDuplicate) {
      if (policy === 'detect-only') {
        suppress = false;
      } else if (policy === 'unsafe-history') {
        suppress = true;
      } else if (isSafeSuppressPolicy(policy)) {
        if (ackOk) suppress = true;
        else {
          incorrectSuppressionBlocked += 1;
          suppress = false;
        }
      }
    }

    if (suppress) {
      const pointer: SessionDedupPointer = {
        evidenceId,
        chunkId: parts.chunkId,
        file: parts.file,
        span: chunk.span,
        contentHash: parts.contentHash,
        reason:
          policy === 'unsafe-history'
            ? 'unsafe-history-suppression'
            : 'acknowledged-previously-delivered',
      };
      const stub = defaultPointerText(pointer);
      const freed = Math.max(0, chunk.text.length - stub.length);
      freedSourceChars += freed;
      pointerChars += stub.length;
      suppressedFullSource += 1;
      pointers.push(pointer);
      const stubHash = sha256Hex(stub);
      nextChunks.push({
        ...chunk,
        text: stub,
        hash: stubHash,
        st: chunk.st ?? 'complete',
      });
      deliveredEvidenceIds.push(evidenceId);
      options.store.remember(
        options.sessionId,
        options.projectId,
        {
          evidenceId,
          parts,
          deliveredAt: nowMs,
          partial: true,
          textChars: stub.length,
          status: ackOk ? 'acknowledged' : 'returned',
        },
        nowMs,
      );
      continue;
    }

    nextChunks.push(chunk);
    deliveredEvidenceIds.push(evidenceId);
    options.store.remember(
      options.sessionId,
      options.projectId,
      {
        evidenceId,
        parts,
        deliveredAt: nowMs,
        partial: chunk.st === 'truncated-oversized' || chunk.st === 'decomposed-header',
        textChars: chunk.text.length,
        status: ackOk ? 'acknowledged' : 'returned',
      },
      nowMs,
    );
  }

  let reallocAdded = 0;
  let reallocAddedChars = 0;
  if (allowsRealloc(policy) && freedSourceChars > pointerBudgetHint) {
    let remaining = freedSourceChars;
    const seen = new Set(deliveredEvidenceIds);
    for (const overflow of options.overflowChunks ?? []) {
      if (remaining <= 0) break;
      const parts = chunkIdentityParts(envelope, overflow, {
        projectId: options.projectId,
        snapshotFingerprint: options.snapshotFingerprint,
        representation,
        redactionPolicy,
        fileHashes: options.fileHashes,
      });
      const evidenceId = buildSessionEvidenceId(parts);
      if (seen.has(evidenceId)) continue;
      if (options.store.get(options.sessionId, options.projectId, evidenceId)?.status === 'acknowledged') {
        continue;
      }
      const cost = overflow.text.length + 64;
      if (cost > remaining) continue;
      nextChunks.push(overflow);
      remaining -= cost;
      reallocAdded += 1;
      reallocAddedChars += overflow.text.length;
      seen.add(evidenceId);
      deliveredEvidenceIds.push(evidenceId);
      options.store.remember(
        options.sessionId,
        options.projectId,
        {
          evidenceId,
          parts,
          deliveredAt: nowMs,
          partial: false,
          textChars: overflow.text.length,
          status: 'returned',
        },
        nowMs,
      );
    }
  }

  const omissionExtra: HybridOmissionSummary = {
    ...envelope.omissions,
    ...(suppressedFullSource > 0 || pointers.length > 0
      ? {
          omittedEvidencePointers: [
            ...(envelope.omissions.omittedEvidencePointers ?? []),
            ...pointers.map(
              (p) =>
                `session-dedup:${p.evidenceId}:${p.file}:${p.span[0]}-${p.span[2]}:${p.reason}`,
            ),
          ],
        }
      : {}),
  };

  // Recompute serialized size after transform (approximate: JSON.stringify envelope).
  const nextEnvelopeBase: HybridContextEnvelope = {
    ...envelope,
    chunks: nextChunks,
    omissions: omissionExtra,
    uncertainty: Array.from(
      new Set([
        ...envelope.uncertainty,
        ...(suppressedFullSource > 0 ? ['experimental-session-dedup'] : []),
        ...(policy === 'unsafe-history' && suppressedFullSource > 0
          ? ['unsafe-session-history-suppression']
          : []),
      ]),
    ).sort((a, b) => a.localeCompare(b)),
  };

  const serialized = JSON.stringify(nextEnvelopeBase);
  const nextEnvelope: HybridContextEnvelope = {
    ...nextEnvelopeBase,
    budget: {
      ...nextEnvelopeBase.budget,
      serializedCharacters: serialized.length,
      utf8Bytes: Buffer.byteLength(serialized, 'utf8'),
    },
  };

  return {
    envelope: nextEnvelope,
    report: {
      version: SESSION_DEDUP_VERSION,
      policy,
      sessionId: options.sessionId,
      projectId: options.projectId,
      snapshotFingerprint: options.snapshotFingerprint,
      detectedDuplicates,
      suppressedFullSource,
      pointerChars,
      freedSourceChars,
      reallocAdded,
      reallocAddedChars,
      incorrectSuppressionBlocked,
      receiptAccepted,
      receiptRejectReason,
      crossSessionLeakAttempts,
      pointers,
      deliveredEvidenceIds,
      storeSize: options.store.size(options.sessionId, options.projectId),
    },
  };
}

/** Cross-call duplicate estimator over a sequence of delivered chunk texts keyed by file+span. */
export function estimateCrossCallDuplicateSource(
  calls: readonly {
    chunks: readonly {
      file: string;
      span: SourceChunkSpan;
      text: string;
    }[];
  }[],
): {
  totalSourceChars: number;
  uniqueSourceChars: number;
  duplicateSourceChars: number;
  duplicateFraction: number;
} {
  const seenLines = new Map<string, Set<number>>();
  let totalSourceChars = 0;
  let duplicateSourceChars = 0;
  let uniqueSourceChars = 0;

  for (const call of calls) {
    for (const chunk of call.chunks) {
      // Skip pointer stubs in uniqueness accounting when tagged.
      const isPointer = chunk.text.startsWith('[session-dedup:previously-delivered]');
      if (isPointer) continue;
      totalSourceChars += chunk.text.length;
      let set = seenLines.get(chunk.file);
      if (!set) {
        set = new Set();
        seenLines.set(chunk.file, set);
      }
      let dupLines = 0;
      let newLines = 0;
      for (let line = chunk.span.startLine; line <= chunk.span.endLine; line += 1) {
        if (set.has(line)) dupLines += 1;
        else {
          set.add(line);
          newLines += 1;
        }
      }
      const lines = Math.max(1, chunk.span.endLine - chunk.span.startLine + 1);
      const perLine = chunk.text.length / lines;
      duplicateSourceChars += dupLines * perLine;
      uniqueSourceChars += newLines * perLine;
    }
  }

  const denom = uniqueSourceChars + duplicateSourceChars;
  return {
    totalSourceChars,
    uniqueSourceChars,
    duplicateSourceChars,
    duplicateFraction: denom > 0 ? duplicateSourceChars / denom : 0,
  };
}

export function issueCallerReceipt(input: {
  sessionId: string;
  projectId: string;
  snapshotFingerprint: string;
  acknowledgedEvidenceIds: readonly string[];
  nowMs?: number;
  ttlMs?: number;
  requestFullSource?: boolean;
  contextReset?: boolean;
  forceFullSourceIds?: readonly string[];
}): SessionCallerReceipt {
  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = input.ttlMs ?? 60 * 60 * 1000;
  return {
    version: SESSION_DEDUP_VERSION,
    sessionId: input.sessionId,
    projectId: input.projectId,
    snapshotFingerprint: input.snapshotFingerprint,
    acknowledgedEvidenceIds: [...input.acknowledgedEvidenceIds].sort((a, b) =>
      a.localeCompare(b),
    ),
    issuedAt: nowMs,
    expiresAt: nowMs + ttlMs,
    ...(input.requestFullSource ? { requestFullSource: true } : {}),
    ...(input.contextReset ? { contextReset: true } : {}),
    ...(input.forceFullSourceIds
      ? { forceFullSourceIds: [...input.forceFullSourceIds] }
      : {}),
  };
}
