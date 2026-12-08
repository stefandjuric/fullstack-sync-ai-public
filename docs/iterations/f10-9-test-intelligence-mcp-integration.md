# F10.9 — Test Intelligence MCP Integration

- **Status:** COMPLETE (stopped for architect review; no commit)
- **Date:** 2026-12-05
- **Branch:** `feature/context-budget-optimization`
- **HEAD:** `7f4bc1e` (+ large uncommitted F6–F10.9 tree — do not reset/clean/stash)
- **Production tools:** **19** (13 preserved + 6 Test Intelligence)
- **Evaluation:** `docs/iterations/f10-9-mcp-integration-evaluation.json`
- **Frozen manifest:** `docs/iterations/f10-9-frozen-mcp-manifest.json`
- **Capability docs:** `docs/mcp/test-intelligence-tools.md`
- **Agent guide:** `docs/mcp/test-intelligence-agent-guide.md`
- **Examples:** `docs/iterations/f10-9-examples/`

## 1. F10.8 integrity checkpoint

Recovered from `docs/iterations/f10-8-controlled-test-execution.md` and `f10-8-execution-evaluation.json`:

| Item | Value |
| --- | --- |
| Scenarios | 48/48 (mixed contract / simulated-parse / trusted-fixture / docker / mutation / stability) |
| Isolation verdict | PARTIAL |
| Runner invocations (campaign) | 12 |
| Mutation attempts | 2 |
| Paired mutation | same `BOUNDARY_GTE_TO_GT`; existing-only SURVIVED; +generated KILLED |
| Docker controls | network-none / memory / pids / no-new-privileges verified |
| Host bwrap/unshare | unavailable |
| xUnit live | BLOCKED_DEPENDENCY; TRX ingest verified |
| Trusted fixture ≠ general isolation | explicit |

F10.9 did **not** rerun runners or mutations. PARTIAL is preserved.

## 2. F10.7 unresolved negative-control mapping

Reported critical negatives: **20/20 named keys** (not 29/29).

Nine requested categories lack dedicated aggregate keys — see evaluation JSON. Status classes: grouped coverage, verified invariant, missing, or unverified. Missing keys are **not** reported as passed.

Deterministic generation P/R **18/18** uses frozen `detIds`. Assertion/syntax/evidence **19/19** includes path-rejected **T33** — separate population; must not inflate accepted-generation success.

## 3. Architecture and dependency direction

```text
@fssync/mcp-server
  ├─ @fssync/test-intelligence   (handlers reuse discover/associate/impact/gap/plan/generate projections)
  └─ @fssync/test-execution/passive  (load + project only)

@fssync/test-intelligence ↛ @fssync/test-execution
MCP handlers ↛ executeAuthorizedTests / workspace / process-adapter
```

Passive export: `packages/test-execution/src/passive.ts` (`package.json` exports `./passive`).

## 4. Registered tool inventory

Preserved 13 + new:

1. `get_test_context`
2. `get_affected_tests`
3. `detect_test_gaps`
4. `plan_tests`
5. `generate_tests`
6. `get_test_quality`

No overlap requiring narrower design vs Living Documentation tools (docs vs tests remain separate). No renames/removals of existing tools.

## 5–7. Contracts, prerequisites, freshness

See `docs/mcp/test-intelligence-tools.md`. Default paths:

- `.fssync/test-intelligence/current.json`
- `.fssync/test-intelligence/impact-latest.json`
- `.fssync/test-intelligence/gaps-latest.json`
- `.fssync/test-intelligence/plan-latest.json`
- `.fssync/test-intelligence/generation-latest.json`
- `.fssync/test-execution/latest.json`

Availability: `AVAILABLE_CURRENT` | `AVAILABLE_STALE` | `HISTORICAL` | `MISSING` | `INCOMPATIBLE` | `CORRUPT` | `INCOMPLETE` | `UNSUPPORTED`.

Loaded vs newly computed results are labeled via `resultOrigin`.

## 8. Passive execution report boundary

`get_test_quality` uses only `@fssync/test-execution/passive`. F10.8 PARTIAL limitations remain visible on every quality projection.

## 9–10. Budgets, pagination, evidence

Reuse docs packing (8k/16k/32k). Stable ordering + offset/limit. Evidence references preserved; satisfaction claims stay `unverified`.

## 11. Actual MCP transport verification

In-memory MCP client transport exercises tool registration and M44 workflow (`get_test_context` → … → `get_test_quality`). Built `apps/mcp-server` typechecks. Representative stdio discovery expectations updated to 19 tools.

## 12–14. Metrics, critical negatives, compatibility

See evaluation JSON. Focused automated scenarios **25/25** in `ti-tools.test.ts`. Existing docs MCP tests updated for 19-tool discovery. Critical safety controls for unauthorized execution / apply / cross-project / corrupt / historical / trusted-fixture misrepresentation passed in focused set.

Deferred individual frozen ids (M04, M06, M09, M24, M25, M39, M40) are listed in the frozen manifest as grouped/deferred — **not** claimed individually passed.

## 15. Performance observations

Focused TI MCP suite ~2.5s wall for representative run. Analyzer invocation count **0**. Target runner invocation count **0**. No token/financial savings claimed.

## 16. Regression counts

| Suite | Result |
| --- | --- |
| `ti-tools.test.ts` + `no-execute.test.ts` | **34/34** |
| Sample foundation/generation/execution | **68/68** |
| `@fssync/mcp-server` build/typecheck | pass |
| eslint TI handlers + passive | pass |

## 17. Build / typecheck / eslint

Pass for affected packages listed above.

## 18. Known limitations

- F10.8 remains PARTIAL.
- Some M-scenarios covered only by grouped invariants (see frozen manifest).
- Synprivx passive smoke skipped (no compatible retained subset).
- Planning fixture evidence patched for persistence referential integrity in MCP fixture only.
- No MCP execution authorization surface (intentional).

## 19. Recommended F10.10 scope

- Real-world Synprivx/Synprivy evaluation with compatible TI + docs + execution artifacts
- Fill deferred M-scenario dedicated cases if required
- Optional offline xUnit fixture packaging for execution completeness (still not via MCP)
- Do not implement F10.10+ features in this iteration

## Persistent handover

### Implemented

- 6 TI MCP tools; passive TE boundary; docs; evaluation artifacts; focused tests

### Verified

- 19-tool registration; transport workflow M44; budgets; pagination sample; critical safety rejects; no-execute import boundary

### Partially verified

- Full M01–M44 individually (see deferred list)
- Formal projection fidelity across every frozen field

### Blocked / Unsupported / Planned

- MCP execution, apply, LLM, F10.10 real-world — unsupported/planned only

### Next session should read

1. `AGENTS.md`
2. `docs/iterations/f10-9-test-intelligence-mcp-integration.md`
3. `docs/iterations/f10-9-mcp-integration-evaluation.json`
4. `docs/iterations/f10-9-frozen-mcp-manifest.json`
5. `docs/mcp/test-intelligence-tools.md`
6. `docs/mcp/test-intelligence-agent-guide.md`
7. `docs/architecture/test-intelligence-adr.md`
8. `docs/architecture/test-execution-adr.md`
9. `docs/roadmap/f10-test-intelligence-progress.md`
10. `apps/mcp-server/src/test-intelligence/handlers.ts`
11. `packages/test-execution/src/passive.ts`
12. `tests/no-execute.test.ts`
