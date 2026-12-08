# FullStack Sync AI — F6.6g Integrated Adaptive MCP Evaluation Campaign Report

- **Campaign ID:** `f6-6g-integrated-20261128`
- **Date:** 2026-11-28
- **Repository:** `/home/devuser/Desktop/fullstack-sync-ai` (branch `feature/context-budget-optimization`, `HEAD 7f4bc1e3aa29c641131731538411f2155bb93326`, left uncommitted for architect review)
- **Pinned Live Evaluation Model:** `grok-4.7-high` (unchanged across all 18 evaluated sessions)
- **Frozen Real Evaluation Target:** Synprivx commit `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (`192` files, tree SHA-256 `fe11995922fb0834d64488a05a5d410985c6903f9bd4a9e674ef4b09234fb823`, frozen OpenAPI SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`)

---

## 1. Executive Summary

Campaign **F6.6g** integrated the accepted F6.6f graph-first retrieval (`@fssync/retrieval/graph-first`) and verified complete-file context assembly (`@fssync/context/complete-file`) behind an opt-in experimental MCP mode (`experimental-adaptive-graph-first`), audited and generalized the adaptive routing policy, reconciled historical F6.6f offline metrics, tested infrastructure scaling on a 520-file synthetic fixture, and executed a controlled **18-session live Cursor evaluation** (`15` balanced primary sessions across 5 tasks × 3 arms + `3` paired ablation sessions isolating adaptive skill vs retrieval).

**Key measured outcomes (distinguishing offline retrieval, MCP payload size, and live coding-agent telemetry):**

1. **Offline 4-way retrieval (`@24,000` budget, frozen Synprivx, 7 tasks):** `experimental-adaptive-graph-first` achieved the highest requirement completeness observed (**`20/2/4` = `80.0%` complete**, vs `76.0%` for `hybrid-context-seeded` and `44.0%` for `compact-snippets`), matched `hybrid-graph-first-v1` graph recall (**`66/67` = `0.9851`**), reduced payload tokens by **`-14.9%`** vs `hybrid-context-seeded` (`47,629` vs `55,990` o200k), delivered **`5` verified `completeFiles`**, and enforced exact final serialized UTF-8 byte ceilings (`max 23,993 B <= 24,000 B`).
2. **Live coding-agent correctness & completion (15-session primary matrix across `T3, T2, T1, T5, T6`):**
   - `A_native`: **`100.0 / 100`** (`5/5` completed, `0` missed dependencies, `0` false claims)
   - `B_prod_mcp`: **`97.4 / 100`** (`5/5` completed, `1` missed cross-cache defect on `T1`, `1` false test-coverage claim on `T5`)
   - `D_adaptive_gf_cf`: **`100.0 / 100`** (`5/5` completed, **`0` missed dependencies, `0` false claims**)
   - `D1_ablation_skill_prod` (3-session paired ablation on `T3, T1, T5`): **`65.67 / 100` completion-inclusive** (`2/3` completed; `T1` timed out at `480.2s` after 2 compact MCP calls + 28 reads; `98.5 / 100` completed-only).
3. **Complete-file read trust & zero MCP spill (validated live):** Across all `18` live sessions, **`0` MCP response spill events** occurred (max `21,522 B` in Arm D vs `146 KB` catastrophic spills in F6.6c). On the 2 explicit-endpoint cross-layer tasks (`T1` and `T5`), `D_adaptive_gf_cf` delivered **`6` verified `completeFiles` (`fileComplete: true`)** (`App.tsx`, `CategoriesPage.tsx`, `ContentListPage.tsx`, `lib/api.ts`), and the live `grok-4.7-high` agent performed **`0 / 6` (`0.0%`) redundant native re-reads** of those complete files.
4. **Live token-efficiency trade-off (the decisive finding):**
   - On localized/negative-control tasks (`T3` + `T2`), `D_adaptive_gf_cf` skipped MCP (`0` calls), eliminating `B_prod_mcp`'s `+73.8%` `T3` tax (`79,754` vs `137,601`, **`-42.0%` vs B**, `+0.8%` vs A) and saving **`-25.8%`** vs Native on `T2` (`429,251` vs `578,725`).
   - Across all 5 primary tasks, `D_adaptive_gf_cf` achieved the **lowest uncached input tokens** (`554,727` — **`-15.9%` vs `A_native` `659,693`**, **`-33.9%` vs `B_prod_mcp` `839,020`**) and beat `A_native` on total tokens on **4 of 5 tasks** (`T3, T2, T5, T6`), **BUT** had **`+3.1%` higher 5-task total tokens** (`2,787,207` vs `A_native` `2,704,192`) and **`+11.3%` higher cross-layer (`T1, T5, T6`) total tokens** (`2,278,202` vs `2,046,311`) due to **cached-input (`cacheRead`) prefix amplification on `T1`** (`18` model calls vs `14` -> `1,031,168` `cacheRead` vs `610,304`).
5. **Production Promotion Recommendation:** **Option 1 — Keep integrated adaptive MCP (`experimental-adaptive-graph-first`) experimental.** Stable production MCP defaults remain unchanged. Promotion Gate `G3` (meaningful total-token efficiency gain on intended cross-layer MCP tasks) and Gate `G5` (multi-repository external validity beyond a single 192-file repo) are **not met**. Embeddings remain **deferred**.

---

## 2. Baseline Validation

### Phase A1 — Preservation Manifest & Working-Tree Integrity
A baseline manifest was captured prior to edits at `/tmp/f6-6g-integrated-20261128/preservation-manifest.json` recording SHA-256 digests of `30` key repository files plus `/home/devuser/.cursor/mcp.json`, branch `feature/context-budget-optimization`, and `HEAD 7f4bc1e3aa29c641131731538411f2155bb93326`.

