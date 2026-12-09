# F14-R12 — Develop Integration Specification (Prepared in R11)

- **Status:** Specification only — **do not merge or push in R11**
- **Date:** 2026-12-09
- **Feature tip base:** `e05ccb7` + R11 consolidation commits
- **Develop baseline:** `ee5ca43` (feature is **40 commits ahead**, 0 behind)

## Purpose

Integrate evidence-supported F14 retrieval optimizations into `develop` without shipping research infrastructure, flipping MCP inventory, or claiming unproven token savings.

## In scope

1. **Already-integrated correctness:** BM25 freshness 1.1.0 (verify present on develop after merge).
2. **Documentation & ADRs:** R8/R9/R10/R11 consolidation, promotion matrix, experimental configuration matrix.
3. **Opt-in surfaces (no production default flip):**
   - Keep `experimental-hybrid` / `experimental-hybrid-combined` as documented compact opt-in MCP modes.
   - Document that `representation: 'compact'` is the measured driver of ~18% fixture char reduction.
4. **Hygiene fixes** required for green build/typecheck (e.g. compact-mcp TS narrowing).
5. **Eval harness** modules under `@fssync/eval` that do not affect runtime defaults.
6. **Regression gates:** build, typecheck, fixtures, no-execute, MCP 19-tool discovery, BM25 freshness, held-out compact attribution smoke.

## Out of scope for R12

- L2/L3 live-agent execution (resume separately when credentials exist)
- Production SQLite
- Reducing MCP tool count below 19
- Enabling Model2Vec as mandatory dependency
- Session dedup as a real-client feature claim
- File-scoped incremental analyzer claims
- Promoting compact JSON persistence / lazy loading without per-artifact validation PRs
- Shipping `.local/competitive-benchmark` or competitor installs
- Adaptive ranking as production default

## Suggested integration slices (independent commits)

| Slice | Contents | Risk |
| --- | --- | --- |
| A | Retrieval correctness (BM25 1.1.0 + tests) | Low |
| B | Hybrid compact / packing experimental paths + MCP mode docs | Medium (contract clarity) |
| C | Library experimental modules (adaptive ranking, reservation, structural, session-dedup, compact-mcp, model2vec provider) behind exports | Medium |
| D | `@fssync/eval` F14 harnesses + iteration docs | Low for runtime |
| E | Storage-eval research helpers (keep clearly research-tagged) | Low if not wired to CLI defaults |

Prefer stacked PRs A→B→C→D→E rather than one monolithic merge.

## Expected conflicts

- `packages/retrieval/src/index.ts` export surface growth
- `apps/mcp-server/src/server.ts` / `hybrid-context.ts` mode documentation strings
- `packages/eval/src/index.ts` exports
- Lockfile only if dependencies changed (R11 scan: no competitor deps)

## Private-data / release checks before merge

- Confirm release-export allowlist excludes `.local/`, competitor trees, HF caches
- Confirm no credentials in history of feature branch tip
- Confirm AGPL competitor sources not vendored into `packages/`

## Rollback strategy

1. Revert feature merge commit(s) on develop.
2. For opt-in MCP modes: clients remain on `mode=production` — no forced migration.
3. BM25 1.1.0 revert only if freshness regressions appear (unlikely; covered by unit tests).

## Definition of done for R12

- develop CI green with invariants: graph 1.1.0, BM25 1.1.0, 19 MCP tools
- Promotion matrix classifications respected (no REJECTED items enabled)
- R11 regression checklist re-run on the integration branch
- No public npm publish as part of R12 unless separately authorized
