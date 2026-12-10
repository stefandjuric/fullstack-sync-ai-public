# SAP CAP CSN passive importer

- **Package:** `@fssync/intelligence`
- **Provider id:** `sap-csn`
- **Provider version:** `0.1.0`
- **Artifact schema:** `1.0.0`
- **Mode:** Local compiler-produced CSN JSON import only (no `cds` execution)

## Purpose

Normalize supported SAP CAP CSN definitions into evidence-backed `imported-tool-claim` semantic-model snapshots. Associations and compositions remain **semantic model relationships**. They are **not** inserted into the application dependency graph.

Persisted path:

```text
.fssync/intelligence/providers/sap-csn/current.json
```

## Library API

```ts
import {
  assessCsnProviderReadiness,
  importCsnArtifact,
  validateCsnImportSnapshot,
  persistCsnImportSnapshot,
  loadCsnImportSnapshot,
  projectCsnModel,
  formatCsnProjectionReport,
} from '@fssync/intelligence';
```

### Import request (minimum)

- `projectRoot`, `projectId`
- `artifactPath` — single project-relative CSN JSON path
- `sourceSnapshotId`
- optional `sourceSnapshotContentHash`, `inventory`, `annotationAllowlist`, `maxBytes`, `limits`, `nowIso`

### Supported constructs (bounded)

- Explicitly represented namespaces / contexts
- Entities, elements, keys, nullability, length/precision/scale when present
- Associations and compositions with cardinality and resolved/unresolved targets
- Services, projections, unbound and bound actions/functions
- Allowlisted annotations only (omit + count others)

### Explicit non-claims

This importer does **not** prove:

- An active HTTP / OData endpoint
- Deployed CAP runtime behavior
- Authorization enforcement
- Database constraint enforcement
- Complete SAP CAP / every CSN dialect compatibility

Do not invoke `cds`, `cds build`, `cds serve`, or load `@sap/cds`.

## Security

Path/symlink containment, size and depth caps, unsafe-key rejection, annotation redaction, fail-closed malformed/oversized inputs. Failed imports must not overwrite a previous valid snapshot when persistence is skipped or aborted.

## CLI / MCP

Not wired in F14.3. Library API only. Cross-provider correlation is deferred to F14.4.

## Specs

- `docs/specifications/f14-3-sap-csn-implementation-specification.md`
- `docs/specifications/f14-sap-csn-reference-slice.md`
- `docs/iterations/f14-3-sap-csn-implementation-report.md`
