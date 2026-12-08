# F14-R5 — Structural Context Packing Report

- **Date:** 2026-12-08
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`
- **Starting HEAD:** `6a53dc4dca5bc478517fa66139c58dabcc9fa1b7`
- **Verdict:** `F14_R5_STRUCTURAL_PACKING_PARTIAL`

## 1. Starting repository state

Verified on branch `feature/f14-retrieval-optimization` at `6a53dc4` (F14-R4 docs SHA fill). Prior F14-R1–R4 commits preserved. SAP worktree untouched. No remote pushes.

## 2. Original specification reconciliation

| Source | Resolution |
| --- | --- |
| Instruction §3 close R4 | Accept `F14_R4_MODEL2VEC_PARTIAL` without restarting Model2Vec; production `embeddingWeight` remains 0; Model2Vec stays experimental/opt-in; fresh Nomic ≠ historical F8.21b |
| Bounded spec `docs/specifications/f14-r5-structural-context-packing-specification.md` | Governs hypothesis ownership; H3 session dedup explicitly out of scope → follow-up `f14-r6-session-context-deduplication-specification.md` |
| Proposed 50% duplicate / 15% size targets | Engineering targets, not replacements for the bounded spec; evaluated and retained even when negative |
| Graph 1.1.0 / BM25 1.1.0 / 19 MCP tools | Unchanged |

## 3. Baseline redundancy measurements

| Surface | Unique chars (approx) | Duplicate chars | Duplicate fraction |
| --- | ---: | ---: | ---: |
| Production retrieval candidates (fixture) | 1018 | 0 | 0 |
| Synthetic overlap-heavy naive union | 560 | 360 | ~0.39 |

Findings:

- Production `extractProjectSourceChunks` already avoids duplicate line coverage among sibling chunks.
- Production hybrid packing already omits overlapping spans (`chunksByOverlap`) and envelope validation rejects overlapping admitted spans.
- Therefore **packet-level baseline duplication is ~0** on real candidates; the 50% target is evaluated on **independently defined synthetic overlap-heavy candidates**, not fabricated into production extraction.

## 4. Implemented structural packing techniques

Opt-in only (`structuralPackingMode`, default `'off'`):

| Mode | Behavior |
| --- | --- |
| `overlap-dedup` | Absorb fully contained / replace with container; partial overlaps omit lower side with pointers; provenance retained |
| `adjacent-merge` | Merge adjacent compatible same-file ranges from already-retrieved text only; recompute `contentHash` |
| `structural-completeness` | Prefer existing `decomposed-header` completeness markers |
| `oversized-handling` | Prefer headers; otherwise explicit truncated-oversized slice of retrieved text + omission pointer (no fabricated code) |
| `combined` | All of the above |

Wired in `assembleHybridContext` **after ranking, before pack**. Reservation policy unchanged (`adaptive-combined-reserved`). Embeddings disabled for primary ablations (`embeddingWeight: 0`).

## 5. Individual ablation results (A–G)

Frozen packing/ranking/embeddings during packing ablations. Consolidation metrics use synthetic candidates; assembly metrics use the React/OpenAPI fixture.

| Arm | Packing | Structural mode | Notes |
| --- | --- | --- | --- |
| A | adaptive-combined | off | Control |
| B | adaptive-combined | overlap-dedup | |
| C | adaptive-combined | adjacent-merge | |
| D | adaptive-combined | structural-completeness | |
| E | adaptive-combined | oversized-handling | |
| F | adaptive-combined | combined | |
| G | adaptive-combined-reserved | combined | Reservation integration |

Synthetic consolidation (`combined`): input 4 → output 1; overlaps merged ≥2; ~307 duplicate chars avoided.

Assembly (8k): CheckoutPage retained on A and F; hard gates pass. Serialized size A→F slightly **increased** (~−4% “savings”) due to structural omission metadata when production candidates do not consolidate.

Artifacts: `docs/iterations/f14-r5-ablation-results.json`, `f14-r5-packing-evaluation.json`.

## 6. Held-out evaluation

- Explicit `graphSeeds.symbols: ['CheckoutPage']` resolves under combined+reserved.
- Insufficient budget (`characterBudget: 200`) fails closed.
- Embeddings remain disabled for primary comparison.

## 7–9. Serialized savings / unique & duplicate retention / critical evidence

**Serialized savings sign convention:** `savingsFraction = (control − treatment) / control`. Positive means smaller than control.

| Budget 8k | Arm A (control) | Arm F (combined) | F − A | savingsFraction |
| --- | ---: | ---: | ---: | ---: |
| `serializedCharacters` | **3531** | **3672** | **+141** | **−0.0399** |

Interpretation: Arm F was **141 characters larger** (~3.99% size increase). The phrase “approximately −4% serialized savings” means **no savings** (negative savings = larger than control), not a 4% reduction.

- **Serialized savings ≥15% at parity:** **not met**.
- **Duplicate source ≥50% reduction:** **met** on synthetic overlap-heavy union via overlap-dedup/combined.
- **Critical evidence:** CheckoutPage / submitOrder / authorization text retained under 8k and 16k budgets; AuthGate retention depends on graph association (import edge present; not always packed under small budgets).
- Character counts are **not** claimed as model token savings.

## 10. Cross-layer regression

No production default changes. Ranking/BM25/graph schema untouched. Cross-layer operation nodes remain graph-attached when CheckoutPage span is admitted. No SAP / private corpus export.

## 11. Performance impact

Assembly p50 on the small fixture is low single-digit ms per arm (see ablation JSON). No new runtime dependencies. Peak memory not separately instrumented beyond existing Vitest process.

## 12. Integrity and budget

- Integrity violations: **0** (envelope validation after each arm)
- Budget violations: **0**
- Stale source leakage in tested cases: **0**
- Incorrect merges inventing non-retrieved text: **0** (adjacent merge concatenates retrieved bodies only)
- Legacy `structuralPackingMode: 'off'` preserves prior packing path

## 13. Hypothesis acceptance

| ID | Status |
| --- | --- |
| H2 reservation | Prior PASS (F14-R2) — reused by arm G |
| H4 adaptive ranking | Prior PASS (F14-R3) — held fixed |
| Model2Vec / embeddings | Prior PARTIAL (F14-R4) — closed; not restarted |
| Within-packet structural packing | **PARTIAL** — overlap-dedup accepted experimentally; assembly savings not shown on non-redundant production candidates |
| H3 session dedup | Closed as follow-up → **F14-R6** (`PARTIAL` experimental library ack-dedup; see R6 report) |

## 14. Accepted and rejected techniques

| Technique | Decision |
| --- | --- |
| Overlap dedup (contained / partial with pointers) | **Accepted** (opt-in experimental) |
| Adjacent merge of retrieved ranges | **Accepted experimentally** (limited assembly benefit when candidates are sparse) |
| Structural completeness via existing AST completeness | **Accepted experimentally** (no new parser) |
| Oversized explicit partial + pointers | **Accepted experimentally** |
| Production default enablement | **Rejected** |
| Session-level dedup | **Deferred** (F14-R6 spec) |
| Embedding promotion | **Rejected** (R4 close) |

## 15. Commit SHAs

| Change | SHA |
| --- | --- |
| Implementation | 4bc43274caac9931f069a5abff249daa8218bd28 |
| Documentation / artifacts | 5bdfa05e3b2fe53b56d6f2e5c6e9a737d0fde891 |

## 16. Remaining limitations

- Production SourceChunk decomposition already non-overlapping → within-packet consolidation rarely fires on live candidates.
- Nested function symbols appear as graph nodes but not always as separate overlapping SourceChunks.
- Secondary 15% serialized savings target unmet on assembly arms.
- Structure-sensitive **lift** vs reserved control not demonstrated (parity retention).
- No C# oversized service corpus in this run (React/OpenAPI synthetic + unit helpers only).

## 17. Recommended session deduplication experiment

See `docs/specifications/f14-r6-session-context-deduplication-specification.md` (H3). Do not implement in R5.

## Repro

```bash
pnpm exec vitest run packages/retrieval/src/structural-packing.test.ts packages/retrieval/src/structural-packing-eval.test.ts
```

## Verdict

`F14_R5_STRUCTURAL_PACKING_PARTIAL`
