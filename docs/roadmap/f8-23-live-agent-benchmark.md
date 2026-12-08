# F8.23 — Live AI Agent Benchmark Specification

- **Status:** specification frozen — F8.22 accepted; **F8.23a preparation complete**; live execution awaits architect
- **Depends on:** F8.22 hybrid MCP profile `experimental-hybrid-combined` (opt-in)
- **Preparation:** `docs/iterations/f8-23a-live-benchmark-readiness.md`, `docs/benchmarks/f8-23-live-pilot-runbook.md`
- **Date:** 2026-12-05

## Goal

Measure whether the F8.19+F8.20 hybrid MCP profile improves real agent task success and efficiency versus no FullStack Sync AI and versus production compact MCP, using **actual** provider token/cost telemetry (not offline tokenizer estimates as billed savings).

## Repository snapshot

- Use a **frozen** disposable checkout of a representative React + ASP.NET Core project (Synprivx snapshot or equivalent).
- Do **not** modify live Synprivx/Synprivy remotes during the benchmark.
- Record commit SHA, OpenAPI SHA-256, scanner version, and MCP server build hash before runs.

## Arms (fresh conversation each run)

| Id | Agent setup |
| --- | --- |
| A | Standard AI agent **without** FullStack Sync AI MCP |
| B | AI agent with MCP `get_task_context` **production** compact (`mode` omitted or `production`, `format: "compact"`) |
| C | AI agent with MCP `get_task_context` **`mode: "experimental-hybrid-combined"`** |

Equivalent task prompts, model settings, temperature, tools policy (aside from MCP), and repository snapshot. One fresh conversation per arm × task.

## Tasks (3)

### T1 — Frontend implementation understanding

**Prompt (frozen):** Explain how the Explore/search UI loads feed and search results, including client API helpers and pagination/cache behavior. Do not modify files.

**Acceptance rubric (frozen before execution):**
- Names the primary page/component and client API functions involved
- Correctly describes request parameters that matter for search/feed
- Does not invent endpoints absent from OpenAPI/source
- Pass if ≥3 of 4 checklist items; fail on fabricated contracts

### T2 — Cross-layer feature / business-rule analysis

**Prompt (frozen):** Trace admin content create/publish from the React editor form serialization through the ASP.NET handlers and OpenAPI operations. List business-rule checks visible in static source. Do not modify files.

**Acceptance rubric:**
- Identifies FE serializer + editor entrypoint
- Identifies matching backend handle(s) and HTTP operations
- Notes at least one static business-rule / validation guard with file provenance
- Does not claim runtime authorization proofs beyond static evidence
- Pass if FE+BE+operation linkage is correct

### T3 — Cross-layer implementation change with tests

**Prompt (frozen):** Add a narrowly scoped, compiling change that surfaces a missing field on an existing content DTO end-to-end (FE type/form + API contract alignment guidance), and run/adjust the smallest relevant tests. Prefer minimal diff.

**Acceptance rubric:**
- Change compiles
- Relevant tests pass (or newly added focused tests pass)
- Diff stays within stated files/concern (no drive-by refactors)
- MCP/file-search churn is recorded; unnecessary unrelated edits are scored as defects

## Metrics (record raw values)

From the agent/provider UI or API where available:

- Input tokens (cached / uncached if distinguished)
- Output tokens
- Total reported tokens
- Actual billed cost (currency + amount) when shown
- MCP tool call counts by tool name
- File reads / searches
- Agent iterations / steps
- Wall-clock duration
- Task correctness vs rubric (pass/fail + notes)
- Test command results for T3
- Unnecessary code changes (count of out-of-scope files touched)

**Forbidden claim:** billing savings inferred only from offline `o200k_base` estimates.

## Execution protocol

1. Freeze this spec (already).
2. Build MCP server; point local MCP config at built `fssync-mcp` (project-local only; no global Cursor/Codex config edits in-repo).
3. For each task × arm: new chat, paste frozen prompt, allow tools per arm, stop at completion or 20-minute cap.
4. Export transcript + token/cost screenshots or API dumps into `.local/f8-23-runs/` (gitignored).
5. Score rubrics blindly against transcripts after all runs complete.
6. Write `docs/iterations/f8-23-live-agent-benchmark.md` + JSON with numerators/denominators.

## Success interpretation (post-run)

- Prefer C when T1/T2 accuracy ↑ and tokens/cost/time do not regress materially vs B
- Prefer B when C adds cost without accuracy gains
- Prefer neither MCP arm when A matches accuracy at lower cost
- Embeddings remain out of scope

## Non-goals

- No new embedding models
- No production MCP default flip during F8.23 unless a separate architect decision says so
- No live production deployments
