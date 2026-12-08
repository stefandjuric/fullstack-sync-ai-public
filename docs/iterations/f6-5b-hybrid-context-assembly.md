# F6.5b — Hybrid Context Assembly and Metadata Optimization

**Status:** Experimental, offline-only — awaiting approval.  
**Scope:** `@fssync/retrieval` (`packages/retrieval/src/hybrid-context.ts`) and `@fssync/eval` (`packages/eval/src/hybrid-strategy.ts`).  
**Production impact:** None. Existing MCP contracts (`apps/mcp-server/**`), production compact context serializer (`packages/context/src/compact.ts`), datasets, historical baselines, and Synprivx files are untouched.

---

## 1. Architecture and Metadata Optimization

### 1.1 Versioned Experimental Envelope (`0.1.0-experimental`)

`assembleHybridContext` produces a deterministic, compact, self-verifying `HybridContextEnvelope` (`version: '0.1.0-experimental'`, `experimental: true`) over the existing F6.5a hybrid retrieval candidates (`retrieveHybridCandidates`):

- **`files`**: Deduplicated reference table (`f1`, `f2`, ...) mapping compact refs to redacted POSIX paths. Every entry is guaranteed to be referenced at least once; unused and dangling refs fail validation.
- **`nodes`**: Compact 7-tuples `[ref, type, name, fileRef | null, line | null, distance | null, seedFlag (0 | 1 | 2)]`, strictly **evidence-justified**. Only explicit seeds, retained discovered seeds, graph nodes linked to retained source chunks, callsites of retained API operations, and owners of retained diagnostics are emitted. The full reachable graph is **never** dumped by default.
- **`edges`**: Compact grouped adjacency map (`edgeType -> targetRef -> sorted sourceRefs[]`), restricted strictly to semantic edges whose endpoints are both present in `nodes ∪ operations`.
- **`operations`**: Compact `HybridCompactOperation` records (`r`, `method`, `path`, `d`, optional `opId`, `params`, `bodyReq`, `statuses`, and `callsites: [fileRef, "line:col", viaNodeRef | null][]`). Under tight budgets, optional `opId` and `params` details are trimmed before an operation is dropped.
- **`diagnostics`**: Compact 6-tuples `[fileRef, line, col, reason, classification, ownerRef | null]`.
- **`analysisOmissions`**: Compact `{ f, line, col, reason, detail }` records scoped to seeds and retained chunk files, with redacted paths/details.
- **`chunks`**: Compact lossless `HybridContextChunk` entries carrying `r`, `f`, `k`, optional `sym`/`enc`, `span` 4-tuple, optional `st` (omitted when `'complete'`), full SHA-256 `hash`, symmetric `p`/`ch` parent-child refs, verified `nodes` refs, lossless provenance tuple `prov` (decoded by `decodeHybridChunkProvenance`), `untrusted: true`, and verbatim `text`. Standard chunk IDs omit redundant `id` strings and reconstruct losslessly via `reconstructHybridChunkId`. Source chunks are **never** silently truncated.
- **`seeds`, `retrieval`, `omissions`, `budget`, `uncertainty`**: Explicit retrieval provenance (`mode`, `seeded`, `packing`, `rrf: [k, graphWeight, bm25Weight]`, `corpusFp`, `graphFp`, `verified: true`, expansion stats), zero-omitted omission counts, exact serialized UTF-16 character and UTF-8 byte counts, per-section budget utilization (`util.sections: [chunks, operations, graph, diagnostics, analysisOmissions, overhead]`), and explicit uncertainty flags.

### 1.2 Adaptive Soft Budget Allocation and Redistribution

Assembly runs in deterministic phases with exact fixed-point serialization (`sealEnvelope`) so `budget.serializedCharacters === JSON.stringify(envelope).length` and `budget.utf8Bytes === Buffer.byteLength(serialized, 'utf8')` hold identically:

