# F6.3 — Evidence Compression and Context Budget Optimization

This iteration optimizes `@fssync/context` payload density, category-aware budget retention, and budget-fitting complexity against the frozen F6.2b evaluation harness, and adds an optional local offline BPE payload tokenizer in `@fssync/eval`.

- Base checkpoint: `5bd8416401107a220d5378ce6685e8ba85443f91`
- Branch: `feature/context-budget-optimization`
- Frozen target repository: Synprivx at `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (unchanged)
- OpenAPI artifact: Z2.7 contract (`3.1.1`, 37 operations, SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`)
- Frozen dataset: `synprivx-f6-2-v1` (`1.0.0`, 6 tasks, relevance labels unchanged)

## 0. Evaluation correctness fix (F1 zero-value semantics)

In F6.2b, `computeCutoffs` in `packages/eval/src/metrics.ts` returned `f1AtK: null` whenever `precisionAtK + recallAtK === 0`. When a task has a non-empty relevance set (`relevantSet.size > 0`), both precision (`0`) and recall (`0`) are defined, so F1 must be `0`, reserving `null` strictly for undefined metrics (`relevantSet.size === 0`).

This correction was applied equally to both the frozen F6.2b baseline measurement and F6.3 optimized evaluation, and covered by unit tests in `packages/eval/src/eval.test.ts`.

## 1. Evidence and provenance compression (`contextVersion: '2.0.0'`)

### Size breakdown before vs. after (uncapped Synprivx envelopes)

Measuring the F6.1 (`contextVersion: '1.0.0'`) serialized payload across all six Synprivx tasks showed that inline `nodes[].provenance` (`path` node objects + full `edges` + duplicated `evidence` strings) accounted for **40.2%–63.5%** of total envelope characters, with `relationships` adding another **11.9%–20.3%** (repeating 75–115 char node IDs and `usedBy` arrays on every edge).

| Task                           | v1.0.0 Chars | v2.0.0 Chars | Char Delta | v1.0.0 `o200k_base` Tokens | v2.0.0 `o200k_base` Tokens | Token Delta |
| ------------------------------ | -----------: | -----------: | ---------: | -------------------------: | -------------------------: | ----------: |
| `explore-search-pagination`    |      136,554 |       52,459 |     -61.6% |                     37,007 |                     16,356 |      -55.8% |
| `saved-bookmark-removal`       |      119,770 |       46,611 |     -61.1% |                     32,053 |                     14,368 |      -55.2% |
| `concurrent-mutation-rollback` |       27,984 |       12,015 |     -57.1% |                      7,382 |                      3,348 |      -54.6% |
| `auth-cache-isolation`         |       81,559 |       48,998 |     -39.9% |                     21,045 |                     13,512 |      -35.8% |
| `reader-bookmark-sync`         |       62,177 |       23,045 |     -62.9% |                     16,668 |                      6,986 |      -58.1% |
| `api-contract-changes`         |       78,483 |       28,464 |     -63.7% |                     21,013 |                      8,287 |      -60.6% |
| **Mean (6 tasks)**             |   **84,421** |   **35,265** | **-58.2%** |                 **22,528** |                 **10,476** |  **-53.5%** |

Uncapped section breakdown on `explore-search-pagination`:

| Section                      |                                    v1.0.0 Chars |              v2.0.0 Chars |
| ---------------------------- | ----------------------------------------------: | ------------------------: |
| Nodes (core + provenance)    | 97,261 (16,445 core + 80,816 inline provenance) |                    26,783 |
| Relationships                |                                          27,696 |                     8,568 |
| Deduplicated `evidence` pool |                      — (duplicated 331× inline) | 5,784 (88 unique strings) |
| API operations               |                                           1,638 |                     1,638 |
| Diagnostics                  |                                           7,270 |                     7,035 |
| Analysis omissions           |                                               2 |                         2 |
| Metadata                     |                                           2,687 |                     2,649 |

### Schema decision

