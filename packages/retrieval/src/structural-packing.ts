import { createHash } from 'node:crypto';
import type { SourceChunk, SourceChunkCompleteness, SourceChunkSpan } from '@fssync/core';
import type { FusedHybridCandidate } from './rrf.js';

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * F14-R5 experimental structural packing helpers.
 *
 * Opt-in only. Default hybrid packing continues to omit overlapping spans without
 * merging. These helpers consolidate candidate ranges before pack so that:
 * - contained overlaps contribute provenance without re-emitting duplicate lines
 * - adjacent compatible ranges may merge when both sides are already retrieved
 * - oversized symbols prefer AST decomposed headers / partial completeness markers
 *
 * Never invents source text outside retrieved chunk bodies.
 */

export const STRUCTURAL_PACKING_VERSION = '1.0.0-experimental' as const;

export interface StructuralPackingFlags {
  readonly overlapDedup?: boolean;
  readonly adjacentMerge?: boolean;
  readonly structuralCompleteness?: boolean;
  readonly oversizedHandling?: boolean;
}

export type StructuralPackingMode =
  | 'off'
  | 'overlap-dedup'
  | 'adjacent-merge'
  | 'structural-completeness'
  | 'oversized-handling'
  | 'combined';

export interface StructuralProvenanceRef {
  readonly chunkId: string;
  readonly symbolName: string | null;
  readonly kind: string;
  readonly span: SourceChunkSpan;
  readonly role: 'primary' | 'contained' | 'adjacent-merged' | 'header' | 'omitted-partial';
}

export interface ConsolidatedStructuralCandidate {
  readonly id: string;
  readonly file: string;
  readonly span: SourceChunkSpan;
  readonly text: string;
  readonly contentHash: string;
  readonly sourceFileHash: string | null;
  readonly completeness: SourceChunkCompleteness;
  readonly mergedRange: boolean;
  readonly fusedScore: number;
  readonly primary: FusedHybridCandidate;
  readonly provenance: readonly StructuralProvenanceRef[];
  readonly omittedPointers: readonly string[];
  readonly uniqueSourceChars: number;
  readonly duplicateSourceCharsAvoided: number;
}

export interface StructuralConsolidationReport {
  readonly version: typeof STRUCTURAL_PACKING_VERSION;
  readonly mode: StructuralPackingMode;
  readonly flags: Required<StructuralPackingFlags>;
  readonly inputCount: number;
  readonly outputCount: number;
  readonly overlapsMerged: number;
  readonly adjacentMerged: number;
  readonly headersPreferred: number;
  readonly oversizedPartials: number;
  readonly duplicateCharsAvoided: number;
  readonly candidates: readonly ConsolidatedStructuralCandidate[];
}

export function structuralModeFlags(mode: StructuralPackingMode): Required<StructuralPackingFlags> {
  switch (mode) {
    case 'overlap-dedup':
      return {
        overlapDedup: true,
        adjacentMerge: false,
        structuralCompleteness: false,
        oversizedHandling: false,
      };
    case 'adjacent-merge':
      return {
        overlapDedup: false,
        adjacentMerge: true,
        structuralCompleteness: false,
        oversizedHandling: false,
      };
    case 'structural-completeness':
      return {
        overlapDedup: false,
        adjacentMerge: false,
        structuralCompleteness: true,
        oversizedHandling: false,
      };
    case 'oversized-handling':
      return {
        overlapDedup: false,
        adjacentMerge: false,
        structuralCompleteness: false,
        oversizedHandling: true,
      };
    case 'combined':
      return {
        overlapDedup: true,
        adjacentMerge: true,
        structuralCompleteness: true,
        oversizedHandling: true,
      };
    case 'off':
    default:
      return {
        overlapDedup: false,
        adjacentMerge: false,
        structuralCompleteness: false,
        oversizedHandling: false,
      };
  }
}

export function spansOverlap(a: SourceChunkSpan, b: SourceChunkSpan): boolean {
  if (a.endLine < b.startLine || b.endLine < a.startLine) return false;
  if (a.endLine === b.startLine && a.endColumn < b.startColumn) return false;
  if (b.endLine === a.startLine && b.endColumn < a.endColumn) return false;
  return true;
}

