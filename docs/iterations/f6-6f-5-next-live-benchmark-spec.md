# F6.6f.5 — Pre-Registered Specification for Next Controlled Live Coding-Agent Benchmark (`F6.6g`)

- **Specification Version:** `1.0.0`
- **Campaign Origin:** `f6-6f-adaptive-context-20261128`
- **Status:** `PRE_REGISTERED_OFFLINE_SPEC_ONLY` (**Zero live coding-agent sessions executed in F6.6f**)
- **Prerequisite Before Live Execution:** Architect sign-off + fresh preflight verification (frozen source commit, frozen OpenAPI SHA-256, baseline tests/build, hidden evaluator self-tests, model availability, isolation check).

---

## 1. Research Objective & Primary Hypotheses

The `F6.6c` overnight 22-session campaign established that unconditional MCP usage with the F6.6b hybrid envelope caused:
1. **Payload Spill & Token Overhead:** Arm C hybrid payloads spilled past Cursor CLI's `40,000`-byte inline tool output threshold on `3/8` calls (`50.9 KB`–`62.6 KB`), contributing to `+45.6%` higher total tokens on completed sessions vs Arm A Native.
2. **Post-MCP Native Re-Reads:** Agents re-read `59.4%` (`19/32`, Arm B) and `51.5%` (`34/66`, Arm C) of files already surfaced by MCP because partial fragments lacked completeness guarantees.
3. **Unnecessary Tool Overhead on Localized Tasks:** Invoking MCP on single-file edits (`T2`) and trivial single-store controls (`T3`) added latency and tokens without improving correctness.
4. **Graph Recall Loss in F6.6b Hybrid:** `hybrid-context-seeded` missed `18/67` graph-present units at `16,000` chars (`0.7313` microSnapshotRecall) vs `compact-snippets` (`1.0000`).

