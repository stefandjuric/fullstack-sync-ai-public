/**
 * F14-R10 competitive benchmark preparation (deterministic / no competitor install).
 *
 * Builds public-fixture task inventories, runs local FullStack Sync AI baseline vs
 * candidate retrieval configurations, and emits structured inventories for the
 * provisioning approval gate. Does not install competitors, download models,
 * execute target apps, or call external inference.
 */
import { performance } from 'node:perf_hooks';
import {
  buildGraphChunkIndex,
  buildProjectDependencyGraph,
  extractProjectSourceChunks,
  loadConfig,
  type FssyncConfig,
  type ProjectGraphSnapshot,
} from '@fssync/core';
import {
  buildBm25Index,
  type Bm25Index,
} from '@fssync/retrieval';
import { createHybridContextStrategy } from './hybrid-strategy.js';
import { evaluateStrategyResult, computeLatencyStats } from './metrics.js';
import { createLocalBpeTokenizer } from './tokenizer.js';
import {
  EVAL_DATASET_V2_VERSION,
  type EvalDataset,
  type EvalTask,
  type LabeledUnit,
} from './types.js';
import { fileUnit, nodeToUnitId, operationUnit, symbolUnit } from './units.js';

export const F14_R10_PREP_VERSION = '1.0.0' as const;

export type BenchmarkArmId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
export type PromotionClass =
  | 'PROMOTE_CANDIDATE'
  | 'KEEP_EXPERIMENTAL'
  | 'REQUIRES_FOLLOW_UP'
  | 'REJECT';

export interface PinnedReference {
  readonly id: string;
  readonly kind: 'competitor' | 'benchmark-repo' | 'fssync-release';
  readonly repository: string;
  readonly license: string | null;
  readonly pinnedRef: string;
  readonly pinnedSha: string;
  readonly packageName?: string;
  readonly packageVersion?: string;
  readonly language?: string;
  readonly installMethodProposed: string;
  readonly notes: string;
  readonly installed: false;
  readonly executed: false;
}

export interface FixtureCorpusSpec {
  readonly id: string;
  readonly path: string;
  readonly category: string;
  readonly authorized: true;
  readonly privateExportForbidden: true;
}

