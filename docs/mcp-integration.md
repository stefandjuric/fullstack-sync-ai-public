# MCP integration

`fssync-mcp` is a local stdio process. It calls the existing scanner and returns JSON findings. It does not open a port, write a report, or modify the project it scans.

Build it first:

```bash
pnpm install
pnpm build
```

The executable is `apps/mcp-server/dist/main.js`. `pnpm fssync-mcp` runs that file. stdout is the MCP protocol. Diagnostics, if any, go to stderr.

## Cursor

Use a project file, `.cursor/mcp.json`. Do not edit Cursor's global MCP settings. Copy [../.cursor/mcp.example.json](../.cursor/mcp.example.json) and replace the placeholder with the absolute path to the built server:

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "node",
      "args": ["<absolute-path-to-this-repo>/apps/mcp-server/dist/main.js"]
    }
  }
}
```

`.cursor/mcp.json` is gitignored. The path is specific to the machine that runs Cursor. A relative path is resolved from the MCP server's working directory, which Cursor chooses, not from the project you want to scan.

Cursor does not always reload project MCP files on its own. After creating or editing `.cursor/mcp.json`, open Cursor Settings → MCP and restart `fullstack-sync-ai`, or run **Developer: Reload Window** from the command palette. This repository does not perform that reload.

Then call `scan_project` with the project you want to check:

- `projectPath`: absolute directory of the app to scan, for example `/absolute/path/to/your-app`
- `configPath`: optional. A relative path is resolved from `projectPath`. An omitted path uses `fssync.config.json` in that directory. Do not point this at `.env` or another secret file.

The saved Synprivx contract is the `backend.openapi` path inside that config. The server does not fetch a new one.

An official MCP client can start `node apps/mcp-server/dist/main.js`, complete `initialize`, and list the tools without log lines on stdout. That is a SDK client test. It does not show that Cursor's agent UI has loaded the server. Confirm that in Cursor Settings → MCP after the reload above. Global Cursor settings are not modified.

## Tools

| Tool                     | Arguments                                                              | Result                                                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scan_project`           | `projectPath`, optional `configPath`                                   | Summary, coverage, and findings from `scanProject`. No report file.                                                                               |
| `get_findings`           | optional `severity`, `ruleId`, `limit` (1–100, default 50)             | Findings from the latest successful scan in this process, with file, line, column, and evidence.                                                  |
| `get_contract_operation` | `method`, `path`                                                       | Normalized operation: parameters, request schema, response schemas. No credentials.                                                               |
| `get_scan_summary`       | none                                                                   | Call counts, errors, warnings, request and response coverage, and scan duration.                                                                  |
| `get_dependency_graph`   | `projectPath`, optional `configPath`, filters, and pages               | One page of the dependency graph. Schema `1.1.0`. Does not require `scan_project`.                                                                |
| `get_change_impact`      | `projectPath`, `nodeId`, optional `relation`, depth, filters, and page | Static dependents of one node, with evidence paths. `relation` is `semantic`, `module`, or `all` (default). Not a runtime or breakage prediction. |

`get_findings`, `get_contract_operation`, and `get_scan_summary` fail with `No scan has been performed` until `scan_project` succeeds. A failed scan does not erase the previous successful one. `get_dependency_graph` and `get_change_impact` read the project themselves and share one graph cache. State lives in the process. A new Cursor connection starts empty.

`path` may be the OpenAPI template (`/api/content/{slug}`) or a concrete path that matches one operation. If two templates match equally, the tool lists the candidates and does not pick one.

## Trust model

The scanner stays on the machine. It reads the frontend as text, parses the local OpenAPI JSON, and does not execute project code, follow remote `$ref`s, or read `.env`, `credentials.json`, or key files.

The MCP client is a separate trust boundary. Cursor, or any other host, receives the tool result and may send that text to its model provider. Do not treat a connected agent session as fully local. Do not put secrets in `configPath` or in a project path you would not want included in a finding.

Limits:

- `projectPath` must be an existing local directory. URLs and null bytes are rejected.
- `configPath` must be a local JSON file of at most 1 MB. A relative config is resolved from the project directory.
- One tool result is capped at 256 KiB. Larger scan results set `truncated` and drop findings first. Call `get_findings` with a filter to page them. A dependency-graph or impact page that does not fit is rejected instead of being shortened. Request a smaller page or a lower `maxDepth`.
- Header values and source file bodies are not copied into the result. Findings keep the evidence strings the scanner already produced.
- The server does not follow a symlink to a secret file name.

## What this server does not do

- No HTTP transport, authentication service, database, or dashboard.
- No second scanner and no AI provider.
- No automatic edit of the scanned project.
- No write of `fssync-report.json`, even when the config names an output path. The CLI still writes reports when you ask it to.