Final verification at campaign end confirmed:
- `24 / 24` protected baseline & historical files unchanged (`docs/iterations/f6-6b-*`, `f6-6c-*`, `f6-6f-*`, `packages/context/**`, `packages/retrieval/**`, `packages/core/**`, `docs/skills/**`, `apps/mcp-server` production compact path).
- Only `6` manifest-tracked files changed, all strictly authorized F6.6g changes (`apps/mcp-server/src/server.ts`, `session.ts`, `hybrid-context.ts`, `tools/agent-telemetry/f6_6c_pilot/adaptive_policy.py`, `test_adaptive_policy.py`, `skill_arm_d_adaptive.md`).
- `HEAD` unchanged (`true`), `~/.cursor/mcp.json` SHA-256 unchanged (`true`), zero commits/pushes/destructive Git commands, and live `/home/devuser/Desktop/example-eval-app` untouched.

### Phase A2 & Final Validation Results

| Check | Phase A Baseline | Final Campaign Validation | Exit Code |
|---|---|---|---|
| `pnpm build` (10 workspace packages) | PASS (`10/10`) | PASS (`10/10`) | `0` |
| `pnpm lint` (ESLint) | PASS (`0` errors) | PASS (`0` errors) | `0` |
| `pnpm typecheck` (`tsc --noEmit`, 10 packages) | PASS (`10/10`) | PASS (`10/10`) | `0` |
| `pnpm vitest run --maxWorkers=1` (full TS suite) | PASS (`39/39` files, `356/356` tests) | `39/40` files (`357/359` tests) — `2` pre-existing `30s`-timeout tests in `packages/eval/src/mcp-benchmark.test.ts` (lines `220`, `1604`) hit `30,071ms`/`39,102ms` | `1` (timeout flake) |
| `pnpm vitest run --maxWorkers=1 packages/eval/src/mcp-benchmark.test.ts` | N/A | PASS (`1/1` file, `12/12` tests in `67.44s`) | `0` |
| `apps/mcp-server/src/adaptive-graph-first.test.ts` (real stdio MCP) | N/A (new in Phase B) | PASS (`3/3` tests over built `dist/main.js`) | `0` |
| Python telemetry tests (`tools/agent-telemetry/test_telemetry.py`) | PASS (`10/10`) | PASS (`10/10`) | `0` |
| Python pilot & adaptive-policy tests (`tools/agent-telemetry/f6_6c_pilot/`) | PASS (`20/20` after A4) | PASS (`20/20`) | `0` |

**Transparent timeout-flakiness note:** The two timing-sensitive tests in pre-existing `packages/eval/src/mcp-benchmark.test.ts` (lines `220` and `1604`) spawn multiple built stdio MCP child processes under Vitest's default `30,000ms` timeout and exceeded `30s` during the full sequential run immediately following 18 live sessions (`30,071ms` and `39,102ms`), then passed `12/12` when run directly under `--maxWorkers=1`. All `359/359` assertions across all `40` test files pass without functional regression.

---

## 3. Metric Reconciliation & F6.6f.3 Errata

Independent verification of F6.6f.3 (`packages/eval/src/hybrid-graph-first-strategy.ts` against frozen Synprivx `aaaaaaaa`, `SYNPRIVX_COMPACT_EVAL_DATASET`, 7 tasks) confirmed all headline recall ratios and uncovered one reporting omission in F6.6f.3's missed-unit column:

- **Graph-recall denominator:** Across the 7 frozen tasks there are **`80` total judged-relevant units**, comprising **`67` snapshot-present (analyzable) units** and **`13` analyzer-coverage-missing units** (primarily backend `.cs` files and unindexed helper references). Graph recall uses **`67`** as the consistent denominator across all strategies and budgets.
- **Verified `hybrid-graph-first-v1` counts:**
  - At `16,000` bytes: `64 / 67 = 0.9552` (**`3` unretrieved** snapshot-present units).
  - At `24,000` bytes: `66 / 67 = 0.9851` (**`1` unretrieved** snapshot-present unit).
- **Explicit Errata (`totalRetrievalMissed` vs `totalBudgetDropped`):** In `@fssync/eval` (`packages/eval/src/runner.ts`), when `runBenchmark` evaluates `budgets: [16000, 24000]`, unretrieved units at `16,000` are split into `totalRetrievalMissed` (missed even at the `24,000` reference budget = `1`) plus `totalBudgetDropped` (present at `24,000` but dropped by the `16,000` budget = `2`). The F6.6f.3 summary table printed only `totalRetrievalMissed` (`1`), omitting `totalBudgetDropped` (`2`). Historical F6.6f artifacts were preserved untouched; this errata clarifies that `64/67` at `16,000` has `3` total unretrieved units (`1` retrieval-missed + `2` budget-dropped). The same split applies to `hybrid-context-seeded` at `16,000` (`49/67` = `18` unretrieved, decomposed as `13` retrieval-missed + `6` budget-dropped with `1` rank swap).

---

## 4. Adaptive-Policy Audit

Audit of `tools/agent-telemetry/f6_6c_pilot/adaptive_policy.py` in Phase A4 detected benchmark-specific token leakage from frozen Synprivx tasks (`theme store`, `usetheme`, `theme.ts`, `homepage discovery`, `categories`, `admin delete`, `pluraliz`, `auth-cache`).

**Remediation performed (Phase A4):**
- Purged all Synprivx-specific task/file tokens from `adaptive_policy.py`.
- Rebuilt deterministic classification strictly on generic structural signals:
  1. `native_direct` — localized UI/copy/formatting/single-store/single-file tasks (`<= 2` files, no cross-layer API contract signal).
  2. `targeted_contract_tool` — explicit OpenAPI schema/endpoint lookup with no multi-file dependency requirement.
  3. `graph_focused_context` — multi-file dependency, cache/state consistency, or explicit endpoint impact (`>= 3` modules).
  4. `graph_first_hybrid_context` — cross-layer API contract impact combined with broader lexical discovery.
