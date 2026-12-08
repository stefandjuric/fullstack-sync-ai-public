import type { FusedHybridCandidate } from './rrf.js';
import {
  classifyQueryIntent,
  type QueryIntentCategory,
  type QueryIntentClassification,
} from './query-intent.js';

/**
 * Experimental adaptive ranking helpers inspired by Semble concepts
 * (query-adaptive channel mix, symbol definition boost, file coherence, saturation)
 * but implemented against FullStack Sync AI's existing RRF + SourceChunk contracts.
 *
 * Opt-in only. Fixed equal RRF weights remain the frozen production control.
 * No embeddings. Ranking contributions are explainable diagnostics, not probabilities.
 */

export const ADAPTIVE_RANKING_VERSION = '1.0.0-experimental' as const;

export type ExperimentalRankingMode =
  | 'off'
  | 'adaptive-weights'
  | 'symbol-aware'
  | 'file-coherence'
  | 'combined';

export interface AdaptiveChannelWeights {
  readonly graphWeight: number;
  readonly bm25Weight: number;
  /** Always 0 in F14-R3 — embeddings remain disabled. */
  readonly embeddingWeight: 0;
  readonly reason: string;
}

export interface RankingContribution {
  readonly chunkId: string;
  readonly baseFusedScore: number;
  readonly adjustedScore: number;
  readonly reasons: readonly string[];
}

export interface AdaptiveRankingReport {
  readonly version: typeof ADAPTIVE_RANKING_VERSION;
  readonly mode: ExperimentalRankingMode;
  readonly intent: QueryIntentClassification;
  readonly channelWeights: AdaptiveChannelWeights;
  readonly applied: {
    readonly adaptiveWeights: boolean;
    readonly symbolBoost: boolean;
    readonly fileCoherence: boolean;
    readonly fileSaturation: boolean;
  };
  readonly contributions: readonly RankingContribution[];
}

export interface AdaptiveRerankOptions {
  readonly mode?: ExperimentalRankingMode;
  /** Max candidates after rerank (default: keep all). */
  readonly limit?: number;
  /** File saturation threshold before decay (default 1 extra chunk allowed at full strength). */
  readonly fileSaturationThreshold?: number;
  /** Multiplicative decay per excess same-file chunk (default 0.35). */
  readonly fileSaturationDecay?: number;
  /** Fraction of max score used as coherence boost unit (default 0.25). */
  readonly fileCoherenceFrac?: number;
  /** Exact symbol definition boost multiplier relative to max score (default 2.5). */
  readonly definitionBoostMult?: number;
  /** Embedded-identifier boost scale vs definition (default 0.5). */
  readonly embeddedBoostScale?: number;
}

const DEFINITION_KINDS = new Set([
  'function',
  'component',
  'hook',
  'validation-schema',
  'csharp-type',
  'csharp-method',
  'csharp-endpoint',
  'handler',
]);

/**
 * Resolve query-dependent RRF channel weights. Embeddings stay at 0.
 */
export function resolveAdaptiveChannelWeights(
  intent: QueryIntentClassification,
): AdaptiveChannelWeights {
  switch (intent.primary) {
    case 'exact-symbol':
    case 'qualified-symbol':
      return {
        graphWeight: 0.7,
        bm25Weight: 1.4,
        embeddingWeight: 0,
        reason: `${intent.primary}: lean BM25 for identifier match`,
      };
    case 'api-contract':
      return {
        graphWeight: 1.2,
        bm25Weight: 1.1,
        embeddingWeight: 0,
        reason: 'api-contract: graph associations + lexical operation/path',
      };
    case 'dependency-impact':
      return {
        graphWeight: 1.5,
        bm25Weight: 0.7,
        embeddingWeight: 0,
        reason: 'dependency-impact: prefer graph channel',
      };
    case 'cross-layer-flow':
      return {
        graphWeight: 1.25,
        bm25Weight: 1.0,
        embeddingWeight: 0,
        reason: 'cross-layer-flow: graph-leaning balanced mix',
      };
    case 'test-specific':
      return {
        graphWeight: 0.9,
        bm25Weight: 1.2,
        embeddingWeight: 0,
        reason: 'test-specific: lexical lean; no unconditional test penalty',
      };
    case 'similar-implementation':
    case 'natural-language-feature':
      return {
        graphWeight: 1.0,
        bm25Weight: 1.15,
        embeddingWeight: 0,
        reason: `${intent.primary}: slight BM25 lean for NL discovery`,
      };
    case 'general-ambiguous':
    default:
      return {
        graphWeight: 1.0,
        bm25Weight: 1.0,
        embeddingWeight: 0,
        reason: 'general-ambiguous: frozen equal weights',
      };
  }
}

