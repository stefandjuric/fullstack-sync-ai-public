# F14.4 — Cross-provider correlation (bounded specification)

- **Status:** Specified only — **not implemented** in F14.3
- **Depends on:** F14.2 SARIF importer, F14.3 SAP CSN passive importer
- **Owner package (planned):** `@fssync/intelligence` correlation helpers (no new package required for the first slice)

## Goal

Correlate stable identities across already-imported passive providers without mutating the dependency graph, executing tools, or auto-approving Living Documentation requirements.

## In-scope correlation pairs (first slice)

1. CSN entity / service / operation ids ↔ OpenAPI operation ids (path/method heuristics + explicit hooks)
2. CSN entity set keys ↔ SARIF finding locations (file/symbol when present)
3. CSN annotation targets ↔ future Fiori annotation artifacts (identity hooks only until Fiori importer exists)
4. CSN service ids ↔ CAP handler symbol candidates (name hints only; no module load)
5. CSN definition ids ↔ docs business-rule / requirement evidence references (association proposals; never auto-approve)
6. CSN definition ids ↔ Test Intelligence subjects (association proposals; `satisfactionClaim: 'unverified'`)

## Required reuse

- Preserve `csn:<qualifiedName>` and SARIF finding fingerprints
- Reuse `EvidenceReference` with `imported-tool-claim` / existing claim classes
- Emit correlation diagnostics for ambiguous and unresolved matches
- Persist under `.fssync/intelligence/` without SQLite

## Out of scope for F14.4 first slice

- Deep CAP semantic analysis or cds execution
- OData live `$metadata` fetch
- Fiori runtime verification
- Graph edge insertion for associations/compositions
- New MCP tools beyond read-only projection of persisted correlation (if any; default remains no MCP until explicitly authorized)
- CLI `refresh` wiring unless separately authorized

## Acceptance sketch (for a future implementation iteration)

- Deterministic correlation report with resolved / ambiguous / unresolved counts
- No dependency-graph node/edge count changes from CSN relationships
- Fail-closed on path escape and oversized correlation inputs
- Synthetic fixtures only for public CI; authentic SAP compiler corpus validation is a separate gate

## Recommended next implementation order after F14.3

1. Implement F14.4 correlation engine over persisted SARIF + CSN snapshots
2. Add OData metadata passive importer (future F14.x) using CSN correlation hooks
3. Optional Fiori annotation artifact importer
