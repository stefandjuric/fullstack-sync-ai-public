# Passive OData V4 metadata importer

- **Package:** `@fssync/intelligence`
- **Provider id:** `sap-odata`
- **Provider version:** snapshot `0.1.0` / inventory `0.2.0`
- **Artifact schema:** per-artifact `1.0.0`; inventory `1.1.0` (F15.1)
- **Mode:** Local OData V4 / V4.01 CSDL XML (EDMX) import only
- **XML parser:** `fast-xml-parser@5.12.1` (MIT) with `processEntities: false` plus fail-closed DOCTYPE/XXE/XInclude pre-scan

## Purpose

Normalize supported OData metadata into `imported-tool-claim` semantic evidence and correlate with SAP CSN using F14.4 infrastructure.

Persisted paths (F15.1 multi-artifact):

```text
.fssync/intelligence/providers/sap-odata/inventory.json
.fssync/intelligence/providers/sap-odata/artifacts/<artifactId>/current.json
.fssync/intelligence/providers/sap-odata/current.json   # legacy mirror of last upserted artifact
```

`artifactId` is derived from the project-relative POSIX path (not the service short name). Multiple schemas/containers inside one EDMX remain one artifact. Multiple service EDMX files are distinct inventory entries.

## Library API

```ts
import {
  importODataArtifact,
  importODataArtifacts,
  persistODataImportSnapshot,
  loadODataImportSnapshot,
  loadODataArtifactInventory,
  projectODataModel,
  correlateProviders,
} from '@fssync/intelligence';
```

Discovery (F14.5) never auto-imports. Callers must select explicit artifact path(s). Multiple configured `artifactPaths` are authorized; multiple discovered-only candidates still refuse silent selection.

## Supported

- EDMX Version `4.0` and `4.01` (V4 subset)
- Schemas, aliases, entity types, complex types, enum type presence
- Keys (including composite), properties, collections, nullability, MaxLength/Precision/Scale
- Entity containers, entity sets, singletons
- Navigation properties and bindings
- Bound/unbound actions and functions with overload signatures
- Action/function imports

## Explicit non-claims

Imported metadata does **not** prove:

- Runtime OData availability
- Deployed HTTP endpoints
- CAP service execution
- Authorization enforcement
- Business rule satisfaction
- Fiori runtime behavior

## Unsupported / rejected

- OData V2 / V3 metadata (not silently parsed as V4)
- Live `$metadata` fetch
- JSON CSDL
- Full vocabulary / annotation evaluation
- DOCTYPE, DTD entities, XXE, XInclude, remote schema resolution

## Multi-service behavior (F15.1)

- Explicit multi-import via `importODataArtifacts` or orchestration with configured/selected path arrays
- Selective fingerprint refresh reimports only changed artifacts
- Correlation loads all current inventory snapshots; short names alone never establish exact matches
- Context loader projects per-artifact provenance (`artifactId` / `artifactPath`) and keeps independently current services when aggregate freshness is mixed
- No live `$metadata`, no cross-file remote schema linking, no new MCP tools, no CLI yet (F15.2)

## Specs

- `docs/specifications/f14-5x-odata-metadata-importer-specification.md`
- `docs/specifications/f15-1-multi-service-odata-specification.md`
- `docs/iterations/f14-5-1-odata-metadata-importer-report.md`
- `docs/iterations/f15-1-multi-service-odata-report.md`
