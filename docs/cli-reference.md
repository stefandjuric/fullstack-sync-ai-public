# CLI reference

Binary names: `fssync`, `fullstack-sync-ai` (same entry). Version: `0.1.0-preview.1`.

Controlled target execution remains **DISABLED_FOR_PUBLIC_ALPHA**. There is no `execute` command.

Global options commonly shared: `--project`, `--config`, `--format`, `--json`, `--force`, `--help`, `--version`.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success; `scan` with zero error findings; successful status/refresh/explain/impact |
| `1` | `scan` with ≥1 error findings; refresh partial failure; status reports CORRUPT/INCOMPATIBLE/BLOCKED |
| `2` | Usage error, missing/invalid config, OpenAPI/discovery failure, doctor failure, impact node not found, refresh `BLOCKED`, I/O |

---

## `init`

**Purpose:** Discover React/TypeScript + OpenAPI layout; write or preview `fssync.config.json`.

**Syntax:**

```bash
fssync init [--project <dir>] [--config <file>] [--dry-run] [--json] [--force]
```

| Argument | Required | Notes |
| --- | --- | --- |
| `--project` | No | Default: cwd |
| `--config` | No | Default: `fssync.config.json` relative to project |
| `--dry-run` | No | Preview discovery without writing |
| `--json` | No | JSON result |
| `--force` | No | Overwrite existing config |

**Configuration:** None required beforehand.

**Output:** Generated config text or JSON discovery result.

**Artifacts:** Writes `fssync.config.json` unless `--dry-run`.

**Example:**

```bash
fssync init --project ./my-app --dry-run
fssync init --project ./my-app
```

**Common errors / recovery:** Multiple frontend roots or OpenAPI candidates → exit `2` with listed paths; choose explicitly. Existing config without `--force` → refuse overwrite.

---

## `doctor`

**Purpose:** Verify Node.js, config schema, frontend root, OpenAPI parse, backend analyzer (including Roslyn/static subset), and MCP entry readiness.

**Syntax:**

```bash
fssync doctor [--project <dir>] [--config <file>] [--format console|json] [--debug]
```

| Argument | Required | Notes |
| --- | --- | --- |
| `--format` | No | `console` (default) or `json`; `--json` shorthand |
| `--debug` | No | Extended check metadata |

**Output:** Structured checks (`ok` / warning / error) and readiness summary.

**Artifacts:** None written.

**Exit:** `0` if `report.ok`; otherwise `2`.

**Example:**

```bash
fssync doctor --project ./my-app
fssync doctor --project ./my-app --format json --debug
```

**Common errors / recovery:** Missing config → run `init`. Invalid schema → fix fields. Missing OpenAPI → point `backend.openapi` at a local JSON file. Missing Roslyn DLL with `csharpAnalyzer=roslyn` → build analyzer or set `FSSYNC_CSHARP_ANALYZER` / switch to `auto` or `static-subset`.

---

## `scan`

**Purpose:** Compare frontend API calls with the local OpenAPI 3.x JSON contract. **Contract only** — does not write Living Documentation or Test Intelligence.

**Syntax:**

```bash
fssync scan [--project <dir>] [--config <file>] [--format console|json|markdown] [--output <file>]
```

| Argument | Required | Notes |
| --- | --- | --- |
| `--format` | No | Flag → config `output.format` → `console` |
| `--output` | No | Flag → config `output.path`; see V26 below |

**Configuration:** Valid `fssync.config.json` with readable frontend + OpenAPI.

**Output:** Console/JSON/Markdown report. Optional file write.

**Artifacts:** Optional report file only. Does **not** update `.fssync/`.

**Exit:** `0` if `summary.errors === 0`; `1` if errors > 0; `2` on config/I/O.

**Example:**

```bash
fssync scan --project ./my-app
fssync scan --project ./my-app --format json --output ./fssync-report.json
```

