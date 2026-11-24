# F6.2 — Retrieval evaluation harness

This iteration establishes a deterministic, reproducible evaluation harness (`@fssync/eval`) over a frozen Synprivx dataset before making any changes to F6.1 retrieval, ranking, or budget-dropping policies.

The SavedPage budget-retention baseline recorded earlier remains in [f6-2-budget-retention-baseline.md](f6-2-budget-retention-baseline.md). Both documents share the same F6.1 implementation at commit `445a6971e7fd63b607e34f547b9b59529122a408`.

## Architecture

`@fssync/eval` is a separate workspace package that consumes `@fssync/core`, `@fssync/context`, and `@fssync/openapi`. Production retrieval packages do not depend on it.

- `packages/eval/src/units.ts`: defines stable canonical relevance units (`symbol:<file>#<name>`, `operation:<METHOD> <path>`, `file:<path>`, `diagnostic:<file>:<line>:<reason>`, `behavior:<slug>`). Symbol units omit line numbers so edits elsewhere in a file do not break labels.
- `packages/eval/src/dataset.ts`: Zod-validated versioned dataset (`1.0.0`), checkpoint/contract identity verification, and the frozen six-task Synprivx dataset (`SYNPRIVX_EVAL_DATASET`).
- `packages/eval/src/strategies.ts`: common `RetrievalStrategy` interface implemented by:
  - `legacy-graph-impact`: mirrors the pre-F6.1 MCP workflow (`get_dependency_graph` seed lookup + `analyzeChangeImpact` for dependents, carrying all project-wide diagnostics).
  - `deterministic-task-context`: calls `assembleTaskContext` from `@fssync/context` unchanged across budgets.
- `packages/eval/src/metrics.ts`: Precision@K, Judged Precision@K, Recall@K, Snapshot Recall@K, MRR, F1@K, seed-excluded discovery metrics (`discovery.mrr`, `discovery.cutoffs`, `discovery.evidenceCoverage`), macro means alongside micro recall, snapshot coverage, budget retention (overall, operations, diagnostics), evidence coverage, disjoint failure attribution, and latency statistics (median and p95).
- `packages/eval/src/runner.ts` and `cli.ts`: reproducible benchmark command (`pnpm fssync-eval`) separating cold snapshot build from warm-up and repeated cached runs.
- `packages/eval/src/report.ts`: deterministic JSON and Markdown report formatters.

## Dataset and checkpoint identity

All six tasks are frozen against:

- Synprivx commit: `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (verified match: `true`)
- FullStack Sync AI base commit: `445a6971e7fd63b607e34f547b9b59529122a408`
- OpenAPI artifact: `/tmp/example-eval-app-z27-openapi.json` (OpenAPI `3.1.1`, 37 operations, SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`, verified match: `true`)

Labels are derived independently from Synprivx source files, Vitest suites, and the Z2.7 OpenAPI contract—not from retrieval output. Every label carries an explicit provenance kind:

- `verified-graph`: symbols, operations, or diagnostics confirmed in source and representable in the static graph.
- `verified-behavior`: implementation behavior verified in source/tests (for example, the 300 ms debounce, `kategorija` parameter mapping, TanStack query keys and invalidation lists, concurrent removal guards, and backend handlers) that has no static frontend graph edge.
- `candidate`: unverified candidate items tracked separately and excluded from Precision, Recall, and MRR denominators.
- `irrelevant`: explicitly judged non-relevant items (such as `Button` or `BookCover` on bookmark/search tasks). Returned items outside `relevant` and `irrelevant` are counted as **unjudged**, never as confirmed irrelevant.

## Reproducible benchmark command

```bash
pnpm fssync-eval -- \
  --project /path/to/synprivx \
  --config /tmp/example-eval-app-z27-fssync.config.json \
  --output-json /tmp/f6-2-synprivx-benchmark.json \
  --output-md /tmp/f6-2-synprivx-benchmark.md \
  --warmup 3 \
  --runs 20
```

Cold `buildProjectDependencyGraph`: **5,920 ms** (386 nodes, 996 edges, 92 diagnostics, 261 symbol spans, graph schema `1.1.0`). Cached retrieval timing uses 3 warm-up runs and 20 measured runs per task/strategy/budget.

## Aggregate results (macro means + micro recall/counts)

