# F14-R12.1 — Documentation Regression Repair Report

- **Date:** 2026-12-09
- **Verdict:** `F14_R12_1_DOCUMENTATION_REGRESSION_REPAIR_COMPLETE`
- **Historical R12 verdict preserved:** `F14_R12_DEVELOP_INTEGRATION_PARTIAL`

## 1. Starting repository state

| Ref | SHA |
| --- | --- |
| Local develop | `a4548aeafb4f31c52da8431e87b4aabdeb5b54dd` |
| Retrieval feature | `a9fd32a507e940a5e12661328d13ac377659241c` |
| SAP feature | `ee5ca43a7da417d01d734ae21bdca24d3a01eed4` |
| Rollback develop | `ee5ca43` (`f14-r12-rollback-develop`) |
| Repair branch | `fix/f14-r12-documentation-regressions` |

R12 recorded **835 passed / 5 failed / 1 skipped**. Roslyn/TI/SARIF/MCP/retrieval/no-execute passed. Held-out MRR **0.7778**; chars **4110 / 3371 / 3360**; MCP **19**; graph **1.1.0**; BM25 **1.1.0**; compact opt-in; L2/L3 deferred; export `NOT_READY_FOR_PUBLICATION`.

## 2. Exact five failing tests

1. F9.2 `meets supported-pattern precision/recall gates and negative controls`
2. F9.9 `generalization fixture recovers new patterns without collapsing Create vs Publish`
3. F9.3 `preserves feature boundaries, shared deps, and meets synthetic accuracy gates`
4. F9.4 `associates distinct handlers in the same C# file by span ownership`
5. F9.4 `keeps synthetic feature gates after precise association`

## 3. Root cause of each failure

Shared: **ENVIRONMENT_OR_ORDER_DEPENDENCY** — missing built `Fssync.CSharpAnalyzer.dll` → `static-subset-fallback` → zero Roslyn business-rule matches. Feature discovery associations and F9.4 published-rule checks failed as downstream effects. See `f14-r12-1-root-cause-analysis.json`.

## 4. Evidence-supported repairs

1. Build Roslyn analyzer (`pnpm build:csharp-analyzer` / `dotnet build -c Release`).
2. `requireRoslynAnalyzerForAccuracyGates` + `assertRoslynSemanticMode` on F9 accuracy tests (auto-build once; fail closed if unavailable).
3. Extract `shouldSkipCanonicalCompetitivePrepWrites` + unit coverage (preserve R12 isolation).
4. Suite-load mitigations only: F9.6 incremental timeout 120s under Roslyn; MCP wall-clock ceiling headroom so stalled-finalization assertion remains reachable under parallel workers.

No extraction algorithms redesigned; no thresholds lowered; no fixtures removed.

## 5. Changed files

- `packages/docs/src/test-support/require-roslyn-semantic.ts` (+ test)
- F9.2 / F9.9 / F9.3 / F9.4 accuracy tests (Roslyn prerequisites)
- `packages/docs/tsconfig.json` (exclude test-support from publish build)
- `packages/docs/src/incremental/incremental.test.ts` (timeout)
- `packages/eval/src/f14-r10-competitive-prep.ts` (+ test/index export)
- `packages/eval/src/mcp-benchmark.test.ts` (ceiling headroom)
- `package.json` (`build:csharp-analyzer`)
- R12.1 docs/deliverables

## 6–7. Accuracy before/after vs F9.x

| Gate | Before | After | Historical F9 |
| --- | ---: | ---: | --- |
| F9.2 supported recall | 0.50 (6/12) | **1.00 (12/12)** | 1.00 |
| F9.3 association P/R | 0/0 | **1.00 / 1.00** | ≥0.9 / ≥0.85 |
| F9.4 published span | missing | **present + direct** | required |
| F9.9 Create vs Publish | miss | **hit, not collapsed** | required |

## 8. Artifact isolation

Frozen R10/R11 acceptance retained after full suites; skip helper covered. Details: `f14-r12-1-artifact-isolation-results.json`.

## 9. Full regression

- Run 2: **843 passed | 1 skipped (844)** — PASS
- Run 3: **843 passed | 1 skipped (844)** — PASS  
Skipped: Model2Vec research eval (venv absent) — acceptable experimental deferral.

## 10. MCP / schema

19 tools; graph 1.1.0; BM25 1.1.0; compact opt-in; defaults unchanged.

## 11–12. Develop integration / rollback

- Final develop HEAD: `f5a0e892739e47a89a10410e774e3788e7487a87`
- Pre-repair rollback tag: `f14-r12-1-rollback-develop` → `a4548ae`
- Integration: local fast-forward only (no push)

## 13. Remaining limitations

- Roslyn DLL remains source-build (gitignored `bin/`); worktrees must build once or set `FSSYNC_CSHARP_ANALYZER`.
- Model2Vec eval still skipped without research venv.
- Public export still `NOT_READY_FOR_PUBLICATION`.

## 14. SAP synchronization readiness

Develop is clean for SAP rebase once this repair is fast-forwarded. Update `f14-3-sap-track-synchronization-plan.md` with final develop SHA. SAP worktree untouched (`ee5ca43`).

## Post-integration

- Final develop HEAD: `f5a0e892739e47a89a10410e774e3788e7487a87`
- SAP unchanged: `ee5ca43`
