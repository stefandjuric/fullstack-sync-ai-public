# F14.6 — Incremental Intelligence Orchestration Report

- **Date:** 2026-12-10
- **Branch:** `feature/f14-incremental-intelligence`
- **Base public develop:** `b0c6dd26513aa7fae90086fbb76c436f623f71a3`
- **Previous OData feature HEAD (ancestor):** `ad44228e8f991da43f343530902b7bd4d03f5bae`
- **Verdict:** `F14_6_INCREMENTAL_INTELLIGENCE_COMPLETE`
- **F14.5.1 closed:** `F14_5_1_ODATA_METADATA_IMPORTER_COMPLETE` (preserved; not redesigned)

## 1. Starting public develop HEAD

`b0c6dd26513aa7fae90086fbb76c436f623f71a3` on remote `public` (`stefandjuric/fullstack-sync-ai-public`). Working tree started from that tip on `feature/f14-incremental-intelligence`.

## 2. Feature branch

`feature/f14-incremental-intelligence` (previous feature branches preserved; no private history import).

## 3. Existing lifecycle infrastructure reused

- `assessProviderLifecycle` / `buildProviderLifecyclePlan` remain the authoritative required-work projection (`executed: false`)
- Candidate discovery, fingerprint loads, correlation freshness, atomic provider/lifecycle persistence
- Passive importers: `importSarifArtifact`, `importCsnArtifact`, `importODataArtifact`
- Correlation: `correlateProviders` (monolithic snapshot persistence)
- New: `applyCandidateFingerprintDrift` so content fingerprint drift marks snapshots stale without a second planner

## 4. Explicit orchestration API

`refreshIncrementalIntelligence` / `refreshIncrementalIntelligenceDeterministic` in `@fssync/intelligence`.

Caller-requested only. Supports `dryRun`, selective `forceReimport`, `forceRecorrelate`, `skipCorrelation`, and explicit `selectedArtifacts`. No MCP tools. No CLI refresh wiring. No watchers.

## 5. Provider dependency model

`PROVIDER_ORCHESTRATION_DEPENDENCIES` — required vs optional edges for correlation/providers. **Not** `@fssync/graph` edges. Fiori hook-only; CAP OpenAPI discovery-only.

## 6. Invalidation behavior

Content fingerprints + configuration identity (not mtime alone). Lifecycle plan `requiredPassiveImports` / `requiredCorrelationRecomputation` drive execution. Conservative fallback: when identity cannot be established, do not claim current freshness.

## 7. NO_CHANGE results

Second refresh with unchanged artifacts: `sarifImports=csnImports=odataImports=correlationRuns=0`; `fingerprintValidations>0`. Measured ~24 ms initial vs ~3 ms NO_CHANGE on synthetic seed (machine-local).

## 8. Selective provider refresh

Verified: SARIF-only, CSN-only, OData-only, and multi-provider mutations refresh only affected providers and preserve unrelated cache keys.

## 9. Correlation recomputation granularity

**Monolithic snapshot** when required. Pair-level incrementality **not** claimed. Diagnostic `ORCHESTRATION_CORRELATION_SCOPE` records scope.

## 10. Full-rebuild equivalence

Executed SARIF and CSN mutation comparisons against full passive rebuild; zero unexplained semantic divergences on compared identity sets. See `f14-6-mutation-equivalence-results.json`.

## 11. Mutation scenarios

40-case matrix in `f14-6-invalidation-matrix.json`. Executed core orchestration cases; remaining cases documented as partial/unsupported with existing importer/correlation coverage or explicit concurrency limitations.

## 12. Snapshot consistency

`generationConsistency`: `coherent` | `partial` | `incomplete` | `failed`. Individual atomic renames ≠ cross-provider transactional atomicity. Incomplete/mixed generations never labeled fully current.

## 13. Failure recovery

Failed imports retain previous-valid. Correlation skip/failure with provider success → incomplete/not coherent. Interrupted persistence tested via `abortCsnPersistAfterTempWrite`.

## 14. Concurrency limitations

No distributed lock. Overlapping writers unsupported. Plans are rebuilt each call (not durable tickets). Documented in recovery results.

## 15. Security verification

`tests/no-execute.test.ts` orchestration case; path escape; cross-project isolation; oversized fail-closed; redacted projection. See `f14-6-security-results.json`.

## 16–17. Performance and invocation counts

See `f14-6-performance-results.json`. Historical OData/correlation timings preserved. F14.6 focuses on avoided vs executed importer/correlation invocations.

## 18. Acceptance matrix

A1–A20 **PASS** — `f14-6-incremental-intelligence-acceptance-matrix.json`.

## 19. Regression

`pnpm build:csharp-analyzer` + `pnpm build` + `pnpm typecheck` + `pnpm test`:

- **955 passed**, **0 failed**, **1 skipped** (107 files; ~587s)
- Baseline: 924 passed / 0 failed / 1 skipped → **+31 passed**
- Details: `f14-6-regression-results.json`

## 20. MCP and schema compatibility

Production MCP inventory **19**. Graph schema **1.1.0**. BM25 **1.1.0**. Compact context remains opt-in. No production default changes.

## 21. Individual commits (pre-docs)

| Message | SHA |
| --- | --- |
| feat(intelligence): add incremental provider orchestration contracts | `1246ea4d97239dcc96ef267db869da6d1fedd737` |
| feat(intelligence): execute authoritative lifecycle refresh plans | `627faf1b4f8bd84a24cc570ca313837e191b8789` |
| test(intelligence): verify incremental full-rebuild equivalence | `306dafc813bb538a0d9aae354319eb76ff7ab8a4` |
| fix(intelligence): allow mutable orchestration invocation counters | `d8604d769b90c65a67dab953506e60b2a9b71c60` |

Docs commit SHA is recorded after this file is committed (avoid recursive self-SHA updates).

## 22–24. Publication

See closing section after public push verification.

## 25–27. Remaining work / F14.7

Limitations: no analyzer file-scoped incrementality; monolithic correlation only; no CLI/MCP wiring; concurrency unsupported beyond fail-safe reassessment; authentic SAP compiler corpus still outstanding (F14.5.1).

**Exact F14.7 scope:** `docs/specifications/f14-7-unified-application-context-specification.md` — agent access to persisted intelligence via existing context seams with freshness/generationConsistency gating. **Not implemented here.**

## Closing publication checklist

- Feature branch push + verified remote feature HEAD
- Non-squash integrate into public `develop`
- Verified remote `develop` HEAD
- Remaining uncommitted changes: none expected after docs commit
- No force push, no main merge, no npm publication