| Strategy                              |   Budget |   MRR | Disc MRR |   P@5 |  P@10 | Disc P@10 |  R@10 | Disc R@10 | Micro R | Micro Snap R | Disc Evid | Budget Ret | Ops Kept | Diags Kept |  Chars | UTF-8 Bytes | Median ms |
| ------------------------------------- | -------: | ----: | -------: | ----: | ----: | --------: | ----: | --------: | ------: | -----------: | --------: | ---------: | -------: | ---------: | -----: | ----------: | --------: |
| Existing graph lookup + change impact | uncapped | 1.000 |    0.337 | 0.467 | 0.300 |     0.167 | 0.364 |     0.281 |   0.556 |        0.682 |     1.000 |      1.000 |     5/12 |        3/3 | 65,136 |      65,136 |     0.846 |
| Deterministic task context (F6.1)     |    8,000 | 1.000 |    0.167 | 0.456 | 0.456 |     0.167 | 0.218 |     0.033 |   0.204 |        0.250 |     1.000 |      0.275 |     5/12 |        0/3 |  7,002 |       7,002 |    78.481 |
| Deterministic task context (F6.1)     |   16,000 | 1.000 |    0.283 | 0.400 | 0.355 |     0.202 | 0.318 |     0.163 |   0.296 |        0.364 |     1.000 |      0.398 |     5/12 |        0/3 | 14,994 |      14,994 |    72.234 |
| Deterministic task context (F6.1)     |   32,000 | 1.000 |    0.296 | 0.400 | 0.317 |     0.150 | 0.384 |     0.252 |   0.444 |        0.545 |     1.000 |      0.596 |     5/12 |        1/3 | 30,700 |      30,700 |    74.488 |
| Deterministic task context (F6.1)     |  262,144 | 1.000 |    0.296 | 0.400 | 0.317 |     0.150 | 0.384 |     0.252 |   0.815 |        1.000 |     1.000 |      1.000 |    12/12 |        3/3 | 84,421 |      84,421 |     3.144 |

### Failure attribution (aggregate across 6 tasks)

| Strategy                              |   Budget | Analyzer coverage missing | Retrieval missed | Budget dropped |
| ------------------------------------- | -------: | ------------------------: | ---------------: | -------------: |
| Existing graph lookup + change impact | uncapped |                        10 |               14 |              0 |
| Deterministic task context (F6.1)     |    8,000 |                        10 |                0 |             33 |
| Deterministic task context (F6.1)     |   16,000 |                        10 |                0 |             28 |
| Deterministic task context (F6.1)     |   32,000 |                        10 |                0 |             20 |
| Deterministic task context (F6.1)     |  262,144 |                        10 |                0 |              0 |

## Per-task highlights