**Common errors / recovery:** Missing OpenAPI → export JSON locally. Stale contract → regenerate OpenAPI. `UNRESOLVED_CALL` is a **warning**, not a confirmed API defect.

### V26 — report output path containment (hardened in F13.1)

`--output` and config `output.path` must resolve **under `--project`**. Absolute paths and `..` traversal that escape the project root are rejected (exit `2`). Symlink escapes through existing ancestors are also rejected.

| Fact | Evidence |
| --- | --- |
| Lifecycle artifact paths | Fail closed under project root |
| Scan report output | Fail closed under project root (`resolveContainedPath`) |
| Classification | Prior absolute-escape behavior was a safety defect vs help text; **hardened** |
| Preferred form | Project-relative paths such as `./fssync-report.json` |

---

## `status`

**Purpose:** Inspect Living Documentation / Test Intelligence artifact availability and freshness. **Does not run analyzers** and does not modify files.

**Syntax:**

```bash
fssync status [--project <dir>] [--config <file>] [--format console|json]
```

**Output:** Availability states such as `AVAILABLE_CURRENT`, `AVAILABLE_STALE`, `MISSING`, `INCOMPATIBLE`, `CORRUPT`, `INCOMPLETE`, `BLOCKED`, plus capability flags including `controlledExecution: DISABLED_FOR_PUBLIC_ALPHA`.

**Artifacts:** Read-only under `.fssync/`.

**Exit:** `2` if config invalid; `1` if docs/TI CORRUPT|INCOMPATIBLE|BLOCKED; else `0`.

**Example:**

```bash
fssync status --project ./my-app --format json
```

**Recovery:** Missing/stale → `fssync refresh`. Corrupt/incompatible → refresh after fixing inputs; do not hand-edit artifacts casually.

---

## `refresh`

**Purpose:** Generate or refresh Living Documentation and Test Intelligence for MCP consumption.

**Syntax:**

```bash
fssync refresh [--project <dir>] [--config <file>] [--force] [--format console|json]
```

| Argument | Required | Notes |
| --- | --- | --- |
| `--force` | No | Refresh even when inventory hash matches |

**Artifact behavior:** Writes:

- `.fssync/documentation/current.json`
- `.fssync/documentation/associations.json`
- `.fssync/test-intelligence/current.json`
- `.fssync/lifecycle/manifest.json`

Does **not** write impact/gap/plan/generation/execution artifacts. Does **not** execute target tests.

**Preservation:** Approved requirements, human-defined features, and reviewed associations are preserved across refresh. Observations are never auto-approved as requirements.

**Reuse:** Matching source inventory hashes can return `NO_CHANGE` with **zero analyzer invocations**. Source changes require an explicit refresh (or `--force`).

**Exit:** `2` if `BLOCKED`; `1` if `!ok`; else `0`.

**Example:**

```bash
fssync refresh --project ./my-app
fssync refresh --project ./my-app --force --format json
```

---

## `intelligence` (F15.2)

**Purpose:** Passive SARIF / SAP CSN / multi-artifact OData discover, import, status, incremental refresh, and correlation. Does **not** replace docs/TI `status` / `refresh`.

**Syntax:**

```bash
fssync intelligence discover  [--project <dir>] [--config <file>] [--intelligence-config <file>] [--enable-discovery] [--format console|json]
fssync intelligence status    [--project <dir>] [--config <file>] [--format console|json]
fssync intelligence import    --provider sarif|sap-csn|sap-odata --artifact <path> [--artifact ...] [--correlate] [--project <dir>] [--format console|json]
fssync intelligence refresh   [--dry-run] [--force] [--provider <id>]... [--sarif <path>]... [--csn <path>] [--odata <path>]... [--skip-correlation|--correlate] [--enable-discovery] [--project <dir>] [--format console|json]
fssync intelligence correlate [--project <dir>] [--config <file>] [--format console|json]
```

