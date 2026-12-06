import type { EdgeType, GraphNode, SymbolSpan } from '@fssync/core';
import type { DiagnosticIndex } from './diagnostics.js';
import { redactContextPath, redactContextText, redactSourceLines } from './redact.js';
import type {
  CompactSnippetIssue,
  SnippetCompleteness,
  SourceFileReadResult,
  SourceReadStatus,
  SourceSnippetProvider,
} from './types.js';

export const MAX_SNIPPET_LINES = 60;
export const MAX_SNIPPET_CHARS = 2400;
const CALLSITE_WINDOW_RADIUS = 5;
const MAX_SNIPPET_ISSUES = 16;

export interface SnippetSymbolInput {
  ref: string;
  graph: GraphNode;
  role: 'seed' | 'ambiguous-match' | 'retrieved';
  distance: number;
  redactedFile?: string;
  span?: SymbolSpan;
}

export interface SnippetEdgeInput {
  sourceId: string;
  targetId: string;
  sourceRef: string;
  targetRef: string;
  type: EdgeType;
}

export interface PreparedSnippet {
  key: string;
  rawFile: string;
  redactedFile: string;
  symNodeId: string | null;
  symRef: string | null;
  startLine: number;
  endLine: number;
  status: SnippetCompleteness;
  redacted: boolean;
  code: string;
  priority: number;
  distance: number;
}

export interface PreparedSnippetsResult {
  snippets: PreparedSnippet[];
  totalCandidates: number;
  omittedByOverlap: number;
  unavailable: number;
  stale: number;
  rejected: number;
  issues: CompactSnippetIssue[];
}

interface RawSnippetCandidate {
  key: string;
  rawFile: string;
  redactedFile: string;
  symNodeId: string | null;
  symRef: string | null;
  startLine: number;
  endLine: number;
  baseStatus: SnippetCompleteness;
  priority: number;
  distance: number;
  preferMultiLine: boolean;
  hasBehavioralDeps: boolean;
  spanLines: number;
}

/**
 * Deterministically selects, ranks, deduplicates, extracts, and redacts AST source snippets
 * using an injected read-only provider. Pure and filesystem-independent.
 */