| Task                           | Strategy |   Budget |   MRR | Disc MRR |  P@10 | Judged P@10 |  R@10 | Disc R@10 | Snap Cov | Ops Kept | Diags Kept | Analyzer Miss | Retr Miss | Budget Drop | Unjudged |   Chars |  Med ms |  p95 ms |
| ------------------------------ | -------- | -------: | ----: | -------: | ----: | ----------: | ----: | --------: | -------: | -------: | ---------: | ------------: | --------: | ----------: | -------: | ------: | ------: | ------: |
| `explore-search-pagination`    | legacy   | uncapped | 1.000 |    0.000 | 0.100 |       1.000 | 0.091 |     0.000 |    0.727 |      0/3 |        0/0 |             3 |         7 |           0 |       91 |  26,985 |   0.231 |   0.391 |
| `explore-search-pagination`    | F6.1     |   16,000 | 1.000 |    0.000 | 0.100 |       0.500 | 0.091 |     0.000 |    0.727 |      0/3 |        0/0 |             3 |         0 |           7 |        9 |  14,981 | 111.389 | 141.547 |
| `explore-search-pagination`    | F6.1     |  262,144 | 1.000 |    0.077 | 0.100 |       0.500 | 0.091 |     0.000 |    0.727 |      3/3 |        0/0 |             3 |         0 |           0 |       77 | 136,554 |   5.769 |   6.939 |
| `saved-bookmark-removal`       | legacy   | uncapped | 1.000 |    0.023 | 0.100 |       0.500 | 0.091 |     0.000 |    0.909 |      0/4 |        2/2 |             1 |         7 |           0 |       88 |  26,981 |   0.206 |   0.266 |
| `saved-bookmark-removal`       | F6.1     |   16,000 | 1.000 |    0.200 | 0.200 |       0.667 | 0.182 |     0.100 |    0.909 |      0/4 |        0/2 |             1 |         0 |           8 |        7 |  14,771 |  80.156 |  95.779 |
| `saved-bookmark-removal`       | F6.1     |  262,144 | 1.000 |    0.200 | 0.200 |       0.667 | 0.182 |     0.100 |    0.909 |      4/4 |        2/2 |             1 |         0 |           0 |       61 | 119,770 |   3.788 |   4.761 |
| `concurrent-mutation-rollback` | legacy   | uncapped | 1.000 |    1.000 | 0.400 |       1.000 | 0.571 |     0.400 |    0.714 |      0/0 |        1/1 |             2 |         0 |           0 |       93 |  69,084 |   1.011 |   1.266 |
| `concurrent-mutation-rollback` | F6.1     |   32,000 | 1.000 |    1.000 | 0.500 |       1.000 | 0.714 |     0.600 |    0.714 |      0/0 |        1/1 |             2 |         0 |           0 |       13 |  27,983 |   2.288 |   3.800 |
| `auth-cache-isolation`         | legacy   | uncapped | 1.000 |    0.333 | 0.300 |       1.000 | 0.333 |     0.286 |    0.778 |      1/1 |        0/0 |             2 |         0 |           0 |      119 |  85,178 |   1.781 |   3.122 |
| `auth-cache-isolation`         | F6.1     |   32,000 | 1.000 |    0.167 | 0.300 |       1.000 | 0.333 |     0.143 |    0.778 |      1/1 |        0/0 |             2 |         0 |           0 |       17 |  30,840 | 106.597 | 130.470 |
| `reader-bookmark-sync`         | legacy   | uncapped | 1.000 |    0.500 | 0.600 |       1.000 | 0.667 |     0.667 |    0.889 |      3/3 |        0/0 |             1 |         0 |           0 |      105 | 115,997 |   1.145 |   1.593 |
| `reader-bookmark-sync`         | F6.1     |  262,144 | 1.000 |    0.167 | 0.500 |       1.000 | 0.556 |     0.333 |    0.889 |      3/3 |        0/0 |             1 |         0 |           0 |       27 |  62,177 |   2.066 |   2.314 |
| `api-contract-changes`         | legacy   | uncapped | 1.000 |    0.167 | 0.300 |       1.000 | 0.429 |     0.333 |    0.857 |      1/1 |        0/0 |             1 |         0 |           0 |      109 |  66,592 |   0.657 |   1.076 |
| `api-contract-changes`         | F6.1     |  262,144 | 1.000 |    0.167 | 0.300 |       1.000 | 0.429 |     0.333 |    0.857 |      1/1 |        0/0 |             1 |         0 |           0 |       45 |  78,483 |   2.499 |   3.159 |

### Recorded live MCP evidence (kept separate from controlled runs)

- `saved-bookmark-removal` on `user-fullstack-sync-ai` (2026-11-24T07:46:00Z): `SavedPage @ apps/web/src/features/bookmarks/SavedPage.tsx`, `dependencies`/`semantic`, `maxDepth` 4, `characterBudget` 16,000 -> 14,776 serialized characters, 10 nodes (49 omitted), 49 omitted relationships, 92 global diagnostics, 21 task-scoped diagnostics, 0 returned diagnostics, 0 returned API operations, 12 nodes beyond depth bound, `descriptionUsedForRetrieval: false`.

The 5-character difference between the controlled run (14,771) and the live MCP run (14,776) is the `timing` object attached by the MCP session.

## F6.2b evaluation review findings

### 1. Metric validity and fixes applied

