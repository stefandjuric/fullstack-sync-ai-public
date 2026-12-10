# Cross-provider correlation (F14.4)

- **Package:** `@fssync/intelligence`
- **Provider id:** `cross-provider-correlation`
- **Provider version:** `0.1.0`
- **Artifact schema:** `1.0.0`
- **Mode:** Passive local correlation over persisted provider snapshots + read-only evidence inputs

## Purpose

Produce deterministic evidence-backed correlation records across passive intelligence providers without mutating the dependency graph, executing CAP/cds, fetching OData, or auto-approving Living Documentation.

Persisted path:

```text
.fssync/intelligence/providers/correlation/current.json
```

## Library API

```ts
import {
  correlateProviders,
  persistCorrelationSnapshot,
  loadCorrelationSnapshot,
  projectCorrelation,
} from '@fssync/intelligence';
```

## Implemented pairs

| Pair | Behavior |
| --- | --- |
| CSN ↔ SARIF | Exact unique source-range; multi-entity files ambiguous; missing locs unresolved |
| CSN ↔ OpenAPI | Exact via unique operationId/hooks; path heuristics inferred only |
| CSN ↔ handler symbols | Name hints → inferred/ambiguous/unresolved (never registration proof) |
| CSN ↔ docs | Association **proposals** only (`reviewStatus: suggested`) |
| CSN ↔ Test Intelligence | Proposals with `satisfactionClaim: 'unverified'` |
| CSN ↔ Fiori | Identity hooks only (`sap-fiori-importer` unsupported) |

## Non-claims

- Heuristic OpenAPI path similarity ≠ active HTTP endpoint
- Handler name match ≠ CAP event registration
- Docs proposal ≠ approved requirement satisfaction
- Test link ≠ coverage or execution success
- Correlations are **not** dependency-graph edges

## CLI / MCP

Not wired. Library API only.
