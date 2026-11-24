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

export interface IndexedDiagnosticEntry {
  key: string;
  source: ProjectGraphDiagnostic['source'];
  file: string;
  line: number;
  column: number;
  reason: string;
  detail: string;
  classification: DiagnosticClassification | null;
  classificationEvidence: string[];
  classRank: number;
}

export interface DiagnosticIndex {
  symbolSpansAvailable: boolean;
  inScope: ProjectGraphDiagnostic[];
  excludedByClassification: number;
  eligibleByFile: Map<string, IndexedDiagnosticEntry[]>;
  spansByFile: Map<string, SymbolSpan[]>;
  fullPrepared: PreparedDiagnostic[];
}

export interface PreparedDiagnostic {
  key: string;
  value: ContextDiagnostic;
  ownershipRank: number;
  classRank: number;
}

export function diagnosticRecordKey(item: {
  file: string;
  line: number;
  column: number;
  reason: string;
  detail: string;
}): string {
  return `${item.file}:${item.line}:${item.column}:${item.reason}:${item.detail}`;
}

/**
 * Precomputes in-scope, classification-filtered, redacted diagnostics and symbol spans
 * indexed by file so budget fitting never rescans global diagnostics or spans.
 */
export function buildDiagnosticIndex(
  snapshot: ProjectGraphSnapshot,
  allFiles: ReadonlySet<string>,
  allOwnerIds: ReadonlySet<string>,
  spans: readonly SymbolSpan[] | undefined,
  classifications: readonly DiagnosticClassification[] | undefined,
  registerEvidence: (text: string) => string,
): DiagnosticIndex {
  const symbolSpansAvailable = spans !== undefined;
  const spansByFile = new Map<string, SymbolSpan[]>();
  if (spans) {
    for (const span of spans) {
      if (!allOwnerIds.has(span.nodeId) || !allFiles.has(span.file)) continue;
      const list = spansByFile.get(span.file);
      if (list) list.push(span);
      else spansByFile.set(span.file, [span]);
    }
  }

  const allowed = classifications === undefined ? null : new Set(classifications);
  const inScope: ProjectGraphDiagnostic[] = [];
  const eligibleByFile = new Map<string, IndexedDiagnosticEntry[]>();
  let excludedByClassification = 0;

  for (const item of snapshot.diagnostics) {
    if (!allFiles.has(item.file)) continue;
    inScope.push(item);
    if (allowed !== null) {
      if (!item.classification || !allowed.has(item.classification)) {
        excludedByClassification += 1;
        continue;
      }
    }
    const detail = redactContextText(item.detail);
    const classificationEvidence = (item.classificationEvidence ?? []).map((entry) =>
      redactContextText(entry),
    );
    const entry: IndexedDiagnosticEntry = {
      key: diagnosticRecordKey({
        file: item.file,
        line: item.line,
        column: item.column,
        reason: item.reason,
        detail,
      }),
      source: item.source,
      file: item.file,
      line: item.line,
      column: item.column,
      reason: item.reason,
      detail,
      classification: item.classification ?? null,
      classificationEvidence,
      classRank: item.classification ? (CLASS_RANK[item.classification] ?? 1) : 1,
    };
    const list = eligibleByFile.get(item.file);
    if (list) list.push(entry);
    else eligibleByFile.set(item.file, [entry]);
  }

  const fullPrepared = materializeIndexedDiagnostics(
    {
      symbolSpansAvailable,
      inScope,
      excludedByClassification,
      eligibleByFile,
      spansByFile,
      fullPrepared: [],
    },
    allFiles,
    allOwnerIds,
    new Set(),
    registerEvidence,
  );

  return {
    symbolSpansAvailable,
    inScope,
    excludedByClassification,
    eligibleByFile,
    spansByFile,
    fullPrepared,
  };
}

export function materializeIndexedDiagnostics(
  index: DiagnosticIndex,
  keptFiles: ReadonlySet<string>,
  keptOwnerIds: ReadonlySet<string>,
  droppedKeys: ReadonlySet<string>,
  resolveEvidenceId: (text: string) => string,
): PreparedDiagnostic[] {
  const prepared: PreparedDiagnostic[] = [];

  for (const file of keptFiles) {
    const entries = index.eligibleByFile.get(file);
    if (!entries || entries.length === 0) continue;
    const fileSpans = index.symbolSpansAvailable
      ? (index.spansByFile.get(file) ?? []).filter((span) => keptOwnerIds.has(span.nodeId))
      : [];

    for (const entry of entries) {
      if (droppedKeys.has(entry.key)) continue;
      const owner =
        index.symbolSpansAvailable && fileSpans.length > 0
          ? innermost(fileSpans, entry.line, entry.column)
          : undefined;
      const value: ContextDiagnostic = {
        source: entry.source,
        file: entry.file,
        line: entry.line,
        column: entry.column,
        reason: entry.reason,
        detail: entry.detail,
        classification: entry.classification,
        classificationEvidenceIds: entry.classificationEvidence.map(resolveEvidenceId),
        ownership: owner ? 'symbol' : 'file',
        ownerNodeId: owner?.nodeId ?? null,
      };
      prepared.push({
        key: entry.key,
        value,
        ownershipRank: owner ? 0 : 1,
        classRank: entry.classRank,
      });
    }
  }

  prepared.sort(comparePrepared);
  return prepared;
}

function innermost(
  spans: readonly SymbolSpan[],
  line: number,
  column: number,
): SymbolSpan | undefined {
  let best: SymbolSpan | undefined;
  for (const span of spans) {
    if (!contains(span, line, column)) continue;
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
