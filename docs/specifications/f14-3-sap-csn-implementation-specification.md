# F14.3 — SAP CAP CSN Passive Importer Implementation Specification

- **Status:** Ready for implementation
- **Date:** 2026-12-08
- **Depends on:** F14.1 CSN slice + F14.2 `@fssync/intelligence` contracts
- **Reference:** `docs/specifications/f14-sap-csn-reference-slice.md`

## 1. Goal

Implement a bounded passive importer for compiler-produced CSN JSON inside `@fssync/intelligence`, reusing provider lifecycle, path safety, persistence, and evidence patterns proven by the SARIF slice.

## 2. In scope

1. `importCsnArtifact(request) → CsnImportSnapshot`
2. Normalize namespaces, entities, elements, associations/compositions, services, projections, actions/functions
3. Allowlisted annotations only
4. Qualified identity (`csn:<qualifiedName>`)
5. Source location capture when present; otherwise `source-location-missing`
6. Unsupported construct diagnostics
7. Persist under `.fssync/intelligence/providers/sap-csn/current.json`
8. Redacted projection helper
9. Synthetic fixtures + acceptance tests
10. Correlation hooks recorded for future OData/Fiori (no OData/Fiori impl)

## 3. Out of scope

- Invoking `cds` / `cds build` / `cds serve` / project hooks
- Dynamic import of CAP application modules
- Bundling `@sap/cds` (license review still `needed`)
- Dependency-graph edge insertion for model relations
- MCP tools / CLI refresh wiring (F14.4)
- ABAP/RAP connectors

## 4. Package ownership

Remain in `@fssync/intelligence`. Do not place CSN types in `@fssync/docs`.

Deps stay: `@fssync/docs` (EvidenceReference), `@fssync/core` (redaction), `zod`.

## 5. Acceptance criteria (measurable)

| ID | Criterion |
| --- | --- |
| C1 | Bookshop-like CSN fixture extracts entities/elements/services with stable qualified ids |
| C2 | Association/composition recorded as model relationships — graph node/edge counts unchanged |
| C3 | Annotation allowlist drops non-allowed keys with omission count |
| C4 | Missing locations → explicit `source-location-missing` |
| C5 | Unsupported kinds listed under `unsupported` |
| C6 | Path escape / oversized / invalid JSON fail closed; prior artifact retained |
| C7 | Idempotent reimport (same cacheKey / definition ids) |
| C8 | No child_process / fetch / cds binary |
| C9 | `pnpm typecheck` + package tests pass |
| C10 | Catalog + AGENTS.md updated to `partial`/`implemented` for sap-csn importer only |

## 6. Implementation order

1. CSN types + validate schema  
2. Parse/normalize definitions map  
3. Relationship extraction  
4. Persist/load/project  
5. Fixtures + tests  
6. Iteration evaluation JSON + report  

## 7. Exit language

- `CSN_SLICE_COMPLETE` — C1–C10 pass  
- `CSN_SLICE_PARTIAL` — core normalize works; projection/MCP deferred  
- `CSN_SLICE_BLOCKED` — security or graph-semantics regression  
