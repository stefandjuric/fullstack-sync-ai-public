# Provider discovery and lifecycle

- **Package:** `@fssync/intelligence`
- **Artifact id:** `provider-lifecycle`
- **Schema version:** `1.0.0`
- **Persisted path:** `.fssync/intelligence/lifecycle/current.json`
- **Mode:** Passive discovery + readiness/lifecycle projection (no automatic import or tool execution)

## Purpose

Unify Discover → Plan → Collect → Validate → Normalize → Correlate → Persist → Project **signaling** across passive intelligence providers.

Detection of an artifact **never** implies:

- Analysis completed
- Passive import completed
- Correlation current
- Evidence projected for agents

## Distinctions

| Concept | Meaning in F14.5 |
| --- | --- |
| Artifact discovery | Bounded filesystem candidate detection |
| Passive artifact import | Caller-requested SARIF/CSN import (existing F14.2/F14.3 APIs) |
| Persisted provider evidence | `.fssync/intelligence/providers/{sarif,sap-csn,correlation}/current.json` |
| Correlation | F14.4 `correlateProviders` evidence links |
| Current vs stale | Fingerprint / inventory hash comparison — not mtime-only |
| Incremental orchestration (F14.6) | Explicit `refreshIncrementalIntelligence` executes required imports from this plan |
| Future capabilities | Fiori importer, MCP/CLI wiring, F14.7 agent context |

## Library API

```ts
import {
  assessProviderLifecycle,
  discoverProviderArtifacts,
  persistProviderLifecycleStatus,
  loadProviderLifecycleStatus,
  projectProviderLifecycle,
  PROVIDER_READINESS_CATALOG,
} from '@fssync/intelligence';
```

### Optional configuration (non-mandatory)

```json
{
  "providers": {
    "sarif": { "artifactPaths": ["reports/example.sarif"] },
    "sap-csn": { "artifactPath": "model/bookshop.csn.json" },
    "sap-odata": { "artifactPaths": ["srv/odata/metadata.xml"] },
    "openapi-cap": { "artifactPaths": ["gen/api/openapi.json"] }
  },
  "discoveryRoots": ["reports", "model", "gen"],
  "limits": {
    "maxDepth": 8,
    "maxExaminedPaths": 5000,
    "maxCandidates": 64,
    "maxBytesPerFile": 8388608,
    "maxAggregateBytes": 33554432
  }
}
```

When multiple valid candidates exist, discovery reports them and the lifecycle plan requires explicit configuration. It does **not** silently pick one.

## Supported discovery candidates

| Kind | Status |
| --- | --- |
| SARIF (`.sarif`, `.sarif.json`) | Discover + existing passive import |
| CSN JSON (`.csn.json`, `.csn`) | Discover + existing passive import |
| Correlation snapshots | Freshness inspection only |
| OData metadata XML | Discovery-only |
| CAP-generated OpenAPI JSON/YAML | Discovery-only (reuse `@fssync/openapi`) |
| Fiori | Hook-only — no discovery/import |

## Hard non-goals

- No scanner / `cds` / package-script / target-test execution
- No live `$metadata` fetch
- No OData or Fiori importer implementation in F14.5
- No new MCP tools
- No CLI `refresh` wiring
- No dependency-graph mutation
- No SQLite / background scheduler

## Security

Path containment, symlink escape rejection, size/depth/candidate budgets, redacted projections, corrupt/incompatible snapshot classification, previous-valid retention on interrupted persist.

## Specs

- `docs/specifications/f14-5-provider-discovery-lifecycle-specification.md`
- `docs/specifications/f14-5x-odata-metadata-importer-specification.md` (follow-up, not implemented)
- `docs/iterations/f14-5-provider-discovery-lifecycle-report.md`
