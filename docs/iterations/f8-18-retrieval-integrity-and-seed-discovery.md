# F8.18 — Retrieval Integrity and Seed Discovery Improvement

- **Date:** 2026-12-04
- **Status:** stopped for architect review (no commit)
- **Machine-readable output:** `docs/iterations/f8-18-retrieval-evaluation.json`
- **Repro script:** `scripts/f8-18-retrieval-eval.mjs`
- **Historical artifacts preserved:** F8.17 / F8.17b JSON and markdown (unchanged)

## Phase A — Evaluation integrity

### BM25 zero-retention anomaly (root cause)

**Confirmed cause: evaluator incompatibility**, not retrieval failure.

F8.17 / F8.17b reported “required-fragment recall” from graph IR `relevantRetrievedCount` over `rankedItems`. Pure BM25 (`createBm25LexicalStrategy`) intentionally returns empty `rankedItems` / `returnedOperationUnits` and only source snippets via `snippetTelemetry`. Therefore metadata recall was **0 at every budget** even when relevant source chunks were present in the payload.

Reproducible evidence from preserved F8.17 JSON:

- BM25 uncapped mean serialized characters ≈ **261,734** (content was retrieved).
- BM25 `microRecall` = **0** and `relevantRetrievedCount` = **0** on all tasks.
- `sourceEvidence` was **absent** because F8.17 tasks had no `evidenceRequirements`.

Ruled out as primary causes:

- Total retrieval failure
- C# indexing defects (payloads included backend paths)
- Graph metadata being required for BM25 source retrieval itself

Contributing reporting gap:

- F8.17b labeled graph-unit retention as required-fragment recall
- Metadata-only evidence and source-fragment evidence were not scored separately

### Task count discrepancy (11 vs 12)

| Claim | Value |
| --- | --- |
| F8.17 manifest / narrative | 12 tasks (3 FE / 3 BE / 6 XL) |
| F8.17 executed JSON / script definitions | **11** tasks (3 FE / 3 BE / **5** XL) |
| F8.18 frozen reuse | **11** (no filler task added) |

### Corrected metrics

`@fssync/eval` now computes `layeredEvidence` when a snapshot is supplied:

| Metric | What counts |
| --- | --- |
| `symbolDiscovery` | Graph/metadata rankedItems hits |
| `graphRelationshipRetention` | Relevant symbols with relationship evidence in the envelope |
| `exactSourceFragmentRetention` | Snippet span overlap **and** symbol name present in snippet code |
| `completeImplementationEvidence` | Union of snippets covers the full symbol span |
| `apiContractRetention` | `returnedOperationUnits` (metadata/contract) |
| `businessRuleEvidence` / `testEvidence` | Behavior / test file units in rankedItems |
| `frontendSourceRetention` / `backendSourceRetention` | Source-fragment splits |
| `metadataOnlySymbolCount` / `sourceOnlySymbolCount` | Explicit separation counters |

A symbol name or graph node is **never** treated as equivalent to its source implementation.

### Corrected BM25 baseline (character budgets)

Source-fragment retention (frozen FE/BE/XL groups):

| Group | Budget | BM25 source fragments | BM25 metadata symbols | BM25 API |
| --- | ---: | ---: | ---: | ---: |
| Frontend | 8k | 2/7 | 0/7 | 0/6 |
| Frontend | 16k | 4/7 | 0/7 | 0/6 |
| Backend | 8k | 2/7 | 0/7 | 0/6 |
| Backend | 16k | 4/7 | 0/7 | 0/6 |
| Cross-layer | 8k | 4/15 | 0/15 | 0/9 |
| Cross-layer | 16k | 8/15 | 0/15 | 0/9 |

BM25 remains a **source-only** baseline: API/contract metadata retention stays 0 by design.

## Phase B — Seed discovery improvement

New deterministic module: `packages/retrieval/src/seed-discovery.ts`.

Supports discovery from NL descriptions, React/C# identifiers (Pascal/camel/snake/kebab), qualified C# names, DTO/entity-like symbol names, API paths/methods, file paths, and test names.

Behavior:

- Explicit seeds remain authoritative when supplied
- Ambiguous duplicate symbols are **not** silently accepted
- Every candidate retains method, lexical matches, graph association, confidence, and include/reject reason
- No benchmark-specific aliases or task-specific ranking rules
- Hybrid seed-free default mode: `explainable-v1`
- Ablation mode retained: `legacy-bm25-association`

## Phase C — Controlled evaluation

Strategies compared on corrected metrics:

- `bm25-lexical` (corrected source scoring)
- `hybrid-seeded` (regression reference)
- `hybrid-seed-free-legacy` (pre-F8.18 discovery)
- `hybrid-seed-free` (F8.18 explainable discovery)

