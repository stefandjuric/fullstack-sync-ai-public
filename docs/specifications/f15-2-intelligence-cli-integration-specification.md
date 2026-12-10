# F15.2 — Intelligence CLI Integration

- **Status:** Implementation specification
- **Depends on:** F15.1 multi-artifact OData inventory, F14.5 lifecycle, F14.6 orchestration, F14.7 context
- **Does not authorize:** npm release, new MCP tools, automatic provider / `cds` / `$metadata` execution

## Objective

Expose existing passive intelligence library capabilities through an explicit, local-first CLI workflow so developers can prepare SARIF, CSN, and multi-artifact OData intelligence without custom scripts.

## Command surface (chosen after CLI inspection)

Existing `status` / `refresh` remain Living Documentation + Test Intelligence only.

New command group (does not invent unrelated top-level verbs):

```text
fssync intelligence discover  [--project] [--config] [--enable-discovery] [--format console|json]
fssync intelligence status    [--project] [--config] [--format console|json]
fssync intelligence import    --provider sarif|sap-csn|sap-odata --artifact <path> [--artifact ...]
                              [--correlate] [--project] [--config] [--format console|json]
fssync intelligence refresh   [--dry-run] [--force]
                              [--provider sarif|sap-csn|sap-odata]...
                              [--sarif <path>]... [--csn <path>] [--odata <path>]...
                              [--skip-correlation | --correlate]
                              [--enable-discovery] [--project] [--config] [--format console|json]
fssync intelligence correlate [--project] [--config] [--format console|json]
```

Optional provider path file (not `fssync.config.json`):

```text
fssync.intelligence.json
```

Shape:

```json
{
  "providers": {
    "sarif": { "artifactPaths": ["reports/example.sarif"] },
    "sap-csn": { "artifactPath": "model/bookshop.csn.json" },
    "sap-odata": { "artifactPaths": ["odata/CatalogService.edmx.xml", "odata/AdminService.edmx.xml"] }
  },
  "enableAutomaticDiscovery": false
}
```

CLI flags override file paths. Discovery never auto-imports.

## Behavior map

| Subcommand | Library API | Side effects |
| --- | --- | --- |
| discover | `assessProviderLifecycle` / discovery | none (read-only) |
| status | load SARIF/CSN/OData inventory + correlation + lifecycle | none |
| import | `importSarifArtifact` / `importCsnArtifact` / `importODataArtifacts` + persist | writes provider snapshots only |
| refresh | `refreshIncrementalIntelligence` | dry-run: none; else selective persist |
| correlate | `correlateProviders` + persist | writes correlation snapshot |

## Constraints

- Passive and local-first only
- No new MCP tools; inventory remains 19
- `includeIntelligence` remains opt-in / default off
- Preserve F15.1 OData inventory schema 1.1.0 and snapshot 1.0.0
- Controlled execution remains disabled for public alpha

## Out of scope

- Live OData connectors
- Pair-level incremental correlation
- SQLite / second retrieval engine
- Graph / BM25 schema changes
- Deep SAP semantic expansion
