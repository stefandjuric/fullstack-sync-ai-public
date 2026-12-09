# F14-R10 — Competitive Agent Benchmark (Specification Only)

- **Status:** Preparation complete — awaiting consolidated provisioning & live-agent budget approval (`F14_R10_BENCHMARK_READY_FOR_PROVISIONING`)
- **Depends on:** F14-R9 compact MCP evaluation

## Objective

Fairly compare agent task performance and context cost across:

1. Standard agent without additional MCP
2. Agent + FullStack Sync AI production baseline (19 tools)
3. Agent + accepted FullStack Sync AI experimental configurations (library flags only)
4. Agent + Semble (pinned)
5. Agent + CodeGraph (pinned)
6. Agent + DevLens (pinned)

## Task sets

- Generic code-understanding (public fixtures)
- Specialized React / ASP.NET tasks
- Future SAP tasks (separate worktree; out of R10 unless approved)

Measure retrieval quality separately from agent implementation quality.

## Metrics

- Task completion / test outcomes
- Cached vs uncached model tokens (provider-native)
- Fallback raw file reads
- Latency and cost
- Evidence integrity failures
- Hallucinated paths / symbols

## Requirements before execution

- Explicit owner approval for external inference spend
- Pinned competitor versions and install plan
- No private data export
- Independent public benchmark tasks

## Non-goals for R9

Installing or running competitors; paid API calls; changing public alpha.