/** True when `inner` is fully inside `outer` (inclusive). */
export function spanFullyContained(inner: SourceChunkSpan, outer: SourceChunkSpan): boolean {
  if (inner.startLine < outer.startLine || inner.endLine > outer.endLine) return false;
  if (inner.startLine === outer.startLine && inner.startColumn < outer.startColumn) return false;
  if (inner.endLine === outer.endLine && inner.endColumn > outer.endColumn) return false;
  return true;
}

export function spansAdjacent(a: SourceChunkSpan, b: SourceChunkSpan): boolean {
  // Same line abutting columns, or endLine+1 start with column boundaries.
  if (a.endLine === b.startLine && a.endColumn + 1 === b.startColumn) return true;
  if (b.endLine === a.startLine && b.endColumn + 1 === a.startColumn) return true;
  if (a.endLine + 1 === b.startLine && b.startColumn === 1) return true;
  if (b.endLine + 1 === a.startLine && a.startColumn === 1) return true;
  return false;
}

function spanChars(span: SourceChunkSpan): number {
  if (span.startLine === span.endLine) {
    return Math.max(0, span.endColumn - span.startColumn + 1);
  }
  // Approximate unique line mass for metrics (exact UTF-16 comes from emitted text).
  return Math.max(1, (span.endLine - span.startLine + 1) * 40);
}

function compareCandidates(a: FusedHybridCandidate, b: FusedHybridCandidate): number {
  return (
    b.fusedScore - a.fusedScore ||
    a.rank - b.rank ||
    a.file.localeCompare(b.file) ||
    a.span.startLine - b.span.startLine ||
    a.span.startColumn - b.span.startColumn ||
    a.chunkId.localeCompare(b.chunkId)
  );
}

function sameSnapshotCompatible(a: FusedHybridCandidate, b: FusedHybridCandidate): boolean {
  if (a.file !== b.file) return false;
  if (a.sourceFileHash && b.sourceFileHash && a.sourceFileHash !== b.sourceFileHash) return false;
  return true;
}

function toProv(
  c: FusedHybridCandidate,
  role: StructuralProvenanceRef['role'],
): StructuralProvenanceRef {
  return {
    chunkId: c.chunkId,
    symbolName: c.symbolName,
    kind: c.kind,
    span: c.span,
    role,
  };
}

function cloneCandidateWithText(
  primary: FusedHybridCandidate,
  text: string,
  span: SourceChunkSpan,
  completeness: SourceChunkCompleteness,
): FusedHybridCandidate {
  const contentHash = sha256Hex(text);
  const chunk: SourceChunk = {
    ...primary.chunk,
    text,
    span,
    completeness,
    contentHash,
  };
  return {
    ...primary,
    span,
    completeness,
    contentHash,
    chunk,
  };
}

/**
 * Consolidate fused candidates for structural packing.
 * When mode is `off`, returns identity mapping (one consolidated per input) for metrics only.
 */
