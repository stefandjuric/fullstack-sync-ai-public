import { conditionFingerprint } from '../identity.js';
import type { BusinessRuleRecord, EvidenceReference } from '../types.js';
import { compareRuleConditions } from './compare-conditions.js';

export type RuleMatchKind =
  | 'exact-id'
  | 'symbol-condition'
  | 'evidence-hash'
  | 'ambiguous'
  | 'unmatched';

export interface RuleMatch {
  readonly previousId: string;
  readonly currentId: string | null;
  readonly kind: RuleMatchKind;
  readonly note: string;
}

/**
 * Match previous and current observations without silently merging unrelated rules.
 * Prefer exact logical id, then evidence content hash + category, then symbol+condition.
 */
export function matchBusinessRules(
  previous: readonly BusinessRuleRecord[],
  current: readonly BusinessRuleRecord[],
  previousEvidence: readonly EvidenceReference[],
  currentEvidence: readonly EvidenceReference[],
): {
  readonly matches: RuleMatch[];
  readonly addedCurrentIds: readonly string[];
  readonly removedPreviousIds: readonly string[];
  readonly ambiguousPairs: readonly RuleMatch[];
} {
  const prevEv = new Map(previousEvidence.map((e) => [e.id, e]));
  const curEv = new Map(currentEvidence.map((e) => [e.id, e]));
  const unmatchedCurrent = new Set(current.map((r) => r.id));
  const matches: RuleMatch[] = [];
  const ambiguousPairs: RuleMatch[] = [];
  const removed: string[] = [];

  const currentById = new Map(current.map((r) => [r.id, r]));

  for (const prev of previous) {
    // 1. Exact logical identity
    const exact = currentById.get(prev.id);
    if (exact) {
      matches.push({
        previousId: prev.id,
        currentId: exact.id,
        kind: 'exact-id',
        note: 'Exact logical rule id match.',
      });
      unmatchedCurrent.delete(exact.id);
      continue;
    }

    // 2. Evidence content-hash + category
    const prevHashes = evidenceHashes(prev, prevEv);
    const hashCandidates = current.filter((c) => {
      if (!unmatchedCurrent.has(c.id)) return false;
      if (c.category !== prev.category) return false;
      const curHashes = evidenceHashes(c, curEv);
      return prevHashes.some((h) => curHashes.includes(h));
    });
    if (hashCandidates.length === 1) {
      const c = hashCandidates[0]!;
      matches.push({
        previousId: prev.id,
        currentId: c.id,
        kind: 'evidence-hash',
        note: 'Matched by category + shared evidence content hash (line shift tolerant).',
      });
      unmatchedCurrent.delete(c.id);
      continue;
    }
    if (hashCandidates.length > 1) {
      for (const c of hashCandidates) {
        ambiguousPairs.push({
          previousId: prev.id,
          currentId: c.id,
          kind: 'ambiguous',
          note: 'Multiple current rules share evidence hashes; not auto-merged.',
        });
      }
      removed.push(prev.id);
      continue;
    }

    // 3. Symbol + condition fingerprint
    const prevSymbols = evidenceSymbols(prev, prevEv);
    const prevFp = fingerprintOf(prev);
    const symbolCandidates = current.filter((c) => {
      if (!unmatchedCurrent.has(c.id)) return false;
      if (c.category !== prev.category) return false;
      const symbols = evidenceSymbols(c, curEv);
      const overlap = symbols.some((s) => prevSymbols.includes(s));
      if (!overlap) return false;
      return fingerprintOf(c) === prevFp || compareRuleConditions(prev, c).result === 'equivalent';
    });
    if (symbolCandidates.length === 1) {
      const c = symbolCandidates[0]!;
      matches.push({
        previousId: prev.id,
        currentId: c.id,
        kind: 'symbol-condition',
        note: 'Matched by owner symbol + equivalent/same condition fingerprint.',
      });
      unmatchedCurrent.delete(c.id);
      continue;
    }
    if (symbolCandidates.length > 1) {
      for (const c of symbolCandidates) {
        ambiguousPairs.push({
          previousId: prev.id,
          currentId: c.id,
          kind: 'ambiguous',
          note: 'Ambiguous symbol/condition candidates; uncertainty preserved.',
        });
      }
    }

    removed.push(prev.id);
  }

  return {
    matches,
    addedCurrentIds: [...unmatchedCurrent].sort((a, b) => a.localeCompare(b)),
    removedPreviousIds: removed.sort((a, b) => a.localeCompare(b)),
    ambiguousPairs,
  };
}

function evidenceHashes(
  rule: BusinessRuleRecord,
  byId: ReadonlyMap<string, EvidenceReference>,
): string[] {
  return rule.evidenceIds
    .map((id) => byId.get(id)?.contentHash)
    .filter((h): h is string => Boolean(h));
}

function evidenceSymbols(
  rule: BusinessRuleRecord,
  byId: ReadonlyMap<string, EvidenceReference>,
): string[] {
  return rule.evidenceIds
    .map((id) => byId.get(id)?.symbolName)
    .filter((s): s is string => Boolean(s))
    .map((s) => s.toLowerCase());
}

function fingerprintOf(rule: BusinessRuleRecord): string {
  if (!rule.condition) return conditionFingerprint({ description: rule.description });
  if (rule.condition.kind === 'opaque') {
    return conditionFingerprint({ opaqueEvidenceIds: rule.condition.evidenceIds });
  }
  return conditionFingerprint({ structured: rule.condition });
}
