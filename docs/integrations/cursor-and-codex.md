# Cursor, Codex, and generic MCP clients

FullStack Sync AI exposes a local MCP stdio server (`fssync-mcp` / `fssync mcp` / `fullstack-sync-ai mcp`). It does not open a network port, execute scanned project code, or call an AI provider. Your MCP host may forward tool output to its model provider.

> Never modify global `~/.cursor/mcp.json` or global Codex configuration automatically. Prefer project-scoped or session-local config.

## Verification status

| Claim | Status |
| --- | --- |
| MCP stdio transport (`initialize`, `tools/list`, tool calls) | **Verified** (F11.6 installed package; newline JSON-RPC) |
| Production tool count | **19** |
| Cursor project-local config example | Documented; transport verified — treat live Cursor UI wiring as client-side |
| Codex client registration | **Not independently verified** (Codex CLI was not exercised as a host). Server launch contract is the same stdio entrypoint |
| Generic MCP stdio clients | Supported in principle via the same entrypoint; not every client was tested |

## Portable installed-package entry points

Prefer the installed package — do **not** point production user docs at a development checkout:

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

Alternatives:

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "npx",
      "args": ["--no-install", "fullstack-sync-ai", "mcp"]
    }
  }
}
```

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

Copy [`.cursor/mcp.example.json`](../../.cursor/mcp.example.json) as a starting point for Cursor.

### Monorepo developers only

For contributors working from this repository after `pnpm build`, a checkout-local path to `apps/mcp-server/dist/main.js` is acceptable. End-user docs should use the installed package paths above.

## Cursor

1. Install the preview tarball into the target project ([quickstart.md](../quickstart.md)).
2. Add project-scoped `.cursor/mcp.json` (gitignored) using an installed entrypoint.
3. Reload MCP / Developer: Reload Window.
4. Confirm **19** tools in Settings → MCP.
5. Run `fssync refresh` on the project before Living Documentation / Test Intelligence tools.
6. Invoke `scan_project` with an absolute `projectPath`.

Opt-in experimental MCP tool registration:

```bash
fssync mcp --experimental-tools
# or FSSYNC_MCP_EXPERIMENTAL_TOOLS=1
```

This registers `analyze_api_change` in addition to the 19 production tools. Experimental `get_task_context` modes use tool arguments (`mode`), not separate registration.

## Codex (documented setup — client not verified)

1. Install and confirm `fssync doctor` on the project.
2. Consult your Codex version’s MCP registration docs (`codex mcp --help` or equivalent).
3. Register a stdio server using `fssync-mcp` or `node …/dist/mcp/main.js`.
4. Keep registration project-scoped where supported.
5. Verify `tools/list` returns 19 production tools.

Do not claim live Codex agent sessions were verified in F11.6 — only MCP transport against the installed server was verified.

## Generic compatible MCP clients

Any client that can spawn a local stdio MCP server can use the same entrypoints. Confirm:

- stdout reserved for protocol
- absolute `projectPath` arguments
- artifact refresh via CLI (MCP does not refresh for you)

## How to verify end-to-end

| Step | Check |
| --- | --- |
| Server startup | Process stays up; no protocol noise on stdout |
| Tool discovery | `tools/list` → 19 names (see [mcp-integration.md](../mcp-integration.md)) |
| Artifact availability | `fssync status` / MCP `get_documentation_status` |
| First tool invocation | `scan_project` then `get_scan_summary` |
| Docs/TI | `list_features` / `get_test_context` after refresh |
| Missing/stale recovery | Messages point to `fssync refresh` |

## Privacy reminder

Tool results may leave the machine through the MCP client’s model provider. See [SECURITY.md](../../SECURITY.md).
