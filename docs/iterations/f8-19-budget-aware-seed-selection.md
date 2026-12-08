# F8.19 — Budget-Aware Seed Selection and API Operation Anchoring

- **Date:** 2026-12-05
- **Status:** stopped for architect review (no commit)
- **Evaluation JSON:** `docs/iterations/f8-19-retrieval-evaluation.json`
- **Repro:** `scripts/f8-19-retrieval-eval.mjs`
- **Historical artifacts preserved:** F8.17 / F8.17b / F8.18 (unchanged)

## 1) Targeted failure analysis (from F8.18)

Confirmed loss stages for representative cross-layer misses:

| Failure | Stage | Evidence |
| --- | --- | --- |
| Weak exact-token seeds (`Update`, `Card`, `auth`) | **Seed selection** | Prefs@8k accepted `MinimalApi.Update` (categories) from the word “update”; crowded out preferences evidence |
| API ops rarely seeded | **Candidate discovery / API association** | Seed probes often 0 relevant hits; seed-free API ≤2/9 vs seeded 9/9 |
| Ambiguous `Login` / `Remove` dropped | **Seed selection** | Ambiguity rejected both handlers without endpoint-metadata disambiguation |
| 32k legacy ahead of F8.18 | **Graph expansion / ranking** | Wrong seeds expand suboptimal neighborhoods; legacy BM25 associations sometimes land better by chance |

Not primary for the 8k/32k F8.18 regressions: packing integrity bugs, or layered-evidence scorer defects.

**Layered-evidence scorer:** reused unchanged from F8.18 and remains valid (metadata ≠ source implementation).

## 2–3) Implementation

### Budget-aware selection (`selectionPolicy: 'budget-aware'`)
- Adaptive max seeds from character budget (≤8k→3, ≤16k→5, ≤32k→7)
- Estimated marginal seed cost + seed cost budget share
- Prefer API ops / graph-associated / high-confidence candidates
- Suppress duplicate simple-name and same-file overlaps
- No forced FE/BE quotas unless both layers already have high-confidence candidates
- Demote weak single-token generics (`update`, `card`, `auth`, …)

### API operation anchoring (`enableApiAnchoring: true`)
- Path-segment overlap with query tokens
- Endpoint `metadata.path` / `metadata.method` / `role=endpoint`
- Connected `API_OPERATION` via existing graph edges
- Optional `operationId` when present on OpenAPI contracts
- DTO/entity multi-part name overlap → connected operations
- Ambiguity preserved unless endpoint/operation metadata uniquely disambiguates
- No invented descriptions; no benchmark-specific aliases

### Modes (ablation)
| Id | Mode |
| --- | --- |
| A | `legacy-bm25-association` |
| B | `explainable-v1` (F8.18 frozen) |
| C | `budget-aware` |
| D | `api-anchoring` |
| E | `combined` |
| F | explicit seeded reference |

Default production MCP mode: **unchanged** (not activated).

## 4) Ablation results

### Cross-layer source fragments / API contracts

| Budget | A Legacy | B F8.18 | C Budget | D API | **E Combined** | F Seeded |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8k | 3/15 · 1/9 | 1/15 · 0/9 | 1/15 · 0/9 | 3/15 · 4/9 | **5/15 · 4/9** | 6/15 · 9/9 |
| 16k | 5/15 · 1/9 | 7/15 · 2/9 | 7/15 · 1/9 | 8/15 · 5/9 | **9/15 · 7/9** | 9/15 · 9/9 |
| 32k | 11/15 · 1/9 | 9/15 · 1/9 | 10/15 · 1/9 | 10/15 · 5/9 | **12/15 · 7/9** | 10/15 · 9/9 |

### Matched-token cross-layer (approx. equal o200k)

| Target | Legacy src/api | F8.18 src/api | **Combined src/api** | Seeded src/api |
| ---: | ---: | ---: | ---: | ---: |
| ~4k | 5/15 · 1/9 | 4/15 · 1/9 | **9/15 · 7/9** | 7/15 · 9/9 |
| ~8k | 9/15 · 1/9 | 9/15 · 1/9 | **11/15 · 7/9** | 10/15 · 9/9 |

Combined retained/1k tokens @~4k: **2.279** vs legacy **1.298**.

### Frontend / backend (source · api)

| Group | Budget | Legacy | Combined | Notes |
| --- | ---: | ---: | ---: | --- |
| Frontend | 8k | 3/7 · 4/6 | 2/7 · 2/6 | Small FE dip |
| Frontend | 16k | 5/7 · 4/6 | 4/7 · 3/6 | Small FE dip |
| Frontend | 32k | 5/7 · 4/6 | 5/7 · 3/6 | Source flat; API −1 |
| Backend | 8k | 2/7 · 0/6 | 4/7 · 1/6 | Improved |
| Backend | 16k | 2/7 · 0/6 | 4/7 · 1/6 | Improved |
| Backend | 32k | 4/7 · 0/6 | 6/7 · 1/6 | Improved |

Synthetic unseen tasks: combined **2/2** source and **2/2** API at all budgets.

### Integrity
- Budget violations: **0**
- Integrity violations: **0**

## 5) Acceptance against targets

| Target | Result |
| --- | --- |
| No XL source regression vs legacy @8/16/32k | **Pass** (5≥3, 9≥5, 12≥11) |
| Meaningful seed-free API improvement | **Pass** (4–7/9 vs legacy 1/9; still below seeded 9/9) |
| No material FE/BE regressions | **Partial** — BE improved; FE shows small source/API dips |
| Better evidence at equal token budgets | **Pass** (combined dominates matched-token XL) |
| Explicit-seed compatible | **Pass** (seeded reference intact) |
| Deterministic / zero budget·integrity violations | **Pass** |
| No benchmark-specific ranking rules | **Pass** |

**Recommendation:** treat **combined** as the strongest experimental seed-free variant for further opt-in work. Do **not** make it the production MCP default yet (FE dips + API still short of seeded).

## Changed files
- `packages/retrieval/src/seed-discovery.ts` (+ tests)
- `packages/retrieval/src/hybrid.ts`, `index.ts`
- `scripts/f8-19-retrieval-eval.mjs`
- `docs/iterations/f8-19-budget-aware-seed-selection.md`
- `docs/iterations/f8-19-retrieval-evaluation.json`
- backlog + progress checkpoint

## Tests
- `pnpm exec vitest run packages/retrieval/src/seed-discovery.test.ts packages/retrieval/src/hybrid.test.ts`
- `pnpm --filter @fssync/retrieval build` / typecheck / eslint on touched files
- `node scripts/f8-19-retrieval-eval.mjs`

## Limitations
- Seed-free API still below explicit seeding (7/9 vs 9/9).
- Mild frontend-only tradeoffs under combined.
- OpenAPI summaries/tags not present on current `TaskOperationContract`; anchoring uses path/method/operationId + graph metadata only.
- Estimated seed costs are heuristics, not measured packing costs.

## Is embedding retrieval justified next?
**Not yet as the next mandatory step.** Deterministic gaps that remain (FE packing under API-heavy seeds; residual API misses vs seeded) are still addressable with packing / operation-neighborhood expansion. Revisit embeddings after those close more of the seeded gap without FE regressions.

## Stop point
Stop for architect review. No commits, pushes, or production MCP default changes.
