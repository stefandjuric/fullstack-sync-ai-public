# F11.3 — Unified CLI and Application Intelligence Artifact Lifecycle

- **F11.3 verdict:** COMPLETE
- **Public `v0.1.0-alpha` verdict:** NOT READY (unchanged)
- **Date:** 2026-12-05
- **Branch / HEAD:** `feature/context-budget-optimization` @ `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d`
- **Working tree:** Substantial pre-existing uncommitted F1–F11 work **preserved** (no reset/clean/stash/commit/push)
- **Remote:** PRIVATE (unchanged)

---

## 1. Executive summary

F11.3 delivers a coherent user-facing CLI lifecycle for Application Intelligence artifacts required by the nineteen production MCP tools. Developers can `init` → `doctor` → `refresh` → `status` → `mcp` without calling internal `@fssync/docs` / `@fssync/test-intelligence` package APIs. Existing `scan` / `explain` / `impact` remain compatible. Controlled execution stays **DISABLED_FOR_PUBLIC_ALPHA**. Public release readiness remains **NOT READY**.

## 2. Repository identity

| Field | Value |
| --- | --- |
| Toplevel | `fullstack-sync-ai` |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e` (matches prior F11.1/F11.2 handover) |
| Visibility | PRIVATE |
| Material discrepancies at start | Roadmap listed F11.3 Not started (expected); CLI HELP still said 7 MCP tools (updated); no status/refresh commands (blocker resolved) |

## 3. Recovered CLI architecture

Before F11.3, `apps/cli` implemented: `init`, `doctor`, `scan`, `explain`, `impact`, `mcp`. Dependencies were `@fssync/core` + `@fssync/reporter` only. Docs/TI artifacts were prepared only via package APIs or MCP test fixtures.

## 4. Final CLI command contract

```text
fssync init
fssync doctor
fssync scan        # contract findings only — unchanged
fssync status      # NEW — zero analyzers
fssync refresh     # NEW — docs + TI generation/refresh
fssync explain
fssync impact
fssync mcp
```

## 5. Artifact orchestration design

`apps/cli/src/lifecycle/refresh.ts` reuses:

1. `loadConfig`
2. `buildSourceInventory`
3. `buildProjectDependencyGraph`
4. `discoverFeaturesToDocumentation` (+ `mergeDiscoveryPreservingHumanDecisions`)
5. `discoverTestsToIntelligence` + `associateTestsToIntelligence`
6. Atomic writers from `@fssync/docs` / `@fssync/test-intelligence`

Standard refresh does **not** generate impact/gap/plan/generation artifacts.

## 6. Artifact lifecycle states

`AVAILABLE_CURRENT` · `AVAILABLE_STALE` · `MISSING` · `INCOMPATIBLE` · `CORRUPT` · `INCOMPLETE` · `UNSUPPORTED` · `BLOCKED`

## 7. Freshness and refresh behavior

- Inventory content hash is authoritative for CLI reuse.
- Matching docs+TI hashes → `NO_CHANGE` (0 analyzer invocations).
- Hash mismatch or `--force` → `FULL_REFRESH` with explicit reason.
- Hash mismatch takes precedence over incompleteness for status (`AVAILABLE_STALE`).

## 8. Reviewed-knowledge preservation

Approved/deprecated/superseded requirements, human-defined features, and accepted/rejected associations are reattached via `mergeDiscoveryPreservingHumanDecisions`. Observations are never auto-approved.

## 9. Failure recovery

Stage failures return `BLOCKED` / `PARTIAL_FAILURE`, preserve prior artifacts when generation fails before persistence, and emit recovery commands (`init` / `doctor` / `refresh`).

## 10. MCP compatibility

Default paths match MCP loaders. Missing-artifact errors now recommend `fssync refresh`. Actual E2E: 19 tools listed; `get_documentation_status` and `get_test_context` succeeded against CLI-generated artifacts.

## 11. Controlled execution boundary

Lifecycle modules do not import `@fssync/test-execution`. Public alpha remains DISABLED_FOR_PUBLIC_ALPHA. Focused no-execution tests cover refresh traps.

## 12. Frozen verification results

Manifest: `docs/iterations/f11-3-frozen-verification-manifest.json` (C01–C36).  
Focused tests: **23/23 passed** (`lifecycle`, `cli`, `no-execute`).

## 13. Actual end-to-end workflow results

Disposable `fixtures/valid-project` copy:

| Step | Result |
| --- | --- |
| status (missing) | docs/TI MISSING, analyzers=0 |
| refresh #1 | FULL_REFRESH, analyzers=3, generated=2 |
| status | docs AVAILABLE_CURRENT, TI INCOMPLETE (partial associations), analyzers=0 |
| refresh #2 | NO_CHANGE, analyzers=0, reused=2 |
| mutate source + status | docs AVAILABLE_STALE |
| refresh #3 | FULL_REFRESH, analyzers=3 |
| MCP | 19 tools; docs status + test context OK |

## 14–15. Analyzer / artifact counts

- E2E FULL_REFRESH cycles: 2 (3 stage analyzer calls each)
- E2E reuse cycle: 1 (0 analyzers, 2 artifacts reused)
- Status inspections: 0 analyzers

## 16. Build / lint / typecheck

CLI + MCP build/typecheck pass. Lifecycle eslint clean. One pre-existing MCP fixture TypeScript error fixed (`notes ?? []`).

## 17. Remaining release blockers

License, pack:preview omissions + MIT stamp, private-reference scrubbing, planning/generation partial remediation. See `docs/roadmap/open-source-release-blockers.json`.

## 18. Future vision document

`docs/roadmap/application-intelligence-vision.md`

## 19. Exact F11.4 prerequisites

1. Remediate planning/generation partial reliability for honest alpha messaging  
2. Keep controlled execution disabled  
3. Preserve F11.3 CLI lifecycle contracts  
4. Do not begin packaging (F11.5) or public publication work  

## 20. Recommended architect decision

**ACCEPT F11.3 and authorize F11.4** (Critical Intelligence Remediation). Public `v0.1.0-alpha` remains **NOT READY**.

---

## Persistent handover

### Branch / HEAD

`feature/context-budget-optimization` @ `7f4bc1e` (+ uncommitted F11.3 changes; not committed)

### Key files added

- `apps/cli/src/lifecycle/*`
- `docs/architecture/application-intelligence-artifact-lifecycle.md`
- `docs/roadmap/application-intelligence-vision.md`
- `docs/cli-artifact-lifecycle.md`
- `docs/iterations/f11-3-unified-cli-artifact-lifecycle.md`
- `docs/iterations/f11-3-cli-lifecycle-evaluation.json`
- `docs/iterations/f11-3-frozen-verification-manifest.json`

### Key files modified

- `apps/cli/src/main.ts`, `help.ts`, `cli.test.ts`, `package.json`
- `apps/mcp-server` recovery strings + one fixture TS fix
- `AGENTS.md`, roadmap, blockers, MCP docs prepare sections
- `tests/no-execute.test.ts`

### Next session documents

1. This report + evaluation JSON  
2. `docs/roadmap/f10-final-remediation-backlog.md`  
3. `docs/architecture/application-intelligence-artifact-lifecycle.md`  
4. `docs/roadmap/open-source-release-blockers.json`  
5. `AGENTS.md`