1. **Minimum Envelope Gate**: Checks the minimum valid skeleton envelope against both `characterBudget` and optional `maxUtf8Bytes`. If exceeded, throws `HybridContextError` with code `INSUFFICIENT_BUDGET` (no silent fallback or truncation).
2. **Phase A — Protected Core Metadata (Soft Caps)**: Protects seed-scoped `analysisOmissions` (soft cap `min(1000, max(220, 7%))` when remaining budget ≥ 1000), seed/anchor-relevant API `operations` (soft cap `min(4000, 22%)`, respecting traversal `direction`, trimming `opId`/`params` before dropping), and high-signal seed-scoped `diagnostics` (soft cap `min(1000, 7%)`). Every single unused character immediately flows to Phase B.
3. **Phase B — Evidence-Aware Source Chunk Packing**: Receives all remaining + redistributed capacity. Rejects duplicate/overlapping spans, never truncates oversized chunks (marking `omissions.oversizedCandidates` and continuing to subsequent fitting chunks), and preserves graph expansion provenance, ownership ambiguity, completeness, and redaction flags.
   - **Bounded Orphan Preservation**: After packing primary graph/fused chunks (at least 2 primary chunks), grants a bounded rescue opportunity (`maxOrphanRescues = 2`, capped at 28% of chunk-phase budget per orphan) strictly to lexical-only orphan chunks ranked in BM25 top-5 with score ≥ 55% of the top BM25 hit. Irrelevant or low-scoring orphans are never guaranteed inclusion.
   - **Packing Policies Compared**:
     - `rank-first` (default): Packs non-overlapping candidates strictly in fused RRF rank order.
     - `size-aware`: Protects top 3 fused ranks, then applies a bounded 6-candidate lookahead scoring `fusedScore * tinyPenalty / max(size, 250)^0.25` to evaluate whether packing smaller relevant chunks improves budget efficiency without excessive fragmentation.
4. **Phase C — Unused Capacity Redistribution**: Any remaining budget after chunk packing is redistributed strictly within `(primary anchors ∪ retained chunks)` scope for deferred/secondary API operations, analysis omissions, high-signal diagnostics, and low-signal diagnostics — never expanding into unrelated graph regions.

### 1.3 Fail-Closed Source and Graph Integrity

Before assembly and during `validateHybridContextEnvelope`, strict integrity checks fail closed (`HybridContextError`):

- **Snapshot & Index Freshness (`STALE_SNAPSHOT`)**: Verifies BM25 index against `snapshot.fileHashes` (changed/removed files or newly added files with AST chunks; pure type/barrel files with zero AST chunks do not cause false positives) and verifies `graphChunkIndex` file hashes.
- **Cross-Index Consistency (`INCONSISTENT_SNAPSHOT`)**: Verifies shared chunk `contentHash`, `sourceFileHash`, and `file` match between `bm25Index` and `graphChunkIndex`.
- **Graph Reference Integrity (`INVALID_GRAPH_REFERENCE`)**: Fails closed on `graphChunkIndex.diagnostics.invalidReferences`, unknown node IDs in `chunk.graphNodeIds` or `directNodesByChunkId`, or missing candidate graph nodes.
- **Chunk & Redaction Integrity (`INVALID_CHUNK_INTEGRITY`, `UNREDACTED_SENSITIVE_DATA`)**: Validates chunk schema version, `untrustedSourceData: true`, valid 1-based spans, exact SHA-256 `contentHash` over verbatim `text`, and fails closed if any selected source chunk or omission contains unredacted sensitive data.
- **Envelope Integrity (`validateHybridContextEnvelope`)**: Verifies exact UTF-16 char and UTF-8 byte counts/limits, zero dangling or unused `files`/`nodes`/`operations`/`chunks` refs, symmetric `p`/`ch` parent-child links, zero duplicate or overlapping spans, and optional snapshot/index cross-checks.

---

## 2. Preliminary Offline Evaluation (Frozen Synprivx Benchmark)

### 2.1 Benchmark Provenance and Experimental Controls

- **Dataset**: `synprivx-f6-3d-v2` (`7` frozen tasks, `26` analyzable behavioral evidence requirements, `70` required code fragments, `20` relevant API operations, `3` relevant diagnostics).
- **Verified Provenance (`verifyDatasetCheckpoints`)**:
  - Synprivx commit: `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` (matched)
  - OpenAPI SHA-256: `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb` (matched, `37` operations)
  - Corpus: `333` AST source chunks (`0` extraction issues, `26` orphan chunks, `2` ambiguous ownership chunks, BM25 corpus fingerprint `d1409eae45bf20baeb02a5af151f995930c5fc456c1753029443a9c7a13f4145`).
- **Untuned RRF Defaults**: `k = 60`, `graphWeight = 1.0`, `bm25Weight = 1.0`. No benchmark ground truth or task-specific rules were used during candidate selection or packing.
- **Tokenizers**: Local BPE counts via `gpt-tokenizer@4.1.2` for both `o200k_base` and `cl100k_base` over full serialized JSON payloads.
- **Machine-Readable Artifact**: `docs/iterations/f6-5b-hybrid-context-evaluation.json` (`224` strategy × task × budget runs).
- **Determinism & Integrity**: **0 / 224 determinism failures** and **0 / 224 integrity violations** across all strategies and budgets.

