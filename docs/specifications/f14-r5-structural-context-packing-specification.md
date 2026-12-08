# F14-R5 — Structural Context Packing (next bounded experiment)

- **Status:** Specification only — **do not implement in F14-R4**
- **Depends on:** F14-R4 Model2Vec evaluation (PARTIAL; embeddings remain non-default)
- **Roadmap note:** F14-R4 = Model2Vec evaluation. Structural packing is **F14-R5**.

## Objective

Improve retained task-critical source structure (auth/validation boundaries, multi-span files, cross-layer callsites) under fixed character budgets by extending the existing adaptive-combined / reserved packing policies — without enabling embeddings by default.

## In scope

1. Structure-aware packing signals from existing graph + SourceChunk spans (headers, enclosing symbols, operation callsites).
2. Ablation vs frozen F14-R2.2 reserved packing and F14-R3 ranking controls.
3. Integrity receipts, omission pointers, and exact budget accounting unchanged in spirit.
4. Synthetic + public fixtures; no private corpus export.

## Out of scope

- Production embeddingWeight default flip
- Model2Vec/Nomic mandatory runtime
- SQLite / vector DB
- New MCP tools
- Cross-call dedup (H3)

## Acceptance sketch (freeze before coding)

- Zero integrity/budget/stale violations
- Measurable retention lift on structure-sensitive tasks vs adaptive-combined-reserved control
- No exact-seed authority regression
- Deterministic output
