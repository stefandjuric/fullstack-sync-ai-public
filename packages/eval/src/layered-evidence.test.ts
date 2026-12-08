import { createHash } from 'node:crypto';
import {
  SOURCE_CHUNK_SCHEMA_VERSION,
  type ProjectGraphSnapshot,
  type SourceChunk,
} from '@fssync/core';
import { buildBm25Index } from '@fssync/retrieval';
import { describe, expect, it } from 'vitest';
import { createBm25LexicalStrategy } from './bm25-strategy.js';
import { evaluateLayeredEvidence } from './layered-evidence.js';
import { evaluateStrategyResult } from './metrics.js';
import type { EvalTask } from './types.js';
import { operationUnit, snapshotUnitSet, symbolUnit } from './units.js';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

describe('layered evidence metrics (F8.18)', () => {
  const fnText =
    'export function searchItems(query: string) { return fetch(`/api/items?q=${query}`); }';
  const fnChunk: SourceChunk = {
    schemaVersion: SOURCE_CHUNK_SCHEMA_VERSION,
    id: 'chunk:src/search.ts:function:searchItems:1:1-1:84',
    file: 'src/search.ts',
    kind: 'function',
    symbolName: 'searchItems',
    enclosingSymbol: null,
    span: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 84 },
    text: fnText,
    contentHash: sha256(fnText),
    sourceFileHash: sha256('file:src/search.ts'),
    graphNodeIds: ['function:src/search.ts:1:1:searchItems'],
    parentChunkId: null,
    childChunkIds: [],
    completeness: 'complete',
    oversized: false,
    redacted: false,
    untrustedSourceData: true,
  };

  const snapshot: ProjectGraphSnapshot = {
    schemaVersion: '1.1.0',
    analysisDurationMs: 1,
    nodeCount: 2,
    edgeCount: 0,
    linkedCalls: 0,
    nodes: [
      {
        id: 'function:src/search.ts:1:1:searchItems',
        type: 'FUNCTION',
        name: 'searchItems',
        filePath: 'src/search.ts',
        location: { file: 'src/search.ts', line: 1, column: 1 },
        metadata: {},
      },
      {
        id: 'operation:GET /api/items',
        type: 'API_OPERATION',
        name: 'GET /api/items',
        metadata: {},
      },
    ],
    edges: [],
    diagnostics: [],
    omissions: [],
    diagnosticCounts: {
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 0,
      unknown: 0,
    },
    fileHashes: {
      'src/search.ts': sha256('file:src/search.ts'),
    },
    symbolSpans: [
      {
        nodeId: 'function:src/search.ts:1:1:searchItems',
        file: 'src/search.ts',
        line: 1,
        column: 1,
        endLine: 1,
        endColumn: 84,
      },
    ],
  };

  const task: EvalTask = {
    id: 'layered-bm25-task',
    title: 'Search items',
    summary: 'Search items function and API.',
    query: {
      description: 'search items query',
      direction: 'dependencies',
      maxDepth: 2,
      relation: 'semantic',
    },
    relevant: [
      {
        unitId: symbolUnit('src/search.ts', 'searchItems'),
        kind: 'symbol',
        provenance: 'verified-graph',
        basis: 'src/search.ts#searchItems',
      },
      {
        unitId: operationUnit('GET', '/api/items'),
        kind: 'operation',
        provenance: 'verified-graph',
        basis: 'GET /api/items',
      },
    ],
    candidates: [],
    irrelevant: [],
    incompleteLabelsNote: 'Synthetic F8.18 regression fixture.',
  };

  it('scores BM25 source fragments without treating empty rankedItems as zero source retention', () => {
    const bm25Index = buildBm25Index([fnChunk]);
    const strategy = createBm25LexicalStrategy({ index: bm25Index });
    const result = strategy.retrieve({
      snapshot,
      operations: [],
      task,
      characterBudget: 8000,
    });

    expect(result.rankedItems).toEqual([]);
    expect(result.returnedOperationUnits).toEqual([]);
    expect(result.snippetTelemetry?.retained).toBeGreaterThan(0);

    const snapshotUnits = snapshotUnitSet(snapshot, [
      { method: 'GET', path: '/api/items', operationId: null, parameters: [], requestBodyRequired: null, responseStatuses: [] },
    ]);
    const layered = evaluateLayeredEvidence({ task, result, snapshot, snapshotUnits });

    // Metadata channels remain zero for pure BM25.
    expect(layered.symbolDiscovery).toMatchObject({ retained: 0, expected: 1 });
    expect(layered.apiContractRetention).toMatchObject({ retained: 0, expected: 1 });
    expect(layered.graphRelationshipRetention).toMatchObject({ retained: 0, expected: 1 });

    // Source implementation is retained via snippet overlap + symbol name in code.
    expect(layered.exactSourceFragmentRetention.retained).toBe(1);
    expect(layered.exactSourceFragmentRetention.expected).toBe(1);
    expect(layered.completeImplementationEvidence.retained).toBe(1);
    expect(layered.sourceOnlySymbolCount).toBe(1);
    expect(layered.metadataOnlySymbolCount).toBe(0);

    const metrics = evaluateStrategyResult({
      task,
      result,
      snapshotUnits,
      snapshot,
    });
    expect(metrics.relevantRetrievedCount).toBe(0);
    expect(metrics.layeredEvidence?.exactSourceFragmentRetention.retained).toBe(1);
  });

  it('does not count graph metadata as source implementation evidence', () => {
    const result = {
      strategyId: 'compact-metadata',
      strategyLabel: 'metadata',
      characterBudget: 8000,
      rankedItems: [
        {
          unitId: symbolUnit('src/search.ts', 'searchItems'),
          kind: 'symbol' as const,
          rank: 1,
          distance: 0,
          isSeed: true,
          hasEvidence: true,
          evidenceCount: 1,
        },
      ],
      returnedOperationUnits: [operationUnit('GET', '/api/items')],
      returnedDiagnosticUnits: [],
      returnedNodeCount: 1,
      returnedDiagnosticCount: 0,
      globalDiagnosticCount: 0,
      ambiguousSeedCount: 0,
      missingSeedCount: 0,
      boundedByDepth: false,
      unretrievedBeyondDepth: 0,
      budgetTruncated: false,
      omittedByBudget: {
        nodes: 0,
        relationships: 0,
        diagnostics: 0,
        operations: 0,
        analysisOmissions: 0,
      },
      serializedCharacters: 100,
      utf8Bytes: 100,
      rawPayload: {},
    };

    const snapshotUnits = snapshotUnitSet(snapshot);
    const layered = evaluateLayeredEvidence({ task, result, snapshot, snapshotUnits });
    expect(layered.symbolDiscovery.retained).toBe(1);
    expect(layered.apiContractRetention.retained).toBe(1);
    expect(layered.exactSourceFragmentRetention.retained).toBe(0);
    expect(layered.completeImplementationEvidence.retained).toBe(0);
    expect(layered.metadataOnlySymbolCount).toBe(1);
    expect(layered.sourceOnlySymbolCount).toBe(0);
  });
});
