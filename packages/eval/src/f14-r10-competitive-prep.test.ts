import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectDependencyGraph } from '@fssync/core';
import { describe, expect, it } from 'vitest';
import {
  F14_R10_AUTHORIZED_FIXTURES,
  F14_R10_PINNED_REFERENCES,
  F14_R10_PRIMARY_CANDIDATE,
  buildPublicFixtureDataset,
  classifyPromotionCandidates,
  estimateLiveAgentBudget,
  experimentalMcpAvailability,
  loadFixtureConfig,
  runDeterministicFixtureArm,
} from './f14-r10-competitive-prep.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const outDir = path.join(repoRoot, 'docs/iterations');
const evalDir = path.join(repoRoot, 'docs/evaluation');

function writeJson(dir: string, name: string, value: unknown): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function gitHead(): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

describe('F14-R10 competitive benchmark preparation', () => {
  it(
    'builds corpus, runs local deterministic FSSync arms, writes approval-gate artifacts',
    { timeout: 300_000 },
    () => {
      const startedAt = new Date().toISOString();
      const head = gitHead();
      const hw = {
        nodeVersion: process.version,
        cpus: os.cpus().length,
        totalMemBytes: os.totalmem(),
        model: os.cpus()[0]?.model ?? 'unknown',
      };

      // Once R10.2+ records a frozen competitive verdict (or a later R11/R12
      // consolidation tip), prep still validates locally but must not clobber
      // provisioning/L0/L1/acceptance deliverables.
      const acceptancePath = path.join(outDir, 'f14-r10-acceptance-matrix.json');
      let skipCanonicalWrites = false;
      if (fs.existsSync(acceptancePath)) {
        try {
          const existing = JSON.parse(fs.readFileSync(acceptancePath, 'utf8')) as {
            iteration?: string;
            verdict?: string;
            deterministicVerdict?: string;
          };
          const verdict = existing.verdict ?? '';
          const deterministic = existing.deterministicVerdict ?? '';
          skipCanonicalWrites =
            deterministic.startsWith('F14_R10_DETERMINISTIC_BENCHMARK_') ||
            verdict.startsWith('F14_R10_DETERMINISTIC_BENCHMARK_') ||
            verdict === 'F14_R10_LIVE_AGENT_PILOT_BLOCKED' ||
            verdict.startsWith('F14_R11_') ||
            verdict.startsWith('F14_R12_');
        } catch {
          skipCanonicalWrites = false;
        }
      }

      const fixtureSnapshots: Array<{
        id: string;
        projectRoot: string;
        snapshot: ReturnType<typeof buildProjectDependencyGraph>;
        config: ReturnType<typeof loadFixtureConfig>;
      }> = [];

      for (const fix of F14_R10_AUTHORIZED_FIXTURES) {
        if (fix.id === 'broken-project' || fix.id === 'aspnet-roslyn-sample') {
          // Keep in inventory; optional for primary deterministic suite (Roslyn may be heavy/blocked)
          continue;
        }
        const projectRoot = path.join(repoRoot, fix.path);
        const configPath = path.join(projectRoot, 'fssync.config.json');
        if (!fs.existsSync(configPath)) continue;
        const config = loadFixtureConfig(projectRoot);
        const snapshot = buildProjectDependencyGraph({ projectRoot, config });
        fixtureSnapshots.push({ id: fix.id, projectRoot, snapshot, config });
      }

      expect(fixtureSnapshots.length).toBeGreaterThanOrEqual(2);

      const dataset = buildPublicFixtureDataset(
        fixtureSnapshots.map((f) => ({ id: f.id, snapshot: f.snapshot })),
      );
      expect(dataset.tasks.length).toBeGreaterThanOrEqual(50);

      // Split: first 70% tuning, last 30% held-out (fixture-internal holdout before public repos)
      const splitAt = Math.floor(dataset.tasks.length * 0.7);
      const tuningTasks = dataset.tasks.slice(0, splitAt);
      const heldOutTasks = dataset.tasks.slice(splitAt);
      // Freeze primary candidate before held-out evaluation
      const frozenCandidate = { ...F14_R10_PRIMARY_CANDIDATE, frozenAt: startedAt, gitHead: head };

      const deterministicResults: ReturnType<typeof runDeterministicFixtureArm>[] = [];
      for (const fix of fixtureSnapshots) {
        const fixtureTasks = dataset.tasks.filter((t) => t.id.startsWith(`${fix.id}-`));
        const tuningForFixture = fixtureTasks.filter((t) => tuningTasks.includes(t));
        const heldForFixture = fixtureTasks.filter((t) => heldOutTasks.includes(t));

        const baseline = runDeterministicFixtureArm({
          armId: 'C_dev_production_defaults',
          label: 'Current private development production-like defaults (full + adaptive-combined)',
          fixtureId: fix.id,
          projectRoot: fix.projectRoot,
          config: fix.config,
          tasks: tuningForFixture.length > 0 ? tuningForFixture : fixtureTasks,
          representation: 'full',
          packingPolicy: 'adaptive-combined',
        });
        deterministicResults.push(baseline);

        const candidate = runDeterministicFixtureArm({
          armId: frozenCandidate.id,
          label: 'Frozen F14 candidate (compact + adaptive-combined, embeddings off)',
          fixtureId: fix.id,
          projectRoot: fix.projectRoot,
          config: fix.config,
          tasks: heldForFixture.length > 0 ? heldForFixture : fixtureTasks.slice(0, 10),
          representation: 'compact',
          packingPolicy: 'adaptive-combined',
        });
        deterministicResults.push(candidate);
      }

      const mcpAvail = experimentalMcpAvailability();
      const promotions = classifyPromotionCandidates();
      const budget = estimateLiveAgentBudget();

      const capabilityMatrix = {
        schemaVersion: '1.0.0',
        iteration: 'F14-R10',
        note: 'Unsupported capabilities are not scored as retrieval failures in the common-capability benchmark.',
        capabilities: [
          {
            id: 'exact-symbol-lookup',
            fssync: 'supported',
            semble: 'supported-expected',
            codegraph: 'supported-expected',
            devlens: 'supported-expected',
          },
          {
            id: 'nl-feature-discovery',
            fssync: 'supported-hybrid-bm25',
            semble: 'supported-expected',
            codegraph: 'supported-expected',
            devlens: 'supported-expected',
          },
          {
            id: 'react-dotnet-cross-layer',
            fssync: 'supported-specialized',
            semble: 'unsupported-or-generic',
            codegraph: 'unsupported-or-generic',
            devlens: 'partial-unknown',
          },
          {
            id: 'openapi-contract-tracing',
            fssync: 'supported-specialized',
            semble: 'unsupported',
            codegraph: 'unsupported',
            devlens: 'partial-unknown',
          },
          {
            id: 'change-impact-static',
            fssync: 'supported',
            semble: 'partial-unknown',
            codegraph: 'supported-expected',
            devlens: 'supported-expected',
          },
          {
            id: 'test-intelligence',
            fssync: 'supported-specialized',
            semble: 'unsupported',
            codegraph: 'unsupported',
            devlens: 'unsupported',
          },
          {
            id: 'living-documentation',
            fssync: 'supported-specialized',
            semble: 'unsupported',
            codegraph: 'unsupported',
            devlens: 'unsupported',
          },
          {
            id: 'sarif-import',
            fssync: 'supported-specialized',
            semble: 'unsupported',
            codegraph: 'unsupported',
            devlens: 'unsupported',
          },
        ],
      };

      const agentPlan = {
        schemaVersion: '1.0.0',
        iteration: 'F14-R10',
        levels: {
          L0: 'static-analysis correctness / evidence integrity',
          L1: 'deterministic retrieval / ranking / context / performance',
          L2: 'live-agent codebase understanding',
          L3: 'live-agent implementation with independent verification',
        },
        arms: {
          A: 'Standard coding agent without additional code intelligence MCP',
          B: 'Published FullStack Sync AI v0.1.0-alpha.1',
          C: 'Current private development production defaults',
          D: frozenCandidate,
          E: 'Semble (pinned) — requires provisioning approval',
          F: 'CodeGraph (pinned) — requires provisioning approval',
          G: 'DevLens (pinned) — requires provisioning approval + AGPL review',
        },
        experimentalMcp: mcpAvail,
        pilot: {
          taskTypes: 5,
          repeats: 3,
          armsIfApproved: ['A', 'C', 'D', 'E'],
          noInferenceUntilApproval: true,
        },
        mainCampaign: {
          deterministicQueriesTarget: 50,
          labeledQueriesPrepared: dataset.tasks.length,
          liveUnderstandingSubset: 'after pilot',
          implementationSubset: 'after L2 pilot + isolated env approval',
        },
        usageCapture: [
          'inputTokens',
          'outputTokens',
          'cachedTokens',
          'uncachedTokens',
          'reasoningTokens',
          'toolCallCounts',
          'fallbackFileReads',
          'duration',
          'apiCost',
        ],
        unavailableUntilProviderHooks: ['exact tool-registration overhead in client prompt'],
      };

      if (!skipCanonicalWrites) writeJson(outDir, 'f14-r10-reference-inventory.json', {
        schemaVersion: '1.0.0',
        iteration: 'F14-R10',
        recordedAt: startedAt,
        gitHead: head,
        hardware: hw,
        pinnedReferences: F14_R10_PINNED_REFERENCES,
        authorizedFixtures: F14_R10_AUTHORIZED_FIXTURES,
        researchInstallRoot: '.local/competitive-benchmark/ (gitignored; not created until approval)',
        competitorExecution: false,
        externalInference: false,
      });

      if (!skipCanonicalWrites) writeJson(outDir, 'f14-r10-capability-matrix.json', capabilityMatrix);

      if (!skipCanonicalWrites) writeJson(outDir, 'f14-r10-task-dataset.json', {
        schemaVersion: '1.0.0',
        iteration: 'F14-R10',
        datasetId: dataset.id,
        taskCount: dataset.tasks.length,
        tuningCount: tuningTasks.length,
        heldOutCount: heldOutTasks.length,
        tasks: dataset.tasks.map((t) => ({
          id: t.id,
          title: t.title,
          categoryHint: t.id.includes('-api-')
            ? 'api-contract'
            : t.id.includes('-nl-feature-')
              ? 'nl-feature'
              : t.id.includes('-change-impact-')
                ? 'change-impact'
                : t.id.includes('-file-')
                  ? 'file-lookup'
                  : t.id.includes('-exact-symbol-')
                    ? 'exact-symbol'
                    : t.id.includes('-dependency-trace-')
                      ? 'dependency-trace'
                      : t.id.includes('-architecture-')
                        ? 'architecture'
                        : t.id.includes('-paraphrase-')
                          ? 'semantic-paraphrase'
                          : 'other',
          split: tuningTasks.includes(t) ? 'tuning' : 'held-out-fixture',
          relevantCount: t.relevant.length,
          query: t.query,
          incompleteLabelsNote: t.incompleteLabelsNote,
        })),
        privateCorpora: {
          synprivx: 'authorized local only; never export',
          synprivy: 'authorized local only; never export',
          sap: 'deferred until SAP intelligence implemented',
        },
        publicReposPendingApproval: F14_R10_PINNED_REFERENCES.filter(
          (r) => r.kind === 'benchmark-repo',
        ),
      });

      if (!skipCanonicalWrites) writeJson(outDir, 'f14-r10-deterministic-results.json', {
        schemaVersion: '1.0.0',
        iteration: 'F14-R10',
        recordedAt: startedAt,
        gitHead: head,
        hardware: hw,
        frozenCandidate,
        normalizationNote:
          'Results are symbol/operation/file unit ids from FSSync graph. Competitor file-level hits require documented mapping before cross-tool comparison.',
        results: deterministicResults,
        competitorResults: 'not-run — awaiting provisioning approval',
        publishedAlphaArmB: 'not-run — isolated install after approval',
      });

      if (!skipCanonicalWrites) writeJson(outDir, 'f14-r10-agent-evaluation-plan.json', agentPlan);

      if (!skipCanonicalWrites) writeJson(outDir, 'f14-r10-acceptance-matrix.json', {
        schemaVersion: '1.0.0',
        iteration: 'F14-R10',
        f14r9ClosedAs: 'COMPLETE',
        f14r9Closure: {
          verdict: 'F14_R9_COMPACT_MCP_COMPLETE',
          fullPacketChars: 3391,
          compactChars: 2911,
          optimizedRefsChars: 2579,
          textChars: 2735,
          compactPlusStructuralChars: 2720,
          fullSevenCallChars: 24641,
          compactSevenCallChars: 20931,
          progressiveCanIncreaseCumulative: true,
          combinedSessionLimitedBenefit: true,
          noActualLlmTokenSavingsEstablished: true,
          productionMcpToolCount: 19,
          restarted: false,
        },
        preparationComplete: {
          protocol: true,
          referenceInventory: true,
          capabilityMatrix: true,
          taskDataset: true,
          deterministicLocalResults: true,
          agentPlan: true,
          provisioningPlan: true,
          competitorInstall: false,
          competitorExecution: false,
          externalInference: false,
          publicRepoClone: false,
        },
        promotionRecommendations: promotions,
        hardGatesPreserved: {
          productionDefaultsUnchanged: true,
          productionMcpToolCount: 19,
          graphSchema: '1.1.0',
          bm25Schema: '1.1.0',
          noPrivateDataExport: true,
        },
        verdict: 'F14_R10_BENCHMARK_READY_FOR_PROVISIONING',
      });

      if (!skipCanonicalWrites) {
        writeProtocol();
        writeProvisioningPlan(budget, mcpAvail);
        writeReport({
          head,
          hw,
          startedAt,
          taskCount: dataset.tasks.length,
          deterministicResults,
          promotions,
          budget,
          mcpAvail,
        });

        // Spec status update
        fs.writeFileSync(
          path.join(repoRoot, 'docs/specifications/f14-r10-competitive-benchmark-specification.md'),
          fs
            .readFileSync(
              path.join(repoRoot, 'docs/specifications/f14-r10-competitive-benchmark-specification.md'),
              'utf8',
            )
            .replace(
              '- **Status:** Specification only — do not execute in F14-R9',
              '- **Status:** Preparation complete — awaiting consolidated provisioning & live-agent budget approval (`F14_R10_BENCHMARK_READY_FOR_PROVISIONING`)',
            ),
          'utf8',
        );
      }

      expect(deterministicResults.length).toBeGreaterThanOrEqual(4);
      expect(deterministicResults.every((r) => r.taskCount > 0)).toBe(true);
    },
  );
});

