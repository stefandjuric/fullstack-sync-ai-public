import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  type FssyncConfig,
} from '@fssync/core';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBm25Index } from './bm25.js';
import {
  attributeEnvelopeOverhead,
  buildOptimizedRefPacket,
  buildTextPacket,
  compareOptimizedToEnvelope,
  designCompactToolProfile,
  evaluateProgressiveDisclosure,
  measureToolDefinitionOverhead,
  recoverFullEvidence,
  savingsFraction,
  shouldSubstitutePointer,
} from './compact-mcp.js';
import { assembleHybridContextWithReceipt } from './hybrid-context.js';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-r9-unit-'));
  tempDirs.push(root);
  fs.mkdirSync(path.join(root, 'apps/web/src'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'apps/web/tsconfig.json'),
    JSON.stringify({ compilerOptions: { target: 'ES2022', jsx: 'react-jsx' } }),
  );
  fs.writeFileSync(
    path.join(root, 'openapi.json'),
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'r9', version: '1.0.0' },
      paths: {
        '/api/checkout': {
          post: { operationId: 'createCheckout', responses: { '200': { description: 'ok' } } },
        },
      },
    }),
  );
  fs.writeFileSync(
    path.join(root, 'apps/web/src/CheckoutPage.tsx'),
    `export function CheckoutPage() {
  async function submitOrder() {
    const token = localStorage.getItem('token');
    if (!token) throw new Error('unauthorized');
    await fetch('/api/checkout', { method: 'POST', body: JSON.stringify({ token }) });
  }
  return <button onClick={() => void submitOrder()}>Pay</button>;
}
`,
  );
  fs.mkdirSync(path.join(root, 'apps/web/src/util'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'apps/web/src/util/CheckoutPage.tsx'),
    `export function CheckoutPage() { return <div>twin basename</div>; }
`,
  );
  const config: FssyncConfig = {
    projectName: 'r9-unit',
    frontend: { root: 'apps/web', tsconfig: 'apps/web/tsconfig.json', framework: 'react' },
    backend: { openapi: 'openapi.json' },
    matching: { ignorePaths: [], apiWrappers: [] },
  };
  return { root, config };
}

describe('F14-R9 compact-mcp unit', () => {
  it('pointer substitution refuses when pointer is more expensive', () => {
    const cheap = shouldSubstitutePointer(200, 40);
    expect(cheap.substitute).toBe(true);
    const expensive = shouldSubstitutePointer(20, 80);
    expect(expensive.substitute).toBe(false);
    expect(savingsFraction(100, 80)).toBeCloseTo(0.2);
    expect(savingsFraction(100, 120)).toBeCloseTo(-0.2);
  });

  it('builds optimized refs and recovers full evidence with zero invalid refs', () => {
    const { root, config } = makeProject();
    const snapshot = buildProjectDependencyGraph({ projectRoot: root, config });
    const extracted = extractProjectSourceChunks({
      projectRoot: root,
      config,
      graphSnapshot: snapshot,
    });
    const graphIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
    const bm25Index = buildBm25Index(extracted.chunks, {
      expectedFileHashes: snapshot.fileHashes,
      sourceIssues: extracted.issues,
    });
    const assembled = assembleHybridContextWithReceipt(
      snapshot,
      graphIndex,
      bm25Index,
      {
        mode: 'hybrid',
        query: 'CheckoutPage checkout',
        graphSeeds: { symbols: ['CheckoutPage'], direction: 'dependencies', maxDepth: 2 },
      },
      {
        characterBudget: 12_000,
        embeddingWeight: 0,
        rankingMode: 'off',
        representation: 'full',
        structuralPackingMode: 'off',
      },
    );

    const overhead = attributeEnvelopeOverhead(
      assembled.envelope,
      assembled.serialized,
      { receiptSerialized: JSON.stringify(assembled.receipt) },
    );
    expect(overhead.totalSerializedCharacters).toBe(assembled.serialized.length);
    expect(overhead.sourceCode).toBeGreaterThan(0);
    expect(overhead.modelFacingCodeAwareRawTokens).toBeGreaterThan(0);

    const { packet } = buildOptimizedRefPacket(assembled.envelope, assembled.receipt, {
      disclosure: 'TASK_CONTEXT',
    });
    const eq = compareOptimizedToEnvelope(assembled.envelope, assembled.receipt, packet);
    expect(eq.invalidEvidenceReferences).toBe(0);
    expect(eq.integrityViolations).toBe(0);
    expect(eq.canonicalIdsMappable).toBe(true);

    const progressive = evaluateProgressiveDisclosure(assembled.envelope, assembled.receipt);
    expect(progressive.fullEvidenceRecoverable).toBe(true);
    expect(progressive.packets[0]!.serializedCharacters).toBeLessThan(
      progressive.packets[2]!.serializedCharacters,
    );

    const text = buildTextPacket(assembled.envelope, assembled.receipt, 'TASK_CONTEXT');
    expect(text.text.includes('CheckoutPage')).toBe(true);

    const recovered = recoverFullEvidence(assembled.envelope, assembled.receipt, packet);
    expect(recovered.missing).toEqual([]);

    const profile = designCompactToolProfile([
      'scan_project',
      'get_task_context',
      'get_dependency_graph',
      'get_change_impact',
      'list_features',
      'get_test_context',
    ]);
    expect(profile.productionToolCount).toBe(19);
    expect(profile.conceptualProfileToolCount).toBe(5);
    expect(profile.deferredTo).toBe('F14-R10');

    const toolOh = measureToolDefinitionOverhead([
      {
        name: 'get_task_context',
        description: 'Assemble context',
        inputSchemaJson: '{"type":"object"}',
      },
    ]);
    expect(toolOh.toolCount).toBe(1);
    expect(toolOh.totalChars).toBeGreaterThan(0);
  });
});