Budgets: 8k / 16k / 32k characters, plus matched o200k token targets (~2k / 4k / 8k).

### Cross-layer comparison (corrected layered metrics)

| Budget | Strategy | Source fragments | Symbol metadata | API contracts |
| ---: | --- | ---: | ---: | ---: |
| 8k | `hybrid-seeded` | 6/15 | 6/15 | 9/9 |
| 8k | `hybrid-seed-free-legacy` | 3/15 | 3/15 | 1/9 |
| 8k | `hybrid-seed-free` (F8.18) | 1/15 | 2/15 | 0/9 |
| 8k | `bm25-lexical` | 4/15 | 0/15 | 0/9 |
| 16k | `hybrid-seeded` | 9/15 | 9/15 | 9/9 |
| 16k | `hybrid-seed-free-legacy` | 5/15 | 6/15 | 1/9 |
| 16k | `hybrid-seed-free` (F8.18) | 7/15 | 8/15 | 2/9 |
| 16k | `bm25-lexical` | 8/15 | 0/15 | 0/9 |
| 32k | `hybrid-seeded` | 10/15 | 10/15 | 9/9 |
| 32k | `hybrid-seed-free-legacy` | 11/15 | 11/15 | 1/9 |
| 32k | `hybrid-seed-free` (F8.18) | 9/15 | 10/15 | 1/9 |
| 32k | `bm25-lexical` | 9/15 | 0/15 | 0/9 |

Matched-token cross-layer source fragments (approx. equal o200k budgets):

| Target o200k | Seeded | Legacy seed-free | F8.18 seed-free |
| ---: | ---: | ---: | ---: |
| ~4k | 7/15 | 5/15 | 4/15 |
| ~8k | 10/15 | 9/15 | 9/15 |

Full numerators/denominators: `docs/iterations/f8-18-retrieval-evaluation.json`.

### Synthetic unseen seed-discovery probes

| Task | Relevant seed hits | Ambiguous accepted |
| --- | ---: | ---: |
| `syn-category-admin` | 2/2 | 0 |
| `syn-feed-get` | 2/2 | 0 |

### Integrity

- Budget violations: **0**
- Integrity violations: **0** (matched-token sweep and character-budget runs)

### Improvement declaration

- **Evaluation integrity:** established. BM25 anomaly explained; corrected metrics show non-zero BM25 source retention with metadata still correctly at 0.
- **Seed-free quality:** **partial / mixed — not a blanket improvement.**
  - Improves vs legacy at **16k chars** (source 7/15 vs 5/15; API 2/9 vs 1/9).
  - Regresses vs legacy at **8k chars** (source 1/15 vs 3/15) and at ~4k matched tokens (4/15 vs 5/15).
  - Synthetic NL probes resolve relevant seeds (2/2) without accepting ambiguous duplicates.
  - Seeded hybrid remains the stronger cross-layer reference (especially API 9/9).
- Explicit-seed behavior remains compatible (`explicitSeedsAuthoritative`).
- **Do not** change production MCP defaults based on this iteration.

## Changed files

- `packages/eval/src/layered-evidence.ts` (+ test)
- `packages/eval/src/metrics.ts`, `types.ts`, `runner.ts`, `index.ts`
- `packages/retrieval/src/seed-discovery.ts` (+ test)
- `packages/retrieval/src/hybrid.ts`, `index.ts`
- `scripts/f8-18-retrieval-eval.mjs`
- `docs/iterations/f8-18-retrieval-integrity-and-seed-discovery.md`
- `docs/iterations/f8-18-retrieval-evaluation.json`
- backlog + progress checkpoint updates

## Tests run

- `pnpm exec vitest run packages/eval/src/layered-evidence.test.ts packages/retrieval/src/seed-discovery.test.ts packages/retrieval/src/hybrid.test.ts packages/eval/src/bm25-strategy.test.ts`
- `pnpm --filter @fssync/retrieval build` / `pnpm --filter @fssync/eval build`
- `node scripts/f8-18-retrieval-eval.mjs`
- Focused lint/typecheck (see checkpoint)

## Limitations

- Complete implementation coverage is strict (full span coverage); partial useful snippets may score as fragment hits but not complete.
- Seed-free API operation retention remains weak versus seeded hybrid.
- Matched-token budgets approximate target o200k sizes from character/token ratios; they are not provider-billed tokens.
- No embedding retrieval; no production MCP default change.

## Recommended next actions

1. Improve seed-free operation anchoring (map accepted API seeds into graph expansion more aggressively without silent ambiguity).
2. Hybrid packing optimization (F8.17b priority A) now that integrity metrics are trustworthy.
3. Keep hybrid experimental/opt-in until seed-free API retention closes more of the seeded gap at 8k/16k.

## Stop point

Stop for architect review. No commits, pushes, or production MCP default changes.
