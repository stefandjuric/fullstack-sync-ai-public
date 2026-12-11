import type { CorrelationOutcome } from './types.js';

export interface CorrelationTarget {
  readonly id: string;
  readonly file?: string;
  readonly symbolName?: string;
  readonly ruleId?: string;
  readonly contentHash?: string;
}

export interface CorrelationResult {
  readonly outcome: CorrelationOutcome;
  readonly targetId?: string;
  readonly reason: string;
}

/**
 * Exact: same file + rule/tool identity (or fingerprint) when available.
 * Inferred: same file only.
 * Ambiguous: multiple candidate files/symbols.
 * Unresolved: insufficient provenance — do not fabricate.
 */
export function correlateExternalToTargets(input: {
  file?: string;
  ruleId?: string;
  fingerprint?: string;
  targets: readonly CorrelationTarget[];
}): CorrelationResult {
  if (!input.file && !input.fingerprint && !input.ruleId) {
    return { outcome: 'unresolved', reason: 'missing-provenance' };
  }

  const fileMatches = input.file
    ? input.targets.filter((t) => t.file === input.file)
    : [];

  if (input.file && input.ruleId) {
    const exact = fileMatches.filter((t) => t.ruleId === input.ruleId);
    if (exact.length === 1) {
      return { outcome: 'exact', targetId: exact[0]!.id, reason: 'file+rule' };
    }
    if (exact.length > 1) {
      return { outcome: 'ambiguous', reason: 'multiple-file-rule-matches' };
    }
  }

  if (input.fingerprint) {
    const byHash = input.targets.filter((t) => t.contentHash === input.fingerprint);
    if (byHash.length === 1) {
      return { outcome: 'exact', targetId: byHash[0]!.id, reason: 'content-hash' };
    }
    if (byHash.length > 1) {
      return { outcome: 'ambiguous', reason: 'multiple-hash-matches' };
    }
  }

  if (fileMatches.length === 1) {
    return { outcome: 'inferred', targetId: fileMatches[0]!.id, reason: 'file-only' };
  }
  if (fileMatches.length > 1) {
    return { outcome: 'ambiguous', reason: 'multiple-file-matches' };
  }

  return { outcome: 'unresolved', reason: 'no-matching-target' };
}
