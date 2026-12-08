import type { GraphChunkIndex, GraphNode, SourceChunkIssue } from '@fssync/core';
import {
  retrieveGraphAssistedChunks,
  validateExperimentalChunkEnvelope,
  type ExperimentalChunkRetrievalOptions,
} from '@fssync/context';
import type {
  CanonicalUnitId,
  RetrievalStrategy,
  RetrievedItem,
  ReturnedSourceSnippet,
  StrategyInput,
  StrategyResult,
  StrategySnippetTelemetry,
} from './types.js';
import { contractToUnitId, diagnosticUnit, nodeToUnitId } from './units.js';

const DEFAULT_MAX_OUTPUT_CHARS = 256 * 1024;

export interface ExperimentalChunkStrategyConfig {
  id?: string;
  label?: string;
  index: GraphChunkIndex;
  sourceIssues?: readonly SourceChunkIssue[];
  retrievalOptions?: Omit<ExperimentalChunkRetrievalOptions, 'operations' | 'sourceIssues'>;
}

/**
 * Experimental offline `RetrievalStrategy` wrapping `retrieveGraphAssistedChunks`.
 *
 * IR metrics (`rankedItems`) are computed strictly over the envelope's retained graph
 * nodes, operations, and diagnostics (the units judged in `synprivx-f6-3d-v2`), while
 * behavioral source-evidence metrics (`snippetTelemetry`) are evaluated over the
 * verbatim AST chunks retained within the exact serialized character budget.
 */
