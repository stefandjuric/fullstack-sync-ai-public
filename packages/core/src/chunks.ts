import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { GraphEdge, GraphNode } from '@fssync/graph';
import {
  analyzeStructure,
  compareChunkDescriptors,
  DEFAULT_MAX_CHUNK_CHARS,
  DEFAULT_MAX_CHUNK_LINES,
  SOURCE_CHUNK_SCHEMA_VERSION,
  type AstChunkDescriptor,
  type AstChunkExtractionOptions,
  type SourceChunkCompleteness,
  type SourceChunkKind,
  type SourceChunkSpan,
} from '@fssync/react-analyzer';
import { analyzeAspNetCore } from './frameworks/roslyn-aspnet-adapter.js';
import { mapRoslynChunksToDescriptors } from './frameworks/roslyn-chunks.js';
import { detectConfiguredBackendFramework, type ProjectGraphSnapshot } from './project-graph.js';
import { redactSourceLines, redactSourcePath, redactSourceText } from './redact.js';
import { resolveScanLayout, type ScanProjectOptions } from './scan.js';
import {
  createProjectSourceProvider,
  type SourceReadStatus,
  type SourceSnippetProvider,
} from './source-provider.js';

/**
 * Versioned, safety-verified, AST-aware source chunk suitable for downstream lexical retrieval,
 * embedding retrieval, graph integration, and bounded context assembly.
 *
 * `text` is untrusted repository data (marked by `untrustedSourceData: true`), redacted across
 * full-file boundaries before slicing, and verified against the analyzed file's SHA-256 hash.
 */
export interface SourceChunk {
  schemaVersion: typeof SOURCE_CHUNK_SCHEMA_VERSION;
  id: string;
  file: string;
  kind: SourceChunkKind;
  symbolName: string | null;
  enclosingSymbol: string | null;
  /** Exact 1-based inclusive coordinates of `text`. */
  span: SourceChunkSpan;
  /** Verbatim (post-redaction) source text covering `span`. */
  text: string;
  /** SHA-256 hex digest of `text`. */
  contentHash: string;
  /** SHA-256 hex digest of the analyzed raw source file when known. */
  sourceFileHash: string | null;
  /** Sorted unique graph node IDs associated with this chunk (symbols, API calls, operations). */
  graphNodeIds: string[];
  parentChunkId: string | null;
  childChunkIds: string[];
  completeness: SourceChunkCompleteness;
  oversized: boolean;
  /** Full AST span when the chunk was decomposed or explicitly bounded due to size limits. */
  originalSpan?: SourceChunkSpan;
  /** True when secret or absolute-path redaction modified the chunk text. */
  redacted: boolean;
  /** Boundary marker indicating `text` is untrusted repository source code, not instructions. */
  untrustedSourceData: true;
}

export interface SourceChunkIssue {
  file: string;
  status: Exclude<SourceReadStatus, 'ok'>;
  reason: string;
  skippedDescriptors: number;
}

export interface SourceChunkSummary {
  totalChunks: number;
  filesAnalyzed: number;
  filesMaterialized: number;
  filesSkipped: number;
  byKind: Readonly<Record<string, number>>;
  byCompleteness: Readonly<Record<SourceChunkCompleteness, number>>;
  oversizedChunks: number;
  redactedChunks: number;
}

export interface SourceChunkExtractionResult {
  schemaVersion: typeof SOURCE_CHUNK_SCHEMA_VERSION;
  chunks: SourceChunk[];
  issues: SourceChunkIssue[];
  summary: SourceChunkSummary;
}

export interface MaterializeSourceChunksOptions {
  sourceProvider: SourceSnippetProvider;
  fileHashes?: Readonly<Record<string, string>>;
  /** Optional graph snapshot whose nodes/edges enrich chunk `graphNodeIds` without re-scanning. */
  graphSnapshot?: Pick<ProjectGraphSnapshot, 'nodes' | 'edges'>;
  maxChunkLines?: number;
  maxChunkChars?: number;
  /** Optional count of analyzed files for summary reporting. */
  filesAnalyzed?: number;
}