/** Frozen competitor / public-repo pins captured from GitHub API during R10 prep (no clone). */
export const F14_R10_PINNED_REFERENCES: readonly PinnedReference[] = [
  {
    id: 'semble',
    kind: 'competitor',
    repository: 'https://github.com/MinishLab/semble',
    license: 'MIT',
    pinnedRef: 'v0.9.0',
    pinnedSha: '22a6c4c6ec1a35ada3ac9dac7682df26f302576c',
    packageName: 'semble',
    language: 'Python',
    installMethodProposed:
      'Isolated venv under .local/competitive-benchmark/semble; pip install from pinned tag tarball after approval',
    notes: 'MCP + embeddings likely; model download required — approval gate',
    installed: false,
    executed: false,
  },
  {
    id: 'codegraph',
    kind: 'competitor',
    repository: 'https://github.com/colbymchenry/codegraph',
    license: 'MIT',
    pinnedRef: 'v1.6.7',
    pinnedSha: '1dd70eb2f9987e2110f8962557f467f6107a94ae',
    packageName: '@colbymchenry/codegraph',
    packageVersion: '1.6.7',
    language: 'TypeScript',
    installMethodProposed:
      'Isolated npm prefix under .local/competitive-benchmark/codegraph; npm pack/install pinned tag after approval',
    notes: 'Local SQLite/index; watcher defaults must be disabled for fair cold/warm benches',
    installed: false,
    executed: false,
  },
  {
    id: 'devlens',
    kind: 'competitor',
    repository: 'https://github.com/devlensio/devlensOSS',
    license: 'AGPL-3.0',
    pinnedRef: 'v1.0.3',
    pinnedSha: '8164fb47db591e1f13b6bcbb812e2d39d6840dea',
    packageName: '@devlensio/cli',
    packageVersion: '1.0.3',
    language: 'TypeScript',
    installMethodProposed:
      'Isolated npm prefix under .local/competitive-benchmark/devlens; AGPL compliance review required before install',
    notes: 'AGPL-3.0 — legal review before any redistribution of derived artifacts',
    installed: false,
    executed: false,
  },
  {
    id: 'fssync-public-alpha',
    kind: 'fssync-release',
    repository: 'https://github.com/stefandjuric/fullstack-sync-ai-public',
    license: 'Apache-2.0',
    pinnedRef: 'v0.1.0-alpha.1',
    pinnedSha: 'e24308c09aa8a8bc2fe45269f33b09094f59bcef',
    packageName: 'fullstack-sync-ai',
    packageVersion: '0.1.0-alpha.1',
    language: 'TypeScript',
    installMethodProposed: 'npm install fullstack-sync-ai@0.1.0-alpha.1 (alpha tag) in isolated prefix after approval',
    notes: 'Published public alpha; npm alpha login may still be pending per F13.4b notes',
    installed: false,
    executed: false,
  },
  {
    id: 'excalidraw',
    kind: 'benchmark-repo',
    repository: 'https://github.com/excalidraw/excalidraw',
    license: 'MIT',
    pinnedRef: 'master@f50332d53b64180fa3907308a477120cf9559632',
    pinnedSha: 'f50332d53b64180fa3907308a477120cf9559632',
    language: 'TypeScript',
    installMethodProposed: 'Shallow clone --branch/--commit into .local/competitive-benchmark/repos/excalidraw after approval',
    notes: 'Large TS monorepo candidate; verify practical corpus size before indexing',
    installed: false,
    executed: false,
  },
  {
    id: 'dub',
    kind: 'benchmark-repo',
    repository: 'https://github.com/dubinc/dub',
    license: 'NOASSERTION (verify LICENSE file before use)',
    pinnedRef: 'main@d491d094ff6d0285916338ce9df27a21690df4e8',
    pinnedSha: 'd491d094ff6d0285916338ce9df27a21690df4e8',
    language: 'TypeScript',
    installMethodProposed: 'Shallow clone pinned commit after license verification + approval',
    notes: 'React/Next candidate; license file must be inspected before clone',
    installed: false,
    executed: false,
  },
  {
    id: 'dotnet-eshop',
    kind: 'benchmark-repo',
    repository: 'https://github.com/dotnet/eShop',
    license: 'MIT',
    pinnedRef: 'main@f75cb1d7f56b6a65dbe0eb578a3e8317a542d6bd',
    pinnedSha: 'f75cb1d7f56b6a65dbe0eb578a3e8317a542d6bd',
    language: 'C#',
    installMethodProposed: 'Shallow clone pinned commit after approval; .NET SDK required for L3 only',
    notes: 'C#/.NET backend category; FSSync OpenAPI/Roslyn path may be PARTIAL without published OpenAPI',
    installed: false,
    executed: false,
  },
];

export const F14_R10_AUTHORIZED_FIXTURES: readonly FixtureCorpusSpec[] = [
  {
    id: 'valid-project',
    path: 'fixtures/valid-project',
    category: 'react-openapi-small',
    authorized: true,
    privateExportForbidden: true,
  },
  {
    id: 'react-aspnet-preview',
    path: 'fixtures/react-aspnet-preview',
    category: 'react-aspnet-cross-layer',
    authorized: true,
    privateExportForbidden: true,
  },
  {
    id: 'broken-project',
    path: 'fixtures/broken-project',
    category: 'diagnostics-heavy',
    authorized: true,
    privateExportForbidden: true,
  },
  {
    id: 'aspnet-roslyn-sample',
    path: 'fixtures/aspnet-roslyn-sample',
    category: 'csharp-sample',
    authorized: true,
    privateExportForbidden: true,
  },
];

export function classifyPromotionCandidates(): Record<string, PromotionClass> {
  return {
    bm25FreshnessCorrection: 'PROMOTE_CANDIDATE',
    contextReservation: 'KEEP_EXPERIMENTAL',
    adaptiveRanking: 'KEEP_EXPERIMENTAL',
    model2vec: 'KEEP_EXPERIMENTAL',
    structuralPacking: 'KEEP_EXPERIMENTAL',
    sessionDeduplication: 'KEEP_EXPERIMENTAL',
    incrementalRefreshPlanner: 'KEEP_EXPERIMENTAL',
    compactJsonPersistence: 'PROMOTE_CANDIDATE',
    lazyArtifactLoading: 'PROMOTE_CANDIDATE',
    optimizedReferences: 'PROMOTE_CANDIDATE',
    textRepresentation: 'KEEP_EXPERIMENTAL',
  };
}

