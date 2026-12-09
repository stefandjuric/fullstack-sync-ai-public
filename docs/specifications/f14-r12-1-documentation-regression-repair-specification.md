# F14-R12.1 — Documentation Regression Repair Specification

- **Status:** Implemented on `fix/f14-r12-documentation-regressions`
- **Date:** 2026-12-09
- **Accepts historical verdict:** `F14_R12_DEVELOP_INTEGRATION_PARTIAL` (not rewritten)
- **Develop baseline:** `a4548ae`

## Purpose

Resolve the five inherited Documentation Intelligence accuracy failures that blocked a clean develop baseline after F14-R12, without undoing retrieval integration or weakening F9.x gates.

## In scope

1. Reproduce and classify the five failing F9.2 / F9.3 / F9.4 / F9.9 tests.
2. Restore Roslyn-semantic observations required by frozen F9 expectations.
3. Fail closed when accuracy gates run under static-subset fallback.
4. Preserve R12 eval harness isolation; add focused regression coverage.
5. Full workspace regression (repeated) and local develop fast-forward when green.

## Out of scope

- Retrieval re-optimization, SAP CSN, MCP default changes, L2/L3, publish/push.

## Root-cause summary

All five failures shared one cause: `csharpAnalyzer: 'auto'` fell back to `static-subset-fallback` because `tools/csharp-analyzer` was not built in the worktree. Frontend expectations still passed; six backend Roslyn expectations were false negatives. Classification: **ENVIRONMENT_OR_ORDER_DEPENDENCY** (missing built analyzer), with test hygiene gap (accuracy gates did not assert `roslyn-semantic`).

## Required product/test contract

- F9 synthetic accuracy gates require `backendAnalysisMode === 'roslyn-semantic'`.
- Missing analyzer must fail with an actionable build/`FSSYNC_CSHARP_ANALYZER` message — not silent recall collapse.
- Frozen R10/R11/R12 acceptance artifacts must not be overwritten by competitive prep.

## Exit language

- `F14_R12_1_DOCUMENTATION_REGRESSION_REPAIR_COMPLETE`
- `F14_R12_1_DOCUMENTATION_REGRESSION_REPAIR_PARTIAL`
- `F14_R12_1_DOCUMENTATION_REGRESSION_REPAIR_BLOCKED`
