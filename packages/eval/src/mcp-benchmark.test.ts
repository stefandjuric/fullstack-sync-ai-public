import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  McpBenchmarkOutputPathError,
  isPathInsideOrEqual,
  parseArgs,
  resolveTargetBoundary,
  validateBenchmarkOutputPaths,
  writeBenchmarkArtifactsExclusive,
} from './mcp-benchmark-cli.js';
import {
  EVAL_DATASET_V2_VERSION,
  F6_6B_FROZEN_TASK_IDS,
  MCP_BENCHMARK_HARD_LIMITS,
  McpBenchmarkError,
  SYNPRIVX_COMPACT_EVAL_DATASET,
  assessCodingAgentAvailability,
  buildMcpToolArguments,
  captureTargetGitState,
  computeFragmentCoverage,
  createLocalBpeTokenizer,
  formatMcpBenchmarkMarkdown,
  inspectHistoricalProvenanceFile,
  operationUnit,
  runMcpBenchmark,
  symbolUnit,
  validateEvalDataset,
  verifyExperimentalHybridMcpResponse,
  verifyProductionCompactMcpResponse,
  type EvalDataset,
} from './index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const builtServerEntry = path.join(repoRoot, 'apps/mcp-server/dist/main.js');
const builtBenchmarkCliEntry = path.join(repoRoot, 'packages/eval/dist/mcp-benchmark-cli.js');

