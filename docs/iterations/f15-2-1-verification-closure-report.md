# F15.2.1 — Verification closure report

## Verdict

**F15_2_1_VERIFICATION_COMPLETE** (Cursor IDE manual still PENDING as documented — does not block verification closure of installed CLI/MCP gates)

Technical package readiness: **TECHNICALLY_READY_FOR_RELEASE_PREPARATION**

Final publication eligibility: **NOT_READY_FOR_PUBLICATION** (`pnpm release:export:plan` / pack-preview)

### Provisioned regression (measured)

**997 passed / 0 failed / 1 skipped** across **115** files (Model2Vec research still optional). Roslyn source-build + typecheck + pack-preview + isolated install workflows: PASS.

## Starting HEAD

Public `develop`: `6c0b2179b5d3418800ac4516e563088d16bcfbbe`  
Branch: `feature/f15-intelligence-release-verification`  
Worktree: `/home/stefan/Desktop/fssync-worktrees/f15-intelligence-release-verification`

## Confirmed defect repaired

Partial multi-artifact OData import returned exit `0` when some paths failed. CLI now returns `1` whenever `failedPaths.length > 0` while retaining previous-valid current entries. Covered by `apps/cli/src/intelligence/f15-2-1-exit-codes.test.ts`.

## Known limitation (documented, not silently passed)

After selective OData refresh, correlation snapshot freshness may remain `stale` when provider `sourceSnapshotContentHash` values diverge across artifacts/providers. CSN/OData evidence still loads as `current`. Quickstart recommends explicit `correlate` and, if needed, full/`--force` refresh before treating correlation as current.

## Deliverables

- `docs/iterations/f15-2-1-*.json|md` (this closure set)
- `docs/integrations/intelligence-cli-quickstart.md`
- `docs/integrations/cursor-intelligence-validation.md`
- `packages/eval/scripts/f15-2-1-installed-verification.mjs`
- CLI/MCP regression tests listed above

## Invariants preserved

MCP 19 · graph 1.1.0 · BM25 1.1.0 · OData inventory 1.1.0 · OData snapshot 1.0.0 · `includeIntelligence` default off · no production cds/$metadata · controlled execution disabled