---

### 2.2 Aggregate Comparison — Full-Context vs Source-Only (All 7 Tasks)

Full-context strategies deliver source code **plus** API contracts, graph structure, diagnostics, and analysis omissions. Source-only strategies (`pure-bm25`, `graph-filtered-bm25`) emit **only** source chunks (`0/20` ops, `0/3` diags, `0` omissions) and are listed in a separate group.

#### Budget: 8,000 characters

| Group | Strategy | Complete / Partial / Missing | Fragment Recall | API Ops | Diags | Omissions | Orphans (`val`) | Source % | Total Chars | Total Bytes | `o200k` / `cl100k` Tokens | Med / p95 Latency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Full-context | `compact-snippets` | 6 / 8 / 12 | 29/70 (41.4%) | 20/20 | 3/3 | 0 | 0 (0) | 30.9% | 55,050 | 55,076 | 17,118 / 16,754 | 15.7 / 23.3 ms |
| Full-context | `graph-assisted-chunks` | 5 / 1 / 20 | 13/70 (18.6%) | 11/20 | 1/3 | 2 | 0 (0) | 8.6% | 55,833 | 55,849 | 18,117 / 17,797 | 6.6 / 8.5 ms |
| Full-context | **`hybrid-seeded-rank`** | **8 / 2 / 16** | 21/70 (30.0%) | 17/20 | 2/3 | 1 | 1 (0) | **40.0%** | 55,829 | 55,863 | 18,935 / 18,629 | 22.2 / 48.6 ms |
| Full-context | `hybrid-seeded-size` | 5 / 2 / 19 | 14/70 (20.0%) | 17/20 | 3/3 | 1 | 2 (0) | 35.3% | 55,817 | 55,847 | 19,247 / 18,931 | 36.4 / 52.5 ms |
| Full-context | `hybrid-seed-free-rank` | 3 / 1 / 22 | 12/70 (17.1%) | 9/20 | 1/3 | 1 | 1 (0) | 32.9% | 55,751 | 55,767 | 18,881 / 18,589 | 57.7 / 81.3 ms |
| Full-context | `hybrid-seed-free-size` | 3 / 2 / 21 | 13/70 (18.6%) | 9/20 | 1/3 | 1 | 1 (0) | 30.4% | 55,801 | 55,817 | 18,915 / 18,602 | 40.0 / 58.3 ms |
| Source-only | `pure-bm25` | 3 / 2 / 21 | 12/70 (17.1%) | 0/20 | 0/3 | 0 | 1 (0) | 45.7% | 55,021 | 55,049 | 16,429 / 16,240 | 8.6 / 20.4 ms |
| Source-only | `graph-filtered-bm25` | 10 / 2 / 14 | 30/70 (42.9%) | 0/20 | 0/3 | 0 | 0 (0) | 49.0% | 51,711 | 51,731 | 15,167 / 14,974 | 4.3 / 7.9 ms |

#### Budget: 16,000 characters

| Group | Strategy | Complete / Partial / Missing | Fragment Recall | API Ops | Diags | Omissions | Orphans (`val`) | Source % | Total Chars | Total Bytes | `o200k` / `cl100k` Tokens | Med / p95 Latency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Full-context | `compact-snippets` | 11 / 9 / 6 | **49/70 (70.0%)** | 20/20 | 3/3 | 0 | 0 (0) | 53.6% | 101,515 | 101,600 | 30,314 / 29,787 | 18.3 / 24.9 ms |
| Full-context | `graph-assisted-chunks` | 13 / 1 / 12 | 32/70 (45.7%) | 20/20 | 3/3 | 3 | 0 (0) | 33.6% | 111,861 | 111,932 | 34,133 / 33,571 | 8.1 / 18.1 ms |
| Full-context | **`hybrid-seeded-rank`** | **14 / 2 / 10** | 43/70 (61.4%) | **20/20** | 2/3 | 1 | 1 (0) | 48.4% | 111,872 | 111,967 | 38,069 / 37,463 | 34.8 / 63.6 ms |
| Full-context | `hybrid-seeded-size` | 12 / 3 / 11 | 40/70 (57.1%) | 20/20 | 3/3 | 1 | 1 (0) | 44.5% | 111,843 | 111,935 | 38,768 / 38,193 | 33.8 / 49.4 ms |
| Full-context | `hybrid-seed-free-rank` | 6 / 3 / 17 | 23/70 (32.9%) | 16/20 | 1/3 | 1 | 1 (0) | 41.9% | 111,761 | 111,848 | 37,602 / 36,904 | 60.5 / 133.8 ms |
| Full-context | `hybrid-seed-free-size` | 5 / 3 / 18 | 21/70 (30.0%) | 16/20 | 1/3 | 1 | 2 (1) | 38.8% | 111,796 | 111,880 | 38,502 / 37,802 | 40.8 / 102.1 ms |
| Source-only | `pure-bm25` | 7 / 3 / 16 | 27/70 (38.6%) | 0/20 | 0/3 | 0 | 5 (0) | 53.4% | 110,937 | 110,985 | 32,940 / 32,593 | 25.8 / 58.5 ms |
| Source-only | `graph-filtered-bm25` | 14 / 2 / 10 | 42/70 (60.0%) | 0/20 | 0/3 | 0 | 0 (0) | 54.5% | 96,178 | 96,248 | 28,348 / 27,928 | 5.9 / 12.8 ms |

