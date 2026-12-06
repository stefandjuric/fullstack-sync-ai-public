# Troubleshooting

Guidance uses verified CLI recovery actions. Prefer `doctor`, `status`, and `refresh` over speculative fixes. Do not disable security controls broadly.

## Installation failure

**Symptoms:** `npm install` fails on the local `.tgz`.

**Actions:**

1. Confirm Node.js `>=22` (`node -v`).
2. Verify tarball SHA-256 matches `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`.
3. Retry with `--ignore-scripts --no-fund --no-audit` and an isolated npm cache.
4. Ensure `NODE_PATH` is unset and you are not installing into the development monorepo’s `node_modules` by accident.
5. Confirm network access to the public npm registry for declared dependencies (`typescript`, `ts-morph`, `zod`, `@modelcontextprotocol/server`). Offline install without a populated cache is expected to fail (F11.5 `BLOCKED_DEPENDENCY`).

## Missing npm dependencies

After install, `fssync` / `fssync-mcp` missing:

```bash
ls node_modules/.bin/fssync node_modules/.bin/fssync-mcp
./node_modules/.bin/fssync --version
```

Reinstall the tarball if bins are absent.

## Unsupported Node version

`engines.node` requires `>=22`. Upgrade Node, then reinstall.

## Missing .NET prerequisites / analyzer DLL

**Symptoms:** Doctor errors when `backend.csharpAnalyzer=roslyn` or ASP.NET analysis requests Roslyn.

**Actions:**

1. Install .NET SDK ≥ 8.
2. Build `tools/csharp-analyzer` (`dotnet restore` && `dotnet build -c Release`).
3. Export `FSSYNC_CSHARP_ANALYZER` to the Release DLL path.
4. Or set `backend.csharpAnalyzer` to `auto` (explicit static-subset fallback) or `static-subset`.

Missing required Roslyn binary **fails closed** — it does not silently pretend Roslyn succeeded.

## Invalid project configuration

```bash
fssync doctor --project <dir> --format json --debug
fssync init --project <dir> --dry-run
```

Fix schema fields against `schemas/fssync.config.schema.json`. Ambiguous discovery → pick explicit paths (exit `2`).

## Missing OpenAPI specification

Point `backend.openapi` at a local OpenAPI **3.x JSON** file. Convert YAML / Swagger 2.0 beforehand. The tool never fetches remote OpenAPI URLs.

## Missing artifacts

MCP docs/TI tools return `*_UNAVAILABLE` / status `MISSING`.

```bash
fssync refresh --project <dir>
fssync status --project <dir> --format json
```

Scanner-only tools still need `scan_project` (or CLI `scan` is independent of MCP session state — MCP scan cache is process-local).

## Stale artifacts

Status/MCP report `AVAILABLE_STALE` / `STALE` / `requiredRefresh: true` after source edits.

```bash
fssync refresh --project <dir>
```

Unchanged trees may reuse artifacts (`NO_CHANGE`).

## Corrupt or incompatible artifacts

Status may show `CORRUPT` or `INCOMPATIBLE` (exit `1`).

**Actions:** Fix inputs (`doctor`), then `fssync refresh --force`. Avoid hand-editing `.fssync/*.json` unless you know the schema. Prior valid artifacts are left in place when refresh fails before persistence.

## Unsupported framework features

Expect `UNRESOLVED_CALL`, unresolved diagnostics, or doctor capability notes. Do not force unsupported frameworks. Prefer documenting limits over inventing edges.

## MCP startup failure

1. Confirm `fssync-mcp` or `node .../dist/mcp/main.js` exists in the **installed** package.
2. Use project-scoped MCP config; avoid global edits.
3. Reload the client MCP server / window.
4. Ensure stdout is reserved for MCP (no wrappers printing to stdout).

## MCP protocol errors

Transport is newline-delimited JSON-RPC on stdio. Diagnostics go to stderr. If `tools/list` is empty, the wrong binary or a crashed process is likely.

## Missing tool results

| Symptom | Recovery |
| --- | --- |
| `No scan has been performed` | Call `scan_project` in this MCP process |
| Documentation/TI unavailable | `fssync refresh` then retry |
| Empty requirements | Expected until humans approve requirements |
| Pagination omitted items | Use `offset` / filters / higher `characterBudget` within caps |

## Incomplete analysis

Sparse fixtures may show Test Intelligence `INCOMPLETE` without failing the whole lifecycle. Graph membership gaps are explicit limitations, not silent coverage.

## Unsafe or unsupported output paths

Use project-relative `--output` paths such as `./fssync-report.json`. Absolute or traversing paths that escape `--project` are rejected (V26 hardened in F13.1). Lifecycle paths under `.fssync/` also fail closed outside the project root.

## Next actions cheat sheet

```bash
fssync doctor --project <dir>
fssync status --project <dir> --format json
fssync refresh --project <dir>
fssync scan --project <dir>
fssync explain supported
```