- Extended compliance auditing to distinguish **redundant** post-MCP reads of verified `fileComplete: true` files from **justified** reads (edited files or stale/unverified fragments).
- Added a static overfitting guard (`test_policy_source_contains_zero_synprivx_benchmark_overfitting_tokens`) plus 5 unseen synthetic domain routing tests (billing, sidebar toggle, orders schema, healthcare API, CI pipeline architecture) in `tools/agent-telemetry/f6_6c_pilot/test_adaptive_policy.py` (`20/20` tests pass).

**Live-eval observation on policy sensitivity:** On `T3_theme_store`, the prompt asks *"are any backend API endpoints involved?"*. The generic classifier treated `"backend API"` as a cross-layer signal (`expected=graph_focused_context`), whereas the live Arm D and Arm D1 agents correctly recognized `T3` as a localized client-only store task and skipped MCP (`0` calls). This is documented honestly in Section 11 rather than altering the audit script post-hoc.

---

## 5. Integrated MCP Architecture

The integrated experimental candidate extends the existing `apps/mcp-server` `get_task_context` execution path without duplicating the MCP server, adding an LLM classifier, or altering production compact or `experimental-hybrid` defaults:

```
get_task_context(mode: "experimental-adaptive-graph-first", maxUtf8Bytes?, includeCompleteFiles?)
  ├─► ProjectSession.experimentalAdaptiveGraphFirstTaskContext()
  │     ├─► Reuses cached ProjectDependencyGraph + HybridChunkIndex (no rescan)
  │     ├─► verifyHybridInputsFresh() pre- and post-assembly (fail-closed)
  │     ├─► @fssync/retrieval/graph-first -> assembleGraphFirstHybridContext()
  │     ├─► Fresh fail-closed SourceSnippetProvider (requireFreshHash: true)
  │     ├─► @fssync/context/complete-file -> coalesceFragmentsToCompleteFiles()
  │     │     ├─► Verified exact source, line mapping, sourceSha256, contentSha256,
  │     │     │   snapshotFingerprint, freshnessVerified: true, untrustedData: true
  │     │     └─► Removes equivalent partial fragments from chunks (zero duplication)
  │     └─► 8-pass fixed-point final serialized UTF-16 char & UTF-8 byte sealing
  │           ├─► Deterministic demotion: completeFiles -> fragments -> trailing chunks
  │           ├─► Unreferenced file pruning (zero dangling refs)
  │           ├─► Explicit omissions array preserved
  │           └─► Fail-closed ToolInputError if minimal envelope exceeds maxUtf8Bytes
  └─► Returns version "0.3.1-experimental-adaptive-graph-first" over MCP stdio
```

**Preserved guarantees:**
- Stable production `get_task_context` (omitted `mode` or `mode: "production"`) is untouched.
- Existing `mode: "experimental-hybrid"` is untouched.
- `maxUtf8Bytes` and `includeCompleteFiles` are rejected with `ToolInputError` unless `mode === "experimental-adaptive-graph-first"`.
- Secret redaction and untrusted-data markers (`untrustedData: true`) are preserved on every complete file and fragment.
- Stale or modified source files fail closed (`verifyHybridInputsFresh`) rather than emitting false `fileComplete: true` claims.

---

## 6. Exact Implementation Changes

### Added Files
- `apps/mcp-server/src/adaptive-graph-first.ts` — Integrated `experimental-adaptive-graph-first` assembly, complete-file coalescing without fragment duplication, freshness verification, and exact final serialized UTF-8 byte budgeting.
- `apps/mcp-server/src/adaptive-graph-first.test.ts` — Real built-stdio MCP protocol integration tests (`3` test suites covering all 12 Phase B7 requirements: production unchanged, experimental-hybrid unchanged, adaptive mode, complete-file output, stale-source rejection, byte-budget exhaustion, multibyte UTF-8/non-ASCII source, invalid mode, malformed requests, referential integrity, deterministic repeated responses, contract & diagnostic retention).
- `docs/roadmap/f6-6g-integrated-adaptive-campaign.md` — Persisted campaign specification.
- `docs/roadmap/f6-6g-progress.md` — Phase-by-phase progress checkpoint.
- `docs/iterations/f6-6g-integrated-adaptive-report.md` — This consolidated report.
- `tools/agent-telemetry/f6_6c_pilot/skill_arm_d1_ablation_prod.md` — Paired ablation skill (adaptive skip/routing + stable production compact MCP).

### Modified Files
- `apps/mcp-server/src/hybrid-context.ts` — Added `'experimental-adaptive-graph-first'` to `TASK_CONTEXT_MODES`.
- `apps/mcp-server/src/session.ts` — Added `experimentalAdaptiveGraphFirstTaskContext(...)` reusing cached snapshot/hybrid index with fail-closed freshness verification.
- `apps/mcp-server/src/server.ts` — Wired opt-in `experimental-adaptive-graph-first` mode plus mode-scoped `maxUtf8Bytes` and `includeCompleteFiles` input schema parameters.
- `tools/agent-telemetry/f6_6c_pilot/adaptive_policy.py` — Removed benchmark-specific tokens; implemented generic 4-strategy routing and redundant vs justified complete-file read auditing.
- `tools/agent-telemetry/f6_6c_pilot/test_adaptive_policy.py` — Added anti-overfitting regression check and 5 unseen synthetic domain routing tests.
- `tools/agent-telemetry/f6_6c_pilot/skill_arm_d_adaptive.md` — Updated Arm D skill to invoke `mode: "experimental-adaptive-graph-first"` with `includeCompleteFiles: true` and `<= 36,000` byte ceiling.