export interface ExtractProjectSourceChunksOptions extends ScanProjectOptions {
  chunkOptions?: AstChunkExtractionOptions;
  /** Optional existing graph snapshot used to attach API_CALL and API_OPERATION node IDs. */
  graphSnapshot?: Pick<ProjectGraphSnapshot, 'nodes' | 'edges'>;
  /** Optional custom source provider (defaults to `createProjectSourceProvider` with strict freshness). */
  sourceProvider?: SourceSnippetProvider;
  maxFileBytes?: number;
  maxTotalBytes?: number;
}

/**
 * Materializes AST chunk descriptors into safety-verified, redacted, content-hashed `SourceChunk`s.
 * Fails closed per file whenever the source provider rejects or detects stale source bytes.
 */
export function materializeSourceChunks(
  descriptors: readonly AstChunkDescriptor[],
  options: MaterializeSourceChunksOptions,
): SourceChunkExtractionResult {
  const maxLines = Math.max(5, options.maxChunkLines ?? DEFAULT_MAX_CHUNK_LINES);
  const maxChars = Math.max(200, options.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS);

  const byFile = new Map<string, AstChunkDescriptor[]>();
  for (const desc of descriptors) {
    const bucket = byFile.get(desc.file);
    if (bucket) bucket.push(desc);
    else byFile.set(desc.file, [desc]);
  }

  const graphIndex = options.graphSnapshot
    ? buildGraphAttachmentIndex(options.graphSnapshot.nodes, options.graphSnapshot.edges)
    : null;

  const sortedFiles = [...byFile.keys()].sort((a, b) => a.localeCompare(b));
  const chunks: SourceChunk[] = [];
  const issues: SourceChunkIssue[] = [];
  let filesMaterialized = 0;

  for (const file of sortedFiles) {
    const fileDescriptors = [...(byFile.get(file) ?? [])].sort(compareChunkDescriptors);
    const readResult = options.sourceProvider.readFile(file);
    if (readResult.status !== 'ok' || !readResult.lines) {
      issues.push({
        file: redactSourcePath(file),
        status: readResult.status === 'ok' ? 'unavailable' : readResult.status,
        reason: redactSourceText(readResult.reason ?? 'Source file could not be safely read.'),
        skippedDescriptors: fileDescriptors.length,
      });
      continue;
    }

    filesMaterialized += 1;
    const rawLines = readResult.lines;
    // Redact across the full file once so multiline secrets (e.g. PEM keys) spanning chunk
    // boundaries are never missed.
    const redactedFile = redactSourceLines(rawLines);
    const redactedLines = redactedFile.lines;
    const redactedMask = redactedFile.redactedMask;
    const sourceFileHash = options.fileHashes?.[file] ?? null;

    const fileChunks: SourceChunk[] = [];
    for (const desc of fileDescriptors) {
      const startIdx = Math.max(0, desc.span.startLine - 1);
      const endIdx = Math.min(rawLines.length, desc.span.endLine);
      if (startIdx >= endIdx) continue;

      const sliced = sliceSpanLinesWithRedaction(
        rawLines,
        redactedLines,
        redactedMask,
        desc.span,
      );
      if (sliced.rawSlice.length === 0) continue;

      const bounded = applyExplicitBounds(
        sliced.rawSlice,
        sliced.redactedSlice,
        desc,
        maxLines,
        maxChars,
      );

      const redacted = bounded.rawText !== bounded.text;
      const contentHash = createHash('sha256').update(bounded.text, 'utf8').digest('hex');

      const nodeIds = new Set<string>(desc.graphNodeIds);
      if (graphIndex) {
        attachSnapshotNodes(nodeIds, graphIndex, file, bounded.span, desc.completeness);
      }

      fileChunks.push({
        schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
        id: desc.id,
        file: desc.file,
        kind: desc.kind,
        symbolName: desc.symbolName,
        enclosingSymbol: desc.enclosingSymbol,
        span: bounded.span,
        text: bounded.text,
        contentHash,
        sourceFileHash,
        graphNodeIds: [...nodeIds].sort((a, b) => a.localeCompare(b)),
        parentChunkId: desc.parentChunkId,
        childChunkIds: [...desc.childChunkIds],
        completeness: bounded.completeness,
        oversized: bounded.oversized,
        ...(bounded.originalSpan ? { originalSpan: bounded.originalSpan } : {}),
        redacted,
        untrustedSourceData: true,
      });
    }

    // Filter parent/child links to IDs actually materialized so callers never see dangling links.
    const presentIds = new Set(fileChunks.map((c) => c.id));
    for (const chunk of fileChunks) {
      if (chunk.parentChunkId && !presentIds.has(chunk.parentChunkId)) {
        chunk.parentChunkId = null;
      }
      chunk.childChunkIds = chunk.childChunkIds.filter((cid) => presentIds.has(cid));
    }

    chunks.push(...fileChunks);
  }

  chunks.sort(compareChunkDescriptors);

  const byKind: Record<string, number> = {};
  const byCompleteness: Record<SourceChunkCompleteness, number> = {
    complete: 0,
    'decomposed-header': 0,
    'truncated-oversized': 0,
  };
  let oversizedChunks = 0;
  let redactedChunks = 0;

  for (const chunk of chunks) {
    byKind[chunk.kind] = (byKind[chunk.kind] ?? 0) + 1;
    byCompleteness[chunk.completeness] += 1;
    if (chunk.oversized) oversizedChunks += 1;
    if (chunk.redacted) redactedChunks += 1;
  }

  return {
    schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
    chunks,
    issues,
    summary: {
      totalChunks: chunks.length,
      filesAnalyzed: options.filesAnalyzed ?? sortedFiles.length,
      filesMaterialized,
      filesSkipped: issues.length,
      byKind,
      byCompleteness,
      oversizedChunks,
      redactedChunks,
    },
  };
}

