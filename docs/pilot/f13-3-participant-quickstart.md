# FullStack Sync AI — Pilot participant quickstart

**Audience:** Independent pilot participants  
**Product version:** `0.1.0-preview.1` (private preview tarball)  
**Verified OS:** Linux x86_64 only  
**This is an early alpha.** Participation is voluntary. Public npm publication is not available.

## What it does

FullStack Sync AI statically compares a React/TypeScript frontend with a local OpenAPI 3.x JSON contract, builds a dependency graph, and (after `refresh`) persists Living Documentation and Test Intelligence artifacts for CLI and MCP inspection.

It does **not** execute your application or tests, call an AI provider itself, or auto-approve requirements. Your MCP client may still send tool output to a model provider.

## Supported technologies (alpha)

- React + TypeScript frontend
- Local OpenAPI 3.x **JSON**
- Optional ASP.NET Core observations via Roslyn (separate build; not in the npm tarball)
- Optional NestJS / static backend paths per config
- Cursor (or other MCP stdio clients) with **19** production tools

## Prerequisites

| Item | Requirement |
| --- | --- |
| OS | Linux x86_64 (only verified platform) |
| Node.js | `>=22` |
| npm | Current npm that can install a local `.tgz` |
| OpenAPI | Local OpenAPI 3.x JSON in the project |
| .NET SDK | Optional; `>=8` if you enable Roslyn ASP.NET mode |
| Package | Supplied `fullstack-sync-ai-0.1.0-preview.1.tgz` only |

## Verify the package

```bash
sha256sum fullstack-sync-ai-0.1.0-preview.1.tgz
# expect: 029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866
```

Do not install a tarball with a different checksum.

## Install (local tarball)

Prefer installing into the application you will analyze (or a disposable sibling directory):

```bash
npm install --ignore-scripts --no-fund --no-audit ./fullstack-sync-ai-0.1.0-preview.1.tgz
./node_modules/.bin/fssync --version
# expect: 0.1.0-preview.1
```

Bins: `fssync`, `fullstack-sync-ai`, `fssync-mcp`.

## Initialize and configure

```bash
./node_modules/.bin/fssync init --project /absolute/path/to/your-app --dry-run
./node_modules/.bin/fssync init --project /absolute/path/to/your-app
./node_modules/.bin/fssync doctor --project /absolute/path/to/your-app
```

`init` exits `2` if multiple frontend roots or OpenAPI files are ambiguous. Existing config is not overwritten unless `--force`.

Minimal `fssync.config.json` shape:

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

Optional: `backend.framework` (`auto` | `nestjs` | `aspnet-core` | `none`), `backend.csharpAnalyzer` (`auto` | `roslyn` | `static-subset`).  
Do not point config at `.env` or credential files. Prefer project-relative report paths (absolute/traversal outputs under `--project` are rejected).

## First analysis

```bash
./node_modules/.bin/fssync scan --project /absolute/path/to/your-app
./node_modules/.bin/fssync refresh --project /absolute/path/to/your-app
./node_modules/.bin/fssync status --project /absolute/path/to/your-app --format json
./node_modules/.bin/fssync impact --project /absolute/path/to/your-app --operation "GET /api/<known-operation>"
./node_modules/.bin/fssync explain ENDPOINT_NOT_FOUND
```

After `refresh`, artifacts appear under:

- `.fssync/documentation/current.json`
- `.fssync/documentation/associations.json`
- `.fssync/test-intelligence/current.json`
- `.fssync/lifecycle/manifest.json`

`scan` is contract-only. `refresh` does not execute tests. Controlled execution is **DISABLED_FOR_PUBLIC_ALPHA**.

## Cursor MCP configuration

Create project-local `.cursor/mcp.json` (do not edit global Cursor MCP settings):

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

If `fssync-mcp` is not on `PATH`:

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

Reload MCP / Developer: Reload Window. Confirm **19** tools. Call `scan_project` with absolute `projectPath`. Run CLI `fssync refresh` before Living Documentation or Test Intelligence tools — MCP does not refresh for you.

## ASP.NET / Roslyn (optional)

The npm package does **not** include Roslyn DLLs. To use Roslyn mode, build the analyzer from a source tree you are authorized to use, or set:

```bash
export FSSYNC_CSHARP_ANALYZER=/absolute/path/to/Fssync.CSharpAnalyzer.dll
```

Requires .NET SDK ≥ 8. Missing DLL with `csharpAnalyzer=roslyn` fails closed (no silent downgrade).

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Wrong version | Re-verify SHA-256; reinstall with `--ignore-scripts` |
| `init` exit 2 | Disambiguate frontend/OpenAPI paths manually |
| Doctor fails | Paths in config; Node version; OpenAPI JSON readable |
| Docs/TI tools empty | Run `fssync refresh` then retry |
| Absolute `--output` rejected | Use a path under the project root |
| MCP “No scan” | Call `scan_project` first in that MCP process |

## Uninstall

```bash
npm uninstall fullstack-sync-ai
rm -rf /absolute/path/to/your-app/.fssync
rm -f /absolute/path/to/your-app/.cursor/mcp.json
```

## Privacy

- Analysis is local; derived artifacts stay under your project unless you share them.
- No product telemetry in this pilot.
- Do not upload confidential source in feedback.
- MCP hosts may send tool results to external model providers.
