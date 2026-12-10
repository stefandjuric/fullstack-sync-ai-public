# F14.5 — Provider discovery and lifecycle (bounded specification)

- **Status:** Specified only — **not implemented** in F14.4
- **Depends on:** F14.2 SARIF, F14.3 CSN, F14.4 cross-provider correlation
- **Owner package (planned):** `@fssync/intelligence`

## Goal

Unify Discover → Plan → Collect → Validate → Normalize → Correlate → Persist → Project lifecycle signaling across passive providers without automatic tool execution or live connectors.

## In scope (first F14.5 slice)

1. Provider readiness catalog projection (available / configured / artifact-present / incomplete)
2. Deterministic discovery of local artifact candidates under project-root containment (CSN JSON, SARIF, future OData `$metadata` files)
3. Lifecycle status artifact under `.fssync/intelligence/lifecycle/`
4. Explicit pairing with F14.4 correlation freshness (stale provider ⇒ stale correlation)
5. Documentation of where the **passive OData metadata importer** belongs: after F14.5 discovery, as a dedicated F14.x importer that feeds CSN↔OData correlation hooks — **not** live `$metadata` fetch

## Out of scope

- Automatic third-party scanner install/execution
- Live OData / remote URI fetch defaults
- Fiori importer implementation
- MCP tools / CLI `refresh` wiring unless separately authorized
- SQLite
- Complete incremental analysis (F14.6)

## OData roadmap placement

1. F14.5 discovery detects local OData metadata / CAP-generated OpenAPI artifacts
2. Subsequent bounded importer normalizes entity sets + operations as `imported-tool-claim`
3. Correlation reuses F14.4 CSN hooks (`odataEntitySetKeys`, `openApiOperationHints`)

## Acceptance sketch

- Detection never implies analysis completed
- Missing providers remain explicit (`MISSING` / hook-only)
- No child_process or network in discovery defaults
