# F14-R11 — Optimization Consolidation Report

## Verdict

**`F14_R11_CONSOLIDATION_COMPLETE`**

## 1. Starting repository state

- Worktree: `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- Branch: `feature/f14-retrieval-optimization`
- Starting HEAD: `e05ccb7`
- Local `develop`: `ee5ca43` — feature **40 commits ahead**, 0 behind
- SAP worktree untouched; no pushes/merges

## 2. Deferred L2/L3 status

Recorded (not re-run, not treated as negative results):

| Item | Value |
| --- | --- |
| Verdict | `F14_R10_LIVE_AGENT_PILOT_BLOCKED` |
| Inference requests | 0 |
| Completed agent runs | 0 |
| API expenditure | $0.00 |
| Frozen tasks / expected answers | Preserved |
| Harness | Resumable later |
| L3 | Still unauthorized |

## 3. Complete optimization inventory

See `f14-r11-optimization-inventory.json`.

## 4. Accepted integration candidates

| Candidate | Class |
| --- | --- |
| BM25 freshness correction (1.1.0) | **READY_FOR_INTEGRATION** (already on branch) |
| Compact context representation | **OPT_IN_ONLY** (experimental MCP modes; do not flip production default) |

Exact 18.2% measurement attribution:

- Full + rank-first: **4110** chars
- Compact + rank-first: **3371** chars (~primary savings)
- Compact + adaptive-combined (Arm D): **3360** chars
- Full + adaptive-combined: **4099** chars (~neutral alone)
- Fixture seed MRR unchanged

## 5. Experimental and rejected techniques

**KEEP_EXPERIMENTAL:** adaptive ranking, context reservation, text packets, Model2Vec, structural packing, progressive disclosure.

**OPT_IN_ONLY (library):** optimized references (not production MCP).

**REQUIRES_FOLLOW_UP:** compact JSON persistence wiring, selective/lazy loading integration, session dedup (real client ack), incremental file-scoped analysis, MCP inventory reduction, targeted semantic rebinding.

**REJECTED:** production SQLite, unsafe history-only suppression, second authoritative graph, combine-all-without-benefit, character-count-as-token-savings.

## 6. Implementation changes in R11

- Spec/docs/inventory/matrix/regression/R12 plan deliverables
- Hygiene: fix `packages/retrieval/src/compact-mcp.ts` TS2367 unreachable comparison (build blocker)
- Test: accept L2-blocked tip verdict in F14-R10.2 run harness assertion
- **No** production MCP schema/default flips; **no** new algorithms

## 7. Compatibility verification

- Graph schema **1.1.0** preserved
- BM25 **1.1.0** preserved
- Production MCP **19 tools** preserved (MCP eval PASS)
- Compact remains behind experimental modes / library APIs

## 8. Regression results

See `f14-r11-regression-results.json`.

PASS: build, typecheck, retrieval units (63), MCP 19-tool, no-execute, graph units, BM25 freshness, held-out compact attribution re-eval.

NOT_RUN (deferred to R12 CI): full ASP.NET/Roslyn suite, full docs/TI/SARIF batteries.

## 9. Held-out deterministic results

Re-eval artifact: `.local/competitive-benchmark/results/r11-heldout-reeval.json` (gitignored bulk). Confirms compact attribution and `bm25FreshStale=false`. Not retuned against public held-out labels.

## 10. Release boundary audit

See `f14-r11-release-boundary-audit.md`. Research installs stay under `.local/`; no AGPL incorporation; no research deps in package manifests.

## 11. Integration risks

- Large feature delta (40 commits) — slice per R12 spec
- Export surface growth in `@fssync/retrieval` / `@fssync/eval`
- Risk of over-claiming token savings if docs are misread

## 12. Rollback strategy

Clients remain on production `get_task_context` mode. Merge reverts are safe for opt-in paths. BM25 covered by unit tests.

## 13. Local commit SHAs

Tip `f40ae1f`:

```
f40ae1f docs: consolidate F14-R11 optimization promotion and R12 integration plan
05507c1 fix(retrieval): clear compact-mcp TS narrowing for production builds
```

## 14. Exact recommended F14-R12 scope

Follow `docs/specifications/f14-r12-develop-integration-specification.md`: stacked slices A–E; no L2/L3; no SQLite; no MCP inventory cut; compact stays opt-in; BM25 freshness lands as correctness; document promotion matrix.

## Specification conflict resolution

1. Promotion proposals vs ablations: **compact**, not adaptive-combined, carries the 18.2% char evidence.
2. L2 missing metrics: **deferred**, not scored as competitor losses.
3. Compact JSON / lazy loading: remain **REQUIRES_FOLLOW_UP** despite R10 “PROMOTE_CANDIDATE” wording — R8 ADR requires independent integration validation.
