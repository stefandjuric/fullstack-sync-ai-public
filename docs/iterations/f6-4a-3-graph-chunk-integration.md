# F6.4a.3 — AST Chunk and Dependency Graph Integration

- **Status:** Complete (experimental, offline only — awaiting approval)
- **Frozen Evaluation Target:** Synprivx (`HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`; source, config, and OpenAPI unmodified — only the pre-existing approved F6.3d.6 `.cursor/skills/fullstack-sync-ai/SKILL.md` edit is present in git status)
- **Evaluation Dataset:** `synprivx-f6-3d-v2` (schema `2.0.0`, unmodified; OpenAPI SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`, 37 operations — checkpoint verified)
- **Machine-Readable Artifact:** `docs/iterations/f6-4a-3-graph-chunk-evaluation.json`

---

## 1. Architecture Overview

F6.4a.3 integrates the F6.4a.1/2 AST source chunk pipeline with the existing `@fssync/core` dependency graph and `@fssync/context` deterministic traversal while keeping **all production MCP retrieval, MCP schemas, and production `compact.ts` serialization completely untouched**.

### 1.1 Bidirectional Graph-Chunk Index (`packages/core/src/chunk-graph-index.ts`)

`buildGraphChunkIndex(snapshot, chunks)` constructs an immutable, deterministic `GraphChunkIndex` (`GRAPH_CHUNK_INDEX_VERSION = '1.0.0'`) with zero filesystem I/O and zero fabricated graph edges:

- **Graph node ID → Chunks:** `chunksByNodeId` (direct verified links) and `getChunksForNode(nodeId, { includeInherited })` (explicitly distinguishing `association: 'direct'` vs `'inherited'`).
- **Chunk ID → Graph nodes:** `directNodesByChunkId`, `inheritedNodesByChunkId` (cycle-safe `parentChunkId` walk), `moduleNodeByChunkId` (`module:<file>` tracked strictly separately from symbol ownership), and `getNodesForChunk(chunkId)`.
- **Parent / Child hierarchy:** `parentByChunkId`, `childrenByChunkId`, `getAncestors(chunkId)`, and `getDescendants(chunkId, maxDepth)` — all cycle-safe via visited sets and deterministically sorted by `(startLine, startColumn, id)`.
- **File and Enclosing-Symbol lookup:** `chunksByFile` / `getChunksInFile(file)` and `chunksByEnclosingSymbol` / `getChunksByEnclosingSymbol(symbolOrKey)` (supports both exact `file#symbol` keys and unqualified symbol names).
- **API Operation linkage:** `chunksByOperationId` / `getChunksForOperation(operationId)` links `API_OPERATION` nodes to source chunks **strictly through existing `API_CALL -> API_OPERATION` (`CONSUMES_API`) edges** and verified `API_CALL -> chunk` links, preserving `callNodeId` provenance.
- **Explicit Index Diagnostics:**
  - `orphanChunkIds`: chunks with neither direct nor inherited symbol/call/operation graph links (never silently attached to a fake symbol; their file's `MODULE` node is reported separately in `moduleNodeByChunkId`).
  - `ambiguousOwnership`: chunks directly overlapping multiple symbol graph nodes (`FUNCTION`, `REACT_COMPONENT`, `REACT_HOOK`, `DTO`, `TEST`) that do **not** share a single lexical root via existing `ENCLOSED_BY` edges. Nested symbols sharing one `ENCLOSED_BY` root are tracked separately as `coLocatedMultiSymbolChunks` rather than falsely flagged as ambiguous.
  - `invalidReferences`: explicit diagnostics for missing `graphNodeIds`, missing `parentChunkId`, missing `childChunkIds`, parent/child asymmetry, or parent cycles.

### 1.2 Experimental Graph-Assisted Chunk Retrieval (`packages/context/src/chunk-retrieval.ts`)

`retrieveGraphAssistedChunks(snapshot, index, request, options)` (`EXPERIMENTAL_CHUNK_CONTEXT_VERSION = '0.1.0-experimental'`) is strictly offline and experimental:

- **Exact Seed & Traversal Reuse:** Reuses `@fssync/context`'s `validateRequest`, `lookupSeeds` (`symbol`, `file`, `nodeId`, `operation`), `retrieveContext` (cycle-safe BFS respecting `direction`, `maxDepth`, `relation`, `edgeType`), and `buildDiagnosticIndex`. `description` is stored as metadata only and never used for retrieval.
- **Candidate Selection & Bounded Expansion:**
  1. Direct graph node → chunk links (`assoc: 'direct'`) and `API_OPERATION` → callsite chunks (`assoc: 'operation-callsite'`).
  2. Bounded upward expansion: enclosing `decomposed-header` ancestors (`assoc: 'enclosing-header'`).
  3. Bounded downward expansion for seed `decomposed-header` chunks: depth capped at `maxChildExpansionDepth = 2` and count capped at `maxInlineChildrenPerOwner = 18`, ordered by behavioral priority (`mutation-config`, `query-config`, `function`, `hook`, `handler`, `callback`, `effect`, `control-flow`, `validation-schema`, then `jsx-action-block`, then remaining children).
  4. Tightly bounded hook-config child expansion for distance-1 reached decomposed components: only direct `query-config`, `mutation-config`, and `effect` children (`depth = 1`, capped at `maxReachedOwnerHookChildren = 4`), explicitly marked `assoc: 'inherited'`. JSX sections and arbitrary siblings are never automatically expanded.
  5. Seed-file `validation-schema` chunks explicitly marked `assoc: 'module-co-located'` (never fabricated as graph edges).
- **Deterministic Ranking & Overlap Prevention:**
  - `tier(0: seed-direct/op-callsite, 1: reached-direct, 2: enclosing-header, 3: seed-inline-behavior, 4: seed-inline-jsx-action, 5: reached-d1-hook-child or seed-file-validation-schema, 6: seed-inline-other) -> distance -> kind -> file -> startLine -> startColumn -> chunkId`.
  - Strict non-overlapping `(file, startLine:startColumn .. endLine:endColumn)` guard removes any overlapping lower-ranked chunk (`omittedByOverlap`), guaranteeing zero duplicate source lines.
- **Exact Budget-Aware Assembly (Complete Serialized Payload):**
  - Accounts for the **entire serialized JSON string** in both UTF-16 characters and UTF-8 bytes (`validateExperimentalChunkEnvelope` verifies structural referential integrity, non-overlap, non-truncation, and exact budget compliance).
  - **Protected Omissions & High-Signal Diagnostics:** Up to `protectedOmissionsCap = 6` relevant `analysisOmissions` and non-boundary diagnostics (`unresolved-local`, `unknown`, `unsupported-pattern`) are protected ahead of lower-priority source chunks.
  - Chunks are packed greedily in deterministic rank order **only when they fit completely** — chunks are never silently truncated, and every retained chunk preserves its exact `span`, `completeness` (`st`), `contentHash` (`hash`), `untrusted: true` boundary marker, and verbatim post-redaction `text`.
  - Leftover budget after chunks is used for overflow `analysisOmissions` and lower-priority `framework-boundary` / `external-boundary` diagnostics.

### 1.3 Offline Evaluation Wrapper (`packages/eval/src/chunk-strategy.ts`)

`createGraphAssistedChunkStrategy({ index, sourceIssues, retrievalOptions })` implements `@fssync/eval`'s `RetrievalStrategy` interface so `experimental-graph-chunks` is evaluated through the exact same `runBenchmark` / `evaluateStrategyResult` pipeline as `deterministic-task-context`, `compact-metadata`, and `compact-snippets`.

---

## 2. Frozen Synprivx Graph-Chunk Index Verification

Verified on frozen Synprivx (`HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`, 333 AST chunks extracted across all frontend files, 0 source extraction issues, 0 truncated chunks):

| Index Metric | Verified Count | Notes |
| --- | ---: | --- |
| Total AST chunks | **333** | Matches F6.4a.2 exactly (0 truncated, 0 duplicate spans) |
| Direct graph-linked chunks | **202** | Verified against existing `snapshot.nodes` |
| Inherited graph-linked chunks | **105** | Linked via `parentChunkId` to a direct-linked ancestor |
| True orphan chunks | **26** | No symbol/call/operation node (17 `variable`, 6 `validation-schema`, 2 `control-flow`, 1 `function` — `ApiError` class/helper); all 26 reside in files with a `MODULE` node exposed separately via `moduleNodeByChunkId` |
| Co-located multi-symbol chunks | **25** | Nested symbols sharing a single `ENCLOSED_BY` lexical root (expected, not ambiguous) |
| Ambiguous ownership chunks | **2** | `stores/auth.ts:useAuth` (6 symbols) & `stores/theme.ts:useTheme` (4 symbols) — Zustand store action methods lack `ENCLOSED_BY` edges to their store hook |
| Invalid references | **0** | Zero missing graph nodes, broken parent/child links, or cycles |
| Linked `API_OPERATION`s | **33** | Across **44** verified `API_OPERATION -> API_CALL -> SourceChunk` callsite links |

Check sum: `202 direct + 105 inherited + 26 orphan = 333 total chunks` (100% accounted for; no unlinked chunk is assumed to have a graph-linked ancestor).

---

## 3. Changed Files

| Package | File | Purpose |
| --- | --- | --- |
| `@fssync/core` | `packages/core/src/chunk-graph-index.ts` | Bidirectional `GraphChunkIndex`, direct/inherited/orphan/ambiguous/invalid classification, `API_OPERATION` callsite linkage |
| `@fssync/core` | `packages/core/src/index.ts` | Export `buildGraphChunkIndex`, `GRAPH_CHUNK_INDEX_VERSION`, and index types |
| `@fssync/core` | `packages/core/src/chunk-graph-index.test.ts` | Unit & frozen-Synprivx verification tests for bidirectional index |
| `@fssync/context` | `packages/context/src/chunk-retrieval.ts` | Experimental offline `retrieveGraphAssistedChunks` and `validateExperimentalChunkEnvelope` |
| `@fssync/context` | `packages/context/src/index.ts` | Export experimental chunk retrieval functions and types |
| `@fssync/context` | `packages/context/src/chunk-retrieval.test.ts` | Unit tests for seeds, cycles, bounded expansion, determinism, exact budgets, diagnostic/omission retention, overlap/redaction/stale handling, and v2/compact regression compatibility |
| `@fssync/eval` | `packages/eval/src/chunk-strategy.ts` | Offline `createGraphAssistedChunkStrategy` `RetrievalStrategy` wrapper |
| `@fssync/eval` | `packages/eval/src/index.ts` | Export `createGraphAssistedChunkStrategy` |
| Docs | `docs/iterations/f6-4a-3-graph-chunk-evaluation.json` | Complete machine-readable evaluation artifact (all 4 strategies × 4 budgets × 7 tasks) |
| Docs | `docs/iterations/f6-4a-3-graph-chunk-integration.md` | This report |

Unmodified in F6.4a.3 (verified): `packages/context/src/compact.ts`, `apps/mcp-server/**`, `packages/eval/src/dataset.ts`, historical iteration baselines, and `/home/devuser/Desktop/example-eval-app` source/config/Skill (`HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`).

---

## 4. Quality Gates & Test Results

- `pnpm build`: **PASS** (all 9 workspace packages)
- `pnpm test`: **PASS** (**27/27 test files, 292/292 tests** — includes `chunk-graph-index.test.ts`, `chunk-retrieval.test.ts`, `no-execute.test.ts`, `compact.test.ts`, CLI & MCP suites)
- `pnpm lint`: **PASS** (0 warnings, 0 errors)
- `pnpm typecheck`: **PASS** (all 9 workspace packages)

---

## 5. Offline Evaluation Results (`synprivx-f6-3d-v2`)

### 5.1 Cold Build Latency (Frozen Synprivx)

| Phase | Cold Time (ms) |
| --- | ---: |
| Graph snapshot build (`buildProjectDependencyGraph`) | 7,485.06 |
| AST source chunk extraction (`extractProjectSourceChunks`) | 3,266.79 |
| Bidirectional graph-chunk index (`buildGraphChunkIndex`) | **2.64** |
| Total cold setup (graph-only strategies) | 7,485.06 |
| Total cold setup (graph + chunks + index) | 10,754.50 |

Indexing 333 chunks against the full Synprivx dependency graph adds only **2.64 ms**.

### 5.2 Aggregate Comparison Across All 4 Strategies × 4 Budgets

> **Methodological note on IR Precision/Recall:** `Graph IR Prec` and `Graph IR Rec` below are computed strictly over the symbol, `API_OPERATION`, and diagnostic ground-truth units defined in `synprivx-f6-3d-v2`. This evaluation does **not** claim chunk-level IR precision because no chunk-level relevance ground truth exists. Token counts (`o200k_base` / `cl100k_base`) measure exact serialized JSON payloads only via local offline `gpt-tokenizer@3.4.0`.

| Strategy | Budget | Analyzable Evid. (Comp / Part / Miss of 25) | Recall vs Uncapped | Req. Frags (of 70) | `analysisOmissions` Retained (of 3) | Rel. Ops (of 20) | Rel. Diags (of 3) | Graph IR Prec / Snap Rec | Unique / Dup Lines | Total Chars | Total UTF-8 Bytes | `o200k_base` Tokens | `cl100k_base` Tokens | Warm Suite Median (ms) |
| --- | ---: | :---: | ---: | ---: | ---: | ---: | ---: | :---: | :---: | ---: | ---: | ---: | ---: | ---: |
| `deterministic-task-context` (v2) | 8,000 | 0 / 0 / 25 | — | 0/70 (0.0%) | 0/3 | 7/20 | 1/3 | 0.380 / 0.416 | 0 / 0 | 54,059 | 54,059 | 15,203 | 15,111 | 30.21 |
| `compact-metadata` | 8,000 | 0 / 0 / 25 | — | 0/70 (0.0%) | 3/3 | 20/20 | 3/3 | 0.185 / 1.000 | 0 / 0 | 43,722 | 43,722 | 15,122 | 14,743 | 24.94 |
| `compact-snippets` | 8,000 | 6 / 8 / 11 | 50.0% | 29/70 (41.4%) | 0/3 | 20/20 | 3/3 | 0.277 / 0.981 | 427 / 0 | 52,868 | 52,882 | 17,118 | 16,754 | 80.14 |
| **`experimental-graph-chunks`** | **8,000** | **5 / 1 / 19** | **21.7%** | **13/70 (18.6%)** | **2/3** | **11/20** | **1/3** | **0.215 / 0.971** | **119 / 0** | **55,522** | **55,522** | **18,117** | **17,797** | **26.24** |
| `deterministic-task-context` (v2) | 16,000 | 0 / 0 / 25 | — | 0/70 (0.0%) | 0/3 | 14/20 | 2/3 | 0.283 / 0.679 | 0 / 0 | 106,292 | 106,292 | 31,552 | 31,256 | 34.52 |
| `compact-metadata` | 16,000 | 0 / 0 / 25 | — | 0/70 (0.0%) | 3/3 | 20/20 | 3/3 | 0.179 / 1.000 | 0 / 0 | 45,317 | 45,317 | 15,620 | 15,240 | 14.65 |
| `compact-snippets` | 16,000 | 11 / 9 / 5 | 91.7% | 49/70 (70.0%) | 0/3 | 20/20 | 3/3 | 0.233 / 1.000 | 1,388 / 0 | 97,153 | 97,183 | 30,314 | 29,787 | 85.12 |
| **`experimental-graph-chunks`** | **16,000** | **13 / 1 / 11** | **56.5%** | **32/70 (45.7%)** | **3/3** | **20/20** | **3/3** | **0.190 / 1.000** | **834 / 0** | **105,970** | **105,976** | **33,790** | **33,219** | **45.82** |
| `deterministic-task-context` (v2) | 32,000 | 0 / 0 / 25 | — | 0/70 (0.0%) | 2/3 | 20/20 | 3/3 | 0.236 / 0.963 | 0 / 0 | 190,816 | 190,816 | 57,899 | 57,268 | 42.23 |
| `compact-metadata` | 32,000 | 0 / 0 / 25 | — | 0/70 (0.0%) | 3/3 | 20/20 | 3/3 | 0.179 / 1.000 | 0 / 0 | 45,317 | 45,317 | 15,620 | 15,240 | 13.24 |
| `compact-snippets` | 32,000 | 11 / 11 / 3 | 91.7% | 55/70 (78.6%) | 1/3 | 20/20 | 3/3 | 0.206 / 1.000 | 3,122 / 0 | 171,853 | 171,908 | 51,831 | 50,890 | 78.54 |
| **`experimental-graph-chunks`** | **32,000** | **18 / 3 / 4** | **78.3%** | **57/70 (81.4%)** | **3/3** | **20/20** | **3/3** | **0.192 / 1.000** | **2,188 / 0** | **185,911** | **185,971** | **59,435** | **58,456** | **76.20** |
| `deterministic-task-context` (v2) | 262,144 | 0 / 0 / 25 | — | 0/70 (0.0%) | 3/3 | 20/20 | 3/3 | 0.179 / 1.000 | 0 / 0 | 261,690 | 261,690 | 78,072 | 77,120 | 27.09 |
| `compact-metadata` | 262,144 | 0 / 0 / 25 | — | 0/70 (0.0%) | 3/3 | 20/20 | 3/3 | 0.179 / 1.000 | 0 / 0 | 45,324 | 45,324 | 15,620 | 15,240 | 14.18 |
| `compact-snippets` | 262,144 | 12 / 10 / 3 | 100.0% | 57/70 (81.4%) | 3/3 | 20/20 | 3/3 | 0.179 / 1.000 | 4,196 / 0 | 223,062 | 223,125 | 67,076 | 65,807 | 53.90 |
| **`experimental-graph-chunks`** | **262,144** | **23 / 2 / 0** | **100.0%** | **70/70 (100.0%)** | **3/3** | **20/20** | **3/3** | **0.179 / 1.000** | **4,597 / 0** | **345,955** | **346,064** | **110,514** | **108,943** | **44.48** |

**Determinism, Integrity, and Budget Enforcement:** Across all **112 runs** (4 strategies × 4 budgets × 7 tasks): **0 determinism failures** (100% byte-identical on repeat runs), **0 structural integrity violations**, **0 budget violations**, and **0 duplicate/overlapping source lines**.

### 5.3 Per-Task Breakdown (`compact-snippets` vs `experimental-graph-chunks`)

| Task | Analyzable Reqs (Frags) | `compact-snippets` @ 8K | `exp-chunks` @ 8K | `compact-snippets` @ 16K | `exp-chunks` @ 16K | `compact-snippets` @ 32K | `exp-chunks` @ 32K | `compact-snippets` Uncapped | `exp-chunks` Uncapped |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `explore-search-pagination` | 4 (10) | 1c (4f) | 0c (0f, 0/82 ch) | 1c (4f) | 1c (2f, 8/82 ch) | 1c (4f) | **2c (6f)** | 1c (4f) | **4c (10/10f)** |
| `saved-bookmark-removal` | 3 (10) | 0c+1p (0f) | 0c (0f, 0/47 ch) | **2c+1p (8f)** | 1c (2f, 8/47 ch) | 2c+1p (8f) | 2c (6f) | 2c+1p (8f) | **3c (10/10f)** |
| `concurrent-mutation-rollback` | 3 (7) | 2c+1p (7f) | **3c (7/7f)** | 2c+1p (7f) | **3c (7/7f)** | 2c+1p (7f) | **3c (7/7f)** | 2c+1p (7f) | **3c (7/7f)** |
| `auth-cache-isolation` | 3 (9) | 1c+1p (5f, 0 om) | 0c (0f, **2 om**) | 1c+1p (5f, 0 om) | **2c (5f, 2 om)** | 1c+2p (7f, 0 om) | **2c+1p (7f, 2 om)** | 2c+1p (9f, 2 om) | **3c (9/9f, 2 om)** |
| `reader-bookmark-sync` | 3 (8) | 0c+3p (3f) | 0c+1p (2f) | 0c+3p (3f) | **2c+1p (8/8f)** | 0c+3p (3f) | **2c+1p (8/8f)** | 0c+3p (3f) | **2c+1p (8/8f)** |
| `api-contract-changes` (+1 C# out-of-scope) | 3 (6) | 1c+2p (6f) | **2c (4f)** | 1c+2p (6f) | **3c (6/6f)** | 1c+2p (6f) | **3c (6/6f)** | 1c+2p (6f) | **3c (6/6f)** |
| `content-editor-editorial-flow` | 6 (20) | 1c (4f, 0 om) | 0c (0f, 0 om) | **4c+1p (16f, 0 om)** | 1c (2f, **1 om**) | 4c+2p (20f, 1 om) | 4c+1p (17f, 1 om) | 4c+2p (20f, 1 om) | **5c+1p (20/20f, 1 om)** |

### 5.4 Error & Gap Attribution Separation (26 Total Requirements: 25 Analyzable + 1 Out-of-Scope)

| Category | `compact-snippets` (8K / 16K / 32K / Uncapped) | `experimental-graph-chunks` (8K / 16K / 32K / Uncapped) | Root Cause |
| --- | :---: | :---: | --- |
| **Analyzer scope limitations** | 1 / 1 / 1 / 1 | 1 / 1 / 1 / 1 | `ev-contract-backend-handler` (ASP.NET C# `BookmarkEndpoints` DELETE handler) is outside React/TS frontend scope for every strategy. |
| **Extraction gaps** | 11 / 12 / 13 / **13** | 1 / 1 / 2 / **2*** | `compact-snippets` truncates large components at fixed line/char caps (`13/25` analyzable requirements cannot complete even uncapped). `experimental-graph-chunks` has **0 missing required code fragments uncapped (`70/70`)**; the 2* items flagged `partial` by line-range counting (`ev-reader-detail-api` missing only blank line `publicContent.ts:60` between `getContent` and `getIdea`; `ev-editor-form-generation-guard` missing only blank line `ContentEditorPage.tsx:200` between `beginPersist` and `acceptSaved`) retain 100% of required behavioral code. |
| **Retrieval misses** | 0 / 0 / 0 / 0 | 0 / 0 / 0 / **0** | Graph seeds + bounded distance-1 hook-config child expansion + seed-file validation schema co-location reach every analyzable requirement (`70/70` fragments uncapped). |
| **Budget omissions** | 8 / 2 / 1 / 0 | **19 / 11 / 5 / 0** | Dominant bottleneck for `experimental-graph-chunks` at 8K–16K: (1) experimental metadata skeleton (~8 KB on large tasks) leaves little/zero chunk room at 8K; (2) task-agnostic tier + line-order chunk ranking packs earlier-line chunks completely instead of prioritizing lexically query-relevant chunks first. |

---

## 6. Key Findings & Remaining Limitations

1. **Zero Silent Truncation Raises the Behavioral Ceiling to 100% Fragment Recall:** At uncapped budget, `experimental-graph-chunks` achieves **70/70 (100%)** required analyzable fragments (`23/25` strict-line complete + `2/25` blank-separator-line partial) vs `compact-snippets`'s **57/70 (81.4%)** (`12/25` complete + `10/25` partial). At `32,000` chars, `experimental-graph-chunks` improves complete behavioral evidence from **11/25 → 18/25 (+63.6%)** while retaining **3/3 `analysisOmissions`** (vs `1/3`) and **0 duplicate lines**.
2. **`analysisOmissions` Protection Works Cleanly:** Protecting up to 6 relevant `analysisOmissions` ahead of lower-priority chunks raises omission retention from `0/3 → 2/3` at 8K and `0/3 → 3/3` at 16K and 32K, without hurting structural integrity or production `compact.ts`.
3. **Honest Trade-Off at Tight Budgets (`8K` and `16K`):**
   - At `8,000` chars, `experimental-graph-chunks` has **0 chunks** on 4 of the 7 tasks (`explore-search-pagination`, `saved-bookmark-removal`, `auth-cache-isolation`, `content-editor-editorial-flow`) because its uncompressed graph node/edge/operation metadata skeleton alone reaches ~8 KB (whereas `compact-snippets`'s file-grouped metadata fits in ~5–7 KB, leaving ~1–3 KB for head-truncated snippets).
   - At `16,000` chars, `experimental-graph-chunks` leads on **complete** requirements (`13/25` vs `11/25`), `analysisOmissions` (`3/3` vs `0/3`), and warm speed (**45.8 ms vs 85.1 ms**, 1.86× faster), while `compact-snippets` still leads on *partial* fragment recall (`49/70` vs `32/70`) because `experimental-graph-chunks` has no lexical query-term signal to rank which 5–8 chunks of a 68-chunk component matter most for a given task.
4. **Two Zustand Store Ownership Ambiguities (`stores/auth.ts:useAuth`, `stores/theme.ts:useTheme`):** Explicitly surfaced via `index.diagnostics.ambiguousOwnership` because `@fssync/react-analyzer` does not emit `ENCLOSED_BY` edges from Zustand store action functions to their enclosing `create(...)` hook. Left honest (no fabricated edges).
5. **No Chunk-Level IR Ground Truth Yet:** `synprivx-f6-3d-v2` provides verified graph-unit ground truth (symbols, operations, diagnostics) and behavioral evidence spans/fragments, not chunk-ID relevance judgments.

---

## 7. Readiness for F6.4b (BM25 Lexical Retrieval)

F6.4a.3 provides every deterministic prerequisite needed for **F6.4b (offline BM25 lexical retrieval & hybrid graph+lexical ranking)**:

- **100% Analyzable Fragment Coverage in the Chunk Pool (`70/70`):** Retrieval quality at 8K–16K is now clearly a **chunk ranking and metadata-overhead problem**, not an extraction or graph-connectivity problem.
- **Stable, Content-Hashed Corpus Ready for Indexing:** All 333 Synprivx AST chunks have deterministic IDs, exact 4-integer spans, SHA-256 `contentHash`, `completeness`, and direct/inherited/orphan provenance via `GraphChunkIndex`.
- **Clean Integration Surface:** F6.4b can build an in-memory BM25 index over `SourceChunk` tokens (`symbolName`, `enclosingSymbol`, `file`, `kind`, and post-redaction `text`), fuse BM25 scores with `GraphChunkIndex` graph-distance tiers (e.g., RRF or tiered hybrid scoring), and plug directly into `@fssync/eval`'s `RetrievalStrategy` harness against the exact `8000 / 16000 / 32000 / 262144` baseline recorded in `docs/iterations/f6-4a-3-graph-chunk-evaluation.json`.
- **Concrete F6.4b Optimization Targets Exposed by This Baseline:**
  1. Re-rank candidate chunks inside large decomposed components (`ContentEditorPage`: 68 candidates, `ExplorePage`: 82 candidates, `SavedPage`: 47 candidates) using task-query BM25 terms so budget-constrained `8K–16K` runs select the highest-value behavioral chunks first.
  2. Tighten the experimental envelope's graph metadata representation (file-grouped nodes + compact edges) so `8,000`-char runs leave meaningful budget for source chunks on large pages.
