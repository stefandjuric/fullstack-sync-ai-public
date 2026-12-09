# F14-R10 — Competitive Benchmark Protocol

- **Status:** F14-R10.2 deterministic L0/L1 complete; L2 inference gated
- **Date:** 2026-12-09
- **Reuse:** `@fssync/eval` (`runProjectBenchmark`, hybrid strategies, MCP benchmark harness, gpt-tokenizer payload counters)

## Specification conflict resolution

- Short R9-era R10 spec listed agent comparison arms; this campaign authorization expands L0–L3 levels, competitor pins, and a hard stop before install/inference.
- **Resolution:** Preparation executes fully; competitor install, public-repo clone, target execution, and paid inference require the consolidated approval in `docs/iterations/f14-r10-provisioning-and-cost-plan.md`.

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
| B | Published `v0.1.0-alpha.1` | Pin recorded; install after approval |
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
- `experimental-hybrid-combined` remains an opt-in `get_task_context` mode (existing).
- R9 optimized refs / text packets / session dedup are **not** production MCP features.
- Benchmark-only adapter: **designed, not implemented** — required before claiming live-agent D-arm optimized-refs availability.

## Stop condition

Stop at consolidated competitor provisioning + live-agent budget approval. Do not claim a completed competitive benchmark before competitor measurements.


## F14-R10.2 update

Competitor provisioning and L0/L1 executed under `.local/competitive-benchmark/`. See `docs/iterations/f14-r10-competitive-benchmark-report.md`. External inference remains blocked on `f14-r10-live-agent-pilot-approval.md`.
