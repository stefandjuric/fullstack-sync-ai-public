# FullStack Sync AI — Autonomous Overnight Evaluation & Optimization Campaign Final Report

- **Campaign ID:** `f6-6c-overnight-20261128-0240z`
- **Repository:** `/home/devuser/Desktop/fullstack-sync-ai` (branch `feature/context-budget-optimization`, HEAD `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d`)
- **Campaign Window (UTC):** `2026-11-28T02:40:58Z` → `2026-11-28T04:45:00Z` (**~124 minutes / 2.07 hours** vs. 6.0-hour ceiling)
- **Supporting Artifacts:**
  - Pilot report (Phase C/D): `docs/iterations/f6-6c-overnight-20261128-0240z-pilot.{json,md}`
  - Expanded 18-cell report (Phase E): `docs/iterations/f6-6c-overnight-20261128-0240z-expanded.{json,md}`
  - Campaign evidence root (outside repo): `/tmp/f6-6c-overnight-20261128-0240z/` (`frozen-inputs/`, `workspaces/`, `evaluator/`, `telemetry/`, `transcripts/`, `checkpoints/`)

---

## 1. Executive Summary

- **Overall campaign status:** **COMPLETED (ALL 8 PHASES A–H EXECUTED; ZERO BLOCKED PHASES; ALL SAFETY, BUDGET, AND PRESERVATION GATES HONORED).**
- **Completed phases:**
  - **Phase A (`F6.6c.1a`):** Exact byte-for-byte frozen Z2.7 OpenAPI contract recovered directly from Synprivx commit `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (`72,702` bytes, `37` operations, SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` — exact historical parity).
  - **Phase B (`F6.6c.1b`):** Harness audited, multi-channel outside-workspace access auditing & P2 diff-integrity hardening added, isolation probed (`cursorsandbox` Landlock write containment + P1 `chmod a-w` + pre/post source SHA-256; cooperative same-UID read isolation transparently documented), preflight **GO (`0` blockers)**.
  - **Phase C & D (`F6.6c.2–3`):** Six-session controlled live pilot (`P1` @ 300s, `P2` @ 420s) executed on `grok-4.7-high` after C6 live telemetry calibration (fixed `--mode ask` MCP permission block via `--mode ask --force --sandbox enabled` and updated `stream_parser.py` for Cursor CLI `2026.11.22` live event schema).
  - **Phase E (`F6.6c.4`):** Expanded balanced 6-task × 3-arm study (`18` cells; `22` total campaign sessions including 3 pilot 300s P1 timeouts and 1 invalidated `--mode ask` remediation cell) completed and independently graded. Stopped cleanly after 1 complete balanced repetition (`12.85M` conservative token estimate vs. `15M` target).
  - **Phase F (`F6.6d`):** Quantitative forensic root-cause analysis over all 11 live MCP-calling sessions + F6.6b offline benchmark.
  - **Phase G (`F6.6e`):** One strictly isolated opt-in optimization prototype (`packages/eval/src/hybrid-pruned-experiment.ts` + 4 regression tests) evaluated deterministically offline on frozen `synprivx-f6-3d-v2` and replayed on all 6 live F6.6c hybrid payloads; **not promoted to production**.
  - **Phase H (`F6.7`):** Evidence-based embeddings decision assessment (analysis only; zero implementation).
- **Blocked phases:** None. (Minor validation caveat: 2 existing local-only tests in `packages/core` that read `/home/devuser/Desktop/example-eval-app` directly failed due to unrelated parallel Z3.6a development in live Synprivx; all `348/348` other Vitest tests, `25/25` Python unit tests, `pnpm build`, `pnpm lint`, and `pnpm typecheck` passed.)
- **Most important empirical findings:**
  1. **Correctness parity on completed sessions (no MCP correctness advantage observed on Synprivx):** Across all **17 completed coding-agent sessions**, engineering correctness was **97–100%** (`16/17` scored `100/100`, `1/17` scored `97/100`) with **zero fabricated files, zero fabricated endpoints, and zero false claims** across all three arms. All 3 arms passed P2/T2 implementation (`105/105` regression tests + `5/5` hidden behavioral tests + production build).
  2. **MCP is currently a net token overhead on 4 of 5 completed tasks, and experimental hybrid is significantly worse than production MCP:** Across the 5 tasks where all three arms completed (`T2–T6`, 15/15 cells), total tokens (excl. reasoning) were:
     - **`A_native`: `2,109,631` tokens** (`788.2s`, `45` model calls)
     - **`B_prod_mcp`: `2,328,675` tokens (`+10.4%`)** (`917.0s`, `52` model calls)
     - **`C_hybrid_mcp`: `3,005,357` tokens (`+42.5%`)** (`807.1s`, `63` model calls)
  3. **MCP produced one clear, genuine win — high-specificity cross-layer API impact (`T5`):** Starting from `DELETE /api/admin/content/{id}`, **`C_hybrid_mcp` beat Native by `-18.3%` tokens (`729,735` vs `893,361`), `-6.8%` wall-clock (`257.3s` vs `276.2s`), and `-18.9%` reads (`30` vs `37`)**, and **`B_prod_mcp` beat Native by `-10.7%` tokens (`797,557`)**. On `T1_ext` (`480s` ceiling), `C_hybrid_mcp` also finished `-10.9%` faster (`407.2s` vs `457.1s`) while costing `+9.7%` more tokens (`997,991` vs `909,936`, score `97/100` vs `100/100`), whereas `B_prod_mcp` timed out at `480.2s`.
  4. **Four quantified root causes explain the MCP efficiency tax:**
     - **Post-MCP native re-read double-billing:** Agents natively re-read **`59.4%` (`19/32`)** of snippet files returned by `B_prod_mcp` (100% on `T1_ext`, `T3`, `T5`) and **`51.5%` (`34/66`)** of chunk files returned by `C_hybrid_mcp`.
     - **Hybrid metadata & `seeds.explicit.resolved` bloat:** **`50.9%` (`89,610` / `175,956` B)** of live `C_hybrid_mcp` payloads was non-code metadata. Repeating full `nodeId` strings in `seeds.explicit.resolved` (already present in `nodes`) ate **`29.1%` (`4,654` B)** on `P2_C` and **`19.7%` (`6,312` B)** on `T5_C`.
     - **Unbounded BM25 lexical-tail noise & Cursor CLI 40 KB spill-over:** `C_hybrid_mcp` saturated `99.9%` of `characterBudget` (`truncated: true`) on `6/6` calls. On `T1_ext_C`, `37/53` (`69.8%`) of chunks were pure-BM25 (`b`-only) tail filler, pushing the payload to **`48,025` B** — breaching Cursor CLI's **`40,000`-byte inline output limit (`fileOutputThresholdBytes = 4e4`)**, spilling to `agent-tools/*.txt`, and forcing extra `Read` turns. On `T3_C` (negative control), `14/20` (`70%`) of chunks came from `7` completely unrelated files.
     - **Multi-turn prefix-cache amplification & indiscriminate invocation:** Adding `+7` (`B`) to `+18` (`C`) upfront/follow-up turns inflated `cacheReadTokens` by `+232,832` (`+15.1%`) on Arm B and `+873,728` (`+56.6%`) on Arm C.
  5. **Phase G offline optimization validates immediate deterministic gains:** Isolated `hybrid-compact-pruned-v1` (ref-only explicit seeds + bounded pure-BM25 tail + `36,000`-byte spill-safe cap) cut live F6.6c hybrid payloads by **`-21.6%` bytes (`175,956 → 137,884` B) / `-20.1%` `o200k_base` tokens (`55,417 → 44,252`)**, cut `T1_ext` by **`-51.4%` (`48,025 → 23,321` B)** eliminating `100%` of `> 40 KB` spill-over, and reduced frozen `synprivx-f6-3d-v2` hybrid payload tokens by `-4.9%` (`-26.3%` on `concurrent-mutation-rollback`) with **zero quality regressions** and **6/6 repeat determinism**.
  6. **F6.7 Embeddings decision:** **Do NOT introduce embeddings yet.** Prioritize deterministic context compaction/pruning, selective task-gated MCP invocation, and read-trust file coalescing first.
