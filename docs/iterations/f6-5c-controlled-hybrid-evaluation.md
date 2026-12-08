# F6.5c — Controlled Hybrid Evaluation, Ablation and Hardening

**Status:** Complete — awaiting approval  
**Machine-readable artifact:** `docs/iterations/f6-5c-controlled-hybrid-evaluation.json`  
**Evaluation dataset:** `synprivx-f6-3d-v2` (7 frozen Synprivx tasks; 25 analyzable frontend evidence requirements + 1 outside-frontend-scope backend handler requirement; 70 total analyzable evidence fragments; 20 expected API operations; 3 relevant structural diagnostics; 1 task-relevant `analysisOmissions` entry) plus an independently defined 3-task synthetic multi-feature fixture suite.  
**Provenance (verified identical across F6.4b, F6.5a, F6.5b, and F6.5c):**
- Synprivx commit: `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (read-only, untouched)
- OpenAPI SHA-256: `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` (37 operations)
- Source chunks / BM25 corpus fingerprint: `d1409eae45bf20baeb02a5af151f995930c5fc456c1753029443a9c7a13f4145` (333 chunks, 2,338 terms, 18,796 postings; `k1 = 1.2`, `b = 0.75`)
- Tokenizers: `js-tiktoken` exact `o200k_base` and `cl100k_base`
- Integrity & determinism: **0 determinism failures and 0 integrity failures** across all 504 controlled Synprivx runs (18 strategies × 7 tasks × 4 budgets), all matched-token runs, and all synthetic runs.

---

## Executive Summary

F6.5c resolves every methodological discrepancy from F6.5b, quantifies the isolated effect of every hybrid retrieval component under strictly controlled inputs, reduces serialized token overhead by **15.9%–18.2% (`o200k_base`)** without weakening internal SHA-256 integrity or freshness verification, recovers **100% relevant diagnostic retention (`3/3`) at 16K in both seeded and seed-free modes** via bounded 1-hop diagnostic scoping without dumping unrelated diagnostics, and resolves default-worker Vitest contention timeouts without weakening assertions, skipping tests, or increasing `testTimeout`.

Headline findings:

1. **100% Byte-for-Byte Baseline Reconciliation:** Every F6.4b vs. F6.5b discrepancy for `pure-bm25` and `graph-filtered-bm25` is completely explained by two root causes (`RC-1`: local rewritten `FROZEN_QUERIES` passed by the F6.5b evaluation script instead of canonical `task.query.description`; `RC-2`: raw `26`-requirement missing denominator instead of the `25` analyzable frontend requirements). Removing the override reproduces **all 8/8 F6.4b `(budget × strategy)` entries byte-for-byte**. Historical F6.4b/F6.5a/F6.5b artifacts are preserved untouched.
2. **Serialized Token Reduction (Serialization-Only vs. Repacked):** Moving full 64-hex per-chunk SHA-256 hashes, envelope fingerprints, repeated `"untrusted": true` flags, and raw floating-point fusion scores into an internal `HybridContextIntegrityReceipt` (`version: '1.0.0'`) while emitting the compact experimental wire format (`0.2.0-experimental-compact`) cuts **pure serialization overhead by 15.9%–18.2% `o200k_base` tokens** (`-10.0%` to `-11.6%` characters) on identical chunk sets. When repacked at fixed character budgets, the reclaimed budget fits **+10 to +32 additional source chunks**, boosting seeded 8K evidence from `C=11, Fr=26/70` to **`C=12, Fr=31/70` (`33/70` with 1-hop diagnostics)** while still consuming **6.3%–8.6% fewer tokens** than full hybrid.
3. **Matched-Token Dominance:** At **`<= 2,500` `o200k_base` tokens/task** (`<= 17,500` total across 7 tasks), `ab-seeded-compact-hop1` is **#1 across every strategy — including source-only baselines**: **`C=12/25, Fr=32/70 (45.7%), Ops=17/20, Diag=2/3, Om=1/1, Src=45.3%`**, beating full F6.5b hybrid (`C=8, Fr=19/70`), `compact-snippets` (`C=5, Fr=25/70`), `graph-assisted-chunks` (`C=5, Fr=13/70`), and source-only `graph-filtered-bm25` (`C=11, Fr=28/70`, 0 ops/diags/omissions). At **`<= 5,000` `o200k_base` tokens/task**, `ab-seeded-compact-hop1` achieves **`C=16/25, Fr=48/70 (68.6%), Ops=20/20, Diag=3/3, Om=1/1, Src=56.7%`**, matching source-only `graph-filtered-bm25` (`C=16, Fr=48/70`) while also delivering 100% of API operations, relevant diagnostics, and relevant omissions.
4. **Diagnostic & Omission Retention:** Hybrid retains **`1/1` task-relevant `analysisOmissions`** (`ContentEditorPage.tsx:314`) at **8K, 16K, 32K, and 262K** (where `compact-snippets` retains `0/1` at 8K and 16K). Bounded 1-hop diagnostic scoping (`diagnosticScopeHops: 1`, `maxOneHopDiagnostics: 6`) recovers `savedLibrary.ts:16` at 16K in both seeded (`2/3 -> 3/3`, total diagnostics `40` vs. `57` in `compact-snippets` and `84` in `graph-assisted-chunks`) and seed-free (`2/3 -> 3/3`) modes.
5. **Test Stability Hardening:** Isolated runs of all four previously timing-out test files pass **12/12 (100%)** in `1.4s–13.5s`. Uncapped Vitest default concurrency on a 6-physical / 12-logical-core host passed only **1/3 (33%)** full-suite runs due to `ts-morph` CPU oversubscription on local Synprivx read-only scans. Bounding Vitest workers in `vitest.config.ts` (`Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2)))` = `4`) yields **9/9 (100%)** consecutive full-suite passes (`3/3` CLI `--maxWorkers=4`, `3/3` CLI `--maxWorkers=2`, `3/3` configured `pnpm vitest run` in `45.3s–50.0s`, 34/34 files, 326/326 tests) with zero weakened assertions, zero skipped tests, and unchanged `testTimeout: 30_000`.
6. **Live MCP Readiness Verdict:** **READY for a controlled live MCP benchmark (read-only, paired comparison) BEFORE introducing embeddings**, contingent on approval to wire the hardened compact hybrid assembler into an opt-in experimental MCP mode in the next iteration (`F6.6`).

---

## 1. Baseline Reconciliation (F6.4b vs. F6.5b vs. F6.5c)

### 1.1 Verification of Shared Inputs

Before comparing strategy outputs, we verified that all underlying inputs were bit-for-bit identical across F6.4b, F6.5a, F6.5b, and F6.5c:

| Input Dimension | F6.4b Reference | F6.5c Verified Actual | Match |
| --- | --- | --- | --- |
| Synprivx `HEAD` commit | `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` | `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` | Exact |
| OpenAPI JSON SHA-256 | `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` | `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` | Exact |
| OpenAPI operations | `37` | `37` | Exact |
| BM25 corpus fingerprint | `d1409eae45bf20baeb02a5af151f995930c5fc456c1753029443a9c7a13f4145` | `d1409eae45bf20baeb02a5af151f995930c5fc456c1753029443a9c7a13f4145` | Exact |
| Chunk count / vocab / postings | `333` / `2,338` / `18,796` | `333` / `2,338` / `18,796` | Exact |
| BM25 parameters | `k1 = 1.2`, `b = 0.75`, weights `{text:1, symbolName:2, enclosingSymbol:1.5, file:1.25, kind:0.75}` | Identical | Exact |
| Graph candidate filter (`selectGraphChunkCandidates`) | `retrieveGraphAssistedChunks` | Identical | Exact |
| Packing & evaluator semantics (`evaluateStrategyResult`) | Greedy rank-order packing, exact fragment matching | Identical | Exact |

### 1.2 Confirmed Root Causes

Two exact causes account for 100% of the numerical divergence observed in `docs/iterations/f6-5b-hybrid-context-evaluation.json`:

- **RC-1 (Primary — Query Mismatch):** F6.4b and F6.5a called `createPureBm25Strategy` and `createGraphFilteredBm25Strategy` with **no** `frozenQueries` override, so `resolveFrozenBm25Query(task)` used each task's canonical `task.query.description`. By contrast, the F6.5b ad-hoc benchmark runner supplied a local rewritten `FROZEN_QUERIES` map across all 7 tasks — including an off-topic rewritten query for `api-contract-changes` (`"GET content items slug list detail OpenAPI API client contract parameters response"` instead of `"Frontend dependents affected by DELETE /api/example/bookmarks/{contentId} contract change"`). This shifted BM25 rankings across all tasks, driving Pure BM25 at 8K from `C=6, Fr=17` down to `C=3, Fr=12` and Graph-filtered BM25 at 16K from `C=16, Fr=49` down to `C=14, Fr=42`.
- **RC-2 (Secondary — Missing-Requirement Denominator):** Dataset `synprivx-f6-3d-v2` contains **26** total evidence requirements: **25** analyzable frontend requirements plus **1** `outside-frontend-scope` backend handler requirement (`ev-contract-backend-handler` on `api-contract-changes`). F6.4b and F6.5a computed `missingAnalyzable = 25 - complete - partial`, whereas F6.5b logged raw `se.missingCount = 26 - complete - partial` (a constant `+1` offset on every row without altering `complete` or `partial`).
- **Historical documentation note:** `docs/iterations/f6-4b-bm25-lexical-retrieval.md` line 119 had a minor manual transcription typo (`54,845` bytes for Pure BM25 at 8K) vs. its machine-generated JSON (`docs/iterations/f6-4b-bm25-evaluation.json`: `54,718` bytes). In compliance with F6.5c rules, **all historical F6.4b, F6.5a, and F6.5b artifacts remain unmodified**.

### 1.3 Byte-for-Byte Reproduction Against F6.4b

Using canonical `task.query.description` (`frozenQueries` omitted) and reporting `missingAnalyzable` over the 25 analyzable frontend requirements reproduces **all 8/8 F6.4b entries byte-for-byte**:

| Budget | Strategy | F6.4b Reference (`C/P/M`, `Fr`, Chars / Bytes) | F6.5b Discrepant (`C/P/M_raw26`, `Fr`, Chars / Bytes) | F6.5c Controlled (`C/P/M`, `Fr`, Chars / Bytes) | Exact F6.4b Match |
| --- | --- | --- | --- | --- | --- |
| 8K | `pure-bm25` | `6 / 3 / 16`, `17/70`, `54,690 / 54,718` | `3 / 2 / 21`, `12/70`, `55,171 / 55,188` | `6 / 3 / 16`, `17/70`, `54,690 / 54,718` | **YES (byte-exact)** |
| 8K | `graph-filtered-bm25` | `11 / 1 / 13`, `28/70`, `54,812 / 54,835` | `10 / 2 / 14`, `30/70`, `51,474 / 51,486` | `11 / 1 / 13`, `28/70`, `54,812 / 54,835` | **YES (byte-exact)** |
| 16K | `pure-bm25` | `13 / 2 / 10`, `37/70`, `110,513 / 110,583` | `7 / 3 / 16`, `27/70`, `110,558 / 110,605` | `13 / 2 / 10`, `37/70`, `110,513 / 110,583` | **YES (byte-exact)** |
| 16K | `graph-filtered-bm25` | `16 / 3 / 6`, `49/70`, `99,422 / 99,483` | `14 / 2 / 10`, `42/70`, `95,555 / 95,608` | `16 / 3 / 6`, `49/70`, `99,422 / 99,483` | **YES (byte-exact)** |
| 32K | `pure-bm25` | `18 / 2 / 5`, `53/70`, `222,746 / 222,875` | `11 / 2 / 13`, `34/70`, `222,722 / 222,857` | `18 / 2 / 5`, `53/70`, `222,746 / 222,875` | **YES (byte-exact)** |
| 32K | `graph-filtered-bm25` | `20 / 3 / 2`, `60/70`, `170,177 / 170,283` | `18 / 2 / 6`, `55/70`, `165,079 / 165,197` | `20 / 3 / 2`, `60/70`, `170,177 / 170,283` | **YES (byte-exact)** |
| 262K | `pure-bm25` | `22 / 3 / 0`, `68/70`, `1,205,460 / 1,206,885` | `21 / 1 / 4`, `63/70`, `1,431,342 / 1,433,001` | `22 / 3 / 0`, `68/70`, `1,205,460 / 1,206,885` | **YES (byte-exact)** |
| 262K | `graph-filtered-bm25` | `22 / 3 / 0`, `68/70`, `233,068 / 233,221` | `21 / 1 / 4`, `63/70`, `230,169 / 230,328` | `22 / 3 / 0`, `68/70`, `233,068 / 233,221` | **YES (byte-exact)** |

Every subsequent experiment in F6.5c uses canonical `task.query.description` queries exclusively, with zero benchmark-tuned query rewrites.

---

## 2. Serialized Token Overhead Reduction

### 2.1 Architecture: Experimental Compact Wire Format + Internal Integrity Receipt

In F6.5b (`0.1.0-experimental`), each serialized chunk carried a 64-character SHA-256 `hash`, a repeated `"untrusted": true` boolean, verbose provenance objects with 6-decimal floats, and top-level 64-hex `corpusFp` and `graphFp` fields. Because hex SHA-256 digests fragment heavily in BPE tokenizers (~38–42 tokens per 64-hex hash!), integrity hashes alone accounted for a disproportionate share of model token cost despite carrying zero semantic value for code reasoning.

In F6.5c (`packages/retrieval/src/hybrid-context.ts`, strictly isolated from production `@fssync/context/compact.ts` and `apps/mcp-server`), we introduced:

1. **`HybridContextIntegrityReceipt` (`version: '1.0.0'`):** Retained internally beside the envelope (never serialized to the model). Stores full 64-hex `corpusFingerprint`, `graphFingerprint`, `envelopeSha256`, and per-chunk `{ chunkId, file, contentHash, sourceFileHash, rank, fusedScore, graphRank, bm25Rank, bm25Score }`.
2. **`representation: 'compact'` (`HYBRID_COMPACT_CONTEXT_VERSION = '0.2.0-experimental-compact'`):**
   - Hoists chunk untrusted marking once to envelope level (`chunksUntrusted: true`) instead of repeating per chunk.
   - Moves 64-hex per-chunk `hash` and envelope `corpusFp`/`graphFp` into the internal receipt.
   - Compresses per-chunk provenance from an object with raw floats to a compact deterministic tuple `[srcCode, assocCode, graphDistance, flags?]` (decodable back to full structured provenance via `decodeHybridChunkProvenance(tuple, receiptEntry?)`).
3. **Fail-Closed Verification Preserved:** `validateHybridContextEnvelope(envelope, { receipt, snapshot, graphChunkIndex, bm25Index })` requires a receipt for every `0.2.0-experimental-compact` envelope, recomputes SHA-256 over every chunk's `text` and compares against both the receipt and `bm25Index`/`snapshot.fileHashes`, verifies corpus/graph fingerprints, checks envelope byte hash, and fails closed on any missing receipt, text tampering, receipt hash mismatch, or freshness drift (verified by 12/12 unit tests in `packages/retrieval/src/hybrid-context.test.ts` and `0` integrity failures across all 504 evaluation runs).
4. **`compactifyHybridEnvelope(envelope, receipt)`:** Pure serialization-only projection that converts an already-assembled `full` envelope into `compact` with the **exact same selected chunks, operations, nodes, edges, diagnostics, and omissions** — cleanly isolating serialization-only savings from budget-repacking gains.

### 2.2 Separated Measurements: Serialization-Only vs. Budget-Repacked

All figures below aggregate across the 7 frozen Synprivx tasks (baseline: `ab-seeded-rrf-exp-orph-full` / `ab-sf-seeddisc-d2-orph-full`, `diagnosticScopeHops: 0`, `rank-first`).

#### Seeded Mode

| Budget | Variant | Chunks | `C / P / M` | Frags | Chars | UTF-8 Bytes | `o200k_base` | `cl100k_base` | Source Share | Delta vs. Full |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 8K | Full (`0.1.0`) | 41 | `11 / 1 / 13` | `26/70` | 55,825 | 55,842 | 18,921 | 18,645 | 40.0% | baseline |
| 8K | **Serialization-only compact** | **41** | `11 / 1 / 13` | `26/70` | 50,242 | 50,259 | **15,906** | **15,627** | 44.4% | **`-10.0%` chars, `-15.9%` `o200k` (`-3,015`), `-16.2%` `cl100k`** |
| 8K | **Repacked compact (`8K` cap)** | **51 (+10)** | **`12 / 2 / 11`** | **`31/70 (+5)`** | 55,812 | 55,829 | **17,735** | **17,423** | **46.2%** | **`+1` complete, `+5` frags, `-6.3%` `o200k` (`-1,186`)** |
| 16K | Full (`0.1.0`) | 106 | `16 / 3 / 6` | `48/70` | 111,856 | 111,901 | 38,127 | 37,613 | 48.5% | baseline |
| 16K | **Serialization-only compact** | **106** | `16 / 3 / 6` | `48/70` | 98,922 | 98,967 | **31,199** | **30,689** | 54.9% | **`-11.6%` chars, `-18.2%` `o200k` (`-6,928`), `-18.4%` `cl100k`** |
| 16K | **Repacked compact (`16K` cap)** | **120 (+14)** | `16 / 3 / 6` | **`49/70 (+1)`** | 111,141 | 111,200 | **34,828** | **34,270** | **57.2%** | **`+14` chunks, `+1` frag, `+8.7 pp` src share, `-8.6%` `o200k`** |
| 32K | Full (`0.1.0`) | 216 | `20 / 3 / 2` | `61/70` | 223,815 | 223,932 | 74,692 | 73,649 | 56.6% | baseline |
| 32K | **Serialization-only compact** | **216** | `20 / 3 / 2` | `61/70` | 198,308 | 198,425 | **61,176** | **60,151** | 63.9% | **`-11.4%` chars, `-18.1%` `o200k` (`-13,516`), `-18.3%` `cl100k`** |
| 32K | **Repacked compact (`32K` cap)** | **247 (+31)** | `20 / 3 / 2` | `61/70` | 223,911 | 224,040 | **69,010** | **67,819** | **64.9%** | **`+31` chunks, `+8.3 pp` src share, `-7.6%` `o200k`** |
| 262K | Full (`0.1.0`) | 667 | `23 / 2 / 0` | `70/70` | 718,667 | 719,236 | 239,099 | 235,465 | 57.8% | baseline |
| 262K | **Serialization-only = Repacked** | **667** | `23 / 2 / 0` | `70/70` | 641,247 | 641,816 | **198,990** | **195,427** | **64.7%** | **`-10.8%` chars, `-16.8%` `o200k` (`-40,109`), `-17.0%` `cl100k`** |

#### Seed-Free Mode

| Budget | Variant | Chunks | `C / P / M` | Frags | Chars | UTF-8 Bytes | `o200k_base` | `cl100k_base` | Source Share | Delta vs. Full |
| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 8K | Full (`0.1.0`) | 41 | `8 / 1 / 16` | `19/70` | 55,819 | 55,829 | 19,153 | 18,869 | 32.1% | baseline |
| 8K | **Serialization-only compact** | **41** | `8 / 1 / 16` | `19/70` | 50,239 | 50,249 | **16,126** | **15,836** | 35.7% | **`-10.0%` chars, `-15.8%` `o200k` (`-3,027`), `-16.1%` `cl100k`** |
| 8K | **Repacked compact (`8K` cap)** | **52 (+11)** | `8 / 2 / 15` | **`20/70 (+1)`** | 55,832 | 55,842 | **18,021** | **17,699** | **37.6%** | **`+11` chunks, `+1` frag, `-5.9%` `o200k`** |
| 16K | Full (`0.1.0`) | 94 | `13 / 2 / 10` | `36/70` | 111,769 | 111,817 | 38,023 | 37,487 | 44.0% | baseline |
| 16K | **Serialization-only compact** | **94** | `13 / 2 / 10` | `36/70` | 100,189 | 100,237 | **31,806** | **31,272** | 49.0% | **`-10.4%` chars, `-16.4%` `o200k` (`-6,217`), `-16.6%` `cl100k`** |
| 16K | **Repacked compact (`16K` cap)** | **115 (+21)** | `13 / 2 / 10` | **`37/70 (+1)`** | 111,813 | 111,867 | **35,484** | **34,915** | **50.2%** | **`+21` chunks, `+1` frag, `-6.7%` `o200k`** |
| 32K | Full (`0.1.0`) | 212 | `18 / 2 / 5` | `54/70` | 223,924 | 224,021 | 75,144 | 74,025 | 53.0% | baseline |
| 32K | **Serialization-only compact** | **212** | `18 / 2 / 5` | `54/70` | 198,843 | 198,940 | **61,882** | **60,783** | 59.6% | **`-11.2%` chars, `-17.6%` `o200k` (`-13,262`), `-17.9%` `cl100k`** |
| 32K | **Repacked compact (`32K` cap)** | **244 (+32)** | `18 / 2 / 5` | `54/70` | 223,786 | 223,908 | **69,454** | **68,235** | **61.2%** | **`+32` chunks, `+8.2 pp` src share, `-7.6%` `o200k`** |
| 262K | Full (`0.1.0`) | 666 | `22 / 3 / 0` | `68/70` | 736,569 | 737,186 | 242,656 | 239,108 | 58.3% | baseline |
| 262K | **Serialization-only = Repacked** | **666** | `22 / 3 / 0` | `68/70` | 659,077 | 659,694 | **202,568** | **199,097** | **65.2%** | **`-10.5%` chars, `-16.5%` `o200k` (`-40,088`), `-16.7%` `cl100k`** |

**Key takeaway:** Token savings (`-15.9%` to `-18.2%`) exceed character savings (`-10.0%` to `-11.6%`) by ~6 percentage points because hex SHA-256 hashes tokenize far worse per character than TypeScript source code (`~0.60 tokens/char` for hex digests vs. `~0.27 tokens/char` for source code). Replacing inline hex hashes with additional source code therefore simultaneously **increases evidence recall AND reduces token cost** at the same character budget.

---

## 3. Diagnostic and Omission Retention

### 3.1 Forensic Taxonomy of Misses and Regressions

We audited every relevant diagnostic (`3` total across `synprivx-f6-3d-v2`) and every `analysisOmissions` entry (`2` total in the Synprivx snapshot) and classified each miss into the four required categories:

| Signal | Task | Exact Snapshot Entry | Behavior Under `hop=0` | Behavior Under Bounded `hop=1` | Root-Cause Classification |
| --- | --- | --- | --- | --- | --- |
| Relevant diagnostic #1 | `saved-bookmark-removal` | `SavedPage.tsx:290` (`unresolved-callee / unresolved-local`) | Retained at 8K, 16K, 32K, 262K | Retained at 8K, 16K, 32K, 262K | Always retained (0-hop seed file) |
| Relevant diagnostic #2 | `saved-bookmark-removal` | `savedLibrary.ts:16` (`unresolved-callee / unresolved-local`) | Missed at **8K** AND **16K** (compact seeded & seed-free); retained at 32K | Missed at **8K**; **recovered at 16K, 32K, 262K** (seeded & seed-free!) | **16K under `hop=0`: Scoping miss** (diagnostic lives in 1-hop helper `savedLibrary.ts` invoked from `SavedPage.tsx`). **8K under `hop=1`: Budget omission** (`savedLibrary.ts:16` is in scope under `hop=1`, but OpenAPI operations + 0-hop `SavedPage.tsx` diagnostics exhaust the 8K `softDiagsCap` before reaching it). |
| Relevant diagnostic #3 | `concurrent-mutation-rollback` | `savedLibrary.ts:90` (`unresolved-callee / unresolved-local`) | Retained at 8K, 16K, 32K, 262K | Retained at 8K, 16K, 32K, 262K | Always retained (0-hop seed file) |
| Relevant omission #1 | `content-editor-editorial-flow` | `ContentEditorPage.tsx:314:7` (`unresolved` dynamic transition URL `/api/admin/content/${id}/${action.path}`) | **Retained `1/1` at 8K, 16K, 32K, 262K** (seeded & seed-free) | **Retained `1/1` at 8K, 16K, 32K, 262K** (seeded & seed-free) | **No hybrid regression.** `compact-snippets` dropped this omission (`0/1`) at 8K, 16K, and 32K due to **budget omission**; hybrid preserves it at every budget. |
| Non-relevant / transitive omissions | `auth-cache-isolation` & uncapped BM25 tail | `ContentListPage.tsx:28:59` (`unresolved`) + `ContentEditorPage.tsx:314:7` | `graph-assisted-chunks` returned `3` total (`1` task-relevant + `2` transitive dependents of `useAuth`); uncapped hybrid returned `12` total across 7 tasks (BM25 tail reaching admin pages) | Identical at 262K; cleanly bounded to **`1/1` relevant (`tot=1`)** at 8K, 16K, and 32K | **Apparent F6.5b "regression" (`3 -> 1` at 16K) was NOT a loss of relevant omissions** — it was the removal of `2` non-task-relevant transitive `useAuth` dependents while retaining `1/1` task-relevant omission (`ContentEditorPage.tsx:314`). |
| Unresolved backend handler | `api-contract-changes` | `ev-contract-backend-handler` (C# ASP.NET endpoint) | Outside frontend scope | Outside frontend scope | **Analyzer limitation (intentional scope boundary):** `@fssync/react-analyzer` analyzes TypeScript/React frontends only; backend handlers live outside the frontend root. |

### 3.2 Bounded 1-Hop Diagnostic Scoping Evaluation

When `diagnosticScopeHops: 1` (with `maxOneHopDiagnostics: 6`) is enabled, `collectOneHopNeighborNodes` walks one hop along the requested traversal direction (stepping through same-file `ENCLOSED_BY` inner handlers), ranks semantic logic/data-flow edges (`CALLS`, `USES_HOOK`, `REFERENCES`) ahead of `RENDERS`, and admits only high-signal diagnostics (never `framework-boundary` or `external-boundary`, never unrelated modules).

| Budget | Strategy | Relevant Diags | Total Diags Returned | Relevant Omissions | Graph-Reachable Omissions | Total Omissions Returned |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 8K | `compact-snippets` | `3/3` | `43` | **`0/1`** | `0` | `0` |
| 8K | `graph-assisted-chunks` | `1/3` | `69` | **`0/1`** | `2` | `2` |
| 8K | `ab-seeded-compact-hop0` | `2/3` | `30` | **`1/1`** | `1` | `1` |
| 8K | **`ab-seeded-compact-hop1`** | `2/3` | **`35`** | **`1/1`** | `1` | `1` |
| 16K | `compact-snippets` | `3/3` | `57` | **`0/1`** | `0` | `0` |
| 16K | `graph-assisted-chunks` | `3/3` | `84` | `1/1` | `3` | `3` |
| 16K | `ab-seeded-compact-hop0` | `2/3` | `30` | `1/1` | `1` | `1` |
| 16K | **`ab-seeded-compact-hop1`** | **`3/3`** | **`40`** | **`1/1`** | `1` | `1` |
| 16K | `ab-sf-seeddisc-d2-orph-full` (`hop=0`) | `2/3` | `28` | `1/1` | `1` | `1` |
| 16K | **`ab-sf-compact-hop1`** | **`3/3`** | **`50`** | **`1/1`** | `1` | `1` |
| 32K | `compact-snippets` | `3/3` | `89` | **`0/1`** | `0` | `1` |
| 32K | `graph-assisted-chunks` | `3/3` | `102` | `1/1` | `3` | `3` |
| 32K | **`ab-seeded-compact-hop1`** | **`3/3`** | **`41`** | **`1/1`** | `1` | `1` |

**Result:** Bounded 1-hop scoping recovers **`3/3` relevant diagnostics at 16K in both seeded and seed-free modes** while emitting **30% fewer total diagnostics than `compact-snippets` (`40` vs. `57`)** and **52% fewer than `graph-assisted-chunks` (`40` vs. `84`)**, and retaining **`1/1` relevant omission (`tot=1`)** across 8K, 16K, and 32K.

---

## 4. Controlled Ablation Study

All 18 strategies were evaluated on the exact same Synprivx snapshot, OpenAPI contract, chunk corpus, canonical `task.query.description` queries, untuned RRF defaults (`k = 60`, `w_graph = 0.55`, `w_bm25 = 0.45`), and budgets (`8,000`, `16,000`, `32,000`, `262,144` chars). Seeded and seed-free modes are evaluated separately below.

### 4.1 Seeded Strategies — Controlled Character Budgets (7 Synprivx Tasks)

#### 8,000 Characters / Task

| Strategy | `C / P / M` | Frags (`%`) | Ops | Rel. Diag (`tot`) | Rel. Om (`tot`) | Orph (`val`) | Src% | Chars | `o200k` | `cl100k` | Lat med/p95 (ms) |
| --- | --- | ---: | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| `compact-snippets` (baseline) | `6 / 8 / 11` | `29/70` (41.4%) | `20/20` | `3/3` (43) | `0/1` (0) | `0` (0v) | 30.9% | 52,868 | 17,118 | 16,754 | 11.24 / 19.90 |
| `graph-assisted-chunks` (baseline) | `5 / 1 / 19` | `13/70` (18.6%) | `11/20` | `1/3` (69) | `0/1` (2) | `0` (0v) | 8.6% | 55,522 | 18,117 | 17,797 | 6.16 / 7.32 |
| `graph-filtered-bm25` (source-only) | `11 / 1 / 13` | `28/70` (40.0%) | `0/20` | `0/3` (0) | `0/1` (0) | `0` (0v) | 49.7% | 54,812 | 16,338 | 16,125 | 3.17 / 7.28 |
| `ab-seeded-graph-only-full` | `12 / 1 / 12` | `29/70` (41.4%) | `17/20` | `2/3` (36) | `1/1` (1) | `0` (0v) | 41.2% | 55,675 | 18,751 | 18,480 | 12.92 / 22.28 |
| `ab-seeded-rrf-noexp-noorph-full` | `11 / 2 / 12` | `27/70` (38.6%) | `17/20` | `2/3` (31) | `1/1` (1) | `1` (0v) | 40.3% | 55,771 | 18,905 | 18,631 | 14.66 / 30.60 |
| `ab-seeded-rrf-exp-noorph-full` | `11 / 1 / 13` | `26/70` (37.1%) | `17/20` | `2/3` (33) | `1/1` (1) | `0` (0v) | 40.2% | 55,747 | 18,872 | 18,595 | 14.66 / 23.58 |
| `ab-seeded-rrf-exp-orph-full` | `11 / 1 / 13` | `26/70` (37.1%) | `17/20` | `2/3` (35) | `1/1` (1) | `3` (1v) | 40.0% | 55,825 | 18,921 | 18,645 | 15.86 / 19.00 |
| `ab-seeded-rrf-exp-orph-size-full` | `8 / 3 / 14` | `21/70` (30.0%) | `17/20` | `2/3` (30) | `1/1` (1) | `3` (1v) | 37.6% | 55,738 | 19,179 | 18,895 | 16.70 / 22.09 |
| `ab-seeded-compact-hop0` | `12 / 2 / 11` | `31/70` (44.3%) | `17/20` | `2/3` (30) | `1/1` (1) | `3` (1v) | 46.2% | 55,812 | 17,735 | 17,423 | 14.83 / 17.25 |
| **`ab-seeded-compact-hop1`** | **`12 / 3 / 10`** | **`33/70` (47.1%)** | **`17/20`** | **`2/3` (35)** | **`1/1` (1)** | **`3` (1v)** | **45.2%** | 55,875 | **17,752** | **17,434** | 14.18 / 21.27 |
| `ab-seeded-compact-hop1-size` | `10 / 3 / 12` | `27/70` (38.6%) | `17/20` | `2/3` (35) | `1/1` (1) | `3` (1v) | 43.7% | 55,768 | 17,847 | 17,524 | 11.24 / 18.75 |

#### 16,000 Characters / Task

| Strategy | `C / P / M` | Frags (`%`) | Ops | Rel. Diag (`tot`) | Rel. Om (`tot`) | Orph (`val`) | Src% | Chars | `o200k` | `cl100k` | Lat med/p95 (ms) |
| --- | --- | ---: | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| `compact-snippets` (baseline) | `11 / 9 / 5` | `49/70` (70.0%) | `20/20` | `3/3` (57) | `0/1` (0) | `0` (0v) | 53.6% | 97,153 | 30,314 | 29,787 | 11.87 / 15.41 |
| `graph-assisted-chunks` (baseline) | `13 / 1 / 11` | `32/70` (45.7%) | `20/20` | `3/3` (84) | `1/1` (3) | `0` (0v) | 33.6% | 107,124 | 34,133 | 33,571 | 5.39 / 11.13 |
| `graph-filtered-bm25` (source-only) | `16 / 3 / 6` | `49/70` (70.0%) | `0/20` | `0/3` (0) | `0/1` (0) | `0` (0v) | 55.5% | 99,422 | 29,648 | 29,223 | 4.89 / 6.90 |
| `ab-seeded-graph-only-full` | `13 / 3 / 9` | `37/70` (52.9%) | `20/20` | `2/3` (42) | `1/1` (1) | `0` (0v) | 49.1% | 105,651 | 35,526 | 34,925 | 21.62 / 26.44 |
| `ab-seeded-rrf-noexp-noorph-full` | `16 / 3 / 6` | `48/70` (68.6%) | `20/20` | `2/3` (33) | `1/1` (2) | `2` (0v) | 48.8% | 111,812 | 37,994 | 37,453 | 24.35 / 27.63 |
| `ab-seeded-rrf-exp-noorph-full` | `16 / 3 / 6` | `48/70` (68.6%) | `20/20` | `3/3` (28) | `1/1` (2) | `2` (0v) | 49.2% | 111,881 | 38,047 | 37,533 | 26.55 / 33.54 |
| `ab-seeded-rrf-exp-orph-full` | `16 / 3 / 6` | `48/70` (68.6%) | `20/20` | `3/3` (33) | `1/1` (1) | `4` (1v) | 48.5% | 111,856 | 38,127 | 37,613 | 30.32 / 45.33 |
| `ab-seeded-rrf-exp-orph-size-full` | `16 / 3 / 6` | `49/70` (70.0%) | `20/20` | `3/3` (36) | `1/1` (1) | `6` (1v) | 44.7% | 111,901 | 38,892 | 38,427 | 24.91 / 39.32 |
| `ab-seeded-compact-hop0` | `16 / 3 / 6` | `49/70` (70.0%) | `20/20` | `2/3` (30) | `1/1` (1) | `6` (1v) | 57.2% | 111,141 | 34,828 | 34,270 | 23.94 / 34.03 |
| **`ab-seeded-compact-hop1`** | **`16 / 3 / 6`** | **`48/70` (68.6%)** | **`20/20`** | **`3/3` (40)** | **`1/1` (1)** | **`6` (1v)** | **56.5%** | 111,807 | **35,085** | **34,512** | 23.64 / 31.72 |
| `ab-seeded-compact-hop1-size` | `16 / 3 / 6` | `49/70` (70.0%) | `20/20` | `3/3` (44) | `1/1` (2) | `4` (1v) | 52.1% | 111,842 | 35,768 | 35,230 | 30.36 / 39.32 |

#### 32,000 Characters / Task

| Strategy | `C / P / M` | Frags (`%`) | Ops | Rel. Diag (`tot`) | Rel. Om (`tot`) | Orph (`val`) | Src% | Chars | `o200k` | `cl100k` | Lat med/p95 (ms) |
| --- | --- | ---: | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| `compact-snippets` (baseline) | `11 / 11 / 3` | `55/70` (78.6%) | `20/20` | `3/3` (89) | `0/1` (1) | `0` (0v) | 69.1% | 171,853 | 51,831 | 50,890 | 7.28 / 22.02 |
| `graph-assisted-chunks` (baseline) | `18 / 3 / 4` | `57/70` (81.4%) | `20/20` | `3/3` (102) | `1/1` (3) | `0` (0v) | 45.2% | 185,981 | 59,486 | 58,523 | 20.82 / 41.14 |
| `graph-filtered-bm25` (source-only) | `20 / 3 / 2` | `60/70` (85.7%) | `0/20` | `0/3` (0) | `0/1` (0) | `0` (0v) | 56.8% | 170,177 | 51,032 | 50,244 | 9.65 / 19.35 |
| `ab-seeded-graph-only-full` | `18 / 4 / 3` | `59/70` (84.3%) | `20/20` | `3/3` (62) | `1/1` (1) | `0` (0v) | 55.7% | 179,932 | 60,117 | 59,052 | 38.50 / 64.01 |
| `ab-seeded-rrf-noexp-noorph-full` | `20 / 3 / 2` | `61/70` (87.1%) | `20/20` | `3/3` (25) | `1/1` (1) | `3` (0v) | 56.3% | 223,859 | 74,780 | 73,713 | 32.40 / 45.86 |
| `ab-seeded-rrf-exp-noorph-full` | `20 / 3 / 2` | `61/70` (87.1%) | `20/20` | `3/3` (30) | `1/1` (1) | `3` (0v) | 56.6% | 222,503 | 74,232 | 73,185 | 35.48 / 50.41 |
| `ab-seeded-rrf-exp-orph-full` | `20 / 3 / 2` | `61/70` (87.1%) | `20/20` | `3/3` (28) | `1/1` (1) | `4` (1v) | 56.6% | 223,815 | 74,692 | 73,649 | 30.89 / 48.40 |
| `ab-seeded-rrf-exp-orph-size-full` | `20 / 3 / 2` | `61/70` (87.1%) | `20/20` | `3/3` (25) | `1/1` (3) | `4` (1v) | 53.7% | 223,771 | 75,926 | 74,881 | 30.96 / 57.78 |
| `ab-seeded-compact-hop0` | `20 / 3 / 2` | `61/70` (87.1%) | `20/20` | `3/3` (25) | `1/1` (2) | `5` (1v) | 64.9% | 223,911 | 69,010 | 67,819 | 34.65 / 51.28 |
| **`ab-seeded-compact-hop1`** | **`20 / 3 / 2`** | **`61/70` (87.1%)** | **`20/20`** | **`3/3` (41)** | **`1/1` (1)** | **`5` (1v)** | **64.8%** | 223,838 | **68,982** | **67,791** | 38.40 / 59.94 |
| `ab-seeded-compact-hop1-size` | `20 / 3 / 2` | `61/70` (87.1%) | `20/20` | `3/3` (38) | `1/1` (2) | `5` (1v) | 62.4% | 223,871 | 69,750 | 68,577 | 43.06 / 59.23 |

#### Effectively Uncapped (`262,144` Characters / Task)

| Strategy | `C / P / M` | Frags (`%`) | Ops | Rel. Diag (`tot`) | Rel. Om (`tot`) | Orph (`val`) | Src% | Chars | `o200k` | `cl100k` |
| --- | --- | ---: | ---: | --- | --- | --- | ---: | ---: | ---: | ---: |
| `compact-snippets` (baseline) | `12 / 10 / 3` | `57/70` (81.4%) | `20/20` | `3/3` (175) | `0/1` (3) | `0` (0v) | 72.3% | 223,062 | 67,076 | 65,807 |
| `graph-assisted-chunks` (baseline) | `23 / 2 / 0` | `70/70` (100.0%) | `20/20` | `3/3` (175) | `1/1` (3) | `2` (2v) | 52.4% | 345,955 | 110,514 | 108,943 |
| `graph-filtered-bm25` (source-only) | `22 / 3 / 0` | `68/70` (97.1%) | `0/20` | `0/3` (0) | `0/1` (0) | `2` (2v) | 59.1% | 233,068 | 70,744 | 69,749 |
| `ab-seeded-graph-only-full` | `23 / 2 / 0` | `70/70` (100.0%) | `20/20` | `3/3` (246) | `1/1` (5) | `2` (2v) | 55.6% | 325,741 | 109,173 | 107,220 |
| `ab-seeded-rrf-exp-orph-full` | `23 / 2 / 0` | `70/70` (100.0%) | `20/20` | `3/3` (439) | `1/1` (12) | `28` (7v) | 57.8% | 718,667 | 239,099 | 235,465 |
| **`ab-seeded-compact-hop1`** | **`23 / 2 / 0`** | **`70/70` (100.0%)** | **`20/20`** | **`3/3` (439)** | **`1/1` (12)** | **`28` (7v)** | **64.7%** | 641,248 | **198,991** | **195,427** |

### 4.2 Seed-Free Strategies — Controlled Character Budgets (7 Synprivx Tasks)

| Budget | Strategy | `C / P / M` | Frags (`%`) | Ops | Rel. Diag (`tot`) | Rel. Om (`tot`) | Orph (`val`) | Src% | Chars | `o200k` | `cl100k` | Lat med/p95 (ms) |
| --- | --- | --- | ---: | ---: | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| 8K | `pure-bm25` (source-only) | `6 / 3 / 16` | `17/70` (24.3%) | `0/20` | `0/3` (0) | `0/1` (0) | `4` (1v) | 45.6% | 54,690 | 16,443 | 16,286 | 6.98 / 23.86 |
| 8K | `ab-sf-bm25-only-full` | `8 / 2 / 15` | `21/70` (30.0%) | `1/20` | `0/3` (4) | `0/1` (0) | `5` (1v) | 47.5% | 55,431 | 18,573 | 18,422 | 14.52 / 18.98 |
| 8K | `ab-sf-seeddisc-d1-noorph-full` | `7 / 1 / 17` | `17/70` (24.3%) | `16/20` | `2/3` (27) | `1/1` (1) | `3` (0v) | 33.0% | 55,786 | 19,133 | 18,849 | 12.96 / 57.72 |
| 8K | `ab-sf-seeddisc-d2-noorph-full` | `8 / 1 / 16` | `19/70` (27.1%) | `15/20` | `2/3` (30) | `1/1` (1) | `2` (0v) | 32.9% | 55,789 | 19,110 | 18,821 | 15.97 / 37.39 |
| 8K | `ab-sf-seeddisc-d2-orph-full` | `8 / 1 / 16` | `19/70` (27.1%) | `15/20` | `2/3` (30) | `1/1` (1) | `4` (1v) | 32.1% | 55,819 | 19,153 | 18,869 | 16.33 / 38.01 |
| 8K | **`ab-sf-compact-hop1`** | **`8 / 3 / 14`** | **`21/70` (30.0%)** | **`16/20`** | **`2/3` (33)** | **`1/1` (1)** | **`4` (1v)** | **37.0%** | 55,784 | **18,017** | **17,700** | 14.76 / 61.05 |
| 8K | `ab-sf-compact-hop1-size` | `7 / 2 / 16` | `18/70` (25.7%) | `16/20` | `2/3` (33) | `1/1` (1) | `4` (1v) | 35.0% | 55,818 | 18,105 | 17,776 | 18.48 / 47.33 |
| 16K | `pure-bm25` (source-only) | `13 / 2 / 10` | `37/70` (52.9%) | `0/20` | `0/3` (0) | `0/1` (0) | `5` (1v) | 48.8% | 110,513 | 33,682 | 33,340 | 15.82 / 21.97 |
| 16K | `ab-sf-bm25-only-full` | `13 / 2 / 10` | `37/70` (52.9%) | `2/20` | `0/3` (0) | `0/1` (1) | `5` (1v) | 52.2% | 110,191 | 36,843 | 36,507 | 24.56 / 39.27 |
| 16K | `ab-sf-seeddisc-d1-noorph-full` | `13 / 2 / 10` | `36/70` (51.4%) | `18/20` | `2/3` (26) | `1/1` (1) | `3` (1v) | 43.4% | 111,849 | 38,120 | 37,555 | 21.14 / 68.71 |
| 16K | `ab-sf-seeddisc-d2-noorph-full` | `13 / 2 / 10` | `36/70` (51.4%) | `18/20` | `2/3` (31) | `1/1` (1) | `3` (1v) | 44.0% | 111,796 | 38,039 | 37,502 | 29.89 / 70.56 |
| 16K | `ab-sf-seeddisc-d2-orph-full` | `13 / 2 / 10` | `36/70` (51.4%) | `18/20` | `2/3` (28) | `1/1` (1) | `4` (1v) | 44.0% | 111,769 | 38,023 | 37,487 | 23.47 / 69.59 |
| 16K | **`ab-sf-compact-hop1`** | **`14 / 2 / 9`** | **`40/70` (57.1%)** | **`18/20`** | **`3/3` (50)** | **`1/1` (1)** | **`5` (1v)** | **49.1%** | 111,770 | **35,526** | **34,944** | 29.95 / 45.38 |
| 16K | `ab-sf-compact-hop1-size` | `14 / 2 / 9` | `40/70` (57.1%) | `18/20` | `3/3` (51) | `1/1` (1) | `5` (1v) | 45.4% | 111,810 | 36,041 | 35,433 | 26.23 / 66.09 |
| 32K | `pure-bm25` (source-only) | `18 / 2 / 5` | `53/70` (75.7%) | `0/20` | `0/3` (0) | `0/1` (0) | `12` (2v) | 52.3% | 222,746 | 67,736 | 66,968 | 23.17 / 52.60 |
| 32K | `ab-sf-bm25-only-full` | `19 / 2 / 4` | `55/70` (78.6%) | `0/20` | `0/3` (4) | `0/1` (0) | `12` (2v) | 55.4% | 221,542 | 73,698 | 72,995 | 29.94 / 50.25 |
| 32K | `ab-sf-seeddisc-d1-noorph-full` | `18 / 2 / 5` | `54/70` (77.1%) | `18/20` | `3/3` (28) | `1/1` (1) | `6` (1v) | 51.6% | 223,875 | 75,505 | 74,416 | 45.45 / 126.70 |
| 32K | `ab-sf-seeddisc-d2-noorph-full` | `18 / 2 / 5` | `54/70` (77.1%) | `18/20` | `3/3` (30) | `1/1` (1) | `4` (1v) | 53.0% | 223,874 | 75,145 | 74,028 | 40.69 / 120.77 |
| 32K | `ab-sf-seeddisc-d2-orph-full` | `18 / 2 / 5` | `54/70` (77.1%) | `18/20` | `3/3` (32) | `1/1` (1) | `4` (1v) | 53.0% | 223,924 | 75,144 | 74,025 | 51.74 / 122.32 |
| 32K | **`ab-sf-compact-hop1`** | `18 / 2 / 5` | `54/70` (77.1%) | **`18/20`** | **`3/3` (54)** | **`1/1` (1)** | **`6` (1v)** | **60.7%** | 223,853 | **69,501** | **68,263** | 41.10 / 105.76 |
| 32K | `ab-sf-compact-hop1-size` | `19 / 2 / 4` | `57/70` (81.4%) | `18/20` | `3/3` (51) | `1/1` (1) | `7` (1v) | 58.6% | 223,717 | 70,174 | 68,956 | 43.41 / 122.21 |
| 262K | `pure-bm25` (source-only) | `22 / 3 / 0` | `68/70` (97.1%) | `0/20` | `0/3` (0) | `0/1` (0) | `64` (18v) | 61.7% | 1,205,460 | 365,857 | 362,093 | 6.05 / 609.00 |
| 262K | `ab-sf-bm25-only-full` | `21 / 3 / 1` | `64/70` (91.4%) | `20/20` | `3/3` (454) | `1/1` (12) | `38` (7v) | 59.9% | 726,537 | 237,267 | 234,022 | 23.95 / 44.19 |
| 262K | `ab-sf-seeddisc-d1-noorph-full` | `21 / 3 / 1` | `64/70` (91.4%) | `19/20` | `3/3` (468) | `1/1` (12) | `35` (6v) | 58.3% | 733,486 | 241,181 | 237,704 | 25.59 / 38.50 |
| 262K | `ab-sf-seeddisc-d2-noorph-full` | `22 / 3 / 0` | `68/70` (97.1%) | `19/20` | `3/3` (452) | `1/1` (12) | `33` (6v) | 58.3% | 736,488 | 242,632 | 239,084 | 26.75 / 37.13 |
| 262K | **`ab-sf-compact-hop1`** | **`22 / 3 / 0`** | **`68/70` (97.1%)** | **`19/20`** | **`3/3` (452)** | **`1/1` (12)** | **`33` (6v)** | **65.2%** | 659,072 | **202,569** | **199,097** | 28.23 / 35.65 |

### 4.3 Independent Contribution of Each Ablation Factor

1. **Graph retrieval (`ab-seeded-graph-only-full`):** Provides strong structural precision (`Ops=17/20` at 8K, `20/20` at 16K–32K; `Om=1/1` everywhere; `C=12, Fr=29/70` at 8K), but stalls at 16K (`C=13, Fr=37/70`) because graph order alone ranks structural hubs ahead of task-specific logic chunks and recovers `0` orphan validation schemas at 8K–32K.
2. **Pure BM25 (`pure-bm25` / `ab-sf-bm25-only-full`):** Recovers lexical-only and orphan chunks (`1v` at 8K–16K, `2v` at 32K) without seeds, but collapses on contract/diagnostic/omission grounding (`Ops=0–2/20`, `Diag=0/3`, `Om=0/1` at 8K–32K) and balloons to `1.20M` chars (`365K` tokens) uncapped.
3. **Graph-filtered BM25 (`graph-filtered-bm25`):** Strong source-only ranking (`C=11, Fr=28/70` at 8K; `C=16, Fr=49/70` at 16K; `C=20, Fr=60/70` at 32K), proving that lexical ranking within a graph neighborhood is highly effective — but produces **zero** API operations, diagnostics, omissions, or orphan schemas at 8K–32K.
4. **RRF fusion (`ab-seeded-graph-only-full` → `ab-seeded-rrf-noexp-noorph-full`):** Delivers the largest single evidence jump at 16K (**`C=13 -> 16 (+3)`, `Fr=37 -> 48/70 (+15.7 pp)`**) and improves 32K (`C=18 -> 20`, `Fr=59 -> 61/70`), while keeping `Ops=20/20` and `Om=1/1`. At very tight 8K under `full` metadata, RRF briefly dips (`Fr=29 -> 27`) because verbose `full` metadata limits chunk slots; enabling compact metadata reverses this completely (`Fr=33/70`, beating graph-only by `+4` fragments).
5. **Automatic seed discovery (seed-free: `ab-sf-bm25-only-full` → `ab-sf-seeddisc-d1-noorph-full`):** Single largest driver of structural grounding in seed-free mode: `Ops` jumps **`1/20 -> 16/20`** at 8K and **`2/20 -> 18/20`** at 16K (`0/20 -> 18/20` at 32K); `Diag` jumps **`0/3 -> 2/3`** at 8K–16K (`0/3 -> 3/3` at 32K); `Om` jumps **`0/1 -> 1/1`** at all budgets.
6. **Graph expansion (`noexp` → `exp` seeded; `d1` → `d2` seed-free):** In seeded mode at 16K, improves `Diag` (`2/3 -> 3/3`) while preserving `C=16, Fr=48/70`. In seed-free mode, `d2` beats `d1` at 8K (`C=7->8, Fr=17->19`) and uncapped (`C=21->22, Fr=64->68`, eliminating the last missing requirement).
7. **Orphan rescue (`noorph` → `orph`):** Reliably rescues inline validation-schema orphans (`0v -> 1v` at 8K, 16K, and 32K in seeded mode, and `0v -> 1v` at 8K in seed-free mode) with zero regression to complete evidence, operations, or omissions.
8. **`rank-first` vs. `size-aware` packing:** `rank-first` strictly wins at tight 8K (`C=12, Fr=33/70` vs. `C=10, Fr=27/70` compact seeded; `C=8, Fr=21/70` vs. `C=7, Fr=18/70` compact seed-free) and preserves higher source share (`+1.5` to `+4.4 pp`) and lower token cost at every budget. `size-aware` only gains `+1` fragment at seeded 16K (`49` vs. `48`) and `+3` fragments at seed-free 32K (`57` vs. `54`) at the cost of hurting 8K completeness and increasing metadata fragmentation. **`rank-first` is the clear default.**
9. **Compact hybrid metadata (`full` → `compact`):** Simultaneously cuts tokens (`-15.9%` to `-18.2%` serialization-only; `-5.9%` to `-8.6%` repacked) AND increases evidence at tight budgets (seeded 8K `C=11->12, Fr=26->33/70`; seed-free 16K `C=13->14, Fr=36->40/70`), boosting source share by **`+5.2` to `+8.7 pp`**.

### 4.4 Matched-Token-Budget Comparison (`o200k_base`)

Because different formats have different characters-per-token ratios (hex hashes tokenize densely), we binary-searched each strategy's per-task character budget so every task stayed strictly under **`<= 2,500` `o200k_base` tokens** (total `<= 17,500`) and **`<= 5,000` `o200k_base` tokens** (total `<= 35,000`):

#### Target: `<= 2,500` `o200k_base` Tokens / Task (`<= 17,500` Total)

| Strategy | Mode | `C / P / M` | Frags (`%`) | Ops | Rel. Diag | Rel. Om | Src% | Total Chars | `o200k` | `cl100k` |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`ab-seeded-compact-hop1`** | Seeded | **`12 / 3 / 10`** | **`32/70` (45.7%)** | **`17/20`** | `2/3` | **`1/1`** | **45.3%** | 54,710 | 17,376 | 17,065 |
| `graph-filtered-bm25` | Seeded (source-only) | `11 / 1 / 13` | `28/70` (40.0%) | `0/20` | `0/3` | `0/1` | 51.8% | 56,364 | 16,677 | 16,451 |
| `ab-seeded-rrf-exp-orph-full` | Seeded (full `0.1.0`) | `8 / 2 / 15` | `19/70` (27.1%) | `16/20` | `2/3` | `1/1` | 39.4% | 51,000 | 17,286 | 17,029 |
| `ab-sf-compact-hop1` | Seed-free | `8 / 2 / 15` | `20/70` (28.6%) | `15/20` | `2/3` | `1/1` | 37.0% | 54,084 | 17,428 | 17,123 |
| `pure-bm25` | Seed-free (source-only) | `7 / 2 / 16` | `19/70` (27.1%) | `0/20` | `0/3` | `0/1` | 45.4% | 55,905 | 16,850 | 16,688 |
| `compact-snippets` | Seeded (baseline) | `5 / 8 / 12` | `25/70` (35.7%) | `20/20` | `3/3` | `0/1` | 31.5% | 52,380 | 16,842 | 16,466 |
| `graph-assisted-chunks` | Seeded (baseline) | `5 / 1 / 19` | `13/70` (18.6%) | `5/20` | `1/3` | `0/1` | 9.1% | 52,796 | 17,285 | 16,991 |

#### Target: `<= 5,000` `o200k_base` Tokens / Task (`<= 35,000` Total)

| Strategy | Mode | `C / P / M` | Frags (`%`) | Ops | Rel. Diag | Rel. Om | Src% | Total Chars | `o200k` | `cl100k` |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`ab-seeded-compact-hop1`** | Seeded | **`16 / 3 / 6`** | **`48/70` (68.6%)** | **`20/20`** | **`3/3`** | **`1/1`** | **56.7%** | 111,534 | 34,945 | 34,384 |
| `graph-filtered-bm25` | Seeded (source-only) | `16 / 3 / 6` | `48/70` (68.6%) | `0/20` | `0/3` | `0/1` | 55.7% | 103,675 | 30,898 | 30,455 |
| `ab-seeded-rrf-exp-orph-full` | Seeded (full `0.1.0`) | `15 / 3 / 7` | `43/70` (61.4%) | `20/20` | `2/3` | `1/1` | 48.7% | 102,920 | 34,891 | 34,436 |
| `ab-sf-compact-hop1` | Seed-free | `13 / 2 / 10` | `38/70` (54.3%) | `18/20` | `3/3` | `1/1` | 49.0% | 109,964 | 34,946 | 34,373 |
| `graph-assisted-chunks` | Seeded (baseline) | `13 / 1 / 11` | `32/70` (45.7%) | `20/20` | `3/3` | `1/1` | 33.3% | 105,026 | 33,405 | 32,848 |
| `pure-bm25` | Seed-free (source-only) | `12 / 2 / 11` | `34/70` (48.6%) | `0/20` | `0/3` | `0/1` | 49.8% | 114,016 | 34,691 | 34,325 |
| `compact-snippets` | Seeded (baseline) | `11 / 9 / 5` | `49/70` (70.0%) | `20/20` | `3/3` | `0/1` | 52.9% | 95,030 | 29,647 | 29,094 |

**Matched-token takeaway:** At equal token cost (`<= 2,500` tokens/task), `ab-seeded-compact-hop1` outperforms F6.5b `full` hybrid by **`+4` complete requirements and `+13` fragments (`+18.6 pp`)** and beats every baseline in the repository. At `<= 5,000` tokens/task, it matches source-only `graph-filtered-bm25` (`C=16, Fr=48/70`) while additionally retaining **100% of API operations (`20/20`), 100% of relevant diagnostics (`3/3`), and 100% of relevant omissions (`1/1`)**.

### 4.5 Independently Defined Synthetic Multi-Feature Fixture Suite

To guard against overfitting to Synprivx, we evaluated four modes on an independent 3-task synthetic multi-feature React/OpenAPI codebase (checkout + coupon schema + 1-hop helper diagnostic, dynamic admin transition omission, and seed-free orphan schema discovery, with an unrelated `warehouseRackSchema` decoy):

| Mode | Tasks | Frags (`%`) | Ops | Rel. Diag | Rel. Om | Rel. Orphans | Forbidden Decoys | Total Chars | `o200k` | Integrity Failures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `syn-graph-only` | 2 (seeded) | `6/7` (85.7%) | `1` | `1` | `1` | `0` | `0` | 5,274 | 1,814 | 0 |
| `syn-rrf-no-orph-full` | 3 | `11/11` (100.0%) | `2` | `1` | `1` | `2` | `1` | 11,351 | 3,965 | 0 |
| `syn-rrf-orph-full` | 3 | `11/11` (100.0%) | `2` | `1` | `1` | `2` | `1` | 11,434 | 3,994 | 0 |
| **`syn-compact-hop1`** | **3** | **`11/11` (100.0%)** | **`2`** | **`1`** | **`1`** | **`2`** | `1` | 11,348 | **3,610** | **0** |

**Honest note on `forbiddenOrphansIncluded = 1`:** In the small 10-file synthetic fixture under a generous `4,000`-char per-task budget, `warehouseRackSchema` matched the generic BM25 term `"schema"` and fit into leftover budget space after all relevant chunks were already packed (`11/11` fragments matched). This confirms an honest limitation: BM25 will backfill leftover budget with lexically-matching unrelated chunks when the budget exceeds the relevant neighborhood size.

---

## 5. Test Stability Investigation and Hardening

### 5.1 Root-Cause Evidence: Isolated vs. Uncapped Default vs. Bounded Workers

Host hardware: `Intel(R) Core(TM) i7-9850H CPU @ 2.60GHz` (**6 physical cores / 12 logical hyperthreads**, `os.availableParallelism() === 12`).

#### Repeated Isolated Runs (3× Each — Zero Algorithmic Regressions)

| Test File | Tests | Pass Rate | Run 1 (ms) | Run 2 (ms) | Run 3 (ms) | Notes |
| --- | ---: | --- | ---: | ---: | ---: | --- |
| `packages/context/src/compact.test.ts` | 14 | **3/3 (100%)** | 7,896 | 8,978 | 9,377 | `ts-morph` fixture scans |
| `packages/context/src/optimization.test.ts` | 14 | **3/3 (100%)** | 1,604 | 1,358 | 1,365 | Includes `< 200ms` latency assertion (`line 346`), passes cleanly |
| `packages/core/src/chunks.test.ts` | 8 | **3/3 (100%)** | 12,314 | 12,099 | 13,513 | Includes full read-only `ts-morph` scan of `/home/devuser/Desktop/example-eval-app` |
| `packages/core/src/chunk-graph-index.test.ts` | 5 | **3/3 (100%)** | 13,184 | 10,998 | 12,562 | Includes full read-only `ts-morph` scan of `/home/devuser/Desktop/example-eval-app` |

#### Repeated Full-Suite Runs (34 Test Files, 326 Tests)

| Configuration | Pass Rate | Run 1 | Run 2 | Run 3 | Failure Cause |
| --- | --- | --- | --- | --- | --- |
| **Uncapped Vitest default** (`~11–12` workers on 6 physical cores) | **1/3 (33%)** | `40.28s` PASS | `44.55s` **FAIL** | `46.73s` **FAIL** | `packages/core/src/chunks.test.ts` Synprivx test timed out at `30,000ms` (2/3 runs) |
| CLI `--maxWorkers=4` | **3/3 (100%)** | `55.98s` PASS | `54.02s` PASS | `58.63s` PASS | None |
| CLI `--maxWorkers=2` | **3/3 (100%)** | `75.16s` PASS | `72.83s` PASS | `73.56s` PASS | None |
| **Configured `vitest.config.ts` (`boundedMaxWorkers = 4`)** | **3/3 (100%)** | `45.34s` PASS | `47.24s` PASS | `50.05s` PASS | None |

### 5.2 Diagnosis and Supported Configuration

- **Diagnosis:** Pure **CPU oversubscription / contention**, not an algorithmic regression or broken assertion. Under uncapped default concurrency, Vitest spawns ~11–12 workers on 6 physical cores, running multiple heavy `ts-morph` TypeScript programs (including two full 66-file read-only Synprivx scans in `chunks.test.ts` and `chunk-graph-index.test.ts`) plus CLI/MCP child processes simultaneously. Under >2× physical-core oversubscription and L3 cache thrashing, a ~10–12s `ts-morph` test stretches >3× past `30,000ms`, and the wall-clock `< 200ms` assertion in `optimization.test.ts:346` risks thread preemption.
- **Supported Configuration (`vitest.config.ts`):**
  ```ts
  const boundedMaxWorkers = Math.max(1, Math.min(4, Math.floor(os.availableParallelism() / 2)));
  ```
  This keeps Vitest workers within physical core count (`4` on 8–12+ logical-core machines, `2` on 4-core CI runners, `1` on 2-core CI runners).
- **Hardening invariants verified:**
  - `testTimeout: 30_000` and `hookTimeout: 30_000` **unchanged**.
  - Zero assertions weakened (including `optimization.test.ts` `< 200ms` check).
  - Zero tests skipped.
  - `pnpm build`, `pnpm lint`, `pnpm typecheck`, and 3/3 consecutive `pnpm vitest run` full-suite runs (`34/34` files, `326/326` tests) all pass cleanly.

---

## 6. Remaining Limitations, Recommended Defaults, and Live MCP Readiness Assessment

### 6.1 Remaining Limitations

1. **Tight 8K Diagnostic Budget Pressure:** On `saved-bookmark-removal` at 8K (`ab-seeded-compact-hop1`), `savedLibrary.ts:16` is in scope under 1-hop scoping but is still omitted by the diagnostic soft cap (`2/3` at 8K vs. `3/3` at 16K and `<= 5,000` matched tokens).
2. **BM25 Tail Backfill at Large/Uncapped Budgets:** Because BM25 scores any chunk sharing generic terms (e.g., `"schema"`, `"content"`), uncapped `262K` hybrid returns `641K` chars (`199K` tokens) and `12` total omissions (`1` relevant + `11` non-relevant tail matches), and the generous-budget synthetic fixture packed 1 unrelated `warehouseRackSchema` decoy. Production callers should always supply an explicit character budget (`16,000`–`32,000` chars).
3. **Seed-Free Gap on Contract-Change Tasks:** Seed-free `ab-sf-compact-hop1` reaches `18/20` ops and `C=14, Fr=40/70` at 16K vs. seeded `20/20` ops and `C=16, Fr=48/70` — primarily because explicit OpenAPI operation seeds (`DELETE /api/example/bookmarks/{contentId}`) directly anchor reverse-dependent graph traversal that free-text queries approximate less precisely.
4. **Pure Lexical Vocabulary Mismatch:** Without embeddings, queries phrased with synonyms that share no identifier or comment tokens with the target symbol rely on graph seeds/expansion rather than lexical recall.
5. **Latency Tail in Seed-Free Mode:** Median per-task latency is `14–38 ms` (seeded) and `15–41 ms` (seed-free), with seed-free p95 reaching `45–106 ms` at 16K–32K due to multi-seed expansion and repeated JSON sizing during greedy packing (still well under interactive MCP budgets, though incremental size accounting could trim this further later).
6. **Frontend-Only Scope:** Backend handlers (such as `ev-contract-backend-handler` on `api-contract-changes`) remain intentionally outside `@fssync/react-analyzer`'s scope.

### 6.2 Recommended Experimental Hybrid Defaults (Untuned, Evidence-Backed)

| Parameter | Recommended Default | Evidence Basis |
| --- | --- | --- |
| `representation` | `'compact'` (`0.2.0-experimental-compact` + internal `HybridContextIntegrityReceipt`) | `-15.9%` to `-18.2%` serialization-only `o200k` tokens; `+4` complete / `+13` frags at `<= 2,500` matched tokens; `0` integrity failures |
| `packingPolicy` | `'rank-first'` | Strictly outperforms `'size-aware'` at 8K (`+2` complete, `+6` frags) with higher source share and lower token cost across all budgets |
| `diagnosticScopeHops` | `1` (`maxOneHopDiagnostics: 6`) | Recovers `3/3` relevant diagnostics at 16K in both seeded & seed-free modes while emitting 30–52% fewer total diagnostics than existing baselines |
| `rrfK` / weights | `k = 60`, `w_graph = 0.55`, `w_bm25 = 0.45` | Standard textbook untuned RRF defaults; no benchmark-specific tuning required |
| `orphanPreservation` | Enabled (`maxReservedOrphans: 2`) | Consistently rescues validation-schema orphans (`0v -> 1v`) without hurting complete evidence or contract recall |
| `characterBudget` (recommended operating point) | `16,000` chars (`~5,000` `o200k` tokens/task) for standard tasks; `8,000` (`~2,500` tokens) for tight budgets; `32,000` (`~9,850` tokens) for deep multi-file refactors | `16K` achieves `C=16/25, Fr=48/70, Ops=20/20, Diag=3/3, Om=1/1, Src=56.5%` in `~24 ms` median |

### 6.3 Readiness Assessment: Controlled Live MCP Benchmark Before Embeddings

**Verdict: READY (Proceed to controlled live MCP benchmark before embeddings, upon approval).**

Why hybrid deterministic retrieval is ready for a live controlled MCP evaluation *before* adding embeddings:

1. **Offline Quality Gate Met Across Every Dimension:** At `16K` (`<= 5,000` `o200k` tokens/task), `ab-seeded-compact-hop1` achieves `100%` OpenAPI operation retention (`20/20`), `100%` relevant diagnostic retention (`3/3`), `100%` relevant omission retention (`1/1`), `68.6%` fragment recall (`48/70`), and `16/25` complete evidence requirements (`+5` complete over `compact-snippets` and `+3` over `graph-assisted-chunks`), while leading all strategies at tight `<= 2,500` tokens/task (`C=12, Fr=32/70`).
2. **Integrity, Freshness, and Determinism Hardened:** `0` integrity failures and `0` determinism failures across 504+ controlled runs; fail-closed receipt verification prevents silent corruption or stale-source serving.
3. **Sub-50ms Latency & Clean Test Suite:** Median retrieval latency is `14–38 ms` per task; the full monorepo test suite passes `3/3` consecutive runs with zero flaky failures.
4. **Why Benchmark Live MCP Before Embeddings:** Running a paired live MCP evaluation (e.g., standard file-search/baseline MCP vs. opt-in compact hybrid MCP on frozen tasks) will establish whether remaining errors in real agent sessions stem from **lexical vocabulary mismatch** (justifying embeddings) vs. **multi-turn tool orchestration / backend-scope limits** (which embeddings would not fix). That empirical signal should gate any embedding or vector-index investment.

**Constraints Honored:** No embeddings or vector DB added; no external AI calls or live benchmarks run; no production MCP (`apps/mcp-server`) or production compact serializer (`packages/context/src/compact.ts`) modified; no benchmark-specific ranking rules introduced; no existing datasets, historical F6.4b/F6.5a/F6.5b artifacts, or Synprivx files modified; no new external dependencies installed; no commits, pushes, merges, or deployments performed.
