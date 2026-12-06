# Quickstart

Verified local installation path from F11.6 clean-environment verification. Commands below match that evidence. Do not treat timings or platform claims as universal.

## Prerequisites

| Requirement | Supported configuration | Verified evidence (F11.6) |
| --- | --- | --- |
| Node.js | `>=22` (`engines.node`) | Host Node.js `v24.14.1`; Docker `node:22-alpine` install smoke |
| npm | Any current npm that can install a local `.tgz` | Host npm `11.11.0` |
| Operating system | Not claimed cross-platform | Linux x86_64 only |
| OpenAPI | Local OpenAPI 3.x JSON | Required for scan |
| .NET SDK | Optional; required for Roslyn ASP.NET mode | .NET SDK `8.0.407` on host for analyzer build |

No Docker, database, or LLM API key is required for CLI/MCP itself. Docker was used only for an install smoke test.

## Obtain the preview package

The package is **not published**. Use the maintainer preview tarball:

- Path (development staging): `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz`
- SHA-256: `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`
- Metadata: `private: true`, `license: Apache-2.0`, 434 entries, 696275 bytes

```bash
sha256sum fullstack-sync-ai-0.1.0-preview.1.tgz
# Expect: 029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866
```

From a maintainer checkout you can rebuild with `pnpm pack:preview` (writes under `.local/pack-preview/`). End users of a shared tarball do not need the monorepo at runtime.

### Pending publication (not authorized)

```bash
# NOT AVAILABLE — do not treat as current instructions
# npm install fullstack-sync-ai
```

`npm view fullstack-sync-ai` returned HTTP 404 as of 2026-12-06 (unpublished). That does not reserve the name.

## Local package installation

Create a directory **outside** any development checkout of this monorepo. Keep `NODE_PATH` unset. Use an isolated npm cache when verifying independence:

```bash
mkdir -p /tmp/fssync-preview-install && cd /tmp/fssync-preview-install
npm install --ignore-scripts --no-fund --no-audit \
  /path/to/fullstack-sync-ai-0.1.0-preview.1.tgz
```

Bins: `fssync`, `fullstack-sync-ai`, `fssync-mcp`.

```bash
./node_modules/.bin/fssync --version
# 0.1.0-preview.1
```

Docker install smoke (F11.6):

```bash
docker run --rm -v "$TGZ:/pkg/pkg.tgz:ro" -e NODE_PATH= node:22-alpine \
  sh -c 'npm install --ignore-scripts --no-fund --no-audit /pkg/pkg.tgz && ./node_modules/.bin/fssync --version'
```

## Project initialization

```bash
./node_modules/.bin/fssync init --project /path/to/your-app --dry-run
./node_modules/.bin/fssync init --project /path/to/your-app
```

`init` refuses to guess when multiple frontend roots or OpenAPI files are found (exit `2`). Existing config is not overwritten unless `--force`.

Minimal config shape:

```json
{
  "frontend": {
    "root": "./apps/web",
    "tsconfig": "./apps/web/tsconfig.json"
  },
  "backend": {
    "openapi": "./openapi.json"
  },
  "output": {
    "format": "console",
    "path": "./fssync-report.json"
  }
}
```

Optional: `backend.root`, `backend.framework` (`auto` | `nestjs` | `aspnet-core` | `none`), `backend.csharpAnalyzer` (`auto` | `roslyn` | `static-subset`).

## Doctor

```bash
./node_modules/.bin/fssync doctor --project /path/to/your-app
./node_modules/.bin/fssync doctor --project /path/to/your-app --format json
```

Exit `0` when checks pass; exit `2` on failure. Use `--debug` for extended metadata.

## Contract scan

```bash
./node_modules/.bin/fssync scan --project /path/to/your-app
```

Contract only — does not write Living Documentation or Test Intelligence artifacts.

Representative successful output on `fixtures/valid-project`:

```text
FullStack Sync AI

Files scanned: 4
Calls detected: 6
Calls matched: 6
...
Errors: 0
Warnings: 0
Info: 0

No findings.
```

## Artifact refresh and status

```bash
./node_modules/.bin/fssync refresh --project /path/to/your-app
./node_modules/.bin/fssync status --project /path/to/your-app --format json
```

`refresh` writes under the project:

- `.fssync/documentation/current.json`
- `.fssync/documentation/associations.json`
- `.fssync/test-intelligence/current.json`
- `.fssync/lifecycle/manifest.json`

It preserves approved requirements and reviewed associations. It does **not** generate impact/gap/plan/generation artifacts or execute tests.

`status` inspects availability only (no analyzers). After source edits, run `refresh` again. Unchanged trees can return `NO_CHANGE` with zero analyzer invocations.

On the F11.6 Linux host + `fixtures/valid-project`, install → first useful refresh was approximately **7.9 seconds**. That is host/fixture-specific, not a performance guarantee.

## First useful CLI results

```bash
./node_modules/.bin/fssync explain ENDPOINT_NOT_FOUND
./node_modules/.bin/fssync impact --project /path/to/your-app --operation "GET /api/users"
```

## MCP connection

Project-local Cursor config (do not modify global settings):

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "fssync-mcp",
      "args": []
    }
  }
}
```

Or:

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "node",
      "args": ["/absolute/path/to/node_modules/fullstack-sync-ai/dist/mcp/main.js"]
    }
  }
}
```

Reload the MCP server in the client, confirm **19** tools, then:

1. `scan_project` with absolute `projectPath`.
2. `get_documentation_status` / `list_features` after `fssync refresh`.
3. Ask the agent a grounded question such as: “List features for this project and cite evidence from FullStack Sync AI tools.”

Transport verified in F11.6: newline-delimited JSON-RPC on stdio. Live Codex client registration was **not** independently verified — only the MCP server transport.

## Roslyn prerequisite (ASP.NET Core)

| Question | Answer |
| --- | --- |
| Bundled in npm tarball? | **No** |
| How obtained? | Build source under `tools/csharp-analyzer` (sanitized export / monorepo) |
| Separate build required? | Yes, unless you already have a DLL and set the env var |
| Env var | `FSSYNC_CSHARP_ANALYZER=/absolute/path/to/Fssync.CSharpAnalyzer.dll` |
| .NET requirement | SDK ≥ 8 |
| Default discovery path | `tools/csharp-analyzer/src/Fssync.CSharpAnalyzer/bin/Release/net8.0/Fssync.CSharpAnalyzer.dll` |
| Missing DLL + `csharpAnalyzer=roslyn` | Doctor/analysis error; **no silent downgrade** |
| `csharpAnalyzer=auto` | May fall back to static subset with explicit warning labeling |

```bash
cd tools/csharp-analyzer
dotnet restore
dotnet build -c Release
export FSSYNC_CSHARP_ANALYZER="$PWD/src/Fssync.CSharpAnalyzer/bin/Release/net8.0/Fssync.CSharpAnalyzer.dll"
```

See `tools/csharp-analyzer/README.md` and [architecture/aspnet-core-analysis-adr.md](architecture/aspnet-core-analysis-adr.md).

## Next steps

- [cli-reference.md](cli-reference.md)
- [mcp-integration.md](mcp-integration.md)
- [demonstration-fixture.md](demonstration-fixture.md)
- [troubleshooting.md](troubleshooting.md)