- **Why raw MRR was `1.000` for every strategy and budget:** Every task includes its explicitly supplied seed(s) in `task.relevant`, and both strategies place seeds at rank 1 (distance 0). Raw MRR therefore measures whether the seed was resolved rather than whether non-seed items were discovered. **Fix:** Preserved seed-included metrics (`mrr`, `cutoffs`) and added a clearly labeled `discovery` evaluation (`discovery.mrr`, `discovery.cutoffs`, `discovery.evidenceCoverage`) that excludes explicitly supplied `seedUnitIds` from both the ranked list and the relevant set. Under `Disc MRR`, real ranking differences surface immediately (`0.000`–`0.023` for legacy on dependency tasks, `0.167`–`0.296` for F6.1 across 8k–256k, `0.337` for legacy overall).
- **Symmetric seed evidence handling:** Previously `legacy-graph-impact` marked seed items with `hasEvidence: false` (`evidenceCount: 0`) while `deterministic-task-context` marked seeds with `hasEvidence: true`, creating an artificial `0.573` vs `1.000` gap in aggregate `evidenceCoverage`. **Fix:** Both strategies now populate `seedUnitIds`, tag seeds with `isSeed: true`, and treat seed `hasEvidence` symmetrically (`isSeed || evidenceCount > 0`), while `discovery.evidenceCoverage` evaluates only non-seed retrieved relevant items (where real edge/classification provenance is required). Both strategies score `1.000` on `Disc Evid`.
- **Denominator, empty-set, duplicate, and macro/micro audit:**
  - `Precision@K` divides by `min(K, uniqueRetrieved)` (`0` when empty). `Judged Precision@K` divides only by `relevant + irrelevant` in top-K (`null` when 0 judged), so unjudged items are never treated as confirmed irrelevant.
  - `Recall@K` divides by `totalRelevant`; `Snapshot Recall@K` divides by `inSnapshotRelevant` (`null` when 0). `F1@K` returns `null` when either `Precision@K` or `Recall@K` is `0`.
  - Duplicate `unitId` entries are collapsed keeping highest rank (`dedupeRankedItems`).
  - `FailureAttribution` partitions missed relevant items into three disjoint sets: `analyzerCoverageMissing` (`!inSnapshot`), `retrievalMissed` (`inSnapshot && !inUncapped`), and `budgetDropped` (`inSnapshot && inUncapped && !inBudgeted`).
  - Added `microRecall` and `microSnapshotRecall` alongside macro means (`meanRecallAt10`, `meanDiscoveryRecallAt10`, etc.) in `AggregateStrategySummary` and Markdown reports.

### 2. Baseline fairness and explicit legacy asymmetry

Both strategies consume the identical frozen `ProjectDependencyGraphSnapshot`, OpenAPI operation list, seeds, `relation`, and `maxDepth`. However, the comparison is **inherently asymmetric on dependency tasks** (`explore-search-pagination`, `saved-bookmark-removal`):

- `legacy-graph-impact` uses `analyzeChangeImpact`, which only walks outgoing dependent edges. It cannot walk incoming dependency edges, which accounts for all 14 `retrievalMissed` items on those two tasks (`Disc MRR` `0.000` and `0.023`).
- On the four `dependents` tasks, `legacy-graph-impact` actually achieves higher `Disc MRR` on `auth-cache-isolation` (`0.333` vs `0.167`) and `reader-bookmark-sync` (`0.500` vs `0.167`) because F6.1 emits module/file container nodes ahead of some relevant symbols at the same distance.
- Serialized sizes and cached latencies are both measured on the full JSON payload emitted by each strategy (`JSON.stringify` + UTF-8 byte length) over the same warm-up (3) and measured (20) loop.

### 3. Tight-budget `fit()` performance investigation (documented only; production code unchanged)

Measured cached latency for `deterministic-task-context` jumps from **1.5–5.8 ms** at `262,144` chars (0 drops) to **72–161 ms** at `8,000`–`32,000` chars (20–85 drops).

Inspecting `packages/context/src/assemble.ts` (`fit()`, lines 97–192) confirms the algorithmic cause:

1. `fit(state)` loops while `envelope.budget.usedCharacters > budget || utf8ByteLength(envelope) > budget`, calling `dropOne(state)` once per iteration and then `seal(materialize(state))`.
2. Each `materialize(state)` call recomputes `visibleNodes(state)` four separate times, calls `scopeDiagnostics(state)` three times (scanning all 92 global diagnostics each time), calls `relationshipsOf(state)` twice (including scanning the full uncapped node set to count `omittedRelationships` on every single drop), and rebuilds all output arrays and sort orders from scratch.
3. Each `seal(envelope)` call runs `JSON.stringify` two to three times (once with `usedCharacters: 0`, once with the computed character length, and again if digit width changes) plus `TextEncoder.encode()` to measure UTF-8 bytes.
4. Dropping $D$ items over $N$ candidate nodes, $E$ edges, and $G$ global diagnostics therefore performs $O(D \cdot (N + E + G))$ graph work plus $2D$ to $3D$ full-envelope JSON serializations. On `explore-search-pagination` and `auth-cache-isolation` (60–90+ drops), this accounts for the measured 106–161 ms median latency.

Production context assembly in `@fssync/context` was **not** modified in F6.2b.

## Why structural proximity is not task relevance

The benchmark confirms three distinct causes of missing information:

