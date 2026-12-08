# F14-R3 — Adaptive Ranking

- **Status:** Implemented experimentally (opt-in `rankingMode`; production default unchanged)
- **Depends on:** F14-R2 Phase 1 acceptance
- **Maps to:** **H4** (Semble-like adaptive retrieval without mandatory embeddings)
- **Roadmap numbering:** F14-R3 = adaptive ranking. Model2Vec evaluation is **F14-R4** (spec only).

## Objective

Improve candidate ranking for symbol-like vs natural-language queries by adapting BM25/graph RRF channel weights and lightweight code-aware rerank signals — **without** embeddings, new dependencies, or production default flips until measured.

## Implemented surface

| Module | Role |
| --- | --- |
| `packages/retrieval/src/query-intent.ts` | Deterministic intent classification |
| `packages/retrieval/src/adaptive-ranking.ts` | Weights, symbol boosts, file coherence/saturation |
| `retrieveHybridCandidates({ rankingMode })` | Opt-in wiring; default `'off'` |

### `rankingMode` values

- `off` — frozen fixed RRF (control)
- `adaptive-weights` — query-dependent channel weights only
- `symbol-aware` — post-RRF AST symbol boosts only
- `file-coherence` — coherence + saturation only
- `combined` — all of the above

## Out of scope (unchanged)

- Embedding / ANN / vector DB (see F14-R4)
- MCP production default change
- Cross-call dedup (H3)
- Watcher / incremental analyzer
- Competitor installs

## Acceptance (executed)

- `embeddingWeight` remains 0
- Symbol-query lift on `symbol-definition-vs-mentions`: MRR 0.5→1.0; exact rank 2→1
- NL regression within pre-registered tolerance
- Integrity/budget violations remain 0 when combined with reserved packing
- Deterministic; no private corpus export

Evidence: `docs/iterations/f14-r3-adaptive-ranking-report.md`.