- `graphSchemaVersion` remains **`1.1.0`** (unchanged).
- `contextVersion` is bumped from **`1.0.0`** to **`2.0.0`** to explicitly version the normalized reference layout:
  - Top-level `evidence: Record<string, string>` stores each unique redacted evidence string once under a deterministic content-derived `ev:<8-hex>` key (SHA-256 prefix with deterministic `-2` collision fallback). Only evidence referenced by retained relationships or diagnostics is emitted.
  - Each `ContextNode` carries a stable short `ref` (`n:<6-hex>` derived from `node.id`) alongside its canonical `id`, `type`, `name`, `filePath`, and `location`.
  - Each `ContextRelationship` carries a stable `id` (`rel:<8-hex>`), `sourceRef`, `targetRef`, `type`, and `evidenceIds` (omitting derived `usedBy`, which is reconstructed directly from `nodes[].provenance`).
  - Each `ContextProvenance` entry stores `{ seedRef, direction, distance, relationshipIds }` instead of duplicating ancestor node objects and full edge/evidence payloads.
  - Each `ContextDiagnostic` stores `classificationEvidenceIds` referencing `envelope.evidence`.
- Consumer reconstruction and integrity helpers are exported from `@fssync/context`: `resolveNodeProvenance`, `resolveRelationship`, `resolveRelationshipEvidence`, `resolveDiagnosticEvidence`, and `validateEnvelopeIntegrity`.
- All 24 Synprivx benchmark envelopes (`6 tasks × 4 budgets`) pass `validateEnvelopeIntegrity` with `0` errors (no dangling refs, no orphaned evidence or relationships, continuous provenance chains from seed to node).

## 2. Category-aware budget allocation

F6.3 replaces F6.1's distance-only drop rule ("drop all diagnostics first, then drop farthest retrieved nodes regardless of kind") with a generic, domain-grounded structural priority model based solely on `@fssync/graph` node types, edge types, diagnostic classifications, and symbol-span ownership. No Synprivx symbol names, endpoint paths, task IDs, or evaluation labels appear in production retrieval.

### Node priority tiers (propagated bottom-up along the acyclic BFS provenance DAG)

| Priority | Category                                                                                                                                                                        |
| -------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|        7 | Resolved `seed` and `ambiguous-match` nodes (never dropped except impossible budgets)                                                                                           |
|        6 | Contract-bearing nodes (`API_OPERATION`, `DTO`, `API_CALL`)                                                                                                                     |
|        5 | Provenance ancestors supporting a contract-bearing node, plus `distance <= 1` owner nodes of co-protected direct symbol-owned `unresolved-local` diagnostics (up to 3 per task) |
|        4 | Distant (`distance >= 2`) or excess symbol-owned `unresolved-local` diagnostic owners and their ancestors                                                                       |
|        3 | Behavioral symbols (`REACT_HOOK`, `FUNCTION`, and `REACT_COMPONENT` reached via non-`RENDERS` edges such as `USES_HOOK`, `CALLS`, `REFERENCES`, `ENCLOSED_BY`)                  |
|        2 | Non-leaf `REACT_COMPONENT` reached via `RENDERS` (has downstream retrieved children)                                                                                            |
|        1 | Container / test nodes (`MODULE`, `TEST`)                                                                                                                                       |
|        0 | Leaf presentational `REACT_COMPONENT` reached solely via `RENDERS` with no downstream retrieved children and no `unresolved-local` diagnostic                                   |

Within each tier, nodes rank by shorter `distance`, then `TYPE_RANK`, then lexicographical `id`.

### Deterministic 9-phase drop plan

1. Non-`unresolved-local` diagnostics (`framework-boundary` → `external-boundary` → `unsupported-pattern` → `unknown`)
2. `analysisOmissions`
3. Low-priority retrieved nodes (priorities `0..2`: leaf renders, modules/tests, non-leaf renders), peeled as safe leaves
4. File-owned `unresolved-local` diagnostics
5. Peripheral behavioral retrieved nodes (priority `3`), peeled as safe leaves
6. Distant or excess symbol-owned `unresolved-local` diagnostics (beyond the co-protected direct cap of 3)
7. Distant `unresolved-local` owner nodes (priority `4`)
8. Co-protected contract-path nodes (priorities `5..6`) and the protected direct (`ownerDistance <= 1`, cap 3) symbol-owned `unresolved-local` diagnostics
9. Remaining `operations` contracts (non-seed operations first, then seed operations)

Capping co-protected direct `unresolved-local` diagnostics at 3 prevents either failure mode: many diagnostics in a noisy file cannot starve API operations, and multiple API operations cannot wipe out direct `unresolved-local` diagnostics to zero.

## 3. Efficient budget fitting (`fit()`)

F6.1 re-materialized, re-scanned all global diagnostics and spans, and re-serialized the full envelope after every single dropped item ($O(D \cdot (N + E + G))$ plus $2D$–$3D$ `JSON.stringify` + `TextEncoder` calls).

F6.3 precomputes once per assembly:

