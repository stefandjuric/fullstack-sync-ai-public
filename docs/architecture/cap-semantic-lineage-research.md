# F15.4 — Authentic CSN semantic evidence research

- **Date:** 2026-12-13
- **Toolchains inspected:** CDS Compiler via CAP cds-v9 / cds-v10 provisioned Bookshop + procurement corpora (inferred CSN).

## Surviving compiler fields (ordinary inferred CSN)

| Evidence | Survives? | Notes |
| --- | --- | --- |
| `includes` | Yes | Aspect/entity names (short or FQN); elements flattened into consumer |
| `kind: aspect` | Yes | `cuid`, `managed`, `sap.common.CodeList`, … |
| `kind: type` + `type` | Yes | Reusable aliases (`Money`, `Currency`, …) |
| `projection.from.ref` | Yes | Array of FQN segments (often one dotted string) |
| `projection.columns` | Yes | `*`, `{ref, as}`, excluding |
| Association `target` | Yes | Service projections often redirect targets without a `redirected` keyword |
| `$location` | Partial | Present when compiler/enrichment supplies it; incomplete for library aspects |
| `kind: extend` | Rare | Extends usually merged; source `extend`/`annotate` needed for contribution evidence |
| Annotation provenance | Partial | Values retained on targets; separate annotate files need source index |

## Does not survive as explicit provenance

- Complete original declaration vs include contribution markers per element
- CAP mixin precedence / override order
- Join/union query graphs as simple `from` strings
- Handler semantics, CQL/CQN ASTs, effective authorization

## Architecture choice

**Hybrid D′:** passive CSN fields + F15.3.1 CDS source index (`extend`/`annotate`) + optional enriched locations. Lineage stored as CSN-local edges — not `@fssync/graph` schema 1.1.0 edges.
