# Changelog

All notable changes to FullStack Sync AI are documented in this file.

Format inspired by [Keep a Changelog](https://keepachangelog.com/). This project uses pre-1.0 versioning; public APIs may still change.

## [Unreleased]

### Added

- F15.2.2 release-candidate preparation: export finding reconciliation, RC package verification, dual regression profiles, draft `0.2.0-alpha.1` notes, independent pilot protocol, remaining owner gates. Publication eligibility remains `NOT_READY_FOR_PUBLICATION`. See `docs/iterations/f15-2-2-release-preparation-report.md`.
- F15.2.1 verification closure: isolated preview-package CLI/MCP workflows, exit-code matrix, intelligence CLI quickstart, Cursor IDE checklist (manual pending), release-gate inventory. See `docs/iterations/f15-2-1-verification-closure-report.md` and `docs/integrations/intelligence-cli-quickstart.md`.
- F15.2 intelligence CLI: `fssync intelligence {discover,status,import,refresh,correlate}` wraps existing passive `@fssync/intelligence` APIs (including F15.1 multi-artifact OData). Optional `fssync.intelligence.json`; dry-run planning; console/json output. No new MCP tools; no scanner/`cds`/`$metadata` execution. See `docs/specifications/f15-2-intelligence-cli-integration-specification.md`.
- F15.1 multi-artifact / multi-service OData intelligence: inventory schema `1.1.0`, per-artifact snapshots, `importODataArtifacts`, selective fingerprint refresh, multi-snapshot CSN↔OData correlation with artifact provenance, and multi-service passive context loading. Legacy `sap-odata/current.json` remains readable. See `docs/integrations/odata-importer.md` and `docs/iterations/f15-1-multi-service-odata-report.md`.
- F14.8 authentic SAP CAP evaluation harness: public-safe bookshop/procurement corpus provisioning, independent ground truth, L0/L1 accuracy/correlation/incremental/MCP/context measurements (`packages/eval` + `docs/iterations/f14-8-*`). Evaluation-only `cds` compile; production importers remain passive.
- F14.7 unified application context: `@fssync/context` loads/gates/packs persisted passive intelligence into an optional envelope `intelligence` section; MCP `get_task_context` accepts opt-in `includeIntelligence` (default off). Preserves untrusted claim labeling, freshness gating, budgets, and MCP inventory **19**. Does not auto-refresh providers or recompute correlation during context.
- F14.6 fingerprint-driven incremental intelligence orchestration in `@fssync/intelligence` (`refreshIncrementalIntelligence`). Reuses the F14.5 lifecycle plan as a non-executing required-work projection; selective SARIF/CSN/OData reimport; NO_CHANGE reuse with measured invocation counts; monolithic correlation recomputation when required; generationConsistency signaling. Does **not** claim React/Roslyn file-scoped analyzer incrementality. Library API only — no MCP/CLI wiring, watchers, or automatic tool execution.
- F14.5.1 passive OData V4 metadata importer in `@fssync/intelligence` (`importODataArtifact`, CSN↔OData correlation, persistence under `.fssync/intelligence/providers/sap-odata/`). Local EDMX only; XXE/DTD fail-closed via `fast-xml-parser` + pre-scan. Does not prove runtime endpoints or CAP execution. Library API only.
- F14.5 provider discovery and lifecycle readiness in `@fssync/intelligence` (`assessProviderLifecycle`, bounded local artifact discovery, correlation freshness projection, persistence under `.fssync/intelligence/lifecycle/`). Detection never implies analysis/import. CAP OpenAPI discovery-only; Fiori hook-only. Library API only — no MCP/CLI wiring, no automatic execution.
- F14.4 cross-provider correlation engine in `@fssync/intelligence` (`correlateProviders`, persistence under `.fssync/intelligence/providers/correlation/`). CSN↔SARIF/OpenAPI/handlers/docs/tests plus Fiori identity hooks; proposals never auto-approve. Library API only.
- F14.3 SAP CAP CSN passive importer in `@fssync/intelligence` (`importCsnArtifact`, semantic-model persistence under `.fssync/intelligence/providers/sap-csn/`, redacted projection). Library API only; no `cds` execution, MCP tools, or CLI refresh wiring.
- Full open-source transition preparation (F14-OSS.1): publication audit, history/license inventories, public development workflow templates.
- Documentation Intelligence accuracy-gate Roslyn prerequisite hygiene (F14-R12.1).
- F14 retrieval optimization research stack on `develop` (BM25 1.1.0 freshness; compact context opt-in; experimental libraries preserved behind flags).

### Changed

- Public `develop` remains the active integration tip for Application Intelligence v3 work.
- Intelligence provider catalog marks `sap-csn` implemented for the bounded passive CSN slice.

### Fixed

- F15.2.2: selective intelligence refresh / CLI correlate no longer pass inventory fingerprints as `expectedSourceSnapshotContentHash`, which falsely marked reused siblings `AVAILABLE_STALE` and left correlation freshness stale (A21).
- F15.2.2: release-export heuristics classify synthetic test/fixture/detector-definition hits as non-blocking audit signals without disabling production detection; portable paths required in public-bound reports.
- F15.2.1: `fssync intelligence import` for multi-artifact OData now exits non-zero when any artifact path fails, while retaining previous-valid current inventory entries.
- F14.8: omit `includeIntelligence` section when even a fully shrunk intelligence payload would exceed `characterBudget`, so serialized envelopes stay within budget.

- Inherited F9 Documentation Intelligence accuracy failures caused by missing Roslyn analyzer builds in fresh worktrees.

### Research transparency

- Deterministic F14 competitive methodology published in-tree; L2/L3 live-agent benchmarks remain deferred (zero API spend).
- Serialized character reductions are **not** claimed as LLM token savings.
- SQLite production migration rejected; incremental analysis remains limited.

## [0.1.0-alpha.1] — 2026-12-06

Public alpha snapshot on `stefandjuric/fullstack-sync-ai-public` (sanitized export; npm `@alpha` pending owner login at the time of F13.4b).

Preserved compatibility:

- 19 production MCP tools
- Graph schema 1.1.0
- Controlled execution disabled for public alpha
