# SARIF passive importer

- **Package:** `@fssync/intelligence`
- **Provider id:** `sarif`
- **Provider version:** `0.1.0`
- **Artifact schema:** `1.0.0`
- **Mode:** Local JSON import only (no scanner execution)

## Purpose

Normalize OASIS SARIF 2.1.0 reports into evidence-backed `imported-tool-claim` findings with conservative source correlation and atomic persistence under:

```text
.fssync/intelligence/providers/sarif/current.json
```

## Library API

```ts
import {
  assessProviderReadiness,
  importSarifArtifact,
  validateSarifImportSnapshot,
  persistSarifImportSnapshot,
  loadSarifImportSnapshot,
  projectSarifFindings,
  formatSarifProjectionReport,
} from '@fssync/intelligence';
```

### Import request (minimum)

- `projectRoot`, `projectId`
- `artifactPaths` — project-relative or contained paths
- `sourceSnapshotId`
- optional `sourceSnapshotContentHash`, `inventory` (files + optional symbol spans), `uriBaseOverrides`, `limits`

### Important semantics

- Detection ≠ completed analysis (`assessProviderReadiness` never sets `analysis-completed`).
- Missing `results` ⇒ `RESULTS_ABSENT` diagnostic — **not** a clean bill of health.
- Suppressed results remain findings with suppression metadata — **not** resolved.
- `pass` / `informational` / `notApplicable` kinds are preserved — **not** confirmed defects.
- Freshness stays `unknown` without matching inventory/content hashes.

## Security

No network, no child processes, no remote URI fetch, path/symlink containment, size and cardinality caps, message redaction via `@fssync/core`.

## CLI / MCP

Not wired in F14.2. Use the library API from tests or future F14.4 lifecycle/MCP work.

## Specs

- `docs/specifications/f14-sarif-reference-slice.md`
- `docs/specifications/f14-2-implementation-specification.md`
- `docs/iterations/f14-2-intelligence-foundation-sarif-report.md`