function modeFlags(mode: ExperimentalRankingMode): {
  adaptiveWeights: boolean;
  symbolBoost: boolean;
  fileCoherence: boolean;
  fileSaturation: boolean;
} {
  switch (mode) {
    case 'adaptive-weights':
      return {
        adaptiveWeights: true,
        symbolBoost: false,
        fileCoherence: false,
        fileSaturation: false,
      };
    case 'symbol-aware':
      return {
        adaptiveWeights: false,
        symbolBoost: true,
        fileCoherence: false,
        fileSaturation: false,
      };
    case 'file-coherence':
      return {
        adaptiveWeights: false,
        symbolBoost: false,
        fileCoherence: true,
        fileSaturation: true,
      };
    case 'combined':
      return {
        adaptiveWeights: true,
        symbolBoost: true,
        fileCoherence: true,
        fileSaturation: true,
      };
    case 'off':
    default:
      return {
        adaptiveWeights: false,
        symbolBoost: false,
        fileCoherence: false,
        fileSaturation: false,
      };
  }
}

function symbolMatchTier(
  candidate: FusedHybridCandidate,
  intent: QueryIntentClassification,
): { tier: 'exact-unique' | 'exact-ambiguous' | 'embedded' | 'reference' | 'none'; reason: string } {
  const names = intent.identifiers;
  if (names.length === 0 || !candidate.symbolName) {
    return { tier: 'none', reason: 'no-identifier-or-symbol' };
  }

  const sym = candidate.symbolName;
  const symLower = sym.toLowerCase();
  const enclosing = candidate.enclosingSymbol?.toLowerCase() ?? null;

  for (const id of names) {
    const simple = id.simpleName;
    const simpleLower = simple.toLowerCase();
    const rawLower = id.raw.toLowerCase();

    if (id.qualified && (sym === id.raw || symLower === rawLower)) {
      return {
        tier: 'exact-unique',
        reason: `qualified-symbol-match:${id.raw}`,
      };
    }
    if (sym === simple || symLower === simpleLower) {
      // Ambiguity is resolved by the caller via corpus counts; mark as exact here.
      return {
        tier: id.embeddedInNaturalLanguage ? 'embedded' : 'exact-unique',
        reason: id.embeddedInNaturalLanguage
          ? `embedded-symbol-match:${simple}`
          : `exact-symbol-match:${simple}`,
      };
    }
    if (enclosing === simpleLower) {
      return { tier: 'reference', reason: `enclosing-symbol-match:${simple}` };
    }
  }
  return { tier: 'none', reason: 'no-symbol-overlap' };
}

