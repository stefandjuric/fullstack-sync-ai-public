# F14-R3 — Adaptive Ranking (next bounded experiment)

- **Status:** Specification only (not implemented in F14-R2 Phase 1)
- **Depends on:** F14-R2 Phase 1 acceptance
- **Maps to:** H4 (Semble-like adaptive retrieval without mandatory embeddings)

## Objective

Improve candidate ranking for symbol-like vs natural-language queries by adapting BM25/graph RRF channel weights and lightweight code-aware rerank signals — **without** embeddings, new dependencies, or production default flips until measured.

## In scope

1. Query-class detector (symbol-like vs NL) using existing tokenizer signals.
2. Adaptive RRF weights (or post-RRF rerank multipliers) for definition/kind boosts and optional test/noise downrank.
3. Ablation vs frozen F14-R2.2 packing (`adaptive-combined` and optional `adaptive-combined-reserved`).
4. Synthetic + public/fixture labeled sets; preserve F8.21b negative embedding results.

## Out of scope

- Embedding / ANN / vector DB
- MCP production default change
- Cross-call dedup (H3) — separate iteration
- Watcher / incremental analyzer
- Competitor installs

## Acceptance sketch

- `embeddingWeight` remains 0
- Pre-register symbol-query R@5 lift and NL regression tolerance before coding
- Integrity/budget violations remain 0 when combined with reserved packing
- Deterministic; no private corpus export