1. **Structural proximity favors UI renders over API contracts and diagnostics.** On `explore-search-pagination` and `saved-bookmark-removal`, distance-1 dependency nodes are JSX children (`Button`, `ContentCard`, `Library`, `IdeaBookmarkCard`), whereas the API operations (`GET /api/feed`, `GET /api/search`, `GET /api/example/bookmarks`, `DELETE /api/example/bookmarks/{contentId}`) sit at distance 3–4. Because F6.1 drops diagnostics first and then drops the farthest retrieved nodes, budgets of 8,000–32,000 characters discard **all 7** dependency-walked API operations and **2–3 of 3** relevant unresolved-local diagnostics while retaining distance-1 UI primitives.
2. **Analyzer coverage gaps are separate from retrieval.** Ten verified-behavior units across the six tasks (300 ms debounce, two-character search gating, `kategorija` mapping, inactive tab query gating, concurrent removal rollback guarantees, TanStack query-key invalidation, and backend handlers) are absent from the snapshot. Neither strategy can retrieve them from the graph alone.
3. **Quadratic per-drop budget fitting dominates tight-budget latency.** As documented above, one-item-at-a-time `materialize()` + `seal()` loops make tight-budget assembly ~25x slower than uncapped assembly.

## Proposed next iteration: F6.3 (bounded context packing and retention)

Keep BM25, embeddings, and hybrid retrieval deferred until deterministic structural packing is fixed. F6.3 should stay small and target five concrete changes in `@fssync/context`:

1. **Evidence and provenance deduplication:** Avoid repeating identical file paths, symbol metadata, and redundant relationship/provenance payloads across `nodes`, `relationships`, and `diagnostics` while keeping every non-seed item traceable to an explicit graph edge or diagnostic record.
2. **Budget allocation across information categories:** Replace the current "drop all diagnostics first, then drop farthest nodes regardless of kind" rule with category-aware retention (reserving bounded space for seeds, API operations/contracts, `unresolved-local` task diagnostics, and direct structural neighbors).
3. **Retention of relevant API operations and diagnostics:** Keep reachable `api-endpoint` / OpenAPI operation nodes and `unresolved-local` task-scoped diagnostics ahead of distant presentational JSX children when truncating to 8k–32k budgets.
4. **More efficient budget fitting:** Eliminate repeated full-envelope `materialize()` + `JSON.stringify()` per dropped item (e.g., precomputing invariant uncapped counts once and using binary search or incremental size accounting with a final exact `seal()` verification) while guaranteeing the exact UTF-8 byte and character budget caps.
5. **Preservation of evidence integrity and omission accounting:** Keep `omittedNodes`, `omittedRelationships`, `omittedDiagnostics`, `nodesBeyondDepth`, `truncated`, `descriptionUsedForRetrieval: false`, and `discovery.evidenceCoverage === 1.000` intact and deterministic.

### Measurable F6.3 acceptance criteria (against this frozen F6.2 benchmark)

Evaluated unchanged via `pnpm fssync-eval` against Synprivx `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` and Z2.7 OpenAPI `bbbbbbbb...`:

- **API operation retention at 16,000 chars:** increase from `5/12` to at least `10/12` (with `saved-bookmark-removal` and `explore-search-pagination` no longer losing all dependency-walked operations).
- **Task-scoped diagnostic retention at 16,000 chars:** increase from `0/3` to at least `2/3`.
- **Budget retention ratio at 16,000 chars:** increase macro `meanBudgetRetentionRatio` from `0.398` to at least `0.600`, and `microSnapshotRecall` at 16,000 chars from `0.364` to at least `0.550`.
- **Tight-budget latency at 8,000–32,000 chars:** reduce aggregate median latency from `72–78 ms` to `<= 15 ms` (and per-task worst median from `161 ms` to `<= 25 ms`).
- **No regressions:** `discovery.evidenceCoverage` remains `1.000`, `262,144` uncapped `microSnapshotRecall` remains `1.000` (`44/44`), `usedCharacters <= characterBudget` and `utf8Bytes <= characterBudget` hold on every run, and all existing `@fssync/context` and MCP schema contracts pass.

## Limitations

- Single repository (Synprivx) and six tasks.
- Static retrieval metrics only; no downstream coding or LLM answer quality is claimed.
- Character and UTF-8 byte counts only; no tokenizer is used and no token savings are claimed.
- Labels are incomplete: unjudged items are reported explicitly and never treated as confirmed irrelevant.
- `legacy-graph-impact` cannot walk incoming dependency edges; dependency-task comparisons reflect capability asymmetry rather than pure ranking differences.
