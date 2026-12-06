import { performance } from 'node:perf_hooks';
import type { GraphEdge, GraphNode, ProjectGraphSnapshot, SymbolSpan } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import {
  CONTEXT_VERSION,
  TaskContextError,
  assembleTaskContext,
  resolveDiagnosticEvidence,
  resolveNodeProvenance,
  resolveRelationship,
  resolveRelationshipEvidence,
  validateEnvelopeIntegrity,
  type TaskOperationContract,
} from './index.js';

describe('F6.3 context compression, category retention, and budget fitting', () => {
  it('deduplicates shared evidence across multiple edges and diagnostics using stable ev: references', () => {
    const sharedEvidence = `SHARED-EVIDENCE-${'z'.repeat(180)}`;
    const snapshot = checkoutSnapshot({ sharedEvidence });
    const full = assembleTaskContext(
      snapshot,
      {
        symbols: ['CheckoutPage'],
        direction: 'dependencies',
        maxDepth: 4,
        characterBudget: 200_000,
      },
      { operations: checkoutOperations() },
    );

    expect(full.contextVersion).toBe(CONTEXT_VERSION);
    expect(full.graphSchemaVersion).toBe('1.1.0');
    expect(validateEnvelopeIntegrity(full)).toEqual({ valid: true, errors: [] });

    // Shared evidence appears ONCE in the evidence dictionary despite multiple edge & diagnostic references.
    const matchingKeys = Object.entries(full.evidence)
      .filter(([, text]) => text === sharedEvidence)
      .map(([key]) => key);
    expect(matchingKeys).toHaveLength(1);
    const sharedId = matchingKeys[0]!;
    expect(sharedId).toMatch(/^ev:[0-9a-f]{8}$/);

    const relRefs = full.relationships.filter((rel) => rel.evidenceIds.includes(sharedId));
    const diagRefs = full.diagnostics.filter((diag) =>
      diag.classificationEvidenceIds.includes(sharedId),
    );
    expect(relRefs.length).toBeGreaterThanOrEqual(2);
    expect(diagRefs.length).toBeGreaterThanOrEqual(1);

    // Consumer helpers reconstruct full provenance, relationship, and diagnostic evidence losslessly.
    for (const rel of relRefs) {
      expect(resolveRelationshipEvidence(full, rel)).toContain(sharedEvidence);
      expect(resolveRelationship(full, rel).evidence).toContain(sharedEvidence);
    }
    for (const diag of diagRefs) {
      expect(resolveDiagnosticEvidence(full, diag)).toContain(sharedEvidence);
    }
  });

  it('preserves stable evidence, relationship, and node refs across different budgets', () => {
    const snapshot = checkoutSnapshot({});
    const full = assembleTaskContext(
      snapshot,
      {
        symbols: ['CheckoutPage'],
        direction: 'dependencies',
        maxDepth: 4,
        characterBudget: 200_000,
      },
      { operations: checkoutOperations() },
    );
    const tight = assembleTaskContext(
      snapshot,
      { symbols: ['CheckoutPage'], direction: 'dependencies', maxDepth: 4, characterBudget: 8_000 },
      { operations: checkoutOperations() },
    );

    expect(tight.retrieval.budgetTruncated).toBe(true);
    expect(validateEnvelopeIntegrity(tight)).toEqual({ valid: true, errors: [] });

    // Every surviving node, relationship, and evidence entry keeps the exact same stable ref/ID.
    const fullNodeRefById = new Map(full.nodes.map((node) => [node.id, node.ref]));
    for (const node of tight.nodes) {
      expect(node.ref).toBe(fullNodeRefById.get(node.id));
    }
    const fullRelById = new Map(full.relationships.map((rel) => [rel.id, rel]));
    for (const rel of tight.relationships) {
      expect(fullRelById.get(rel.id)).toEqual(rel);
    }
    for (const [evId, text] of Object.entries(tight.evidence)) {
      expect(full.evidence[evId]).toBe(text);
    }
  });

  it('retains API operations, contract paths, and direct unresolved-local diagnostics while dropping leaf UI renders and framework noise on a non-benchmark checkout flow', () => {
    const snapshot = checkoutSnapshot({});
    const full = assembleTaskContext(
      snapshot,
      {
        symbols: ['CheckoutPage'],
        direction: 'dependencies',
        maxDepth: 4,
        characterBudget: 200_000,
      },
      { operations: checkoutOperations() },
    );
    const tight = assembleTaskContext(
      snapshot,
      { symbols: ['CheckoutPage'], direction: 'dependencies', maxDepth: 4, characterBudget: 9_000 },
      { operations: checkoutOperations() },
    );

    expect(full.retrieval.serializedCharacters).toBeGreaterThan(9_000);
    expect(tight.retrieval.budgetTruncated).toBe(true);
    expect(validateEnvelopeIntegrity(tight)).toEqual({ valid: true, errors: [] });

    // Both API operations and the direct unresolved-local diagnostic in useCheckout are preserved.
    expect(tight.operations.map((op) => `${op.method} ${op.path}`).sort()).toEqual([
      'GET /api/shipping-rates',
      'POST /api/orders',
    ]);
    expect(tight.diagnostics.some((diag) => diag.classification === 'unresolved-local')).toBe(true);
    expect(tight.diagnostics.some((diag) => diag.classification === 'framework-boundary')).toBe(
      false,
    );

    // Leaf UI primitives (UiPrimitive0..11) are dropped before operations and unresolved-local diagnostics.
    const retainedUiLeaves = tight.nodes.filter((node) => node.name.startsWith('UiPrimitive'));
    expect(retainedUiLeaves.length).toBeLessThan(12);
    expect(tight.retrieval.omittedByBudget.nodes).toBe(
      full.nodes.filter((n) => n.role === 'retrieved').length -
        tight.nodes.filter((n) => n.role === 'retrieved').length,
    );
    expect(tight.retrieval.omittedByBudget.relationships).toBe(
      full.relationships.length - tight.relationships.length,
    );
    expect(accountedDiagnostics(tight)).toBe(tight.diagnosticSummary.globalCount);
  });

  it('prevents excess unresolved-local diagnostics from starving API operations under tight budgets', () => {
    const snapshot = checkoutSnapshot({ extraUnresolvedCount: 15 });
    const tight = assembleTaskContext(
      snapshot,
      { symbols: ['CheckoutPage'], direction: 'dependencies', maxDepth: 4, characterBudget: 9_500 },
      { operations: checkoutOperations() },
    );
    expect(validateEnvelopeIntegrity(tight)).toEqual({ valid: true, errors: [] });
    expect(tight.operations.length).toBe(2);
    // Co-protected direct unresolved-local cap keeps high-value diagnostics without starving contracts.
    const unresolved = tight.diagnostics.filter(
      (diag) => diag.classification === 'unresolved-local',
    );
    expect(unresolved.length).toBeGreaterThanOrEqual(1);
    expect(unresolved.length).toBeLessThan(15);
    expect(accountedDiagnostics(tight)).toBe(tight.diagnosticSummary.globalCount);
  });

  it('retains behavioral dependents and drops MODULE containers and framework diagnostics on a non-benchmark billing webhook task', () => {
    const snapshot = billingWebhookSnapshot();
    const ops: TaskOperationContract[] = [
      {
        method: 'POST',
        path: '/api/billing/invoices',
        operationId: 'CreateInvoice',
        parameters: [],
        requestBodyRequired: true,
        responseStatuses: ['201'],
      },
    ];
    const full = assembleTaskContext(
      snapshot,
      {
        operations: ['POST /api/billing/invoices'],
        direction: 'dependents',
        maxDepth: 4,
        characterBudget: 100_000,
      },
      { operations: ops },
    );
    const tight = assembleTaskContext(
      snapshot,
      {
        operations: ['POST /api/billing/invoices'],
        direction: 'dependents',
        maxDepth: 4,
        characterBudget: 4_500,
      },
      { operations: ops },
    );
    expect(full.retrieval.serializedCharacters).toBeGreaterThan(4_500);
    expect(validateEnvelopeIntegrity(tight)).toEqual({ valid: true, errors: [] });
    const names = tight.nodes.map((node) => node.name);
    expect(names).toContain('POST /api/billing/invoices');
    expect(names).toContain('createInvoice');
    expect(names).toContain('InvoiceTable');
    expect(tight.nodes.some((node) => node.type === 'MODULE')).toBe(false);
    expect(tight.diagnostics.every((diag) => diag.classification !== 'framework-boundary')).toBe(
      true,
    );
    expect(accountedDiagnostics(tight)).toBe(tight.diagnosticSummary.globalCount);
  });

  it('enforces exact multibyte UTF-8 limits without slicing strings or dangling references', () => {
    const snapshot = checkoutSnapshot({});
    snapshot.diagnostics.push({
      source: 'structure',
      file: 'web/src/checkout/CheckoutPage.tsx',
      line: 55,
      column: 1,
      reason: 'unresolved-callee',
      detail: `日本語メッセージ-${'語'.repeat(300)}`,
      classification: 'framework-boundary',
      classificationEvidence: ['react setter'],
    });
    snapshot.diagnosticCounts['framework-boundary'] += 1;

    const full = assembleTaskContext(
      snapshot,
      {
        symbols: ['CheckoutPage'],
        direction: 'dependencies',
        maxDepth: 4,
        characterBudget: 200_000,
      },
      { operations: checkoutOperations(), maxUtf8Bytes: 200_000 },
    );
    const fullBytes = Buffer.byteLength(JSON.stringify(full), 'utf8');
    const tightLimit = fullBytes - 200;
    const tight = assembleTaskContext(
      snapshot,
      {
        symbols: ['CheckoutPage'],
        direction: 'dependencies',
        maxDepth: 4,
        characterBudget: full.retrieval.serializedCharacters,
      },
      { operations: checkoutOperations(), maxUtf8Bytes: tightLimit },
    );

    const tightText = JSON.stringify(tight);
    expect(Buffer.byteLength(tightText, 'utf8')).toBeLessThanOrEqual(tightLimit);
    expect(validateEnvelopeIntegrity(tight)).toEqual({ valid: true, errors: [] });
    expect(tightText).not.toContain('日本語メッセージ');
  });

  it('rejects impossible budgets cleanly with TaskContextError', () => {
    const snapshot = checkoutSnapshot({});
    expect(() =>
      assembleTaskContext(
        snapshot,
        { symbols: ['CheckoutPage'], direction: 'dependencies', characterBudget: 120 },
        { operations: checkoutOperations() },
      ),
    ).toThrow(TaskContextError);
    expect(() =>
      assembleTaskContext(
        snapshot,
        { symbols: ['CheckoutPage'], direction: 'dependencies', characterBudget: 100_000 },
        { operations: checkoutOperations(), maxUtf8Bytes: 200 },
      ),
    ).toThrow(/UTF-8 response limit/);
  });

  it('handles multiple seeds, ambiguous seeds, and cyclic graphs with zero dangling references', () => {
    const nodes: GraphNode[] = [
      node('function:a', 'FUNCTION', 'alpha', 'web/src/a.ts', 1),
      node('function:b', 'FUNCTION', 'beta', 'web/src/b.ts', 1),
      node('function:c', 'FUNCTION', 'gamma', 'web/src/c.ts', 1),
      node('function:dup1', 'FUNCTION', 'dup', 'web/src/d1.ts', 1),
      node('function:dup2', 'FUNCTION', 'dup', 'web/src/d2.ts', 1),
    ];
    const edges: GraphEdge[] = [
      { source: 'function:a', target: 'function:b', type: 'CALLS', evidence: ['call a->b'] },
      { source: 'function:b', target: 'function:c', type: 'CALLS', evidence: ['call b->c'] },
      { source: 'function:c', target: 'function:a', type: 'CALLS', evidence: ['call c->a'] },
    ];
    const snapshot: ProjectGraphSnapshot = {
      schemaVersion: '1.1.0',
      analysisDurationMs: 1,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      linkedCalls: 0,
      nodes,
      edges,
      omissions: [],
      diagnostics: [],
      diagnosticCounts: zeroCounts(),
      symbolSpans: [],
    };

    const result = assembleTaskContext(snapshot, {
      symbols: ['alpha', 'beta', 'dup'],
      direction: 'dependents',
      maxDepth: 5,
      characterBudget: 50_000,
    });
    expect(validateEnvelopeIntegrity(result)).toEqual({ valid: true, errors: [] });
    expect(result.seeds.resolved.map((s) => s.nodeId).sort()).toEqual(['function:a', 'function:b']);
    expect(result.seeds.ambiguous).toHaveLength(1);
    expect(result.nodes.filter((n) => n.role === 'ambiguous-match')).toHaveLength(2);

    const gamma = result.nodes.find((n) => n.id === 'function:c')!;
    const prov = resolveNodeProvenance(result, gamma);
    expect(prov.map((p) => p.seedId).sort()).toEqual(['function:a', 'function:b']);
  });

  it('produces byte-identical deterministic JSON regardless of snapshot node/edge ordering', () => {
    const firstSnapshot = checkoutSnapshot({});
    const reversedSnapshot: ProjectGraphSnapshot = {
      ...firstSnapshot,
      nodes: [...firstSnapshot.nodes].reverse(),
      edges: [...firstSnapshot.edges].reverse(),
      diagnostics: [...firstSnapshot.diagnostics].reverse(),
      omissions: [...firstSnapshot.omissions].reverse(),
    };
    const request = {
      symbols: ['CheckoutPage'],
      direction: 'dependencies' as const,
      maxDepth: 4,
      characterBudget: 9_000,
    };
    const first = assembleTaskContext(firstSnapshot, request, {
      operations: checkoutOperations(),
    });
    const second = assembleTaskContext(reversedSnapshot, request, {
      operations: checkoutOperations(),
    });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });

  it('fits a large synthetic graph (500+ nodes, 100+ diagnostics) under tight budget quickly with full integrity', () => {
    const { snapshot, operations } = largeSyntheticGraph();
    const start = performance.now();
    const envelope = assembleTaskContext(
      snapshot,
      {
        symbols: ['RootDashboard'],
        direction: 'dependencies',
        maxDepth: 5,
        characterBudget: 16_000,
      },
      { operations },
    );
    const durationMs = performance.now() - start;

    expect(durationMs).toBeLessThan(200);
    expect(envelope.retrieval.budgetTruncated).toBe(true);
    expect(envelope.retrieval.serializedCharacters).toBeLessThanOrEqual(16_000);
    expect(validateEnvelopeIntegrity(envelope)).toEqual({ valid: true, errors: [] });
    // Protected operations survive even when hundreds of leaf UI components and framework diagnostics are dropped.
    expect(envelope.operations.length).toBeGreaterThanOrEqual(4);
    expect(accountedDiagnostics(envelope)).toBe(envelope.diagnosticSummary.globalCount);
  });

  it('matches exact boundary budgets without skipping smaller valid prefixes on a non-monotonic ownerNodeId fallback', () => {
    // Adversarial case: short inner node `f:i` (3 chars) owns 3 co-protected unresolved-local
    // diagnostics inside a 180-char enclosing outer seed span. Dropping `f:i` switches all 3
    // diagnostics' `ownerNodeId` from "f:i" to the 180-char outer seed ID, increasing total size.
    const file = 'web/src/fallback.ts';
    const outerId = `function:${'VeryLongEnclosingComponentName'.repeat(6)}`;
    const innerId = 'f:i';
    const leafId = 'component:LeafBadge';
    const snapshot: ProjectGraphSnapshot = {
      schemaVersion: '1.1.0',
      analysisDurationMs: 1,
      nodeCount: 3,
      edgeCount: 2,
      linkedCalls: 0,
      nodes: [
        node(outerId, 'FUNCTION', 'outer', file, 1),
        node(innerId, 'FUNCTION', 'i', file, 10),
        node(leafId, 'REACT_COMPONENT', 'LeafBadge', 'web/src/LeafBadge.tsx', 1),
      ],
      edges: [
        { source: outerId, target: innerId, type: 'CALLS', evidence: ['call inner'] },
        { source: outerId, target: leafId, type: 'RENDERS', evidence: [`leaf ${'x'.repeat(250)}`] },
      ],
      omissions: [],
      diagnostics: [0, 1, 2].map((idx) => ({
        source: 'structure' as const,
        file,
        line: 12 + idx,
        column: 2,
        reason: 'unresolved-callee',
        detail: `inner diag ${idx}`,
        classification: 'unresolved-local' as const,
        classificationEvidence: ['local'],
      })),
      diagnosticCounts: {
        'framework-boundary': 0,
        'external-boundary': 0,
        'unsupported-pattern': 0,
        'unresolved-local': 3,
        unknown: 0,
      },
      symbolSpans: [
        { nodeId: outerId, file, line: 1, column: 1, endLine: 100, endColumn: 1 },
        { nodeId: innerId, file, line: 10, column: 1, endLine: 50, endColumn: 1 },
      ],
    };

    const full = assembleTaskContext(snapshot, {
      nodeIds: [outerId],
      direction: 'dependents',
      characterBudget: 100_000,
    });
    // Dropping LeafBadge (~500 chars) makes `innerId` + all 3 diagnostics fit cleanly,
    // whereas dropping `innerId` next would temporarily INCREASE serialized size!
    const justAfterLeaf = assembleTaskContext(snapshot, {
      nodeIds: [outerId],
      direction: 'dependents',
      characterBudget: full.retrieval.serializedCharacters - 100,
    });
    expect(validateEnvelopeIntegrity(justAfterLeaf)).toEqual({ valid: true, errors: [] });
    expect(justAfterLeaf.nodes.some((n) => n.id === leafId)).toBe(false);
    expect(justAfterLeaf.nodes.some((n) => n.id === innerId)).toBe(true);
    expect(justAfterLeaf.diagnostics).toHaveLength(3);
    expect(justAfterLeaf.diagnostics.every((d) => d.ownerNodeId === innerId)).toBe(true);

    // Tightening further below the `innerId`-present size must still produce a valid, smaller envelope.
    const tighter = assembleTaskContext(snapshot, {
      nodeIds: [outerId],
      direction: 'dependents',
      characterBudget: justAfterLeaf.retrieval.serializedCharacters - 1,
    });
    expect(validateEnvelopeIntegrity(tighter)).toEqual({ valid: true, errors: [] });
    expect(tighter.retrieval.serializedCharacters).toBeLessThanOrEqual(
      justAfterLeaf.retrieval.serializedCharacters - 1,
    );
  });

  it('agrees with exhaustive boundary probing across shrinking budgets on a multi-phase fixture', () => {
    const snapshot = checkoutSnapshot({});
    const ops = checkoutOperations();
    const full = assembleTaskContext(
      snapshot,
      {
        symbols: ['CheckoutPage'],
        direction: 'dependencies',
        maxDepth: 4,
        characterBudget: 200_000,
      },
      { operations: ops },
    );

    // Repeatedly step budget down by 1 char from the previous serializedCharacters until hitting minimum envelope.
    let current = full;
    let steps = 0;
    while (steps < 40) {
      const nextBudget = current.retrieval.serializedCharacters - 1;
      try {
        const next = assembleTaskContext(
          snapshot,
          {
            symbols: ['CheckoutPage'],
            direction: 'dependencies',
            maxDepth: 4,
            characterBudget: nextBudget,
          },
          { operations: ops },
        );
        expect(validateEnvelopeIntegrity(next)).toEqual({ valid: true, errors: [] });
        expect(next.retrieval.serializedCharacters).toBeLessThanOrEqual(nextBudget);
        expect(accountedDiagnostics(next)).toBe(next.diagnosticSummary.globalCount);
        current = next;
        steps += 1;
      } catch (error) {
        expect(error).toBeInstanceOf(TaskContextError);
        break;
      }
    }
    expect(steps).toBeGreaterThan(5);
  });

  it('retains behavioral functions, hooks, and unresolved-local diagnostics on a purely non-API task', () => {
    const hookFile = 'web/src/state/useFilterState.ts';
    const utilFile = 'web/src/state/filterUtils.ts';
    const panelFile = 'web/src/filters/FilterPanel.tsx';
    const nodes: GraphNode[] = [
      node('component:FilterPanel', 'REACT_COMPONENT', 'FilterPanel', panelFile, 10),
      node('hook:useFilterState', 'REACT_HOOK', 'useFilterState', hookFile, 5),
      node('function:normalizeQuery', 'FUNCTION', 'normalizeQuery', utilFile, 4),
      node('function:applyFacetRules', 'FUNCTION', 'applyFacetRules', utilFile, 20),
      node('module:filterUtils', 'MODULE', utilFile, utilFile, 1),
    ];
    const edges: GraphEdge[] = [
      {
        source: 'hook:useFilterState',
        target: 'component:FilterPanel',
        type: 'USES_HOOK',
        evidence: ['uses hook'],
      },
      {
        source: 'function:normalizeQuery',
        target: 'hook:useFilterState',
        type: 'CALLS',
        evidence: ['call normalize'],
      },
      {
        source: 'function:applyFacetRules',
        target: 'hook:useFilterState',
        type: 'CALLS',
        evidence: ['call facets'],
      },
      {
        source: 'module:filterUtils',
        target: 'hook:useFilterState',
        type: 'REFERENCES',
        evidence: ['module ref'],
      },
    ];
    for (let i = 0; i < 10; i += 1) {
      const uiFile = `web/src/ui/Chip${i}.tsx`;
      nodes.push(node(`component:Chip${i}`, 'REACT_COMPONENT', `Chip${i}`, uiFile, 1));
      edges.push({
        source: `component:Chip${i}`,
        target: 'component:FilterPanel',
        type: 'RENDERS',
        evidence: [`jsx chip ${i} ${'c'.repeat(120)}`],
      });
    }
    const snapshot: ProjectGraphSnapshot = {
      schemaVersion: '1.1.0',
      analysisDurationMs: 1,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      linkedCalls: 0,
      nodes,
      edges,
      omissions: [],
      diagnostics: [
        {
          source: 'structure',
          file: hookFile,
          line: 14,
          column: 4,
          reason: 'unresolved-callee',
          detail: 'dynamic filter predicate',
          classification: 'unresolved-local',
          classificationEvidence: ['local unresolved'],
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
        {
          nodeId: 'hook:useFilterState',
          file: hookFile,
          line: 5,
          column: 1,
          endLine: 30,
          endColumn: 1,
        },
      ],
    };

    const tight = assembleTaskContext(snapshot, {
      symbols: ['FilterPanel'],
      direction: 'dependencies',
      maxDepth: 4,
      characterBudget: 4_500,
    });
    expect(validateEnvelopeIntegrity(tight)).toEqual({ valid: true, errors: [] });
    const names = tight.nodes.map((n) => n.name);
    expect(names).toContain('useFilterState');
    expect(names).toContain('normalizeQuery');
    expect(names).toContain('applyFacetRules');
    expect(tight.nodes.some((n) => n.type === 'MODULE')).toBe(false);
    expect(tight.nodes.filter((n) => n.name.startsWith('Chip'))).toHaveLength(0);
    expect(tight.diagnostics).toHaveLength(1);
  });

  it('redacts secrets before hashing evidence so distinct raw secrets map to the same redacted ev: key', () => {
    const snapshot: ProjectGraphSnapshot = {
      schemaVersion: '1.1.0',
      analysisDurationMs: 1,
      nodeCount: 3,
      edgeCount: 2,
      linkedCalls: 0,
      nodes: [
        node('function:a', 'FUNCTION', 'a', 'web/src/a.ts', 1),
        node('function:b', 'FUNCTION', 'b', 'web/src/b.ts', 1),
        node('function:c', 'FUNCTION', 'c', 'web/src/c.ts', 1),
      ],
      edges: [
        {
          source: 'function:a',
          target: 'function:b',
          type: 'CALLS',
          evidence: ['Bearer fssync_syn_secret_secret_one'],
        },
        {
          source: 'function:a',
          target: 'function:c',
          type: 'CALLS',
          evidence: ['Bearer fssync_syn_secret_secret_two'],
        },
      ],
      omissions: [],
      diagnostics: [],
      diagnosticCounts: zeroCounts(),
      symbolSpans: [],
    };
    const result = assembleTaskContext(snapshot, {
      nodeIds: ['function:a'],
      direction: 'dependents',
      characterBudget: 50_000,
    });
    const text = JSON.stringify(result);
    expect(text).not.toContain('fssync_syn_secret_secret_one');
    expect(text).not.toContain('fssync_syn_secret_secret_two');
    // Both edges redacted to identical text -> deduplicated into ONE evidence key.
    expect(Object.keys(result.evidence)).toHaveLength(1);
    expect(Object.values(result.evidence)[0]).toContain('[redacted]');
    expect(result.relationships[0]?.evidenceIds).toEqual(result.relationships[1]?.evidenceIds);
    expect(validateEnvelopeIntegrity(result)).toEqual({ valid: true, errors: [] });
  });
});

function checkoutOperations(): TaskOperationContract[] {
  return [
    {
      method: 'POST',
      path: '/api/orders',
      operationId: 'SubmitOrder',
      parameters: [],
      requestBodyRequired: true,
      responseStatuses: ['201', '400'],
    },
    {
      method: 'GET',
      path: '/api/shipping-rates',
      operationId: 'GetShippingRates',
      parameters: [{ name: 'country', in: 'query', required: true, schemaKind: 'string' }],
      requestBodyRequired: null,
      responseStatuses: ['200'],
    },
  ];
}

function checkoutSnapshot(options: {
  sharedEvidence?: string;
  extraUnresolvedCount?: number;
}): ProjectGraphSnapshot {
  const shared = options.sharedEvidence ?? 'checkout api wiring';
  const pageFile = 'web/src/checkout/CheckoutPage.tsx';
  const hookFile = 'web/src/checkout/useCheckout.ts';
  const apiFile = 'web/src/checkout/orderApi.ts';
  const nodes: GraphNode[] = [
    node('component:CheckoutPage', 'REACT_COMPONENT', 'CheckoutPage', pageFile, 10),
    node('hook:useCheckout', 'REACT_HOOK', 'useCheckout', hookFile, 5),
    node('function:submitOrder', 'FUNCTION', 'submitOrder', apiFile, 10),
    node('function:fetchRates', 'FUNCTION', 'fetchRates', apiFile, 30),
    node('call:submitOrder', 'API_CALL', 'POST /api/orders', apiFile, 14),
    node('call:fetchRates', 'API_CALL', 'GET /api/shipping-rates', apiFile, 34),
    node('operation:POST /api/orders', 'API_OPERATION', 'POST /api/orders'),
    node('operation:GET /api/shipping-rates', 'API_OPERATION', 'GET /api/shipping-rates'),
  ];
  const edges: GraphEdge[] = [
    {
      source: 'hook:useCheckout',
      target: 'component:CheckoutPage',
      type: 'USES_HOOK',
      evidence: [shared],
    },
    {
      source: 'function:submitOrder',
      target: 'hook:useCheckout',
      type: 'CALLS',
      evidence: [shared],
    },
    {
      source: 'function:fetchRates',
      target: 'hook:useCheckout',
      type: 'CALLS',
      evidence: ['call fetchRates'],
    },
    {
      source: 'call:submitOrder',
      target: 'function:submitOrder',
      type: 'CALLS',
      evidence: ['fetch POST /api/orders'],
    },
    {
      source: 'call:fetchRates',
      target: 'function:fetchRates',
      type: 'CALLS',
      evidence: ['fetch GET /api/shipping-rates'],
    },
    {
      source: 'operation:POST /api/orders',
      target: 'call:submitOrder',
      type: 'CONSUMES_API',
      evidence: ['contract POST /api/orders'],
    },
    {
      source: 'operation:GET /api/shipping-rates',
      target: 'call:fetchRates',
      type: 'CONSUMES_API',
      evidence: ['contract GET /api/shipping-rates'],
    },
  ];

  for (let i = 0; i < 12; i += 1) {
    const uiFile = `web/src/ui/UiPrimitive${i}.tsx`;
    nodes.push(node(`component:UiPrimitive${i}`, 'REACT_COMPONENT', `UiPrimitive${i}`, uiFile, 1));
    edges.push({
      source: `component:UiPrimitive${i}`,
      target: 'component:CheckoutPage',
      type: 'RENDERS',
      evidence: [`jsx UiPrimitive${i} ${'p'.repeat(120)}`],
    });
  }

  const diagnostics: ProjectGraphSnapshot['diagnostics'] = [
    {
      source: 'structure',
      file: hookFile,
      line: 12,
      column: 4,
      reason: 'unresolved-callee',
      detail: 'dynamic payment validator callback',
      classification: 'unresolved-local',
      classificationEvidence: [shared],
    },
  ];
  for (let i = 0; i < 10; i += 1) {
    diagnostics.push({
      source: 'structure',
      file: pageFile,
      line: 20 + i,
      column: 2,
      reason: 'unresolved-callee',
      detail: `react state setter ${i}`,
      classification: 'framework-boundary',
      classificationEvidence: ['react setter'],
    });
  }
  const extraUnresolved = options.extraUnresolvedCount ?? 0;
  for (let i = 0; i < extraUnresolved; i += 1) {
    diagnostics.push({
      source: 'structure',
      file: pageFile,
      line: 100 + i,
      column: 2,
      reason: 'unresolved-callee',
      detail: `extra unresolved helper ${i} ${'d'.repeat(120)}`,
      classification: 'unresolved-local',
      classificationEvidence: [shared],
    });
  }

  const spans: SymbolSpan[] = [
    {
      nodeId: 'component:CheckoutPage',
      file: pageFile,
      line: 10,
      column: 1,
      endLine: 200,
      endColumn: 1,
    },
    { nodeId: 'hook:useCheckout', file: hookFile, line: 5, column: 1, endLine: 40, endColumn: 1 },
  ];

  const counts = zeroCounts();
  for (const d of diagnostics) {
    if (d.classification) counts[d.classification] += 1;
  }

  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 2,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    linkedCalls: 2,
    nodes,
    edges,
    omissions: [
      {
        file: pageFile,
        line: 3,
        column: 1,
        reason: 'unsupported-syntax',
        detail: 'dynamic import omission',
      },
    ],
    diagnostics,
    diagnosticCounts: counts,
    symbolSpans: spans,
  };
}

