# ADR: Local Semantic Embedding Retrieval (F8.21 / F8.21b / F14-R4)

- **Status:** Accepted experimentally as **PARTIAL** — opt-in research only; **not** production default
- **Date:** 2026-12-05 (F8.21); updated 2026-12-08 (F14-R4 Model2Vec)
- **Evaluation:** `docs/iterations/f8-21-semantic-retrieval-evaluation.json`, `docs/iterations/f14-r4-model2vec-evaluation-report.md`

## 1. Context

F8.19 combined discovery + F8.20 `adaptive-combined` packing left FE-only source retention discovery-limited. F8.21 asked whether local semantic embeddings recover those misses without redesigning packing/seeds. F14-R4 asked whether a CPU-static Model2Vec code embedding (`potion-code-16M-v2`) improves quality and speed versus Nomic.

## 2. Decision

Keep an optional `EmbeddingProvider` + exact cosine index + RRF `embedding` channel.

Providers evaluated:

1. **Ollama `nomic-embed-text`** (Apache-2.0, 768-d) — F8.21b PARTIAL (FE gains, XL/BE regressions, high embed latency).
2. **Model2Vec `minishlab/potion-code-16M-v2@e9d2a44…`** (MIT, 256-d) via isolated research venv + persistent worker — F14-R4 **PARTIAL**:
   - Large speed win vs fresh Nomic on the same synthetic corpus (~275× index construction; warm query p95 ≪ 100 ms).
   - No measurable paraphrase lift vs strong BM25 baseline on the evaluated fixtures.
   - Model2Vec-only can regress exact-symbol ranks; hybrid with low embedding weight preserves non-regression but does not justify a default flip.

**Do not** change production MCP defaults to use embeddings (`embeddingWeight` remains 0).

## 3. Model / runtime notes

### Nomic (F8.21)

- Ollama **0.40.5**; `/api/embed` with `capabilities: ["embedding"]`.
- Prefixes: `search_query:` / `search_document:`.

### Model2Vec (F14-R4)

- Isolated `.local/f14-r4-model2vec/venv` + `model2vec==0.12.1` (not an npm/runtime dependency).
- Pin revision via `huggingface_hub.snapshot_download` (Model2Vec API has no `revision=` kwarg).
- Offline after cache populate (`localFilesOnly` / `HF_HUB_OFFLINE`).
- Adapter: `createModel2VecEmbeddingProvider`.

## 4. Architecture (unchanged shape)

Optional provider → exact in-memory cosine index over redacted `SourceChunk`s → precomputed hits into RRF → existing discovery + packing. Fail-closed when embeddings are requested without a provider/candidates. Cache only under gitignored `.local/`.

## 5. Evidence summary

### F8.21b (historical)

- FE context @8k: E **4/7** vs D **2/7**; XL regressions when fused into packing; index build ~11.6 min on 1547 chunks.

### F14-R4 (newly measured)

- Synthetic corpus index: Model2Vec ~6 ms vs Nomic ~1.6 s (same fixture).
- Warm Model2Vec query embed p95 ~1–2 ms.
- Exact-symbol hybrid non-regression OK; embedding-only regressions observed.
- Paraphrase lift vs BM25: not shown on available fixtures.

## 6. Consequences

- **Positive:** Fast offline research path; provider contract reused; deterministic fusion when embeddings fixed.
- **Negative:** No production-quality win sufficient for default enablement; embedding-only unsafe for exact identity.
- **Follow-up:** Structural context packing evaluated in F14-R5 (`PARTIAL`; opt-in `structuralPackingMode`). Embedding defaults remain unchanged. Session dedup is F14-R6 (spec only).