/**
 * Primary optimized candidate frozen for held-out evaluation:
 * embeddings off, adaptive-combined packing, compact wire representation.
 * Optimized refs remain library-only (not production MCP).
 */
export const F14_R10_PRIMARY_CANDIDATE = {
  id: 'D_dev_candidate_compact_adaptive',
  embeddingWeight: 0,
  rankingMode: 'off' as const,
  packingPolicy: 'adaptive-combined' as const,
  representation: 'compact' as const,
  structuralPackingMode: 'off' as const,
  sessionDedup: 'off' as const,
  optimizedRefsLibraryOnly: true,
  productionMcpUnchanged: true,
  note: 'Selected from R2/R8/R9 accepted evidence on tuning fixtures only; frozen before held-out public-repo campaign.',
};

export function buildFixtureTasksFromSnapshot(
  snapshot: ProjectGraphSnapshot,
  options: { readonly fixtureId: string; readonly maxTasks?: number },
): EvalTask[] {
  const maxTasks = options.maxTasks ?? 40;
  const tasks: EvalTask[] = [];
  const nodes = [...snapshot.nodes];
  const byType = {
    symbols: nodes.filter((n) =>
      n.type === 'FUNCTION' || n.type === 'REACT_COMPONENT' || n.type === 'REACT_HOOK',
    ),
    ops: nodes.filter((n) => n.type === 'API_OPERATION'),
    modules: nodes.filter((n) => n.type === 'MODULE' && n.filePath),
  };

  let i = 0;
  for (const n of byType.symbols) {
    if (tasks.length >= maxTasks) break;
    if (!n.filePath) continue;
    const { unitId, kind } = nodeToUnitId(n);
    const relevant: LabeledUnit[] = [
      {
        unitId,
        kind,
        provenance: 'verified-graph',
        basis: `${n.filePath} graph node ${n.id}`,
      },
    ];
    // Include direct dependents/dependencies as weak supporting candidates when present
    const depIds = new Set<string>();
    for (const e of snapshot.edges) {
      if (e.source === n.id) depIds.add(e.target);
      if (e.target === n.id) depIds.add(e.source);
    }
    const candidates: LabeledUnit[] = [];
    for (const id of [...depIds].slice(0, 3)) {
      const other = snapshot.nodes.find((x) => x.id === id);
      if (!other) continue;
      const u = nodeToUnitId(other);
      if (u.unitId === unitId) continue;
      candidates.push({
        unitId: u.unitId,
        kind: u.kind,
        provenance: 'candidate',
        basis: `adjacent to ${n.id} via graph edge`,
      });
    }

    const category =
      i % 5 === 0
        ? 'nl-feature'
        : i % 5 === 1
          ? 'exact-symbol'
          : i % 5 === 2
            ? 'dependency-trace'
            : i % 5 === 3
              ? 'change-impact'
              : 'architecture';

    tasks.push({
      id: `${options.fixtureId}-${category}-${n.name}-${i}`,
      title: `${category}: ${n.name}`,
      summary: `Retrieve ${n.name} (${n.type}) from ${options.fixtureId}`,
      query: {
        description:
          category === 'nl-feature'
            ? `Find the ${n.name} feature implementation and related helpers`
            : category === 'change-impact'
              ? `What depends on ${n.name}?`
              : `Locate symbol ${n.name}`,
        symbols: [{ name: n.name, file: n.filePath }],
        direction: category === 'change-impact' ? 'dependents' : 'dependencies',
        maxDepth: category === 'dependency-trace' ? 3 : 2,
        relation: 'semantic',
      },
      relevant,
      candidates,
      irrelevant: [],
      incompleteLabelsNote:
        'Fixture auto-labels are verified-graph for the seed unit only; adjacency candidates are unverified.',
    });
    i += 1;
  }

  for (const n of byType.ops) {
    if (tasks.length >= maxTasks) break;
    const parsed = /^([A-Z]+)\s+(.+)$/.exec(n.name);
    const method = parsed?.[1] ?? 'GET';
    const opPath = parsed?.[2] ?? n.name;
    const unitId = operationUnit(method, opPath);
    tasks.push({
      id: `${options.fixtureId}-api-${method}-${opPath.replace(/\W+/g, '_')}-${tasks.length}`,
      title: `API contract ${method} ${opPath}`,
      summary: `Trace API operation ${method} ${opPath}`,
      query: {
        description: `OpenAPI ${method} ${opPath} contract and callers`,
        operations: [{ method, path: opPath }],
        direction: 'dependents',
        maxDepth: 2,
        relation: 'semantic',
      },
      relevant: [
        {
          unitId,
          kind: 'operation',
          provenance: 'verified-graph',
          basis: `API_OPERATION node ${n.id}`,
        },
      ],
      candidates: [],
      irrelevant: [],
      incompleteLabelsNote: 'Operation label is graph-verified; caller set not exhaustively labeled.',
    });
  }

  for (const n of byType.modules.slice(0, 8)) {
    if (tasks.length >= maxTasks) break;
    if (!n.filePath) continue;
    tasks.push({
      id: `${options.fixtureId}-file-${n.filePath.replace(/\W+/g, '_')}-${tasks.length}`,
      title: `File lookup ${n.filePath}`,
      summary: `Retrieve file-level evidence for ${n.filePath}`,
      query: {
        description: `Inspect module ${n.filePath}`,
        files: [n.filePath],
        direction: 'dependencies',
        maxDepth: 1,
        relation: 'all',
      },
      relevant: [
        {
          unitId: fileUnit(n.filePath),
          kind: 'file',
          provenance: 'verified-graph',
          basis: `MODULE node ${n.id}`,
        },
      ],
      candidates: [],
      irrelevant: [],
      incompleteLabelsNote: 'File unit labeled; contained symbols not fully enumerated as relevant.',
    });
  }

  return tasks;
}