/**
 * Single-pass project AST chunk extraction:
 * reuses `resolveScanLayout`, `analyzeStructure(..., { includeChunks: true })`,
 * and `createProjectSourceProvider` (strict freshness, boundary, sensitive-file, and size safety).
 */
export function extractProjectSourceChunks(
  options: ExtractProjectSourceChunksOptions,
): SourceChunkExtractionResult {
  const layout = resolveScanLayout(options);
  const structure = analyzeStructure(
    {
      projectRoot: layout.projectRoot,
      frontendRoot: layout.frontendRoot,
      ...(layout.tsconfigPath ? { tsconfigPath: layout.tsconfigPath } : {}),
    },
    {
      includeChunks: true,
      ...(options.chunkOptions ? { chunkOptions: options.chunkOptions } : {}),
    },
  );

  const filesAnalyzed = structure.fileHashes ? Object.keys(structure.fileHashes).length : 0;
  const descriptors = [...(structure.chunks ?? [])];
  const fileHashes: Record<string, string> = { ...(structure.fileHashes ?? {}) };

  const backendFw = detectConfiguredBackendFramework(
    layout.projectRoot,
    options.config.backend.root,
    options.config.backend.framework,
  );
  if (backendFw === 'aspnet-core' && options.config.backend.root) {
    const backendRoot = path.resolve(layout.projectRoot, options.config.backend.root);
    const aspnet = analyzeAspNetCore({
      projectRoot: layout.projectRoot,
      backendRoot,
      csharpAnalyzer: options.config.backend.csharpAnalyzer ?? 'auto',
      features: ['chunks', 'endpoints'],
    });
    for (const rel of aspnet.filesScanned) {
      if (!fileHashes[rel]) {
        try {
          fileHashes[rel] = createHash('sha256')
            .update(fs.readFileSync(path.resolve(layout.projectRoot, rel)))
            .digest('hex');
        } catch {
          // skip unreadable — materialize will record issues
        }
      }
    }
    if (aspnet.analyzerMode === 'roslyn-semantic' && aspnet.roslyn?.chunks.length) {
      descriptors.push(...mapRoslynChunksToDescriptors(aspnet.roslyn.chunks));
    }
  }

  const provider =
    options.sourceProvider ??
    createProjectSourceProvider({
      projectRoot: layout.projectRoot,
      fileHashes,
      requireFreshHash: Object.keys(fileHashes).length > 0,
      ...(options.maxFileBytes !== undefined ? { maxFileBytes: options.maxFileBytes } : {}),
      ...(options.maxTotalBytes !== undefined ? { maxTotalBytes: options.maxTotalBytes } : {}),
    });

  return materializeSourceChunks(descriptors, {
    sourceProvider: provider,
    fileHashes,
    ...(options.graphSnapshot ? { graphSnapshot: options.graphSnapshot } : {}),
    ...(options.chunkOptions?.maxChunkLines !== undefined
      ? { maxChunkLines: options.chunkOptions.maxChunkLines }
      : {}),
    ...(options.chunkOptions?.maxChunkChars !== undefined
      ? { maxChunkChars: options.chunkOptions.maxChunkChars }
      : {}),
    filesAnalyzed: Object.keys(fileHashes).length || filesAnalyzed,
  });
}