#### Budget: 32,000 characters

| Group | Strategy | Complete / Partial / Missing | Fragment Recall | API Ops | Diags | Omissions | Orphans (`val`) | Source % | Total Chars | Total Bytes | `o200k` / `cl100k` Tokens | Med / p95 Latency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Full-context | `compact-snippets` | 11 / 11 / 4 | 55/70 (78.6%) | 20/20 | 3/3 | 1 | 0 (0) | 69.1% | 183,962 | 184,126 | 51,831 / 50,890 | 7.3 / 25.4 ms |
| Full-context | `graph-assisted-chunks` | 18 / 3 / 5 | 57/70 (81.4%) | 20/20 | 3/3 | 3 | 0 (0) | 45.2% | 205,361 | 205,530 | 59,486 / 58,523 | 17.4 / 43.5 ms |
| Full-context | **`hybrid-seeded-rank`** | **20 / 3 / 3** | **62/70 (88.6%)** | **20/20** | 2/3 | 1 | 5 (2) | 56.0% | 222,903 | 223,115 | 74,767 / 73,752 | 58.6 / 71.0 ms |
| Full-context | `hybrid-seeded-size` | 20 / 3 / 3 | 62/70 (88.6%) | 20/20 | 2/3 | 1 | 4 (1) | 51.7% | 223,499 | 223,698 | 76,478 / 75,394 | 55.5 / 121.2 ms |
| Full-context | `hybrid-seed-free-rank` | 14 / 2 / 10 | 46/70 (65.7%) | 17/20 | 1/3 | 1 | 6 (1) | 50.3% | 223,441 | 223,639 | 75,025 / 73,861 | 90.6 / 131.2 ms |
| Full-context | `hybrid-seed-free-size` | 14 / 2 / 10 | 46/70 (65.7%) | 17/20 | 1/3 | 1 | 6 (2) | 47.4% | 223,294 | 223,465 | 76,037 / 74,810 | 133.9 / 239.7 ms |
| Source-only | `pure-bm25` | 11 / 2 / 13 | 34/70 (48.6%) | 0/20 | 0/3 | 0 | 11 (5) | 56.9% | 223,040 | 223,189 | 66,637 / 65,841 | 41.6 / 95.3 ms |
| Source-only | `graph-filtered-bm25` | 18 / 2 / 6 | 55/70 (78.6%) | 0/20 | 0/3 | 0 | 2 (2) | 56.2% | 171,355 | 171,520 | 49,635 / 48,964 | 10.9 / 25.9 ms |

#### Budget: Effectively Uncapped (262,144 characters)