`F6.6f.2`–`F6.6f.4` introduced three opt-in, isolated experimental components addressing each root cause:
- **Adaptive Skill & Selective Routing (`F6.6f.2`):** `docs/skills/experimental-adaptive-mcp/SKILL.md` + `tools/agent-telemetry/f6_6c_pilot/skill_arm_d_adaptive.md` + `adaptive_policy.py`.
- **Graph-First Hybrid Retrieval (`F6.6f.3`):** `@fssync/retrieval/graph-first` (`0.3.0-experimental-graph-first`), achieving `0.9851` microSnapshotRecall (`1` miss vs `13`), `19/25` (`76%`) analyzable complete requirements, `-18.3%` `o200k_base` payload tokens vs F6.6b hybrid at `24,000` bytes, and a hard `36,000`-byte UTF-8 spill-safe ceiling.
- **Optional Complete-File Context Coalescing (`F6.6f.4`):** `@fssync/context/complete-file` (`0.1.0-experimental-complete-file`), coalescing `47.1%` (`16/34`) of retrieved task files (`75.0%` of Synprivx's 48 frontend files eligible) into SHA-256 freshness-verified `fileComplete: true` blocks while staying `100%` under `36,000` bytes.

### Pre-Registered Hypotheses to Test Live in `F6.6g`
- **H1 (Spill Elimination):** Arm D achieves `0%` Cursor CLI inline spill events (`0` tool outputs `>= 40,000` UTF-8 bytes), down from `37.5%` (`3/8`) in F6.6c Arm C.
- **H2 (Post-MCP Native Re-Read Reduction):** Arm D reduces post-MCP native re-reads of `fileComplete: true` files to `<= 15%` (vs `51.5%`–`59.4%` baseline re-read rate in F6.6c Arms B/C).
- **H3 (Selective Gating Overhead Elimination):** On negative-control and localized tasks (`T2`, `T3`), Arm D matches Arm A Native within `<= +10%` total tokens and `<= +15%` wall-clock time (by skipping MCP when unnecessary).
- **H4 (Cross-Layer Correctness & Efficiency Parity/Gain):** On cross-layer OpenAPI + multi-file tasks (`T1`, `T4`, `T5`, `T6` and Tier-2 large-repo tasks), Arm D achieves `>=` Arm A Native correctness (zero fabricated endpoints/files, zero missed critical dependencies) while reducing or matching Arm A Native total tokens and reducing Arm C F6.6c total tokens by `>= 25%`.

---

## 2. Experimental Arms

| Arm ID | Name | MCP Tools Exposed | Retrieval Mode | Context Format | Skill Guidance | Purpose |
|---|---|---|---|---|---|---|
| `A_native` | Native Cursor Baseline | `0` | None | Native tools only | None | Unassisted control baseline |
| `B_prod_mcp` | Production Compact MCP | `7` (unchanged prod) | Production `compact` | Production snippets (`<= 24K`) | Production Synprivx skill | Regression anchor against current prod defaults |
| `D_adaptive_gf_cf` | **Candidate: Adaptive + Graph-First + Complete-File** | `7` (opt-in experimental flag) | `hybrid-graph-first` (`0.3.0-experimental-graph-first`) | `complete-file` coalescing (`0.1.0-experimental-complete-file`, `<= 24K` rec / `<= 36K` hard cap) | `skill_arm_d_adaptive.md` | Primary candidate for production promotion evaluation |
| `D1_ablation_skill` *(optional)* | Ablation: Adaptive Skill + Prod Compact | `7` | Production `compact` | Production snippets | `skill_arm_d_adaptive.md` | Isolates skill routing gain from retrieval/coalescing gain (run only if budget permits after core 3-arm matrix) |

**Strict Protocol Invariants:**
- Identical task prompts and identical frozen source/OpenAPI snapshots across all arms.
- Single pinned model across all sessions (`grok-4.7-high` or explicitly pre-approved replacement; never silently swapped mid-campaign).
- Fresh sessions only — no `--resume`, no retries, no cross-arm transcript visibility, no skill tuning during the run.
- Production MCP defaults MUST remain untouched throughout the benchmark; Arm D runs strictly via opt-in experimental server config.

---

## 3. Two-Tier Task Suite

### Tier 1 — Frozen Synprivx `aaaaaaaa` Continuity Suite (6 Tasks, 48 Frontend Files, 37 OpenAPI Operations)
Frozen OpenAPI SHA-256: `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` (`72,702` bytes, `37` operations, zero change-password drift).

| Task ID | Category | Expected Adaptive Routing (`F6.6f.2`) | Max Wall-Clock | Scoring Mode |
|---|---|---|---|---|
| `T1_categories_contract` | Cross-layer OpenAPI + UI mutation/cache impact | **INVOKE MCP** (`<= 24,000` B) | `300s` | Anonymized frozen P1 rubric (`rubric_p1.json`) |
| `T2_idea_pluralization` | Localized UI helper implementation (non-API) | **SKIP MCP** (native tools) | `420s` | Independent hidden `p2_acceptance.test.tsx` + regression tests + build + diff audit |
| `T3_theme_store` | Negative control (single small Zustand store) | **SKIP MCP** (native tools) | `300s` | Frozen T3 rubric verified against source |
| `T4_homepage_discovery` | Cross-file architecture & data-flow analysis | **INVOKE MCP** (`<= 24,000` B) | `300s` | Frozen T4 rubric verified against source |
| `T5_admin_delete_auth` | Cross-layer admin mutation + auth/cache impact | **INVOKE MCP** (`<= 24,000` B) | `300s` | Frozen T5 rubric verified against source |
| `T6_auth_cache_isolation` | Historical calibration (auth/cache/query keys) | **INVOKE MCP** (`<= 24,000` B) | `300s` | Frozen T6 rubric (labeled separately from held-out T1–T5) |

### Tier 2 — Scale Generalization Suite (Pre-Registered Requirement Before Full Production Claim)
Because Synprivx `aaaaaaaa` has only `48` frontend files (`75%` small files), native `Grep`/`Glob`/`Read` is unusually competitive on Tier 1. Before generalizing conclusions beyond small apps, `F6.6g` (or `F6.6h`) MUST evaluate **4–6 held-out tasks** on a **frozen `500+`-file React/TypeScript + OpenAPI 3.x codebase** (either a frozen open-source OSS target or a deterministic large synthetic-realistic benchmark repo) covering:
1. Cross-cutting OpenAPI response-schema breaking change impact (`>= 10` callsites across `>= 5` modules).
2. Multi-hop hook/store/component dependency refactor with independent hidden Vitest acceptance tests.
3. Unreferenced/dead endpoint vs active endpoint audit across `500+` files.
4. Negative-control localized CSS/copy fix (verifying adaptive gating stays off).

---

## 4. Execution Allocation, Counterbalancing & Budgets

- **Core Matrix (Tier 1, 3 Arms × 6 Tasks × 1 Balanced Repetition):** `18` sessions.
- **Optional Second Repetition (Tier 1) OR Tier-2 Scale Block:** up to `18` additional sessions.
- **Hard Session Cap:** `36` evaluated sessions total.
- **Concurrency:** `1` active evaluated agent at a time.
- **Wall-Clock Ceilings:** `300s` analysis tasks, `420s` implementation tasks, `6h` total campaign cap.
- **Token Budget:** `15,000,000` measured tokens (excluding missing/unreported values; missing usage triggers conservative session-count ceiling, never treated as zero).
- **Pre-Declared Balanced Ordering (Latin-shifted per task to mitigate time/cache drift):**
  - `T1`: `A -> B -> D`
  - `T2`: `D -> B -> A`
  - `T3`: `B -> D -> A`
  - `T4`: `A -> D -> B`
  - `T5`: `D -> A -> B`
  - `T6`: `B -> A -> D`

---

## 5. Required Telemetry & Audit Metrics

Every session MUST record raw `stream-json` events, hook traces, workspace diff, and independent scoring outputs, reporting **measured** vs **derived** fields separately:
1. **Correctness (Dominates Efficiency):** Rubric score (`C/P/M`), hidden acceptance test pass/fail, regression test pass/fail, production build pass/fail, missed dependencies, false claims, fabricated files/endpoints.
2. **Spill & Payload Telemetry (New in F6.6f):**
   - Exact MCP response UTF-8 bytes per call (`max`, `mean`, `total`).
   - Spill count (`utf8Bytes >= 40,000` OR Cursor CLI `agent-tools/*.txt` spill marker observed).
   - `fileComplete: true` block count vs `fragment` block count.
   - Freshness verification failures (`stale`, `missing-snapshot-hash`, `provider-rejected`).
3. **Post-MCP Native Re-Read Audit (New in F6.6f):**
   - Files surfaced via MCP vs files subsequently read via native `Read` (split into `fileComplete: true` re-reads vs `fragment` re-reads).
   - Explicit `fileComplete` trust compliance rate (`1 - completeFileReReads / completeFilesDelivered`).
4. **Adaptive Routing Compliance (New in F6.6f):**
   - Automated `audit_adaptive_compliance()` classification (`SKIP_MCP` vs `SELECTIVE_MCP`) vs actual MCP calls invoked.
   - Separate reporting for **assigned-arm** aggregates (keeping zero-use sessions!) and **actual-MCP-use** breakdowns.
5. **Resource Efficiency:** Total tokens (excluding reasoning), reasoning tokens separately, uncached input, cache read, cache write, model turns, tool calls, native file reads, duplicate reads, wall-clock duration, and independent scoring duration.

---

## 6. Isolation & Stopping Rules

- **Write Isolation:** Kernel/workspace containment verified with non-LLM preflight probes; live Synprivx, DevBridge, protected scanner files, and `~/.cursor/*` must remain untouched and hash-verified before and after the run.
- **Read Isolation:** Prefer a stronger read-isolated execution environment (container/userns/sandboxed home) if available without exporting credentials; if cooperative same-UID read isolation remains in effect, audit all `Shell`/`Grep`/`Glob`/`Read` paths and transparently document the limitation (never claim leak-proof isolation).
- **Mandatory Hard Stop Conditions:**
  1. Any Cursor usage/quota limit or authentication error.
  2. Any OpenAPI or source snapshot hash mismatch.
  3. Any unauthorized external read or write violation.
  4. Missing/corrupted usage telemetry across `>= 2` consecutive sessions.
  5. Reaching `15M` measured tokens, `36` sessions, or `6h` wall-clock cap.
  6. `>= 3` consecutive infrastructure/timeout failures unrelated to agent reasoning.

---

## 7. Pre-Registered Production Promotion Gates (Required Before Changing Production MCP Defaults)

`D_adaptive_graph_first_complete_file` may be promoted to production defaults **ONLY IF ALL FIVE GATES PASS** in the live `F6.6g` benchmark (with zero protocol/isolation violations):

| Gate | Metric | Required Threshold |
|---|---|---|
| **G1 — Correctness Non-Regression** | Mean correctness & implementation pass rate | `>= B_prod_mcp` AND `>= A_native` across all task categories; `0` regressions on hidden acceptance tests; `0` fabricated endpoints |
| **G2 — Zero Payload Spills** | MCP tool responses `>= 40,000` UTF-8 bytes | `0` spills across `100%` of live sessions (`<= 36,000` B hard cap verified) |
| **G3 — Re-Read Reduction** | Post-MCP native re-reads of `fileComplete: true` files | `<= 15%` re-read rate (vs `51.5%`–`59.4%` in F6.6c) AND `0` freshness integrity violations |
| **G4 — Token & Latency Discipline** | Total session tokens & wall-clock duration | Within `<= +10%` of `A_native` on negative-control/localized tasks (`T2`, `T3`); `>= 25%` token reduction vs F6.6c Arm C hybrid on cross-layer tasks |
| **G5 — Offline & Unit Regression Integrity** | `@fssync/eval` + full repo test suite | `>= 95%` microSnapshotRecall, `>= 75%` analyzable complete coverage at `24K`, `100%` repeat determinism, `0` failed repo tests |

If any gate fails, `D` remains strictly opt-in experimental and findings drive the next targeted iteration rather than prematurely altering production defaults.