function billingWebhookSnapshot(): ProjectGraphSnapshot {
  const apiFile = 'web/src/billing/billingClient.ts';
  const tableFile = 'web/src/billing/InvoiceTable.tsx';
  const dashFile = 'web/src/billing/BillingDashboard.tsx';
  const nodes: GraphNode[] = [
    node('operation:POST /api/billing/invoices', 'API_OPERATION', 'POST /api/billing/invoices'),
    node('call:createInvoice', 'API_CALL', 'POST /api/billing/invoices', apiFile, 12),
    node('function:createInvoice', 'FUNCTION', 'createInvoice', apiFile, 10),
    node('component:InvoiceTable', 'REACT_COMPONENT', 'InvoiceTable', tableFile, 8),
    node('component:BillingDashboard', 'REACT_COMPONENT', 'BillingDashboard', dashFile, 6),
    node('module:billingClient', 'MODULE', apiFile, apiFile, 1),
  ];
  const edges: GraphEdge[] = [
    {
      source: 'operation:POST /api/billing/invoices',
      target: 'call:createInvoice',
      type: 'CONSUMES_API',
      evidence: ['POST /api/billing/invoices'],
    },
    {
      source: 'call:createInvoice',
      target: 'function:createInvoice',
      type: 'CALLS',
      evidence: ['call createInvoice'],
    },
    {
      source: 'function:createInvoice',
      target: 'component:InvoiceTable',
      type: 'CALLS',
      evidence: ['InvoiceTable calls createInvoice'],
    },
    {
      source: 'component:InvoiceTable',
      target: 'component:BillingDashboard',
      type: 'RENDERS',
      evidence: ['Dashboard renders InvoiceTable'],
    },
    {
      source: 'function:createInvoice',
      target: 'module:billingClient',
      type: 'REFERENCES',
      evidence: ['module export'],
    },
  ];
  const diagnostics: ProjectGraphSnapshot['diagnostics'] = Array.from({ length: 18 }, (_, idx) => ({
    source: 'structure' as const,
    file: dashFile,
    line: 10 + idx,
    column: 2,
    reason: 'unresolved-callee',
    detail: `framework callback ${idx} ${'f'.repeat(160)}`,
    classification: 'framework-boundary' as const,
    classificationEvidence: ['framework hook'],
  }));
  const counts = zeroCounts();
  counts['framework-boundary'] = diagnostics.length;

  return {
    schemaVersion: '1.1.0',
    analysisDurationMs: 2,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    linkedCalls: 1,
    nodes,
    edges,
    omissions: [],
    diagnostics,
    diagnosticCounts: counts,
    symbolSpans: [],
  };
}