| Group | Strategy | Complete / Partial / Missing | Fragment Recall | API Ops | Diags | Omissions | Orphans (`val`) | Source % | Total Chars | Total Bytes | `o200k` / `cl100k` Tokens | Med / p95 Latency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Full-context | `compact-snippets` | 12 / 10 / 4 | 57/70 (81.4%) | 20/20 | 3/3 | 3 | 0 (0) | 72.3% | 241,661 | 241,941 | 67,076 / 65,807 | 9.5 / 16.8 ms |
| Full-context | `graph-assisted-chunks` | 23 / 2 / 1 | 70/70 (100.0%) | 20/20 | 3/3 | 3 | 2 (2) | 52.4% | 375,303 | 375,672 | 110,514 / 108,943 | 54.7 / 141.8 ms |
| Full-context | **`hybrid-seeded-rank`** | **23 / 2 / 1** | **70/70 (100.0%)** | **20/20** | **3/3** | **13** | 24 (10) | 54.7% | 749,869 | 750,514 | 251,056 / 246,880 | 42.4 / 54.6 ms |
| Full-context | `hybrid-seeded-size` | 23 / 2 / 1 | 70/70 (100.0%) | 20/20 | 3/3 | 13 | 24 (10) | 54.7% | 749,869 | 750,514 | 251,056 / 246,880 | 44.0 / 48.7 ms |
| Full-context | `hybrid-seed-free-rank` | 20 / 1 / 5 | 61/70 (87.1%) | 18/20 | 2/3 | 13 | 25 (9) | 53.3% | 743,897 | 744,540 | 249,179 / 245,116 | 50.1 / 60.1 ms |
| Full-context | `hybrid-seed-free-size` | 20 / 1 / 5 | 61/70 (87.1%) | 18/20 | 2/3 | 13 | 25 (9) | 53.3% | 743,897 | 744,540 | 249,179 / 245,116 | 53.1 / 71.5 ms |
| Source-only | `pure-bm25` | 21 / 1 / 4 | 63/70 (90.0%) | 0/20 | 0/3 | 0 | 66 (25) | 60.8% | 1,452,079 | 1,453,167 | 434,604 / 429,916 | 13.7 / 16.2 ms |
| Source-only | `graph-filtered-bm25` | 21 / 1 / 4 | 63/70 (90.0%) | 0/20 | 0/3 | 0 | 2 (2) | 57.8% | 242,400 | 242,664 | 69,410 / 68,450 | 2.6 / 4.5 ms |

### 2.3 Section Budget Utilization (`hybrid-seeded-rank`, sum across 7 tasks)

| Budget | Total Chars | Serialized Source (`chunks.text`) | Chunks Section (total) | Operations | Graph (`nodes+edges`) | Diagnostics | Analysis Omissions | Envelope Overhead |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8,000 | 55,829 | 22,320 (40.0%) | 33,000 (59.1%) | 3,633 (6.5%) | 6,339 (11.4%) | 1,564 (2.8%) | 180 (0.3%) | 11,113 (19.9%) |
| 16,000 | 111,872 | 54,207 (48.4%) | 79,895 (71.4%) | 4,707 (4.2%) | 13,379 (12.0%) | 1,791 (1.6%) | 180 (0.2%) | 11,920 (10.7%) |
| 32,000 | 222,903 | 124,764 (56.0%) | 180,144 (80.8%) | 4,786 (2.1%) | 23,344 (10.5%) | 1,443 (0.6%) | 180 (0.1%) | 13,006 (5.8%) |
| 262,144 | 749,869 | 410,383 (54.7%) | 599,063 (79.9%) | 28,278 (3.8%) | 70,962 (9.5%) | 32,121 (4.3%) | 2,181 (0.3%) | 17,264 (2.3%) |

Graph metadata stays bounded to **9.5%–12.0%** of serialized payload across all budgets (compared with `graph-assisted-chunks` where unpruned graph + per-chunk verbose metadata left only **8.6%** for source at 8K and **33.6%** at 16K).

---

## 3. Dedicated Focus Breakdown: `ContentEditorPage` and `ExplorePage` at 8K and 16K

### 3.1 `content-editor-editorial-flow` (`ContentEditorPage`)