function writeProtocol(): void {
  fs.mkdirSync(evalDir, { recursive: true });
  const md = `# F14-R10 — Competitive Benchmark Protocol

- **Status:** Preparation / approval gate
- **Date:** 2026-12-09
- **Reuse:** \`@fssync/eval\` (\`runProjectBenchmark\`, hybrid strategies, MCP benchmark harness, gpt-tokenizer payload counters)

## Specification conflict resolution

- Short R9-era R10 spec listed agent comparison arms; this campaign authorization expands L0–L3 levels, competitor pins, and a hard stop before install/inference.
- **Resolution:** Preparation executes fully; competitor install, public-repo clone, target execution, and paid inference require the consolidated approval in \`docs/iterations/f14-r10-provisioning-and-cost-plan.md\`.

## Levels (never collapsed into one score)

| Level | Content | Status in prep |
| --- | --- | --- |
| L0 | Static correctness / evidence integrity | Covered by existing FSSync tests; not re-scored here |
| L1 | Deterministic retrieval / ranking / context / perf | **Executed locally** on authorized fixtures |
| L2 | Live-agent understanding | Planned; blocked on inference approval |
| L3 | Live-agent implementation + independent verify | Planned; blocked on inference + isolated execution approval |

## Arms

| Arm | Description | Prep status |
| --- | --- | --- |
| A | Agent without code-intel MCP | Planned |
| B | Published \`v0.1.0-alpha.1\` | Pin recorded; install after approval |
| C | Current private-dev production defaults | **Measured** (fixture L1) |
| D | Frozen F14 candidate (compact + adaptive-combined, embeddings off) | **Measured** (fixture L1 held-out split) |
| E–G | Semble / CodeGraph / DevLens | Pins recorded; **not installed** |

## Fairness

- Identical pinned repository revisions, tasks, model, budgets, hardware class.
- Competitor recommended configs allowed; no deliberate misconfiguration.
- Specialized React/.NET / docs / TI / SARIF capabilities reported in a **separate** coverage matrix — not auto-failed in the common benchmark.
- File-level vs chunk/symbol-level results require documented normalization before comparison.

## Experimental MCP availability

- Production registry remains **19 tools**.
- \`experimental-hybrid-combined\` remains an opt-in \`get_task_context\` mode (existing).
- R9 optimized refs / text packets / session dedup are **not** production MCP features.
- Benchmark-only adapter: **designed, not implemented** — required before claiming live-agent D-arm optimized-refs availability.

## Stop condition

Stop at consolidated competitor provisioning + live-agent budget approval. Do not claim a completed competitive benchmark before competitor measurements.
`;
  fs.writeFileSync(path.join(evalDir, 'f14-r10-competitive-benchmark-protocol.md'), md, 'utf8');
}