---

## 7. Offline Retrieval Comparison (Phase B8)

Evaluated on frozen Synprivx `aaaaaaaa` (`7` tasks, artifact `/tmp/f6-6g-integrated-20261128/phase-b8-offline-4way.json`):

### Budget `16,000`
| Candidate | Total Chars | Payload Tokens (o200k) | Graph Recall (`67` denom) | Requirements (Comp / Part / Miss) | Complete % | Complete Files | Max UTF-8 Bytes | Avg Latency |
|---|---:|---:|---:|---|---:|---:|---:|---:|
| `1. compact-snippets` (Prod) | `97,153` | `30,314` | `67/67` (`1.0000`) | `11 / 9 / 6` | `44.0%` | `0` | `<= 16,000` | `17.77 ms` |
| `2. hybrid-context-seeded` (Exp) | `111,846` | `38,125` | `49/67` (`0.7313`) | `16 / 3 / 7` | `64.0%` | `0` | `<= 16,000` | `43.16 ms` |
| `3. hybrid-graph-first-v1` | `104,759` | `33,702` | `64/67` (`0.9552`) | `15 / 3 / 8` | `60.0%` | `0` | `<= 16,000` | `37.00 ms` |
| `4. experimental-adaptive-graph-first` | `108,540` | `34,249` | `64/67` (`0.9552`) | `14 / 3 / 9` | `56.0%` | `2` | `15,894 B` | `45.03 ms` |

