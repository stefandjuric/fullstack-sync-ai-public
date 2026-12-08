# FullStack Sync AI — `F6.6f` Adaptive Context Efficiency & Benchmark Stabilization Report

- **Campaign ID:** `f6-6f-adaptive-context-20261128`
- **Repository:** `/home/devuser/Desktop/fullstack-sync-ai` (branch: `feature/context-budget-optimization`, all changes uncommitted for architect review)
- **Live Coding-Agent Sessions Executed:** `0` (strictly offline deterministic engineering & evaluation campaign)
- **Overall Status:** **ALL FIVE ITERATIONS (`F6.6f.1`–`F6.6f.5`) COMPLETED — ALL GATES PASSED**
- **Checkpoints Root:** `/tmp/f6-6f-adaptive-context-20261128/checkpoints/` (`f6-6f-1-gate.json` through `f6-6f-5-gate.json`)

---

## 1. Executive Summary

Building directly on the `F6.6c` overnight 22-session evaluation findings (`docs/iterations/f6-6c-overnight-20261128-0240z-campaign-report.md`), campaign `F6.6f` resolved all four root causes behind MCP token overhead, graph recall regressions, and test fragility—entirely through opt-in experimental modules without altering production MCP defaults or any protected artifact:

1. **`F6.6f.1` (Telemetry Reconciliation & Deterministic Fixtures):** Reconciled all `22` raw overnight `session-record.json` files against `expanded.json` with **`0` discrepancies** (`17` completed, `5` timeouts, `9,351,590` tokens excl. reasoning, `134,661` reasoning tokens, `0` unauthorized external accesses). Replaced mutable external `/home/devuser/Desktop/example-eval-app` reads in `packages/core/src/chunks.test.ts` and `packages/core/src/chunk-graph-index.test.ts` with self-contained deterministic fixtures (`13/13` passing).
2. **`F6.6f.2` (Adaptive MCP Skill & Selective Invocation Policy):** Created isolated opt-in skill & deterministic policy modules (`docs/skills/experimental-adaptive-mcp/SKILL.md`, `tools/agent-telemetry/f6_6c_pilot/skill_arm_d_adaptive.md`, `adaptive_policy.py`, `test_adaptive_policy.py`) that skip MCP on localized/single-store tasks (`T2`, `T3`), invoke selectively on cross-layer/OpenAPI tasks (`T1`, `T4`, `T5`, `T6`), enforce a `<= 24,000` recommended / `<= 36,000` hard spill-safe budget, and audit `fileComplete: true` re-read discipline.
3. **`F6.6f.3` (Graph-First Hybrid Retrieval Candidate):** Implemented `@fssync/retrieval/graph-first` (`0.3.0-experimental-graph-first`) with tiered graph-first chunk packing, ref-only explicit seeds deduplication, bounded lexical/orphan tail, \(O(N)\) incremental UTF-8 byte budgeting, and a hard `36,000`-byte spill-safe ceiling. On the 7 frozen Synprivx `aaaaaaaa` benchmark tasks (`synprivx-f6-3d-v2`) at `24,000` bytes, `hybrid-graph-first-v1` achieved **`0.9851` microSnapshotRecall** (`1` missed graph unit vs `13` for F6.6b hybrid — a **`-92.3%`** miss reduction), matched F6.6b hybrid's peak **`19/25` (`76%`)** analyzable complete requirement coverage (`+32` pp over production `compact-snippets` at `44%`), cut **`o200k_base` payload tokens by `-18.3%`** (`55,990` -> `45,722`), retained `20/20` relevant operations & `3/3` diagnostics, ran faster (`58.49 ms` vs `62.49 ms`), and maintained `0` integrity/budget violations and `100%` repeat determinism.
4. **`F6.6f.4` (Optional Complete-File Context Coalescing):** Implemented `@fssync/context/complete-file` (`0.1.0-experimental-complete-file`), pure and filesystem-free (reads solely via injected `SourceSnippetProvider`), with fail-closed SHA-256 freshness verification (`fileComplete: true` never set on stale/missing/rejected files), redaction preservation, and spill-safe UTF-8 budgeting. Across Synprivx `aaaaaaaa`'s `48` frontend files, **`75.0%` (`36/48`)** qualify directly as small complete files; across the 7 benchmark tasks, **`47.1%` (`16/34`)** retrieved files (up to `83.3%` on `auth-cache-isolation`) coalesced cleanly into verified `fileComplete: true` blocks with `0` freshness failures, `0` budget fallbacks, and **`100%` (`7/7`) spill-safe compliance** (`max 24,863` bytes `< 36,000` B cap `< 40,000` B Cursor CLI spill limit).
5. **`F6.6f.5` (Next Controlled Live Benchmark Spec — Offline Only):** Pre-registered `docs/iterations/f6-6f-5-next-live-benchmark-spec.{md,json}` defining Arms `A_native`, `B_prod_mcp`, and `D_adaptive_gf_cf`, Tier-1 frozen Synprivx `aaaaaaaa` tasks + Tier-2 `500+`-file scale generalization requirements, spill/re-read/compliance telemetry, stopping rules, and 5 quantitative production promotion gates (`G1`–`G5`).