- Stable content-derived `n:`, `ev:`, and `rel:` IDs (redacted prior to SHA-256 hashing) and uncapped relationship/operation/omission totals.
- File-indexed diagnostic and symbol-span tables (`buildDiagnosticIndex`), avoiding global rescans.
- Bottom-up DAG priority propagation and $O(N \log N + P)$ min-heap safe-leaf topological peeling (`peelRetrievedNodes`), guaranteeing every prefix of dropped nodes keeps the remaining graph 100% provenance-closed.
- **Interval-partitioned binary search (`fit()`):** Because dropping a short-ID inner node that owns surviving diagnostics inside a longer enclosing span can temporarily increase serialized bytes (`ownerNodeId` fallback), `findPotentialBumpSteps()` identifies any step where worst-case diagnostic `ownerNodeId` growth could offset node removal and partitions `[1, K]` into provably monotonically non-increasing intervals. Searching intervals in ascending order and binary-searching the first fitting interval guarantees the exact smallest valid prefix (matching exhaustive prefix search) in $O(B + \log K)$ serializations ($B = 0$ on all six Synprivx tasks, typically 7–9 `seal()` calls instead of 150–250), using `Buffer.byteLength(text, 'utf8')` for exact UTF-8 byte enforcement.

## 4. Optional eval-only tokenizer

`@fssync/eval` adds an optional offline BPE payload tokenizer (`createLocalBpeTokenizer` using `gpt-tokenizer@4.1.2`, supporting `o200k_base` and `cl100k_base`) via `--tokenizer o200k_base`. Production packages (`@fssync/context`, `@fssync/core`, `@fssync/mcp-server`, `@fssync/cli`) do not depend on any tokenizer.

**Tokenizer limitations:**

- Counts measure only exact BPE tokens of the serialized JSON context payload under the named encoding (`o200k_base`).
- Payload token counts are **not** equivalent to Cursor or provider-billed end-to-end prompt token usage (which includes system prompts, tool schemas, chat history, provider-specific tokenizers, and caching).
- No fixed characters-per-token heuristic is used, no external API is called, and no coding-accuracy or end-to-end cost reduction is claimed.

## 5. Benchmark comparison (F6.2b baseline vs. F6.3 optimized)

Command:

```bash
pnpm fssync-eval -- \
  --project /path/to/synprivx \
  --config /tmp/example-eval-app-z27-fssync.config.json \
  --output-json /tmp/f6-3-optimized-benchmark.json \
  --output-md /tmp/f6-3-optimized-benchmark.md \
  --warmup 3 \
  --runs 20 \
  --tokenizer o200k_base
```

### Acceptance criteria at 16,000 characters

| Criterion (16,000 chars)         |      F6.2b Baseline |     Target |         F6.3 Actual | Result |
| -------------------------------- | ------------------: | ---------: | ------------------: | ------ |
| Relevant API operations retained |              `5/12` | `>= 10/12` |         **`12/12`** | Pass   |
| Relevant diagnostics retained    |               `0/3` |   `>= 2/3` |           **`2/3`** | Pass   |
| Mean budget retention ratio      |             `0.398` | `>= 0.600` |         **`0.763`** | Pass   |
| Micro snapshot recall            |             `0.364` | `>= 0.550` | **`0.750`** (33/44) | Pass   |
| Aggregate median latency         | `64.67 ms` (~72 ms) | `<= 15 ms` |       **`4.82 ms`** | Pass   |
| Discovery evidence coverage      |             `1.000` |    `1.000` |         **`1.000`** | Pass   |
| Uncapped micro snapshot recall   |             `1.000` |    `1.000` | **`1.000`** (44/44) | Pass   |

### Aggregate comparison across all four budgets