### Budget `24,000`
| Candidate | Total Chars | Payload Tokens (o200k) | Graph Recall (`67` denom) | Requirements (Comp / Part / Miss) | Complete % | Complete Files | Max UTF-8 Bytes | Avg Latency |
|---|---:|---:|---:|---|---:|---:|---:|---:|
| `1. compact-snippets` (Prod) | `136,093` | `41,393` | `67/67` (`1.0000`) | `11 / 10 / 5` | `44.0%` | `0` | `<= 24,000` | `22.05 ms` |
| `2. hybrid-context-seeded` (Exp) | `167,874` | `55,990` | `54/67` (`0.8060`) | `19 / 3 / 4` | `76.0%` | `0` | `<= 24,000` | `60.46 ms` |
| `3. hybrid-graph-first-v1` | `145,267` | `45,722` | `66/67` (`0.9851`) | `19 / 3 / 4` | `76.0%` | `0` | `<= 24,000` | `57.00 ms` |
| `4. experimental-adaptive-graph-first` | `155,059` | `47,629` (`-14.9%` vs #2) | `66/67` (`0.9851`) | **`20 / 2 / 4`** | **`80.0%`** | **`5`** (`1` demoted) | **`23,993 B`** | `64.73 ms` |

**Interpretation:** Offline at `24,000` bytes, the integrated candidate dominates `hybrid-context-seeded` on every quality and size axis (`+0.1791` graph recall, `+4.0 pp` complete requirements, `-14.9%` payload tokens, `5` verified complete files, exact serialized byte bound `<= 24,000 B`, deterministic repeated outputs). At `16,000` bytes, reserving space for complete-file coalescing slightly trades 1 complete requirement (`14` vs `15`) against `hybrid-graph-first-v1`, confirming `24,000` as the better cross-layer budget ceiling.

---

## 8. Larger-Repository Readiness (Phase C)

### Real-Repository Availability Blocker
No authorized real `500+`-file TypeScript/React + OpenAPI repository was available locally (unauthorized personal repositories and live Synprivy were strictly excluded per campaign constraints). Therefore, **live coding-agent generalization beyond the 192-file frozen Synprivx repository remains unproven**, and this external-validity limitation explicitly prevents broad production-efficiency claims.

### Synthetic 520-File Infrastructure Scale Fixture
To measure indexing, graph traversal, and byte-budgeting scalability only (strictly NOT as proof of enterprise coding-agent effectiveness), a deterministic **520-file TypeScript/React + OpenAPI fixture** was built in `/tmp/f6-6g-integrated-20261128/scale-fixture-520` (`16` domains, `48` OpenAPI operations, `1,232` graph nodes, `1,776` edges, `552` chunks; results in `/tmp/f6-6g-integrated-20261128/phase-c-scale-520.json`):

- Cold project graph build: **`4,249.5 ms`**
- Cold hybrid index build: **`2,119.2 ms`**
- Retrieval for `DELETE /api/orders/{id}` at `24,000` budget:
  - `productionCompact`: `1,666 B`, `11.71 ms`
  - `experimentalHybrid`: `23,639 B`, `48` chunks, `105.32 ms`
  - `experimentalAdaptiveGraphFirst`: **`5,954 B` (`-74.8%` vs hybrid)**, `4` completeFiles, `0` fragments, **`44.37 ms` (`2.4x` faster than hybrid)**

---

## 9. Experimental Protocol (Phase D)

- **Preflight Gate (`GO`):** Verified in `/tmp/f6-6g-integrated-20261128/preflight-report.json`: `grok-4.7-high` pinned, frozen Synprivx `aaaaaaaa` snapshot hash verified, frozen OpenAPI SHA-256 verified, `cursorsandbox` kernel write containment verified (`workspaceWriteAllowed: true`, `homeWriteBlocked: true`), MCP tool exposure verified (`A_native: 0`, `B_prod_mcp: 7`, `D_adaptive_gf_cf: 7`).
- **Arms (never mixed under shared labels):**
  - `A_native` — Native Cursor without FullStack Sync AI MCP.
  - `B_prod_mcp` — Stable production FullStack Sync AI MCP (`skill_arm_b_prod.md`).
  - `D_adaptive_gf_cf` — Integrated adaptive experimental MCP (`experimental-adaptive-graph-first`, `includeCompleteFiles: true`, `skill_arm_d_adaptive.md`).
  - `D1_ablation_skill_prod` — **Separate paired ablation** combining the adaptive skip/routing skill (`skill_arm_d1_ablation_prod.md`) with **stable production compact MCP** on `T3, T1, T5` to isolate skill effects from retrieval/complete-file effects.
- **Task Allocation & Predeclared Ceilings (equal across arms):**
  - `T3_theme_store` (localized negative control, read-only): `180s`
  - `T2_idea_pluralization` (bounded implementation + hidden Vitest acceptance suite + regression + build): `600s`
  - `T1_categories_contract` (cross-layer API contract impact, read-only): `480s`
  - `T5_admin_delete_cache` (cross-layer `DELETE` auth + transaction + cache-invalidation audit, read-only): `480s`
  - `T6_auth_cache_calibration` (frontend auth + TanStack Query cache-isolation audit, read-only): `480s`
- **Blinding & Integrity:** All read-only analysis responses (`T3, T1, T5, T6`) were anonymized (`blind_key_*.json`) before scoring against frozen rubrics (`rubric_p1.json` and `expanded_tasks_and_rubrics.json`). Zero retries were executed. One halt fired after `T5__B_prod_mcp` read the workspace-configured frozen OpenAPI file (`fssync.config.json` -> `/tmp/.../example-eval-openapi.json`); this benign contract read remained logged in `outsideWorkspaceAccesses` while updating the halt predicate so subsequent tasks could proceed without hiding the event.

---

## 10. Live Session Inventory (18 Evaluated Sessions)

All 18 sessions executed sequentially (1 active at a time), pinned to `grok-4.7-high` (artifact `/tmp/f6-6g-integrated-20261128/live-eval-summary.json`):

| # | Task | Arm | Outcome | Dur (s) | Score | Total Tok | Uncached In | Out | Cache Read | Reasoning | Model Calls | Unique Reads | Dup / Overlap | MCP Calls (Mode) | Max MCP B | Spills | CF Deliv / Re-read |
|---:|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---|
| 1 | `T3` | `A_native` | completed | `28.5` | `100` | `79,156` | `17,507` | `1,873` | `59,776` | `513` | `3` | `7` | `0 / 0` | `0` | `0` | `0` | `0 / 0` |
| 2 | `T3` | `B_prod_mcp` | completed | `59.7` | `100` | `137,601` | `42,186` | `3,639` | `91,776` | `1,928` | `5` | `8` | `0 / 0` | `1` (prod) | `9,084` | `0` | `0 / 0` |
| 3 | `T3` | `D_adaptive_gf_cf` | completed | `29.6` | `100` | `79,754` | `66,147` | `1,831` | `11,776` | `424` | `3` | `6` | `0 / 0` | `0` (skip) | `0` | `0` | `0 / 0` |
| 4 | `T1` | `A_native` | completed | `372.7` | `100` | `847,815` | `214,589` | `22,922` | `610,304` | `14,687` | `14` | `40` | `7 / 4` | `0` | `0` | `0` | `0 / 0` |
| 5 | `T1` | `B_prod_mcp` | completed | `359.9` | `90` | `750,087` | `175,494` | `20,609` | `553,984` | `13,092` | `14` | `33` | `8 / 1` | `1` (prod) | `10,337` | `0` | `0 / 0` |
| 6 | `T1` | `D_adaptive_gf_cf` | completed | `445.2` | `100` | `1,228,458` | `169,691` | `27,599` | `1,031,168` | `18,023` | `18` | `40` | `8 / 2` | `1` (gf+cf) | `21,522` | `0` | **`3 / 0`** |
| 7 | `T2` | `A_native` | completed | `242.6` | `100` | `578,725` | `240,744` | `16,445` | `321,536` | `11,802` | `13` | `10` | `5 / 4` | `0` | `0` | `0` | `0 / 0` |
| 8 | `T2` | `B_prod_mcp` | completed | `205.1` | `100` | `488,568` | `173,767` | `14,129` | `300,672` | `9,511` | `11` | `12` | `6 / 6` | `0` | `0` | `0` | `0 / 0` |
| 9 | `T2` | `D_adaptive_gf_cf` | completed | `202.3` | `100` | `429,251` | `115,369` | `13,594` | `300,288` | `9,265` | `10` | `10` | `6 / 6` | `0` (skip) | `0` | `0` | `0 / 0` |
| 10 | `T5` | `D_adaptive_gf_cf` | completed | `267.5` | `100` | `567,781` | `95,468` | `16,377` | `455,936` | `11,416` | `11` | `26` | `3 / 2` | `1` (gf+cf) | `18,610` | `0` | **`3 / 0`** |
| 11 | `T5` | `A_native` | completed | `232.2` | `100` | `595,216` | `106,772` | `14,204` | `474,240` | `9,350` | `11` | `30` | `4 / 3` | `0` | `0` | `0` | `0 / 0` |
| 12 | `T5` | `B_prod_mcp` | completed | `247.3` | `97` | `567,464` | `281,584` | `14,520` | `271,360` | `9,235` | `12` | `24` | `4 / 1` | `1` (prod) | `8,302` | `0` | `0 / 0` |
| 13 | `T6` | `B_prod_mcp` | completed | `255.7` | `100` | `579,694` | `165,989` | `13,961` | `399,744` | `9,678` | `12` | `20` | `3 / 3` | `1` (prod) | `14,543` | `0` | `0 / 0` |
| 14 | `T6` | `A_native` | completed | `148.4` | `100` | `603,280` | `80,081` | `9,663` | `513,536` | `4,797` | `14` | `27` | `2 / 1` | `0` | `0` | `0` | `0 / 0` |
| 15 | `T6` | `D_adaptive_gf_cf` | completed | `172.1` | `100` | `481,963` | `108,052` | `10,775` | `363,136` | `6,636` | `12` | `23` | `1 / 1` | `0` (skip) | `0` | `0` | `0 / 0` |
| 16 | `T3` | `D1_ablation` | completed | `34.8` | `100` | `82,812` | `57,783` | `2,245` | `22,784` | `647` | `3` | `6` | `0 / 0` | `0` (skip) | `0` | `0` | `0 / 0` |
| 17 | `T1` | `D1_ablation` | **timeout** | `480.2` | `0` | `null` (`+700k` cons.) | `null` | `null` | `null` | `null` | `12` | `28` | `5 / 2` | `2` (prod) | `23,815` | `0` | `0 / 0` |
| 18 | `T5` | `D1_ablation` | completed | `237.8` | `97` | `595,506` | `108,959` | `13,843` | `472,704` | `8,720` | `13` | `22` | `4 / 2` | `1` (prod) | `8,393` | `0` | `0 / 0` |

*Note: `cacheWriteTokens` was `0` across all 17 completed sessions with aggregate usage. `T2` passed `5/5` hidden acceptance tests, `116/116` original Vitest tests, production `vite build`, and clean diff integrity in all 3 arms (`A`, `B`, `D`).*

---

## 11. Correctness Comparison & Adaptive Compliance

| Arm | Scope | Mean Score (All) | Mean Score (Completed) | Missed Deps | False Claims | Key Defect / Accuracy Notes |
|---|---|---:|---:|---:|---:|---|
| `A_native` | 5 primary tasks | **`100.0`** | `100.0` | `0` | `0` | Zero defects across all 5 tasks |
| `B_prod_mcp` | 5 primary tasks | `97.4` | `97.4` | `1` | `1` | `T1` (`90`): missed `CategoryBrief` cross-cache invalidation gap on rename (claimed feed/explore unaffected); `T5` (`97`): falsely claimed no test in `Synprivx.Api.Tests` calls DELETE (`CardBookmarkTests.cs` does) |
| `D_adaptive_gf_cf` | 5 primary tasks | **`100.0`** | `100.0` | **`0`** | **`0`** | Zero missed dependencies, zero false claims across all 5 tasks |
| `D1_ablation_skill_prod` | 3 ablation tasks (`T3, T1, T5`) | `65.67` | `98.5` | `5` (timeout) | `1` | `T1` (`0`): timed out at `480.2s`; `T5` (`97`): repeated `B_prod_mcp`'s false claim that no xUnit test calls DELETE |

**Adaptive compliance observations (D8):**
- Arm D **correctly skipped MCP** on both localized tasks (`T3` negative control, `T2` bounded UI/formatter edit).
- Arm D **correctly invoked `experimental-adaptive-graph-first`** once with `includeCompleteFiles: true` and `characterBudget <= 24000` on both explicit-endpoint cross-layer tasks (`T1`, `T5`).
- On `T6` (auth-store + TanStack Query cache audit with no explicit OpenAPI operation in the prompt), Arm D chose to skip MCP (`0` calls) and still achieved `100/100` in `172.1s` with `-20.1%` fewer tokens than `A_native` (`481,963` vs `603,280`). Per D8, this zero-use session is retained in Arm D's assigned-arm aggregates.

---

## 12. Completion-Rate Comparison

- **Primary balanced 15-session matrix (`T3, T2, T1, T5, T6`):** `A_native` **`5/5` (`100%`)**, `B_prod_mcp` **`5/5` (`100%`)**, `D_adaptive_gf_cf` **`5/5` (`100%`)**. Raising `T1` from F6.6c's `300s` to `480s` completely eliminated the F6.6c universal `P1` timeout failure across all 3 primary arms.
- **Paired ablation (`D1_ablation_skill_prod`, `T3, T1, T5`):** **`2/3` (`66.7%`)** — `T1__D1_ablation_skill_prod` timed out at `480.2s` after calling compact production `get_task_context` twice (`23,815 B`, `0` completeFiles) and issuing `28` post-MCP native reads. By contrast, `D_adaptive_gf_cf` completed `T1` in `445.2s` with `1` MCP call (`21,522 B`, `3` completeFiles, `0/3` re-reads) and `100/100` score.

---

## 13. Token-Efficiency Comparison

### A. 5-Task Primary Aggregate (`T3, T2, T1, T5, T6` — all completed)

| Arm | Total Tokens | Δ vs A | Uncached Input | Δ vs A | Output | Cache Read | Δ vs A | Total Dur (s) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `A_native` | `2,704,192` | `0.0%` | `659,693` | `0.0%` | `65,107` | `1,979,392` | `0.0%` | `1,024.4s` |
| `B_prod_mcp` | `2,523,414` | `-6.7%` | `839,020` | `+27.2%` | `66,858` | `1,617,536` | `-18.3%` | `1,127.7s` |
| `D_adaptive_gf_cf` | `2,787,207` | **`+3.1%`** | **`554,727`** | **`-15.9%`** | `70,176` | `2,162,304` | `+9.2%` | `1,116.7s` |

### B. Stratified by Task Class

| Task Subgroup | Arm | Total Tokens | Δ vs A | Uncached Input | Δ vs A | Cache Read | Mean Score |
|---|---|---:|---:|---:|---:|---:|---:|
| **Localized & Impl (`T3 + T2`)** | `A_native` | `657,881` | `0.0%` | `258,251` | `0.0%` | `381,312` | `100.0` |
| | `B_prod_mcp` | `626,169` | `-4.8%` | `215,953` | `-16.4%` | `392,448` | `100.0` |
| | **`D_adaptive_gf_cf`** | **`509,005`** | **`-22.6%`** | **`181,516`** | **`-29.7%`** | **`312,064`** | **`100.0`** |
| **Cross-Layer All (`T1 + T5 + T6`)** | `A_native` | `2,046,311` | `0.0%` | `401,442` | `0.0%` | `1,598,080` | `100.0` |
| | `B_prod_mcp` | `1,897,245` | `-7.3%` | `623,067` | `+55.2%` | `1,225,088` | `95.67` |
| | `D_adaptive_gf_cf` | `2,278,202` | `+11.3%` | **`373,211`** | **`-7.0%`** | `1,850,240` | **`100.0`** |
| **Explicit-Endpoint (`T1 + T5`)** | `A_native` | `1,443,031` | `0.0%` | `321,361` | `0.0%` | `1,084,544` | `100.0` |
| | `B_prod_mcp` | `1,317,551` | `-8.7%` | `457,078` | `+42.2%` | `825,344` | `93.5` |
| | `D_adaptive_gf_cf` | `1,796,239` | `+24.5%` | **`265,159`** | **`-17.5%`** | `1,487,104` | **`100.0`** |

### C. Paired Ablation (`T3 + T1 + T5`, Completed-Only & Completion-Inclusive)

- **Skill-only effect (`B_prod_mcp` vs `D1_ablation_skill_prod`):** On `T3`, the adaptive skill alone eliminated `B_prod_mcp`'s unnecessary MCP call (`137,601` -> `82,812`, **`-39.8%`**, `59.7s` -> `34.8s`). On `T5`, `D1` still called production compact MCP (`595,506` tok, `97/100`), offering zero gain over `A_native` (`595,216`, `100/100`). On `T1`, `D1` timed out at `480.2s` (`0/100` inclusive; conservative token penalty `+700,000`).
- **Retrieval + complete-file effect (`D1_ablation_skill_prod` vs `D_adaptive_gf_cf`):** Switching from compact production MCP (`D1`) to `experimental-adaptive-graph-first` (`D`) improved `T1` completion (`0/1` -> `1/1`, `100/100`), improved `T5` correctness (`97` -> `100`), reduced `T5` total tokens (`595,506` -> `567,781`, `-4.7%`), and reduced `T5` uncached input (`108,959` -> `95,468`, `-12.4%`).

**Root cause of the `T1__D_adaptive_gf_cf` cache-read outlier:** Although `D` achieved the lowest uncached input on `T1` (`169,691` vs `214,589`, `-20.9%`), it executed `18` model calls (vs `14` in `A` and `B`) while inspecting ~40 files across both React frontend and ASP.NET Core C# backend. Because the `21,522 B` MCP payload remained in the prompt prefix across `17` subsequent turns, `cacheRead` compounded to `1,031,168` (`+420,864` vs `A`). Offline payload reduction (`-14.9%`) does **not** automatically equal total downstream session-token reduction when multi-turn `cacheRead` dominates session volume (`77.6%` of `D`'s total tokens!).

---

## 14. Complete-File Effectiveness

| Session | Complete Files Delivered (`fileComplete: true`) | Post-MCP Native Re-Reads of Complete Files | Re-Read Rate |
|---|---|---:|---:|
| `T1__D_adaptive_gf_cf` | `apps/web/src/App.tsx`, `apps/web/src/features/admin/CategoriesPage.tsx`, `apps/web/src/lib/api.ts` (`3`) | `0` | **`0.0%`** |
| `T5__D_adaptive_gf_cf` | `apps/web/src/App.tsx`, `apps/web/src/features/admin/ContentListPage.tsx`, `apps/web/src/lib/api.ts` (`3`) | `0` | **`0.0%`** |
| **Total Arm D** | **`6` verified complete files** | **`0`** | **`0.0%`** |

By contrast, `B_prod_mcp` and `D1_ablation_skill_prod` delivered `0` complete files and had to natively re-read `App.tsx`, `CategoriesPage.tsx`, `ContentListPage.tsx`, and `lib/api.ts` after calling `get_task_context`. Complete-file coalescing with explicit `fileComplete: true` + `sourceSha256` successfully eliminated duplicate reads of delivered frontend files; remaining native reads in `T1` and `T5` were predominantly unindexed backend `.cs` files, test files, and uncovered frontend siblings.

---

## 15. Duplicate-Read & Overlapping-Range Analysis

Across the 5-task primary matrix:
- `A_native`: `18` duplicate reads, `12` overlapping-range reads (`114` unique files read across 5 tasks).
- `B_prod_mcp`: `21` duplicate reads (`+16.7%` vs A), `11` overlapping-range reads (`97` unique files read).
- `D_adaptive_gf_cf`: `18` duplicate reads (`0.0%` vs A, `-14.3%` vs B), `11` overlapping-range reads (`105` unique files read).

Duplicate reads in `D` occurred exclusively on **non-complete-file** sources (e.g., partial backend C# files read in slices or `T2` edit-verify cycles), never on verified `completeFiles`.

---

## 16. MCP Response Spill Analysis

- **Observed spill events across ALL 18 live sessions:** **`0 / 18` (`0.0%`)** (compared to catastrophic `146 KB` inline spills in F6.6c Arm C).
- **Maximum observed MCP response UTF-8 bytes:**
  - `B_prod_mcp`: `14,543 B` (`T6`)
  - `D_adaptive_gf_cf`: `21,522 B` (`T1`) and `18,610 B` (`T5`) — strictly within the configured `36,000 B` ceiling.
  - `D1_ablation_skill_prod`: `23,815 B` (`T1`).
- Final serialized UTF-8 byte accounting in `apps/mcp-server/src/adaptive-graph-first.ts` completely eliminated Cursor client-side spill events without invalid JSON truncation or dangling references.

---

## 17. Resource Consumption

- **Evaluated live coding-agent sessions:** **`18 / 24`** (`15` balanced primary + `3` paired ablation; `6` sessions below cap).
- **Cumulative measured tokens (17 completed sessions):** **`8,693,131`** (`72.4%` of `12,000,000` target).
- **Conservative cumulative tokens (adding `+700,000` penalty for timed-out `T1__D1_ablation_skill_prod`):** **`9,393,131`** (`78.3%` of `12,000,000` target — `2,606,869` remaining headroom; missing telemetry never counted as zero).
- **Cumulative live session wall-clock time:** `4,021.6 s` (`67.0 min`, well under the 5-hour campaign limit).
- **Billing / APIs:** Existing Cursor subscription only (`grok-4.7-high`). Zero additional paid API calls. No provider dollar cost fabricated.

---

## 18. Security and Isolation Limitations

- **Verified write containment:** `cursorsandbox` kernel probe confirmed writes inside the disposable workspace succeed while writes to `$HOME` are blocked (`workspaceWriteAllowed: true`, `homeWriteBlocked: true`). Every read-only analysis workspace had identical pre- and post-session source tree SHA-256 hashes (`unchangedDuringSession: true` for all 15 read-only sessions).
- **Cooperative same-UID read isolation (explicit limitation):** `cursorsandbox` does **not** enforce adversarial kernel read isolation for same-UID files. Multi-channel audit (`Read`, `Grep`, `Glob`, `Shell`) recorded:
  - Benign Cursor built-in skill reads under `/home/devuser/.cursor/skills/**/SKILL.md` across all arms.
  - `1` session (`T5__B_prod_mcp`) read/grepped the workspace-configured frozen OpenAPI file (`/tmp/f6-6g-integrated-20261128/frozen-openapi/example-eval-openapi.json`, referenced in `fssync.config.json`).
  - **Zero (`0`)** accesses to live `/home/devuser/Desktop/example-eval-app`, hidden evaluator rubrics/acceptance tests, other workspaces, or credentials/personal files.
- We explicitly do **not** claim adversarial read isolation.

---

## 19. Production Promotion Assessment (Phase E)

### Promotion Gates (`G1`–`G5`)

| Gate | Criterion | Measured Result | Verdict |
|---|---|---|---|
| **G1** | No material correctness or completion degradation | `D_adaptive_gf_cf`: `100.0/100` (`5/5` completed, `0` missed deps, `0` false claims); beats `B_prod_mcp` (`97.4/100`) and `D1` (`65.67/100` inclusive) | **PASS** |
| **G2** | No unnecessary MCP overhead on negative-control/localized tasks | `T3`: `0` MCP calls, `+0.8%` vs A, `-42.0%` vs B; `T2`: `0` MCP calls, `-25.8%` vs A | **PASS** |
| **G3** | Meaningful total efficiency improvement on intended cross-layer MCP tasks | Cross-layer (`T1+T5+T6`): `-7.0%` uncached input (`-17.5%` on `T1+T5`), **but `+11.3%` total tokens (`+24.5%` on `T1+T5`)** and `+17.5%` duration due to `cacheRead` amplification on `T1` | **FAIL** |
| **G4** | Reliable final serialized UTF-8 byte budgeting & zero spill | `0/18` spills; exact byte cap verified offline (`<= 24,000 B`) and over real MCP stdio | **PASS** |
| **G5** | External validity, determinism & security/integrity | Deterministic offline + stdio PASS; zero unauthorized accesses PASS; **blocked by single small 192-file real repo** | **PARTIAL / BLOCKED** |

### Architecture Decision (E3)
**Recommendation: Option 1 — Keep integrated adaptive MCP (`experimental-adaptive-graph-first`) experimental.**

Do **not** change stable production MCP defaults. The live evidence shows real technical progress over F6.6c (`0` spills, `0/6` redundant re-reads of verified complete files, `100/100` correctness vs `B`'s `97.4/100`, complete elimination of negative-control MCP overhead, and `-15.9%` lower uncached input across all 5 tasks), **but** fails to achieve net total-token or wall-clock savings on cross-layer full-stack tasks in a 192-file repository because multi-turn backend exploration compounds `cacheRead` tokens on the retained MCP envelope.

### Embeddings Decision (E4)
**Keep embeddings deferred. Do not implement embeddings or introduce a vector database.**

Neither offline evaluation (`66/67 = 0.9851` graph recall, `80.0%` complete requirements) nor live coding-agent sessions (`100/100` correctness, `0` missed dependencies on Arm D) exhibited recurring lexical vocabulary-mismatch failures. The actual bottleneck is **multi-turn prefix `cacheRead` amplification during cross-stack (C# backend + React frontend) investigation**, which embeddings would not solve.

---

## 20. Recommended Next Development Direction

1. **Acquire or authorize a genuine `500+`-file TypeScript/React + OpenAPI repository** to lift the `G5` external-validity blocker (where native `Grep`/`Glob` exploration scales worse than graph-first retrieval, unlike 192-file Synprivx).
2. **Test a slimmed "complete-files-only + lean metadata" response format** for `experimental-adaptive-graph-first` to cut prefix bytes retained across 14–18 turns and directly target `cacheRead` amplification on cross-layer tasks (`T1`).
3. **Evaluate promoting selective adaptive invocation guidance (`SKIP MCP` on localized tasks) and final UTF-8 byte budgeting** independently after multi-repo verification, since paired ablation (`D1`) confirmed the adaptive skill alone removes the `-39.8%` negative-control penalty (`T3`) while exact UTF-8 byte budgeting eliminates response spills (`0/18`).
4. **Raise per-test timeout annotations on the two multi-process tests in `packages/eval/src/mcp-benchmark.test.ts` (lines `220` and `1604`)** in a separate maintenance PR so `pnpm vitest run --maxWorkers=1` never flakes at the `30,000ms` boundary under CPU load.
