# F14-R5 — Structural Context Packing

- **Status:** Implemented experimentally (opt-in) — evaluation **PARTIAL** (`F14_R5_STRUCTURAL_PACKING_PARTIAL`)
- **Depends on:** F14-R4 Model2Vec evaluation (PARTIAL; embeddings remain non-default)
- **Roadmap note:** F14-R4 = Model2Vec evaluation. Structural packing is **F14-R5**. Session dedup is **F14-R6** (spec only).
- **Report:** `docs/iterations/f14-r5-structural-context-packing-report.md`

## Objective

Improve retained task-critical source structure (auth/validation boundaries, multi-span files, cross-layer callsites) under fixed character budgets by extending the existing adaptive-combined / reserved packing policies — without enabling embeddings by default.

## In scope

1. Structure-aware packing signals from existing graph + SourceChunk spans (headers, enclosing symbols, operation callsites).
2. Ablation vs frozen F14-R2.2 reserved packing and F14-R3 ranking controls.
3. Integrity receipts, omission pointers, and exact budget accounting unchanged in spirit.
4. Synthetic + public fixtures; no private corpus export.
5. Opt-in `structuralPackingMode` consolidation before pack (`off` default).

## Out of scope

- Production embeddingWeight default flip
- Model2Vec/Nomic mandatory runtime
- SQLite / vector DB
- New MCP tools
- Cross-call dedup (H3) — see `f14-r6-session-context-deduplication-specification.md`

## Acceptance sketch (frozen before final evaluation)

- Zero integrity/budget/stale violations
- Measurable retention lift on structure-sensitive tasks vs adaptive-combined-reserved control *(parity observed; lift not demonstrated → PARTIAL)*
- No exact-seed authority regression
- Deterministic output
- ≥50% duplicate reduction on independently defined overlap-heavy cases when baseline duplication is measurable *(met on synthetic union)*
- Secondary ≥15% serialized savings at parity *(not met on production-candidate assembly)*
