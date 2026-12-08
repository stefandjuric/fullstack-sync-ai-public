# F14 — SAP CAP CSN Passive Importer Reference Slice

- **Status:** Implementation-ready specification
- **Target iteration:** F14.3 (contracts shared with F14.2)
- **Mode:** Artifact importer only
- **Format:** Compiler-produced CSN JSON (CDS Schema Notation)

## 1. Objective

Ingest a compiler-emitted CSN document as a bounded domain-model projection for future CAP handler, OData, and Fiori correlation — without implementing a CDS compiler or loading CAP application modules.

## 2. In scope

- Namespaces / definitions map
- Entity definitions, elements, types
- Associations and compositions
- Services and projections
- Actions and functions
- Selected annotations (allowlisted)
- Qualified model identity
- Source location fields when present
- Unsupported construct markers
- Correlation hooks to future OData/Fiori providers

## 3. Out of scope

- Running `cds`, `cds build`, `cds serve`, or project hooks
- `require()` / dynamic import of CAP modules
- Compiling `.cds` sources inside fssync
- Claiming license clearance for `@sap/cds` redistribution
- Writing CSN entities into dependency-graph default traversal
- Live ABAP/RAP connectors

## 4. Input contract

```text
IntelligenceCsnImportRequest
  projectRoot: path
  artifactPath: path            # single CSN JSON for v1
  sourceSnapshotId: string
  sourceSnapshotContentHash?: string
  maxBytes: number
  annotationAllowlist: string[] # e.g. [@title, @readonly, @Common.*, @UI.*] patterns
```

CSN must be user-supplied (checked-in or build output path). fssync does not produce it.

## 5. Normalization model

```text
CsnImportSnapshot
  schemaVersion: "1.0.0"
  providerId: "sap-csn"
  providerVersion: string
  projectId: string
  sourceSnapshotId: string
  artifactHash: sha256
  modelIdentity: { namespaces: string[], definitionCount: number, contentHash: string }
  definitions: CsnDefinition[]
  relationships: CsnRelationship[]  # assoc/composition as model relations (not graph DEPENDS_ON)
  diagnostics: ProviderDiagnostic[]
  completeness: "complete" | "partial" | "failed"
  unsupported: { qualifiedName, reason }[]
  claimClass: "imported-tool-claim"  # model excerpt from compiler artifact
```

### Definition kinds

Map CSN `kind` / structural shapes into:

- `namespace`
- `entity`
- `type`
- `element` (owned by parent entity/type)
- `association` | `composition`
- `service`
- `projection` / `view` (as declared)
- `action` | `function`
- `annotation-application` (allowlisted only)
- `other-unsupported`

### Qualified identity

Canonical id: `csn:<qualifiedName>` where qualifiedName is the CSN definitions key (e.g. `my.bookshop.Books`).

Elements: `csn:<entityQualifiedName>.elements.<elementName>`.

Actions/functions: `csn:<serviceOrEntity>.actions.<name>` / `.functions.<name>` (adjust to actual CSN shape; record raw path used).

**Local names never define identity.**

### Associations / compositions

Emit model relationships:

- `type`: `associates` | `composes`
- `from` / `to` qualified names
- `cardinality` when present
- `on` condition opaque string (untrusted)

These must **not** be inserted as `@fssync/graph` `DEPENDS_ON` / `CALLS` edges.

### Annotations

Persist only allowlisted keys. Values treated as untrusted JSON scalars/objects with depth/size caps. Unknown annotations counted in omissions.

### Source locations

If CSN includes `$location` / file/line (dialect-dependent):

- Normalize to project-relative path when inside root
- Else mark `source-location-missing`

Do not invent locations from qualified names.

## 6. Unsupported constructs

Examples to mark explicitly (non-exhaustive):

- Unresolved `type` refs outside document
- Aspects / extend mixed forms not yet modeled
- i18n binding objects beyond allowlist
- Runtime-only extensions

Prefer `unsupported` entries over dropping silently.

## 7. Correlation plan (future providers)

| Future provider | Correlation keys |
| --- | --- |
| CAP handlers (Node/Java) | service/entity qualified names + action names |
| OData `$metadata` | EntitySet ↔ entity qualified name; action imports |
| Fiori / UI5 | `manifest.json` dataSources + annotation targets ↔ CSN services/entities |
| OpenAPI (CAP) | path templates ↔ bound/unbound operations |

Correlation outcomes follow the canonical identity ADR (`exact` only with qualified names + kind).

## 8. Snapshot compatibility

Same as SARIF slice: project id, optional content hash freshness, schema version. Stale CSN vs current source inventory → `AVAILABLE_STALE` with explicit warning. Missing `.cds` sources does not invalidate CSN import but marks location correlation unresolved.

## 9. Partial / malformed

| Case | Behavior |
| --- | --- |
| Invalid JSON | failed; retain prior |
| Missing `definitions` | failed |
| Oversized | rejected |
| Some definitions unsupported | partial; import supported subset |
| Circular associations | keep both ends; diagnostic if expansion needed |

## 10. Persistence

`.fssync/intelligence/providers/sap-csn/current.json`

Cache key: provider version + artifact hash + annotation allowlist hash + schema version + snapshot hash.

## 11. License / compiler note

Using **user-produced CSN JSON** is an artifact ingest problem. Bundling or invoking `@sap/cds` / proprietary compilers requires **separate license and redistribution review** before managed-tool mode. Catalog status remains `license review: needed`.

## 12. Acceptance tests

1. Sample bookshop-like CSN → entities/elements/services extracted with qualified ids
2. Association/composition relationships recorded without graph edge mutation
3. Annotation allowlist drops non-allowed keys with omission count
4. Missing locations → `source-location-missing`
5. Unsupported kind listed under `unsupported`
6. Path escape rejected
7. No `cds` binary invocation / no dynamic import of project modules
8. Idempotent re-import same artifact hash → stable ids

## 13. Ownership

- Spec owner: F14.1
- Implementation: F14.3 using F14.2 provider contracts
- Must not depend on `@fssync/test-execution`