**Optional config file:** `fssync.intelligence.json` (provider paths). Flags override file paths. `fssync.config.json` schema is unchanged.

**Side effects:**

| Subcommand | Writes |
| --- | --- |
| discover | none |
| status | none |
| import | `.fssync/intelligence/providers/{sarif,sap-csn,sap-odata}/…` |
| refresh | provider snapshots + lifecycle when not `--dry-run` |
| correlate | `.fssync/intelligence/providers/correlation/…` |

**Guarantees:** Never executes scanners, `cds`, or live `$metadata`. Discovery never auto-imports. MCP inventory remains 19; `includeIntelligence` stays opt-in.

**Example:**

```bash
fssync intelligence discover --project ./my-app --enable-discovery --format json
fssync intelligence import --project ./my-app --provider sap-odata --artifact odata/a.xml --artifact odata/b.xml
fssync intelligence refresh --project ./my-app --dry-run
fssync intelligence refresh --project ./my-app
fssync intelligence correlate --project ./my-app --format json
```

---

## `explain`

**Purpose:** Explain finding rule IDs and topics (`supported`, `exit-codes`, `modes`).

**Syntax:**

```bash
fssync explain [<ruleId|topic>] [--format console|json]
```

**Example:**

```bash
fssync explain ENDPOINT_NOT_FOUND
fssync explain supported
fssync explain exit-codes
```

**Exit:** `0` when found; `2` for unknown topic.

---

## `impact`

**Purpose:** Walk static dependents of a graph node or API operation. Reachability is **not** a runtime or breakage prediction.

**Syntax:**

```bash
fssync impact (--node <id> | --operation "<METHOD /path>") \
  [--project <dir>] [--config <file>] \
  [--relation semantic|module|all] [--depth <n>] [--limit <n>] [--format console|json]
```

| Argument | Required | Notes |
| --- | --- | --- |
| `--node` or `--operation` | Exactly one | Operation example: `"GET /api/users"` |
| `--relation` | No | Default `all` |
| `--depth` | No | Default `5` |
| `--limit` | No | Default `50` |

**Artifacts:** Builds the dependency graph live; does not require `refresh` (and does not write `.fssync/`).

**Exit:** `0` if found; `2` if not found / bad args / missing config.

**Example:**

```bash
fssync impact --project ./my-app --operation "GET /api/users"
fssync impact --project ./my-app --node <graph-node-id> --relation semantic --depth 4
```

**Caveat:** Absence of listed dependents (`NO_IMPACT_IDENTIFIED` style outcomes) does **not** mean a change is safe.

---

## `mcp`

**Purpose:** Start the local MCP stdio server with **19** production tools.

**Syntax:**

```bash
fssync mcp [--experimental-tools]
```

| Argument | Required | Notes |
| --- | --- | --- |
| `--experimental-tools` | No | Also `FSSYNC_MCP_EXPERIMENTAL_TOOLS=1` — registers opt-in `analyze_api_change` |

**Output:** MCP protocol on stdout; diagnostics on stderr. No default report write.

**Example:**

```bash
fssync mcp
fssync-mcp
```

See [mcp-integration.md](mcp-integration.md).

---

## Command distinctions

| Concern | Command |
| --- | --- |
| Contract findings | `scan` / MCP `scan_project` |
| Living Docs + Test Intelligence | `refresh` |
| Freshness without analysis | `status` |
| Passive SARIF/CSN/OData intelligence | `intelligence …` |
| MCP questions over docs/TI | Prior `refresh` required |
| MCP `includeIntelligence` context | Prior `intelligence import/refresh` + opt-in flag |
| Static blast radius | `impact` / MCP `get_change_impact` |

Typical workflow:

```bash
fssync init --project <dir>
fssync doctor --project <dir>
fssync scan --project <dir>
fssync refresh --project <dir>
fssync status --project <dir>
fssync intelligence refresh --project <dir>
fssync intelligence status --project <dir>
fssync mcp
```