export function consolidateStructuralCandidates(
  candidates: readonly FusedHybridCandidate[],
  mode: StructuralPackingMode,
  options?: { maxMergedChars?: number },
): StructuralConsolidationReport {
  const flags = structuralModeFlags(mode);
  const maxMergedChars = options?.maxMergedChars ?? 12_000;
  const sorted = [...candidates].sort(compareCandidates);

  if (mode === 'off' || sorted.length === 0) {
    const passthrough = sorted.map((c) => ({
      id: c.chunkId,
      file: c.file,
      span: c.span,
      text: c.chunk.text,
      contentHash: c.contentHash,
      sourceFileHash: c.sourceFileHash,
      completeness: c.completeness,
      mergedRange: false,
      fusedScore: c.fusedScore,
      primary: c,
      provenance: [toProv(c, 'primary' as const)],
      omittedPointers: [] as string[],
      uniqueSourceChars: c.chunk.text.length,
      duplicateSourceCharsAvoided: 0,
    }));
    return {
      version: STRUCTURAL_PACKING_VERSION,
      mode,
      flags,
      inputCount: sorted.length,
      outputCount: passthrough.length,
      overlapsMerged: 0,
      adjacentMerged: 0,
      headersPreferred: 0,
      oversizedPartials: 0,
      duplicateCharsAvoided: 0,
      candidates: passthrough,
    };
  }

  const groups: ConsolidatedStructuralCandidate[] = [];
  let overlapsMerged = 0;
  let adjacentMerged = 0;
  let headersPreferred = 0;
  let oversizedPartials = 0;
  let duplicateCharsAvoided = 0;

  for (const cand of sorted) {
    let absorbed = false;

    if (flags.overlapDedup || flags.adjacentMerge) {
      for (let i = 0; i < groups.length; i += 1) {
        const g = groups[i]!;
        if (!sameSnapshotCompatible(g.primary, cand)) continue;

        const containedInGroup = spanFullyContained(cand.span, g.span);
        const groupInCand = spanFullyContained(g.span, cand.span);
        const overlapping = spansOverlap(g.span, cand.span);
        const adjacent = flags.adjacentMerge && spansAdjacent(g.span, cand.span);

        if (flags.overlapDedup && (containedInGroup || (overlapping && groupInCand))) {
          // Keep larger/primary text; attach provenance; avoid re-emitting contained lines.
          if (containedInGroup) {
            const avoided = cand.chunk.text.length;
            duplicateCharsAvoided += avoided;
            overlapsMerged += 1;
            groups[i] = {
              ...g,
              fusedScore: Math.max(g.fusedScore, cand.fusedScore),
              provenance: [...g.provenance, toProv(cand, 'contained')],
              duplicateSourceCharsAvoided: g.duplicateSourceCharsAvoided + avoided,
            };
            absorbed = true;
            break;
          }
          if (groupInCand) {
            // Replace group text with larger container.
            const avoided = g.text.length;
            duplicateCharsAvoided += avoided;
            overlapsMerged += 1;
            groups[i] = {
              id: cand.chunkId,
              file: cand.file,
              span: cand.span,
              text: cand.chunk.text,
              contentHash: cand.contentHash,
              sourceFileHash: cand.sourceFileHash,
              completeness: cand.completeness,
              mergedRange: false,
              fusedScore: Math.max(g.fusedScore, cand.fusedScore),
              primary: cand,
              provenance: [
                toProv(cand, 'primary'),
                ...g.provenance.map((p) => ({ ...p, role: 'contained' as const })),
              ],
              omittedPointers: g.omittedPointers,
              uniqueSourceChars: cand.chunk.text.length,
              duplicateSourceCharsAvoided: g.duplicateSourceCharsAvoided + avoided,
            };
            absorbed = true;
            break;
          }
        }

        if (flags.adjacentMerge && adjacent && !overlapping) {
          const mergedText =
            g.span.startLine <= cand.span.startLine
              ? `${g.text}\n${cand.chunk.text}`
              : `${cand.chunk.text}\n${g.text}`;
          if (mergedText.length > maxMergedChars) continue;
          const span: SourceChunkSpan =
            g.span.startLine < cand.span.startLine ||
            (g.span.startLine === cand.span.startLine &&
              g.span.startColumn <= cand.span.startColumn)
              ? {
                  startLine: g.span.startLine,
                  startColumn: g.span.startColumn,
                  endLine: cand.span.endLine,
                  endColumn: cand.span.endColumn,
                }
              : {
                  startLine: cand.span.startLine,
                  startColumn: cand.span.startColumn,
                  endLine: g.span.endLine,
                  endColumn: g.span.endColumn,
                };
          adjacentMerged += 1;
          const base = g.fusedScore >= cand.fusedScore ? g.primary : cand;
          const primary = cloneCandidateWithText(base, mergedText, span, 'complete');
          groups[i] = {
            id: `merged:${g.id}+${cand.chunkId}`,
            file: g.file,
            span,
            text: mergedText,
            contentHash: primary.contentHash,
            sourceFileHash: g.sourceFileHash,
            completeness: 'complete',
            mergedRange: true,
            fusedScore: Math.max(g.fusedScore, cand.fusedScore),
            primary,
            provenance: [...g.provenance, toProv(cand, 'adjacent-merged')],
            omittedPointers: g.omittedPointers,
            uniqueSourceChars: mergedText.length,
            duplicateSourceCharsAvoided: g.duplicateSourceCharsAvoided,
          };
          absorbed = true;
          break;
        }

        if (flags.overlapDedup && overlapping && !containedInGroup && !groupInCand) {
          // Partial overlap: keep higher-score side; pointer the other (no invented union text).
          overlapsMerged += 1;
          const avoided = Math.min(spanChars(cand.span), spanChars(g.span));
          duplicateCharsAvoided += avoided;
          groups[i] = {
            ...g,
            fusedScore: Math.max(g.fusedScore, cand.fusedScore),
            provenance: [...g.provenance, toProv(cand, 'contained')],
            omittedPointers: [
              ...g.omittedPointers,
              `partial-overlap-omitted:${cand.chunkId}@${cand.span.startLine}-${cand.span.endLine}`,
            ],
            duplicateSourceCharsAvoided: g.duplicateSourceCharsAvoided + avoided,
          };
          absorbed = true;
          break;
        }
      }
    }

    if (absorbed) continue;

    let primary = cand;
    let completeness: SourceChunkCompleteness = cand.completeness;
    let mergedRange = false;
    const omittedPointers: string[] = [];
    const provenance: StructuralProvenanceRef[] = [toProv(cand, 'primary')];

    if (flags.structuralCompleteness && cand.completeness === 'decomposed-header') {
      headersPreferred += 1;
      provenance[0] = toProv(cand, 'header');
    }

    if (flags.oversizedHandling && cand.chunk.text.length > maxMergedChars) {
      if (cand.completeness === 'decomposed-header') {
        headersPreferred += 1;
        completeness = 'decomposed-header';
      } else {
        // Keep a leading slice of the already-retrieved chunk only — no fabricated code.
        const cut = Math.min(cand.chunk.text.length, Math.floor(maxMergedChars * 0.35));
        const text = cand.chunk.text.slice(0, cut);
        completeness = 'truncated-oversized';
        oversizedPartials += 1;
        omittedPointers.push(
          `oversized-partial:${cand.chunkId}:omittedChars=${cand.chunk.text.length - cut}`,
        );
        primary = cloneCandidateWithText(cand, text, cand.span, 'truncated-oversized');
        provenance[0] = toProv(cand, 'omitted-partial');
        mergedRange = false;
      }
    }

    const text = primary.chunk.text;
    groups.push({
      id: cand.chunkId,
      file: cand.file,
      span: primary.span,
      text,
      contentHash: primary.contentHash,
      sourceFileHash: cand.sourceFileHash,
      completeness,
      mergedRange,
      fusedScore: cand.fusedScore,
      primary,
      provenance,
      omittedPointers,
      uniqueSourceChars: text.length,
      duplicateSourceCharsAvoided: 0,
    });
  }

  groups.sort(
    (a, b) =>
      b.fusedScore - a.fusedScore ||
      a.file.localeCompare(b.file) ||
      a.span.startLine - b.span.startLine ||
      a.id.localeCompare(b.id),
  );

  return {
    version: STRUCTURAL_PACKING_VERSION,
    mode,
    flags,
    inputCount: sorted.length,
    outputCount: groups.length,
    overlapsMerged,
    adjacentMerged,
    headersPreferred,
    oversizedPartials,
    duplicateCharsAvoided,
    candidates: groups,
  };
}

