# F6.5a — Deterministic Hybrid Graph + BM25 Retrieval

- **Status:** Complete (offline candidate-level retrieval layer — awaiting approval)
- **Frozen Evaluation Target:** Synprivx (`HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`; source, config, and OpenAPI unmodified)
- **Evaluation Dataset:** `synprivx-f6-3d-v2` (schema `2.0.0`, unmodified; checkpoint verified) + 4 independent unseen synthetic generalization queries
- **Machine-Readable Artifact:** `docs/iterations/f6-5a-hybrid-evaluation.json`

---

## 1. Architecture

F6.5a implements an independent, offline **candidate-level** hybrid retrieval layer inside **`@fssync/retrieval`**, strictly separated from final context serialization and budget packing (deferred to F6.5b).

### 1.1 Pure Graph Candidate Extraction (`packages/context/src/chunk-retrieval.ts`)

- Added and exported `selectGraphChunkCandidates(snapshot, index, request, options)` sharing `collectRankedGraphCandidates` internally with `retrieveGraphAssistedChunks`.
- Reuses `@fssync/context`'s exact seed resolution (`nodeId`, `symbol`, `file`, `operation`), semantic graph traversal, bounded parent/child expansion, deterministic ranking, and overlap deduplication **without** JSON serialization overhead. `retrieveGraphAssistedChunks` behavior is byte-for-byte unchanged.

### 1.2 Deterministic Reciprocal Rank Fusion (`packages/retrieval/src/rrf.ts`)

- `fuseCandidatesRrf(graphCandidates, bm25Candidates, options)` (`HYBRID_RETRIEVAL_VERSION = '0.1.0-experimental'`):
  - **Untuned Defaults:** `k = 60`, `graphWeight = 1.0`, `bm25Weight = 1.0` (strictly validated: `k > 0`, weights `>= 0`, at least one weight `> 0`, 1-based integer ranks).
  - **Union Semantics:** Merges `graphCandidates ∪ bm25Candidates` over canonical `chunkId`:
    \[\operatorname{RRF}(c) = \left(\text{graphRank}(c) \neq \text{null} ? \frac{w_G}{k + \text{graphRank}(c)} : 0\right) + \left(\text{bm25Rank}(c) \neq \text{null} ? \frac{w_B}{k + \text{bm25Rank}(c)} : 0\right)\]
  - **Missing-Rank Behavior:** Single-retriever candidates retain `null` for the absent retriever's rank and `0` for its contribution (never fabricated or dropped).
  - **Canonical Tie-Breaking:** `fusedScore desc -> retrieverCount desc -> bestSingleRank asc -> bm25Score desc -> file asc -> span.startLine asc -> span.startColumn asc -> chunkId asc`.
  - **Duplicate Elimination:** Deduplicates within each input channel (keeping lowest 1-based rank) and across the union (`duplicatesEliminated`).
  - **Preserved Provenance:** `graphRank`, `bm25Rank`, `bm25Score`, `bm25MatchedTerms`, per-retriever `contributions.{graph,bm25}`, `fusedScore`, `sources` (`'graph' | 'bm25' | 'graph-expansion'`), `graphAssociation` (`'direct' | 'operation-callsite' | 'enclosing-header' | 'inherited' | 'module-co-located' | 'none'`), `graphDistance`, verified `graphNodeIds`, `isOrphan`, `hasAmbiguousOwnership`, `completeness`, `redacted`, `contentHash`, `sourceFileHash`, and `untrustedSourceData: true`.

### 1.3 Hybrid Candidate Orchestrator (`packages/retrieval/src/hybrid.ts`)

`retrieveHybridCandidates(snapshot, graphChunkIndex, bm25Index, request, options)` supports **three independent modes**:

