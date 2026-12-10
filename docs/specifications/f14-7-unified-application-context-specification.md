# F14.7 — Unified application context for agents (specification only)

- **Status:** Bounded preparatory specification — **not implemented** in F14.6
- **Depends on:** F14.6 incremental orchestration, F14.5 lifecycle, F14.4 correlation, existing `@fssync/context` / MCP task context
- **Owner (proposed):** `@fssync/context` + thin adapters; evidence remains owned by `@fssync/intelligence` / `@fssync/docs` / `@fssync/test-intelligence`
- **Does not (this document):** implement MCP tools, change production defaults, approve requirements, claim verified test satisfaction, or mutate the dependency graph

## Goal

Explain how **persisted** passive provider evidence and correlation records become accessible to AI agents through the **existing** context infrastructure — without inventing a second retrieval stack or treating imported-tool claims as verified truth.

## Inputs (persisted only)

| Source | Path / API | Claim class |
| --- | --- | --- |
| SARIF findings | `.fssync/intelligence/providers/sarif/current.json` | `imported-tool-claim` |
| SAP CSN model | `.fssync/intelligence/providers/sap-csn/current.json` | `imported-tool-claim` |
| OData metadata | `.fssync/intelligence/providers/sap-odata/current.json` | `imported-tool-claim` |
| Correlation | `.fssync/intelligence/providers/correlation/current.json` | exact/inferred proposals |
| Lifecycle freshness | `.fssync/intelligence/lifecycle/current.json` | readiness / staleness |
| Docs / TI | existing `.fssync/documentation` / `.fssync/test-intelligence` | normative approvals separate |

F14.6 `generationConsistency` and freshness must gate what context assembly may label as **current**.

## Proposed context integration seams

1. **Load** redacted projections (`projectSarifFindings`, `projectCsnModel`, `projectODataModel`, `projectCorrelation`, `projectProviderLifecycle`, `projectIncrementalRefresh`) — never raw oversized artifacts by default.
2. **Budget** evidence into existing character-budget packing (`@fssync/context`), with explicit reservation for intelligence sections.
3. **Cite** `EvidenceReference` ids already used by docs/TI; do not invent a parallel evidence graph.
4. **Surface** freshness and generation consistency as first-class envelope metadata.
5. **Opt-in** experimental modes only; production MCP inventory stays 19 unless a later slice authorizes new tools.

## Non-goals for F14.7

- Automatic watchers or background refresh
- Pair-level correlation editing in context
- File-scoped React/Roslyn incremental analysis claims
- Auto-approval of documentation or requirement proposals
- Treating correlation or SARIF findings as runtime-proven

## Recommended implementation order (future)

1. Read-only context assembler hooks over persisted intelligence projections
2. Freshness / generationConsistency gating tests
3. Optional MCP/tooling slice only after library acceptance
4. Eval harness cases proving untrusted-source labeling

## Acceptance sketch (future iteration)

- Agents receive bounded, redacted, freshness-aware intelligence slices
- Untrusted / imported-tool-claim labeling preserved
- Stale or incomplete generations never labeled current
- No production default change without explicit authorization