| Budget | Group | Strategy | C / P / M | Fragments | Ops | Omissions | Orphans (`val`) | Source % | Chars | `o200k` / `cl100k` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8,000 | Full-context | `compact-snippets` | 1 / 0 / 5 | 4/20 | 8/8 | 0 | 0 (0) | 16.4% | 7,672 | 2,621 / 2,548 |
| 8,000 | Full-context | `graph-assisted-chunks` | 0 / 0 / 6 | 0/20 | 3/8 | 0 | 0 (0) | 0.0% | 7,972 | 2,726 / 2,672 |
| 8,000 | Full-context | `hybrid-seeded-rank` | 1 / 0 / 5 | 4/20 | 5/8 | 1 | 0 (0) | 37.1% | 7,994 | 2,598 / 2,560 |
| 8,000 | Full-context | `hybrid-seeded-size` | 0 / 1 / 5 | 2/20 | 5/8 | 1 | 0 (0) | 31.9% | 7,945 | 2,645 / 2,610 |
| 8,000 | Full-context | `hybrid-seed-free-rank` | 1 / 0 / 5 | 4/20 | 5/8 | 1 | 0 (0) | 32.3% | 7,979 | 2,571 / 2,533 |
| 8,000 | Full-context | `hybrid-seed-free-size` | 1 / 1 / 4 | 5/20 | 5/8 | 1 | 0 (0) | 30.1% | 7,990 | 2,603 / 2,559 |
| 8,000 | Source-only | `pure-bm25` | 1 / 1 / 4 | 5/20 | 0/8 | 0 | 0 (0) | 49.5% | 7,952 | 2,218 / 2,204 |
| 8,000 | Source-only | `graph-filtered-bm25` | 1 / 0 / 5 | 4/20 | 0/8 | 0 | 0 (0) | 53.9% | 7,958 | 2,178 / 2,160 |
| 16,000 | Full-context | `compact-snippets` | **4 / 1 / 1** | **16/20** | 8/8 | 0 | 0 (0) | 48.8% | 15,810 | 4,997 / 4,903 |
| 16,000 | Full-context | `graph-assisted-chunks` | 1 / 0 / 5 | 2/20 | 8/8 | 1 | 0 (0) | 25.0% | 15,994 | 5,109 / 5,037 |
| 16,000 | Full-context | `hybrid-seeded-rank` | **3 / 1 / 2** | **12/20** | **8/8** | 1 | 0 (0) | 41.2% | 15,939 | 5,393 / 5,317 |
| 16,000 | Full-context | `hybrid-seeded-size` | 2 / 1 / 3 | 10/20 | 8/8 | 1 | 0 (0) | 38.5% | 15,965 | 5,468 / 5,391 |
| 16,000 | Full-context | `hybrid-seed-free-rank` | 2 / 1 / 3 | 10/20 | 8/8 | 1 | 0 (0) | 38.0% | 15,942 | 5,331 / 5,250 |
| 16,000 | Full-context | `hybrid-seed-free-size` | 1 / 1 / 4 | 8/20 | 8/8 | 1 | 0 (0) | 31.9% | 15,957 | 5,494 / 5,403 |
| 16,000 | Source-only | `pure-bm25` | 2 / 1 / 3 | 10/20 | 0/8 | 0 | 1 (0) | 57.7% | 15,904 | 4,441 / 4,417 |
| 16,000 | Source-only | `graph-filtered-bm25` | 2 / 1 / 3 | 10/20 | 0/8 | 0 | 0 (0) | 51.4% | 15,963 | 4,525 / 4,487 |

**Takeaway (`ContentEditorPage`):** `hybrid-seeded-rank` eliminates the 8K `0.0%` source starvation of `graph-assisted-chunks` (`0/20 -> 4/20` fragments, `0.0% -> 37.1%` source share) and improves 16K behavioral evidence **6x over `graph-assisted-chunks`** (`2/20 -> 12/20`, `C=1 -> C=3`) while retaining all `8/8` API operations and the seed `analysisOmission`. However, `compact-snippets` still leads at 16K (`C=4`, `16/20` fragments) because `compact-snippets` emits bounded head/slice views of the monolithic `ContentEditorPage` component whereas lossless AST chunks cannot be silently sliced.

### 3.2 `explore-search-pagination` (`ExplorePage`)

| Budget | Group | Strategy | C / P / M | Fragments | Ops | Omissions | Orphans (`val`) | Source % | Chars | `o200k` / `cl100k` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8,000 | Full-context | `compact-snippets` | 1 / 0 / 3 | 4/10 | 3/3 | 0 | 0 (0) | 29.9% | 7,939 | 2,592 / 2,523 |
| 8,000 | Full-context | `graph-assisted-chunks` | 0 / 0 / 4 | 0/10 | 0/3 | 0 | 0 (0) | 0.0% | 7,958 | 2,800 / 2,730 |
| 8,000 | Full-context | `hybrid-seeded-rank` | **1 / 1 / 2** | 4/10 | **3/3** | 0 | 1 (0) | **34.5%** | 7,983 | 2,761 / 2,703 |
| 8,000 | Full-context | `hybrid-seeded-size` | 0 / 0 / 4 | 0/10 | 3/3 | 0 | 2 (0) | 29.8% | 7,979 | 2,799 / 2,747 |
| 8,000 | Full-context | `hybrid-seed-free-rank` | 0 / 1 / 3 | 2/10 | 1/3 | 0 | 1 (0) | 31.9% | 7,970 | 2,709 / 2,654 |
| 8,000 | Full-context | `hybrid-seed-free-size` | 0 / 1 / 3 | 2/10 | 1/3 | 0 | 1 (0) | 31.9% | 7,970 | 2,709 / 2,654 |
| 8,000 | Source-only | `pure-bm25` | 1 / 0 / 3 | 4/10 | 0/3 | 0 | 1 (0) | 40.1% | 7,734 | 2,371 / 2,328 |
| 8,000 | Source-only | `graph-filtered-bm25` | 2 / 0 / 2 | 6/10 | 0/3 | 0 | 0 (0) | 47.3% | 7,882 | 2,366 / 2,328 |
| 16,000 | Full-context | `compact-snippets` | 1 / 0 / 3 | 4/10 | 3/3 | 0 | 0 (0) | 43.2% | 15,882 | 5,305 / 5,228 |
| 16,000 | Full-context | `graph-assisted-chunks` | 1 / 0 / 3 | 2/10 | 3/3 | 0 | 0 (0) | 17.6% | 15,970 | 5,363 / 5,256 |
| 16,000 | Full-context | `hybrid-seeded-rank` | **2 / 0 / 2** | **6/10** | **3/3** | 0 | 1 (0) | 42.5% | 15,992 | 5,630 / 5,517 |
| 16,000 | Full-context | `hybrid-seeded-size` | 2 / 0 / 2 | 6/10 | 3/3 | 0 | 1 (0) | 38.9% | 15,961 | 5,725 / 5,608 |
| 16,000 | Full-context | `hybrid-seed-free-rank` | 0 / 1 / 3 | 2/10 | 1/3 | 0 | 1 (0) | 40.4% | 15,988 | 5,448 / 5,311 |
| 16,000 | Full-context | `hybrid-seed-free-size` | 1 / 1 / 2 | 4/10 | 1/3 | 0 | 1 (0) | 34.4% | 15,990 | 5,596 / 5,480 |
| 16,000 | Source-only | `pure-bm25` | 2 / 0 / 2 | 6/10 | 0/3 | 0 | 3 (0) | 49.0% | 15,704 | 4,883 / 4,811 |
| 16,000 | Source-only | `graph-filtered-bm25` | 3 / 0 / 1 | 8/10 | 0/3 | 0 | 0 (0) | 49.8% | 15,721 | 4,782 / 4,719 |