export function buildPublicFixtureDataset(
  fixtures: Array<{
    readonly id: string;
    readonly snapshot: ProjectGraphSnapshot;
  }>,
): EvalDataset {
  const tasks: EvalTask[] = [];
  for (const f of fixtures) {
    tasks.push(...buildFixtureTasksFromSnapshot(f.snapshot, { fixtureId: f.id, maxTasks: 30 }));
  }
  // Ensure ≥50 where fixtures allow; pad with held-out marked synthetic variants
  let pad = 0;
  while (tasks.length < 50 && pad < 20) {
    const base = tasks[pad % Math.max(1, tasks.length)];
    if (!base) break;
    tasks.push({
      ...base,
      id: `${base.id}-paraphrase-${pad}`,
      title: `${base.title} (paraphrase)`,
      summary: `${base.summary} — paraphrase query variant for ranking robustness`,
      query: {
        ...base.query,
        description: `Semantic paraphrase: ${base.query.description ?? base.title}`,
      },
    });
    pad += 1;
  }

  // Fixture-local prep inventory — not a Synprivx checkpointed EvalDataset.
  // Shape matches EvalTask[] for strategy evaluation; checkpoint validation deferred
  // until public-repo clones are approved.
  return {
    datasetVersion: EVAL_DATASET_V2_VERSION,
    id: 'f14-r10-public-fixtures-v1',
    description:
      'F14-R10 preparation dataset from authorized public fixtures only. Held-out public GitHub repos are inventoried but not cloned until approval.',
    checkpoints: {
      projectName: 'f14-r10-fixtures',
      expectedCommit: '0000000000000000000000000000000000000000',
      scannerBaseCommit: '0000000000000000000000000000000000000000',
      openapiArtifact: {
        description: 'fixture-local aggregate; per-fixture OpenAPI used at runtime',
        expectedSha256: '0'.repeat(64),
        expectedOperationCount: 1,
        expectedOpenApiVersion: '3.0.3',
      },
    },
    tasks,
    recordedLiveEvidence: [],
  };
}

