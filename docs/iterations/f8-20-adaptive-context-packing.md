# F8.20 — Adaptive Cross-Layer Context Packing

- **Date:** 2026-12-05
- **Status:** stopped for architect review (no commit)
- **Evaluation JSON:** `docs/iterations/f8-20-context-packing-evaluation.json`
- **Repro:** `node scripts/f8-20-context-packing-eval.mjs`
- **Historical artifacts preserved:** F8.17 / F8.17b / F8.18 / F8.19 (unchanged)

## 1) Targeted packing analysis (from F8.19)

F8.19 **combined** remains the frozen seed-free discovery/ranking reference. Candidate pools for packing arms A–D are identical (`seedDiscoveryMode: 'combined'`, compact representation).

| Failure | Stage | Evidence |
| --- | --- | --- |
| FE/XL source fragments present in fused pool but absent from envelope @8k | **Context packing** | e.g. editorial XL: `ContentEditorPage` rank 6 in pool; envelope metadataShare ≈0.5 with oversized map chunks crowding smaller FE symbols |
| API contracts dominate Phase A soft cap (~22%) before source packs | **Context packing** | Phase A ops+details consume budget; `budgetDropped` > 0 while `relevantRetrievedCount` shows candidates existed |
| Seed-free FE-only misses with empty/weak pool hits | **Candidate discovery / ranking** | Frontend-only @8k stays 2/7 across all packing policies → not a packing failure |
| Residual API gap vs explicit seeds (4–7/9 vs 9/9) | **Discovery / anchoring** | Packing cannot invent missing operation seeds; compact-snippets (E) keeps 9/9 via explicit seeds |

**Layered-evidence scorer:** unchanged from F8.18/F8.19 (metadata ≠ source implementation).

## 2–3) Adaptive evidence packing

Extended `HybridPackingPolicy` in `packages/retrieval/src/hybrid-context.ts` (opt-in only; default remains `rank-first`):

| Policy | Behavior |
| --- | --- |
| `rank-first` | F8.19 Phase A/B packing (baseline A) |
| `source-protected` | Shrink Phase-A API/diag soft caps; prefer trimmed contracts; cap callsites; drop non-seed `ENCLOSED_BY`; budget-scaled deferred-ops reserve for Phase C |
| `adaptive-marginal` | Category-aware marginal utility (fused score / cost with underrepresented-category boost); no rigid FE/BE quotas |
| `adaptive-combined` | Source-protected Phase A + adaptive-marginal Phase B + efficiency trims + restore trimmed API details when capacity remains |

Guarantees preserved: exact provenance, no silent source truncation, overlap rejection, deterministic assembly, complete/partial/missing distinguishability, zero lossy source compression.

## 4) Controlled evaluation

Arms:

| Id | Strategy |
| --- | --- |
| A | F8.19 combined + `rank-first` |
| B | Source-protected |
| C | Adaptive-marginal |
| D | Adaptive-combined |
| E | Production `compact-snippets` (explicit seeds) |

Dataset: frozen 11 Synprivx tasks + 2 synthetic. Budgets: 8k/16k/32k chars. Matched tokens: ~2k/4k/8k o200k_base (measured).

### Cross-layer source / API (raw numerators)

| Budget | A | B | C | **D** | E (seeded ref) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 8k | 5/15 · 4/9 | 7/15 · 4/9 | 6/15 · 4/9 | **8/15 · 4/9** | 2/15 · 9/9 |
| 16k | 11/15 · 7/9 | 10/15 · 7/9 | 11/15 · 7/9 | **11/15 · 7/9** | 4/15 · 9/9 |
| 32k | 12/15 · 7/9 | 12/15 · 7/9 | 12/15 · 7/9 | **12/15 · 7/9** | 5/15 · 9/9 |

### Frontend-only / backend-only source (A vs D)