1. **`graph-only`**: Exact graph seeds → `selectGraphChunkCandidates` (bounded by `graphCandidateLimit = 100`).
2. **`bm25-only`**: Free-text query → `searchBm25Index` (bounded by `bm25CandidateLimit = 100`, supporting optional `bm25Filters`).
3. **`hybrid`**:
   - **Seeded Hybrid (explicit graph seeds supplied):** Runs direct graph candidate retrieval (`source: 'graph'`) + BM25 lexical retrieval (`source: 'bm25'`) + optional bounded 1-hop semantic graph expansion from the top 5 BM25 hits (`maxExpandedChunks = 15`, excluding `MODULE` siblings, cycle-safe, tagged strictly as `source: 'graph-expansion'`), then fuses the union via RRF.
   - **Seed-Free Hybrid (no explicit graph seeds):** Runs BM25 lexical retrieval, inspects the top 5 BM25 hits in rank order for **verified direct or inherited graph node associations** (skipping orphan chunks without fabricating seeds, preserving `ambiguousOwnership` flags transparently, capped at `maxDiscoveredSeedNodes = 8`), runs tightly bounded semantic traversal (`maxDepth = 2`, `direction = 'both'`, `maxChildExpansionDepth = 1`, `maxInlineChildrenPerOwner = 8`, `maxReachedOwnerHookChildren = 4`) tagged strictly as `source: 'graph-expansion'`, preserves all lexical-only orphan candidates in the BM25 channel, and fuses the union via RRF.
- **Safety & Freshness:** Checks `isBm25IndexStale(bm25Index, snapshot.fileHashes)` and verifies every candidate chunk's `schemaVersion`, `untrustedSourceData === true`, `sha256(text) === contentHash`, and `sourceFileHash` freshness against `snapshot.fileHashes` before emission.

---

## 2. Changed Files

| Package | File | Purpose |
| --- | --- | --- |
| `@fssync/context` | `packages/context/src/chunk-retrieval.ts`, `src/index.ts` | Extracted & exported pure `selectGraphChunkCandidates` helper (zero change to `retrieveGraphAssistedChunks` or production `compact.ts`) |
| `@fssync/retrieval` | `packages/retrieval/package.json` | Added workspace dependency `@fssync/context: "workspace:*"` (zero new external dependencies) |
| `@fssync/retrieval` | `packages/retrieval/src/rrf.ts` | Deterministic RRF union fusion, parameter validation, missing-rank & tie-breaking logic |
| `@fssync/retrieval` | `packages/retrieval/src/hybrid.ts` | 3-mode hybrid candidate retriever, seed-free lexical seed discovery, bounded graph expansion, freshness checks |
| `@fssync/retrieval` | `packages/retrieval/src/index.ts` | Exported RRF & hybrid retrieval APIs and types |
| `@fssync/retrieval` | `packages/retrieval/src/rrf.test.ts`, `src/hybrid.test.ts` | Unit & integration tests covering all Section 5 requirements |
| Docs | `docs/iterations/f6-5a-hybrid-evaluation.json`, `docs/iterations/f6-5a-hybrid-retrieval.md` | Candidate-level evaluation artifact and report |

Unmodified in F6.5a: `apps/mcp-server/**`, `packages/context/src/compact.ts`, `packages/eval/src/dataset.ts`, historical iteration baselines, and Synprivx source/config/Skill.

---

## 3. Quality Gates & Test Results

- `pnpm build`: **PASS** (all 10 workspace packages)
- `pnpm test`: **PASS** (**33/33 test files, 314/314 tests** — covering hand-calculated RRF fixtures, union/intersection, missing ranks, canonical tie-breaking, invalid fusion parameters, empty graph/lexical inputs, seed-free discovery, ambiguous ownership, orphan preservation, graph cycles & bounded expansion, duplicate elimination, stale/redacted source handling, provenance integrity, and v2/compact/graph-chunk/BM25 regression compatibility)
- `pnpm lint`: **PASS** (0 errors, 0 warnings)
- `pnpm typecheck`: **PASS** (all 10 workspace packages)

---

## 4. Offline Candidate-Level Evaluation (`synprivx-f6-3d-v2`)

> **Scope & Methodological Note:** This evaluation measures **candidate-level ranking only** (identical channel limit `100`, final candidate limit `50`, untuned default RRF `k = 60, wG = 1.0, wB = 1.0`). It does **not** claim end-to-end context assembly improvements (which depend on budget packing and metadata overhead in F6.5b). `First-Evidence MRR` is measured over verified behavioral evidence spans in `synprivx-f6-3d-v2`; chunk-level precision is not claimed because chunk-level irrelevant ground truth does not exist.

