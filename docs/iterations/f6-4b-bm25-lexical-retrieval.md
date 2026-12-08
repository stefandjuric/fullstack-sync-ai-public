# F6.4b — Deterministic BM25 Lexical Retrieval

- **Status:** Complete (offline-only foundation — awaiting approval)
- **Frozen Evaluation Target:** Synprivx (`HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`; source, config, and OpenAPI unmodified)
- **Evaluation Dataset:** `synprivx-f6-3d-v2` (schema `2.0.0`, unmodified; OpenAPI SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`, 37 operations — checkpoint verified)
- **Machine-Readable Artifact:** `docs/iterations/f6-4b-bm25-evaluation.json`

---

## 1. Architecture

F6.4b introduces a dedicated workspace package **`@fssync/retrieval`** (`packages/retrieval/`) with **zero external dependencies** and strict isolation from MCP servers, production `compact.ts` serialization, and LLM providers.

### 1.1 Code-Aware Tokenization (`packages/retrieval/src/tokenize.ts`)

- Supports natural-language queries and code identifiers: `camelCase`, `PascalCase`, `snake_case`, `SCREAMING_SNAKE_CASE`, `kebab-case`, acronyms (`HTTPServer`, `XMLHttpRequest`, `getAPIKey`, `parseJSON2Html`), digits (`300ms`, `v2`), file paths (`apps/web/src/features/admin/ContentEditorPage.tsx`), API paths (`DELETE /api/example/bookmarks/{contentId}` and template-literal equivalents ``/api/example/bookmarks/${contentId}``), case folding, and Unicode NFC normalization.
- **Anti-Inflation Term-Frequency Rule:**
  - Every contiguous raw lexical unit contributes exactly `1.0` to `rawTokenCount` (document length), regardless of how many sub-parts an identifier decomposes into.
  - A simple token (1 part) contributes `1.0` to its normalized term.
  - A compound identifier (`parts.length >= 2`) contributes `1.0` to its normalized original identifier (e.g., `contenteditorpage`, `book_summary`, `card-bookmarks`) and `1 / parts.length` to each sub-part — bounding total split-part TF mass per occurrence at `<= 1.0` so identifier expansion never inflates document length or crowds out plain natural-language query terms.
  - Query terms are deduplicated, capped at weight `1.0`, and sorted lexicographically so IEEE-754 floating-point summation order is 100% deterministic.
- **No task-specific synonyms, boosted benchmark identifiers, or dataset-derived rules.**

### 1.2 Deterministic BM25 Inverted Index (`packages/retrieval/src/bm25.ts`)

- **Version:** `BM25_INDEX_VERSION = '1.0.0'`, configurable `k1` (default `1.2`) and `b` (default `0.75`).
- **Standard Robertson–Sparck Jones BM25 Scoring:**
  - \(\operatorname{IDF}(t) = \ln\!\left(\frac{N - df(t) + 0.5}{df(t) + 0.5} + 1\right)\)
  - \(\operatorname{score}(D, t) = w_Q(t) \cdot \operatorname{IDF}(t) \cdot \frac{tf(t, D) \cdot (k_1 + 1)}{tf(t, D) + k_1 \cdot \left(1 - b + b \cdot \frac{|D|}{\operatorname{avgdl}}\right)}\)
- **Explicit Field Weighting (BM25F-style linear combination prior to saturation & length normalization):**

| Indexed Field | Default Weight | Rationale |
| --- | ---: | --- |
| `symbolName` | `2.00` | Primary declaration identifier (function, hook, component, schema) |
| `enclosingSymbol` | `1.50` | Owning component/hook context for decomposed child chunks |
| `file` | `1.25` | Module and feature directory path segments |
| `text` | `1.00` | Verbatim post-redaction source body (baseline) |
| `kind` | `0.75` | AST chunk kind (`validation-schema`, `mutation-config`, `query-config`, etc.) |

- **Canonical Tie-Breaking:** `score desc -> matchedTerms.length desc -> file asc -> span.startLine asc -> span.startColumn asc -> chunkId asc`.
- **Explicit Provenance:** Every `Bm25SearchHit` returns `chunkId`, `score`, per-term `matchedTerms` (`term`, `idf`, `tf`, `queryWeight`, `contribution`, `matchedFields`), `file`, `kind`, `symbolName`, `enclosingSymbol`, `span`, `completeness`, `redacted`, `contentHash`, `sourceFileHash`, and `untrustedSourceData: true`.
- **Safety, Deduplication & Invalidation:**
  - Indexes **only** safety-verified `SourceChunk`s (`schemaVersion === '1.0.0'`, `untrustedSourceData === true`, `sha256(text) === contentHash`).
  - Refuses chunks belonging to files listed in `sourceIssues` (`rejected-source-file`) or whose `sourceFileHash` disagrees with `expectedFileHashes` (`stale-file-hash`).
  - Sorts inputs canonically by `(id, contentHash)` and deduplicates duplicate `chunk.id` entries deterministically (`diagnostics.duplicateChunkIds`).
  - `isBm25IndexStale(index, currentFileHashes)` detects modified, removed, and added files so callers invalidate and rebuild cleanly after source edits.
- **Optional Candidate Filtering (Zero Score Fusion):** `files`, `kinds`, `symbols`, and `allowedChunkIds` narrow candidates while leaving pure BM25 scores completely unmodified.

### 1.3 Budget-Aware Lexical Assembly (`packages/retrieval/src/assemble.ts`)

- `assembleBm25Context(index, query, options)` (`BM25_CONTEXT_VERSION = '0.1.0-experimental'`) greedily packs ranked non-overlapping chunks (`omittedByOverlap`) within exact serialized UTF-16 character and UTF-8 byte budgets.
- Never silently truncates chunks; `validateBm25Envelope` verifies referential integrity, SHA-256 text hashes, non-overlap, and exact budget compliance.

---

## 2. Changed Files

| Package | File | Purpose |
| --- | --- | --- |
| `@fssync/retrieval` | `packages/retrieval/package.json`, `tsconfig.json` | New zero-dependency workspace package |
| `@fssync/retrieval` | `packages/retrieval/src/types.ts` | Versioned BM25 index, search, staleness, and envelope types |
| `@fssync/retrieval` | `packages/retrieval/src/tokenize.ts` | Deterministic code-aware tokenizer with anti-inflation TF handling |
| `@fssync/retrieval` | `packages/retrieval/src/bm25.ts` | Inverted index, BM25 scoring, provenance, filters, memory estimate, staleness check |
| `@fssync/retrieval` | `packages/retrieval/src/assemble.ts` | Budget-aware non-overlapping lexical context assembly & integrity validator |
| `@fssync/retrieval` | `packages/retrieval/src/index.ts` | Public exports |
| `@fssync/retrieval` | `packages/retrieval/src/{tokenize,bm25,assemble}.test.ts` | 12 unit & real-file redaction/invalidation tests |
| `@fssync/eval` | `packages/eval/package.json`, `src/bm25-strategy.ts`, `src/index.ts`, `src/bm25-strategy.test.ts` | Offline `createBm25LexicalStrategy` wrapper & regression test |
| Workspace | `vitest.config.ts` | Added `@fssync/retrieval` source alias |
| Docs | `docs/iterations/f6-4b-bm25-evaluation.json`, `docs/iterations/f6-4b-bm25-lexical-retrieval.md` | Evaluation artifact and report |

Unmodified in F6.4b: `apps/mcp-server/**`, `packages/context/src/compact.ts`, `packages/eval/src/dataset.ts`, historical baselines, and Synprivx source/config/Skill.

---

## 3. Quality Gates & Test Results

- `pnpm build`: **PASS** (all 10 workspace packages)
- `pnpm test`: **PASS** (**31/31 test files, 308/308 tests** — includes hand-calculated BM25 formula verification, identifier tokenization, rare vs common terms, TF saturation, length normalization, empty/unknown queries, deterministic tie-breaking, filters, duplicate chunk IDs, redacted/stale/tampered handling, index invalidation on file edit, multi-byte UTF-8 budget enforcement, overlap prevention, and regression compatibility)
- `pnpm lint`: **PASS** (0 errors, 0 warnings)
- `pnpm typecheck`: **PASS** (all 10 workspace packages)

---

## 4. Offline Evaluation (`synprivx-f6-3d-v2`)

### 4.1 Frozen Natural-Language Query Definitions

Frozen before evaluation directly from `task.query.description` in `synprivx-f6-3d-v2` (zero ground-truth fragments or answer terms injected):

| Task ID | Frozen Natural-Language Query |
| --- | --- |
| `explore-search-pagination` | `Explore search, category filter, and pagination behavior` |
| `saved-bookmark-removal` | `SavedPage content and idea bookmark listing and removal flow` |
| `concurrent-mutation-rollback` | `Per-item removal guard and rollback without clobbering concurrent removals` |
| `auth-cache-isolation` | `Auth store consumers, login path, and per-user cache isolation` |
| `reader-bookmark-sync` | `Reader pages and bookmark synchronization across content and idea views` |
| `api-contract-changes` | `Frontend dependents affected by DELETE /api/example/bookmarks/{contentId} contract change` |
| `content-editor-editorial-flow` | `ContentEditorPage editorial workflow, form serialization, publication guards, and admin API mutations` |

### 4.2 Index Construction, Size, Memory & Raw Query Latency (Frozen Synprivx)

| Metric | Measurement |
| --- | ---: |
| Indexed `SourceChunk` documents (`N`) | **333** (0 skipped, 0 duplicate IDs, 0 source issues) |
| Unique normalized terms | **2,338** |
| Total postings | **18,796** |
| Weighted average document length (`avgdl`) | **64.34** |
| Deterministic in-memory estimate (`estimatedMemoryBytes`) | **2,157,078 B (~2.06 MiB)** |
| `buildBm25Index` cold build latency | **93.21 ms** |
| `buildBm25Index` warm median / p95 (10 runs) | **70.27 ms / 84.02 ms** |
| Raw `searchBm25Index(topK=20)` warm latency (50 runs/task) | **0.050 – 0.194 ms** median (**0.076 – 0.347 ms** p95) |

### 4.3 Aggregate Comparison Across Budgets (`8K`, `16K`, `32K`, Uncapped `262K`)

> **Strict Separation Note:** Pure BM25 (`bm25-lexical`) and candidate-filtered BM25 (`bm25-lexical-graph-filtered`, zero score fusion) retrieve **AST source chunks only**. They intentionally return `0/20` OpenAPI operations, `0/3` static-analysis diagnostics, and `0/3` `analysisOmissions` — lexical retrieval is **not** a substitute for graph metadata retrieval. Token counts (`o200k_base` / `cl100k_base`) measure serialized JSON payloads only via local offline `gpt-tokenizer`.

| Strategy | Budget | Source Evidence (Comp / Part / Miss of 25) | Req. Fragment Recall (of 70) | Orphans / Val. Schemas Retained | Graph Metadata (Ops / Diags / Omissions) | Total Chars / UTF-8 Bytes | Non-Source Metadata Chars | `o200k_base` / `cl100k_base` Tokens | Warm Suite Median / Max Task P95 (ms) | Det / Int / Bud Violations |
| --- | ---: | :---: | ---: | :---: | :---: | :---: | ---: | :---: | :---: | :---: |
| **`bm25-lexical` (Pure BM25)** | **8,000** | **6 / 3 / 16** | **17/70 (24.3%)** | **4 / 1** | N/A (0 / 0 / 0) | 54,690 / 54,845 | 29,774 (54.4%) | 16,443 / 16,286 | 76.2 / 32.4 | 0 / 0 / 0 |
| `bm25-lexical-graph-filtered` | 8,000 | **11 / 1 / 13** | **28/70 (40.0%)** | 0 / 0 | N/A (0 / 0 / 0) | 54,812 / 54,978 | 27,575 (50.3%) | 16,338 / 16,125 | 15.9 / 7.1 | 0 / 0 / 0 |
| `experimental-graph-chunks` | 8,000 | 5 / 1 / 19 | 13/70 (18.6%) | 0 / 0 | **11/20 · 1/3 · 2/3** | 55,522 / 55,522 | 50,730 (91.4%) | 18,117 / 17,797 | 42.4 / 13.0 | 0 / 0 / 0 |
| **`bm25-lexical` (Pure BM25)** | **16,000** | **13 / 2 / 10** | **37/70 (52.9%)** | **5 / 1** | N/A (0 / 0 / 0) | 110,513 / 110,750 | 56,575 (51.2%) | 33,682 / 33,340 | 121.1 / 31.9 | 0 / 0 / 0 |
| `bm25-lexical-graph-filtered` | 16,000 | **16 / 3 / 6** | **49/70 (70.0%)** | 0 / 0 | N/A (0 / 0 / 0) | 99,422 / 99,611 | 44,274 (44.5%) | 29,648 / 29,223 | 28.9 / 9.2 | 0 / 0 / 0 |
| `experimental-graph-chunks` | 16,000 | 13 / 1 / 11 | 32/70 (45.7%) | 0 / 0 | **20/20 · 3/3 · 3/3** | 107,124 / 107,130 | 71,129 (66.4%) | 34,133 / 33,571 | 56.4 / 15.8 | 0 / 0 / 0 |
| **`bm25-lexical` (Pure BM25)** | **32,000** | **18 / 2 / 5** | **53/70 (75.7%)** | **12 / 2** | N/A (0 / 0 / 0) | 222,746 / 223,121 | 106,258 (47.7%) | 67,736 / 66,968 | 203.3 / 59.5 | 0 / 0 / 0 |
| `bm25-lexical-graph-filtered` | 32,000 | **20 / 3 / 2** | **60/70 (85.7%)** | 0 / 0 | N/A (0 / 0 / 0) | 170,177 / 170,400 | 73,451 (43.2%) | 51,032 / 50,244 | 55.9 / 19.6 | 0 / 0 / 0 |
| `experimental-graph-chunks` | 32,000 | 18 / 3 / 4 | 57/70 (81.4%) | 0 / 0 | **20/20 · 3/3 · 3/3** | 185,981 / 186,041 | 101,844 (54.8%) | 59,486 / 58,523 | 136.7 / 49.1 | 0 / 0 / 0 |
| **`bm25-lexical` (Pure BM25)** | **262,144** | **22 / 3 / 0** | **68/70 (97.1%)** | **64 / 18** | N/A (0 / 0 / 0) | 1,205,460 / 1,207,139 | 461,242 (38.3%) | 365,857 / 362,093 | 825.4 / 922.5 | 0 / 0 / 0 |
| `bm25-lexical-graph-filtered` | 262,144 | 22 / 3 / 0 | 68/70 (97.1%) | 2 / 2 | N/A (0 / 0 / 0) | 233,068 / 233,316 | 95,370 (40.9%) | 70,744 / 69,749 | 8.4 / 2.2 | 0 / 0 / 0 |
| `experimental-graph-chunks` | 262,144 | **23 / 2 / 0** | **70/70 (100.0%)** | 2 / 2 | **20/20 · 3/3 · 3/3** | 345,955 / 346,064 | 164,709 (47.6%) | 110,514 / 108,943 | 302.8 / 123.2 | 0 / 0 / 0 |

Across all **84 runs** (3 strategies × 4 budgets × 7 tasks): **0 determinism failures**, **0 integrity violations**, **0 budget violations**, and **0 duplicate/overlapping source lines**.

### 4.4 Evidence Recall@K (Budget-Independent Ranked Quality)

| Cutoff `K` | Pure BM25 Complete (of 25) | Pure BM25 Fragment Recall (of 70) | Pure BM25 Orphans / Val. Schemas | Graph-Filtered BM25 Complete (of 25) | Graph-Filtered BM25 Fragment Recall (of 70) |
| :---: | :---: | :---: | :---: | :---: | :---: |
| **@3** | 4 (16.0%) | 11/70 (15.7%) | 0 / 0 | 6 (24.0%) | 16/70 (22.9%) |
| **@5** | 4 (16.0%) | 11/70 (15.7%) | 3 / 1 | 9 (36.0%) | 23/70 (32.9%) |
| **@10** | 9 (36.0%) | 22/70 (31.4%) | 4 / 1 | 12 (48.0%) | 34/70 (48.6%) |
| **@15** | 12 (48.0%) | 34/70 (48.6%) | 5 / 1 | 15 (60.0%) | 46/70 (65.7%) |
| **@20** | 14 (56.0%) | 41/70 (58.6%) | 5 / 1 | 17 (68.0%) | 51/70 (72.9%) |

### 4.5 Per-Task Results (`8K` and `16K` Budgets)

| Task (Analyzable Reqs / Frags) | Pure BM25 @ 8K | Graph-Filtered BM25 @ 8K | Graph Chunks @ 8K | Pure BM25 @ 16K | Graph-Filtered BM25 @ 16K | Graph Chunks @ 16K |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `explore-search-pagination` (4 / 10) | 0c+1p (2f) | **1c (4f)** | 0c (0f, 0 ch) | **2c (6f)** | **2c (6f)** | 1c (2f) |
| `saved-bookmark-removal` (3 / 10) | 0c+1p (1f) | **1c (2f)** | 0c (0f, 0 ch) | **2c (6f)** | **2c (6f)** | 1c (2f) |
| `concurrent-mutation-rollback` (3 / 7) | 1c (2f) | **3c (7/7f)** | **3c (7/7f)** | 2c (4f) | **3c (7/7f)** | **3c (7/7f)** |
| `auth-cache-isolation` (3 / 9) | **1c+1p (3f)** | **1c+1p (3f)** | 0c (0f, 0 ch) | 1c+1p (3f) | **2c (7f)** | 2c (5f) |
| `reader-bookmark-sync` (3 / 8) | 1c (3f) | **2c (6f)** | 0c+1p (2f) | 1c (3f) | **2c+1p (8/8f)** | **2c+1p (8/8f)** |
| `api-contract-changes` (3 / 6) | **3c (6/6f)** | **3c (6/6f)** | 2c (4f) | **3c (6/6f)** | **3c (6/6f)** | **3c (6/6f)** |
| `content-editor-editorial-flow` (6 / 20) | 0c (0f, 6 ch) | 0c (0f, 6 ch) | 0c (0f, 0 ch) | **2c+1p (9f)** | **2c+1p (9f)** | 1c (2f) |

### 4.6 Deep-Dive: `ContentEditorPage` and `ExplorePage` at `8K` & `16K` + Graph Metadata Overhead

| Task & Budget | Graph Metadata Skeleton Alone | `experimental-graph-chunks` | Pure BM25 (`bm25-lexical`) | Graph-Filtered BM25 | Verdict |
| --- | ---: | :---: | :---: | :---: | --- |
| `ContentEditorPage` @ **8K** | **7,972 chars** (99.7% of 8K) | 0c · **0/20 frags** (0 ch) | 0c · **0/20 frags** (6 ch) | 0c · **0/20 frags** (6 ch) | **Tie at 0/20 — for two distinct reasons:** graph chunks had 0 bytes left after its 7,972-char skeleton; BM25 fit 6 chunks, but short JSX/state chunks sharing `enclosingSymbol: "ContentEditorPage"` + `"admin"` ranked 1–5 ahead of longer behavioral functions (`persist`, `toContentInput`, `publicationBlock`). |
| `ContentEditorPage` @ **16K** | **9,483 chars** (59.3% of 16K) | 1c · **2/20 frags** (6 ch) | **2c+1p · 9/20 frags** (16 ch) | **2c+1p · 9/20 frags** (16 ch) | **Clear BM25 win (+4.5× fragments):** BM25 retrieves `publicationBlock`, `toContentInput`, and `editorialActions` inside 16K, whereas graph chunks spend 9,483 chars on metadata and pack earlier-line children. |
| `ExplorePage` @ **8K** | **7,958 chars** (99.5% of 8K) | 0c · **0/10 frags** (0 ch) | 0c+1p · **2/10 frags** (6 ch) | **1c · 4/10 frags** (6 ch) | **Clear BM25 win:** pure BM25 surfaces `ExplorePage.results`, `searchContent`, and orphan `exploreSearchDebounceMs..pageSize` in top-5; graph-filtered BM25 reaches 4/10 fragments while graph chunks fit 0 chunks. |
| `ExplorePage` @ **16K** | **9,884 chars** (61.8% of 16K) | 1c · **2/10 frags** (9 ch) | **2c · 6/10 frags** (16 ch) | **2c · 6/10 frags** (15 ch) | **Clear BM25 win (+3.0× fragments):** both pure and graph-filtered BM25 reach 6/10 fragments vs 2/10 for graph chunks. |

**Graph Metadata Overhead (Separated Explicitly):** On the four largest tasks (`explore-search-pagination`, `saved-bookmark-removal`, `auth-cache-isolation`, `content-editor-editorial-flow`), `experimental-graph-chunks`'s non-chunk graph metadata skeleton consumes **7,958 – 7,972 chars** at 8K (leaving `0` chunks) and **7,844 – 9,884 chars** at 16K (**49% – 62%** of the total budget). By contrast, pure BM25 has no graph skeleton, though its per-chunk JSON envelope metadata (`id`, `hash`, `matched`, `fields`) still represents **44% – 54%** of total serialized characters at 8K–16K.

### 4.7 Orphan Chunk & Validation-Schema Retrieval

- All **6/6** Synprivx `validation-schema` chunks are true graph orphans (`orphanChunkIds` in F6.4a.3).
- Across the 7 frozen tasks, pure BM25 retrieves **4 orphan chunks (1 `validation-schema`) at 8K**, **5 orphans (1 `validation-schema`) at 16K**, and **12 orphans (2 `validation-schema`s) at 32K** — including `exploreSearchDebounceMs..pageSize` at **Rank 5** for `explore-search-pagination` with zero graph seeds.
- On an independent generic natural-language probe (`"zod validation schema form input fields"`), pure BM25 retrieves **3/6** orphan `validation-schema` chunks in top-10 (`ProfilePage.tsx:schema` #7, `AuthPages.tsx:loginSchema` #8, `CategoriesPage.tsx:schema` #10) and **4/6** in top-20 (`AuthPages.tsx:registerSchema` #13) with no graph seeds required.

---

## 5. Limitations

1. **No Graph Metadata, Contracts, or Diagnostics:** Pure BM25 returns `0` API operation contracts, `0` structural diagnostics, and `0` `analysisOmissions`. It cannot replace graph traversal for impact analysis or API contract verification.
2. **Vocabulary Mismatch Without Semantic/Graph Expansion:** On `auth-cache-isolation` uncapped, pure BM25 misses 2/9 fragments (`68/70` total) where relevant consumer code uses domain identifiers not appearing in the natural-language query (`"Auth store consumers, login path, and per-user cache isolation"`).
3. **Short-Chunk Length Bias Inside Large Components:** In `ContentEditorPage.tsx` at 8K, short `jsx-section` / `variable` chunks sharing `enclosingSymbol: "ContentEditorPage"` outrank longer behavioral functions (`persist`, `toContentInput`), delaying behavioral hits until 16K.
4. **Uncapped Greedy Assembly Cost & Per-Chunk JSON Overhead:** While raw `searchBm25Index` runs in **0.05 – 0.19 ms**, greedy re-serialization of 200+ chunks at `262,144` budget reached `825 ms` across 7 tasks (and `bm25-lexical` JSON metadata takes ~45–54% of payload chars at tight budgets). Incremental byte-delta estimation or tighter chunk keys would eliminate this overhead.

---

## 6. Recommendations for F6.5 Hybrid Retrieval

1. **Fuse Graph Reachability with BM25 via Deterministic Reciprocal Rank Fusion (RRF) or Candidate-Scoped Hybrid Scoring:** Restricting pure BM25 to graph-reached candidates (even *before* score fusion!) already jumped 8K fragment recall from **18.6% → 40.0%** (`13/70 → 28/70`), 16K from **45.7% → 70.0%** (`32/70 → 49/70`), and 32K from **81.4% → 85.7%** (`57/70 → 60/70`) while shrinking uncapped payload **5.2×** (`1.21M → 233K` chars). Adding a small bounded **orphan lexical rescue slot** (e.g., top-2 pure-BM25 orphan chunks such as `validation-schema` or module constants like `exploreSearchDebounceMs`) will preserve pure BM25's orphan recall advantage too.
2. **Combine BM25 with Behavioral Chunk-Kind Priors:** Slightly down-weighting `jsx-section` / `variable` relative to `mutation-config` / `query-config` / `function` / `validation-schema` during hybrid ranking directly addresses `ContentEditorPage` at 8K without dataset-specific hacks.
3. **Compact the Graph Metadata Skeleton for Tight Budgets (`<= 16K`):** Adopting `compact.ts`'s file-grouped symbol tuples for the hybrid envelope's graph section can cut the 8K–16K graph metadata floor from **~8–10 KB down to ~4–5 KB**, preserving 100% of API operations, high-signal diagnostics, and `analysisOmissions` while freeing **3–5 KB** for top-ranked source chunks at 8K.
4. **Optimize Greedy Budget Packing:** Replace repeated full-envelope `JSON.stringify` trials with per-chunk serialized-entry caching plus a single final exact `JSON.stringify` verification pass so even uncapped 300-chunk assemblies stay under `< 5 ms`.