function applySymbolBoosts(
  scores: Map<string, number>,
  candidates: readonly FusedHybridCandidate[],
  intent: QueryIntentClassification,
  reasons: Map<string, string[]>,
  definitionBoostMult: number,
  embeddedBoostScale: number,
): void {
  if (candidates.length === 0) return;
  const maxScore = Math.max(...scores.values(), 0);
  if (maxScore <= 0) return;

  // Count simple-name collisions among candidates to avoid promoting ambiguous symbols
  // as if they were uniquely resolved.
  const nameCounts = new Map<string, number>();
  for (const c of candidates) {
    if (!c.symbolName) continue;
    const key = c.symbolName.toLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }

  const boostUnit = maxScore * definitionBoostMult;

  for (const c of candidates) {
    const match = symbolMatchTier(c, intent);
    if (match.tier === 'none') continue;

    const key = c.symbolName?.toLowerCase() ?? '';
    const ambiguous = key !== '' && (nameCounts.get(key) ?? 0) > 1;
    let add = 0;
    let label = match.reason;

    if (match.tier === 'exact-unique' || match.tier === 'exact-ambiguous') {
      if (ambiguous) {
        // Do not claim unique exact identity; apply a mild reference-scale boost only.
        add = boostUnit * 0.25;
        label = `${match.reason}+ambiguous-not-unique`;
      } else {
        const defMul = c.kind && DEFINITION_KINDS.has(c.kind) ? 1.0 : 0.55;
        add = boostUnit * defMul;
        label = `${match.reason}+kind:${c.kind ?? 'unknown'}`;
      }
    } else if (match.tier === 'embedded') {
      const defMul = c.kind && DEFINITION_KINDS.has(c.kind) ? 1.0 : 0.55;
      add = boostUnit * embeddedBoostScale * defMul;
      if (ambiguous) {
        add *= 0.5;
        label = `${match.reason}+ambiguous-scaled`;
      } else {
        label = match.reason;
      }
    } else if (match.tier === 'reference') {
      add = boostUnit * 0.2;
      label = match.reason;
    }

    if (add <= 0) continue;
    scores.set(c.chunkId, (scores.get(c.chunkId) ?? 0) + add);
    const list = reasons.get(c.chunkId) ?? [];
    list.push(`symbol-boost:+${add.toFixed(6)} (${label})`);
    reasons.set(c.chunkId, list);
  }
}