### 4.1 Aggregate Comparison (Seeded and Seed-Free Strictly Separated)

#### Group A — Seeded Strategies (Explicit Benchmark Graph Seeds Supplied)

| Strategy | Frag R@5 (of 70) | Frag R@10 (of 70) | Frag R@15 (of 70) | Frag R@20 (of 70) | Complete @10 / @20 (of 25) | First-Evidence MRR | Orphans @20 (Val. Sch.) | Mean Union / Intersect (Jaccard) | Suite Median / Max P95 (ms) | Det / Prov Errors |
| --- | :---: | :---: | :---: | :---: | :---: | ---: | :---: | :---: | :---: | :---: |
| `graph-only` | 26 (37.1%) | 32 (45.7%) | 38 (54.3%) | **53 (75.7%)** | 13 / 17 | **0.7071** | 0 (0) | 41.9 / — | 13.43 / 3.75 | 0 / 0 |
| `graph-filtered-bm25` | 23 (32.9%) | 34 (48.6%) | 46 (65.7%) | 51 (72.9%) | 12 / 17 | 0.5782 | 0 (0) | 30.6 / — | **3.47 / 1.28** | 0 / 0 |
| **`hybrid-rrf-seeded`** | **26 (37.1%)** | **38 (54.3%)** | **48 (68.6%)** | 52 (74.3%) | **14 / 17** | 0.6230 | **2 (0)** | 109.3 / 30.4 (0.265) | 18.46 / 6.14 | **0 / 0** |

#### Group B — Seed-Free Strategies (Natural-Language Query Only, Zero Explicit Graph Seeds)

| Strategy | Frag R@5 (of 70) | Frag R@10 (of 70) | Frag R@15 (of 70) | Frag R@20 (of 70) | Complete @10 / @20 (of 25) | First-Evidence MRR | Orphans @20 (Val. Sch.) | Mean Union / Intersect (Jaccard) | Suite Median / Max P95 (ms) | Det / Prov Errors |
| --- | :---: | :---: | :---: | :---: | :---: | ---: | :---: | :---: | :---: | :---: |
| `bm25-only` | 11 (15.7%) | 22 (31.4%) | 34 (48.6%) | 41 (58.6%) | 9 / 14 | 0.5272 | **5 (1)** | 91.9 / — | **4.81 / 1.18** | 0 / 0 |
| **`hybrid-rrf-seed-free`** | **18 (25.7%)** | **32 (45.7%)** | **40 (57.1%)** | **48 (68.6%)** | **12 / 16** | **0.5587** | 3 (1) | 103.1 / 21.1 (0.197) | 14.85 / 2.74 | **0 / 0** |

**Key Takeaways:**
- **Seeded RRF (`hybrid-rrf-seeded`)** achieves the highest mid-cutoff candidate recall across all 5 strategies: **+8.6 pp** over `graph-only` at `@10` (`38/70` vs `32/70`) and **+14.3 pp** at `@15` (`48/70` vs `38/70`), leads complete evidence `@10` (`14/25`), and preserves orphan chunks (`2` in top-20, `6` in top-50) where `graph-only` and `graph-filtered-bm25` return `0` in top-20.
- **Seed-Free RRF (`hybrid-rrf-seed-free`)** delivers a **+8.5 to +14.3 pp** fragment recall gain over pure `bm25-only` at every single cutoff (`@5: +10.0 pp`, `@10: +14.3 pp`, `@15: +8.5 pp`, `@20: +10.0 pp`), matching seeded `graph-only` at `@10` (`32/70`) and beating seeded `graph-only` at `@15` (`40/70` vs `38/70`) **without any explicit graph seeds**, in **14.85 ms** total across all 7 tasks (`max p95 = 2.74 ms`).

### 4.2 Per-Task Candidate Recall (`@10` / `@20` Fragments & `@20` Complete)