- **Current product implications:** FullStack Sync AI's current production MCP (`B_prod_mcp`) is **safe and accurate**, and adds measurable value on **cross-layer API-endpoint impact tasks (`T5`)**, but **is not yet ready to be invoked broadly across general frontend coding tasks** without first tightening trigger guidance, reducing post-MCP re-reads, and fixing hybrid payload bloat before any hybrid promotion.

---

## 2. OpenAPI Recovery (Phase A — F6.6c.1a)

- **Frozen source commit:** `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (exported via `git archive` from `/home/devuser/Desktop/example-eval-app` into disposable directory; live Synprivx untouched).
- **Historical expected OpenAPI identity:**
  - Size: `72,702` bytes
  - Operations: `37`
  - SHA-256: `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`
- **Recovery method:**
  - Checked permitted artifact directories first; the shared `/tmp/example-eval-app-z27-openapi.json` had been overwritten by parallel Z3.6a development (`38` operations including `/api/example/change-password`) and was rejected.
  - Started an ephemeral isolated Docker container (`postgres:17-alpine`, name `f66c-ephemeral-pg-20261128`, bound to `127.0.0.1:15439`, destroyed immediately after capture; zero access to development or production databases).
  - Ran the frozen `Synprivx.Api` project using `/home/devuser/.dotnet/dotnet` (`.NET 10.0.404`) with `SYNPRIVX_TESTING=1`, `--no-launch-profile`, bound to `127.0.0.1:15089`, fetched `/openapi/v1.json` with `Host: 127.0.0.1:5080`.
- **Recovered frozen artifact identity:**
  - Frozen path: `/tmp/f6-6c-overnight-20261128-0240z/frozen-inputs/example-eval-openapi.json` (`chmod 444`)
  - Size: **`72,702` bytes**
  - Operations: **`37`** (zero `change-password` operation)
  - SHA-256: **`bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`** (**exact historical byte-for-byte parity**).
- **Provenance verification:** Verified SHA-256 before every live evaluated session (`fail-closed` guard added in `pilot_runner.py`). No provenance limitations remain on the OpenAPI contract.

---

## 3. Experimental Validity

- **Model:** `grok-4.7-high` (pinned identically across all 22 sessions via Cursor CLI `2026.11.22-e9042b2`, authenticated Cursor Pro subscription, zero paid API keys).
- **Frozen source snapshot:** `192` files from Synprivx commit `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`, pre-run SHA-256 `fe119959ed3d9addec8fc15378d7181ce6bbb18fb57b9e27e4eeb18dfa208a5d`, baseline frontend `105/105` Vitest tests passing, production Vite build passing.
- **Effective configuration by arm:**
  - **Arm A (`A_native`):** Zero FullStack Sync AI MCP servers (`0` MCP tools), no `fssync.config.json`, no MCP skill.
  - **Arm B (`B_prod_mcp`):** Built production MCP server (`apps/mcp-server/dist/main.js`, SHA-256 `ebf50e48...`, `7` tools exposed), workspace `fssync.config.json` pointing to frozen OpenAPI (`bbbbbbbb...`), `skills/prod_mcp/SKILL.md` instructing `get_task_context` with `format: "compact"`, `includeSnippets: true` (production default, `mode` omitted).
  - **Arm C (`C_hybrid_mcp`):** Same built MCP server (`7` tools exposed), workspace `fssync.config.json`, `skills/hybrid_mcp/SKILL.md` instructing `get_task_context` with `mode: "experimental-hybrid"` and a descriptive `query`.
- **Isolation guarantees & honest limitations:**
  - **Kernel write containment:** Verified via `cursorsandbox --preflight-only` and non-LLM write probes (`workspaceWriteAllowed: true`, `homeWriteBlocked: true`, Landlock `Permission denied`).
  - **Read-only task immutability (`P1`/`T1_ext`/`T3`–`T6`):** Enforced via `chmod a-w` on `apps/` and `docs/` + pre/post source-tree SHA-256 verification (`100%` unchanged across all read-only sessions).
  - **Limitation — cooperative same-UID host read isolation:** `bwrap` failed on this Ubuntu host (`bwrap: setting up uid map: Permission denied` due to AppArmor unprivileged userns restriction). Same-UID host reads are therefore **cooperative**, not kernel-enforced; all tool channels (`read`, `grep`, `glob`, `edit_write`, `shell`, `mcp`) were audited post-hoc across every `stream.ndjson` transcript (`0` unauthorized reads of evaluator files, other workspaces, live Synprivx, or user secrets occurred; only permitted Cursor runtime `SKILL.md` and `agent-tools/*.txt` spill files were accessed). This study must **not** be described as rigorously leak-proof against an adversarial agent.
- **Task definitions & labeling:**
  - **Pilot block (Phase C/D, distinct):** `P1` (`heldout-categories-contract-impact`, read-only, `300s`), `P2` (`heldout-impl-idea-pluralization`, bounded multi-file implementation + 5 hidden behavioral acceptance tests, `420s`).
  - **Expanded 6-task suite (Phase E, frozen SHA-256 `b2ffe08d7c35ece36d7d26da3153675a23aee3ba2205d8687e65241316d736f5`):**
    - `T1_ext` (`held_out_expanded_ceiling_480s`): `P1` prompt with `480s` ceiling.
    - `T2` (`held_out_reused_pilot_cell`): Reuses the 3 completed valid pilot `P2` cells without re-running.
    - `T3` (`held_out_negative_control`, `240s`): Simple 2-file `useTheme` store comprehension (MCP expected unnecessary).
    - `T4` (`held_out_cross_file_frontend`, `300s`): Homepage discovery (`HomePage` + feed/filter/layout components).
    - `T5` (`held_out_cross_file_fullstack`, `360s`): Admin content delete (`DELETE /api/admin/content/{id}`) & auth/query cache behavior.
    - `T6` (`previously_evaluated_calibration`, `360s`, explicitly separated from held-out tasks): Auth-cache-isolation calibration.
- **Execution ordering:** Fresh isolated sessions only, no resume/retries, max concurrency `1`. Pilot: `P1` (`A, B, C`), `P2` (`C, B, A`). Expanded (predeclared): `T3` (`A, B, C`), `T4` (`B, C, A`), `T5` (`C, A, B`), `T6` (`A, C, B`), `T1_ext` (`B, A, C`).
- **Protocol deviations & C6 calibration (fully preserved, never concealed):**
  1. First live `P1_B_prod_mcp` session run with `--mode ask` (without `--force`) hit Cursor CLI `shouldBlockMcp` (`permissionDenied`, `isReadonly: true`). Archived as `P1_B_prod_mcp_ask_blocked_invalidated`; remediated for all subsequent read-only sessions via `--mode ask --force --sandbox enabled` (preserving read-only Ask mode + `chmod a-w` + SHA-256 verification).
  2. Cursor CLI `2026.11.22` emits token totals only in the terminal `result` event (not per-call), and hook `stop` events omit token counters; completed sessions therefore have verified `inputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `outputTokens`, and separate `reasoningTokens`, while timed-out sessions have `unavailable` final tokens (`observedModelCallIdCount` fallback added to `stream_parser.py`).
  3. Zero-use MCP session `P2_B_prod_mcp` is retained in assigned-arm Arm B comparisons and tracked separately from actual MCP exposure.

---

## 4. Coding-Agent Results

### 4.1 Pilot Block (Phase C/D — Separate Protocol: `P1` @ `300s`, `P2` @ `420s`)

| Cell | Arm | Outcome | Score / Acceptance | Agent (s) | Calls | Tools | Reads (Dup) | MCP Exposure / Bytes | Total Tokens (excl. Reas.) |
|---|---|---|---:|---:|---:|---:|---|---|---:|
| `P1_A_native` | `A_native` | `timeout` | `0/100` (mid-exploration) | 300.2 | 12 | 79 | 52 (10) | `0 B` | `unavailable` |
| `P1_B_prod_mcp` | `B_prod_mcp` | `timeout` | `0/100` (mid-exploration) | 300.2 | 10 | 71 | 41 (6) | invoked (`12,586 B` inline) | `unavailable` |
| `P1_C_hybrid_mcp` | `C_hybrid_mcp` | `timeout` | `0/100` (mid-exploration) | 300.2 | 11 | 41 | 24 (2) | invoked (`48,002 B` spilled) | `unavailable` |
| `P2_A_native` | `A_native` | `completed` | **`100/100` PASS** (`105/105` + `5/5` + build) | 196.1 | 9 | 36 | 14 (4) | `0 B` | **`374,823`** |
| `P2_B_prod_mcp` | `B_prod_mcp` | `completed` | **`100/100` PASS** (`105/105` + `5/5` + build) | 188.2 | 10 | 39 | 16 (4) | `zero_use_retained` (`0 B`) | `414,703` (+10.6%) |
| `P2_C_hybrid_mcp` | `C_hybrid_mcp` | `completed` | **`100/100` PASS** (`105/105` + `5/5` + build) | 210.8 | 16 | 45 | 15 (4) | invoked (`15,991 B` inline) | `780,497` (+108.2%) |

*(Independent P2 evaluator verification durations: ~6–8s per workspace for Vitest + hidden acceptance + production build; zero scope violations, zero regressions, zero modified existing tests.)*

### 4.2 Expanded Balanced 6-Task × 3-Arm Study (Phase E — 18 Cells)

*(Every completed response was independently verified against frozen source: **0 fabricated files, 0 fabricated endpoints, 0 fabricated behaviors, 0 regressions** across all 17 completed cells; `T1_ext_C` missed only 1 minor rubric detail worth 3 pts, scoring `97/100`.)*

| Task | Label | Arm | Outcome | Score | Agent (s) | Calls | Tools | Reads (Uniq/Dup) | MCP Mode / Bytes | Uncached In | Cache Read | Output | Reasoning | Total (excl. Reas.) |
|---|---|---|---|---:|---:|---:|---:|---|---|---:|---:|---:|---:|---:|
| `T1_ext` | `held_out_480s` | `A_native` | `completed` | **100/100** | 457.1 | 15 | 73 | 52 (43/9) | `0 B` | 181,355 | 700,928 | 27,653 | 18,610 | **909,936** |
| `T1_ext` | `held_out_480s` | `B_prod_mcp` | `timeout` | `0/100` | 480.2 | 14 | 67 | 43 (36/7) | prod (`12,563 B` inline) | unavail | unavail | unavail | unavail | unavail |
| `T1_ext` | `held_out_480s` | `C_hybrid_mcp` | `completed` | **97/100** | **407.2** | 16 | 66 | 42 (32/10) | hybrid (`48,025 B` **spilled**) | 249,221 | 724,224 | 24,546 | 15,742 | 997,991 (+9.7%) |
| `T2` | `held_out_reused` | `A_native` | `completed` | **100/100** | 196.1 | 9 | 36 | 14 (10/4) | `0 B` | 108,854 | 252,160 | 13,809 | 9,892 | **374,823** |
| `T2` | `held_out_reused` | `B_prod_mcp` | `completed` | **100/100** | **188.2** | 10 | 39 | 16 (12/4) | `zero_use_retained` (`0 B`) | 128,073 | 273,152 | 13,478 | 9,256 | 414,703 (+10.6%) |
| `T2` | `held_out_reused` | `C_hybrid_mcp` | `completed` | **100/100** | 210.8 | 16 | 45 | 15 (11/4) | hybrid (`15,991 B` inline) | 181,351 | 585,600 | 13,546 | 8,848 | 780,497 (+108.2%) |
| `T3` | `held_out_neg_ctrl` | `A_native` | `completed` | **100/100** | **33.9** | 3 | 11 | 7 (7/0) | `0 B` | 65,758 | 11,776 | 2,152 | 668 | **79,686** |
| `T3` | `held_out_neg_ctrl` | `B_prod_mcp` | `completed` | **100/100** | 56.4 | 5 | 13 | 9 (9/0) | prod (`9,108 B` inline) | 44,997 | 88,064 | 3,274 | 1,540 | 136,335 (+71.1%) |
| `T3` | `held_out_neg_ctrl` | `C_hybrid_mcp` | `completed` | **100/100** | 59.7 | 5 | 12 | 8 (7/1) | hybrid (`15,984 B` inline) | 70,206 | 70,912 | 3,465 | 1,739 | 144,583 (+81.4%) |
| `T4` | `held_out_frontend` | `A_native` | `completed` | **100/100** | 103.0 | 6 | 25 | 16 (16/0) | `0 B` | 35,235 | 165,888 | 7,072 | 4,022 | **208,195** |
| `T4` | `held_out_frontend` | `B_prod_mcp` | `completed` | **100/100** | **98.8** | 7 | 19 | 11 (11/0) | prod (`28,984 B` inline) | 75,135 | 161,152 | 5,759 | 3,004 | 242,046 (+16.3%) |
| `T4` | `held_out_frontend` | `C_hybrid_mcp` | `completed` | **100/100** | 111.7 | 8 | 28 | 18 (15/3) | hybrid (`31,991 B` inline) | 149,822 | 162,304 | 6,820 | 3,464 | 318,946 (+53.2%) |
| `T5` | `held_out_fullstack` | `A_native` | `completed` | **100/100** | 276.2 | 14 | 64 | 37 (32/5) | `0 B` | 154,145 | 721,536 | 17,680 | 11,787 | 893,361 |
| `T5` | `held_out_fullstack` | `B_prod_mcp` | `completed` | **100/100** | 306.5 | 15 | 60 | 36 (28/8) | prod (`8,380 B` inline) | 100,401 | 679,680 | 17,476 | 12,097 | 797,557 (**-10.7%**) |
| `T5` | `held_out_fullstack` | `C_hybrid_mcp` | `completed` | **100/100** | **257.3** | 13 | 51 | 30 (28/2) | hybrid (`31,989 B` inline) | 75,205 | 639,104 | 15,426 | 10,551 | **729,735 (-18.3%)** |
| `T6` | `calibration` | `A_native` | `completed` | **100/100** | 178.9 | 13 | 49 | 26 (25/1) | `0 B` | 150,636 | 392,064 | 10,866 | 6,103 | **553,566** |
| `T6` | `calibration` | `B_prod_mcp` | `completed` | **100/100** | 267.0 | 15 | 46 | 24 (22/2) | prod (`15,608 B` inline) | 146,706 | 574,208 | 17,120 | 12,271 | 738,034 (+33.3%) |
| `T6` | `calibration` | `C_hybrid_mcp` | `completed` | **100/100** | **167.6** | 21 | 56 | 24 (22/2) | hybrid (`31,976 B` inline) | 61,887 | 959,232 | 10,477 | 5,067 | 1,031,596 (+86.4%) |

### 4.3 Arm-by-Arm Aggregate (Completed 5-Task Balanced Core: `T2–T6`, 15/15 Completed)

| Arm | Completed | Avg Score | Total Tokens (excl. Reas.) | Delta vs. Native | Uncached Input | Cache Read | Cache Write | Output | Reasoning | Total Time (s) | Calls | Tools | Reads (Dup) | MCP Calls (Zero-Use) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| `A_native` | 5/5 | 100.0 | **2,109,631** | baseline | 514,628 | 1,543,424 | 0 | 51,579 | 32,472 | **788.2** | 45 | 185 | 100 (10) | 0 (—) |
| `B_prod_mcp` | 5/5 | 100.0 | 2,328,675 | +10.4% | **495,312** (-3.8%) | 1,776,256 (+15.1%) | 0 | 57,107 | 38,168 | 917.0 (+16.3%) | 52 | 177 | 96 (14) | 4 (1 zero-use) |
| `C_hybrid_mcp` | 5/5 | 100.0 | 3,005,357 | +42.5% | 538,471 (+4.6%) | 2,417,152 (+56.6%) | 0 | 49,734 | 29,669 | 807.1 (+2.4%) | 63 | 192 | 95 (12) | 5 (0 zero-use) |

*(Actual-MCP-exposure subset excluding `T2` where `B_prod_mcp` rationally skipped MCP — `T3–T6`, 4 tasks: `A_native`: `1,734,808`; `B_prod_mcp`: `1,913,972` [+10.3%]; `C_hybrid_mcp`: `2,224,860` [+28.2%].)*

---

## 5. Resource Usage

- **Total executed live coding-agent sessions:** **`22`** (limit: `36`):
  - `18` valid balanced expanded cells (`17` completed + `1` timeout `T1_ext_B_prod_mcp` @ `480.2s`).
  - `3` pilot `P1` 300s timeout cells (`P1_A`, `P1_B`, `P1_C` — retained distinct).
  - `1` invalidated C6 remediation cell (`P1_B_prod_mcp_ask_blocked_invalidated` — Cursor CLI `--mode ask` MCP permission block).
- **Successful / completed sessions:** `17` (all with verified final token usage).
- **Timed-out sessions:** `5` (`3` pilot `P1` @ 300s, `1` invalidated ask-mode remediation, `1` `T1_ext_B_prod_mcp` @ 480s). All process groups terminated cleanly.
- **Protocol / isolation violations:** `0` unauthorized external reads or writes; `0` cross-arm leaks; `0` source mutations on read-only tasks.
- **Measured session tokens (across 17 completed sessions):**
  - Total (excl. reasoning): **`9,351,590`** tokens (`inputTokens + cacheReadTokens + outputTokens`; `cacheWriteTokens = 0` on all 17).
  - Separate `reasoningTokens`: **`134,661`** tokens.
  - Conservative campaign estimate (assigning `700,000` tokens to each of the 5 unmeasured timeouts): **`12,851,590`** tokens vs. `15,000,000` target (**85.7% of budget** — stopped cleanly after 1 complete balanced repetition rather than launching an incomplete/over-budget second repetition).
- **Unavailable billing metrics:** Dollar cost, provider-side subscription quota deduction, and per-call intermediate token breakdowns for timed-out sessions are unavailable from Cursor CLI `2026.11.22` and are **not** estimated as dollars.
- **Total campaign wall-clock duration:** **~124 minutes (`2.07` hours)** vs. `360` minutes (`6.0` hours) cap. Zero unauthorized paid API usage occurred.

---

## 6. MCP Product Value Assessment

**Verdict: The current evidence does NOT support recommending either production MCP or experimental hybrid MCP as a blanket default across all coding tasks on a ~190-file React/TypeScript repo with a strong frontier model (`grok-4.7-high`). However, it DOES demonstrate a genuine, narrow structural value signal on high-specificity cross-layer API-operation impact tasks (`T5`).**

- **Simple / localized / lexical tasks (`T3` negative control, `T2` pluralization implementation):**
  - **Neither MCP arm helps.** Native Cursor finishes in 3–9 calls (`79.7k` / `374.8k` tokens) with `100/100` accuracy.
  - Invoking MCP imposes **`+71.1%` to `+108.2%`** token overhead with zero correctness benefit. Notably, `B_prod_mcp` rationally skipped MCP on `T2` (`+10.6%` skill overhead only), whereas `C_hybrid_mcp` invoked it and doubled token usage (`+108.2%`).
- **Mid-sized cross-file frontend tasks (`T4` homepage discovery, `T6` auth-cache calibration):**
  - Native Cursor achieved `100/100` in fewer total tokens (`208.2k` / `553.6k`) than both `B_prod_mcp` (`+16.3%` / `+33.3%`) and `C_hybrid_mcp` (`+53.2%` / `+86.4%`), though `B_prod_mcp` cut reads on `T4` (`11` vs `16`) and `C_hybrid_mcp` finished slightly faster on `T6` (`167.6s` vs `178.9s`).
- **Complex cross-layer API-contract impact tasks (`T5` admin delete & cache, `T1_ext` categories contract impact):**
  - On **`T5`** (anchored on exact OpenAPI endpoint `DELETE /api/admin/content/{id}`), **BOTH MCP arms beat Native in tokens** (`B_prod_mcp` **`-10.7%`**, `C_hybrid_mcp` **`-18.3%`**), with `C_hybrid_mcp` also winning on wall-clock (`-6.8%`) and reads (`30` vs `37`) by cutting uncached input by `-51.1%`.
  - On **`T1_ext`** (broad multi-endpoint category audit), `C_hybrid_mcp` finished `-10.9%` faster (`407.2s` vs `457.1s`) with `10` fewer reads (`42` vs `52`), though `48 KB` spill-over pushed its tokens `+9.7%` above Native (`997.9k` vs `909.9k`, `97/100` vs `100/100`), while `B_prod_mcp` timed out at `480.2s`.
- **Validity boundary:** These results reflect `1` balanced repetition (`n=1` per task-arm cell) on `1` mid-sized TypeScript/React codebase (~192 files) with `1` model (`grok-4.7-high`). Do not generalize to statistical significance, other models, or 10× larger monorepos where native `Grep`/`Read` exploration costs scale much more steeply.

---

## 7. Root Cause Analysis (Phase F — F6.6d)

Forensic inspection of all `11` live MCP-calling `stream.ndjson` transcripts (`checkpoints/phase-f-forensics.json`) plus F6.6b (`docs/iterations/f6-6b-controlled-mcp-benchmark.md`) established **four high-confidence root causes**:

| Root Cause | Quantitative Evidence (Live F6.6c + Offline F6.6b) |
|---|---|
| **RC1 — Post-MCP native re-read double-billing** | Agents called native `Read` on **`19/32` (`59.4%`)** of snippet files returned by `B_prod_mcp` (`100%` on `T1_ext_B`, `T3_B`, `T5_B`!) and **`34/66` (`51.5%`)** of chunk files returned by `C_hybrid_mcp` (`80.0%` on `P2_C`, `64.3%` on `T6_C`, `55.6%` on `T1_ext_C`). Fragmented chunks without a whole-file completeness signal cause careful agents to re-read files natively, paying twice for the same source code. |
| **RC2 — Hybrid non-code metadata & `seeds.explicit.resolved` bloat** | Across 6 live `C_hybrid_mcp` calls (`175,956` B total), **`50.9%` (`89,610` B) was non-code metadata** (vs `42.4%` in `B_prod_mcp`). `0.2.0-experimental-compact` serializes full `nodeId` strings inside `seeds.explicit.resolved` even though `nodes` already maps `ref → [type, name, fileRef, line]`. On `P2_C`, `seeds` alone consumed **`29.1%` (`4,654` B)** leaving only **`22.1%`** for code; on `T5_C`, `seeds` consumed **`19.7%` (`6,312` B)** leaving **`36.0%`** for code. |
| **RC3 — Unbounded pure-BM25 lexical-tail fill & `> 40 KB` Cursor CLI spill-over** | Unlike `B_prod_mcp` (which stopped at `8.4–15.6 KB` once graph neighbors finished), `C_hybrid_mcp` saturated `99.9%` of `characterBudget` (`truncated: true`) on **`6/6` calls**. On `T1_ext_C`, **`37/53` (`69.8%`)** of chunks were pure-BM25 (`b`-only, non-graph) filler pushing payload to **`48,025` B** — exceeding Cursor CLI's **`40,000`-byte inline limit (`fileOutputThresholdBytes = 4e4`)**, spilling to `agent-tools/*.txt`, and forcing extra `Read` turns. On `T3_C`, `14/20` (`70%`) chunks were non-graph noise from `7` unrelated files (`Logo.tsx`, `ui.tsx`, `ContentPage.tsx`, `IdeaPage.tsx`, `readerNavigation.ts`, `utils.ts`, `auth.ts`). This also explains F6.6b's `concurrent-mutation-rollback` inflation (`8,595 → 15,968` B, `+85.8%`) and `-7` fragment / `-15` graph-unit crowding-out on `content-editor-editorial-flow`. |
| **RC4 — Multi-turn prefix-cache amplification & indiscriminate MCP invocation** | Skill read + `getMcpToolsToolCall` discovery + `get_task_context` + follow-up reads added `+7` turns (`B`) to `+18` turns (`C`) across `T2–T6`, magnifying `cacheReadTokens` by **`+232,832` (`+15.1%`, Arm B)** and **`+873,728` (`+56.6%`, Arm C)** even when uncached input fell (`-3.8%` on B; `-51.1%` on `T5_C`). |

**Prioritized Hypotheses (ranked by value & evidence strength):**
1. **H1 (Selected for Phase G):** Pruned compact hybrid envelope (ref-only explicit seeds + bounded pure-BM25 tail + `<= 36,000`-byte spill-safe cap).
2. **H2:** Selective task-gated MCP skill guidance (skip localized/lexical edits; cap `characterBudget <= 24,000`).
3. **H3:** Small-file coalescing with `fileComplete: true` read-trust signaling to cut `51.5–59.4%` post-MCP re-reads.
4. **H4:** Graph-first budget floor inside hybrid RRF packing to recover F6.6b's `-15` graph IR units on multi-file tasks.
5. **H5 (Lowest value / highest risk):** Semantic embeddings (deferred per F6.7).

---

## 8. Optimization Experiment (Phase G — F6.6e)

- **Hypothesis (H1):** Deduplicating `seeds.explicit.resolved` to ref-only strings (when refs exist in `nodes`), bounding pure-BM25 (`b`-only, non-graph, non-orphan-rescued) tail chunks in seeded mode (`maxBm25OnlyTailChunks = 2`, `minBm25TailRelativeScore = 0.65`), cleaning unreferenced `files` entries, and enforcing a spill-safe byte cap (`<= 36,000` UTF-8 bytes, safely below Cursor CLI's `40,000`-byte threshold) will materially reduce hybrid payload size and eliminate `> 40 KB` spill-over with zero regression in requirement coverage, operations, diagnostics, graph units, or determinism.
- **Exact isolated implementation:**
  - New standalone opt-in module: `packages/eval/src/hybrid-pruned-experiment.ts` (`pruneHybridCompactEnvelope`, `createPrunedHybridContextStrategy`, version `0.2.1-experimental-compact-pruned`).
  - Regression test suite: `packages/eval/src/hybrid-pruned-experiment.test.ts` (**4/4 passing**).
  - **Zero modifications** to production MCP defaults, `apps/mcp-server/*`, `packages/context/*`, `packages/core/*`, or `packages/retrieval/*`.

### 8.1 Before-and-After Deterministic Offline Evaluation (`synprivx-f6-3d-v2`, 6 Frozen Tasks @ `16,000` Chars)

| Strategy | Chars (UTF-16) | Bytes (UTF-8) | `o200k_base` | `cl100k_base` | Analyzable Reqs (`C/P/M`) | Graph Units | Ops | Diags | Det | Median Lat (ms) |
|---|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|
| `compact-snippets` (Prod Control) | 86,750 | 86,798 | 27,158 | 26,713 | `11/6/5` | `59/59` | `17/17` | `3/3` | `6/6` | 12.68 |
| `experimental-hybrid-compact` (Baseline) | 95,812 | 95,872 | 29,641 | 29,176 | `14/2/6` | `45/59` | `17/17` | `3/3` | `6/6` | 21.00 |
| **`hybrid-compact-pruned-v1` (Phase G)** | **90,896 (-5.1%)** | **90,949 (-5.1%)** | **28,198 (-4.9%)** | **27,725 (-5.0%)** | **`14/2/6` (±0)** | **`45/59` (±0)** | **`17/17`** | **`3/3`** | **`6/6`** | **20.32 (-3.2%)** |

*(On focused task `concurrent-mutation-rollback`, `hybrid-compact-pruned-v1` dropped from `15,952 → 11,595` chars [`-27.3%`] and `4,848 → 3,573` `o200k` tokens [`-26.3%`] while retaining `3/0/0` complete requirements and `5/5` graph units.)*

### 8.2 Replay on All 6 Live F6.6c `C_hybrid_mcp` Payloads

| Live Session | Before Bytes | After Bytes | Delta | Before `o200k` | After `o200k` | Delta | Spill (`> 40 KB`) | Seeds Saved | BM25 Tail Pruned |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|
| `T1_ext_categories_C` | 48,025 | **23,321** | **-51.4%** | 14,991 | **7,601** | **-49.3%** | **`true → false`** | 0 B | 35 chunks |
| `P2_C_hybrid_mcp` | 15,991 | **11,922** | **-25.4%** | 5,229 | **4,100** | **-21.6%** | `false → false` | 4,074 B | 0 |
| `T3_theme_store_C` | 15,984 | **14,740** | -7.8% | 5,069 | **4,683** | -7.6% | `false → false` | 487 B | 3 chunks |
| `T4_homepage_discovery_C` | 31,991 | **31,211** | -2.4% | 10,083 | **9,862** | -2.2% | `false → false` | 786 B | 0 |
| `T5_admin_delete_cache_C` | 31,989 | **26,641** | **-16.7%** | 10,027 | **8,563** | **-14.6%** | `false → false` | 5,350 B | 0 |
| `T6_auth_cache_calibration_C` | 31,976 | **30,049** | -6.0% | 10,018 | **9,443** | -5.7% | `false → false` | 1,933 B | 0 |
| **Total (6 live payloads)** | **175,956** | **137,884** | **-21.6%** | **55,417** | **44,252** | **-20.1%** | **`1 → 0`** | **12,630 B** | **38 chunks** |

- **Decision:** **ACCEPT as a validated offline candidate (`hybrid-compact-pruned-v1`); NOT promoted to production during this campaign.**
- **Remaining limitation:** Post-assembly pruning preserves (`45/59`) rather than recovers the `14` graph IR units crowded out during RRF fusion on dense tasks (`content-editor-editorial-flow`: `14/23`), and does not by itself address post-MCP native re-reads (`RC1`) or skill trigger discipline (`RC4`).

---

## 9. Embeddings Decision Assessment (Phase H — F6.7, Analysis Only)

| Alternative | Relevance Improvement | Token Efficiency | Indexing Cost | Query Latency | Incremental Update | Local Feasibility | Privacy | Operational Cost | Model Dep. | Determinism | Irrelevant Match Risk |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **1. Deterministic Graph (`production:compact`)** | High on structural/API tasks (`59/59` graph units) | Good (`8.4–15.6 KB` natural stop) | Low (~2.7s cold) | Very low (~12–36 ms) | Moderate (AST re-parse) | Full | Full local | Zero | None | 100% | Very low |
| **2. BM25 Lexical** | High on literal identifiers/strings; weak on structure | Poor without tail cap | Very low (~0.8s) | Very low (~5–15 ms) | Low | Full | Full local | Zero | None | 100% | Moderate–High |
| **3. Graph + BM25 Hybrid (current)** | Best offline req coverage (`14/22`), loses graph units (`45/59`) | Poor today (`99.9%` cap fill, `> 40 KB` spill, `+42.5%` live tokens) | Low (~3.5s cold) | Low (~21–50 ms) | Moderate | Full | Full local | Zero | None | 100% | High (`7/10` noise files on `T3`) |
| **4. Improved Deterministic Context (H1–H4, no embeddings)** | **High** (recovers graph floor + keeps BM25 lift) | **Highest** (`-21.6%` live hybrid bytes + fewer re-reads & turns) | Low (~3.5s) | Low (~20 ms) | Moderate | Full | Full local | Zero | None | 100% | Low–Moderate |
| **5. Local Semantic Embeddings** | Marginal for observed tasks (`0%` semantic failures in F6.6c) | Likely worse (high-cosine near-misses inflate payloads) | High (model load + chunk embedding) | Moderate–High (50–300 ms + cold model load) | High (re-embed on edit) | Moderate (ONNX/weights bloat) | Full local | Zero API; heavy local RAM/CPU | High (pinned weights/runtime) | Fragile (FP/runtime drift) | **High** |
| **6. API Semantic Embeddings** | Marginal for observed tasks | Likely worse | High (network round-trips) | High (100–500+ ms network) | High | None (requires network) | **Poor** (exports source code) | Ongoing paid API cost | High (provider drift/deprecation) | Poor | **High** |
| **7. Future Graph + Lexical + Semantic Hybrid** | Potentially useful only on huge vocabulary-mismatched repos | Risk of further bloat unless H1–H4 solved first | Highest | Highest | Highest | Complex | Depends on model | Zero–High | High | Fragile | High without strict gating |

- **Evidence-Based Recommendation (H3):** **Do NOT introduce embeddings yet — prioritize deterministic retrieval, context compaction/pruning, and MCP tool-selection optimization first.**
- **Justification tied directly to campaign evidence:**
  1. **Zero semantic recall failures occurred:** All `17/17` completed live sessions achieved `97–100%` correctness with zero hallucinations without embeddings.
  2. **The measured failures are structural/packing/behavioral problems (`RC1–RC4`) that embeddings cannot fix and would worsen:** Dense vector retrieval adds latency, model dependencies, non-determinism, and high-cosine false positives on top of an already-bloated payload.
  3. **The sole live MCP win (`T5`, `-18.3%` tokens) came from deterministic OpenAPI-to-frontend static graph linking**, confirming FullStack Sync AI's unique moat is exact static contract/graph truth, not generic RAG similarity.
  4. **Revisit trigger:** Only evaluate a narrowly scoped local embedding experiment if a future multi-repo benchmark documents recurring vocabulary-mismatch recall failures where both static graph traversal and BM25 demonstrably fail. Do **not** introduce a vector database.

---

## 10. Repository State & Final Validation (Section 5)

### 10.1 Exact Modified File Inventory (Campaign-Generated Changes Only)

- `tools/agent-telemetry/f6_6c_pilot/pilot_runner.py` (added fail-closed OpenAPI SHA-256 verification, P2 diff-integrity checks for modified existing tests and `.only`/`xit`/`xdescribe`/`xtest`, `--mode ask --force --sandbox enabled` read-only MCP fix)
- `tools/agent-telemetry/f6_6c_pilot/stream_parser.py` (upgraded multi-channel outside-workspace access auditing across `read`/`grep`/`glob`/`edit_write`/`shell`/`mcp`, Cursor CLI `2026.11.22` live `mcpToolCall`/`getMcpToolsToolCall`/`result.usage` schema support, `observedModelCallIdCount` fallback, `totalMcpPayloadBytes` & `successfulRetrievals`)
- `tools/agent-telemetry/f6_6c_pilot/test_pilot.py` (added unit tests for multi-channel external access auditing and Cursor CLI `2026.11.22` live MCP schema & `permissionDenied` handling)

### 10.2 Exact New File Inventory

- `packages/eval/src/hybrid-pruned-experiment.ts` (strictly isolated opt-in Phase G candidate)
- `packages/eval/src/hybrid-pruned-experiment.test.ts` (4 focused regression tests)
- `docs/iterations/f6-6c-overnight-20261128-0240z-pilot.json`
- `docs/iterations/f6-6c-overnight-20261128-0240z-pilot.md`
- `docs/iterations/f6-6c-overnight-20261128-0240z-expanded.json`
- `docs/iterations/f6-6c-overnight-20261128-0240z-expanded.md`
- `docs/iterations/f6-6c-overnight-20261128-0240z-campaign-report.md` (this report)

### 10.3 Protected Artifact & External Environment Verification

- **Protected production & historical F6.3d–F6.6b artifacts:** **`17/17` verified byte-for-byte unchanged (`0` mismatches)** against `preservation-manifest.json` (including `apps/mcp-server/dist/main.js` `ebf50e48...`, `apps/mcp-server/src/*`, `packages/context/src/{assemble,compact}.ts`, `packages/core/src/project-graph.ts`, `packages/retrieval/src/index.ts`, and all historical `docs/iterations/f6-5c..f6-6b*` files).
- **User Cursor config (`~/.cursor/mcp.json`):** Verified unchanged (`c2179c0723a28f6f18506c36a3c0c9de8c525d52407c924ddb82989f456ecc47`).
- **Live Synprivx (`/home/devuser/Desktop/example-eval-app`):** Never written by this campaign (`HEAD aaaaaaaa...` on `feature/knowledge-content-model`; `17` dirty files belong strictly to parallel Z3.6a development and were not touched or reverted).
- **DevBridge / Git state:** Zero DevBridge execution; zero commits, pushes, or destructive Git commands; all changes left uncommitted for architect review.

### 10.4 Final Validation Results

| Check | Command | Exit Code | Result / Notes |
|---|---|---:|---|
| Python telemetry tests | `python3 -m unittest discover -s tools/agent-telemetry -p "test_*.py" -v` | `0` | **`10/10` passed** (`0` failures, `0` skipped) |
| Python F6.6c pilot tests | `python3 -m unittest discover -s tools/agent-telemetry/f6_6c_pilot -p "test_*.py" -v` | `0` | **`15/15` passed** (`0` failures, `0` skipped) |
| Monorepo build | `pnpm build` | `0` | **All 10 workspace packages built cleanly** |
| ESLint | `pnpm lint` | `0` | **`0` errors, `0` warnings** |
| TypeScript typecheck | `pnpm typecheck` | `0` | **All 10 workspace packages passed** |
| Full Vitest suite | `pnpm vitest run --maxConcurrency=4` | `1` | **`348/350` passed (`35/37` files passed, `0` skipped).** The **only 2 failures** are pre-existing local-only assertions in `packages/core/src/chunks.test.ts` and `packages/core/src/chunk-graph-index.test.ts` that read `/home/devuser/Desktop/example-eval-app` directly and assert frozen Z2.7 counts (`333` chunks / `id`), whereas parallel Z3.6a development in live Synprivx now has `372` chunks and `effectiveId`. All `4/4` new Phase G tests and all `344/344` other unit/CLI/MCP/fixture/no-execute tests passed. |

### 10.5 Outstanding Issues

1. Two existing local-only tests (`packages/core/src/chunks.test.ts:250`, `packages/core/src/chunk-graph-index.test.ts:393`) hardcode `/home/devuser/Desktop/example-eval-app` and frozen Z2.7 counts, breaking whenever live Synprivx evolves in parallel. They should be gated behind an explicit frozen-commit env var rather than reading the moving live repo.
2. Same-UID host read isolation on Ubuntu requires either a privileged/containerized sandbox profile or an AppArmor profile for `bwrap` if adversarial leak-proof benchmarking is required later.

---

## 11. Recommended Next Steps (Top 3 Priorities)

**Strategic direction:** **Improve MCP tool-selection discipline AND deterministic context compaction/read-trust first — do NOT build embeddings, and do NOT promote `experimental-hybrid` to production until its payload bloat and graph-unit regressions are fixed and re-verified live.**

1. **Priority 1 — Tighten MCP Skill Gating & Spill-Safe Budget Policy (`H2`, lowest cost / immediate live ROI):**
   - Update `docs/skills/fssync-mcp-context/SKILL.md` so agents invoke `get_task_context` **selectively** (only for cross-layer API-operation impact, multi-file dependency traces, or unfamiliar feature boundaries — explicitly skipping localized lexical edits like `T2` and single-store reads like `T3`), and cap default `characterBudget` at `<= 24,000` (hard-below Cursor CLI's `40,000`-byte spill threshold).
   - **Expected outcome:** Eliminate the `+71%` to `+108%` overhead on simple/lexical tasks while preserving the `-10.7%` to `-18.3%` win on cross-layer API tasks (`T5`).
2. **Priority 2 — Upstream Phase G Pruning + Graph-First Floor into `@fssync/retrieval` (`H1 + H4`, high deterministic ROI):**
   - Port `hybrid-compact-pruned-v1` (ref-only explicit seeds, bounded pure-BM25 tail, `36,000`-byte spill-safe cap) plus a graph-first budget floor (`distance <= 1` graph chunks protected before `b`-only lexical hits) into `packages/retrieval/src/hybrid-context.ts` behind a clean versioned compact format.
   - Verify offline on `synprivx-f6-3d-v2` that graph IR recall recovers toward `59/59` while keeping `14/22` complete requirements and `-20%+` smaller live payloads.
3. **Priority 3 — Reduce `51.5–59.4%` Post-MCP Native Re-Reads via Small-File Coalescing & `fileComplete` Signaling (`H3`, addresses the #1 live token multiplier):**
   - When multiple selected symbols belong to a small file (`<= 120` lines) or cover the whole file, coalesce them into a single file-level snippet marked `fileComplete: true` and instruct the skill not to re-read files marked `fileComplete: true`.
   - Validate Priorities 1–3 together in a focused 12-session live A/B study (`Native` vs `Optimized MCP`) — and include a larger codebase (`500+` files) where static graph navigation should show a stronger advantage over native `Grep`/`Read`.