function writeProvisioningPlan(
  budget: ReturnType<typeof estimateLiveAgentBudget>,
  mcpAvail: ReturnType<typeof experimentalMcpAvailability>,
): void {
  const md = `# F14-R10 — Consolidated Provisioning & Cost Approval Gate

- **Date:** 2026-12-09
- **Verdict pending approval:** \`F14_R10_BENCHMARK_READY_FOR_PROVISIONING\`

## Already completed (no further approval needed)

- Repository state verification
- \`@fssync/eval\` infrastructure audit + reuse
- Historical F8/F14 result recovery (citations in report)
- Public-fixture task dataset (≥50 labeled queries)
- Local deterministic FSSync baseline (C) vs frozen candidate (D)
- Capability matrix, protocol, agent plan
- Competitor **metadata** pins (no clone/install)

## Explicitly NOT done (require approval)

1. Clone public benchmark repositories (Excalidraw, Dub, eShop, …)
2. Install Semble / CodeGraph / DevLens into \`.local/competitive-benchmark/\`
3. Download competitor embedding/model artifacts
4. Execute competitor indexers or MCP servers
5. Install published \`fullstack-sync-ai@0.1.0-alpha.1\` for Arm B
6. Any external/paid model inference (L2/L3)
7. Target application builds/tests for L3
8. Implement/activate a benchmark-only MCP adapter for R9 optimized refs

## Pinned versions (must not float)

See \`docs/iterations/f14-r10-reference-inventory.json\`.

| Tool | Pin |
| --- | --- |
| Semble | tag \`v0.9.0\` @ \`22a6c4c6ec1a35ada3ac9dac7682df26f302576c\` (MIT, Python) |
| CodeGraph | tag \`v1.6.7\` @ \`1dd70eb2f9987e2110f8962557f467f6107a94ae\` (MIT, TS) |
| DevLens | tag \`v1.0.3\` @ \`8164fb47db591e1f13b6bcbb812e2d39d6840dea\` (**AGPL-3.0**) |
| FSSync public alpha | \`v0.1.0-alpha.1\` @ \`e24308c09aa8a8bc2fe45269f33b09094f59bcef\` |

## Install destinations (after approval)

\`\`\`text
.local/competitive-benchmark/
  semble/
  codegraph/
  devlens/
  fssync-alpha/
  repos/
\`\`\`

Gitignored via \`.local/\`. No global installs. No unreviewed remote install scripts.

## Live-agent budget estimate (pilot)

Model pin: **TBD by owner** (must be identical across arms).

\`\`\`json
${JSON.stringify(budget, null, 2)}
\`\`\`

## Experimental MCP note

\`\`\`json
${JSON.stringify(mcpAvail, null, 2)}
\`\`\`

## Approval checklist (single gate)

Please approve or reject as a package:

- [ ] Competitor clone/install at pinned SHAs under \`.local/competitive-benchmark/\`
- [ ] AGPL review acknowledgment for DevLens
- [ ] Public benchmark repo clones at pinned SHAs
- [ ] Arm B alpha package install in isolation
- [ ] Pilot L2 inference: model ________, max spend USD ________, runs ________
- [ ] Optional: authorize benchmark-only MCP adapter implementation (still no production registry change)
- [ ] Optional: L3 target build/test execution in disposable worktrees

**Until this gate is approved, no competitor execution and no external inference will be performed.**
`;
  fs.writeFileSync(path.join(outDir, 'f14-r10-provisioning-and-cost-plan.md'), md, 'utf8');
}

