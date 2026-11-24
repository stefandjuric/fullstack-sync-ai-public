import {
  type DiagnosticClassification,
  type ProjectGraphDiagnostic,
  type ProjectGraphSnapshot,
  type SymbolSpan,
} from '@fssync/core';
import { redactContextText } from './redact.js';
import type { ContextDiagnostic } from './types.js';

const CLASS_RANK: Record<DiagnosticClassification, number> = {
  'unresolved-local': 0,
  unknown: 1,
  'unsupported-pattern': 2,
  'external-boundary': 3,
  'framework-boundary': 4,
};

export interface PreparedDiagnostic {
  value: ContextDiagnostic;
  ownershipRank: number;
  classRank: number;
}

export interface ScopedDiagnostics {
  symbolSpansAvailable: boolean;
  inScope: ProjectGraphDiagnostic[];
  prepared: PreparedDiagnostic[];
  excludedByClassification: number;
}

export function scopeDiagnostics(
  snapshot: ProjectGraphSnapshot,
  files: ReadonlySet<string>,
  ownerIds: ReadonlySet<string>,
  spans: readonly SymbolSpan[] | undefined,
  classifications: readonly DiagnosticClassification[] | undefined,
): ScopedDiagnostics {
  const symbolSpansAvailable = spans !== undefined;
  const relevantSpans = (spans ?? []).filter(
    (span) => ownerIds.has(span.nodeId) && files.has(span.file),
  );
  const allowed = classifications === undefined ? null : new Set(classifications);
  const inScope = snapshot.diagnostics.filter((item) => files.has(item.file));
  const prepared: PreparedDiagnostic[] = [];
  let excludedByClassification = 0;
  for (const item of inScope) {
    if (item.classification && allowed && !allowed.has(item.classification)) {
      excludedByClassification += 1;
      continue;
    }
    if (!item.classification && allowed) {
      excludedByClassification += 1;
      continue;
    }
    const owner = symbolSpansAvailable
      ? innermost(relevantSpans, item.file, item.line, item.column)
      : undefined;
    const value: ContextDiagnostic = {
      source: item.source,
      file: item.file,
      line: item.line,
      column: item.column,
      reason: item.reason,
      detail: redactContextText(item.detail),
      classification: item.classification ?? null,
      classificationEvidence: (item.classificationEvidence ?? []).map((entry) =>
        redactContextText(entry),
      ),
      ownership: owner ? 'symbol' : 'file',
      ownerNodeId: owner?.nodeId ?? null,
    };
    prepared.push({
      value,
      ownershipRank: owner ? 0 : 1,
      classRank: item.classification ? (CLASS_RANK[item.classification] ?? 1) : 1,
    });
  }
  prepared.sort(comparePrepared);
  return { symbolSpansAvailable, inScope, prepared, excludedByClassification };
}

function innermost(
  spans: readonly SymbolSpan[],
  file: string,
  line: number,
  column: number,
): SymbolSpan | undefined {
  let best: SymbolSpan | undefined;
  for (const span of spans) {
    if (span.file !== file || !contains(span, line, column)) continue;
    if (!best || tighter(span, best)) best = span;
  }
  return best;
}

function contains(span: SymbolSpan, line: number, column: number): boolean {
  if (line < span.line || line > span.endLine) return false;
  if (line === span.line && column < span.column) return false;
  if (line === span.endLine && column >= span.endColumn) return false;
  return true;
}

function tighter(candidate: SymbolSpan, best: SymbolSpan): boolean {
  if (candidate.line !== best.line) return candidate.line > best.line;
  if (candidate.column !== best.column) return candidate.column > best.column;
  if (candidate.endLine !== best.endLine) return candidate.endLine < best.endLine;
  if (candidate.endColumn !== best.endColumn) return candidate.endColumn < best.endColumn;
  return candidate.nodeId < best.nodeId;
}

function comparePrepared(left: PreparedDiagnostic, right: PreparedDiagnostic): number {
  return (
    left.classRank - right.classRank ||
    left.ownershipRank - right.ownershipRank ||
    left.value.file.localeCompare(right.value.file) ||
    left.value.line - right.value.line ||
    left.value.column - right.value.column ||
    left.value.reason.localeCompare(right.value.reason) ||
    left.value.detail.localeCompare(right.value.detail)
  );
}
