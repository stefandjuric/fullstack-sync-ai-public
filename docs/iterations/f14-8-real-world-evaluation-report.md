# F14.8 — Real-world evaluation report

- **Date (UTC):** 2026-12-10
- **Branch:** `feature/f14-real-world-evaluation`
- **Base public develop:** `cabd5ac4dcd413a6775e70504065bcf00e4c04ca`
- **Verdict:** `F14_8_REAL_WORLD_EVALUATION_COMPLETE`
- **Tiers executed:** L0 + L1 only (L2/L3 deferred; no paid inference)

## Summary

Authentic SAP CAP compiler CSN/EDMX from public-safe samples were imported through existing passive APIs, correlated, refreshed incrementally, and exposed through MCP `includeIntelligence`. One P1 budget defect was repaired. Release readiness remains preparation-blocked on CLI/npm packaging decisions, not on authentic L0/L1 correctness.

## F14.7 regression closure

Measured complete suite before evaluation: **965 passed, 0 failed, 1 skipped** (109 files). See `docs/iterations/f14-7-regression-closure-report.md`.

## Corpus

| Sample | Role | Pin | License | In-repo |
| --- | --- | --- | --- | --- |
| capire/bookshop | A — official public | `1807533b3c40f16e92e7b1e26b37e94d346188a8` | Apache-2.0 (README) | checkout only under `.local/` |
| `@fssync/eval-cap-procurement` | B — independently authored | fixtures path | Apache-2.0 | yes |

Compilers: cds **9.9.4** (compiler 6.9.6) and **10.2.2** (compiler 7.2.1). Observed EDMX **V4.0** (not V4.01). Artifact generation is evaluation-only.

Frozen tasks: **32** (`packages/eval/fixtures/f14-8/ground-truth/tasks.json`).

## Accuracy (measured)

- CSN: expected entities/services/projections/operations found for bookshop + procurement; aspects unsupported by design; inferred CSN has no `$location`.
- OData: namespaces/entity sets/actions imported; `runtimeProven: false` preserved.
- Correlation: expected exact service-qualified pairs satisfied per EDMX; **0** adversarial false exact short-name hits.
- Limitation: singular OData snapshot → sequential multi-service correlation.

## Context / MCP

- Arms A/B/C compared at budgets 4k/12k/80k.
- P1 fix: omit intelligence section when it cannot fit budget.
- MCP: **19** tools; stdio verified; `includeIntelligence` opt-in verified.
- Cursor IDE client: **not** verified (guide prepared).

## Incremental refresh

Fingerprint reuse on NO_CHANGE path; CSN mutation triggers reimport; mutated entity present in full rebuild. No pair-level correlation incrementality claim.

## Performance (importer only)

Bookshop CSN import p50 ≈ **4.7 ms**; OData ≈ **8 ms**; correlation sub-second on authentic sizes. Historical ~9s 10k-record workload **not** reproduced on this corpus (bounded follow-up noted).

## Deliverables

All `docs/iterations/f14-8-*.json|md` plus `docs/integrations/f14-8-authentic-evaluation.md` and Cursor guide.

## Final regression (executed)

**973 passed, 0 failed, 1 skipped** across 110 test files (`pnpm test` after Roslyn/build/typecheck).

## Recommended F15 scope (not implemented)

1. Multi-artifact OData snapshot / correlation inputs for multi-service CAP apps.
2. Optional CLI import/refresh for intelligence providers (still passive).
3. Source-location enrichment when compiler emits locations / gensrc flavor.
4. Controlled Cursor client verification checklist execution by owner.
5. Release preparation after packaging/publication gates.
