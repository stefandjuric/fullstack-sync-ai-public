# F14.4 — Cross-provider correlation (bounded specification)

- **Status:** Implemented (library slice) — see `docs/iterations/f14-4-cross-provider-correlation-report.md`
- **Depends on:** F14.2 SARIF importer, F14.3 SAP CSN passive importer
- **Owner package:** `@fssync/intelligence` (`correlateProviders`)

## Goal

Correlate stable identities across already-imported passive providers without mutating the dependency graph, executing tools, or auto-approving Living Documentation requirements.

## Extension points reused

| Extension | Reuse |
| --- | --- |
| `CORRELATION_OUTCOMES` / `EntityCorrelationResult` | Shared exact/inferred/ambiguous/unresolved vocabulary; SARIF `correlateLocation` remains file/symbol helper |
| `CsnCorrelationHooks` | OpenAPI hints, OData entity-set keys, Fiori targets, handler qualified names |
| `EvidenceReference` | Correlation snapshot evidence; claim classes unchanged |
| Provider persistence | Atomic `providers/<id>/current.json` pattern |
| Docs / TI contracts | Proposal-only associations; `satisfactionClaim: 'unverified'`; never auto-approve |

## In-scope correlation pairs

1. CSN ↔ OpenAPI operation ids (hooks + unique operationId exact; path/method heuristics inferred)
2. CSN ↔ SARIF findings (unique source-range exact; multi-entity file ambiguous)
3. CSN ↔ Fiori annotation targets (**identity hooks only**)
4. CSN ↔ CAP handler symbol candidates (name hints only)
5. CSN ↔ docs features/rules/requirements (**proposals only**)
6. CSN ↔ Test Intelligence subjects (**proposals**; `satisfactionClaim: 'unverified'`)

## Acceptance gates (formal)

| Id | Gate |
| --- | --- |
| A1 | Deterministic correlation reports and stable record ids |
| A2 | Preserved SARIF fingerprints and CSN qualified identities |
| A3 | Explicit ambiguous and unresolved results |
| A4 | Zero false exact resolutions on adversarial synthetic fixtures |
| A5 | No automatic documentation approval |
| A6 | Test satisfaction claims remain unverified |
| A7 | Stale provider evidence never presented as current |
| A8 | Cross-project isolation |
| A9 | Fail-closed unsafe/oversized inputs; prior-valid artifact recovery |
| A10 | Dependency graph node/edge counts unchanged |
| A11 | No target/cds execution |
| A12 | Production MCP inventory / schemas / defaults unchanged |

## Out of scope

- Deep CAP semantic analysis or cds execution
- OData live `$metadata` fetch / OData importer (see F14.5 placement)
- Fiori importer / runtime UI verification
- Graph edge insertion for associations/compositions
- New MCP tools / CLI `refresh` wiring
- SQLite / complete incremental engine (F14.6)

## Verdict vocabulary

- `F14_4_CROSS_PROVIDER_CORRELATION_COMPLETE`
- `F14_4_CROSS_PROVIDER_CORRELATION_PARTIAL`
- `F14_4_CROSS_PROVIDER_CORRELATION_BLOCKED`
