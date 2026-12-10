# Incremental intelligence orchestration (F14.6)

- **Package:** `@fssync/intelligence`
- **Artifact id:** `incremental-intelligence-refresh`
- **Schema version:** `1.0.0`
- **Mode:** Explicit caller-requested passive provider refresh (library API)
- **Does not:** claim React/Roslyn file-scoped analyzer incrementality, add MCP tools, wire CLI `refresh`, run watchers, execute cds/scanners, or fetch remote OData `$metadata`

## Purpose

Execute the authoritative F14.5 lifecycle plan as a **required-work projection**, then selectively:

1. Reuse NO_CHANGE / current provider snapshots
2. Re-import only providers whose content/config fingerprints drifted
3. Recompute the monolithic correlation snapshot only when required
4. Publish honest generation-consistency signaling (`coherent` / `partial` / `incomplete` / `failed`)

The F14.5 plan remains `executed: false`. Discovery still never auto-imports.

## Distinctions

| Concept | F14.6 meaning |
| --- | --- |
| Provider-level incremental refresh | Selective SARIF / CSN / OData reimport |
| Correlation-level recomputation | Full monolithic snapshot when required (not pair-level) |
| NO_CHANGE reuse | Zero importer + zero correlation invocations; fingerprint validation still runs |
| Full-project semantic analyzer execution | Unchanged — React/Roslyn remain project-scoped (F14-R7) |
| Unsupported file-level incremental analysis | Explicitly not claimed |

## Library API

```ts
import {
  refreshIncrementalIntelligence,
  projectIncrementalRefresh,
  PROVIDER_ORCHESTRATION_DEPENDENCIES,
} from '@fssync/intelligence';

const result = refreshIncrementalIntelligence({
  projectRoot,
  projectId,
  sourceSnapshotId,
  sourceSnapshotContentHash,
  config: {
    providers: {
      sarif: { artifactPaths: ['reports/example.sarif'] },
      'sap-csn': { artifactPath: 'model/bookshop.csn.json' },
      'sap-odata': { artifactPaths: ['srv/odata/metadata.xml'] },
    },
  },
});

// result.analysisCompleted === false
// result.analyzerIncrementalClaim === false
```

Use `dryRun: true` to assess + plan without import/correlate/persist.

## Refresh actions

`no-change` · `reuse` · `reimport` · `recorrelate` · `blocked` · `unsupported` · `skipped`

Planned work ≠ executed work. Invocation counts separate fingerprint validation from importer/correlation execution.

## Consistency and recovery

- Individual provider files use atomic rename; that is **not** multi-file transactional atomicity.
- Failed imports retain previous-valid snapshots.
- Provider success + correlation failure → `generationConsistency` is not `coherent`.
- Mixed-generation evidence must not be treated as fully current.

## Concurrency limitations

No distributed lock. Concurrent refreshes / input mutation during refresh are fail-safe via post-assessment fingerprints; callers should treat overlapping writers as unsupported. Readers may observe intermediate files between atomic renames of distinct providers.

## Security

Passive and local-first. Reuses existing containment, symlink, size, redaction, and project-identity checks. No network, cds, scanner, or subprocess execution by default.
