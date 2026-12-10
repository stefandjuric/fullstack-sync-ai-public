# F15.1 — Multi-artifact / multi-service OData intelligence

- **Status:** Implementation specification
- **Depends on:** F14.5.1 OData importer, F14.4 correlation, F14.5 lifecycle, F14.6 orchestration, F14.7 context, F14.8 evaluation
- **Does not:** CLI integration (F15.2), live `$metadata`, new MCP tools, SQLite, dependency-graph edges

## Problem (F14.8)

`persistODataImportSnapshot` writes a singular `.fssync/intelligence/providers/sap-odata/current.json`. Importing a second service EDMX replaces the first. Correlation and context therefore see only one service at a time.

## Singular assumptions (discovered)

| Area | Assumption |
| --- | --- |
| Persistence | One `current.json` per provider |
| Orchestration | `selectedArtifacts['sap-odata']` is a single string; resolver returns one path |
| Lifecycle | Aggregate fingerprint set treats OData as one snapshot |
| Correlation | Loads one `ODataImportSnapshot` |
| Context loader | Loads one OData snapshot into contribution |
| Discovery | Config supports `artifactPaths[]` but import still picks one |

## Architecture

1. **Per-artifact snapshots** remain `ODataImportSnapshot` schema `1.0.0` under `providers/sap-odata/artifacts/<artifactId>/current.json`.
2. **Authoritative inventory** `ODataArtifactInventory` schema `1.1.0` at `providers/sap-odata/inventory.json`.
3. **Legacy** `providers/sap-odata/current.json` remains readable; singular `persistODataImportSnapshot` upserts by artifact path into the inventory (does not wipe unrelated artifacts) and mirrors the touched artifact to legacy `current.json` for older readers.
4. **artifactId** = first 16 hex chars of SHA-256 of the project-relative POSIX path (stable, path-derived; not the service name).
5. Correlation and context load **all current inventory artifacts** (freshness-gated per entry). Matching remains per-snapshot so duplicate short names across services stay non-exact unless qualified identity matches.
6. Orchestration resolves **all** configured/selected OData paths; reimports only fingerprint-changed artifacts; removes deselected inventory entries; correlation stays monolithic when any OData/CSN participant changes.

## Non-goals

- Arbitrary first-candidate selection when multiple unconfigured discoveries exist
- Remote schema / `$metadata` fetch
- Pair-level incremental correlation
- Claiming one EDMX ≡ one service always

## Acceptance

See `docs/iterations/f15-1-acceptance-matrix.json` (formalized with implementation).
