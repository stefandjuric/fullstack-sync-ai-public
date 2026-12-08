# F14-R2 Phase 1 — Acceptance Report

- **Date:** 2026-12-08
- **Verdict:** `F14_R2_PHASE1_COMPLETE`
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`

## 1. Starting repository state

| Field | Value |
| --- | --- |
| Baseline HEAD | `ee5ca43a7da417d01d734ae21bdca24d3a01eed4` |
| Node / pnpm | v24.14.1 / 12.18.0 |
| SAP worktree | untouched |
| Pre-existing work | F14-R1 research docs present (preserved) |

## 2. Research checkpoint commit

`5afbc93b684c93ad8288ccbc5c8f9bfd2c90167d` — `docs: establish competitive architecture research and optimization baseline`

## 3. BM25 defect and fix (F14-R2.1)

**Root cause:** `index.fileHashes` omitted zero-chunk inventory files from `expectedFileHashes`, so freshness checks false-positive `addedFiles`.

**Fix:** Bind non-rejected, non-integrity-blocked expected hashes into the freshness map; optional corpus fingerprint mismatch; fail closed on corrupt metadata; version `1.1.0`.

**Commit:** `77cc4173f51708b92ed6d9c2b6bafc73903fcfb5`

## 4. Freshness regression

Cases 1–15 + H1 reproduction: **PASS** (`docs/iterations/f14-r2-1-freshness-regression.json`).

## 5. Context reservation algorithm (F14-R2.2)

Opt-in `adaptive-combined-reserved` with pre-render score-proportional reservations, optional redistribution, omission pointers. Control `adaptive-combined` frozen.

## 6–9. Baseline vs experimental / per-task / integrity / performance

See `docs/iterations/f14-r2-2-context-reservation-evaluation.json` and report. Hard gates: 0 integrity, 0 budget violations; deterministic; held-out seed + insufficient-budget PASS. Warm assembly remains millisecond-class on synthetic fixtures.

## 10. MCP test reconciliation

Obsolete 13-tool expectations updated to frozen **19** `PRODUCTION_TOOL_NAMES` (test-only).

**Commit:** `b2e971f50300ce8b5a3f827a697c572b4067f3aa`

## 11. Original H1 / H2

| Hypothesis | Result |
| --- | --- |
| H1 | **PASS** |
| H2 | **PASS** (experimental opt-in; production defaults unchanged) |

## 12. Commit identities

| Slice | SHA | Message |
| --- | --- | --- |
| F14-R1 research | `5afbc93…` | docs: establish competitive architecture research and optimization baseline |
| F14-R2.1 BM25 | `77cc417…` | fix(retrieval): reconcile BM25 freshness with zero-chunk source files |
| MCP tests | `b2e971f…` | test(mcp): align discovery expectations with the 19-tool production inventory |
| F14-R2.2 reservation | `155b4c22488ef90929d32046464e7f0cd62d800e` | feat(retrieval): add opt-in adaptive-combined context reservation packing |

## 13. Remaining limitations

- No production MCP default change for hybrid or reserved packing.
- Synthetic packing fixtures only; private F8 corpora not re-exported.
- Reservation benefit is strongest as anti-starvation insurance; large budgets may already fit under adaptive-combined.
- H3 dedup / full H6 harness not implemented in Phase 1 (H4 later completed in F14-R3).

## 14. Recommended next experiment

**F14-R3 adaptive ranking** (completed; see `docs/iterations/f14-r3-adaptive-ranking-report.md`). Next: **F14-R4 Model2Vec evaluation** (spec only).

## Constraints honored

No production default change; no new runtime deps; no competitor install; no embeddings download; no external AI; no SQLite; no new MCP tools; no watcher; no SAP changes; no private data export; no public/npm/push/merge.
