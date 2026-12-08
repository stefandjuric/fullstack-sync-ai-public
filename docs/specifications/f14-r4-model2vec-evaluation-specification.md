# F14-R4 — Bounded Model2Vec Evaluation

- **Status:** Evaluated — verdict **PARTIAL** (opt-in research; not production default)
- **Depends on:** F14-R3 adaptive ranking acceptance
- **Roadmap note:** Adaptive ranking remains **F14-R3**. Lightweight static embedding evaluation is **F14-R4**. Structural packing follow-up is **F14-R5**.
- **Report:** `docs/iterations/f14-r4-model2vec-evaluation-report.md`

## Objective

Measure whether a **CPU-only**, Apache-2.0-compatible static embedding path (Model2Vec-class) can improve NL / similar-implementation recall versus the F14-R3 `combined` ranking baseline — without making embeddings the production default.

## In scope

1. Offline evaluation harness only (reuse `@fssync/eval` / retrieval tests).
2. Keep `embeddingWeight` default **0** in production MCP/CLI.
3. Compare frozen arms: A fixed RRF, E F14-R3 combined ranking, G combined + optional static embeddings.
4. Fail closed on model download / network in CI unless an owner-approved cached fixture model is present.
5. Preserve graph schema 1.1.0, BM25 1.1.0, integrity receipts, and 19 MCP tools.

## Out of scope

- Mandatory transformer / GPU models
- ANN / vector DB / SQLite
- Production default flip
- Competitor binary execution
- Replacing adaptive ranking

## Acceptance sketch (freeze before coding)

- Pre-register NL R@5 / MRR lift and symbol-query non-regression vs F14-R3 combined
- Warm query latency budget vs combined-only
- Zero integrity / freshness / unsupported exact-identity regressions
- Negative result retention if no benefit (do not promote)

## Non-goals

Do not download embedding models during ordinary `pnpm test`. Do not ship private corpus exports.
