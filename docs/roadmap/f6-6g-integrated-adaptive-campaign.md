# FullStack Sync AI — F6.6g Integrated Adaptive MCP Evaluation Campaign

- **Campaign ID:** `f6-6g-integrated-20261128`
- **Repository:** `/home/devuser/Desktop/fullstack-sync-ai`
- **Branch:** `feature/context-budget-optimization`
- **Persisted At:** `2026-11-28T15:22:00Z`

## 0. Autonomous execution authorization
This document is the complete, self-contained specification for the F6.6g development and evaluation campaign.
Execute all authorized phases sequentially when their acceptance gates pass.
Do not ask for intermediate approval. Do not stop after producing an implementation plan.
Do not repeat completed F6.6f work without a concrete regression or unresolved evidence discrepancy.
If a phase is blocked, attempt at most two focused remediation cycles, document the blocker, and continue independent safe work.

## 1. Accepted baseline
- F6.6a — Experimental MCP integration.
- F6.6b — Controlled retrieval benchmark.
- F6.6c — Controlled coding-agent evaluation (22 sessions).
- F6.6d — Root cause analysis.
- F6.6e — Offline pruning experiment.
- F6.6f.1–F6.6f.5 — Adaptive context efficiency (356 TS tests, 28 Python tests, build/lint/typecheck passing, stable production MCP defaults unchanged, historical artifacts preserved, zero live sessions in F6.6f).

## 2. Campaign objectives
Determine whether the integrated adaptive MCP system improves actual coding-agent effectiveness, distinguishing:
- Offline retrieval quality vs MCP response size vs actual coding-agent correctness vs total session tokens vs uncached input/output vs cached input vs native file exploration vs completion rate vs execution duration.
- Do not present offline payload reductions as measured downstream session-token savings.

## 3. Global constraints
- Max campaign duration: 5 hours.
- Max evaluated live coding-agent sessions: 24 (1 active at a time).
- Target cumulative measured session-token budget: 12 million tokens (conservative accounting if telemetry incomplete; missing values never treated as zero).
- No automatic retries of evaluated sessions.
- Existing Cursor subscription access only; no paid APIs, no upgrades, no quota circumvention.
- No embeddings, no vector database, no DevBridge execution, no live Synprivx source modifications, no production deployment, no commits/pushes, no destructive Git operations, no global Cursor configuration changes, no disabling security controls, no unauthorized personal file/credential access.
- If adequate evaluation isolation cannot be established, do not run live agents; continue offline work instead.

## PHASE A — F6.6g.1: Final baseline and metric verification
- A1: Inspect `git status` and create preservation manifest with hashes of stable MCP, historical benchmark reports, accepted experimental implementations, and existing user modifications.
- A2: Run `pnpm build`, `pnpm lint`, `pnpm typecheck`, full TypeScript suite in one bounded execution (`--maxWorkers=2`), and full Python telemetry/pilot/adaptive-policy tests. Confirm all 356 TS + 28 Python tests pass together.
- A3: Independently reconcile F6.6f.3 offline metrics (`24K` recall `0.9851`, `16K` recall `0.9552`, missed graph-unit counts, denominators, analyzable vs total requirements, C/P/M, payload tokens, operation retention, latency aggregation). Explain any differences across tasks/budgets; emit explicit errata if needed.
- A4: Audit adaptive routing policy for zero overfitting to benchmark task IDs, rubric contents, or expected answers. Add independent synthetic task-routing tests if necessary.
- Gate A: Continue only after deterministic validation and metric definitions are reliable.

## PHASE B — F6.6g.2: Integrated experimental MCP
- B1–B2: Inspect MCP server, existing experimental hybrid mode, graph-first subpath, complete-file subpath, `SourceSnippetProvider`, snapshot identity/freshness, tool schemas, serialization, and adaptive skill config. Extend existing experimental execution path cleanly.
- B3: Introduce explicitly opt-in mode `experimental-adaptive-graph-first` supporting graph-first hybrid retrieval, bounded lexical expansion, metadata deduplication, complete-file coalescing, source freshness verification, explicit omissions, deterministic serialization, character budgeting, and complete serialized UTF-8 byte budgeting. Keep stable production compact context and existing `experimental-hybrid` unchanged.
- B4: Adaptive policy recommends no MCP for straightforward local tasks, targeted contract tools for explicit API questions, graph-focused retrieval for dependency/impact analysis, graph-first hybrid for broader lexical discovery, and controlled expansion when evidence is insufficient. No LLM classifier.
- B5: Integrate complete-file blocks without duplicating equivalent partial snippets; verify exact source contents, line mapping, source hash, snapshot identity, explicit complete/partial flags, safe fallback on stale/unavailable source, redaction and untrusted-data protections.
- B6: Exact final serialized MCP response UTF-8 byte accounting (no invalid JSON truncation, multibyte Unicode safe, no dangling refs, no silent dropping of essential metadata, deterministic enforcement, explicit omissions, respect max configured response byte budget; note Cursor spill threshold is client-specific).
- B7: Real stdio MCP integration tests covering all 12 required behaviors.
- B8: 4-way offline comparison (`compact-snippets`, `experimental-hybrid`, standalone `hybrid-graph-first-v1`, integrated `experimental-adaptive-graph-first`) on frozen dataset + synthetic edge cases.
- Gate B: Proceed only if production preserved, integrated mode verified, byte budgeting reliable, no material unexplained regression, and full build/lint/typecheck/tests pass.

## PHASE C — F6.6g.3: Larger evaluation target
- Evaluate generalization beyond frozen Synprivx (48 frontend files). Look for authorized `~500+`-file TS/React target (do not use live Synprivy or unauthorized repos). If unavailable, document blocker; optional synthetic scale fixture strictly for infrastructure scaling (never as proof of enterprise coding-agent effectiveness), and continue live eval on frozen Synprivx with explicit external-validity limitation.

## PHASE D — F6.6g.4: Controlled live evaluation
- Conditional authorization after all preflight/safety gates pass.
- Arms: `A` (Native Cursor), `B` (Stable Prod MCP), `D` (Integrated Adaptive Experimental MCP), plus optional limited paired ablation if budget permits.
- Pinned model: `grok-4.7-high` (if available; never silently swap).
- Balanced 9-session pilot: 1 simple negative-control task (`T3`, 180s), 1 cross-layer API-impact task (`T1`, 480s), 1 bounded implementation task with hidden acceptance tests (`T2`, 600s) across A, B, D. Expand up to <=24 sessions / <=12M tokens / <=5h if valid and justified.
- Full telemetry (tokens, cache reads/writes, reasoning, tool calls, MCP discovery/invocation/mode/payload/spills, complete-file exposure, duplicate reads, overlapping ranges, duration, completion status), adaptive compliance audit, and independent rubric/hidden-test scoring.

## PHASE E — F6.6g.5: Production promotion assessment & Final Report
- Evaluate G1–G5 promotion gates objectively, choose architecture recommendation (without changing production defaults during campaign), maintain embeddings decision unless evidence warrants otherwise, run full final validation, and produce the 20-section consolidated report (`docs/iterations/f6-6g-integrated-adaptive-report.md`).