**Takeaway (`ExplorePage`):** `hybrid-seeded-rank` is the **strongest full-context strategy** at both 8K (`C=1, P=1`, `4/10` fragments, `3/3` ops vs `graph-assisted-chunks` `0/10` and `0/3` ops) and 16K (`C=2`, `6/10` fragments, `3/3` ops — outperforming both `compact-snippets` `C=1, 4/10` and `graph-assisted-chunks` `C=1, 2/10`).

---

## 4. `rank-first` vs `size-aware` Packing Comparison

- **`rank-first` outperforms `size-aware` at constrained budgets**:
  - At **8K**: `rank-first` achieves `C=8, Fr=21/70 (30.0%), Src%=40.0%` vs `size-aware` `C=5, Fr=14/70 (20.0%), Src%=35.3%`. On `ExplorePage` 8K, `size-aware` drops from `C=1, P=1` (`4/10` fragments) to `0/10` because promoting small lower-ranked chunks displaces a key medium-sized chunk (`ExplorePage` search/filter logic).
  - At **16K**: `rank-first` achieves `C=14, Fr=43/70 (61.4%), Src%=48.4%` vs `size-aware` `C=12, Fr=40/70 (57.1%), Src%=44.5%`.
  - At **32K and Uncapped**: both tie on complete requirements (`20` and `23`) and fragments (`62/70` and `70/70`), while `rank-first` retains a higher source share at 32K (`56.0%` vs `51.7%`) because packing fewer, larger top-ranked chunks avoids multiplying per-chunk JSON metadata.
- **Recommendation**: Keep `rank-first` as the default packing policy and retain `size-aware` strictly as an opt-in experimental toggle for F6.5c controlled ablations.

---

## 5. Honest Regressions, Trade-offs, and Limitations

