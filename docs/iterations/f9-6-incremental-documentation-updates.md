# F9.6 — Incremental Living Documentation Updates

- **Date:** 2026-12-05
- **Status:** complete — stopped for architect review (no commit)
- **Schema:** documentation `1.0.0` (additive incremental update contracts `1.0.0`)
- **Evaluation JSON:** `docs/iterations/f9-6-incremental-update-evaluation.json`
- **Examples:** `packages/docs/examples/f9-6-update-plan.json`, `f9-6-update-result.json`, `f9-6-incremental-drift-report.md`
- **Frozen mutation expectations:** `fixtures/docs-incremental-mutations/expected-mutations.json`

## Architect inputs preserved

- F9.5 provisionally accepted at reported implementation level
- F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**
- Benchmark artifacts and production retrieval defaults unchanged
- No commits / MCP tools / embeddings / live Synprivx edits
- Approved requirements never auto-modified by incremental updates or drift

## 1. Bounded F9.5 acceptance checkpoint

Reused `docs/iterations/f9-5-evidence-backed-drift-detection.md` and `docs/iterations/f9-5-drift-evaluation.json`. Did **not** rerun the complete F9.5 evaluation.

| Checkpoint item | Result |
| --- | --- |
| Drift precision / recall numerators & denominators | **unavailable** (F9.5 did not publish formal P/R) |
| Supported / unsupported comparison populations | **unavailable** as formal denominators; condition comparator is bounded |
| Scenarios A–R from F9.5 specification | **A–D implemented** in tests/report |
| Scenarios remaining unverified | **E–R unavailable** in retained F9.5 specification artifacts (session prompt truncated; delivered report enumerates only A–D) |
| Critical negative controls | Incompatible project identities → unresolved, `removedRuleCount=0`; empty candidate + analyzer change → incompatible |
| False confirmed contradictions | **unavailable** (not separately scored) |
| False removal findings from incomplete analysis | Fail-closed; incompatible path avoids removal claims |
| Approved requirement preservation | `mutatesApprovedRequirements: false` (auth-drop + scenarios A–D) |
| Source-derived before/after compared | **Yes** — Synprivx auth-drop smoke (26 removed-rule findings) plus synthetic fixture mutations |

Inventory partition from F9.5 remains reconciled: **207 + 1 + 907 = 1115**. Create/publish boundaries preserved (0 overlapping rules).

Noncritical F9.5 limitations carried to backlog (bounded condition language; optional association-store comparison; no MCP docs tools).

No critical correctness defect requiring a pre-F9.6 fix was confirmed.

## 2. Infrastructure assessment (existing capabilities)

| Capability | Status |
| --- | --- |
| DocumentationSnapshot / revision contracts | Existing (`1.0.0`) |
| Atomic JSON persistence | `writeDocumentationArtifactFile` |
| Requirement merge / human preserve | `mergeObservationsPreservingRequirements`, `mergeDiscoveryPreservingHumanDecisions` |
| F9.2–F9.5 pipelines | extract / discover / lifecycle / drift |
| Unified dependency graph + `analyzeChangeImpact` | Reused (semantic relation) |
| SourceChunk / file content hashes | `ProjectGraphSnapshot.fileHashes`, evidence `sourceFileHash` |
| Graph fingerprint / MCP graph cache invalidation | Existing in `@fssync/core` — not duplicated |
| React / Roslyn analyzer incremental execution | **Unsupported** — full-project analysis only |
| OpenAPI artifact identity | File content hash in inventory |

**Distinction:** F9.6 implements **documentation-level** incremental updates. Analyzer-level incremental execution is explicitly **not** claimed.

## 3. Incremental update architecture

Primary APIs in `@fssync/docs`:

- `buildSourceInventory` / `detectDocumentationSourceChanges`
- `buildAffectedDocumentationScope`
- `planDocumentationUpdate` (dry-run capable)
- `executeDocumentationUpdate`
- `persistDocumentationUpdate` (expected-base revision concurrency)
- `compareDocumentationSemanticEquivalence`
- `detectDocumentationDrift` integrated after validated merge

### Modes

