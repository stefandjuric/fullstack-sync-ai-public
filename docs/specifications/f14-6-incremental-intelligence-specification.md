# F14.6 — Incremental intelligence orchestration (bounded specification)

- **Status:** Specified only — **not implemented** in F14.5.1
- **Depends on:** F14.5 provider discovery/lifecycle, F14.5.1 OData importer, F14.4 correlation, F14-R7/R8 findings
- **Owner packages (planned):** `@fssync/intelligence` (+ existing docs/TI orchestration seams; no second lifecycle engine)

## Goal

Orchestrate bounded incremental refresh of passive intelligence artifacts when provider fingerprints and inventory hashes change — without claiming full analyzer-level incremental execution.

## In scope (first F14.6 slice sketch)

1. Reuse F14.5 lifecycle plans as the authoritative “required work” projection
2. Selective re-import / re-correlate only for providers whose fingerprints drifted
3. Preserve unrelated provider snapshots (e.g. SARIF unchanged when only OData changes)
4. Explicit NO_CHANGE reuse when all fingerprints match
5. Budgeted orchestration diagnostics (what ran, what skipped, why)

## Out of scope

- Full file-scoped React/Roslyn incremental analyzer execution (still full-project when sources change unless a later ADR says otherwise)
- Background watchers / schedulers
- Automatic third-party tool execution
- MCP tool expansion unless separately authorized
- SQLite

## Relationship to F14.5.1

OData import and CSN↔OData correlation are complete library slices. F14.6 consumes their fingerprints and lifecycle plan actions; it does not reimplement EDMX parsing.

## Acceptance sketch

- Unchanged providers are not invalidated by unrelated fingerprint drift
- Required correlation recomputation is executed only when planned
- Failed provider stage retains previous-valid artifacts
- No network / cds / scanner execution by default