1. **Fragment recall vs `compact-snippets` at 8K–16K**: `compact-snippets` retains higher *partial* fragment recall at 8K (`29/70` vs `21/70`) and 16K (`49/70` vs `43/70`), despite fewer *complete* requirements (`6` vs `8` at 8K; `11` vs `14` at 16K). This is a structural trade-off between lossy head/tail slicing (`compact-snippets`, high partial hits on monolithic React pages) and lossless AST chunks (`hybrid-seeded-rank`, zero silent truncation).
2. **Higher BPE token density per character**: At 16K (`~112K` total chars across 7 tasks), `hybrid-seeded-rank` consumes `38,069` `o200k_base` tokens (`37,463` `cl100k_base`) vs `30,314` for `compact-snippets` and `28,348` for source-only `graph-filtered-bm25`. Full 64-character hex SHA-256 `hash` fields (~32 tokens per chunk) plus compact numeric provenance tuples account for most of this token-per-char increase and are prime F6.5c ablation candidates (e.g., whether content hashes belong in an out-of-band integrity receipt vs inline payload).
3. **Diagnostic retention (`2/3` vs `3/3` at 8K–32K)**: One relevant benchmark diagnostic lives on a node/file outside the primary anchor scope until uncapped (`262K`) when its chunk is retained. By contrast, `compact-snippets` and `graph-assisted-chunks` emit diagnostics across the entire reachable graph and retain `3/3` at 16K–32K.
4. **Seed-free hybrid trails seeded hybrid**: Without explicit seeds, `hybrid-seed-free-rank` drops to `C=3 (12/70)` at 8K, `C=6 (23/70)` at 16K, and `C=14 (46/70)` at 32K (with `9/20`, `16/20`, `17/20` ops). It does surpass source-only `pure-bm25` at 32K (`C=14 vs 11`, `46/70 vs 34/70` plus API ops/graph/omissions), confirming that lexical seed discovery + 1-hop graph expansion helps but cannot yet match explicit symbol/file seeds.
5. **Orphan validation schemas at 8K–16K**: On `content-editor-editorial-flow`, orphan validation schemas are retained at 32K (`2` validation schemas) and uncapped (`10` across all tasks), and in `hybrid-seed-free-size` at 16K (`1`), but at 8K–16K seeded mode the schema chunk does not fall inside BM25 top-5 ≥ 55% of top score, so it is not force-rescued.
6. **Assembly latency**: Median latency for `hybrid-seeded-rank` is `22.2 ms` (8K), `34.8 ms` (16K), `58.6 ms` (32K), and `42.4 ms` (262K) — slower than `graph-assisted-chunks` (`6.6–54.7 ms`) and `compact-snippets` (`7.3–18.3 ms`) due to exact trial serialization during greedy packing and full snapshot verification on every call. Still well within offline interactive bounds (< 100 ms median).

---

## 6. Regression Test Coverage

Added `packages/retrieval/src/hybrid-context.test.ts` covering:

- Deduplicated `files` table, lossless `reconstructHybridChunkId` and `decodeHybridChunkProvenance`, evidence-justified graph subsetting (no full-graph dump), and exact UTF-16 / UTF-8 budget accounting.
- Adaptive soft budget allocation, protection of seed `analysisOmissions` and API `operations` (including optional detail trimming), and unused capacity redistribution.
- Bounded orphan preservation for high-ranked lexical-only validation schemas without guaranteeing irrelevant low-scoring orphans.
- JSON escaping (`"`, `\`, `\n`, `\t`) and strict multi-byte Unicode UTF-8 `maxUtf8Bytes` enforcement when byte limits are tighter than UTF-16 character limits.
- Oversized candidate handling without silent truncation while continuing to pack subsequent fitting chunks verbatim.
- Byte-for-byte deterministic packing for both `rank-first` and `size-aware` policies.
- Explicit bounded `HybridContextError('INSUFFICIENT_BUDGET')` when minimum valid envelope exceeds `characterBudget` or `maxUtf8Bytes`, and `INVALID_OPTIONS` for non-positive budgets.
- Fail-closed snapshot/index integrity (`STALE_SNAPSHOT` on changed/removed/newly chunked files without false positives on chunkless type-only files, `INVALID_GRAPH_REFERENCE` on broken node refs, `UNREDACTED_SENSITIVE_DATA` on unredacted secrets).
- Envelope tampering validation (dangling refs, unused file refs, asymmetric parent/child refs, overlapping spans, content hash mismatch).
- Production contract isolation (`assembleTaskContext` untouched).

---

## 7. Readiness for F6.5c Controlled Evaluation and Ablation Study

**Ready for F6.5c**, with clear, testable ablation axes established by F6.5b:

1. **RRF fusion & seed-discovery ablations**: Compare `k`, graph/BM25 weights, and lexical seed-discovery thresholds (held fixed at untuned defaults in F6.5b) on an expanded multi-repo benchmark or held-out split to avoid overfitting the 7 Synprivx tasks.
2. **Metadata & token-efficiency ablations**: Measure `o200k_base` / `cl100k_base` token savings from short/out-of-band integrity hashes vs inline 64-hex SHA-256 hashes and provenance tuple compression.
3. **Diagnostic scoping ablation**: Evaluate whether propagating 1-hop reachable high-signal diagnostics from primary anchors recovers `3/3` diagnostic retention at 8K–16K without violating graph-pruning budgets.
4. **Packing policy & oversized-chunk ablations**: Evaluate `rank-first` vs `size-aware` and chunk-splitting thresholds across both compact and large React pages (`ContentEditorPage`, `ExplorePage`).
5. **Production MCP gate**: Keep `0.1.0-experimental` strictly offline until F6.5c confirms token-normalized efficiency and zero regressions against production `compact-snippets`.
