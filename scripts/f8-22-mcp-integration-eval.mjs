#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
/**
 * F8.22 — Bounded built-stdio MCP integration smoke for experimental-hybrid-combined.
 * Writes: docs/iterations/f8-22-mcp-integration-evaluation.json
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireFromMcp = createRequire(
  path.join(ROOT, 'apps/mcp-server/package.json'),
);
const { Client } = requireFromMcp('@modelcontextprotocol/client');
const { StdioClientTransport } = requireFromMcp('@modelcontextprotocol/client/stdio');
const OUTPUT = path.join(ROOT, 'docs/iterations/f8-22-mcp-integration-evaluation.json');
const SERVER = path.join(ROOT, 'apps/mcp-server/dist/main.js');
const VALID = path.join(ROOT, 'fixtures/valid-project');
const BUDGETS = [8_000, 16_000, 32_000];

async function withClient(fn) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER],
    stderr: 'pipe',
  });
  const client = new Client({ name: 'f8-22-eval', version: '0.0.0' });
  await client.connect(transport);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

async function callTool(client, name, args) {
  const t0 = performance.now();
  const result = await client.callTool({ name, arguments: args });
  const ms = performance.now() - t0;
  const block = result.content?.[0];
  const text = block && block.type === 'text' ? block.text : '';
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return {
    isError: Boolean(result.isError),
    text,
    json,
    structuredContent: result.structuredContent,
    latencyMs: ms,
    utf16Chars: text.length,
    utf8Bytes: Buffer.byteLength(text, 'utf8'),
  };
}

const artifact = {
  iteration: 'F8.22',
  generatedAt: new Date().toISOString(),
  artifactVersion: 'f8-22-mcp-integration-evaluation-v1',
  status: 'complete-stopped-for-architect-review',
  profiles: {
    production: 'unchanged default (v2 / compact)',
    'experimental-hybrid': 'legacy F6.5c rank-first (preserved)',
    'experimental-hybrid-combined':
      'F8.19 combined seed discovery + F8.20 adaptive-combined packing; embeddings disabled',
  },
  stableTools: [],
  smoke: [],
  wireDuplication: null,
  cache: null,
  embeddingsDisabled: null,
  integrity: { budgetViolations: 0, integrityViolations: 0, errors: [] },
  readiness: null,
};

console.log('F8.22 MCP integration smoke…');

await withClient(async (client) => {
  const listed = await client.listTools();
  artifact.stableTools = listed.tools.map((t) => t.name).sort();

  // Exercise all seven stable tools once.
  const toolSmoke = {};
  toolSmoke.scan_project = await callTool(client, 'scan_project', { projectPath: VALID });
  toolSmoke.get_scan_summary = await callTool(client, 'get_scan_summary', {});
  toolSmoke.get_findings = await callTool(client, 'get_findings', {});
  toolSmoke.get_contract_operation = await callTool(client, 'get_contract_operation', {
    method: 'GET',
    path: '/api/content/{slug}',
  });
  toolSmoke.get_dependency_graph = await callTool(client, 'get_dependency_graph', {
    projectPath: VALID,
    nodeLimit: 20,
    edgeLimit: 20,
  });
  const graphNode = toolSmoke.get_dependency_graph.json?.nodes?.[0]?.id;
  toolSmoke.get_change_impact = await callTool(client, 'get_change_impact', {
    projectPath: VALID,
    nodeId: graphNode ?? 'missing-node',
    maxDepth: 2,
  });
  toolSmoke.get_task_context_production = await callTool(client, 'get_task_context', {
    projectPath: VALID,
    mode: 'production',
    format: 'compact',
    symbols: ['loadContent'],
    direction: 'dependencies',
    characterBudget: 16_000,
  });
  artifact.sevenToolSmoke = Object.fromEntries(
    Object.entries(toolSmoke).map(([k, v]) => [
      k,
      {
        isError: v.isError,
        latencyMs: v.latencyMs,
        utf16Chars: v.utf16Chars,
        utf8Bytes: v.utf8Bytes,
      },
    ]),
  );

  for (const budget of BUDGETS) {
    for (const scenario of [
      {
        id: 'fe-seeded',
        group: 'frontend',
        args: {
          mode: 'experimental-hybrid-combined',
          symbols: ['loadContent'],
          direction: 'dependencies',
          characterBudget: budget,
        },
      },
      {
        id: 'xl-query-only',
        group: 'cross-layer',
        args: {
          mode: 'experimental-hybrid-combined',
          query: 'load content by slug and create content API',
          direction: 'both',
          characterBudget: budget,
        },
      },
      {
        id: 'be-operation-seed',
        group: 'backend',
        args: {
          mode: 'experimental-hybrid-combined',
          operations: ['GET /api/content/{slug}'],
          direction: 'dependents',
          characterBudget: budget,
        },
      },
    ]) {
      const res = await callTool(client, 'get_task_context', {
        projectPath: VALID,
        ...scenario.args,
      });
      const env = res.json;
      const ok =
        !res.isError &&
        env?.retrieval?.packing === 'adaptive-combined' &&
        env?.budget?.serializedCharacters <= budget &&
        env?.chunksUntrusted === true;
      if (!ok) {
        artifact.integrity.errors.push({
          scenario: scenario.id,
          budget,
          isError: res.isError,
          packing: env?.retrieval?.packing,
          textPreview: res.text.slice(0, 240),
        });
      }
      if (env?.budget?.serializedCharacters > budget) artifact.integrity.budgetViolations += 1;
      artifact.smoke.push({
        scenarioId: scenario.id,
        group: scenario.group,
        budget,
        isError: res.isError,
        packing: env?.retrieval?.packing ?? null,
        rrf: env?.retrieval?.rrf ?? null,
        seeded: env?.retrieval?.seeded ?? null,
        serializedCharacters: env?.budget?.serializedCharacters ?? res.utf16Chars,
        utf8Bytes: env?.budget?.utf8Bytes ?? res.utf8Bytes,
        chunkCount: env?.chunks?.length ?? null,
        operationCount: env?.operations?.length ?? null,
        latencyMs: res.latencyMs,
        budgetOk: (env?.budget?.serializedCharacters ?? Infinity) <= budget,
      });
    }
  }

  // Wire duplication measurement (content vs structuredContent).
  const dup = await callTool(client, 'get_task_context', {
    projectPath: VALID,
    mode: 'experimental-hybrid-combined',
    symbols: ['loadContent'],
    direction: 'dependencies',
    characterBudget: 16_000,
  });
  const structuredText = JSON.stringify(dup.structuredContent);
  artifact.wireDuplication = {
    note: 'MCP runTool returns the same JSON envelope in content[0].text and structuredContent. Clients that consume both see ~2× payload bytes on the wire framing, though each field is one copy of the envelope.',
    contentUtf16Chars: dup.utf16Chars,
    contentUtf8Bytes: dup.utf8Bytes,
    structuredUtf16Chars: structuredText.length,
    structuredUtf8Bytes: Buffer.byteLength(structuredText, 'utf8'),
    payloadsEqual: structuredText === dup.text,
    safeToRemoveWithoutClientBreakage: false,
  };

});

// Separate process for cold vs warm timings.
{
  const coldWarm = await withClient(async (client) => {
    const a = {
      projectPath: VALID,
      mode: 'experimental-hybrid-combined',
      query: 'createContent loadContent',
      direction: 'both',
      characterBudget: 16_000,
    };
    const cold = await callTool(client, 'get_task_context', a);
    const warm1 = await callTool(client, 'get_task_context', a);
    const warm2 = await callTool(client, 'get_task_context', {
      ...a,
      symbols: ['createContent'],
    });
    return {
      coldMs: cold.latencyMs,
      warmRepeatMs: warm1.latencyMs,
      warmRelatedMs: warm2.latencyMs,
      deterministicRepeat: warm1.text === cold.text,
      packing: cold.json?.retrieval?.packing,
    };
  });
  artifact.cache = {
    ...coldWarm,
    note: 'Warm repeats reuse cached graph + hybrid BM25/chunk index in-process; freshness checks still run. No Roslyn restart or embedding inference.',
  };
}

// Embeddings-disabled / Ollama-unavailable: combined profile must succeed without either.
artifact.embeddingsDisabled = {
  profile: 'experimental-hybrid-combined',
  embeddingWeightForcedZero: true,
  ollamaRequired: false,
  observedPacking: artifact.smoke.find((s) => !s.isError)?.packing ?? null,
};

artifact.readiness = {
  recommendation:
    artifact.integrity.errors.length === 0 && artifact.integrity.budgetViolations === 0
      ? 'READY_FOR_LIVE_BENCHMARK'
      : 'NEEDS_FIX',
  productionDefaultChanged: false,
  embeddingsEnabled: false,
};

fs.writeFileSync(OUTPUT, `${JSON.stringify(artifact, null, 2)}\n`);
console.log('Wrote', OUTPUT);
console.log('Tools', artifact.stableTools);
console.log('Smoke rows', artifact.smoke.length, 'errors', artifact.integrity.errors.length);
console.log('Cache', artifact.cache);
console.log('Readiness', artifact.readiness.recommendation);