function sliceSpanLinesWithRedaction(
  rawLines: readonly string[],
  fullRedactedLines: readonly string[],
  fullRedactedMask: readonly boolean[],
  span: SourceChunkSpan,
): { rawSlice: string[]; redactedSlice: string[] } {
  const startIdx = Math.max(0, span.startLine - 1);
  const endIdx = Math.min(rawLines.length, span.endLine);
  const rawSlice: string[] = [];
  const redactedSlice: string[] = [];

  for (let idx = startIdx; idx < endIdx; idx += 1) {
    const rawLine = rawLines[idx] ?? '';
    const isFirst = idx === startIdx;
    const isLast = idx === endIdx - 1;
    const sliceStart = isFirst ? Math.max(0, span.startColumn - 1) : 0;
    const sliceEnd = isLast ? Math.min(rawLine.length, span.endColumn) : rawLine.length;
    const exactRaw = rawLine.slice(sliceStart, Math.max(sliceStart, sliceEnd));
    rawSlice.push(exactRaw);

    if (!fullRedactedMask[idx]) {
      redactedSlice.push(exactRaw);
      continue;
    }

    const fullRedacted = fullRedactedLines[idx] ?? '';
    // Preserve full-file multiline PEM private-key redaction across chunk boundaries.
    if (fullRedacted === '[redacted-private-key]') {
      redactedSlice.push('[redacted-private-key]');
      continue;
    }

    // For single-line non-PEM redactions, redact the exact column slice so same-line
    // sibling declarations keep column-exact text without leaking across boundaries.
    const isFullLine = sliceStart === 0 && sliceEnd >= rawLine.length;
    if (isFullLine) {
      redactedSlice.push(fullRedacted);
    } else {
      redactedSlice.push(redactSourceLines([exactRaw]).lines[0] ?? exactRaw);
    }
  }

  return { rawSlice, redactedSlice };
}