function largeSyntheticGraph(): {
  snapshot: ProjectGraphSnapshot;
  operations: TaskOperationContract[];
} {
  const nodes: GraphNode[] = [
    node(
      'component:RootDashboard',
      'REACT_COMPONENT',
      'RootDashboard',
      'web/src/RootDashboard.tsx',
      1,
    ),
  ];
  const edges: GraphEdge[] = [];
  const operations: TaskOperationContract[] = [];
  const diagnostics: ProjectGraphSnapshot['diagnostics'] = [];

  // 6 API operations at distance 3
  for (let i = 0; i < 6; i += 1) {
    const opPath = `/api/v1/resource-${i}`;
    const fnId = `function:fetchResource${i}`;
    const callId = `call:resource${i}`;
    const opId = `operation:GET ${opPath}`;
    nodes.push(
      node(fnId, 'FUNCTION', `fetchResource${i}`, `web/src/api/resource${i}.ts`, 10),
      node(callId, 'API_CALL', `GET ${opPath}`, `web/src/api/resource${i}.ts`, 14),
      node(opId, 'API_OPERATION', `GET ${opPath}`),
    );
    edges.push(
      {
        source: fnId,
        target: 'component:RootDashboard',
        type: 'CALLS',
        evidence: ['shared api hook call'],
      },
      { source: callId, target: fnId, type: 'CALLS', evidence: [`fetch GET ${opPath}`] },
      { source: opId, target: callId, type: 'CONSUMES_API', evidence: [`contract GET ${opPath}`] },
    );
    operations.push({
      method: 'GET',
      path: opPath,
      operationId: `GetResource${i}`,
      parameters: [],
      requestBodyRequired: null,
      responseStatuses: ['200'],
    });
  }

  // 500 leaf and mid-level UI components & helper functions
  for (let i = 0; i < 250; i += 1) {
    const compId = `component:Widget${i}`;
    const leafId = `component:Icon${i}`;
    nodes.push(
      node(compId, 'REACT_COMPONENT', `Widget${i}`, `web/src/widgets/Widget${i}.tsx`, 1),
      node(leafId, 'REACT_COMPONENT', `Icon${i}`, `web/src/icons/Icon${i}.tsx`, 1),
    );
    edges.push(
      {
        source: compId,
        target: 'component:RootDashboard',
        type: 'RENDERS',
        evidence: ['jsx widget render'],
      },
      { source: leafId, target: compId, type: 'RENDERS', evidence: ['jsx icon render'] },
    );
  }

  // 120 diagnostics across files
  for (let i = 0; i < 120; i += 1) {
    diagnostics.push({
      source: 'structure',
      file: i === 0 ? 'web/src/RootDashboard.tsx' : `web/src/widgets/Widget${i % 100}.tsx`,
      line: 5 + i,
      column: 2,
      reason: 'unresolved-callee',
      detail: `synthetic diagnostic ${i}`,
      classification: i === 0 ? 'unresolved-local' : 'framework-boundary',
      classificationEvidence: [i === 0 ? 'local unresolved call' : 'react hook setter'],
    });
  }

  const counts = zeroCounts();
  for (const d of diagnostics) {
    if (d.classification) counts[d.classification] += 1;
  }

  return {
    snapshot: {
      schemaVersion: '1.1.0',
      analysisDurationMs: 10,
      nodeCount: nodes.length,
      edgeCount: edges.length,
      linkedCalls: 6,
      nodes,
      edges,
      omissions: [],
      diagnostics,
      diagnosticCounts: counts,
      symbolSpans: [
        {
          nodeId: 'component:RootDashboard',
          file: 'web/src/RootDashboard.tsx',
          line: 1,
          column: 1,
          endLine: 50,
          endColumn: 1,
        },
      ],
    },
    operations,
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

function zeroCounts(): ProjectGraphSnapshot['diagnosticCounts'] {
  return {
    'framework-boundary': 0,
    'external-boundary': 0,
    'unsupported-pattern': 0,
    'unresolved-local': 0,
    unknown: 0,
  };
}

function accountedDiagnostics(envelope: ReturnType<typeof assembleTaskContext>): number {
  const s = envelope.diagnosticSummary;
  return s.excludedByScope + s.excludedByClassification + s.returnedCount + s.excludedByBudget;
}
