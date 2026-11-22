# Iteration 4 — Cursor integration and release preparation

The scanner and the MCP server were not rebuilt as a new design. This iteration connects the existing stdio server to this project, checks it with the official MCP client, and prepares the tree for a first commit. Nothing was committed or pushed, and no GitHub repository was created.

## Installation and build

```bash
pnpm install
pnpm build
pnpm test
pnpm typecheck
pnpm lint
pnpm format:check
```

Node.js 22 or newer and pnpm 12. `pnpm test` builds first. The CLI is `node apps/cli/dist/main.js`. The MCP process is `node apps/mcp-server/dist/main.js`, also available as `pnpm fssync-mcp` after a build.

## CLI

```bash
node apps/cli/dist/main.js init --project /absolute/path/to/your-app
node apps/cli/dist/main.js scan --project /absolute/path/to/your-app --format json
node apps/cli/dist/main.js scan --project /absolute/path/to/your-app --format markdown
```

`--format` selects console, JSON, or Markdown. Exit 0 means no error findings. Exit 1 means the scan reported errors. Exit 2 means the command, config, or OpenAPI file failed. The scanner does not modify the project it scans.

## MCP configuration

Project file, gitignored: `.cursor/mcp.json`

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "node",
      "args": ["/home/devuser/Desktop/fullstack-sync-ai/apps/mcp-server/dist/main.js"]
    }
  }
}
```

The committed template is `.cursor/mcp.example.json`. It uses `<absolute-path-to-this-repo>` instead of a home directory. Global Cursor settings were not changed. There was no existing `mcp.json` to merge.

Cursor does not always load a new project MCP file immediately. After this file is saved, open Cursor Settings → MCP and restart `fullstack-sync-ai`, or run **Developer: Reload Window**. That reload was not performed from this session.

## What was verified

`apps/mcp-server/dist/main.js` exists. `pnpm test` starts that file through the official MCP client.

| Check                            | Result                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------- |
| Server initialization over stdio | JSON-RPC only. stderr empty during `initialize`.                                 |
| Tool discovery                   | `scan_project`, `get_findings`, `get_contract_operation`, `get_scan_summary`     |
| `scan_project`                   | Matches `scanProject` on the fixtures and does not write a report                |
| `get_findings`                   | Filters by severity, rule id, and limit                                          |
| `get_contract_operation`         | Returns the normalized operation and redacts bearer tokens                       |
| `get_scan_summary`               | Returns counts, coverage, and duration                                           |
| Error handling                   | Missing directory, a file used as a project, a missing config, and no prior scan |
| stdout                           | Protocol messages only                                                           |

Those checks are SDK client tests. They do not show that Cursor's agent UI has called the tools. That part was not verified.

## Synprivx

The official client called `scan_project` with project `/home/devuser/Desktop/example-eval-app` and config `.local/synprivx/fssync.config.json`. The saved OpenAPI file was reused. Synprivx was not modified. `git -C /home/devuser/Desktop/example-eval-app status --short` was empty.

| Metric           |  Result |
| ---------------- | ------: |
| Calls detected   |      36 |
| Calls matched    |      34 |
| Calls unresolved |       2 |
| Errors           |       0 |
| Warnings         |       2 |
| Scan duration    | 2738 ms |

`get_findings` with severity `warning` returned both unresolved calls. `get_scan_summary` repeated the same counts. `get_contract_operation` for `GET /api/health` found the operation. A missing project path was rejected.

## Security model

The scanner reads source as text and a local OpenAPI JSON file. It does not execute the project, follow remote `$ref`s, or read `.env` and credential files. Findings can still leave the machine if Cursor sends tool output to its model provider. A connected agent session is not fully local.

Git ignores `node_modules/`, `dist/`, `.local/`, `.env` and `.env.*`, key and credential filenames, `fssync-report.json`, logs, and `.cursor/mcp.json`. No `.env`, private key, or credential file was present in the project tree. `.local/synprivx/` stays untracked. The lockfile is intended to be committed. Suggested patches and AI fix suggestions were not added.

## Known limitations

- Cursor's own MCP panel was not exercised. Reload the window, then confirm the server is connected before trusting the UI.
- The two Synprivx `action.path` calls stay unresolved. Six admin responses stay partial because `reviewedBy` is `oneOf`.
- Scan state exists only inside one MCP process.
- There is no HTTP transport and no GitHub remote yet.

## Test results

| Gate                | Result                                                   |
| ------------------- | -------------------------------------------------------- |
| `pnpm test`         | Build succeeded. 9 files, 44 tests, all passed           |
| `pnpm typecheck`    | Passed                                                   |
| `pnpm lint`         | Passed                                                   |
| `pnpm format:check` | Passed                                                   |
| `pnpm build`        | Passed as the `pretest` build, then again after the docs |

Nothing was committed, pushed, or deployed.