describe('F6.6b controlled live MCP benchmark harness', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeSyntheticTarget(options?: {
    withHistoricalProvenance?: boolean;
    includeUnicode?: boolean;
  }): { root: string; dataset: EvalDataset; openapiSha256: string } {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f6-6b-target-'));
    tempDirs.push(root);
    fs.mkdirSync(path.join(root, 'web/src'), { recursive: true });

    const openapiText = JSON.stringify({
      openapi: '3.0.3',
      info: { title: 'f6-6b-synthetic', version: '1.0.0' },
      paths: {
        '/api/orders': {
          post: {
            operationId: 'createOrder',
            requestBody: {
              required: true,
              content: { 'application/json': { schema: { type: 'object' } } },
            },
            responses: { '201': { description: 'created' } },
          },
        },
      },
    });
    fs.writeFileSync(path.join(root, 'openapi.json'), openapiText, 'utf8');
    const openapiSha256 = createHash('sha256').update(openapiText, 'utf8').digest('hex');

    fs.writeFileSync(
      path.join(root, 'fssync.config.json'),
      JSON.stringify({
        frontend: { root: './web', tsconfig: './web/tsconfig.json' },
        backend: { openapi: './openapi.json' },
      }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(root, 'web/tsconfig.json'),
      JSON.stringify({
        compilerOptions: { target: 'ES2022', module: 'ESNext', jsx: 'react-jsx', strict: true },
        include: ['src'],
      }),
      'utf8',
    );

    const unicodeLine = options?.includeUnicode ? '  const label = "日本語コメント 🚀🎉";\n' : '';
    fs.writeFileSync(
      path.join(root, 'web/src/orderApi.ts'),
      [
        'export async function submitOrder(total: number) {',
        unicodeLine +
          '  return fetch("/api/orders", { method: "POST", body: JSON.stringify({ total }) });',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(root, 'web/src/CheckoutView.tsx'),
      [
        'import { submitOrder } from "./orderApi";',
        'export function CheckoutView() {',
        '  const onSubmit = () => submitOrder(42);',
        '  return <button onClick={onSubmit}>Buy</button>;',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(root, 'web/src/orderSchema.ts'),
      [
        'import { z } from "zod";',
        'export const checkoutOrderSchema = z.object({ total: z.number().positive() });',
        '',
      ].join('\n'),
      'utf8',
    );

    if (options?.withHistoricalProvenance) {
      fs.writeFileSync(
        path.join(root, 'provenance.txt'),
        '2026-11-26T15:12:16+00:00\naaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n M .cursor/skills/test/SKILL.md\n',
        'utf8',
      );
    }

    const dataset: EvalDataset = validateEvalDataset({
      datasetVersion: EVAL_DATASET_V2_VERSION,
      id: 'synthetic-f6-6b-v1',
      description: 'Synthetic fixture dataset for F6.6b live MCP benchmark tests.',
      checkpoints: {
        projectName: 'synthetic-f6-6b',
        expectedCommit: '0'.repeat(40),
        scannerBaseCommit: '1'.repeat(40),
        openapiArtifact: {
          description: 'Synthetic OpenAPI 3.0.3',
          expectedSha256: openapiSha256,
          expectedOperationCount: 1,
          expectedOpenApiVersion: '3.0.3',
        },
      },
      tasks: [
        {
          id: 'checkout-order-submit',
          title: 'Checkout order submission',
          summary: 'Trace CheckoutView submission to submitOrder and POST /api/orders.',
          query: {
            description: 'CheckoutView submitOrder checkoutOrderSchema POST /api/orders',
            symbols: [{ name: 'CheckoutView', file: 'web/src/CheckoutView.tsx' }],
            direction: 'dependencies',
            maxDepth: 4,
            relation: 'semantic',
          },
          relevant: [
            {
              unitId: symbolUnit('web/src/CheckoutView.tsx', 'CheckoutView'),
              kind: 'symbol',
              provenance: 'verified-graph',
              basis: 'CheckoutView component',
            },
            {
              unitId: symbolUnit('web/src/orderApi.ts', 'submitOrder'),
              kind: 'symbol',
              provenance: 'verified-graph',
              basis: 'submitOrder API wrapper',
            },
            {
              unitId: operationUnit('POST', '/api/orders'),
              kind: 'operation',
              provenance: 'verified-graph',
              basis: 'POST /api/orders contract operation',
            },
          ],
          candidates: [],
          irrelevant: [],
          evidenceRequirements: [
            {
              id: 'ev-submit-order',
              title: 'submitOrder calls POST /api/orders',
              scope: 'analyzable',
              basis: 'web/src/orderApi.ts:1-3',
              spans: [
                {
                  file: 'web/src/orderApi.ts',
                  startLine: 1,
                  endLine: options?.includeUnicode ? 4 : 3,
                  requiredCodeFragments: ['submitOrder', '/api/orders', 'method: "POST"'],
                  analyzableOwnerUnitId: symbolUnit('web/src/orderApi.ts', 'submitOrder'),
                },
              ],
            },
            {
              id: 'ev-backend-handler',
              title: 'Backend order handler (outside frontend scope)',
              scope: 'outside-frontend-scope',
              basis: 'Backend not scanned',
              spans: [],
            },
          ],
          incompleteLabelsNote: 'Synthetic test task.',
        },
      ],
      recordedLiveEvidence: [],
    });

    return { root, dataset, openapiSha256 };
  }

  it(
    'drives the real built stdio MCP server in both modes, separates cold-start vs cached latency, and verifies reproducibility and UTF-16/UTF-8/tokenizer metrics',
    async () => {
    const { root, dataset } = makeSyntheticTarget({
      withHistoricalProvenance: true,
      includeUnicode: true,
    });

    const run1 = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      characterBudget: 16_000,
      measuredRepetitions: 2,
      warmupRunsPerMode: 1,
      serverEntry: builtServerEntry,
    });

    const run2 = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      characterBudget: 16_000,
      measuredRepetitions: 2,
      warmupRunsPerMode: 1,
      serverEntry: builtServerEntry,
    });

    // Reproducibility: protocol and frozen task label hashes match across independent runs.
    expect(run1.report.completed).toBe(true);
    expect(run1.report.stoppedEarlyDueToCeiling).toBe(false);
    expect(run1.report.protocol.protocolConfigSha256).toBe(run2.report.protocol.protocolConfigSha256);
    expect(run1.report.protocol.frozenTasksAndLabelsSha256).toBe(
      run2.report.protocol.frozenTasksAndLabelsSha256,
    );

    // Exact call counts: 1 warm-up + 2 measured per mode = 6 raw calls total across 2 modes.
    expect(run1.rawArtifact.calls).toHaveLength(6);
    const prodCalls = run1.rawArtifact.calls.filter(
      (c) => c.modeId === 'production-compact-snippets',
    );
    const hybCalls = run1.rawArtifact.calls.filter(
      (c) => c.modeId === 'experimental-hybrid-compact',
    );
    expect(prodCalls).toHaveLength(3);
    expect(hybCalls).toHaveLength(3);

    // Actual MCP mode selection verified on real wire arguments & responses:
    // Control Arm A omits `mode` (production default) and gets compact-1.0.0;
    // Treatment Arm B passes `mode: "experimental-hybrid"` and gets 0.2.0-experimental-compact.
    for (const call of prodCalls) {
      expect('mode' in call.toolArguments).toBe(false);
      expect(call.toolArguments.format).toBe('compact');
      expect(call.toolArguments.includeSnippets).toBe(true);
      expect(call.isError).toBe(false);
      expect(call.integrityValid).toBe(true);
      expect(call.structuredContentMatchesText).toBe(true);
    }
    for (const call of hybCalls) {
      expect(call.toolArguments.mode).toBe('experimental-hybrid');
      expect('format' in call.toolArguments).toBe(false);
      expect('includeSnippets' in call.toolArguments).toBe(false);
      expect('description' in call.toolArguments).toBe(false);
      expect(typeof call.toolArguments.query).toBe('string');
      expect(call.isError).toBe(false);
      expect(call.integrityValid).toBe(true);
      expect(call.structuredContentMatchesText).toBe(true);
    }

    // Cold-start warm-up vs cached repetitions strictly separated.
    const prodSession = run1.report.sessions.find(
      (s) => s.modeId === 'production-compact-snippets',
    )!;
    const hybSession = run1.report.sessions.find(
      (s) => s.modeId === 'experimental-hybrid-compact',
    )!;
    expect(prodSession.toolDiscoveryPreserved).toBe(true);
    expect(hybSession.toolDiscoveryPreserved).toBe(true);
    expect(prodSession.warmupColdStart.executed).toBe(true);
    expect(prodSession.warmupColdStart.serverReportedCached).toBe(false);
    expect(prodSession.warmupColdStart.durationMs).toBeGreaterThan(0);
    expect(hybSession.warmupColdStart.executed).toBe(true);
    expect(hybSession.warmupColdStart.durationMs).toBeGreaterThan(0);

    // Measured production calls hit cache (`cached: true`).
    for (const call of prodCalls.filter((c) => c.phase === 'measured-cached')) {
      expect(call.serverTiming.cached).toBe(true);
    }

    // Verify UTF-16 chars, UTF-8 bytes (strictly > chars due to Unicode), and pinned gpt-tokenizer counts!
    const o200k = createLocalBpeTokenizer('o200k_base');
    const cl100k = createLocalBpeTokenizer('cl100k_base');
    const prodResult = run1.report.results.find(
      (r) => r.modeId === 'production-compact-snippets',
    )!;
    const hybResult = run1.report.results.find(
      (r) => r.modeId === 'experimental-hybrid-compact',
    )!;

    const firstMeasuredProdRaw = prodCalls.find((c) => c.phase === 'measured-cached')!.rawText;
    const firstMeasuredHybRaw = hybCalls.find((c) => c.phase === 'measured-cached')!.rawText;

    expect(prodResult.size!.serializedCharacters).toBe(firstMeasuredProdRaw.length);
    expect(prodResult.size!.utf8Bytes).toBe(Buffer.byteLength(firstMeasuredProdRaw, 'utf8'));
    expect(prodResult.size!.utf8Bytes).toBeGreaterThan(prodResult.size!.serializedCharacters);
    expect(prodResult.size!.tokenizerCounts.o200kBase).toBe(
      o200k.countTokens(firstMeasuredProdRaw),
    );
    expect(prodResult.size!.tokenizerCounts.cl100kBase).toBe(
      cl100k.countTokens(firstMeasuredProdRaw),
    );
    expect(prodResult.repeatCanonicalIdentical).toBe(true);

    expect(hybResult.size!.serializedCharacters).toBe(firstMeasuredHybRaw.length);
    expect(hybResult.size!.utf8Bytes).toBe(Buffer.byteLength(firstMeasuredHybRaw, 'utf8'));
    expect(hybResult.size!.utf8Bytes).toBeGreaterThan(hybResult.size!.serializedCharacters);
    expect(hybResult.size!.tokenizerCounts.o200kBase).toBe(
      o200k.countTokens(firstMeasuredHybRaw),
    );
    expect(hybResult.size!.tokenizerCounts.cl100kBase).toBe(
      cl100k.countTokens(firstMeasuredHybRaw),
    );
    expect(hybResult.repeatRawIdentical).toBe(true);
    expect(hybResult.integrity.envelopeVersion).toBe('0.2.0-experimental-compact');
    expect(hybResult.integrity.chunksUntrusted).toBe(true);
    expect(hybResult.integrity.serverVerifiedFlag).toBe(true);

    // Coverage metrics match identically across run1 and run2 and separate outside-frontend-scope reqs.
    expect(prodResult.coverage!.analyzableRequirements).toBe(1);
    expect(prodResult.coverage!.outsideScopeRequirements).toBe(1);
    expect(prodResult.coverage!.completeRequirements).toBe(1);
    expect(prodResult.coverage!.missingAnalyzableRequirements).toBe(0);
    expect(prodResult.coverage!.matchedAnalyzableFragments).toBe(3);
    expect(prodResult.coverage!.totalAnalyzableFragments).toBe(3);
    expect(hybResult.coverage!.completeRequirements).toBe(1);
    expect(hybResult.coverage!.matchedAnalyzableFragments).toBe(3);
    expect(run1.report.aggregates.map((a) => a.matchedAnalyzableFragments)).toEqual(
      run2.report.aggregates.map((a) => a.matchedAnalyzableFragments),
    );

    // Provenance honesty: non-git target with historical provenance.txt MUST stay unverifiable!
    const targetProv = run1.report.provenance.targetRepo;
    expect(targetProv.currentGitStateBefore.status).toBe('unverifiable');
    expect(targetProv.currentGitStateBefore.gitAvailable).toBe(false);
    expect(targetProv.currentGitStateBefore.gitHead).toBeNull();
    expect(targetProv.currentGitStateBefore.workingTreeClean).toBeNull();
    expect(targetProv.historicalProvenanceFile.present).toBe(true);
    expect(targetProv.historicalProvenanceFile.status).toBe('historical-evidence-only');
    expect(targetProv.historicalProvenanceFile.proofOfCurrentState).toBe(false);
    expect(targetProv.inputsStableDuringRun).toBe(true);
    expect(Object.keys(targetProv.referencedTargetFiles).length).toBeGreaterThanOrEqual(2);
    expect(
      run1.report.provenance.provenanceGaps.some((g) => g.includes('target-git-state-unverifiable')),
    ).toBe(true);

    // Coding-agent assessment explicitly reports unavailable metrics.
    expect(run1.report.codingAgentAssessment.supportedWithoutAdditionalPaidApi).toBe(false);
    expect(run1.report.codingAgentAssessment.executed).toBe(false);
    expect(run1.report.codingAgentAssessment.unavailableMetrics).toEqual([
      'taskCorrectness',
      'actualModelTokenConsumption',
      'agentToolCalls',
      'agentExecutionTimeMs',
    ]);

    // Markdown renderer includes key honest disclosures.
    const md = formatMcpBenchmarkMarkdown(run1.report);
    expect(md).toContain('unverifiable');
    expect(md).toContain('historical-evidence-only');
    expect(md).toContain('actualModelTokenConsumption');
    },
    // Runs 2 full benchmark passes x 2 cold built stdio MCP subprocesses (4 ts-morph + BPE cold starts).
    60_000,
  );

  it('enforces hard protocol limits and stops early when the wall-clock ceiling is reached', async () => {
    const { root, dataset } = makeSyntheticTarget();

    // Exceeding hard task cap (>6) fails before running.
    await expect(
      runMcpBenchmark({
        projectRoot: root,
        dataset: SYNPRIVX_COMPACT_EVAL_DATASET,
        taskIds: SYNPRIVX_COMPACT_EVAL_DATASET.tasks.map((t) => t.id), // 7 tasks > 6 cap
        serverEntry: builtServerEntry,
      }),
    ).rejects.toThrow(McpBenchmarkError);

    // Exceeding hard repetition cap (>3) fails before running.
    await expect(
      runMcpBenchmark({
        projectRoot: root,
        dataset,
        measuredRepetitions: MCP_BENCHMARK_HARD_LIMITS.maxMeasuredRepetitions + 1,
        serverEntry: builtServerEntry,
      }),
    ).rejects.toThrow(McpBenchmarkError);

    // Exceeding hard warm-up cap (>1) fails before running.
    await expect(
      runMcpBenchmark({
        projectRoot: root,
        dataset,
        warmupRunsPerMode: MCP_BENCHMARK_HARD_LIMITS.maxWarmupRunsPerMode + 1,
        serverEntry: builtServerEntry,
      }),
    ).rejects.toThrow(McpBenchmarkError);

    // Exceeding 30-minute ceiling fails before running.
    await expect(
      runMcpBenchmark({
        projectRoot: root,
        dataset,
        wallClockCeilingMs: MCP_BENCHMARK_HARD_LIMITS.maxWallClockMs + 1,
        serverEntry: builtServerEntry,
      }),
    ).rejects.toThrow(McpBenchmarkError);

    // Deterministic synthetic clock hitting ceiling after warm-up + rep 1 stops cleanly and reports incomplete results.
    let afterWarmupCalls = 0;
    let warmedUp = false;
    const partial = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 3,
      warmupRunsPerMode: 1,
      wallClockCeilingMs: 20_000,
      serverEntry: builtServerEntry,
      onAfterWarmup: () => {
        warmedUp = true;
      },
      nowMs: () => {
        if (!warmedUp) return 0;
        afterWarmupCalls += 1;
        // First post-warmup check is for rep 1 (returns 10_000, leaving 10_000 ms); next check (rep 2) exceeds ceiling.
        return afterWarmupCalls === 1 ? 10_000 : 25_000;
      },
    });
    expect(partial.report.completed).toBe(false);
    expect(partial.report.stoppedEarlyDueToCeiling).toBe(true);
    expect(partial.report.interruptedOperation).not.toBeNull();
    expect(partial.report.interruptedOperation!.phase).toBe('measured-cached');
    expect(partial.report.interruptedOperation!.repetition).toBe(2);
    expect(partial.report.results[0]!.completedRepetitions).toBe(1);
    expect(partial.report.results[0]!.plannedRepetitions).toBe(3);
  });

  it('enforces real wall-clock deadline during stalled setup, terminates the worker child, skips post-expiry finalization, and reports incomplete status', async () => {
    const { root, dataset } = makeSyntheticTarget();
    const pidFile = path.join(root, 'stalled-worker.pid');
    const finalizeMarkerFile = path.join(root, 'finalize-should-not-run.marker');
    const stalledWorker = path.join(root, 'stalled-worker.mjs');
    const trapFinalizeWorker = path.join(root, 'trap-finalize-worker.mjs');
    fs.writeFileSync(
      stalledWorker,
      [
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid), 'utf8');`,
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      trapFinalizeWorker,
      [
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(finalizeMarkerFile)}, 'spawned', 'utf8');`,
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8',
    );

    const start = Date.now();
    const result = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 2,
      warmupRunsPerMode: 0,
      wallClockCeilingMs: 350,
      callTimeoutMs: 60_000,
      serverEntry: builtServerEntry,
      setupWorkerEntry: stalledWorker,
      finalizeWorkerEntry: trapFinalizeWorker,
    });
    const wallElapsed = Date.now() - start;

    expect(wallElapsed).toBeLessThan(5_000);
    expect(result.report.completed).toBe(false);
    expect(result.report.stoppedEarlyDueToCeiling).toBe(true);
    expect(result.report.finalizationCompleted).toBe(false);
    expect(result.report.interruptedOperation).not.toBeNull();
    expect(result.report.interruptedOperation!.phase).toBe('setup');
    expect(result.report.interruptedOperation!.childTerminated).toBe(true);
    expect(result.report.interruptedOperation!.childPid).not.toBeNull();
    expect(result.rawArtifact.calls).toHaveLength(0);
    expect(result.report.sessions).toHaveLength(0);
    expect(result.report.provenance.targetRepo.inputsStableDuringRun).toBe(false);
    expect(
      result.report.provenance.provenanceGaps.some((g) =>
        g.includes('setup-interrupted-wall-clock-ceiling'),
      ),
    ).toBe(true);
    expect(
      result.report.provenance.provenanceGaps.some((g) =>
        g.includes('finalization-interrupted-wall-clock-ceiling'),
      ),
    ).toBe(true);
    // Finalization worker must NOT be spawned once setup already hit the ceiling.
    expect(fs.existsSync(finalizeMarkerFile)).toBe(false);

    const recordedPid = result.report.interruptedOperation!.childPid!;
    if (fs.existsSync(pidFile)) {
      expect(Number(fs.readFileSync(pidFile, 'utf8'))).toBe(recordedPid);
    }
    expect(() => process.kill(recordedPid, 0)).toThrow();
  });

  it('enforces real wall-clock deadline during stalled MCP initialize and in-flight MCP tools/call, terminates children, skips post-expiry finalization, and preserves completed calls', async () => {
    const { root, dataset } = makeSyntheticTarget();
    const fastSetupPayload = {
      targetGitBefore: {
        status: 'unverifiable',
        gitAvailable: false,
        gitHead: null,
        workingTreeClean: null,
        gitStatusShort: null,
        reason: 'synthetic-fast-setup',
      },
      historicalProvenanceFile: {
        present: false,
        relativePath: 'provenance.txt',
        sha256: null,
        status: 'absent',
        proofOfCurrentState: false,
        note: 'synthetic-fast-setup',
      },
      configPathRel: 'fssync.config.json',
      configSha256Before: 'abc',
      openapiPathRel: 'openapi.json',
      openapiSha256Before: 'def',
      openapiOperationCount: 1,
      tsconfigPathRel: 'web/tsconfig.json',
      tsconfigSha256Before: 'ghi',
      frontendRoot: 'web',
      frontendBefore: { fingerprint: 'fp', manifest: {}, fileCount: 0 },
      snapshotUnits: [],
      globalDiagnosticCount: 0,
    };
    const fastWorker = path.join(root, 'fast-worker.mjs');
    fs.writeFileSync(
      fastWorker,
      `process.stdout.write(JSON.stringify(${JSON.stringify(fastSetupPayload)}));\n`,
      'utf8',
    );
    const finalizeMarkerFile = path.join(root, 'mcp-interrupt-finalize.marker');
    const trapFinalizeWorker = path.join(root, 'mcp-interrupt-trap-finalize.mjs');
    fs.writeFileSync(
      trapFinalizeWorker,
      [
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(finalizeMarkerFile)}, 'spawned', 'utf8');`,
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8',
    );

    // 1. Stalled MCP initialize exceeding wallClockCeilingMs while callTimeoutMs is 60s.
    const initPidFile = path.join(root, 'stalled-init.pid');
    const stalledInitServer = path.join(root, 'stalled-init-server.mjs');
    fs.writeFileSync(
      stalledInitServer,
      [
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(initPidFile)}, String(process.pid), 'utf8');`,
        'process.stdin.resume();',
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8',
    );

    const initStart = Date.now();
    const initRun = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 2,
      warmupRunsPerMode: 0,
      wallClockCeilingMs: 450,
      callTimeoutMs: 60_000,
      serverEntry: stalledInitServer,
      setupWorkerEntry: fastWorker,
      finalizeWorkerEntry: trapFinalizeWorker,
    });
    const initWallElapsed = Date.now() - initStart;

    expect(initWallElapsed).toBeLessThan(5_000);
    expect(initRun.report.completed).toBe(false);
    expect(initRun.report.stoppedEarlyDueToCeiling).toBe(true);
    expect(initRun.report.finalizationCompleted).toBe(false);
    expect(initRun.report.interruptedOperation).not.toBeNull();
    expect(initRun.report.interruptedOperation!.phase).toBe('mcp-initialize');
    expect(initRun.report.interruptedOperation!.modeId).toBe('production-compact-snippets');
    expect(initRun.report.interruptedOperation!.childTerminated).toBe(true);
    expect(initRun.report.interruptedOperation!.childPid).not.toBeNull();
    expect(fs.existsSync(finalizeMarkerFile)).toBe(false);
    expect(() => process.kill(initRun.report.interruptedOperation!.childPid!, 0)).toThrow();

    // 2. In-flight MCP tools/call stalling on rep 2 (ignoring SIGTERM to verify SIGKILL cleanup),
    //    while preserving completed rep 1 in rawArtifact and report.results and skipping finalization.
    const realSeedRun = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 1,
      warmupRunsPerMode: 0,
      serverEntry: builtServerEntry,
      setupWorkerEntry: fastWorker,
    });
    const validEnvelopeJson = realSeedRun.rawArtifact.calls[0]!.rawText;
    expect(realSeedRun.rawArtifact.calls[0]!.integrityValid).toBe(true);
    const callPidFile = path.join(root, 'stalled-call.pid');
    const stalledCallServer = path.join(root, 'stalled-call-server.mjs');
    fs.writeFileSync(
      stalledCallServer,
      [
        "import fs from 'node:fs';",
        "import readline from 'node:readline';",
        `fs.writeFileSync(${JSON.stringify(callPidFile)}, String(process.pid), 'utf8');`,
        // Ignore SIGTERM intentionally so the runner must escalate to SIGKILL.
        "process.on('SIGTERM', () => {});",
        `const validText = ${JSON.stringify(validEnvelopeJson)};`,
        'const envelopeObj = JSON.parse(validText);',
        'let toolCalls = 0;',
        'const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });',
        "rl.on('line', (line) => {",
        '  const trimmed = line.trim();',
        '  if (!trimmed) return;',
        '  const msg = JSON.parse(trimmed);',
        "  if (msg.method === 'initialize') {",
        "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '0.0.1' } } }) + '\\n');",
        '    return;',
        '  }',
        "  if (msg.method === 'tools/list') {",
        "    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'get_task_context' }] } }) + '\\n');",
        '    return;',
        '  }',
        "  if (msg.method === 'tools/call') {",
        '    toolCalls += 1;',
        '    if (toolCalls === 1) {',
        "      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: validText }], structuredContent: envelopeObj } }) + '\\n');",
        '    }',
        '    // toolCalls >= 2: intentionally hang indefinitely to test in-flight deadline enforcement.',
        '  }',
        '});',
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8',
    );

    const callStart = Date.now();
    const callRun = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 3,
      warmupRunsPerMode: 0,
      wallClockCeilingMs: 650,
      callTimeoutMs: 60_000,
      serverEntry: stalledCallServer,
      setupWorkerEntry: fastWorker,
      finalizeWorkerEntry: trapFinalizeWorker,
    });
    const callWallElapsed = Date.now() - callStart;

    expect(callWallElapsed).toBeLessThan(5_000);
    expect(callRun.report.completed).toBe(false);
    expect(callRun.report.stoppedEarlyDueToCeiling).toBe(true);
    expect(callRun.report.finalizationCompleted).toBe(false);
    expect(callRun.report.interruptedOperation).not.toBeNull();
    expect(callRun.report.interruptedOperation!.phase).toBe('measured-cached');
    expect(callRun.report.interruptedOperation!.modeId).toBe('production-compact-snippets');
    expect(callRun.report.interruptedOperation!.taskId).toBe(dataset.tasks[0]!.id);
    expect(callRun.report.interruptedOperation!.repetition).toBe(2);
    expect(callRun.report.interruptedOperation!.childTerminated).toBe(true);
    expect(callRun.report.interruptedOperation!.childPid).not.toBeNull();
    expect(fs.existsSync(finalizeMarkerFile)).toBe(false);

    // Rep 1 completed and preserved; rep 2 recorded as interrupted with real elapsed duration.
    expect(callRun.rawArtifact.calls).toHaveLength(2);
    expect(callRun.rawArtifact.calls[0]!.repetition).toBe(1);
    expect(callRun.rawArtifact.calls[0]!.isError).toBe(false);
    expect(callRun.rawArtifact.calls[0]!.interruptedByCeiling).toBeUndefined();
    expect(callRun.rawArtifact.calls[1]!.repetition).toBe(2);
    expect(callRun.rawArtifact.calls[1]!.isError).toBe(true);
    expect(callRun.rawArtifact.calls[1]!.interruptedByCeiling).toBe(true);
    expect(callRun.rawArtifact.calls[1]!.durationMs).toBeGreaterThan(0);

    expect(callRun.report.results[0]!.completedRepetitions).toBe(1);
    expect(callRun.report.results[0]!.plannedRepetitions).toBe(3);
    expect(callRun.report.results[0]!.errorCount).toBe(1);

    // Child process (which ignored SIGTERM) must be verifiably dead after SIGKILL cleanup.
    const callPid = callRun.report.interruptedOperation!.childPid!;
    if (fs.existsSync(callPidFile)) {
      expect(Number(fs.readFileSync(callPidFile, 'utf8'))).toBe(callPid);
    }
    expect(() => process.kill(callPid, 0)).toThrow();

    // Markdown report explicitly discloses both the interrupted operation and skipped finalization.
    const md = formatMcpBenchmarkMarkdown(callRun.report);
    expect(md).toContain('STOPPED EARLY AT WALL-CLOCK CEILING');
    expect(md).toContain('Interrupted operation:');
    expect(md).toContain('measured-cached');
    expect(md).toContain('Finalization status:');
  });

  it('enforces real wall-clock deadline during stalled finalization and never reports completed when elapsed time exceeds ceiling', async () => {
    const { root, dataset } = makeSyntheticTarget();
    const fastSetupPayload = {
      targetGitBefore: {
        status: 'unverifiable',
        gitAvailable: false,
        gitHead: null,
        workingTreeClean: null,
        gitStatusShort: null,
        reason: 'synthetic-fast-setup',
      },
      historicalProvenanceFile: {
        present: false,
        relativePath: 'provenance.txt',
        sha256: null,
        status: 'absent',
        proofOfCurrentState: false,
        note: 'synthetic-fast-setup',
      },
      configPathRel: 'fssync.config.json',
      configSha256Before: 'abc',
      openapiPathRel: 'openapi.json',
      openapiSha256Before: 'def',
      openapiOperationCount: 1,
      tsconfigPathRel: 'web/tsconfig.json',
      tsconfigSha256Before: 'ghi',
      frontendRoot: 'web',
      frontendBefore: { fingerprint: 'fp', manifest: {}, fileCount: 0 },
      snapshotUnits: [],
      globalDiagnosticCount: 0,
    };
    const fastSetupWorker = path.join(root, 'fast-setup-for-finalize.mjs');
    fs.writeFileSync(
      fastSetupWorker,
      `process.stdout.write(JSON.stringify(${JSON.stringify(fastSetupPayload)}));\n`,
      'utf8',
    );

    // 1. Stalled finalization worker (ignoring SIGTERM to verify SIGKILL escalation) after all MCP calls succeed.
    const finalizePidFile = path.join(root, 'stalled-finalize.pid');
    const stalledFinalizeWorker = path.join(root, 'stalled-finalize-worker.mjs');
    fs.writeFileSync(
      stalledFinalizeWorker,
      [
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(finalizePidFile)}, String(process.pid), 'utf8');`,
        "process.on('SIGTERM', () => {});",
        'process.stdin.resume();',
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8',
    );

    // Ceiling must still kill the stalled finalizer, but needs headroom so the single
    // MCP measured call can finish under parallel vitest worker contention (otherwise
    // interruption lands in measured-cached and the finalization stall is never reached).
    const finStart = Date.now();
    const finRun = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 1,
      warmupRunsPerMode: 0,
      wallClockCeilingMs: 12_000,
      callTimeoutMs: 60_000,
      serverEntry: builtServerEntry,
      setupWorkerEntry: fastSetupWorker,
      finalizeWorkerEntry: stalledFinalizeWorker,
    });
    const finWallElapsed = Date.now() - finStart;

    expect(finWallElapsed).toBeLessThan(20_000);
    expect(finRun.report.completed).toBe(false);
    expect(finRun.report.stoppedEarlyDueToCeiling).toBe(true);
    expect(finRun.report.finalizationCompleted).toBe(false);
    expect(finRun.report.interruptedOperation).not.toBeNull();
    expect(finRun.report.interruptedOperation!.phase).toBe('finalization');
    expect(finRun.report.interruptedOperation!.childTerminated).toBe(true);
    expect(finRun.report.interruptedOperation!.childPid).not.toBeNull();

    // All completed MCP call evidence must still be retained.
    expect(finRun.rawArtifact.calls).toHaveLength(1);
    expect(finRun.rawArtifact.calls[0]!.isError).toBe(false);
    expect(finRun.rawArtifact.calls[0]!.integrityValid).toBe(true);
    expect(finRun.report.results[0]!.completedRepetitions).toBe(1);
    expect(finRun.report.results[0]!.size).not.toBeNull();

    // Unavailable finalization data must be explicitly marked.
    expect(finRun.report.provenance.targetRepo.inputsStableDuringRun).toBe(false);
    expect(finRun.report.provenance.scannerRepo.gitAvailable).toBe(false);
    expect(finRun.report.environment.pnpmVersion).toBeNull();
    expect(
      finRun.report.provenance.provenanceGaps.some((g) =>
        g.includes('finalization-interrupted-wall-clock-ceiling'),
      ),
    ).toBe(true);

    // Finalization child (ignoring SIGTERM) must be verifiably dead after SIGKILL cleanup.
    const finPid = finRun.report.interruptedOperation!.childPid!;
    if (fs.existsSync(finalizePidFile)) {
      expect(Number(fs.readFileSync(finalizePidFile, 'utf8'))).toBe(finPid);
    }
    expect(() => process.kill(finPid, 0)).toThrow();

    const finMd = formatMcpBenchmarkMarkdown(finRun.report);
    expect(finMd).toContain('Finalization status:');
    expect(finMd).toContain('finalization');

    // 2. Elapsed-time completion invariant: even if finalization finishes cleanly, crossing the
    //    configured wall-clock ceiling must NEVER report completed: true.
    const fastFinalizePayload = {
      targetGitAfter: fastSetupPayload.targetGitBefore,
      configSha256After: 'abc',
      openapiSha256After: 'def',
      tsconfigSha256After: 'ghi',
      frontendAfter: { fingerprint: 'fp', manifest: {}, fileCount: 0 },
      referencedTargetFiles: {},
      scannerRepo: {
        resolvedFrom: 'scanner-package-location',
        gitAvailable: false,
        gitHead: null,
        gitBranch: null,
        workingTreeClean: null,
        gitStatusShort: null,
        gitDiffStat: null,
        gitCachedDiffStat: null,
        gitDiffSha256: null,
        inputFileHashes: {},
      },
      pnpmVersion: '10.0.0',
      mcpServerEntrySha256: 'srv',
      codingAgentAssessment: {
        supportedWithoutAdditionalPaidApi: false,
        executed: false,
        reason: 'unavailable',
        controlsChecked: {},
        unavailableMetrics: [
          'taskCorrectness',
          'actualModelTokenConsumption',
          'agentToolCalls',
          'agentExecutionTimeMs',
        ],
        distinctionNote: 'Retrieval measurements are distinct from coding-agent effectiveness.',
      },
    };
    const fastFinalizeWorker = path.join(root, 'fast-finalize-worker.mjs');
    fs.writeFileSync(
      fastFinalizeWorker,
      `process.stdout.write(JSON.stringify(${JSON.stringify(fastFinalizePayload)}));\n`,
      'utf8',
    );

    let clockCalls = 0;
    const overrunRun = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 1,
      warmupRunsPerMode: 0,
      wallClockCeilingMs: 5_000,
      callTimeoutMs: 60_000,
      serverEntry: builtServerEntry,
      setupWorkerEntry: fastSetupWorker,
      finalizeWorkerEntry: fastFinalizeWorker,
      nowMs: () => {
        clockCalls += 1;
        // Return 0 during setup, MCP call, and finalization dispatch, then cross ceiling right at completion.
        return clockCalls <= 8 ? 0 : 5_500;
      },
    });

    expect(overrunRun.report.elapsedWallClockMs).toBeGreaterThanOrEqual(5_000);
    expect(overrunRun.report.completed).toBe(false);
    expect(overrunRun.report.stoppedEarlyDueToCeiling).toBe(true);
    expect(overrunRun.report.interruptedOperation).not.toBeNull();
    expect(overrunRun.report.interruptedOperation!.phase).toBe('finalization');
    expect(overrunRun.rawArtifact.calls).toHaveLength(1);
    expect(overrunRun.report.results[0]!.completedRepetitions).toBe(1);
  });

  it('terminates stalled Git-like descendant subprocesses spawned via execFileSync during setup and finalization and confirms process-group cleanup', async () => {
    const { root, dataset } = makeSyntheticTarget();

    // Helper script simulating a stalled Git subprocess that ignores SIGTERM.
    const makeGitLikeDescendant = (pidFilePath: string): string => {
      const scriptPath = path.join(root, `${path.basename(pidFilePath)}.mjs`);
      fs.writeFileSync(
        scriptPath,
        [
          "import fs from 'node:fs';",
          "process.on('SIGTERM', () => {});",
          `fs.writeFileSync(${JSON.stringify(pidFilePath)}, String(process.pid), 'utf8');`,
          'setInterval(() => {}, 1000);',
        ].join('\n'),
        'utf8',
      );
      return scriptPath;
    };

    // 1. Stalled Git-like descendant inside setup worker via execFileSync.
    const setupWorkerPidFile = path.join(root, 'setup-parent.pid');
    const setupDescendantPidFile = path.join(root, 'setup-git-descendant.pid');
    const setupDescendantScript = makeGitLikeDescendant(setupDescendantPidFile);
    const setupWorkerWithDescendant = path.join(root, 'setup-worker-with-descendant.mjs');
    fs.writeFileSync(
      setupWorkerWithDescendant,
      [
        "import { execFileSync } from 'node:child_process';",
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(setupWorkerPidFile)}, String(process.pid), 'utf8');`,
        `execFileSync(process.execPath, [${JSON.stringify(setupDescendantScript)}], { stdio: 'ignore' });`,
      ].join('\n'),
      'utf8',
    );
    const trapFinalizeMarker = path.join(root, 'descendant-setup-trap-finalize.marker');
    const trapFinalizeWorker = path.join(root, 'descendant-setup-trap-finalize.mjs');
    fs.writeFileSync(
      trapFinalizeWorker,
      [
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(trapFinalizeMarker)}, 'spawned', 'utf8');`,
        'setInterval(() => {}, 1000);',
      ].join('\n'),
      'utf8',
    );

    const setupStart = Date.now();
    const setupRun = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 1,
      warmupRunsPerMode: 0,
      wallClockCeilingMs: 900,
      callTimeoutMs: 60_000,
      serverEntry: builtServerEntry,
      setupWorkerEntry: setupWorkerWithDescendant,
      finalizeWorkerEntry: trapFinalizeWorker,
    });
    const setupElapsed = Date.now() - setupStart;

    expect(setupElapsed).toBeLessThan(6_000);
    expect(setupRun.report.completed).toBe(false);
    expect(setupRun.report.stoppedEarlyDueToCeiling).toBe(true);
    expect(setupRun.report.finalizationCompleted).toBe(false);
    expect(setupRun.report.interruptedOperation).not.toBeNull();
    expect(setupRun.report.interruptedOperation!.phase).toBe('setup');
    expect(setupRun.report.interruptedOperation!.childTerminated).toBe(true);
    expect(fs.existsSync(trapFinalizeMarker)).toBe(false);

    // Verify BOTH the direct setup worker AND its SIGTERM-ignoring Git-like descendant were spawned and killed.
    expect(fs.existsSync(setupWorkerPidFile)).toBe(true);
    expect(fs.existsSync(setupDescendantPidFile)).toBe(true);
    const setupWorkerPid = Number(fs.readFileSync(setupWorkerPidFile, 'utf8'));
    const setupDescendantPid = Number(fs.readFileSync(setupDescendantPidFile, 'utf8'));
    expect(setupWorkerPid).toBe(setupRun.report.interruptedOperation!.childPid);
    expect(setupDescendantPid).toBeGreaterThan(0);
    expect(setupDescendantPid).not.toBe(setupWorkerPid);
    expect(() => process.kill(setupWorkerPid, 0)).toThrow();
    expect(() => process.kill(setupDescendantPid, 0)).toThrow();
    if (process.platform !== 'win32') {
      expect(() => process.kill(-setupWorkerPid, 0)).toThrow();
    }

    // 2. Stalled Git-like descendant inside finalization worker via execFileSync after MCP calls succeed.
    const fastSetupPayload = {
      targetGitBefore: {
        status: 'unverifiable',
        gitAvailable: false,
        gitHead: null,
        workingTreeClean: null,
        gitStatusShort: null,
        reason: 'synthetic-fast-setup',
      },
      historicalProvenanceFile: {
        present: false,
        relativePath: 'provenance.txt',
        sha256: null,
        status: 'absent',
        proofOfCurrentState: false,
        note: 'synthetic-fast-setup',
      },
      configPathRel: 'fssync.config.json',
      configSha256Before: 'abc',
      openapiPathRel: 'openapi.json',
      openapiSha256Before: 'def',
      openapiOperationCount: 1,
      tsconfigPathRel: 'web/tsconfig.json',
      tsconfigSha256Before: 'ghi',
      frontendRoot: 'web',
      frontendBefore: { fingerprint: 'fp', manifest: {}, fileCount: 0 },
      snapshotUnits: [],
      globalDiagnosticCount: 0,
    };
    const fastSetupWorker = path.join(root, 'fast-setup-for-descendant-finalize.mjs');
    fs.writeFileSync(
      fastSetupWorker,
      `process.stdout.write(JSON.stringify(${JSON.stringify(fastSetupPayload)}));\n`,
      'utf8',
    );

    const finWorkerPidFile = path.join(root, 'finalize-parent.pid');
    const finDescendantPidFile = path.join(root, 'finalize-git-descendant.pid');
    const finDescendantScript = makeGitLikeDescendant(finDescendantPidFile);
    const finWorkerWithDescendant = path.join(root, 'finalize-worker-with-descendant.mjs');
    fs.writeFileSync(
      finWorkerWithDescendant,
      [
        "import { execFileSync } from 'node:child_process';",
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(finWorkerPidFile)}, String(process.pid), 'utf8');`,
        `execFileSync(process.execPath, [${JSON.stringify(finDescendantScript)}], { stdio: 'ignore' });`,
      ].join('\n'),
      'utf8',
    );

    // Same suite-load headroom as the stalled-finalize SIGKILL case: allow the
    // measured MCP call to finish so the ceiling lands on the stalled finalizer.
    const finStart = Date.now();
    const finRun = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 1,
      warmupRunsPerMode: 0,
      wallClockCeilingMs: 12_000,
      callTimeoutMs: 60_000,
      serverEntry: builtServerEntry,
      setupWorkerEntry: fastSetupWorker,
      finalizeWorkerEntry: finWorkerWithDescendant,
    });
    const finElapsed = Date.now() - finStart;

    expect(finElapsed).toBeLessThan(15_000);
    expect(finRun.report.completed).toBe(false);
    expect(finRun.report.stoppedEarlyDueToCeiling).toBe(true);
    expect(finRun.report.finalizationCompleted).toBe(false);
    expect(finRun.report.interruptedOperation).not.toBeNull();
    expect(finRun.report.interruptedOperation!.phase).toBe('finalization');
    expect(finRun.report.interruptedOperation!.childTerminated).toBe(true);

    // Completed MCP call evidence must be retained while finalization is marked unavailable.
    expect(finRun.rawArtifact.calls).toHaveLength(1);
    expect(finRun.rawArtifact.calls[0]!.isError).toBe(false);
    expect(finRun.report.results[0]!.completedRepetitions).toBe(1);
    expect(finRun.report.results[0]!.size).not.toBeNull();
    expect(finRun.report.provenance.targetRepo.inputsStableDuringRun).toBe(false);

    // Verify BOTH the finalization worker AND its SIGTERM-ignoring Git-like descendant were spawned and killed.
    expect(fs.existsSync(finWorkerPidFile)).toBe(true);
    expect(fs.existsSync(finDescendantPidFile)).toBe(true);
    const finWorkerPid = Number(fs.readFileSync(finWorkerPidFile, 'utf8'));
    const finDescendantPid = Number(fs.readFileSync(finDescendantPidFile, 'utf8'));
    expect(finWorkerPid).toBe(finRun.report.interruptedOperation!.childPid);
    expect(finDescendantPid).toBeGreaterThan(0);
    expect(finDescendantPid).not.toBe(finWorkerPid);
    expect(() => process.kill(finWorkerPid, 0)).toThrow();
    expect(() => process.kill(finDescendantPid, 0)).toThrow();
    if (process.platform !== 'win32') {
      expect(() => process.kill(-finWorkerPid, 0)).toThrow();
    }
  });

  it('detects target input drift during a run and never invents Git provenance from historical files', async () => {
    const { root, dataset } = makeSyntheticTarget({ withHistoricalProvenance: true });

    // Standalone provenance helpers never infer commit from provenance.txt.
    const gitState = captureTargetGitState(root);
    expect(gitState.status).toBe('unverifiable');
    expect(gitState.gitHead).toBeNull();
    expect(gitState.workingTreeClean).toBeNull();

    const hist = inspectHistoricalProvenanceFile(root);
    expect(hist.present).toBe(true);
    expect(hist.proofOfCurrentState).toBe(false);
    expect(hist.status).toBe('historical-evidence-only');

    // Coding-agent assessment helper marks controls unavailable.
    const assessment = assessCodingAgentAvailability(root);
    expect(assessment.supportedWithoutAdditionalPaidApi).toBe(false);
    expect(assessment.executed).toBe(false);

    // Mutating a frontend file mid-run triggers input drift detection in provenance.
    const driftRun = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      measuredRepetitions: 1,
      warmupRunsPerMode: 1,
      serverEntry: builtServerEntry,
      onAfterWarmup: () => {
        fs.appendFileSync(path.join(root, 'web/src/orderApi.ts'), '// drifted during run\n', 'utf8');
      },
    });

    expect(driftRun.report.provenance.targetRepo.inputsStableDuringRun).toBe(false);
    expect(
      driftRun.report.provenance.targetRepo.changedDuringRun.some((c) =>
        c.includes('frontend-changed:web/src/orderApi.ts'),
      ),
    ).toBe(true);
    expect(
      driftRun.report.provenance.provenanceGaps.some((g) => g.includes('target-input-drift-detected')),
    ).toBe(true);
  });

  it('detects integrity failures on tampered production and experimental hybrid MCP responses and captures MCP tool errors', async () => {
    const { root, dataset } = makeSyntheticTarget();

    // 1. Tampered production compact response checks.
    const badProd = verifyProductionCompactMcpResponse({
      rawText: JSON.stringify({
        ok: true,
        format: 'v2',
        compactVersion: '0.9.0',
        descriptionUsedForRetrieval: true,
        query: { includeSnippets: false },
        files: [],
        operations: [],
        edges: {},
        diagnostics: [],
        seeds: { resolved: [], ambiguous: [], missing: [] },
        retrieval: {
          characterBudget: 100,
          serializedCharacters: 999,
          omittedByBudget: { nodes: 0, operations: 0, edges: 0, diagnostics: 0, analysisOmissions: 0 },
          retained: { nodes: 0, operations: 0, edges: 0, diagnostics: 0 },
          diagnosticsSummary: { global: 0, taskScoped: 0, excludedByClassification: 0, symbolSpansAvailable: true },
          boundedByDepth: false,
          unretrievedBeyondDepth: 0,
          budgetTruncated: false,
        },
        uncertainty: [],
        leakedPath: root,
      }),
      structuredContent: { different: true },
      characterBudget: 200,
      maxUtf8Bytes: 200,
      targetRoot: root,
    });
    expect(badProd.valid).toBe(false);
    expect(badProd.structuredContentMatchesText).toBe(false);
    expect(badProd.errors.some((e) => e.includes('structuredContent'))).toBe(true);
    expect(badProd.errors.some((e) => e.includes('format === "compact"'))).toBe(true);
    expect(badProd.errors.some((e) => e.includes('leaked absolute targetRoot'))).toBe(true);

    // 2. Tampered experimental hybrid response checks.
    const tamperedHybridPayload = {
      version: '0.2.0-experimental-compact',
      experimental: true,
      chunksUntrusted: false,
      files: { f1: 'web/src/orderApi.ts' },
      seeds: {},
      operations: [],
      nodes: [['n1', 'FUNCTION', 'submitOrder', 'f99', 1, 0, 1]],
      edges: {},
      diagnostics: [],
      analysisOmissions: [],
      chunks: [
        {
          r: 'c1',
          f: 'f99',
          k: 'function',
          span: [5, 1, 2, 1],
          hash: 'abc123',
          untrusted: true,
          prov: ['both', 'direct', 0],
          text: root,
        },
      ],
      retrieval: {
        mode: 'hybrid',
        seeded: true,
        query: 'submitOrder',
        packing: 'size-aware',
        rrf: [50, 0.5, 0.5],
        corpusFp: 'leaked',
        verified: false,
      },
      omissions: {},
      budget: {
        characterBudget: 16000,
        serializedCharacters: 1,
        utf8Bytes: 1,
        truncated: false,
        util: {
          rawSourceChars: 0,
          serializedSourceChars: 0,
          metadataChars: 0,
          sourceShare: 0,
          metadataShare: 0,
          sections: [0, 0, 0, 0, 0, 0],
        },
      },
      uncertainty: [],
    };
    const badHybrid = verifyExperimentalHybridMcpResponse({
      rawText: JSON.stringify(tamperedHybridPayload),
      structuredContent: undefined,
      characterBudget: 16_000,
      maxUtf8Bytes: 256 * 1024,
      targetRoot: root,
    });
    expect(badHybrid.valid).toBe(false);
    expect(badHybrid.errors.some((e) => e.includes('chunksUntrusted'))).toBe(true);
    expect(badHybrid.errors.some((e) => e.includes('retrieval.verified'))).toBe(true);
    expect(badHybrid.errors.some((e) => e.includes('rank-first'))).toBe(true);
    expect(badHybrid.errors.some((e) => e.includes('RRF defaults'))).toBe(true);
    expect(badHybrid.errors.some((e) => e.includes('corpusFp'))).toBe(true);
    expect(badHybrid.errors.some((e) => e.includes('unknown file ref "f99"'))).toBe(true);
    expect(badHybrid.errors.some((e) => e.includes('invalid line span'))).toBe(true);
    expect(badHybrid.errors.some((e) => e.includes('inline hash'))).toBe(true);
    expect(badHybrid.errors.some((e) => e.includes('leaked absolute targetRoot'))).toBe(true);

    // 3. Real MCP tool error (characterBudget too small -> isError: true) is recorded explicitly.
    const errRun = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['experimental-hybrid-compact'],
      characterBudget: 50,
      measuredRepetitions: 1,
      warmupRunsPerMode: 0,
      serverEntry: builtServerEntry,
    });
    expect(errRun.report.results[0]!.errorCount).toBe(1);
    expect(errRun.report.results[0]!.integrity.valid).toBe(false);
    expect(errRun.rawArtifact.calls[0]!.isError).toBe(true);
    expect(errRun.rawArtifact.calls[0]!.integrityErrors[0]).toMatch(/mcp-tool-error/);
    // MCP tool errors must be excluded from cached latency statistics.
    expect(errRun.report.results[0]!.cachedLatency.repetitionCount).toBe(0);
    expect(errRun.report.results[0]!.cachedLatency.samplesMs).toEqual([]);
    expect(errRun.report.results[0]!.cachedLatency.medianMs).toBeNull();
    expect(errRun.report.aggregates[0]!.cachedLatencyMedianAcrossTasksMs).toBeNull();

    // 4. assessCodingAgentAvailability preserves runtime availability semantics without hardcoding /eval-target.
    const partialAvail = assessCodingAgentAvailability(root);
    expect(partialAvail.supportedWithoutAdditionalPaidApi).toBe(false);
    expect(partialAvail.executed).toBe(false);
    expect(partialAvail.reason).not.toContain('/eval-target');
    expect(partialAvail.reason).not.toContain(root);
    expect(partialAvail.controlsChecked.isolatedWritableFullTargetWithBackendAndTests).toBe(false);

    const fullLikeRoot = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f66b-full-target-')),
    );
    tempDirs.push(fullLikeRoot);
    fs.mkdirSync(path.join(fullLikeRoot, '.git'));
    fs.mkdirSync(path.join(fullLikeRoot, 'apps', 'api'), { recursive: true });
    fs.mkdirSync(path.join(fullLikeRoot, 'node_modules'));
    const fullLikeAvail = assessCodingAgentAvailability(fullLikeRoot);
    expect(fullLikeAvail.supportedWithoutAdditionalPaidApi).toBe(false);
    expect(fullLikeAvail.controlsChecked.isolatedWritableFullTargetWithBackendAndTests).toBe(true);
    expect(fullLikeAvail.reason).not.toContain('/eval-target');
    expect(fullLikeAvail.reason).not.toContain('Additionally, the evaluated target lacks');
  });

  it('computes exact fragment coverage and preserves canonical F6.6b frozen task list', () => {
    expect(F6_6B_FROZEN_TASK_IDS).toHaveLength(6);
    const synprivxIds = new Set(SYNPRIVX_COMPACT_EVAL_DATASET.tasks.map((t) => t.id));
    for (const id of F6_6B_FROZEN_TASK_IDS) {
      expect(synprivxIds.has(id)).toBe(true);
    }

    const argsProd = buildMcpToolArguments({
      modeId: 'production-compact-snippets',
      projectRoot: '/eval-target',
      task: SYNPRIVX_COMPACT_EVAL_DATASET.tasks[0]!,
      characterBudget: 16_000,
    });
    expect('mode' in argsProd).toBe(false);
    expect(argsProd.format).toBe('compact');
    expect(argsProd.includeSnippets).toBe(true);
    expect('query' in argsProd).toBe(false);

    const argsHyb = buildMcpToolArguments({
      modeId: 'experimental-hybrid-compact',
      projectRoot: '/eval-target',
      task: SYNPRIVX_COMPACT_EVAL_DATASET.tasks[0]!,
      characterBudget: 16_000,
    });
    expect(argsHyb.mode).toBe('experimental-hybrid');
    expect('format' in argsHyb).toBe(false);
    expect('includeSnippets' in argsHyb).toBe(false);
    expect('description' in argsHyb).toBe(false);
    expect(argsHyb.query).toBe(SYNPRIVX_COMPACT_EVAL_DATASET.tasks[0]!.query.description);

    const fragCov = computeFragmentCoverage(
      [
        {
          id: 'req-1',
          title: 'Analyzable req',
          scope: 'analyzable',
          basis: 'test',
          spans: [
            {
              file: 'a.ts',
              startLine: 1,
              endLine: 5,
              requiredCodeFragments: ['foo()', 'bar()', 'baz()'],
              analyzableOwnerUnitId: null,
            },
          ],
        },
        {
          id: 'req-2',
          title: 'Outside scope',
          scope: 'outside-frontend-scope',
          basis: 'backend',
          spans: [],
        },
      ],
      [
        {
          file: 'a.ts',
          startLine: 1,
          endLine: 5,
          status: 'complete',
          redacted: false,
          code: 'function x() { foo(); bar(); }',
        },
      ],
    );
    expect(fragCov.matchedAnalyzableFragments).toBe(2);
    expect(fragCov.totalAnalyzableFragments).toBe(3);
    expect(fragCov.fragmentCoverageRate).toBe(0.6667);
  });

  it('excludes MCP tool errors from cached latency statistics while keeping successful repetitions', async () => {
    const { root, dataset } = makeSyntheticTarget();
    const serverDir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f66b-mixed-error-server-')),
    );
    tempDirs.push(serverDir);
    const mockServerPath = path.join(serverDir, 'mixed-error-server.mjs');
    fs.writeFileSync(
      mockServerPath,
      [
        "import readline from 'node:readline';",
        'const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });',
        'let callCount = 0;',
        'rl.on("line", (line) => {',
        '  const trimmed = line.trim();',
        '  if (!trimmed) return;',
        '  const msg = JSON.parse(trimmed);',
        '  if (msg.method === "initialize") {',
        '    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2024-11-05", capabilities: {}, serverInfo: { name: "mock", version: "0.0.1" } } }) + "\\n");',
        '  } else if (msg.method === "tools/list") {',
        '    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { tools: [{ name: "get_task_context" }] } }) + "\\n");',
        '  } else if (msg.method === "tools/call") {',
        '    callCount += 1;',
        '    if (callCount === 1) {',
        '      setTimeout(() => {',
        '        process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { isError: true, content: [{ type: "text", text: "INSUFFICIENT_BUDGET" }] } }) + "\\n");',
        '      }, 40);',
        '      return;',
        '    }',
        '    const payload = { ok: true, format: "compact", compactVersion: "1.0.0", graphSchemaVersion: "1.1.0", description: "desc", descriptionUsedForRetrieval: false, query: { direction: "dependencies", relation: "semantic", maxDepth: 4, includeSnippets: true }, edgeDirection: "target->sources[]", seeds: { resolved: [], ambiguous: [], missing: [] }, operations: [], files: [], edges: {}, diagnostics: [], retrieval: { boundedByDepth: false, unretrievedBeyondDepth: 0, budgetTruncated: false, characterBudget: 16000, serializedCharacters: 0, retained: { nodes: 0, operations: 0, edges: 0, diagnostics: 0, snippets: 0 }, omittedByBudget: { nodes: 0, operations: 0, edges: 0, diagnostics: 0, analysisOmissions: 0, snippets: 0 }, diagnosticsSummary: { global: 0, taskScoped: 0, excludedByClassification: 0, symbolSpansAvailable: true } }, uncertainty: ["static-reachability-only"], snippets: [], snippetSummary: { requested: true, candidates: 0, retained: 0, omittedByBudget: 0, omittedByOverlap: 0, unavailable: 0, stale: 0, rejected: 0, redacted: 0 }, timing: { cached: true, analysisDurationMs: 1, assemblyDurationMs: 1 } };',
        '    const text = JSON.stringify(payload);',
        '    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { isError: false, content: [{ type: "text", text }], structuredContent: payload } }) + "\\n");',
        '  }',
        '});',
      ].join('\n'),
      'utf8',
    );

    const mixed = await runMcpBenchmark({
      projectRoot: root,
      dataset,
      modes: ['production-compact-snippets'],
      characterBudget: 16_000,
      measuredRepetitions: 3,
      warmupRunsPerMode: 0,
      serverEntry: mockServerPath,
    });

    const taskRes = mixed.report.results[0]!;
    expect(taskRes.completedRepetitions).toBe(3);
    expect(taskRes.errorCount).toBe(1);
    // Only the 2 successful repetitions enter cachedLatency; the 1 MCP tool error is excluded.
    expect(taskRes.cachedLatency.repetitionCount).toBe(2);
    expect(taskRes.cachedLatency.samplesMs).toHaveLength(2);
    expect(taskRes.cachedLatency.medianMs).not.toBeNull();
  });

  it('validates CLI arguments, path-component containment, existing outputs, symlink aliases, and real symlink-free parent directories', () => {
    const workspace = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f66b-cli-validate-')),
    );
    tempDirs.push(workspace);

    const targetDir = path.join(workspace, 'synprivx-target');
    const targetSubDir = path.join(targetDir, 'web', 'src');
    fs.mkdirSync(targetSubDir, { recursive: true });
    fs.writeFileSync(path.join(targetSubDir, 'index.ts'), 'export const ok = true;\n', 'utf8');

    const outsideDir = path.join(workspace, 'outside-artifacts');
    fs.mkdirSync(outsideDir, { recursive: true });

    const siblingPrefixDir = path.join(workspace, 'synprivx-target-outputs');
    fs.mkdirSync(siblingPrefixDir, { recursive: true });

    // Symlink aliases and escapes.
    const targetAlias = path.join(workspace, 'synprivx-target-link');
    fs.symlinkSync(targetDir, targetAlias, 'dir');

    const escapeLink = path.join(outsideDir, 'escape-into-target');
    fs.symlinkSync(path.join(targetDir, 'web'), escapeLink, 'dir');

    const symlinkParentToOutside = path.join(workspace, 'outside-link');
    fs.symlinkSync(outsideDir, symlinkParentToOutside, 'dir');

    const danglingDirLink = path.join(outsideDir, 'dangling-dir');
    fs.symlinkSync(path.join(targetDir, 'nonexistent-subdir'), danglingDirLink, 'dir');

    const cyclicA = path.join(outsideDir, 'cyclic-a');
    const cyclicB = path.join(outsideDir, 'cyclic-b');
    fs.symlinkSync(cyclicB, cyclicA, 'dir');
    fs.symlinkSync(cyclicA, cyclicB, 'dir');

    // Existing file, directory, symlink, and dangling symlink destinations.
    const existingFile = path.join(outsideDir, 'existing.json');
    fs.writeFileSync(existingFile, '{"keep":true}\n', 'utf8');

    const existingDir = path.join(outsideDir, 'existing-dir');
    fs.mkdirSync(existingDir);

    const existingSymlink = path.join(outsideDir, 'existing-link.json');
    fs.symlinkSync(existingFile, existingSymlink);

    const danglingOutputLink = path.join(outsideDir, 'dangling-output.json');
    fs.symlinkSync(path.join(outsideDir, 'does-not-exist-target.json'), danglingOutputLink);

    // 1. Direct path-component containment checks (..cache and ..report.json are inside target).
    expect(isPathInsideOrEqual(targetDir, targetDir)).toBe(true);
    expect(isPathInsideOrEqual(targetDir, path.join(targetDir, '..cache'))).toBe(true);
    expect(isPathInsideOrEqual(targetDir, path.join(targetDir, '..cache', 'report.json'))).toBe(true);
    expect(isPathInsideOrEqual(targetDir, path.join(targetDir, '..report.json'))).toBe(true);
    expect(isPathInsideOrEqual(targetDir, path.join(targetDir, '...', 'file.json'))).toBe(true);
    expect(isPathInsideOrEqual(targetDir, path.join(targetDir, 'sub', '..', '..cache', 'out.json'))).toBe(true);
    expect(isPathInsideOrEqual(targetDir, path.join(targetDir, '..'))).toBe(false);
    expect(isPathInsideOrEqual(targetDir, path.join(targetDir, '..', 'other'))).toBe(false);
    expect(isPathInsideOrEqual(targetDir, siblingPrefixDir)).toBe(false);

    // 2. Strict CLI argument validation.
    expect(() => parseArgs([])).toThrow(/Usage:/);
    expect(() => parseArgs(['--project'])).toThrow(McpBenchmarkOutputPathError);
    expect(() => parseArgs(['--project', targetDir, '--output-json'])).toThrow(
      McpBenchmarkOutputPathError,
    );
    expect(() =>
      parseArgs(['--project', targetDir, '--output-json', '--output-md', path.join(outsideDir, 'a.md')]),
    ).toThrow(McpBenchmarkOutputPathError);
    expect(() => parseArgs(['--project', targetDir, '--budget', 'not-a-number'])).toThrow(
      McpBenchmarkOutputPathError,
    );
    expect(() => parseArgs(['--project', targetDir, '--unknown-flag'])).toThrow(
      McpBenchmarkOutputPathError,
    );
    expect(() => parseArgs(['--project', targetDir, '--modes', 'bogus-mode'])).toThrow(
      /Unknown mode/,
    );

    // 3. Reject empty and directory-trailing paths.
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetDir,
        outputs: [{ optionName: '--output-json', rawPath: '   ' }],
      }),
    ).toThrow(McpBenchmarkOutputPathError);
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetDir,
        outputs: [{ optionName: '--output-json', rawPath: `${outsideDir}/` }],
      }),
    ).toThrow(/not a directory/);

    // 4. Reject existing file, existing directory, existing symlink, and dangling symlink.
    for (const candidate of [existingFile, existingDir, existingSymlink, danglingOutputLink]) {
      expect(() =>
        validateBenchmarkOutputPaths({
          projectRoot: targetDir,
          outputs: [{ optionName: '--output-json', rawPath: candidate }],
        }),
      ).toThrow(/Refusing to overwrite existing/);
    }

    // 5. Reject duplicate canonical destinations (direct and normalized forms).
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetDir,
        outputs: [
          { optionName: '--output-json', rawPath: path.join(outsideDir, 'dup.json') },
          { optionName: '--output-raw', rawPath: path.join(outsideDir, '.', 'dup.json') },
        ],
      }),
    ).toThrow(/duplicate benchmark output destination/i);

    // 6. Reject direct, nested, and ..cache / ..report.json evaluation-target output paths.
    for (const insideTarget of [
      path.join(targetDir, 'report.json'),
      path.join(targetSubDir, 'nested.json'),
      path.join(targetDir, '..report.json'),
      path.join(targetDir, '..cache', 'out.json'),
      path.join(targetDir, 'missing-sub', 'out.json'),
    ]) {
      expect(() =>
        validateBenchmarkOutputPaths({
          projectRoot: targetDir,
          outputs: [{ optionName: '--output-json', rawPath: insideTarget }],
        }),
      ).toThrow(/must not be written inside evaluation target/);
    }

    // 7. Reject target symlink aliases in both directions and symlink escapes into target.
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetDir,
        outputs: [{ optionName: '--output-json', rawPath: path.join(targetAlias, 'report.json') }],
      }),
    ).toThrow(/must not be written inside evaluation target/);
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetAlias,
        outputs: [{ optionName: '--output-json', rawPath: path.join(targetDir, 'report.json') }],
      }),
    ).toThrow(/must not be written inside evaluation target/);
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetDir,
        outputs: [{ optionName: '--output-json', rawPath: path.join(escapeLink, 'out.json') }],
      }),
    ).toThrow(/must not be written inside evaluation target/);
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetDir,
        outputs: [{ optionName: '--output-json', rawPath: path.join(danglingDirLink, 'out.json') }],
      }),
    ).toThrow(/dangling or cyclic symlink/);
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetDir,
        outputs: [{ optionName: '--output-json', rawPath: path.join(cyclicA, 'out.json') }],
      }),
    ).toThrow(/dangling or cyclic symlink/);

    // 8. Reject non-target symlinked output parent directories.
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetDir,
        outputs: [
          { optionName: '--output-json', rawPath: path.join(symlinkParentToOutside, 'out.json') },
        ],
      }),
    ).toThrow(/symlink-free/);

    // 9. Reject missing output parent directories without creating them.
    const missingParent = path.join(outsideDir, 'does-not-exist-dir');
    expect(() =>
      validateBenchmarkOutputPaths({
        projectRoot: targetDir,
        outputs: [{ optionName: '--output-json', rawPath: path.join(missingParent, 'out.json') }],
      }),
    ).toThrow(/does not exist/);
    expect(fs.existsSync(missingParent)).toBe(false);

    // 10. Accept valid real sibling-prefix output directory on the same filesystem.
    const validated = validateBenchmarkOutputPaths({
      projectRoot: targetDir,
      outputs: [
        { optionName: '--output-json', rawPath: path.join(siblingPrefixDir, 'report.json') },
        { optionName: '--output-raw', rawPath: path.join(siblingPrefixDir, 'raw.json') },
        { optionName: '--output-md', rawPath: path.join(siblingPrefixDir, 'report.md') },
      ],
    });
    expect(validated.destinations).toHaveLength(3);
    expect(fs.readFileSync(existingFile, 'utf8')).toBe('{"keep":true}\n');
  });

  it(
    'enforces pre-execution trap rejection, concurrent exclusive creation, partial artifact reporting, non-destructive failures, and ordinary single-filesystem CLI execution',
    async () => {
    const { root: targetRoot } = makeSyntheticTarget();
    const realTargetRoot = fs.realpathSync(targetRoot);
    const parentWorkspace = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'fssync-f66b-cli-e2e-')),
    );
    tempDirs.push(parentWorkspace);

    const outputDir = path.join(parentWorkspace, 'outputs');
    fs.mkdirSync(outputDir, { recursive: true });

    const existingArtifact = path.join(outputDir, 'existing.json');
    const existingBytes = '{"historical":"untouched"}\n';
    fs.writeFileSync(existingArtifact, existingBytes, 'utf8');
    const existingIno = fs.statSync(existingArtifact, { bigint: true }).ino;

    const symlinkParent = path.join(parentWorkspace, 'outputs-link');
    fs.symlinkSync(outputDir, symlinkParent, 'dir');

    // 1. Trap MCP server proves invalid outputs are rejected BEFORE spawning the MCP server.
    const trapSentinel = path.join(parentWorkspace, 'trap-server-invoked.sentinel');
    const trapServerPath = path.join(parentWorkspace, 'trap-server.mjs');
    fs.writeFileSync(
      trapServerPath,
      [
        "import fs from 'node:fs';",
        `fs.writeFileSync(${JSON.stringify(trapSentinel)}, 'INVOKED\\n', 'utf8');`,
        'process.exit(99);',
      ].join('\n'),
      'utf8',
    );

    const runCli = (cliArgs: readonly string[]): { status: number; stderr: string; stdout: string } => {
      try {
        const stdout = execFileSync(process.execPath, [builtBenchmarkCliEntry, ...cliArgs], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 30_000,
        });
        return { status: 0, stdout, stderr: '' };
      } catch (error) {
        const err = error as { status?: number | null; stdout?: string; stderr?: string };
        return {
          status: err.status ?? 1,
          stdout: err.stdout ?? '',
          stderr: err.stderr ?? '',
        };
      }
    };

    const rejectedCases: ReadonlyArray<readonly string[]> = [
      ['--project', realTargetRoot, '--server-entry', trapServerPath, '--output-json', existingArtifact],
      [
        '--project',
        realTargetRoot,
        '--server-entry',
        trapServerPath,
        '--output-json',
        path.join(realTargetRoot, 'inside.json'),
      ],
      [
        '--project',
        realTargetRoot,
        '--server-entry',
        trapServerPath,
        '--output-json',
        path.join(realTargetRoot, '..cache', 'inside.json'),
      ],
      [
        '--project',
        realTargetRoot,
        '--server-entry',
        trapServerPath,
        '--output-json',
        path.join(symlinkParent, 'via-link.json'),
      ],
      [
        '--project',
        realTargetRoot,
        '--server-entry',
        trapServerPath,
        '--output-json',
        path.join(outputDir, 'missing-parent', 'out.json'),
      ],
      ['--project', realTargetRoot, '--server-entry', trapServerPath, '--output-json'],
    ];

    const runCliAsync = (
      cliArgs: readonly string[],
    ): Promise<{ status: number; stderr: string; stdout: string }> =>
      new Promise((resolve) => {
        execFile(
          process.execPath,
          [builtBenchmarkCliEntry, ...cliArgs],
          { encoding: 'utf8', timeout: 30_000 },
          (error, stdout, stderr) => {
            if (!error) {
              resolve({ status: 0, stdout, stderr });
              return;
            }
            const err = error as { code?: number | string | null };
            resolve({
              status: typeof err.code === 'number' ? err.code : 1,
              stdout: stdout ?? '',
              stderr: stderr ?? '',
            });
          },
        );
      });

    const rejectedResults = await Promise.all(rejectedCases.map((cliArgs) => runCliAsync(cliArgs)));
    for (const res of rejectedResults) {
      expect(res.status).not.toBe(0);
    }
    expect(fs.existsSync(trapSentinel)).toBe(false);
    expect(fs.existsSync(path.join(outputDir, 'missing-parent'))).toBe(false);
    expect(fs.readFileSync(existingArtifact, 'utf8')).toBe(existingBytes);
    expect(fs.statSync(existingArtifact, { bigint: true }).ino).toBe(existingIno);

    // 2. Partial artifact reporting & non-destructive failure handling.
    const boundary = resolveTargetBoundary(realTargetRoot);
    const firstArtifact = path.join(outputDir, 'partial-first.json');
    expect(() =>
      writeBenchmarkArtifactsExclusive({
        boundary,
        artifacts: [
          { optionName: '--output-json', rawPath: firstArtifact, content: '{"part":1}\n' },
          { optionName: '--output-raw', rawPath: existingArtifact, content: '{"overwrite":true}\n' },
        ],
      }),
    ).toThrow(/Partial output already written and left intact: --output-json=/);
    expect(fs.readFileSync(firstArtifact, 'utf8')).toBe('{"part":1}\n');
    expect(fs.readFileSync(existingArtifact, 'utf8')).toBe(existingBytes);
    expect(fs.statSync(existingArtifact, { bigint: true }).ino).toBe(existingIno);

    // 3. Concurrent exclusive file creation: 2 competing processes race on the same path.
    const racePath = path.join(outputDir, 'race-output.json');
    const raceScript = path.join(parentWorkspace, 'race-writer.mjs');
    fs.writeFileSync(
      raceScript,
      [
        `import { resolveTargetBoundary, writeBenchmarkOutputExclusive } from ${JSON.stringify(
          path.join(repoRoot, 'packages/eval/dist/mcp-benchmark-cli.js'),
        )};`,
        'const [targetRoot, outPath, payload] = process.argv.slice(2);',
        'const boundary = resolveTargetBoundary(targetRoot);',
        'try {',
        '  writeBenchmarkOutputExclusive({ optionName: "--output-json", rawPath: outPath, content: payload, boundary });',
        '  process.exit(0);',
        '} catch (err) {',
        '  process.stderr.write(String(err instanceof Error ? err.message : err) + "\\n");',
        '  process.exit(42);',
        '}',
      ].join('\n'),
      'utf8',
    );

    const spawnRacer = (payload: string): Promise<{ code: number | null; stderr: string }> =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, [raceScript, realTargetRoot, racePath, payload], {
          stdio: ['ignore', 'ignore', 'pipe'],
        });
        let stderr = '';
        child.stderr.setEncoding('utf8');
        child.stderr.on('data', (chunk: string) => {
          stderr += chunk;
        });
        child.on('exit', (code) => resolve({ code, stderr }));
      });

    const [r1, r2] = await Promise.all([spawnRacer('{"winner":1}\n'), spawnRacer('{"winner":2}\n')]);
    const codes = [r1.code, r2.code].sort((a, b) => (a ?? 0) - (b ?? 0));
    expect(codes).toEqual([0, 42]);
    const raceContent = fs.readFileSync(racePath, 'utf8');
    expect(['{"winner":1}\n', '{"winner":2}\n']).toContain(raceContent);

    // 4. Successful ordinary local execution on a single filesystem using the real built CLI.
    // Use fixtures/valid-project-like synthetic target + sibling real output directory on the same filesystem.
    const localRunOutDir = path.join(parentWorkspace, 'local-single-fs-run');
    fs.mkdirSync(localRunOutDir, { recursive: true });
    const outJson = path.join(localRunOutDir, 'report.json');
    const outRaw = path.join(localRunOutDir, 'raw.json');
    const outMd = path.join(localRunOutDir, 'report.md');

    const beforeTargetEntries = fs.readdirSync(realTargetRoot).sort();
    // Run against a lightweight mock MCP server on the same filesystem so we exercise the real built CLI end-to-end
    // without depending on external Synprivx files.
    const validRun = runCli([
      '--project',
      realTargetRoot,
      '--tasks',
      'content-editor-editorial-flow',
      '--modes',
      'production-compact-snippets',
      '--repetitions',
      '1',
      '--warmup',
      '0',
      '--server-entry',
      builtServerEntry,
      '--output-json',
      outJson,
      '--output-raw',
      outRaw,
      '--output-md',
      outMd,
    ]);
    expect(validRun.status).toBe(0);
    expect(fs.existsSync(outJson)).toBe(true);
    expect(fs.existsSync(outRaw)).toBe(true);
    expect(fs.existsSync(outMd)).toBe(true);
    expect(fs.readdirSync(realTargetRoot).sort()).toEqual(beforeTargetEntries);

    const parsedReport = JSON.parse(fs.readFileSync(outJson, 'utf8')) as {
      reportVersion: string;
      results: Array<{ taskId: string }>;
    };
    const parsedRaw = JSON.parse(fs.readFileSync(outRaw, 'utf8')) as {
      artifactVersion: string;
      calls: unknown[];
    };
    const writtenMd = fs.readFileSync(outMd, 'utf8');
    expect(parsedReport.reportVersion).toBe('1.0.0');
    expect(parsedReport.results).toHaveLength(1);
    expect(parsedRaw.artifactVersion).toBe('1.0.0');
    expect(parsedRaw.calls).toHaveLength(1);
    expect(writtenMd).toContain('# F6.6b — Controlled Live MCP Benchmark Report');

    // Re-running with the same output paths must fail before overwriting.
    const rerun = runCli([
      '--project',
      realTargetRoot,
      '--tasks',
      'content-editor-editorial-flow',
      '--modes',
      'production-compact-snippets',
      '--repetitions',
      '1',
      '--warmup',
      '0',
      '--server-entry',
      trapServerPath,
      '--output-json',
      outJson,
    ]);
    expect(rerun.status).not.toBe(0);
    expect(fs.existsSync(trapSentinel)).toBe(false);
    expect(fs.readFileSync(outMd, 'utf8')).toBe(writtenMd);
    },
    // Spawns 6 pre-execution rejection CLIs + 2 race-writer processes + 1 full stdio MCP CLI run + 1 rerun.
    60_000,
  );
});