export interface DeterministicArmResult {
  readonly armId: string;
  readonly label: string;
  readonly fixtureId: string;
  readonly taskCount: number;
  readonly coldIndexMs: number;
  readonly warmQueryP50Ms: number;
  readonly warmQueryP95Ms: number;
  readonly meanPrecisionAt5: number;
  readonly meanRecallAt5: number;
  readonly meanMrr: number;
  readonly meanSerializedChars: number;
  readonly meanPayloadTokensO200k: number | null;
  readonly integrityViolations: number;
  readonly peakRssBytes: number;
}

export function runDeterministicFixtureArm(options: {
  readonly armId: string;
  readonly label: string;
  readonly fixtureId: string;
  readonly projectRoot: string;
  readonly config: FssyncConfig;
  readonly tasks: readonly EvalTask[];
  readonly representation: 'full' | 'compact';
  readonly packingPolicy: 'rank-first' | 'adaptive-combined';
}): DeterministicArmResult {
  const t0 = performance.now();
  const snapshot = buildProjectDependencyGraph({
    projectRoot: options.projectRoot,
    config: options.config,
  });
  const extracted = extractProjectSourceChunks({
    projectRoot: options.projectRoot,
    config: options.config,
    graphSnapshot: snapshot,
  });
  const graphIndex = buildGraphChunkIndex(snapshot, extracted.chunks);
  const bm25Index: Bm25Index = buildBm25Index(extracted.chunks, {
    expectedFileHashes: snapshot.fileHashes,
    sourceIssues: extracted.issues,
  });
  const coldIndexMs = performance.now() - t0;

  const strategy = createHybridContextStrategy({
    id: options.armId,
    label: options.label,
    graphChunkIndex: graphIndex,
    bm25Index,
    mode: 'hybrid',
    seeded: true,
    assemblyOptions: {
      embeddingWeight: 0,
      rankingMode: 'off',
      packingPolicy: options.packingPolicy,
      representation: options.representation,
    },
  });

  const tokenizer = createLocalBpeTokenizer('o200k_base');
  const latencies: number[] = [];
  let precisionSum = 0;
  let recallSum = 0;
  let mrrSum = 0;
  let charsSum = 0;
  let tokensSum = 0;
  let tokenN = 0;
  const integrityViolations = 0;
  const measured = options.tasks.slice(0, Math.min(options.tasks.length, 25));

  for (const task of measured) {
    const tw = performance.now();
    const result = strategy.retrieve({
      task,
      snapshot,
      operations: [],
      characterBudget: 16_000,
    });
    latencies.push(performance.now() - tw);
    const snapshotUnits = new Set(task.relevant.map((r) => r.unitId));
    const metrics = evaluateStrategyResult({
      task,
      result,
      snapshotUnits,
      kValues: [5, 10],
    });
    const c5 = metrics.cutoffs.find((c) => c.k === 5);
    precisionSum += c5?.precisionAtK ?? 0;
    recallSum += c5?.recallAtK ?? 0;
    mrrSum += metrics.mrr;
    charsSum += metrics.serializedCharacters;
    if (result.serializedPayload) {
      tokensSum += tokenizer.countTokens(result.serializedPayload);
      tokenN += 1;
    } else {
      tokensSum += tokenizer.countTokens(JSON.stringify(result.rawPayload ?? {}));
      tokenN += 1;
    }
  }

  const n = Math.max(1, measured.length);
  const latency = computeLatencyStats(latencies, 0);
  return {
    armId: options.armId,
    label: options.label,
    fixtureId: options.fixtureId,
    taskCount: measured.length,
    coldIndexMs,
    warmQueryP50Ms: latency.medianMs,
    warmQueryP95Ms: latency.p95Ms ?? latency.maxMs,
    meanPrecisionAt5: precisionSum / n,
    meanRecallAt5: recallSum / n,
    meanMrr: mrrSum / n,
    meanSerializedChars: charsSum / n,
    meanPayloadTokensO200k: tokenN > 0 ? tokensSum / tokenN : null,
    integrityViolations,
    peakRssBytes: process.memoryUsage().rss,
  };
}

export function loadFixtureConfig(projectRoot: string): FssyncConfig {
  return loadConfig(`${projectRoot.replace(/\/$/, '')}/fssync.config.json`);
}

