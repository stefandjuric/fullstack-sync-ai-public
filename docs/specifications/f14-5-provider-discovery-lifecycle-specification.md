# F14.5 — Provider discovery and lifecycle (bounded specification)

- **Status:** **Implemented** (library slice) in F14.5 — see `docs/iterations/f14-5-provider-discovery-lifecycle-report.md`
- **Depends on:** F14.2 SARIF, F14.3 CSN, F14.4 cross-provider correlation
- **Owner package:** `@fssync/intelligence`

## Goal

Unify Discover → Plan → Collect → Validate → Normalize → Correlate → Persist → Project lifecycle signaling across passive providers without automatic tool execution or live connectors.

## In scope (F14.5 slice)

1. Provider readiness catalog projection (available / configured / artifact-present / incomplete / hook-only / discovery-only)
2. Deterministic discovery of local artifact candidates under project-root containment (CSN JSON, SARIF, OData `$metadata` files, CAP-generated OpenAPI)
3. Lifecycle status artifact under `.fssync/intelligence/lifecycle/`
4. Explicit pairing with F14.4 correlation freshness (stale provider ⇒ stale correlation)
5. Documentation of where the **passive OData metadata importer** belongs: **F14.5.1** dedicated importer slice before F14.6 — **not** live `$metadata` fetch

## Out of scope

- Automatic third-party scanner install/execution
- Live OData / remote URI fetch defaults
- Fiori importer implementation
- OData importer implementation (specified separately as F14.5.x)
- MCP tools / CLI `refresh` wiring unless separately authorized
- SQLite
- Complete incremental analysis (F14.6)
- Correlation engine performance optimization (recorded F14.4 scalability concern remains open)

## Specification conflict resolution

| Conflict | Resolution |
| --- | --- |
| Older `f14-intelligence-foundation-roadmap.md` labeled F14.5 as “evaluation harness” | Superseded by this specification and public F14.4/F14.5 track naming |
| Application CLI lifecycle vs provider lifecycle | Distinct: CLI `status`/`refresh` own docs/TI artifacts; provider lifecycle owns `.fssync/intelligence/lifecycle/` readiness only |
| OpenAPI discovery vs OpenAPI parse | Discovery-only for CAP-generated candidates; reuse existing `@fssync/openapi` — no duplicate parser |

## OData roadmap placement

1. F14.5 discovery detects local OData metadata / CAP-generated OpenAPI artifacts ✅
2. **F14.5.1** bounded passive OData metadata importer (specified in `f14-5x-odata-metadata-importer-specification.md`)
3. Correlation reuses F14.4 CSN hooks (`odataEntitySetKeys`, `openApiOperationHints`)
4. F14.6 incremental intelligence orchestration (separate)

## Acceptance gates (formal)

See `docs/iterations/f14-5-provider-discovery-acceptance-matrix.json` (A1–A15).

## Integration docs

- `docs/integrations/provider-discovery-lifecycle.md`