| Task (Reqs / Frags) | `graph-only` | `graph-filt-bm25` | `hybrid-rrf-seeded` (u/i/exp) | `bm25-only` | `hybrid-rrf-seed-free` (u/i/exp) |
| --- | :---: | :---: | :---: | :---: | :---: |
| `explore-search-pagination` (4c / 10f) | @10: 2 · @20: 2 (1c) | @10: 4 · @20: **8 (3c)** | @10: **6** · @20: 6 (2c) (127/56/1) | @10: 4 · @20: 6 (2c) | @10: **6** · @20: 6 (2c) (115/32/47) |
| `saved-bookmark-removal` (3c / 10f) | @10: 2 · @20: 6 (2c) | @10: **6** · @20: 6 (2c) | @10: 2 · @20: 6 (2c) (118/30/1) | @10: 2 · @20: 6 (2c) | @10: **6** · @20: 6 (2c) (112/25/37) |
| `concurrent-mutation-rollback` (3c / 7f) | @10: **7** · @20: **7 (3c)** | @10: **7** · @20: **7 (3c)** | @10: **7** · @20: **7 (3c)** (67/7/1) | @10: 4 · @20: 4 (2c) | @10: 4 · @20: 4 (2c) (66/9/9) |
| `auth-cache-isolation` (3c / 9f) | @10: 5 · @20: **7 (2c)** | @10: 4 · @20: **7 (2c)** | @10: **6** · @20: **7 (2c)** (118/31/15) | @10: 3 · @20: 4 (1c) | @10: 3 · @20: 4 (1c) (100/10/33) |
| `reader-bookmark-sync` (3c / 8f) | @10: **8** · @20: **8 (2c)** | @10: 7 · @20: **8 (2c)** | @10: 7 · @20: **8 (2c)** (109/19/15) | @10: 3 · @20: 6 (2c) | @10: 3 · @20: 6 (2c) (119/28/47) |
| `api-contract-changes` (3c / 6f) | @10: **6** · @20: **6 (3c)** | @10: **6** · @20: **6 (3c)** | @10: **6** · @20: **6 (3c)** (112/15/8) | @10: **6** · @20: **6 (3c)** | @10: **6** · @20: **6 (3c)** (101/7/8) |
| `content-editor-editorial-flow` (6c / 20f) | @10: 2 · @20: **17 (4c)** | @10: 0 · @20: 9 (2c) | @10: **4** · @20: 12 (3c) (114/55/1) | @10: 0 · @20: 9 (2c) | @10: **4** · @20: **16 (4c)** (109/37/46) |

### 4.3 Seed-Free Seed Discovery Accuracy & Graph Expansion Contribution

| Task | Discovered Seed Nodes | Matched Explicit Seed | Matched Verified Relevant Unit | Seed Precision (Relevant) | Ambiguous Seed Chunks | Orphans Skipped (Not Fabricated) | Expansion-Unique Frags @20 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `explore-search-pagination` | 6 | **1** | 3 | 50.0% | 0 | 1 | 0 |
| `saved-bookmark-removal` | 8 | **1** | 2 | 25.0% | 0 | 0 | 0 |
| `concurrent-mutation-rollback` | 4 | **1** | 1 | 25.0% | 0 | 1 | 0 |
| `auth-cache-isolation` | 8 | 0 | 1 | 12.5% | **1** (`useAuth`) | 1 | **1** |
| `reader-bookmark-sync` | 4 | 0 | 1 | 25.0% | 0 | 0 | 0 |
| `api-contract-changes` | 8 | **1** | 2 | 25.0% | 0 | 0 | 0 |
| `content-editor-editorial-flow` | 7 | **1** | 3 | 42.9% | 0 | 0 | 0 |

- Seed-free discovery recovered a verified relevant graph unit on **7/7** tasks and recovered an exact explicit benchmark seed node on **5/7** tasks.
- The primary mechanism behind seed-free hybrid's `+10.0 to +14.3 pp` gain over pure BM25 is **2-channel RRF agreement**: chunks discovered via verified graph expansion from top-5 lexical hits intersect with BM25 candidates (`meanIntersection = 21.1` chunks), lifting structurally connected behavioral code (such as `ContentEditorPage` functions from `9/20 → 16/20` at `@20` and `SavedPage` from `2/10 → 6/10` at `@10`) ahead of lexically noisy unrelated files, while also contributing 1 expansion-only fragment on `auth-cache-isolation`.

