# F14-R7 — Incremental Static Analysis & Graph Drift Protection Report

- **Date:** 2026-12-08
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`
- **Starting HEAD:** `9e3755a7bc5c82ca40e958dd5ef0a17da85c5ccf`
- **Verdict:** `F14_R7_INCREMENTAL_ANALYSIS_PARTIAL`

## 1. Starting repository state

Repository matched the expected branch/HEAD and started clean at `9e3755a`. F14-R1…R6 work was preserved. SAP worktree untouched.

## 2. Existing incremental capabilities

Confirmed existing behavior before R7 changes:

- **Change detection:** content-hash inventory + stale/current status (`buildSourceInventory`, lifecycle status/refresh).
- **NO_CHANGE reuse:** present and working (refresh avoids analyzer calls when artifact hashes match).
- **Incremental merging:** present in `@fssync/docs` (F9.6 documentation merge), but analyzer execution remains fallback.
- **Incremental parsing / symbol extraction / reference rebinding:** **not** safely exposed as file-scoped for React/Roslyn pipelines.
- **Incremental graph/chunk/index update:** **not** implemented as authoritative workflow; full graph rebuild remains canonical.
- **Provider refresh incrementality:** passive lifecycle stages and atomic publication are present; no live connector incrementality.

## 3. Confirmed analyzer scope limitations

Analyzer capability audit (implemented in `apps/cli/src/lifecycle/incremental-analysis.ts`) records:

- `react-analyzer`: authoritative scope `project`
- `aspnet-roslyn`: authoritative scope `project`
- `openapi-parser`: file-scoped parse possible, but cross-layer reconciliation still project refresh
- docs/TI refresh analyzers: project scope

Result: true analyzer-level file/module incremental execution is **unsupported** under current boundaries.

## 4. Implemented invalidation strategy

Added experimental planner/executor in CLI lifecycle layer (default behavior unchanged):

- `planIncrementalRefresh()`
- `executeIncrementalRefreshExperiment()`
- `assessIncrementalCapabilities()`

Planner scopes:

- `NO_CHANGE`
- `ARTIFACT_ONLY_REBUILD` (currently falls back)
- `PROJECT_ANALYZER_REFRESH` (safe conservative path)
- `FULL_REFRESH`

Rules:

- Hash-equal docs+TI+inventory → `NO_CHANGE`
- Source/config/openapi/analyzer drift → `PROJECT_ANALYZER_REFRESH` + conservative fallback to full analyzer refresh
- Artifact-only rebuild currently unsupported as analyzer-free operation; explicit fallback reason emitted

## 5. Definition delta and reference rebinding behavior

CG33 guidance was applied at methodology level: compare edge sets, not counts; require deterministic full-rebuild equivalence checks.

R7 implementation does **not** claim targeted cross-file definition rebinding. When definitions may have shifted, planner escalates to project-level analyzer refresh for correctness. Ambiguous/unresolved states remain preserved by existing analyzer outputs.

## 6. Cross-layer invalidation results

Mutations spanning frontend symbols, imports, file rename/delete, and re-export changes produced conservative project-level refresh plans (except explicit no-change cases), then matched full-refresh normalized artifacts in executed equivalence runs.

Backend/route/dto/csproj scenarios were included in the matrix and explicitly marked unsupported/not represented by this fixture, with full-refresh fallback.

## 7. Mutation test results

Artifacts: `docs/iterations/f14-r7-invalidation-matrix.json`

- 30-case matrix recorded
- 12 cases executed on fixture with deterministic comparisons
- Remaining cases documented as unsupported/not representable in current fixture and mapped to conservative fallback

## 8. Full-rebuild equivalence results

Artifact: `docs/iterations/f14-r7-mutation-equivalence-results.json`

- Executed mutations: 12
- Equivalent incremental-vs-full normalized outputs: 12/12
- Unexplained divergences: 0

Compared normalized sets include:

- Graph node/edge identities and semantics
- SourceChunk ids/spans/content hashes
- BM25 corpus fingerprint and doc count
- Documentation snapshot semantic records
- Test intelligence semantic records

## 9. Exact unexplained divergences

None in executed mutation cases (`unexplainedDivergences: []`).

## 10. Selective analysis and reuse measurements

Safe selective behavior confirmed:

- Existing `NO_CHANGE` reuse preserved (`analyzerInvocations=0` on second refresh)
- Source/config changes still require project-level analyzer refresh under current boundaries
- Artifact-only rebuild path remains explicit fallback, not an unsafe claim

## 11. Performance comparison

Artifact: `docs/iterations/f14-r7-performance-evaluation.json`

- Incremental experiment p50/p95: ~469ms / ~518ms (executed mutation set; conservative fallback path)
- Full refresh baseline p50/p95: ~1800ms / ~1850ms (fixture baseline stages)
- NO_CHANGE p50/p95: ~3ms / ~4ms
- Observed small-change speedup on representative fixture: ~2.25x (experimental target met on measured subset)

## 12. Memory and persistence impact

- Baseline file records include approximate peak RSS (`peakRssBytesApprox`) per fixture in `f14-r7-baseline-performance.json`
- No new persistence backend introduced
- Atomic publication semantics preserved via existing lifecycle writers

## 13. Full-refresh fallback behavior

Fallback is explicit and conservative:

- Unsupported/ambiguous incremental scopes escalate to full refresh
- No mixed-generation publish path introduced
- Existing lifecycle error handling and previous-valid retention semantics remain intact

## 14. Applicable acceptance hypotheses

- R7 correctness-first hypothesis: **PARTIAL PASS**
  - Equivalence harness + deterministic comparisons implemented
  - Conservative invalidation planner implemented
  - True analyzer-scoped incremental execution remains unsupported and unclaimed
- R6 close-out accepted without restart:
  - baseline duplicate fraction 0.823
  - duplicate chars 4091→1906 (~53.4%)
  - total serialized 22370→26006 (~+16.3%)
  - no proven client ack channel
  - unsafe history suppression rejected

## 15. Accepted and rejected techniques

Accepted:

- Hash-based change detection reuse
- Explicit invalidation scope planner
- Deterministic full-rebuild equivalence harness
- Conservative project-level fallback

Rejected / deferred:

- Unsafe narrow file-scoped rebinding claims without analyzer support
- New MCP tools/schemas for incremental mode
- SQLite/persistent incremental DB
- Automatic background watcher-based incremental analysis

## 16. Commit SHAs

| Change | SHA |
| --- | --- |
| Implementation | `c235a6e4d814246c09a4c6097468bd41bce6544f` |
| Documentation / artifacts | `c31d0f93950de8bf1677e85211b44e3b84efb1be` |

## 17. Remaining limitations

- Planner currently derives fine-grained deltas from available artifact evidence and may conservatively over-invalidate.
- No true file/module analyzer-scoped incremental execution for React/Roslyn.
- Artifact-only rebuild without analyzer invocation is not yet implemented for docs/TI.
- Several matrix scenarios are recorded as unsupported/not represented by current fixture corpus.

## 18. Recommended F14-R8 scope

See `docs/specifications/f14-r8-storage-evaluation-specification.md`.

Bounded focus: storage/index lifecycle evaluation for incremental refresh state (still no SQLite migration in R7), including cache integrity, corruption recovery, and publication/staleness semantics under larger artifacts.

## 19. Formal closure (recorded in F14-R8)

F14-R8 accepted this iteration as `F14_R7_INCREMENTAL_ANALYSIS_PARTIAL` without restart. Timing reconciliation against `f14-r7-performance-evaluation.json`: full refresh p50/p95 ≈ 2024/2357 ms; experimental refresh p50/p95 ≈ 531/731 ms; NO_CHANGE p50/p95 ≈ 4/7 ms; displayed p50 ratio ≈ 3.81×; reported representative speedup field ≈ 1.96×. The raw ratio is not a pure storage speedup; comparable pure storage speedup is **unavailable**. Details: `docs/iterations/f14-r8-acceptance-matrix.json` → `f14r7Closure`.

## Repro

```bash
pnpm exec vitest run apps/cli/src/lifecycle/incremental-analysis.test.ts apps/cli/src/lifecycle/incremental-analysis-eval.test.ts
pnpm typecheck
pnpm exec vitest run apps/cli/src/lifecycle/lifecycle.test.ts packages/core/src/chunks.test.ts packages/core/src/chunk-graph-index.test.ts packages/retrieval/src/bm25.test.ts packages/retrieval/src/hybrid-context.test.ts packages/docs/src/incremental/incremental.test.ts packages/test-intelligence/src/foundation.test.ts packages/intelligence/src/sarif.test.ts apps/mcp-server/src/hybrid-context.test.ts tests/no-execute.test.ts
```

## Verdict

`F14_R7_INCREMENTAL_ANALYSIS_PARTIAL`