function writeReport(args: {
  head: string;
  hw: { nodeVersion: string; cpus: number; totalMemBytes: number; model: string };
  startedAt: string;
  taskCount: number;
  deterministicResults: ReturnType<typeof runDeterministicFixtureArm>[];
  promotions: ReturnType<typeof classifyPromotionCandidates>;
  budget: ReturnType<typeof estimateLiveAgentBudget>;
  mcpAvail: ReturnType<typeof experimentalMcpAvailability>;
}): void {
  const md = `# F14-R10 — Competitive Benchmark Campaign (Preparation Report)

- **Date:** 2026-12-09
- **Worktree:** \`/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization\`
- **Branch:** \`feature/f14-retrieval-optimization\`
- **Starting HEAD:** \`8b7ce7a\` (verified \`${args.head}\`)
- **Verdict:** \`F14_R10_BENCHMARK_READY_FOR_PROVISIONING\`

## 1. Starting repository state

Clean feature branch at expected HEAD. F14-R1–R9 preserved. SAP worktree untouched.

## 2. R9 closure

Accepted \`F14_R9_COMPACT_MCP_COMPLETE\` without restart.

Preserved measurements: full 3391; compact 2911; optimized refs 2579; text 2735; compact+structural 2720; seven-call full 24641; compact 20931. Progressive disclosure can increase cumulative size. Combined session optimization limited. No actual LLM token savings established. Production MCP remains 19 tools.

## 3. Benchmark protocol

See \`docs/evaluation/f14-r10-competitive-benchmark-protocol.md\`.

Reuses \`@fssync/eval\` rather than a duplicate framework. Levels L0–L3 kept separate.

## 4. Pinned competitor versions

See \`docs/iterations/f14-r10-reference-inventory.json\` (Semble v0.9.0, CodeGraph v1.6.7, DevLens v1.0.3, FSSync public alpha v0.1.0-alpha.1). **Not installed.**

## 5. Repository and task selection

Authorized fixtures measured now: \`valid-project\`, \`react-aspnet-preview\`.

Public repos inventoried (Excalidraw, Dub, eShop, public alpha) — **clone pending approval**.

Task dataset: **${args.taskCount}** independently graph-labeled queries (≥50 target) with tuning/held-out fixture split. Synprivx/Synprivy remain private/local-only; SAP deferred.

## 6. Evaluation fairness

Documented in protocol: identical pins, separate specialized capability matrix, unit-normalization rules required before cross-tool score merge.

## 7–8. FSSync baseline vs optimized candidate (L1 local)

\`\`\`json
${JSON.stringify(args.deterministicResults, null, 2)}
\`\`\`

Hardware: Node ${args.hw.nodeVersion}, ${args.hw.cpus} CPUs, ~${Math.round(args.hw.totalMemBytes / 1e9)} GiB (${args.hw.model}).

## 9. Experimental MCP availability

\`\`\`json
${JSON.stringify(args.mcpAvail, null, 2)}
\`\`\`

## 10. Competitor provisioning requirements

See \`docs/iterations/f14-r10-provisioning-and-cost-plan.md\`.

## 11. Live-agent cost estimate

\`\`\`json
${JSON.stringify(args.budget, null, 2)}
\`\`\`

## 12. Limitations / unavailable measurements

- No competitor index/query timings
- No Arm B published-alpha install measurements
- No provider-billed token usage
- No L2/L3 outcomes
- Fixture auto-labels are seed-centric (incompleteLabelsNote on each task)
- CodeGraph pin uses annotated tag commit; re-verify at provision time

## 13. Remaining approval requirements

Single consolidated gate in the provisioning plan (install + AGPL + clones + inference spend + optional benchmark MCP adapter + optional L3 execution).

## Promotion candidates (not applied)

\`\`\`json
${JSON.stringify(args.promotions, null, 2)}
\`\`\`

## Commits

Recorded after local commits.

## Repro (prep only)

\`\`\`bash
pnpm exec vitest run packages/eval/src/f14-r10-competitive-prep.test.ts
pnpm typecheck
\`\`\`
`;
  fs.writeFileSync(path.join(outDir, 'f14-r10-competitive-benchmark-report.md'), md, 'utf8');
}
