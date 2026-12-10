# F14.8 — Cursor MCP integration guide (owner)

Reproducible steps for verifying unified application intelligence through Cursor. This guide does **not** claim Cursor was tested in F14.8; scripted MCP stdio verification was executed instead.

## Prerequisites

1. Built workspace (`pnpm build`).
2. Authentic or fixture intelligence persisted under the project’s `.fssync/intelligence/`.
3. Cursor MCP config pointing at the local `fssync-mcp` / `apps/mcp-server/dist/main.js` entry (see `.cursor/mcp.example.json`).

## Steps

1. Prepare a project with OpenAPI + frontend (for example `fixtures/valid-project`) and imported SAP CSN/OData snapshots via library APIs (`importCsnArtifact`, `importODataArtifact`, `correlateProviders`, lifecycle persist).
2. Start or reconnect the FullStack Sync AI MCP server in Cursor.
3. Confirm **19** tools are listed.
4. Call `get_task_context` **without** `includeIntelligence` and confirm no `intelligence` section.
5. Call `get_task_context` with `includeIntelligence: true` and a relevant symbol/description (for example `Books`).
6. Confirm returned CSN/OData/correlation evidence carries trust markers (`untrustedSourceData`, `importedClaimsAreNotVerifiedFacts`, `runtimeProven: false`).
7. Confirm no CAP compiler, no live `$metadata` fetch, and no automatic provider refresh occur.

## Library-only vs agent-facing

| Workflow | Surface |
| --- | --- |
| Authentic CAP compile / corpus provision | Evaluation-only script (`packages/eval/scripts/f14-8-provision-corpus.mjs`) |
| Import CSN/OData / correlate / incremental refresh | Library APIs (`@fssync/intelligence`) |
| Unified task context | Library (`@fssync/context`) + MCP `get_task_context` |
| CLI turnkey intelligence import | **Not** available in public alpha |
