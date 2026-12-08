# ADR — Living Documentation Foundation (F9.1)

- **Status:** Accepted for F9.1 foundation
- **Date:** 2026-12-05
- **Package:** `@fssync/docs`

## Context

FullStack Sync AI already builds a unified dependency graph, SourceChunks with provenance, ASP.NET/Roslyn and React analyzers, and retrieval/context assembly. Product direction requires **source-backed Living Documentation** that separates **observed** implementation behavior from **approved** business requirements, without a second graph or AI renderer.

F8 retrieval work is provisionally closed. F8.23 live benchmarking remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**; artifacts are preserved. Production MCP defaults stay unchanged; hybrid remains opt-in; embeddings stay disabled.

## Decision

### Package boundary

Introduce `@fssync/docs` for:

- Versioned documentation domain model
- Deterministic identity helpers
- Zod validation + referential integrity
- Local JSON persistence (atomic writes, bounded paths)
- Deterministic Markdown rendering (no LLM)

It **references** existing graph node ids and SourceChunk ids. It does **not** scan projects, rebuild graphs, run analyzers, extract rules automatically (deferred to F9.2), or call AI providers.

### Observed vs approved vs inferred vs unknown

| Kind | Normative? | Auto-approved? |
| --- | --- | --- |
| Observed behavior | No (descriptive) | Never |
| Inferred behavior | No | Never |
| Unknown / unresolved | No | Never |
| Approved requirement | Yes | Only via explicit human/import provenance |

A source change may update observations. It must **never** silently rewrite approved requirements (`mergeObservationsPreservingRequirements`).

### Identity

- Features / rules / evidence / relationships / tests: deterministic fingerprints (category + logical keys + evidence content hashes). **Line numbers alone do not define identity.**
- Requirements: explicit `req:…` ids only (`assertExplicitRequirementId`).
- Ambiguity is preferred over silent merges across semantic rewrites.

### Evidence

`EvidenceReference` points at graph nodes, SourceChunk ids, file/symbol/span, and hashes. Large snippets are optional redacted excerpts marked `untrustedSourceData: true`, using `@fssync/core` redaction when authored.

### Persistence

Versioned JSON artifacts (`schemaVersion` `1.0.0`), stable key-sorted serialization, separate approved-requirements store merge semantics. No database, vector DB, or cloud service.

### Drift (F9.5)

`detectDocumentationDrift` compares documentation revision pairs deterministically. Findings never mutate approved requirements. Severity is separate from evidence strength (not calibrated probability). Incomplete or incompatible analysis fails closed into unresolved comparisons rather than false removals.

## Consequences

- F9.2+ may populate observations from analyzers into this model.
- F9.7 may expose docs via MCP without changing production retrieval defaults.
- F10 Test Intelligence should consume requirement/test traceability rather than inventing a parallel model.

## F9.2 addendum

`extractBusinessRulesToDocumentation` normalizes Roslyn/static ASP.NET observations and new React rule observations into `BusinessRuleRecord`s. Observations remain `approvalStatus: 'not-applicable'`. Approved requirements stay on the separate store/merge path.

## F9.3 addendum

`discoverFeaturesToDocumentation` builds **discovered-candidate** `FeatureRecord`s from the existing unified dependency graph plus F9.2 observations. Stages: anchor discovery → semantic expansion (shared infra not a merge signal) → path-prefix grouping → boundary validation → relevance classification → rule association with inventory reconciliation.

Additive optional fields on schema `1.0.0` (`candidateStatus`, `featureKind`, `relevance`, etc.). Compatibility: older artifacts without those fields still validate. Generated feature identities stay separate from approved requirements. `FeatureContextProjection` prepares F9.7 MCP docs integration without registering tools.

## F9.4 addendum

Phase A replaces file-level fan-out with an evidence hierarchy (graph node → span owner → symbol → semantic endpoint → shared helper → collapsed file fallback). Avoidable ambiguous association edges on a frozen private evaluation inventory dropped from 11896 to 47.

Phase B adds human-defined features and a local requirement lifecycle (draft → explicit approve → immutable revisions → supersede/deprecate). `RequirementAssociationRecord` separates suggestion/review/stale states from satisfaction claims (always unverified here). Local `approvedBy` metadata is a trust-boundary recording only — not authentication.

## F9.5 addendum

Inventory partitions are mutually exclusive (`assigned` / `ambiguous-only` / `unassigned`). Drift matching prefers exact rule ids, then evidence hashes, then symbol+condition fingerprints. Structured condition comparison is bounded (no unrestricted symbolic execution).

## F9.6 addendum

Incremental documentation updates reuse content-hash inventories, semantic `analyzeChangeImpact`, F9.2–F9.5 pipelines, and atomic persistence with expected-base revision checks. **Documentation-level** reuse is freshness-verified. **Analyzer-level** incremental execution is unsupported: source changes run full-project React/ASP.NET analysis and then merge documentation while preserving approved requirements and human decisions. Partial/failed analysis must not delete observations. Modes explicitly distinguish `FULL_ANALYSIS_FALLBACK` from false scoped analyzer claims.

## F9.7 addendum

Six read-only MCP tools expose persisted Living Documentation artifacts through the production stdio server (13 tools total with the original seven). Handlers reuse `@fssync/docs` APIs only; they do not regenerate documentation, approve requirements, mutate associations, or run analyzers. Freshness compares working-tree content-hash inventories to `sourceSnapshotContentHash`. Character budgets pack deterministically without invalid JSON truncation. Opt-in `get_task_context` documentation enrichment is deferred.

## F9.8 addendum

F9.8 evaluated the full Living Documentation pipeline against synthetic fixtures and a bounded frozen private evaluation baseline (shared cached discovery + two disposable mutations; analyzer budget 3/3). Drift scenarios E–R and remaining incremental mutations were completed. MCP usability against real documentation artifacts passed task rubrics T1–T3 when using `apiOperation` filters under character budgets.

**F9.8 release readiness verdict (preserved):** `PARTIAL_REMEDIATION_REQUIRED` — safety/integrity and MCP integration are sound; focused extraction/association remediation (R1–R3) remained before a controlled developer pilot declaration.

## F9.9 addendum

F9.9 applied bounded remediation without redesign: site-distinct observation identities (prevent cross-handler dedupe collapse), richer Zod/`isAdmin` frontend observations, Cards.Count/CanTouch relevance fixes, related-feature shared file-fallback associations (still no broad file-level direct membership), and MCP `list_features` compact pagination (`nextOffset`, `discoveryHints`, budget-safe packing).

**F9.9 readiness verdict:** `READY_FOR_CONTROLLED_DEVELOPER_PILOT` — not general production readiness. Supported private evaluation extraction sample **19/19** with synthetic **12/12** preserved. Remaining noncritical gap: frontend pages absent from API-feature memberFiles stay unassigned. F10.1 Test Intelligence Foundation is architect-authorized (`@fssync/test-intelligence`); F10.2+ still requires separate acceptance.

## Non-goals (F9.1–F9.9)

Embeddings, paid AI, auto-approval of extracted rules/features/requirements, automatic requirement rewrites from drift, LLM-based discovery, web UI/database authoring, background watchers, duplicate graph/source indexes, MCP-triggered documentation regeneration, claiming analyzer-level incremental performance without evidence, restoring broad file-level direct membership fan-out.
