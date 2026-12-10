# Intelligence CLI quickstart (verified)

Passive SARIF, SAP CSN, and multi-artifact OData intelligence without custom TypeScript scripts.

## Capability channels (do not mix)

| Channel | What you get |
| --- | --- |
| Published npm `fullstack-sync-ai@0.1.0-alpha.1` (tag `alpha`) | Public alpha surface **before** F15.2 intelligence CLI. Do **not** expect `fssync intelligence …` there until a newer publish. |
| Public `develop` (source) | Full F15.2+ CLI after merge. Build with `pnpm install && pnpm build`. |
| Local preview package `0.1.0-preview.1` | Unpublished developer preview from `pnpm pack:preview`. This quickstart was verified against that tarball. |

Do not instruct teammates to `npm install fullstack-sync-ai@…` for intelligence CLI until an npm version that includes F15.2 is published.

## Runtime prerequisites

- Node.js ≥ 22
- For ASP.NET / Roslyn contract scans: .NET SDK able to source-build the bundled analyzer (unchanged from existing CLI)
- Local artifact files only — no `cds` compile, no live `$metadata` fetch

## Install from preview package (verified)

```bash
pnpm pack:preview
# → .local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz

mkdir /tmp/fssync-preview && cd /tmp/fssync-preview
npm init -y
npm install /path/to/fullstack-sync-ai-0.1.0-preview.1.tgz --ignore-scripts
npx fssync --help
```

Bins: `fssync`, `fullstack-sync-ai`, `fssync-mcp`.

## Project init

```bash
npx fssync init --project /path/to/app
npx fssync doctor --project /path/to/app --format json
```

Optional provider path file (`fssync.intelligence.json`):

```json
{
  "providers": {
    "sarif": { "artifactPaths": ["reports/example.sarif"] },
    "sap-csn": { "artifactPath": "model/app.csn.json" },
    "sap-odata": {
      "artifactPaths": [
        "odata/CatalogService.edmx.xml",
        "odata/AdminService.edmx.xml"
      ]
    }
  },
  "enableAutomaticDiscovery": false
}
```

## Discover → import → correlate → status

```bash
npx fssync intelligence discover --project /path/to/app --format json
npx fssync intelligence import --project /path/to/app --provider sarif --artifact reports/example.sarif --format json
npx fssync intelligence import --project /path/to/app --provider sap-csn --artifact model/app.csn.json --format json
npx fssync intelligence import --project /path/to/app --provider sap-odata \
  --artifact odata/CatalogService.edmx.xml \
  --artifact odata/AdminService.edmx.xml \
  --format json
npx fssync intelligence correlate --project /path/to/app --format json
npx fssync intelligence status --project /path/to/app --format json
```

Discovery never imports. Multi-artifact OData requires repeated `--artifact` (or configured `artifactPaths`).

## Dry-run and incremental refresh

```bash
npx fssync intelligence refresh --project /path/to/app --dry-run --format json
npx fssync intelligence refresh --project /path/to/app --format json
```

Dry-run must not change `.fssync/intelligence/**` or project config. After changing one EDMX, refresh again (optionally pass `--odata` paths explicitly), then:

```bash
npx fssync intelligence correlate --project /path/to/app --format json
```

If correlation freshness stays `stale` after a selective OData change, provider generation hashes may diverge; run a full refresh (or `--force`) before treating correlation as current. CSN/OData evidence remains usable.

## MCP (opt-in intelligence)

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "npx",
      "args": ["fssync-mcp"],
      "cwd": "/path/to/app"
    }
  }
}
```

Use the installed package’s `fssync-mcp` binary in Cursor/`mcp.json`. Nineteen production tools. `get_task_context` keeps `includeIntelligence` **off** by default; pass `includeIntelligence: true` only when you want CLI-prepared SARIF/CSN/OData/correlation evidence.

## Trust markers

Imported evidence is `imported-tool-claim` / unverified. Expect `runtimeProven: false`, `analysisCompleted: false`, and untrusted-source notes in MCP payloads.