| Group | Budget | A | D | Notes |
| --- | ---: | ---: | ---: | --- |
| Frontend | 8/16/32k | 2/7 · 4/7 · 5/7 | 2/7 · 4/7 · 5/7 | Flat (retrieval-limited) |
| Backend | 8/16/32k | 4/7 · 4/7 · 6/7 | 4/7 · 5/7 · 5/7 | Mild BE trade @32k; +1 @16k |

XL frontend/backend source @8k: A `1/6 · 4/9` → D `2/6 · 6/9`.

### Matched-token XL (measured o200k)

| Target | A src/api · ev/1k | C src/api · ev/1k | **D src/api · ev/1k** |
| ---: | ---: | ---: | ---: |
| ~2k | 6/15 · 4/9 · 5.25 | 6/15 · 4/9 · 5.32 | 6/15 · 4/9 · 5.22 |
| ~4k | 9/15 · 7/9 · 4.03 | **11/15 · 7/9 · 4.58** | **11/15 · 7/9 · 4.50** |
| ~8k | 11/15 · 7/9 · 2.33 | **12/15 · 7/9 · 2.45** | **12/15 · 7/9 · 2.45** |

### Efficiency / integrity

- Metadata-to-source @8k XL: A ≈0.99 → B ≈0.90 → D ≈0.99 (B best ratio; D favors absolute source retention).
- Warm assembly: tens of ms (A–D); E lower but seed-dependent.
- Budget violations: **0**. Integrity violations: **0**.
- Business-rule / test labeled evidence: **0/0** expected on this dataset (no labeled units).
- Graph relationship retention tracks metadata discovery; not used as source substitute.

## 5) Acceptance against targets

| Target | Result |
| --- | --- |
| Improved frontend-only source vs F8.19 packing | **Not met** (flat 2/7·4/7·5/7; discovery-limited) |
| No material XL source regression | **Pass** for C and D (B dips 10/15 @16k) |
| No material API regression | **Pass** for B/C/D on XL |
| Improved source evidence per token | **Pass** (C/D @~4k/~8k) |
| Compatible explicit-seed behavior | **Pass** (E unchanged; packing policies opt-in) |
| No duplicate/overlapping source | **Pass** (validator + tests) |
| Deterministic / zero budget·integrity violations | **Pass** |
| No benchmark-specific tuning of ranking | **Pass** (packing heuristics only; discovery frozen) |

**Recommendation:** treat **`packingPolicy: 'adaptive-combined'`** as the strongest experimental packing upgrade on top of F8.19 combined discovery. Keep it **opt-in**; do **not** change the production MCP default. Frontend-only retention remains a discovery problem, not packing.

## Is embedding retrieval justified next?

**Still not as the next mandatory step.** Packing closed a measurable share of XL `budgetDropped` failures. Remaining FE-only gaps and residual API misses vs seeded (7/9 vs 9/9 at mid/large budgets) are still primarily candidate-discovery / neighborhood issues. Revisit embeddings after another discovery pass if deterministic anchoring stalls.

## Changed files

- `packages/retrieval/src/hybrid-context.ts` (+ tests)
- `scripts/f8-synprivx-eval-tasks.mjs` (shared frozen tasks)
- `scripts/f8-20-context-packing-eval.mjs`
- `docs/iterations/f8-20-adaptive-context-packing.md`
- `docs/iterations/f8-20-context-packing-evaluation.json`
- backlog + progress checkpoint

## Tests

- `pnpm exec vitest run packages/retrieval/src/hybrid-context.test.ts`
- `pnpm --filter @fssync/retrieval build` / typecheck / eslint on touched files
- `node scripts/f8-20-context-packing-eval.mjs`

## Limitations

- Frontend-only source retention unchanged under packing-only changes.
- Arm B can dip XL source @16k; prefer D or C.
- Deferred-ops reserve is a heuristic, not measured packing cost.
- Production MCP default packing remains `rank-first`.

## Stop point

Stop for architect review. No commits, pushes, or production MCP default changes.
