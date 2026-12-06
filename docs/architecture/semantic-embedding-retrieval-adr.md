# ADR: Local Semantic Embedding Retrieval (F8.21 / F8.21b)

- **Status:** Accepted experimentally as **PARTIAL** — opt-in research only; **not** production default
- **Date:** 2026-12-05
- **Evaluation:** `docs/iterations/f8-21-semantic-retrieval-evaluation.json`
- **Report:** `docs/iterations/f8-21-semantic-retrieval-experiment.md`

## 1. Context

F8.19 combined discovery + F8.20 `adaptive-combined` packing left FE-only source retention discovery-limited. F8.21 asked whether local semantic embeddings recover those misses without redesigning packing/seeds.

## 2. Decision

Use **Ollama `nomic-embed-text`** (Apache-2.0, 768-d, ~274 MB) behind an optional `EmbeddingProvider` + exact cosine index + RRF `embedding` channel.

**Outcome after F8.21b measurement: PARTIAL.**

- Keep the implementation available for experimental ablations.
- **Do not** change production MCP defaults to use embeddings.
- Prefer F8.19+F8.20 as the primary experimental hybrid reference.

## 3. Model / runtime notes

- Ollama **0.40.5**; `/api/embed` with `capabilities: ["embedding"]`.
- Documented prefixes applied: `search_query:` / `search_document:`.
- The earlier “Start it with `--embeddings`” message is returned when a **chat** model is sent to `/api/embed`. It is **not** a valid `ollama serve` flag on this version. No isolated daemon or global config change was required once `nomic-embed-text` was pulled.

## 4. Architecture (unchanged shape)

Optional provider → exact in-memory cosine index over redacted `SourceChunk`s → precomputed hits into RRF → existing F8.19 discovery + F8.20 packing. Fail-closed when embeddings are requested without a provider/candidates. Cache only under gitignored `.local/`.

## 5. Evidence summary (raw)

- FE context @8k: E **4/7** vs D **2/7**; @32k **6/7** vs **5/7**
- XL context @8/16/32k: E **5/15 · 8/15 · 10/15** vs D **8/15 · 11/15 · 12/15** (regression)
- XL API: tied **4/9 · 7/9 · 7/9**
- Candidate R@20 all: A **8/16** ≥ B/C **7/16**; C wins R@5 **5/16** vs **2/16**
- Index build ~11.6 min; query embed ~6.2 s median; search ~33 ms; violations **0**

## 6. Consequences

- **Positive:** Optional path exists; some FE/paraphrase rank gains; deterministic fusion when embeddings fixed.
- **Negative:** XL/BE regressions when fused into packing; high CPU embed latency; weak overall candidate recall vs BM25.
- **Follow-up:** Deterministic API-neighborhood / FE seed work before any production embedding consideration.
