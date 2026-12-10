# F14.5.1 — Passive OData Metadata Importer Report

- **Date:** 2026-12-10
- **Branch:** `feature/f14-odata-metadata-importer`
- **Base public develop:** `2c2557e5368eb4e53a52aa021b1f8ac22c0fb268`
- **Verdict:** `F14_5_1_ODATA_METADATA_IMPORTER_COMPLETE`
- **Full regression:** 924 passed, 0 failed, 1 skipped (105 files); +16 vs 908 baseline
- **OSS default branch:** `develop` (OSS.3 blocker closed → `F14_OSS_3_PUBLICATION_COMPLETE`)
- **F14.5 preserved:** discovery/lifecycle A1–A15; 908 baseline before this slice

## XML parser

| Item | Value |
| --- | --- |
| Dependency | `fast-xml-parser@5.12.1` |
| License | MIT (Apache-2.0 compatible) |
| Config | `processEntities: false` |
| Extra | Fail-closed pre-scan rejects DOCTYPE/DTD/XXE/XInclude/custom entities |

## Supported metadata

OData V4.0 and V4.01 EDMX subset: schemas, aliases, entity/complex/enum types, keys, properties, collections, containers, entity sets, singletons, navigation + bindings, bound/unbound actions/functions with overload signatures, imports.

Rejected: V2/V3, live `$metadata`, JSON CSDL, vocabulary evaluation.

## Constructs

Implemented as listed above. Unsupported schema children recorded explicitly. Annotations omitted/counted, not evaluated.

## Non-claims

`runtimeProven: false` always. No runtime endpoint, CAP execution, auth, or Fiori claims.

## Correlation

New relationship types: `csn-odata-entity-set|entity-type|operation|navigation`. Exact requires qualified identity or CAP `*.Service.Entity` ↔ `Service.Entity`. Short-name alone never exact.

## Lifecycle

`sap-odata` catalog status → implemented + passive import. Fingerprint drift invalidates correlation freshness without touching unrelated providers.

## Deliverables

Acceptance/accuracy/security/correlation/performance/regression JSON under `docs/iterations/f14-5-1-*`.

## Next

F14.6 incremental intelligence orchestration per `docs/specifications/f14-6-incremental-intelligence-specification.md` — not implemented here.