| Strategy                |      Budget |  Disc MRR |       P@5 |      P@10 | Disc P@10 |      R@10 | Disc R@10 |   Micro R | Micro Snap R | Disc Evid | Budget Ret |  Ops Kept | Diags Kept |      Chars | `o200k_base` Payload Tokens | Median ms |
| ----------------------- | ----------: | --------: | --------: | --------: | --------: | --------: | --------: | --------: | -----------: | --------: | ---------: | --------: | ---------: | ---------: | --------------------------: | --------: |
| Legacy graph + impact   |    uncapped |     0.337 |     0.467 |     0.300 |     0.167 |     0.364 |     0.281 |     0.556 |        0.682 |     1.000 |      1.000 |      5/12 |        3/3 |     65,136 |                      15,070 |     0.880 |
| Baseline (F6.2b / F6.1) |       8,000 |     0.167 |     0.456 |     0.456 |     0.167 |     0.218 |     0.033 |     0.204 |        0.250 |     1.000 |      0.275 |      5/12 |        0/3 |      7,002 |                       1,773 |    64.635 |
| **Optimized (F6.3)**    |   **8,000** | **0.422** | **0.533** | **0.402** | **0.234** | **0.372** | **0.220** | **0.352** |    **0.432** | **1.000** |  **0.470** |  **7/12** |    **1/3** |  **7,696** |                   **2,171** | **3.833** |
| Baseline (F6.2b / F6.1) |      16,000 |     0.283 |     0.400 |     0.355 |     0.202 |     0.318 |     0.163 |     0.296 |        0.364 |     1.000 |      0.398 |      5/12 |        0/3 |     14,994 |                       3,981 |    64.665 |
| **Optimized (F6.3)**    |  **16,000** | **0.450** | **0.567** | **0.433** | **0.300** | **0.490** | **0.420** | **0.611** |    **0.750** | **1.000** |  **0.763** | **12/12** |    **2/3** | **15,072** |                   **4,470** | **4.821** |
| Baseline (F6.2b / F6.1) |      32,000 |     0.296 |     0.400 |     0.317 |     0.150 |     0.384 |     0.252 |     0.444 |        0.545 |     1.000 |      0.596 |      5/12 |        1/3 |     30,700 |                       8,318 |    65.555 |
| **Optimized (F6.3)**    |  **32,000** | **0.450** | **0.567** | **0.433** | **0.300** | **0.490** | **0.420** | **0.815** |    **1.000** | **1.000** |  **1.000** | **12/12** |    **3/3** | **26,496** |                   **8,010** | **4.823** |
| Baseline (F6.2b / F6.1) |     262,144 |     0.296 |     0.400 |     0.317 |     0.150 |     0.384 |     0.252 |     0.815 |        1.000 |     1.000 |      1.000 |     12/12 |        3/3 |     84,421 |                      22,528 |     2.538 |
| **Optimized (F6.3)**    | **262,144** | **0.450** | **0.567** | **0.433** | **0.300** | **0.490** | **0.420** | **0.815** |    **1.000** | **1.000** |  **1.000** | **12/12** |    **3/3** | **35,265** |                  **10,476** | **3.031** |

**Fixed-budget payload token density note:** At the fixed `16,000`-character budget, mean `o200k_base` payload tokens increased from `3,981` (F6.2b) to `4,470` (`+489` tokens / `+12.3%`) even though mean characters stayed near ~15k (`14,994` → `15,072`). This occurs because v2.0.0 packs substantially more distinct symbols, contracts (`12/12` vs `5/12`), diagnostics (`2/3` vs `0/3`), and higher-entropy hex reference tokens (`n:`, `rel:`, `ev:`) into the same character cap rather than repetitive path prose (`3.37` vs `3.77` chars/token). At equivalent information retention (parity with baseline@32k) and uncapped runs, `o200k_base` payload tokens drop by **49.7%** (`8,318` → `4,188`) and **53.5%** (`22,528` → `10,476`), respectively. Tokenizer execution is performed strictly after `measureStrategy()` and is excluded from all reported retrieval latencies.

### Smallest F6.3 budget retaining every relevant unit kept by baseline at 32,000 characters

Every reported parity budget below is **exact to 1 character** (verified `passesAtB === true` and `passesAtBMinus1 === false` for all six tasks) and requires retaining a **superset of every individual relevant unit** retained by the F6.2b baseline at 32,000 characters (not merely an equal count).

| Task                           | Baseline @ 32k Relevant Units | Baseline @ 32k Chars (`o200k_base` Tokens) |     Exact F6.3 Min Parity Budget | F6.3 Chars (`o200k_base` Tokens) | F6.3 Relevant Units Retained at Parity Budget |
| ------------------------------ | ----------------------------: | -----------------------------------------: | -------------------------------: | -------------------------------: | --------------------------------------------: |
| `explore-search-pagination`    |                             2 |                             31,897 (8,657) |                           22,162 |                   22,162 (6,901) |                                         **8** |
| `saved-bookmark-removal`       |                             2 |                             31,836 (8,760) |                           14,959 |                   14,959 (4,549) |                                         **7** |
| `concurrent-mutation-rollback` |                             5 |                             27,983 (7,381) |                            8,200 |                    8,200 (2,240) |                                         **5** |
| `auth-cache-isolation`         |                             7 |                             30,840 (8,741) |                           18,005 |                   18,005 (5,258) |                                         **7** |
| `reader-bookmark-sync`         |                             5 |                             30,418 (8,205) |                           12,800 |                   12,800 (3,868) |                                         **6** |
| `api-contract-changes`         |                             3 |                             31,224 (8,163) |                            7,994 |                    7,994 (2,313) |                                         **3** |
| **Mean / Uniform**             |                  **24 total** |                    **30,700 (8,318) mean** | **22,162 uniform** (14,020 mean) |          **14,020 (4,188) mean** |                                  **36 total** |