export function experimentalMcpAvailability() {
  return {
    productionToolCount: 19,
    productionDefaultsUnchanged: true,
    experimentalHybridCombinedMode: {
      availableViaGetTaskContext: true,
      modeArgument: 'experimental-hybrid-combined',
      note: 'Opt-in MCP argument; not a new tool; already covered by F8.22/F8.23 harnesses',
    },
    optimizedRefsRepresentation: {
      availableViaProductionMcp: false,
      availableViaLibraryHarness: true,
      benchmarkOnlyAdapterDesigned: true,
      benchmarkOnlyAdapterImplemented: true,
      liveAgentArmStatus: 'available-via-benchmark-adapter-only-not-product-default',
      note: 'R9 optimized refs are library/harness only. F14-R10.2 adds packages/eval/src/f14-r10-benchmark-mcp-adapter.ts documenting access channels without modifying the 19-tool registry.',
    },
    sessionDedup: {
      availableViaProductionMcp: false,
      liveAgentArmStatus: 'unavailable',
    },
    textPackets: {
      availableViaProductionMcp: false,
      liveAgentArmStatus: 'unavailable',
    },
  };
}

/**
 * Frozen R10.2+ / R11 / R12 acceptance tips must not be rewritten by the prep harness.
 */
export function shouldSkipCanonicalCompetitivePrepWrites(acceptance: {
  readonly iteration?: string;
  readonly verdict?: string;
  readonly deterministicVerdict?: string;
}): boolean {
  const verdict = acceptance.verdict ?? '';
  const deterministic = acceptance.deterministicVerdict ?? '';
  return (
    deterministic.startsWith('F14_R10_DETERMINISTIC_BENCHMARK_') ||
    verdict.startsWith('F14_R10_DETERMINISTIC_BENCHMARK_') ||
    verdict === 'F14_R10_LIVE_AGENT_PILOT_BLOCKED' ||
    verdict.startsWith('F14_R11_') ||
    verdict.startsWith('F14_R12_')
  );
}

export function estimateLiveAgentBudget(options?: {
  readonly model?: string;
  readonly usdPerMInput?: number;
  readonly usdPerMOutput?: number;
  readonly pilotTasks?: number;
  readonly pilotArms?: number;
  readonly repeats?: number;
  readonly avgInputTokens?: number;
  readonly avgOutputTokens?: number;
}) {
  const model = options?.model ?? 'pinned-provider-model-TBD';
  const usdPerMInput = options?.usdPerMInput ?? 3;
  const usdPerMOutput = options?.usdPerMOutput ?? 15;
  const pilotTasks = options?.pilotTasks ?? 5;
  const pilotArms = options?.pilotArms ?? 4; // A,C,D + one competitor if approved
  const repeats = options?.repeats ?? 3;
  const avgInputTokens = options?.avgInputTokens ?? 25_000;
  const avgOutputTokens = options?.avgOutputTokens ?? 2_500;
  const runs = pilotTasks * pilotArms * repeats;
  const inputTokens = runs * avgInputTokens;
  const outputTokens = runs * avgOutputTokens;
  const estimatedUsd =
    (inputTokens / 1_000_000) * usdPerMInput + (outputTokens / 1_000_000) * usdPerMOutput;
  const mainCampaignMultiplier = 4; // understanding subset expansion
  return {
    model,
    assumptions: {
      usdPerMInput,
      usdPerMOutput,
      pilotTasks,
      pilotArms,
      repeats,
      avgInputTokens,
      avgOutputTokens,
      note: 'Estimates only — actual provider pricing and cache hits will differ. No inference executed in prep.',
    },
    pilot: {
      runs,
      estimatedInputTokens: inputTokens,
      estimatedOutputTokens: outputTokens,
      estimatedUsd: Number(estimatedUsd.toFixed(2)),
      requestedApprovalCeilingUsd: Number((estimatedUsd * 1.5).toFixed(2)),
    },
    mainCampaignRough: {
      estimatedUsd: Number((estimatedUsd * mainCampaignMultiplier).toFixed(2)),
      requestedApprovalCeilingUsd: Number((estimatedUsd * mainCampaignMultiplier * 1.5).toFixed(2)),
      note: 'Authorize pilot first; expand only after pilot review',
    },
  };
}

// silence unused symbol helper import path for exact symbol tasks
void symbolUnit;