| Mode | When |
| --- | --- |
| `NO_CHANGE` | Identical inventory + requirement revisions |
| `REQUIREMENT_ONLY_UPDATE` | Requirement store churn only |
| `DOCUMENTATION_ONLY_UPDATE` | Doc-layer churn without source inventory change |
| `SCOPED_REANALYSIS` | Injected **partial** observation merge (does **not** claim analyzer file-scoping) |
| `FULL_ANALYSIS_FALLBACK` | Source/config/OpenAPI/analyzer inputs changed |
| `BLOCKED_INCOMPATIBLE_INPUT` | Schema / identity incompatibility |

On source changes, `analyzerExecutionScope` is always `full-project` and `regenerationKind` is `full-source-analysis-incremental-documentation-merge`. The engine does **not** report scoped analyzer execution while running full analysis.

### Change detection

SHA-256 content hashes over frontend/backend/OpenAPI/config inventories. Supports dirty trees and untracked files. Reliable renames require 1:1 content-hash match. Git is never required and never modified.

### Invalidation / impact

Semantic graph dependents via `analyzeChangeImpact` (`relation: 'semantic'`). Shared infrastructure is not used as an unrestricted expansion fan-out unless the shared node itself changed. Deleted entities remain discoverable via the previous graph. Unbounded impact expands conservatively into `FULL_ANALYSIS_FALLBACK`.

### Observation merge safety

- **Full** analysis: discovery observations are authoritative; human features + approved requirements preserved.
- **Partial** analysis: affected observations replaced; non-rediscovered affected rules become **unresolved**, not deleted.
- **Failed** analysis: previous observations preserved entirely.

### Persistence

Validate → optional backup → atomic rename. Stale `expectedBaseRevision` rejected. Interrupted temp files do not replace the previous valid artifact.

## 4. Equivalence and performance (bounded)

Synthetic fixture evaluation (`scripts/f9-6-incremental-update-eval.mjs`):

| Mutation | Mode | Equivalence | Notes |
| --- | --- | --- | --- |
| M01 no change | `NO_CHANGE` | n/a | Plan ~4ms after baseline discover |
| M04 ASP.NET guard | `FULL_ANALYSIS_FALLBACK` | **equivalent** | Drift findings emitted; requirements unchanged |
| M05 shared helper | `FULL_ANALYSIS_FALLBACK` | planned only | Shared-helper invalidation recorded |
| M13 requirement only | `REQUIREMENT_ONLY_UPDATE` | n/a | `requiredReanalysis: false` |

Representative M04 timings (host-local, disposable fixture): change detection ~4ms, graph refresh ~2.1s, documentation extraction ~1.9s, full regeneration compare ~4.6s, total update ~8.6s. Files analyzed: 11. Record reuse counts reflect freshness-verified documentation records, **not** avoided analyzer work.

## 5. Synprivx smoke

**Skipped.** A disposable full Synprivx reanalysis is disproportionate for F9.6, and there is no frozen documentation snapshot that enables incremental-only merge without full analyzer execution.

## 6. Tests

```text
pnpm --filter @fssync/docs build && typecheck
pnpm exec eslint packages/docs/src/incremental --max-warnings 0
pnpm exec vitest run packages/docs tests/no-execute.test.ts
node scripts/f9-6-incremental-update-eval.mjs
```

**Docs + no-execute: 54/54** (11 new F9.6 tests).

## 7. Known limitations / backlog

1. Analyzer-level incremental execution unsupported (React ts-morph + ASP.NET/Roslyn are full-project).
2. OpenAPI changes conservatively mark API-linked features affected.
3. Rename detection is content-hash 1:1 only.
4. Synprivx incremental smoke not performed.
5. F9.5 scenarios E–R unspecified in retained artifacts.
6. F8.23 remains blocked / inconclusive.
7. No MCP documentation tools (recommended for F9.7).

## 8. Recommended F9.7 MCP integration scope

Expose read-only / dry-run documentation tools over MCP stdio without changing production retrieval defaults:

- `get_documentation_snapshot` / plan dry-run
- `get_documentation_drift`
- Feature context projection already prepared in F9.3

Do **not** auto-approve requirements or write live project docs by default.
