# Passive OData V4 metadata importer

- **Package:** `@fssync/intelligence`
- **Provider id:** `sap-odata`
- **Provider version:** `0.1.0`
- **Artifact schema:** `1.0.0`
- **Mode:** Local OData V4 / V4.01 CSDL XML (EDMX) import only
- **XML parser:** `fast-xml-parser@5.12.1` (MIT) with `processEntities: false` plus fail-closed DOCTYPE/XXE/XInclude pre-scan

## Purpose

Normalize supported OData metadata into `imported-tool-claim` semantic evidence and correlate with SAP CSN using F14.4 infrastructure.

Persisted path:

```text
.fssync/intelligence/providers/sap-odata/current.json
```

## Library API

```ts
import {
  importODataArtifact,
  persistODataImportSnapshot,
  loadODataImportSnapshot,
  projectODataModel,
  correlateProviders,
} from '@fssync/intelligence';
```

Discovery (F14.5) never auto-imports. Callers must select an explicit artifact path.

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

## Specs

- `docs/specifications/f14-5x-odata-metadata-importer-specification.md`
- `docs/iterations/f14-5-1-odata-metadata-importer-report.md`
