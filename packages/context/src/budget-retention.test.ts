import type { GraphEdge, GraphNode, ProjectGraphSnapshot } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import { assembleTaskContext } from './assemble.js';
import { scoreBudgetRetention, type TaskRelevance } from './budget-retention.js';

/**
 * Live user-level MCP observation for SavedPage semantic dependencies at
 * maxDepth 4. The retrieval algorithm was not changed to produce it.
 */
const SAVED_PAGE_LIVE = {
  file: 'apps/web/src/features/bookmarks/SavedPage.tsx',
  direction: 'dependencies',
  relation: 'semantic',
  maxDepth: 4,
  withinDepth: 59,
  beyondDepth: 12,
  budgets: {
    8000: {
      characters: 7696,
      nodes: 5,
      omittedNodes: 54,
      omittedRelationships: 54,
      diagnostics: 0,
      operations: 0,
    },
    16000: {
      characters: 14776,
      nodes: 10,
      omittedNodes: 49,
      omittedRelationships: 49,
      diagnostics: 0,
      operations: 0,
    },
    32000: {
      characters: 31839,
      nodes: 21,
      omittedNodes: 38,
      omittedRelationships: 38,
      diagnostics: 0,
      operations: 0,
    },
    262144: {
      characters: 119772,
      nodes: 59,
      omittedNodes: 0,
      omittedRelationships: 0,
      diagnostics: 21,
      operations: 4,
    },
  },
} as const;

const RELEVANT: TaskRelevance = {
  operations: ['GET /api/items'],
  nodeNames: ['loadItems'],
  diagnostics: ['web/src/api.ts:4'],
};

describe('budget retention baseline', () => {
  it('records the live SavedPage 16000 observation', () => {
    const observed = SAVED_PAGE_LIVE.budgets[16000];
    expect(observed).toEqual({
      characters: 14776,
      nodes: 10,
      omittedNodes: 49,
      omittedRelationships: 49,
      diagnostics: 0,
      operations: 0,
    });
    expect(SAVED_PAGE_LIVE.beyondDepth).toBe(12);
    expect(observed.nodes + observed.omittedNodes).toBe(SAVED_PAGE_LIVE.withinDepth);
    expect(SAVED_PAGE_LIVE.budgets[8000].nodes + SAVED_PAGE_LIVE.budgets[8000].omittedNodes).toBe(
      59,
    );
    expect(SAVED_PAGE_LIVE.budgets[32000].operations).toBe(0);
    expect(SAVED_PAGE_LIVE.budgets[32000].diagnostics).toBe(0);
    expect(SAVED_PAGE_LIVE.budgets[262144].operations).toBe(4);
    expect(SAVED_PAGE_LIVE.budgets[262144].diagnostics).toBe(21);
  });

  it('keeps a nearby render and drops the relevant operation and diagnostic', () => {
    const full = assemble(200_000);
    const tight = assemble(full.retrieval.serializedCharacters - 2_500);
    const scored = scoreBudgetRetention(tight, RELEVANT);
    expect(scored.budgetTruncated).toBe(true);
    expect(scored.missingOperations).toEqual(['GET /api/items']);
    expect(scored.retainedOperations).toEqual([]);
    expect(scored.missingRelevantDiagnostics).toEqual(['web/src/api.ts:4']);
    expect(scored.proximateNodes).toContain('Button');
    expect(scored.nearestRetrievedDistance).toBe(1);
    expect(scored.farthestRetrievedDistance).toBeLessThan(
      scoreBudgetRetention(full, RELEVANT).farthestRetrievedDistance ?? 0,
    );
  });

  it('retains the operation and diagnostic when the budget holds the whole walk', () => {
    const scored = scoreBudgetRetention(assemble(200_000), RELEVANT);
    expect(scored.budgetTruncated).toBe(false);
    expect(scored.retainedOperations).toEqual(['GET /api/items']);
    expect(scored.retainedRelevantNodes).toEqual(['loadItems']);
    expect(scored.retainedRelevantDiagnostics).toEqual(['web/src/api.ts:4']);
    expect(scored.proximateNodes).toContain('Button');
    expect(scored.nearestRetrievedDistance).toBe(1);
    expect(scored.farthestRetrievedDistance).toBe(4);
  });
});

function assemble(characterBudget: number) {
  return assembleTaskContext(
    fixture(),
    {
      symbols: ['SavedPage'],
      direction: 'dependencies',
      relation: 'semantic',
      maxDepth: 4,
      characterBudget,
    },
    {
      operations: [
        {
          method: 'GET',
          path: '/api/items',
          operationId: 'ListItems',
          parameters: [],
          requestBodyRequired: null,
          responseStatuses: ['200'],
        },
      ],
    },
  );
}

function fixture(): ProjectGraphSnapshot {
  const page = 'web/src/SavedPage.tsx';
  const ui = 'web/src/ui.tsx';
  const api = 'web/src/api.ts';
  const nodes = [
    node('component:SavedPage', 'REACT_COMPONENT', 'SavedPage', page, 1),
    node('component:Button', 'REACT_COMPONENT', 'Button', ui, 1),
    node('function:queryFn', 'FUNCTION', 'queryFn', page, 8),
    node('function:loadItems', 'FUNCTION', 'loadItems', api, 2),
    node('call:items', 'API_CALL', 'GET /api/items', api, 4),
    node('operation:GET /api/items', 'API_OPERATION', 'GET /api/items'),
  ];
  const edges: GraphEdge[] = [
    edge('component:Button', 'component:SavedPage', 'RENDERS', ['jsx Button']),
    edge('function:queryFn', 'component:SavedPage', 'ENCLOSED_BY'),
    edge('function:loadItems', 'function:queryFn', 'CALLS'),
    edge('call:items', 'function:loadItems', 'CALLS'),
    edge('operation:GET /api/items', 'call:items', 'CONSUMES_API', [
      `CONTRACT-EVIDENCE-${'y'.repeat(2_000)}`,
    ]),
  ];
  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 1,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    linkedCalls: 1,
    nodes,
    edges,
    omissions: [],
    diagnostics: [
      {
        source: 'structure',
        file: api,
        line: 4,
        column: 1,
        reason: 'unresolved-callee',
        detail: `LONG-RELEVANT-DIAGNOSTIC ${'x'.repeat(400)}`,
        classification: 'unresolved-local',
        classificationEvidence: ['local call'],
      },
    ],
    diagnosticCounts: {
      'framework-boundary': 0,
      'external-boundary': 0,
      'unsupported-pattern': 0,
      'unresolved-local': 1,
      unknown: 0,
    },
    symbolSpans: [
      { nodeId: 'function:loadItems', file: api, line: 2, column: 1, endLine: 6, endColumn: 1 },
    ],
  };
}

function node(
  id: string,
  type: GraphNode['type'],
  name: string,
  filePath?: string,
  line?: number,
): GraphNode {
  return {
    id,
    type,
    name,
    ...(filePath ? { filePath, location: { line: line ?? 1, column: 1 } } : {}),
  };
}

function edge(
  source: string,
  target: string,
  type: GraphEdge['type'],
  evidence?: string[],
): GraphEdge {
  return { source, target, type, ...(evidence ? { evidence } : {}) };
}
