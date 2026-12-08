import type { AstChunkDescriptor, SourceChunkKind } from '@fssync/react-analyzer';
import { SOURCE_CHUNK_SCHEMA_VERSION } from '@fssync/react-analyzer';
import type { RoslynAnalyzerResponse } from './roslyn-protocol.js';

/**
 * Maps Roslyn analyzer chunk records into AST chunk descriptors for the shared
 * SourceChunk materialization pipeline (redaction, freshness, budget).
 */
export function mapRoslynChunksToDescriptors(
  chunks: RoslynAnalyzerResponse['chunks'],
  graphNodeIdsBySymbol?: ReadonlyMap<string, readonly string[]>,
): AstChunkDescriptor[] {
  const parentIds = new Set(chunks.map((c) => c.id));
  const childrenByParent = new Map<string, string[]>();
  for (const chunk of chunks) {
    if (chunk.parentChunkId && parentIds.has(chunk.parentChunkId)) {
      const list = childrenByParent.get(chunk.parentChunkId) ?? [];
      list.push(chunk.id);
      childrenByParent.set(chunk.parentChunkId, list);
    }
  }

  return chunks
    .map((chunk) => {
      const kind = mapKind(chunk.kind);
      const symbolName = chunk.symbol ?? null;
      const graphNodeIds = [
        ...new Set([
          ...(symbolName ? (graphNodeIdsBySymbol?.get(symbolName) ?? []) : []),
          ...(symbolName ? (graphNodeIdsBySymbol?.get(symbolName.split('.').pop() ?? '') ?? []) : []),
        ]),
      ].sort((a, b) => a.localeCompare(b));

      const endLine = chunk.span.endLine ?? chunk.span.line;
      const endColumn = chunk.span.endColumn ?? chunk.span.column;
      const descriptor: AstChunkDescriptor = {
        schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
        id: chunk.id.startsWith('csharp-chunk:') ? chunk.id : `csharp-chunk:${chunk.id}`,
        file: chunk.span.file,
        kind,
        symbolName,
        enclosingSymbol: chunk.parentChunkId
          ? (chunks.find((c) => c.id === chunk.parentChunkId)?.symbol ?? null)
          : null,
        span: {
          startLine: chunk.span.line,
          startColumn: chunk.span.column,
          endLine,
          endColumn,
        },
        graphNodeIds,
        parentChunkId: chunk.parentChunkId && parentIds.has(chunk.parentChunkId) ? chunk.parentChunkId : null,
        childChunkIds: [...(childrenByParent.get(chunk.id) ?? [])].sort((a, b) => a.localeCompare(b)),
        completeness: chunk.truncated ? 'truncated-oversized' : 'complete',
        oversized: Boolean(chunk.truncated),
      };
      return descriptor;
    })
    .sort((a, b) => a.file.localeCompare(b.file) || a.span.startLine - b.span.startLine || a.id.localeCompare(b.id));
}

function mapKind(kind: string): SourceChunkKind {
  switch (kind) {
    case 'type':
      return 'csharp-type';
    case 'constructor':
    case 'method':
      return 'csharp-method';
    case 'property':
      return 'csharp-property';
    case 'endpoint-handler':
      return 'csharp-endpoint';
    case 'validation-rule':
      return 'csharp-validation';
    case 'ef-configuration':
      return 'csharp-ef-config';
    case 'test-method':
      return 'csharp-test';
    case 'business-rule-block':
      return 'csharp-business-rule';
    default:
      return 'csharp-method';
  }
}