function applyFileCoherence(
  scores: Map<string, number>,
  candidates: readonly FusedHybridCandidate[],
  reasons: Map<string, string[]>,
  frac: number,
): void {
  if (candidates.length === 0) return;
  const maxScore = Math.max(...scores.values(), 0);
  if (maxScore <= 0) return;

  const fileSum = new Map<string, number>();
  const bestByFile = new Map<string, string>();

  for (const c of candidates) {
    const s = scores.get(c.chunkId) ?? 0;
    fileSum.set(c.file, (fileSum.get(c.file) ?? 0) + s);
    const bestId = bestByFile.get(c.file);
    if (!bestId || s > (scores.get(bestId) ?? 0)) {
      bestByFile.set(c.file, c.chunkId);
    }
  }

  const maxFileSum = Math.max(...fileSum.values(), 0);
  if (maxFileSum <= 0) return;
  const boostUnit = maxScore * frac;

  for (const [file, chunkId] of [...bestByFile.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const sum = fileSum.get(file) ?? 0;
    // Only boost when the file contributes more than one candidate signal.
    const count = candidates.filter((c) => c.file === file).length;
    if (count < 2) continue;
    const add = boostUnit * (sum / maxFileSum);
    scores.set(chunkId, (scores.get(chunkId) ?? 0) + add);
    const list = reasons.get(chunkId) ?? [];
    list.push(`file-coherence:+${add.toFixed(6)} (file=${file}, chunks=${count})`);
    reasons.set(chunkId, list);
  }
}

function selectWithSaturation(
  scored: readonly { candidate: FusedHybridCandidate; score: number }[],
  limit: number,
  threshold: number,
  decay: number,
  reasons: Map<string, string[]>,
): { candidate: FusedHybridCandidate; score: number }[] {
  const fileSelected = new Map<string, number>();
  const selected: { candidate: FusedHybridCandidate; score: number }[] = [];

  for (const entry of scored) {
    if (selected.length >= limit) break;
    const already = fileSelected.get(entry.candidate.file) ?? 0;
    let eff = entry.score;
    if (already >= threshold) {
      const excess = already - threshold + 1;
      const factor = decay ** excess;
      eff = entry.score * factor;
      const list = reasons.get(entry.candidate.chunkId) ?? [];
      list.push(`file-saturation:×${factor.toFixed(4)} (already=${already})`);
      reasons.set(entry.candidate.chunkId, list);
    }
    selected.push({ candidate: entry.candidate, score: eff });
    fileSelected.set(entry.candidate.file, already + 1);
  }

  selected.sort(
    (a, b) =>
      b.score - a.score ||
      a.candidate.file.localeCompare(b.candidate.file) ||
      a.candidate.span.startLine - b.candidate.span.startLine ||
      a.candidate.chunkId.localeCompare(b.candidate.chunkId),
  );
  return selected;
}

/**
 * Post-RRF experimental rerank. When mode is `off`, returns candidates unchanged.
 * Adaptive channel weights must be applied *before* RRF by the caller; this function
 * handles symbol boosts, file coherence, and saturation for post-fusion scores.
 */
export function applyAdaptiveRerank(
  candidates: readonly FusedHybridCandidate[],
  query: string,
  options?: AdaptiveRerankOptions,
): { candidates: FusedHybridCandidate[]; report: AdaptiveRankingReport } {
  const mode: ExperimentalRankingMode = options?.mode ?? 'off';
  const intent = classifyQueryIntent(query);
  const flags = modeFlags(mode);
  const channelWeights = flags.adaptiveWeights
    ? resolveAdaptiveChannelWeights(intent)
    : {
        graphWeight: 1.0,
        bm25Weight: 1.0,
        embeddingWeight: 0 as const,
        reason: 'fixed-equal-weights',
      };

  const postFusionIdle =
    mode === 'off' ||
    mode === 'adaptive-weights' ||
    (!flags.symbolBoost && !flags.fileCoherence && !flags.fileSaturation);

  if (postFusionIdle || candidates.length === 0) {
    return {
      candidates: [...candidates],
      report: {
        version: ADAPTIVE_RANKING_VERSION,
        mode,
        intent,
        channelWeights,
        applied: flags,
        contributions: candidates.map((c) => ({
          chunkId: c.chunkId,
          baseFusedScore: c.fusedScore,
          adjustedScore: c.fusedScore,
          reasons: [mode === 'adaptive-weights' ? 'weights-applied-pre-rrf' : 'unchanged'],
        })),
      },
    };
  }

  const scores = new Map<string, number>();
  const reasons = new Map<string, string[]>();
  for (const c of candidates) {
    scores.set(c.chunkId, c.fusedScore);
    reasons.set(c.chunkId, [`base-fused:${c.fusedScore.toFixed(6)}`]);
  }

  if (flags.symbolBoost) {
    applySymbolBoosts(
      scores,
      candidates,
      intent,
      reasons,
      options?.definitionBoostMult ?? 2.5,
      options?.embeddedBoostScale ?? 0.5,
    );
  }

  if (flags.fileCoherence) {
    applyFileCoherence(scores, candidates, reasons, options?.fileCoherenceFrac ?? 0.25);
  }

  const scored = candidates
    .map((c) => ({ candidate: c, score: scores.get(c.chunkId) ?? 0 }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.candidate.file.localeCompare(b.candidate.file) ||
        a.candidate.span.startLine - b.candidate.span.startLine ||
        a.candidate.chunkId.localeCompare(b.candidate.chunkId),
    );

  const limit = options?.limit ?? scored.length;
  const selected = flags.fileSaturation
    ? selectWithSaturation(
        scored,
        limit,
        options?.fileSaturationThreshold ?? 1,
        options?.fileSaturationDecay ?? 0.35,
        reasons,
      )
    : scored.slice(0, limit);

  const reranked: FusedHybridCandidate[] = selected.map((entry, idx) => ({
    ...entry.candidate,
    rank: idx + 1,
    fusedScore: entry.score,
  }));

  const contributions: RankingContribution[] = reranked.map((c) => ({
    chunkId: c.chunkId,
    baseFusedScore: candidates.find((x) => x.chunkId === c.chunkId)?.fusedScore ?? 0,
    adjustedScore: c.fusedScore,
    reasons: reasons.get(c.chunkId) ?? [],
  }));

  return {
    candidates: reranked,
    report: {
      version: ADAPTIVE_RANKING_VERSION,
      mode,
      intent,
      channelWeights,
      applied: flags,
      contributions,
    },
  };
}

export function intentSupportsTestEvidence(category: QueryIntentCategory): boolean {
  return category === 'test-specific' || category === 'cross-layer-flow';
}