function applyExplicitBounds(
  rawSlice: readonly string[],
  redactedSlice: readonly string[],
  desc: AstChunkDescriptor,
  maxLines: number,
  maxChars: number,
): {
  span: SourceChunkSpan;
  text: string;
  rawText: string;
  completeness: SourceChunkCompleteness;
  oversized: boolean;
  originalSpan?: SourceChunkSpan;
} {
  const fullText = redactedSlice.join('\n');
  const fullRaw = rawSlice.join('\n');

  if (
    desc.completeness !== 'truncated-oversized' &&
    redactedSlice.length <= maxLines &&
    fullText.length <= maxChars
  ) {
    return {
      span: desc.span,
      text: fullText,
      rawText: fullRaw,
      completeness: desc.completeness,
      oversized: desc.oversized,
      ...(desc.originalSpan ? { originalSpan: desc.originalSpan } : {}),
    };
  }

  // Explicit bounded cap: retain whole lines up to maxLines and maxChars without silent loss.
  const retainedRedacted: string[] = [];
  const retainedRaw: string[] = [];
  let charCount = 0;

  for (let i = 0; i < redactedSlice.length && i < maxLines; i += 1) {
    const line = redactedSlice[i]!;
    const rawLine = rawSlice[i]!;
    const added = line.length + (i > 0 ? 1 : 0);
    if (i > 0 && charCount + added > maxChars) break;
    if (i === 0 && line.length > maxChars) {
      retainedRedacted.push(line.slice(0, maxChars));
      retainedRaw.push(rawLine.slice(0, maxChars));
      break;
    }
    retainedRedacted.push(line);
    retainedRaw.push(rawLine);
    charCount += added;
  }

  const endLine = desc.span.startLine + Math.max(0, retainedRedacted.length - 1);
  const lastLine = retainedRedacted[retainedRedacted.length - 1] ?? '';
  const endColumn =
    retainedRedacted.length <= 1
      ? desc.span.startColumn + Math.max(0, lastLine.length - 1)
      : Math.max(1, lastLine.length);
  const boundedSpan: SourceChunkSpan = {
    startLine: desc.span.startLine,
    startColumn: desc.span.startColumn,
    endLine,
    endColumn,
  };

  return {
    span: boundedSpan,
    text: retainedRedacted.join('\n'),
    rawText: retainedRaw.join('\n'),
    completeness: 'truncated-oversized',
    oversized: true,
    originalSpan: desc.originalSpan ?? desc.span,
  };
}

interface GraphAttachmentIndex {
  nodesByFile: Map<
    string,
    Array<{ id: string; line: number; column: number | null; type: GraphNode['type'] }>
  >;
  callToOperations: Map<string, string[]>;
}

function buildGraphAttachmentIndex(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
): GraphAttachmentIndex {
  const nodesByFile = new Map<
    string,
    Array<{ id: string; line: number; column: number | null; type: GraphNode['type'] }>
  >();
  for (const node of nodes) {
    if (node.type === 'MODULE' || node.type === 'API_OPERATION') continue;
    const file =
      typeof node.filePath === 'string'
        ? node.filePath
        : typeof node.metadata?.file === 'string'
          ? node.metadata.file
          : null;
    const line =
      typeof node.location?.line === 'number'
        ? node.location.line
        : typeof node.metadata?.line === 'number'
          ? node.metadata.line
          : null;
    const column =
      typeof node.location?.column === 'number'
        ? node.location.column
        : typeof node.metadata?.column === 'number'
          ? node.metadata.column
          : null;
    if (!file || line === null) continue;
    const list = nodesByFile.get(file);
    const entry = { id: node.id, line, column, type: node.type };
    if (list) list.push(entry);
    else nodesByFile.set(file, [entry]);
  }

  const callToOperations = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.type !== 'CONSUMES_API') continue;
    // Stored direction in @fssync/core is API_OPERATION -> API_CALL.
    const isOpSource = edge.source.startsWith('operation:');
    const callId = isOpSource ? edge.target : edge.source;
    const opId = isOpSource ? edge.source : edge.target;
    const list = callToOperations.get(callId);
    if (list) list.push(opId);
    else callToOperations.set(callId, [opId]);
  }

  return { nodesByFile, callToOperations };
}

function attachSnapshotNodes(
  target: Set<string>,
  index: GraphAttachmentIndex,
  file: string,
  span: SourceChunkSpan,
  completeness: SourceChunkCompleteness,
): void {
  const fileNodes = index.nodesByFile.get(file);
  if (!fileNodes) return;
  for (const node of fileNodes) {
    if (node.line < span.startLine || node.line > span.endLine) continue;
    if (node.column !== null) {
      if (node.line === span.startLine && node.column < span.startColumn) continue;
      if (node.line === span.endLine && node.column > span.endColumn) continue;
    }
    // Decomposed headers keep only their own symbol node (already attached from StructureNode)
    // and any API call occurring directly within the header lines.
    if (completeness === 'decomposed-header' && node.type !== 'API_CALL') continue;
    target.add(node.id);
    if (node.type === 'API_CALL') {
      const ops = index.callToOperations.get(node.id);
      if (ops) {
        for (const opId of ops) target.add(opId);
      }
    }
  }
}
