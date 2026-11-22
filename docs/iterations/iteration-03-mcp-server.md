# Iteration 3 — MCP server

A stdio MCP adapter over the existing scanner. The CLI, OpenAPI parser, analyzer, and comparison rules are unchanged. The server does not scan with a second implementation.

SDK: `@modelcontextprotocol/server` and `@modelcontextprotocol/client` 2.4.0, the current TypeScript SDK. Transport is stdio only. There is no HTTP server, authentication service, database, dashboard, or AI provider.

## What changed

`apps/mcp-server` (`fssync-mcp`) registers four tools on one in-memory session:

| Tool                     | Behavior                                                                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scan_project`           | Resolves `projectPath` and an optional `configPath`, calls `loadConfig` and `scanProject`, and returns the summary, coverage, and findings. It does not write a report, even when the config names an output path. |
| `get_findings`           | Filters the latest successful scan by `severity`, `ruleId`, and `limit` (default 50, maximum 100). Includes file, line, column, and evidence.                                                                      |
| `get_contract_operation` | Returns the normalized operation for a method and path: parameters, request schema, and response schemas. Strings pass through the existing redactor.                                                              |
| `get_scan_summary`       | Returns call counts, errors, warnings, full and partial request coverage, full and partial response coverage, and the scan duration.                                                                               |

A tool that needs a scan, called before one succeeds, returns `No scan has been performed`. A failed scan leaves the previous successful result in place. State is process memory and ends when the process exits.

`projectPath` must be an existing local directory. `configPath` must be a local JSON file of at most 1 MB. `.env`, credential files, and key files are refused before they are read. Remote OpenAPI URLs are still rejected by `scanProject`. One tool result is capped at 256 KiB; extra findings are omitted and `truncated` is set.

stdout is reserved for JSON-RPC. The process does not write logs there.

## Synprivx parity

The saved contract `.local/synprivx/openapi.json` was reused. Synprivx was not modified. `git -C /home/devuser/Desktop/example-eval-app status --short` was empty after the scan.

The CLI scan and an official MCP client call to `scan_project` used the same project and config. Summary fields matched with an empty diff. Both reports had the same two findings (`UNRESOLVED_CALL` on the two `action.path` calls). `get_scan_summary` repeated those counts.

| Metric                             | CLI and MCP |
| ---------------------------------- | ----------: |
| Calls detected                     |          36 |
| Calls matched                      |          34 |
| Calls unresolved                   |           2 |
| Errors                             |           0 |
| Warnings                           |           2 |
| Request bodies checked             |          10 |
| Request bodies partial             |           0 |
| Response schemas checked           |          21 |
| Response schemas partial           |           6 |
| Scan duration (`scanProject` only) |     2446 ms |

The client measured 3326 ms including the stdio handshake. No finding was unique to either side.

## Trust model

The scanner does not send project data to a network service. An MCP host such as Cursor receives the tool result and may send that text to its own model provider. The connected workflow is not fully local. Details and the Cursor config are in [../mcp-integration.md](../mcp-integration.md).

The stdio handshake was tested with `@modelcontextprotocol/client`: `initialize` returns a single JSON-RPC object, stderr is empty, and `tools/list` returns the four tools. Cursor's settings were not edited.

## Tests

`apps/mcp-server/src/server.test.ts` uses an in-memory client for tool behavior and a spawned `dist/main.js` for stdio:

- startup and tool discovery
- `scan_project` matches `scanProject` and does not write `fssync-report.json`
- `get_findings` filters by severity, rule id, and limit
- `get_contract_operation` returns the operation and redacts a bearer token
- `get_scan_summary` includes coverage and duration
- missing directory, a file used as a project, and a missing config
- no scan performed
- output cap
- `.env` is not read
- scanned source bytes stay the same, and the broken fixture's execute sentinels stay absent
- stdout lines are JSON-RPC and stderr is empty during `initialize`

## Test results

| Gate                  | Result                                               |
| --------------------- | ---------------------------------------------------- |
| `pnpm test`           | Build succeeded. 9 files, 44 tests, all passed       |
| `pnpm typecheck`      | Passed                                               |
| `pnpm lint`           | Passed                                               |
| `pnpm format:check`   | Passed                                               |
| Production build      | Included in `pnpm test`                              |
| MCP integration tests | Included in `pnpm test` (`server.test.ts`, 11 tests) |
| Synprivx CLI/MCP parity  | Summaries and findings matched. 0 errors             |

Nothing was committed, pushed, or deployed.

## Remaining issues

- `action.path` is still `UNRESOLVED_CALL`. The MCP server does not guess those routes.
- `ExampleContentDetail.reviewedBy` is still `oneOf`, so six responses stay partial. That matches the CLI.
- Scan state is not shared across processes and is not written to disk.
- The server has no HTTP transport. Cursor must spawn it.
- A result over 256 KiB drops findings. Synprivx is far under that cap.
- Query parameters, header values, and `oneOf` schemas are still outside the comparison rules. Those limits belong to the scanner, not to the adapter.