export function createGraphAssistedChunkStrategy(
  config: ExperimentalChunkStrategyConfig,
): RetrievalStrategy {
  const id = config.id ?? 'experimental-graph-chunks';
  const label = config.label ?? 'Experimental graph-assisted AST chunks (F6.4a.3)';

  return {
    id,
    label,
    supportsBudget: true,
    retrieve(input: StrategyInput): StrategyResult {
      const budget = input.characterBudget ?? DEFAULT_MAX_OUTPUT_CHARS;
      const envelope = retrieveGraphAssistedChunks(
        input.snapshot,
        config.index,
        {
          ...(input.task.query.description ? { description: input.task.query.description } : {}),
          ...(input.task.query.nodeIds ? { nodeIds: input.task.query.nodeIds } : {}),
          ...(input.task.query.symbols ? { symbols: input.task.query.symbols } : {}),
          ...(input.task.query.files ? { files: input.task.query.files } : {}),
          ...(input.task.query.operations ? { operations: input.task.query.operations } : {}),
          direction: input.task.query.direction,
          maxDepth: input.task.query.maxDepth,
          relation: input.task.query.relation,
          ...(input.task.query.edgeType ? { edgeType: input.task.query.edgeType } : {}),
          ...(input.task.query.classifications
            ? { classifications: input.task.query.classifications }
            : {}),
          characterBudget: budget,
        },
        {
          operations: input.operations,
          ...(config.sourceIssues ? { sourceIssues: config.sourceIssues } : {}),
          maxSerializedChars: Math.max(DEFAULT_MAX_OUTPUT_CHARS, budget),
          ...config.retrievalOptions,
        },
      );

      const integrityCheck = validateExperimentalChunkEnvelope(
        envelope,
        config.retrievalOptions?.maxUtf8Bytes !== undefined
          ? { maxUtf8Bytes: config.retrievalOptions.maxUtf8Bytes }
          : undefined,
      );
      const resolveFile = (ref: string | null): string | undefined =>
        ref ? (envelope.files[ref] ?? ref) : undefined;

      // Edge counts per node ref for static evidence reporting.
      const edgeCountByRef = new Map<string, number>();
      for (const [src, , dst] of envelope.edges) {
        edgeCountByRef.set(src, (edgeCountByRef.get(src) ?? 0) + 1);
        edgeCountByRef.set(dst, (edgeCountByRef.get(dst) ?? 0) + 1);
      }

      const rankedItems: RetrievedItem[] = [];
      const seedUnitIds: CanonicalUnitId[] = [];
      const seenSeedUnits = new Set<CanonicalUnitId>();

      for (const node of envelope.nodes) {
        const [ref, type, name, fileRef, , distance, isSeedNum] = node;
        const filePath = resolveFile(fileRef);
        const mapped = nodeToUnitId({
          id: `${type.toLowerCase()}:${filePath ?? ''}:${name}`,
          type: type as GraphNode['type'],
          name,
          ...(filePath ? { filePath } : {}),
        });
        const isSeed = isSeedNum === 1;
        if (isSeed && !seenSeedUnits.has(mapped.unitId)) {
          seenSeedUnits.add(mapped.unitId);
          seedUnitIds.push(mapped.unitId);
        }
        const evidenceCount = edgeCountByRef.get(ref) ?? 0;
        rankedItems.push({
          unitId: mapped.unitId,
          kind: mapped.kind,
          rank: rankedItems.length + 1,
          distance,
          isSeed,
          hasEvidence: isSeed || evidenceCount > 0,
          evidenceCount,
          nodeId: ref,
        });
      }

      const returnedOperationUnits = envelope.operations.map((op) => contractToUnitId(op));
      for (const opUnit of returnedOperationUnits) {
        rankedItems.push({
          unitId: opUnit,
          kind: 'operation',
          rank: rankedItems.length + 1,
          distance: null,
          hasEvidence: true,
          evidenceCount: 1,
        });
      }

      const returnedDiagnosticUnits: CanonicalUnitId[] = [];
      for (const diag of envelope.diagnostics) {
        const [fRef, ln, , reason, cls, owner] = diag;
        const file = resolveFile(fRef) ?? fRef;
        const unitId = diagnosticUnit(file, ln, reason);
        returnedDiagnosticUnits.push(unitId);
        rankedItems.push({
          unitId,
          kind: 'diagnostic',
          rank: rankedItems.length + 1,
          distance: null,
          hasEvidence: owner !== null || cls !== null,
          evidenceCount: owner !== null ? 1 : 0,
        });
      }

      const snippets: ReturnedSourceSnippet[] = envelope.chunks.map((chunk) => ({
        file: resolveFile(chunk.f) ?? chunk.f,
        startLine: chunk.span[0],
        endLine: chunk.span[2],
        status:
          chunk.st === 'complete'
            ? 'complete'
            : chunk.st === 'decomposed-header'
              ? 'decomposed-header'
              : 'truncated-lines',
        redacted: chunk.red === true,
        code: chunk.text,
      }));

      const issues = envelope.indexDiagnostics.sourceIssues;
      const snippetTelemetry: StrategySnippetTelemetry = {
        requested: true,
        candidates: envelope.retrieval.chunkSummary.candidates,
        retained: envelope.retrieval.chunkSummary.retained,
        omittedByBudget: envelope.retrieval.chunkSummary.omittedByBudget,
        omittedByOverlap: envelope.retrieval.chunkSummary.omittedByOverlap,
        unavailable: issues.filter((i) => i.status === 'unavailable').length,
        stale: issues.filter((i) => i.status === 'stale').length,
        rejected: issues.filter((i) => i.status.startsWith('rejected-')).length,
        redacted: envelope.chunks.filter((c) => c.red === true).length,
        missing: issues.filter((i) => i.status === 'missing').length,
        snippets,
      };

      const serialized = JSON.stringify(envelope);

      return {
        strategyId: id,
        strategyLabel: label,
        characterBudget: budget,
        seedUnitIds,
        rankedItems,
        returnedOperationUnits,
        returnedDiagnosticUnits,
        returnedNodeCount: envelope.nodes.length,
        returnedDiagnosticCount: envelope.diagnostics.length,
        globalDiagnosticCount: input.snapshot.diagnostics.length,
        ambiguousSeedCount: envelope.seeds.ambiguous.length,
        missingSeedCount: envelope.seeds.missing.length,
        boundedByDepth: envelope.retrieval.boundedByDepth,
        unretrievedBeyondDepth: envelope.retrieval.unretrievedBeyondDepth,
        budgetTruncated: envelope.retrieval.budgetTruncated,
        omittedByBudget: {
          nodes: envelope.retrieval.omittedByBudget.nodes,
          relationships: envelope.retrieval.omittedByBudget.relationships,
          diagnostics: envelope.retrieval.omittedByBudget.diagnostics,
          operations: envelope.retrieval.omittedByBudget.operations,
          analysisOmissions: envelope.retrieval.omittedByBudget.analysisOmissions,
          snippets: envelope.retrieval.omittedByBudget.chunks,
        },
        integrityCheck,
        snippetTelemetry,
        serializedCharacters: serialized.length,
        utf8Bytes: Buffer.byteLength(serialized, 'utf8'),
        serializedPayload: serialized,
        rawPayload: envelope,
      };
    },
  };
}