### 4.4 Independent Synthetic Generalization Queries (4 Unseen Synprivx Modules)

| Synthetic Query ID | Expected Target Module | Pure BM25 (First Rank / Top-5 / Orph@10 / Amb@10) | Seed-Free Hybrid RRF (First Rank / Top-5 / Orph@10 / Amb@10 / Exp Added) | Observation |
| --- | --- | :---: | :---: | --- |
| `syn-theme-toggle` | `stores/theme.ts` | #1 · 3/5 · 1 · 1 | **#1 · 3/5 · 1 · 1 · +22** | Preserves `useTheme` `ambiguousOwnership: true` and expands 22 verified theme consumers. |
| `syn-profile-validation` | `features/profile/ProfilePage.tsx` | **#1 · 3/5 · 3 · 0** | #2 · 2/5 · 0 · 0 · +25 | **Honest RRF trade-off:** 2-channel non-orphan neighbors outranked the 1-channel orphan `ProfilePage.tsx:schema` chunk, pushing orphans out of top-10. |
| `syn-admin-categories` | `features/admin/CategoriesPage.tsx` | #1 · 5/5 · 3 · 0 | **#1 · 5/5 · 1 · 0 · +8** | Perfect 5/5 top-5 recall; retains orphan `validation-schema` and expands 8 neighbors. |
| `syn-api-error-wrapper` | `lib/api.ts` | #2 · 2/5 · 2 · 1 | #2 · 1/5 · 2 · 1 · +7 | Preserves orphan `ApiError` and ambiguous auth chunk in top-10. |

---

## 5. Limitations

1. **Single-Channel Orphan Suppression Under Equal-Weight RRF:** Because orphan chunks (including all 6 Synprivx `validation-schema`s) have `graphRank = null`, their maximum RRF score is `1 / (k + 1) = 0.01639`, whereas any non-orphan chunk appearing at rank 30 in both channels receives `2 / (60 + 30) = 0.02222`. As observed on `syn-profile-validation`, 2-channel non-orphan neighbors can demote high-scoring single-channel orphan chunks out of top-10.
2. **Moderate Seed-Discovery Precision (12.5% – 50.0%):** Taking all verified graph nodes from the top 5 BM25 hits includes some low-signal helper/JSX nodes alongside true task seeds (especially on `auth-cache-isolation`, where `useAuth` carries 6 ambiguous store-action nodes).
3. **Candidate-Level Only:** F6.5a does not yet pack fused chunks alongside compact graph metadata, API contracts, diagnostics, and `analysisOmissions` under tight character budgets (`8K–32K`).

---

## 6. Recommendations for F6.5b (Final Hybrid Context Assembly)

1. **Compact Graph Metadata Skeleton + Fused Chunk Packing:** Combine `compact.ts`'s file-grouped graph metadata representation (~4–5 KB) with `retrieveHybridCandidates` fused source chunks and F6.4a.3's protected `analysisOmissions` & non-boundary diagnostics so 8K–16K envelopes retain **both** high behavioral fragment recall AND 100% API operation / diagnostic / omission coverage.
2. **Bounded Orphan Rescue Slot During Budget Assembly (Not Fabricated Graph Edges):** Reserve a small explicit slot (e.g., up to 1–2 top-ranked BM25 orphan chunks such as `validation-schema` when `bm25Rank <= 5` and `isOrphan === true`) during F6.5b assembly so 2-channel RRF never starves high-relevance orphan schemas (fixing `syn-profile-validation` cleanly without fabricating graph ownership).
3. **Span Overlap Deduplication & Cached Entry Sizing:** Deduplicate overlapping candidate spans in strict fused RRF rank order before packing, and cache per-chunk serialized byte estimates (with one final exact `JSON.stringify` check) so full hybrid context assembly runs in `< 10 ms` even at uncapped budgets.
4. **Preserve Explicit Seeded vs Seed-Free Contracts:** Keep seeded and seed-free hybrid retrieval paths explicitly distinguishable in F6.5b envelope metadata and offline evaluation before any future production MCP consideration.
