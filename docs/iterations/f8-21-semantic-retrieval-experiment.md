# F8.21 / F8.21b — Local Semantic Embedding Retrieval Experiment

- **Date:** 2026-12-05
- **Status:** complete — stopped for architect review (no commit)
- **Decision:** **PARTIAL**
- **ADR:** `docs/architecture/semantic-embedding-retrieval-adr.md`
- **Evaluation JSON:** `docs/iterations/f8-21-semantic-retrieval-evaluation.json`
- **Repro:** `node scripts/f8-21b-semantic-retrieval-eval.mjs` (after `ollama pull nomic-embed-text`)
- **Historical artifacts preserved:** F8.17–F8.20 unchanged

## Model setup (F8.21b)

| Item | Result |
| --- | --- |
| Ollama | 0.40.5 (existing daemon, localhost) |
| Model | `nomic-embed-text:latest` (0a109f422b47), 274 MB, Apache-2.0 |
| Capabilities | `embedding` |
| Dimensions | 768 (L2-normalized via `/api/embed`) |
| Prefixes | `search_query:` / `search_document:` (applied) |
| Prior “`--embeddings`” error | **Chat-model probe artifact** (`llama3.2:3b` on `/api/embed`). Stock `ollama serve` has no such flag; embedding model works without restart. |

Index: **1547/1554** chunks (7 sensitive test chunks skipped), **4 752 384** vector bytes, construction **698 529 ms** (~11.6 min), cached under `.local/f8-21-cache/` (gitignored). Cache reuse on second run: **hit**.

## Candidate recall (symbol chunks; raw)

| Arm | R@5 | R@10 | R@20 | mean MRR |
| --- | ---: | ---: | ---: | ---: |
| A BM25 | **2/16** | **6/16** | **8/16** | 0.124 |
| B embedding | 2/16 | 5/16 | 7/16 | 0.125 |
| C BM25+emb | **5/16** | 5/16 | 7/16 | **0.199** |

FE-only candidate: C lifts R@5 **3/7 vs A 1/7**; B lifts FE R@10 **4/7 vs A 3/7**. XL/BE candidate recall does not beat BM25 overall.

### Paraphrased queries (frozen before eval)

| Task | BM25 R@10 | Emb R@10 | Notes |
| --- | ---: | ---: | --- |
| para-fe-saved-restore | **2/2** | 1/2 | Embedding weaker |
| para-fe-editorial-serialize | 0/2 | **1/2** | Embedding recovers `toContentInput` path |
| para-be-reset-password-dto | 1/1 | **1/1** (MRR 1.0 vs 0.5) | Rank improved |
| para-be-collections-create | n/a (ops-only labels) | n/a | |
| para-xl-idea-bookmark-remove | 0/1 | 0/1 | Both miss `IdeaPage` |

Embedding > BM25 on **1/5** paraphrase tasks; mixed otherwise.

### Previously missed → embedding@20

Recovered into embedding top-20 for labeled tasks: `restorePagedItem`, `ResetPasswordRequest`. **None** of the F8.20@8k `retrievalMissed` set reappeared as retained envelope evidence under arm E @8k (0 recovered / 11 still missing at that attribution).

## Final context retention (D vs E; F8.19 combined + F8.20 adaptive-combined)

| Group | Budget | D source | E source | D API | E API |
| --- | ---: | ---: | ---: | ---: | ---: |
| Frontend | 8k | 2/7 | **4/7** | — | — |
| Frontend | 16k | 4/7 | 4/7 | — | — |
| Frontend | 32k | 5/7 | **6/7** | — | — |
| Backend | 8k | 4/7 | **2/7** ↓ | — | — |
| Backend | 16k | 5/7 | **2/7** ↓ | — | — |
| Backend | 32k | 5/7 | **7/7** | — | — |
| Cross-layer | 8k | **8/15** | 5/15 ↓ | 4/9 | 4/9 |
| Cross-layer | 16k | **11/15** | 8/15 ↓ | 7/9 | 7/9 |
| Cross-layer | 32k | **12/15** | 10/15 ↓ | 7/9 | 7/9 |

### Matched-token XL (~o200k)

| Target | D src/api · ev/1k | E src/api · ev/1k |
| ---: | --- | --- |
| ~2k | **6/15 · 4/9 · 5.22** | 5/15 · 4/9 · 4.46 |
| ~4k | **11/15 · 7/9 · 4.50** | 8/15 · 7/9 · 3.73 |
| ~8k | **12/15 · 7/9 · 2.45** | 10/15 · 7/9 · 2.17 |

API retention: **no regression** vs D. XL/matched-token **source efficiency regressed** under E.

## Latency / memory / integrity

| Metric | Value |
| --- | --- |
| Query embed mean / median | **6624 ms / 6218 ms** (cold-ish per query) |
| Exact vector search mean | **33 ms** |
| Warm E2E assembly (n=5) | **~47 ms** |
| RSS after eval | ~567 MB (from ~242 MB); index vectors ~4.5 MB |
| Budget / integrity violations | **0 / 0** |

## Decision: PARTIAL

Semantic retrieval shows **narrow FE / paraphrase gains** (FE @8k 4/7 vs 2/7; C R@5 5/16 vs 2/16; some paraphrase rank wins) but:

- Does **not** beat BM25 on overall R@10/R@20
- **Regresses XL source** at every character and matched-token budget
- **Regresses BE** at 8k/16k
- Adds **large** index build (~12 min) and **multi-second** query embed latency on CPU
- Does not close F8.20 envelope `retrievalMissed` set @8k

**Recommendation:** keep F8.19 combined + F8.20 `adaptive-combined` as the experimental packing/discovery reference. Treat embeddings as **optional research only** for NL/paraphrase FE probes. **Do not** activate as production MCP default. Prefer next work on deterministic API-neighborhood / FE seed ranking over embedding rollout.

## Changed / added (F8.21b)

- Model pull (local Ollama only)
- `scripts/f8-21b-semantic-retrieval-eval.mjs`
- Eval strategy embedding hooks (`packages/eval/src/hybrid-strategy.ts`)
- Embedding index staleness fix (skip sensitive/empty consistently)
- Updated ADR, this report, evaluation JSON, backlog, progress checkpoint

## Tests

- `pnpm --filter @fssync/retrieval build` / `@fssync/eval build`
- Prior unit tests for embedding/RRF still applicable
- `node scripts/f8-21b-semantic-retrieval-eval.mjs`

## Stop point

Stop for architect review. No commits, pushes, or production MCP default changes.