/** Naive duplicate estimator for evaluation baselines (ignores overlap omission). */
export function estimateDuplicateSourceChars(
  candidates: readonly { file: string; span: SourceChunkSpan; text: string }[],
): { uniqueChars: number; duplicateChars: number; duplicateFraction: number } {
  // Line-set union per file using span line numbers (approximate).
  const linesByFile = new Map<string, Map<number, number>>();
  let totalEmitted = 0;
  for (const c of candidates) {
    totalEmitted += c.text.length;
    let map = linesByFile.get(c.file);
    if (!map) {
      map = new Map();
      linesByFile.set(c.file, map);
    }
    for (let line = c.span.startLine; line <= c.span.endLine; line += 1) {
      map.set(line, (map.get(line) ?? 0) + 1);
    }
  }
  let uniqueLines = 0;
  let dupLineHits = 0;
  for (const map of linesByFile.values()) {
    for (const hits of map.values()) {
      uniqueLines += 1;
      if (hits > 1) dupLineHits += hits - 1;
    }
  }
  const approxUnique = Math.max(1, uniqueLines) * 40;
  const approxDup = dupLineHits * 40;
  const duplicateFraction =
    approxUnique + approxDup > 0 ? approxDup / (approxUnique + approxDup) : 0;
  return {
    uniqueChars: Math.min(totalEmitted, approxUnique),
    duplicateChars: approxDup,
    duplicateFraction,
  };
}