### Per-task regressions and trade-offs

- Zero regressions in `Disc MRR`, `Judged P@10` (`1.000` across all 6 tasks at 16k), total relevant items retained, `Ops Kept`, or `Diags Kept` across all 24 task×budget cells.
- `concurrent-mutation-rollback` at 8k/16k: `P@10` dropped from `1.000`/`0.800` to `0.500` because F6.3 packed more retrieved items into the same budget (`R@10` improved from `0.429`/`0.571` to `0.571`/`0.714`; `Judged P@10` remained `1.000`).
- `reader-bookmark-sync` at 32k/262k: `P@10` moved from `0.500` to `0.400` and `R@10` from `0.556` to `0.444`. Inspection confirmed this is a legitimate category-priority trade-off: `ContentPage` (distance 4) owns a symbol-scoped `unresolved-local` diagnostic, so bottom-up Tier 4 priority propagation lifted `ContentPage` and its path (`mutationFn`, `queryFn` at distance 3) ahead of distance-2 `getIdea` (Tier 3, no unresolved-local diagnostic), shifting `getIdea` from rank 10 to rank 14 while total relevant units retained at 32k rose from `5/8` to `8/8`. Production ranking was intentionally not tuned to the frozen Synprivx label.
- Uncapped (`262,144`) median latency increased slightly (`2.54 ms` → `3.03 ms` aggregate; `3.89 ms` → `5.10 ms` on `explore-search-pagination`) due to one-time SHA-256 ID assignment and topological peeling setup, while tight-budget median latency (`8k`–`32k`) fell by **13–17×** (`64.6–65.6 ms` → `3.83–4.82 ms`).

## 6. F6.3b review findings and MCP compatibility

- **Non-monotonic `fit()` guard:** Added `findPotentialBumpSteps()` and interval-partitioned binary search in `packages/context/src/assemble.ts` with regression coverage for both adversarial short-inner/long-outer `ownerNodeId` span fallback and exhaustive boundary probing.
- **MCP server compatibility (`apps/mcp-server`):** Verified via `apps/mcp-server/src/server.test.ts` that the built server exposes all 7 tools (`scan_project`, `get_findings`, `get_contract_operation`, `get_dependency_graph`, `get_change_impact`, `get_task_context`, `get_scan_summary`), returns integrity-verified `contextVersion: '2.0.0'` envelopes (`graphSchemaVersion: '1.1.0'`), and documents normalized references (`ref`, `sourceRef`, `targetRef`, `seedRef`, `relationshipIds`, `evidenceIds`, `classificationEvidenceIds`, `evidence[id]`) in the `get_task_context` tool description.
- **Connected Cursor MCP catalog note:** The live Cursor MCP process (`user-fullstack-sync-ai`) active during this review was started before F6.3 was built and still serves the pre-F6.3 tool description/bundle until restarted; no user-level or project-level MCP configuration files were modified, and live Cursor MCP verification is therefore not claimed for F6.3.

## Remaining weaknesses

- **10 analyzer coverage gaps remain unreachable from the static graph:** behavior-level units (debounce durations, query-key invalidation arrays, backend handlers, test assertions) are absent from the snapshot and cannot be recovered by budget or ranking changes alone.
- **8,000-character budget pressure:** at 8k chars, fixed envelope metadata (~2.6 KB) plus multi-hop contract chains still force `explore-search-pagination` (`1/3` ops) and `saved-bookmark-removal` (`1/4` ops, `0/2` diags) to drop contracts and diagnostics.
- **Unjudged items:** `unjudged` counts remain non-zero on all tasks because ground-truth labels are incomplete by construction.
- **Single benchmark repository:** Synprivx is supplemented by synthetic non-benchmark checkout, billing-webhook, and 500+-node graph tests in `packages/context/src/optimization.test.ts`, but additional real-world repositories remain future validation work.
