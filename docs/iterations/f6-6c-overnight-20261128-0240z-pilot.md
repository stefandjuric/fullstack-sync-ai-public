# F6.6c.2–3 — Six-Session Controlled Live Pilot Report

- **Campaign ID:** `f6-6c-overnight-20261128-0240z`
- **Generated (UTC):** `2026-11-28T03:24:37.779799Z`
- **Model:** `grok-4.7-high` (Cursor CLI `2026.11.22-e9042b2`, Pro subscription, zero paid API keys)
- **Frozen Target:** Synprivx `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (192 files, SHA-256 `fe119959...`) + recovered exact-parity Z2.7 OpenAPI (`bbbbbbbb...`, 72,702 B, 37 ops)
- **Sessions Executed:** 6 valid pilot cells + 1 invalidated `--mode ask` remediation cell (`P1_B_prod_mcp_ask_blocked_invalidated`) = 7 total

## Results Summary

| Cell | Task | Arm | Outcome | Correctness | Agent (s) | Scoring (s) | Model Calls | Tools | Reads (Uniq/Dup) | MCP Mode / Payload | Uncached In | Cache Read | Output | Reasoning | Total (excl. Reasoning) |
|---|---|---|---|---|---:|---:|---:|---:|---|---|---:|---:|---:|---:|---:|
| `P1_A_native` | `heldout-categories-contract-impact` | `A_native` | `timeout` | 0/100 (timeout) | 300.2 | 0.0 | 16 | 79 | 52 (42/10) | compliant | unavail | unavail | unavail | unavail | unavail |
| `P1_B_prod_mcp` | `heldout-categories-contract-impact` | `B_prod_mcp` | `timeout` | 0/100 (timeout) | 300.2 | 0.0 | 17 | 71 | 41 (35/6) | compliant (12586 B) | unavail | unavail | unavail | unavail | unavail |
| `P1_C_hybrid_mcp` | `heldout-categories-contract-impact` | `C_hybrid_mcp` | `timeout` | 0/100 (timeout) | 300.2 | 0.0 | 10 | 41 | 24 (22/2) | compliant (48,002 B spilled) | unavail | unavail | unavail | unavail | unavail |
| `P2_C_hybrid_mcp` | `heldout-impl-idea-pluralization` | `C_hybrid_mcp` | `completed` | PASS (105+5+build) | 210.8 | 19.6 | 16 | 45 | 15 (11/4) | compliant (15991 B) | 181,351 | 585,600 | 13,546 | 8,848 | 780,497 |
| `P2_B_prod_mcp` | `heldout-impl-idea-pluralization` | `B_prod_mcp` | `completed` | PASS (105+5+build) | 188.2 | 19.9 | 10 | 39 | 16 (12/4) | zero_use_retained | 128,073 | 273,152 | 13,478 | 9,256 | 414,703 |
| `P2_A_native` | `heldout-impl-idea-pluralization` | `A_native` | `completed` | PASS (105+5+build) | 196.1 | 19.7 | 9 | 36 | 14 (10/4) | compliant | 108,854 | 252,160 | 13,809 | 9,892 | 374,823 |

## Key Pilot Takeaways (Not Statistically Significant; n = 6)

1. **P1 (`heldout-categories-contract-impact`, 300s ceiling):** All three arms timed out at 300.2s before emitting a final report (`grok-4.7-high` spent ~15–35s of reasoning per turn across 10–17 turns). However, exploration volume differed substantially: Native Arm A performed 79 tool calls (52 reads, 10 dupes), Production MCP Arm B performed 71 tool calls (41 reads, 6 dupes, 12,586 B compact inline payload), and Hybrid MCP Arm C performed 41 tool calls (24 reads, 2 dupes) — while Arm C's 48,002-byte hybrid payload exceeded Cursor CLI's 40,000-byte inline threshold and spilled to disk.
2. **P2 (`heldout-impl-idea-pluralization`, 420s ceiling):** All three arms passed 100% of independent verification (21 original test files / 105 tests + 5/5 hidden Serbian pluralization behavioral tests + production build + scope integrity). **Native Cursor (`A_native`) was the most token-efficient (`374,823` tokens, 9 model calls)**; Production MCP (`B_prod_mcp`) rationally declined `get_task_context` (`zero_use_retained`, `414,703` tokens, +10.6% skill/discovery overhead); Hybrid MCP (`C_hybrid_mcp`) invoked `experimental-hybrid` (15,991 B) and consumed **`780,497` tokens (+108.2% vs Native)** with no read reduction (15 vs 14 reads) and no correctness improvement.
3. **Pilot Expansion Decision (Gate E1):** PASS — All 6 pilot cells + 1 invalidated cell are preserved and accounted for, isolation audits show zero unauthorized live-repo/evaluator accesses (only user-level `~/.cursor/skills/*` harness reads and Arm C's own `agent-tools/` spill file), 29 of 36 sessions remain, and measured completed tokens are 1.57M out of the 15M target. Key open research question: on **completed** cross-file architecture/impact tasks (T1 extended ceiling, T4, T5, T6) and a simple negative control (T3), does MCP improve correctness or reduce tokens?
