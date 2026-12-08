import {
  assembleBm25Context,
  validateBm25Envelope,
  type Bm25Index,
  type Bm25SearchFilters,
} from '@fssync/retrieval';
import type {
  EvalTask,
  RetrievalStrategy,
  ReturnedSourceSnippet,
  StrategyInput,
  StrategyResult,
  StrategySnippetTelemetry,
} from './types.js';

const DEFAULT_MAX_OUTPUT_CHARS = 256 * 1024;

export interface Bm25LexicalStrategyConfig {
  id?: string;
  label?: string;
  index: Bm25Index;
  /**
   * Frozen map from `task.id` -> natural-language query string.
   * When omitted, uses `task.query.description` verbatim (falling back to `task.title`).
   * Ground-truth fragments or expected answers must never be supplied here.
   */
  frozenQueries?: Readonly<Record<string, string>>;
  /** Optional deterministic candidate filter provider (e.g. graph-derived chunk IDs, without score fusion). */
  resolveFilters?: (input: StrategyInput) => Bm25SearchFilters | undefined;
  topK?: number;
  k1?: number;
  b?: number;
}

/**
 * Resolves the frozen natural-language query for a task without touching ground-truth evidence.
 */
export function resolveFrozenBm25Query(
  task: EvalTask,
  frozenQueries?: Readonly<Record<string, string>>,
): string {
  const explicit = frozenQueries?.[task.id];
  if (explicit && explicit.trim().length > 0) return explicit.trim();
  if (task.query.description && task.query.description.trim().length > 0) {
    return task.query.description.trim();
  }
  return task.title.trim();
}

/**
 * Offline `RetrievalStrategy` wrapping pure BM25 lexical retrieval (`assembleBm25Context`).
 *
 * Pure BM25 retrieves AST source chunks only — it does NOT perform graph traversal,
 * OpenAPI operation contract lookup, or static-analysis diagnostic scoping. Accordingly,
 * graph IR items (`rankedItems`, `returnedOperationUnits`, `returnedDiagnosticUnits`) are
 * intentionally empty so source retrieval metrics stay strictly separated from graph metadata.
 */
export function createBm25LexicalStrategy(config: Bm25LexicalStrategyConfig): RetrievalStrategy {
  const id = config.id ?? 'bm25-lexical';
  const label = config.label ?? 'Pure BM25 lexical retrieval over SourceChunks (F6.4b)';

  return {
    id,
    label,
    supportsBudget: true,
    retrieve(input: StrategyInput): StrategyResult {
      const budget = input.characterBudget ?? DEFAULT_MAX_OUTPUT_CHARS;
      const queryText = resolveFrozenBm25Query(input.task, config.frozenQueries);
      const filters = config.resolveFilters?.(input);

      const envelope = assembleBm25Context(config.index, queryText, {
        characterBudget: budget,
        maxSerializedChars: Math.max(DEFAULT_MAX_OUTPUT_CHARS, budget),
        ...(config.topK !== undefined ? { topK: config.topK } : {}),
        ...(config.k1 !== undefined ? { k1: config.k1 } : {}),
        ...(config.b !== undefined ? { b: config.b } : {}),
        ...(filters ? { filters } : {}),
      });

      const integrityCheck = validateBm25Envelope(envelope);
      const resolveFile = (ref: string): string => envelope.files[ref] ?? ref;

      const snippets: ReturnedSourceSnippet[] = envelope.chunks.map((chunk) => ({
        file: resolveFile(chunk.f),
        startLine: chunk.span[0],
        endLine: chunk.span[2],
        status: chunk.st === 'complete' ? 'complete' : 'truncated-lines',
        redacted: chunk.red === true,
        code: chunk.text,
      }));

      const issues = envelope.indexDiagnostics.sourceIssues;
      const snippetTelemetry: StrategySnippetTelemetry = {
        requested: true,
        candidates: envelope.retrieval.totalMatches,
        retained: envelope.retrieval.retainedChunks,
        omittedByBudget: envelope.retrieval.omittedByBudget,
        omittedByOverlap: envelope.retrieval.omittedByOverlap,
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
        seedUnitIds: [],
        rankedItems: [],
        returnedOperationUnits: [],
        returnedDiagnosticUnits: [],
        returnedNodeCount: 0,
        returnedDiagnosticCount: 0,
        globalDiagnosticCount: input.snapshot.diagnostics.length,
        ambiguousSeedCount: 0,
        missingSeedCount: 0,
        boundedByDepth: false,
        unretrievedBeyondDepth: 0,
        budgetTruncated: envelope.retrieval.budgetTruncated,
        omittedByBudget: {
          nodes: 0,
          relationships: 0,
          diagnostics: 0,
          operations: 0,
          analysisOmissions: 0,
          snippets: envelope.retrieval.omittedByBudget,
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