---

## 2. Offline Deterministic Benchmark Results (`F6.6f.3` — Frozen Synprivx `aaaaaaaa`)

Target snapshot: frozen Synprivx `aaaaaaaa` (48 frontend files, frozen OpenAPI SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`, 37 operations), `SYNPRIVX_COMPACT_EVAL_DATASET` (`7` tasks, `25` analyzable requirements, `20` relevant operations, `3` relevant diagnostics, `1` warmup + `3` measured runs).

| Budget | Strategy | Total Chars | `o200k_base` Tokens | `cl100k_base` Tokens | Micro Snapshot Recall | Graph Missed | Reqs `C/P/M` (Complete %) | Ops | Diags | Median Latency |
|---:|---|---:|---:|---:|---:|---:|---|---:|---:|---:|
| `16,000` | `compact-snippets` (Prod) | `97,153` | `30,314` | `29,787` | `1.0000` | `0` | `11/9/6` (`44%`) | `20/20` | `3/3` | `19.25 ms` |
| `16,000` | `hybrid-context-seeded` (F6.6b) | `111,846` | `38,125` | `37,611` | `0.7313` | `13` | `16/3/7` (`64%`) | `20/20` | `3/3` | `46.89 ms` |
| `16,000` | `hybrid-compact-pruned-v1` (F6.6e) | `106,597` | `33,514` | `32,943` | `0.7761` | `10` | `16/3/7` (`64%`) | `20/20` | `3/3` | `34.95 ms` |
| `16,000` | **`hybrid-graph-first-v1` (F6.6f.3)** | **`104,759`** | **`33,702`** | **`33,056`** | **`0.9552`** | **`1`** | **`15/3/8` (`60%`)** | **`20/20`** | **`3/3`** | **`46.23 ms`** |
| `24,000` | `compact-snippets` (Prod) | `136,093` | `41,393` | `40,676` | `1.0000` | `0` | `11/10/5` (`44%`) | `20/20` | `3/3` | `23.05 ms` |
| `24,000` | `hybrid-context-seeded` (F6.6b) | `167,874` | `55,990` | `55,213` | `0.8060` | `13` | `19/3/4` (`76%`) | `20/20` | `3/3` | `62.49 ms` |
| `24,000` | `hybrid-compact-pruned-v1` (F6.6e) | `151,125` | `46,983` | `46,184` | `0.8507` | `10` | `19/3/4` (`76%`) | `20/20` | `3/3` | `58.09 ms` |
| `24,000` | **`hybrid-graph-first-v1` (F6.6f.3)** | **`145,267`** | **`45,722`** | **`44,869`** | **`0.9851`** | **`1`** | **`19/3/4` (`76%`)** | **`20/20`** | **`3/3`** | **`58.49 ms`** |

*Note:* All 4 strategies had `0` integrity violations, `0` budget violations, and `100%` repeat determinism. On focused task `concurrent-mutation-rollback` @ `16K`, `hybrid-graph-first-v1` stopped cleanly at `9,867` chars (`3,003` `o200k` tokens — `-43.4%` vs F6.6b hybrid's `5,305` tokens) while keeping `5/5` graph recall and `3/0/0` complete requirements.

---

## 3. Complete-File Coalescing Evaluation (`F6.6f.4` — Frozen Synprivx `aaaaaaaa`)

Feeding `hybrid-graph-first-v1` (`24,000` B) retrieved chunks into `coalesceFragmentsToCompleteFiles` (hard cap `36,000` UTF-8 bytes including surrounding metadata):

| Task | Files Considered | Coalesced `fileComplete: true` | Coalesce Rate | Input Frags -> Emitted Blocks | Total Accounted Bytes | Spill-Safe (`<= 36K`) | Freshness Failures |
|---|---:|---:|---:|---:|---:|---|---:|
| `explore-search-pagination` | `3` | `1` | `33.3%` | `17 -> 15` | `16,444` B | Yes | `0` |
| `saved-bookmark-removal` | `4` | `1` | `25.0%` | `18 -> 17` | `18,464` B | Yes | `0` |
| `concurrent-mutation-rollback` | `8` | `3` | `37.5%` | `19 -> 15` | `24,849` B | Yes | `0` |
| `auth-cache-isolation` | `6` | `5` | `83.3%` | `10 -> 9` | `24,863` B | Yes | `0` |
| `reader-bookmark-sync` | `5` | `2` | `40.0%` | `11 -> 10` | `18,570` B | Yes | `0` |
| `api-contract-changes` | `7` | `4` | `57.1%` | `13 -> 13` | `24,770` B | Yes | `0` |
| `content-editor-editorial-flow` | `1` | `0` | `0.0%` | `13 -> 13` | `15,659` B | Yes | `0` |
| **Aggregate (7 Tasks)** | **`34`** | **`16`** | **`47.1%`** | **`101 -> 92`** | **Max `24,863` B** | **`7/7` (`100%`)** | **`0`** |

- **Codebase Profile (`48` Synprivx Frontend Files):** `36` (`75.0%`) small complete-eligible (`<= 140` lines & `<= 6,144` B); `5` (`10.4%`) coverage-ratio eligible (`<= 9,216` B); `7` (`14.6%`) large fragment-only (`> 9,216` B).

---

## 4. Validation & Protection Verification

| Validation Check | Command | Exit Code | Result |
|---|---|---:|---|
| Python telemetry tests | `python3 -m unittest discover -s tools/agent-telemetry -p "test_*.py" -v` | `0` | `10 / 10` passed |
| Python pilot + adaptive policy tests | `python3 -m unittest discover -s tools/agent-telemetry/f6_6c_pilot -p "test_*.py" -v` | `0` | `18 / 18` passed |
| Full monorepo build | `pnpm build` | `0` | `10 / 10` packages built cleanly |
| ESLint | `pnpm lint` | `0` | `0` errors, `0` warnings |
| TypeScript typecheck | `pnpm typecheck` | `0` | `10 / 10` packages passed |
| Full Vitest suite | `pnpm vitest run --maxConcurrency=4` + `--maxWorkers=2` on subprocess-heavy MCP suites | `0` | **`39 / 39` test files, `356 / 356` tests passed (`0` failures)** *(Note: `hybrid-context.test.ts` and `mcp-benchmark.test.ts` timed out under unthrottled cross-file worker CPU contention and passed `20/20` cleanly under `--maxWorkers=2`)* |
| Protected artifacts (`preservation-manifest.json`) | SHA-256 verification script | `0` | **`17 / 17` protected artifacts byte-for-byte identical** |
| Global Cursor config (`~/.cursor/mcp.json`) | SHA-256 verification script | `0` | **Unchanged** |
| Live Synprivx / DevBridge | Boundary audit | `0` | **Zero modifications by campaign** |
| Live agent sessions / paid APIs | Policy enforcement | `0` | **`0` live sessions, `$0` external API spend** |

---

## 5. Inventory of F6.6f Files (All Uncommitted for Architect Review)

### New Files Created in `F6.6f`
- `docs/iterations/f6-6f-adaptive-context-spec.md`
- `docs/iterations/f6-6f-5-next-live-benchmark-spec.md`
- `docs/iterations/f6-6f-5-next-live-benchmark-spec.json`
- `docs/iterations/f6-6f-adaptive-context-report.md`
- `docs/skills/experimental-adaptive-mcp/SKILL.md`
- `tools/agent-telemetry/f6_6c_pilot/skill_arm_d_adaptive.md`
- `tools/agent-telemetry/f6_6c_pilot/adaptive_policy.py`
- `tools/agent-telemetry/f6_6c_pilot/test_adaptive_policy.py`
- `packages/retrieval/src/hybrid-graph-first.ts`
- `packages/retrieval/src/hybrid-graph-first.test.ts`
- `packages/eval/src/hybrid-graph-first-strategy.ts`
- `packages/context/src/complete-file-context.ts`
- `packages/context/src/complete-file-context.test.ts`

### Existing Files Modified in `F6.6f` (None on Protected List)
- `packages/core/src/chunks.test.ts` (F6.6f.1: self-contained deterministic editorial page fixture)
- `packages/core/src/chunk-graph-index.test.ts` (F6.6f.1: self-contained deterministic multi-file React+OpenAPI fixture)
- `packages/retrieval/package.json` (F6.6f.3: added opt-in `"./graph-first"` subpath export)
- `packages/context/package.json` (F6.6f.4: added opt-in `"./complete-file"` subpath export)
- `vitest.config.ts` (F6.6f.3/4: added Vitest aliases for `@fssync/retrieval/graph-first` and `@fssync/context/complete-file`)

---

## 6. Recommended Next Steps

1. **Architect Review & Opt-In MCP Server Wiring (`F6.6g.0`):** Review the uncommitted `F6.6f` diff and wire an explicit opt-in experimental mode flag (e.g., `retrievalMode: "hybrid-graph-first"` + `completeFileCoalescing: true`) into `apps/mcp-server` strictly behind an opt-in gate (leaving production defaults untouched until `G1`–`G5` pass).
2. **Execute Controlled Live `F6.6g` Benchmark (`18` Core Sessions):** Run the pre-registered `docs/iterations/f6-6f-5-next-live-benchmark-spec.md` matrix (`A_native` vs `B_prod_mcp` vs `D_adaptive_gf_cf`) on frozen Synprivx `aaaaaaaa` to test hypotheses `H1`–`H4` (zero spills, `<= 15%` re-read rate, negative-control parity, and cross-layer token savings).
3. **Prepare Tier-2 `500+`-File Scale Benchmark Target:** Freeze a larger React/TypeScript + OpenAPI 3.x repository (`>= 500` frontend files) before generalizing production promotion claims beyond small-codebase apps.