export function prepareCompactSnippets(
  symbolNodes: readonly SnippetSymbolInput[],
  allEdges: readonly SnippetEdgeInput[],
  diagIndex: DiagnosticIndex,
  sourceProvider: SourceSnippetProvider | undefined,
): PreparedSnippetsResult {
  const byId = new Map(symbolNodes.map((node) => [node.graph.id, node]));
  const seedIds = new Set(symbolNodes.filter((n) => n.role === 'seed').map((n) => n.graph.id));

  // Derive purely graph-structural roles (zero domain/name hardcoding).
  const apiCallerIds = new Set<string>();
  const apiSupportTier1Ids = new Set<string>();
  const apiSupportTier2Ids = new Set<string>();
  const directSeedHelperIds = new Set<string>();
  const enclosedBySeedIds = new Set<string>();
  const renderedIds = new Set<string>();
  const nonRenderBehavioralTargets = new Set<string>();
  const hasBehavioralDepsIds = new Set<string>();

  for (const edge of allEdges) {
    const src = byId.get(edge.sourceId);
    const tgt = byId.get(edge.targetId);

    // In graph schema 1.1.0, `source -> target` means `target` depends on `source`.
    if (edge.type === 'CALLS' && src?.graph.type === 'API_CALL' && tgt) {
      apiCallerIds.add(tgt.graph.id);
    }
    if (edge.type === 'RENDERS' && src) {
      renderedIds.add(src.graph.id);
    }
    if (edge.type === 'ENCLOSED_BY' && src && seedIds.has(edge.targetId)) {
      enclosedBySeedIds.add(src.graph.id);
    }
    if (
      (edge.type === 'CALLS' || edge.type === 'USES_HOOK' || edge.type === 'REFERENCES') &&
      src &&
      src.graph.type !== 'API_CALL'
    ) {
      nonRenderBehavioralTargets.add(src.graph.id);
      if (tgt) hasBehavioralDepsIds.add(tgt.graph.id);
      if (seedIds.has(edge.targetId) || seedIds.has(edge.sourceId)) {
        if (!seedIds.has(src.graph.id)) directSeedHelperIds.add(src.graph.id);
        if (tgt && !seedIds.has(tgt.graph.id)) directSeedHelperIds.add(tgt.graph.id);
      }
    }
  }

  // Tier 1b: behavioral helpers directly called by an API-calling function (e.g. payload builders / API wrappers).
  for (const edge of allEdges) {
    if (
      (edge.type === 'CALLS' || edge.type === 'USES_HOOK' || edge.type === 'REFERENCES') &&
      apiCallerIds.has(edge.targetId)
    ) {
      const src = byId.get(edge.sourceId);
      if (src && src.graph.type !== 'API_CALL' && !seedIds.has(src.graph.id)) {
        apiSupportTier1Ids.add(src.graph.id);
      }
    }
  }

  // Tier 3b: behavioral helpers directly called by a Tier 1b helper (e.g. nested payload builders).
  for (const edge of allEdges) {
    if (edge.type === 'CALLS' && apiSupportTier1Ids.has(edge.targetId)) {
      const src = byId.get(edge.sourceId);
      if (
        src &&
        src.graph.type !== 'API_CALL' &&
        !seedIds.has(src.graph.id) &&
        !apiCallerIds.has(src.graph.id) &&
        !apiSupportTier1Ids.has(src.graph.id)
      ) {
        apiSupportTier2Ids.add(src.graph.id);
      }
    }
  }

  const relevantDiagOwnerIds = new Set<string>();
  for (const diag of diagIndex.fullPrepared) {
    const cls = diag.value.classification;
    if (
      diag.value.ownerNodeId &&
      (cls === 'unresolved-local' || cls === 'unsupported-pattern')
    ) {
      relevantDiagOwnerIds.add(diag.value.ownerNodeId);
    }
  }

  // Track child symbol spans per file to determine uncovered callsites inside large seed components.
  const nonSeedSpansByFile = new Map<string, { start: number; end: number }[]>();
  for (const node of symbolNodes) {
    if (node.role === 'seed' || !node.span || !node.graph.filePath) continue;
    const list = nonSeedSpansByFile.get(node.graph.filePath) ?? [];
    list.push({ start: node.span.line, end: node.span.endLine });
    nonSeedSpansByFile.set(node.graph.filePath, list);
  }

  const rawCandidates: RawSnippetCandidate[] = [];

  for (const node of symbolNodes) {
    const rawFile = node.graph.filePath;
    if (!rawFile || !node.span || node.redactedFile === undefined) continue;
    if (node.graph.type === 'MODULE' || node.graph.type === 'API_CALL') continue;

    const spanLines = node.span.endLine - node.span.line + 1;

    // For large seed components, prefer complete relevant child functions or callsite-centered windows
    // rather than arbitrary first-N-line truncation.
    if (node.role === 'seed' && spanLines > MAX_SNIPPET_LINES) {
      const childSpans = nonSeedSpansByFile.get(rawFile) ?? [];
      const isCoveredByChild = (line: number): boolean =>
        childSpans.some((s) => line >= s.start && line <= s.end);

      // Add bounded callsite-centered windows for any API_CALL directly inside the large seed
      // that is not already enclosed by a child symbol snippet.
      for (const other of symbolNodes) {
        if (other.graph.type !== 'API_CALL' || other.graph.filePath !== rawFile) continue;
        const callLine = other.graph.location?.line;
        if (callLine === undefined) continue;
        if (callLine < node.span.line || callLine > node.span.endLine) continue;
        if (isCoveredByChild(callLine)) continue;
        const startLine = Math.max(node.span.line, callLine - CALLSITE_WINDOW_RADIUS);
        const endLine = Math.min(node.span.endLine, callLine + CALLSITE_WINDOW_RADIUS);
        rawCandidates.push({
          key: `window:${other.graph.id}`,
          rawFile,
          redactedFile: node.redactedFile,
          symNodeId: node.graph.id,
          symRef: node.ref,
          startLine,
          endLine,
          baseStatus: 'callsite-window',
          priority: 95,
          distance: 0,
          preferMultiLine: true,
          hasBehavioralDeps: true,
          spanLines: endLine - startLine + 1,
        });
      }
      continue;
    }

    const priority = computeSnippetPriority(node, {
      apiCallerIds,
      apiSupportTier1Ids,
      apiSupportTier2Ids,
      directSeedHelperIds,
      enclosedBySeedIds,
      renderedIds,
      nonRenderBehavioralTargets,
      relevantDiagOwnerIds,
    });

    rawCandidates.push({
      key: `sym:${node.graph.id}`,
      rawFile,
      redactedFile: node.redactedFile,
      symNodeId: node.graph.id,
      symRef: node.ref,
      startLine: node.span.line,
      endLine: node.span.endLine,
      baseStatus: 'complete',
      priority,
      distance: node.distance,
      preferMultiLine: spanLines > 1,
      hasBehavioralDeps: hasBehavioralDepsIds.has(node.graph.id),
      spanLines,
    });
  }

  // Deterministic ranking: highest priority, shorter distance, multi-line before 1-line within API callers,
  // behavioral dependencies, smaller span, then canonical file/line/key order.
  rawCandidates.sort(
    (left, right) =>
      right.priority - left.priority ||
      left.distance - right.distance ||
      Number(right.preferMultiLine) - Number(left.preferMultiLine) ||
      Number(right.hasBehavioralDeps) - Number(left.hasBehavioralDeps) ||
      left.spanLines - right.spanLines ||
      left.rawFile.localeCompare(right.rawFile) ||
      left.startLine - right.startLine ||
      left.endLine - right.endLine ||
      left.key.localeCompare(right.key),
  );

  const issues: CompactSnippetIssue[] = [];
  const recordedIssueKeys = new Set<string>();
  const recordIssue = (file: string, status: Exclude<SourceReadStatus, 'ok'>, reason: string) => {
    const issueKey = `${file}\0${status}\0${reason}`;
    if (recordedIssueKeys.has(issueKey) || issues.length >= MAX_SNIPPET_ISSUES) return;
    recordedIssueKeys.add(issueKey);
    issues.push({
      file: file === '*' ? '*' : redactContextPath(file),
      status,
      reason: redactContextText(reason),
    });
  };

  if (!sourceProvider) {
    if (rawCandidates.length > 0) {
      recordIssue('*', 'unavailable', 'No source snippet provider was supplied.');
    }
    return {
      snippets: [],
      totalCandidates: rawCandidates.length,
      omittedByOverlap: 0,
      unavailable: rawCandidates.length,
      stale: 0,
      rejected: 0,
      issues,
    };
  }

  interface CachedRedactedFile {
    result: SourceFileReadResult;
    redactedLines?: readonly string[];
    redactedMask?: readonly boolean[];
  }

  const readCache = new Map<string, CachedRedactedFile>();
  const acceptedIntervalsByFile = new Map<string, { start: number; end: number }[]>();

  const snippets: PreparedSnippet[] = [];
  let omittedByOverlap = 0;
  let unavailable = 0;
  let stale = 0;
  let rejected = 0;

  for (const candidate of rawCandidates) {
    let cachedFile = readCache.get(candidate.rawFile);
    if (!cachedFile) {
      const readResult = sourceProvider.readFile(candidate.rawFile);
      if (readResult.status === 'ok' && readResult.lines) {
        // Redact over the full file once so multiline secrets (e.g. PEM private keys)
        // crossing snippet boundaries are redacted while strictly preserving 1:1 line indices.
        const fullRedacted = redactSourceLines(readResult.lines);
        cachedFile = {
          result: readResult,
          redactedLines: fullRedacted.lines,
          redactedMask: fullRedacted.redactedMask,
        };
      } else {
        cachedFile = { result: readResult };
      }
      readCache.set(candidate.rawFile, cachedFile);
    }

    const readResult = cachedFile.result;
    if (
      readResult.status !== 'ok' ||
      !cachedFile.redactedLines ||
      !cachedFile.redactedMask
    ) {
      const status = readResult.status === 'ok' ? 'unavailable' : readResult.status;
      const reason = readResult.reason ?? `Source file read failed (${status}).`;
      recordIssue(candidate.rawFile, status, reason);
      if (status === 'stale') stale += 1;
      else if (
        status === 'rejected-path' ||
        status === 'rejected-sensitive' ||
        status === 'rejected-binary' ||
        status === 'rejected-size-limit'
      ) {
        rejected += 1;
      } else {
        unavailable += 1;
      }
      continue;
    }

    const fileLines = cachedFile.redactedLines;
    const fileRedactedMask = cachedFile.redactedMask;
    // Strict AST coordinate bounds check: never silently clamp out-of-range coordinates.
    if (
      !Number.isInteger(candidate.startLine) ||
      !Number.isInteger(candidate.endLine) ||
      candidate.startLine < 1 ||
      candidate.endLine < candidate.startLine ||
      candidate.endLine > fileLines.length
    ) {
      unavailable += 1;
      recordIssue(
        candidate.rawFile,
        'unavailable',
        `Invalid AST span ${candidate.startLine}-${candidate.endLine} for file with ${fileLines.length} lines.`,
      );
      continue;
    }

    // Apply per-snippet line cap deterministically.
    let actualEndLine = candidate.endLine;
    let status: SnippetCompleteness = candidate.baseStatus;
    if (actualEndLine - candidate.startLine + 1 > MAX_SNIPPET_LINES) {
      actualEndLine = candidate.startLine + MAX_SNIPPET_LINES - 1;
      status = 'truncated-lines';
    }

    // Deduplicate overlapping source intervals within the same file (higher priority wins).
    const accepted = acceptedIntervalsByFile.get(candidate.rawFile) ?? [];
    if (accepted.some((iv) => candidate.startLine <= iv.end && actualEndLine >= iv.start)) {
      omittedByOverlap += 1;
      continue;
    }

    const redactedSlice = fileLines.slice(candidate.startLine - 1, actualEndLine);

    // Enforce per-snippet character cap cleanly at line boundaries while keeping exact line mapping.
    const boundedLines: string[] = [];
    let totalChars = 0;
    for (let i = 0; i < redactedSlice.length; i += 1) {
      const line = redactedSlice[i]!;
      const added = i === 0 ? line.length : line.length + 1;
      if (i > 0 && totalChars + added > MAX_SNIPPET_CHARS) {
        status = 'truncated-lines';
        break;
      }
      if (i === 0 && line.length > MAX_SNIPPET_CHARS) {
        const suffix = ' /* ...truncated */';
        boundedLines.push(
          `${line.slice(0, Math.max(0, MAX_SNIPPET_CHARS - suffix.length))}${suffix}`,
        );
        status = 'truncated-lines';
        break;
      }
      boundedLines.push(line);
      totalChars += added;
    }

    actualEndLine = candidate.startLine + boundedLines.length - 1;
    let sliceRedacted = false;
    for (let lineNo = candidate.startLine; lineNo <= actualEndLine; lineNo += 1) {
      if (fileRedactedMask[lineNo - 1]) {
        sliceRedacted = true;
        break;
      }
    }

    accepted.push({ start: candidate.startLine, end: actualEndLine });
    acceptedIntervalsByFile.set(candidate.rawFile, accepted);

    snippets.push({
      key: candidate.key,
      rawFile: candidate.rawFile,
      redactedFile: candidate.redactedFile,
      symNodeId: candidate.symNodeId,
      symRef: candidate.symRef,
      startLine: candidate.startLine,
      endLine: actualEndLine,
      status,
      redacted: sliceRedacted,
      code: boundedLines.join('\n'),
      priority: candidate.priority,
      distance: candidate.distance,
    });
  }

  return {
    snippets,
    totalCandidates: rawCandidates.length,
    omittedByOverlap,
    unavailable,
    stale,
    rejected,
    issues,
  };
}

function computeSnippetPriority(
  node: SnippetSymbolInput,
  sets: {
    apiCallerIds: ReadonlySet<string>;
    apiSupportTier1Ids: ReadonlySet<string>;
    apiSupportTier2Ids: ReadonlySet<string>;
    directSeedHelperIds: ReadonlySet<string>;
    enclosedBySeedIds: ReadonlySet<string>;
    renderedIds: ReadonlySet<string>;
    nonRenderBehavioralTargets: ReadonlySet<string>;
    relevantDiagOwnerIds: ReadonlySet<string>;
  },
): number {
  const id = node.graph.id;
  if (sets.apiCallerIds.has(id)) return 100;
  if (sets.apiSupportTier1Ids.has(id)) return 90;
  if (node.role === 'seed') return 85;
  if (sets.directSeedHelperIds.has(id)) return 80;
  if (sets.apiSupportTier2Ids.has(id)) return 75;
  if (sets.relevantDiagOwnerIds.has(id)) return 70;
  if (sets.enclosedBySeedIds.has(id)) return 62;
  if (node.distance <= 2 && sets.nonRenderBehavioralTargets.has(id) && !sets.renderedIds.has(id)) {
    return 52;
  }
  return 35;
}
