# F14-R12 — Develop Integration Report

- **Date:** 2026-12-09
- **Verdict:** `F14_R12_DEVELOP_INTEGRATION_PARTIAL`
- **Accepted prior:** `F14_R11_CONSOLIDATION_COMPLETE`

## 1. Starting states

| Ref | SHA |
| --- | --- |
| Local `develop` (checkpoint) | `ee5ca43a7da417d01d734ae21bdca24d3a01eed4` |
| `feature/f14-retrieval-optimization` | `a9fd32a507e940a5e12661328d13ac377659241c` |
| Divergence | 40+ commits ahead of develop (linear research stack) |
| `feature/f14-sap-csn` | `ee5ca43` (unchanged throughout) |
| Rollback tags | `f14-r12-rollback-develop`, `f14-r12-rollback-feature` |
| Integration worktree | `/home/devuser/Desktop/fssync-worktrees/f14-r12-integration` @ `integration/f14-r12-verify` |

Main worktree uncommitted user files on `checkpoint/private-alpha-f14-2` were preserved (not touched).

## 2. R11 closure (recorded)

- BM25 freshness correction: **READY_FOR_INTEGRATION**
- Compact context: **OPT_IN_ONLY** (`representation: 'compact'`)
- Production defaults preserved; graph **1.1.0**; BM25 **1.1.0**; MCP **19** tools
- Compact attribution preserved: **4110** → **3371** (compact-only) / **3360** (Arm D); adaptive ≈ **11** chars; fixture MRR unchanged
- No actual LLM token savings claimed
- L2 **BLOCKED** (0 runs, $0); L3 deferred/unauthorized
- TypeScript compact-mcp build regression fixed in R11 (`05507c1`)

## 3. Integrated slices and source commits

See `docs/iterations/f14-r12-integration-slices.json`.

Strategy: verify the full linear feature tip as stacked slices **A→E** without rewriting research history; fast-forward local develop from the verified candidate.

| Slice | Classification | Key commits |
| --- | --- | --- |
| A BM25 freshness | READY_FOR_INTEGRATION | `77cc417` |
| B Compact / hybrid MCP opt-in | OPT_IN_ONLY | `155b4c2`, `b2e971f`, `0354e7c`, `05507c1` |
| C Experimental libraries | KEEP_EXPERIMENTAL | ranking/Model2Vec/structural/session/incremental/storage-eval feats |
| D Eval harnesses + docs | RESEARCH_EVIDENCE | R10–R11 eval/docs commits |
| E Storage-eval research | KEEP_EXPERIMENTAL | R8 harness + ADR docs |

### R12 hygiene (on integration branch)

1. `f14-r10-competitive-run.test.ts` — accept R11/R12 tip verdicts with recorded `deterministicVerdict`
2. `f14-r10-competitive-prep.test.ts` — skip canonical writes when R11/R12 acceptance is frozen (prevents clobbering R10.2 artifacts)

## 4. Excluded / deferred

- L2/L3 live inference and target execution
- Adaptive ranking, embeddings, structural packing, session dedup, progressive disclosure as defaults
- SQLite production; reduced MCP inventories; file-scoped incremental claims
- SAP CSN implementation / SAP branch sync (plan only)
- Remote push; `main` merge; npm publish

## 5. Regression results

Official `pnpm test` on candidate: **5 failed | 835 passed | 1 skipped** (100 files: 4 failed / 96 passed).

All 5 failures are **pre-existing on develop** `ee5ca43` (docs F9.2/F9.3/F9.4/F9.9). `@fssync/docs` source is unchanged by the retrieval branch.

F14-critical paths PASS: build, typecheck, retrieval/BM25, context, MCP, no-execute, core/graph/openapi/react-analyzer, CLI/fixtures, Test Intelligence, SARIF intelligence, Roslyn bridge tests.

Details: `docs/iterations/f14-r12-regression-results.json`.

## 6. Roslyn verification

`packages/core` Roslyn bridge/adapter tests included in the core/CLI/fixtures batch: **PASS** (31 files / 246 tests in that batch). Dotnet SDK 8.0.407 present.

## 7. Documentation Intelligence verification

Suite **executed**. Accuracy gates **FAIL** identically on develop baseline (association/span ownership). Tracked as inherited limitation — not introduced by F14 retrieval integration.

## 8. Test Intelligence verification

TI + test-execution tests in the docs/TI/intelligence batch: **PASS** aside from docs-only failures.

## 9. Frozen held-out A/B/C

Identical held-out task objects (every 5th of ≤30 fixture tasks, max 15 → **3** tasks) measured on develop vs candidate:

| Arm | Chars | MRR | BM25 |
| --- | ---: | ---: | --- |
| A develop full | 4110 | 0.7778 | 1.0.0 |
| B candidate full | 4110 | 0.7778 | 1.1.0 |
| C candidate compact | 3371 | 0.7778 | 1.1.0 |
| Arm D compact+adaptive | 3360 | 0.7778 | 1.1.0 |

Attribution: compact −739 chars; adaptive beyond compact ≈ 11 chars. Matches historical R11 reference (not retuned). See `f14-r12-heldout-evaluation.json`.

## 10. MCP and schema compatibility

19 tools identical to develop; production defaults preserved; graph 1.1.0; BM25 1.1.0 on candidate. See `f14-r12-mcp-compatibility-results.json`.

## 11. Production default verification

- Default `get_task_context` mode remains production (non-hybrid)
- Compact remains opt-in via `experimental-hybrid` / `experimental-hybrid-combined`
- Controlled execution disabled; no background analysis; no mandatory research deps

## 12. Release boundary audit

`pnpm release:export:plan` → `NOT_READY_FOR_PUBLICATION` (expected). `pnpm pack:preview` → 452 files, 0 forbiddenMatches, Apache-2.0, private. See `f14-r12-release-boundary-audit.md`.

## 13. Final develop HEAD

`5dd0f0922130475550e45a804105d5b71bc3d3a6` fast-forward from `ee5ca43`, plus post-integration documentation commits on `develop` (live tip: `git rev-parse develop`).

## 14. Rollback references

See `docs/iterations/f14-r12-rollback-plan.md`.

## 15. Remaining blockers / limitations

1. Docs F9.x synthetic accuracy gates fail on develop and candidate (separate remediation).
2. Public publication still `NOT_READY_FOR_PUBLICATION`.
3. L2/L3 still blocked/deferred.
4. Experimental modules present in tree but must stay non-default.

## 16. SAP track synchronization recommendation

Follow `docs/specifications/f14-3-sap-track-synchronization-plan.md`: rebase `feature/f14-sap-csn` onto post-R12 develop in a separate worktree before implementing CSN. Do not sync in R12.

## Post-integration verification

- Fast-forward candidate HEAD: `5dd0f0922130475550e45a804105d5b71bc3d3a6`
- Live develop tip after docs closure: run `git rev-parse develop` (includes post-integration documentation commits)
- Working tree clean after FF: yes
- Smoke: `pnpm build` PASS; `pnpm typecheck` PASS; MCP server + BM25 + no-execute **52/52** PASS
- Compact opt-in + production defaults: preserved (MCP 19; BM25 1.1.0; graph 1.1.0)
- SAP worktree unchanged: `feature/f14-sap-csn` @ `ee5ca43`
- Feature branch preserved: `feature/f14-retrieval-optimization` @ `a9fd32a`
- Public repo / npm: unchanged (no push, no publish)
