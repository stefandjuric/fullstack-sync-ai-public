# Agent usage guide — Living Documentation MCP (F9.7)

For Cursor, Codex, and compatible MCP clients using the production `fssync-mcp` stdio server.

Documentation is **supporting evidence**, not a substitute for source inspection and testing. Do not trust stale documentation. Do not auto-approve requirements.

## Before implementation

1. `get_documentation_status` — confirm availability and freshness.
2. `list_features` / `get_feature_context` — resolve the relevant feature (do not guess on ambiguity).
3. `get_requirements` — load approved requirements for that feature (empty is valid).
4. `get_business_rules` — business-oriented observations; use `relevance=any` when needed.
5. Use existing `get_task_context` / graph tools for missing implementation detail.

## After implementation

1. `get_documentation_status` — check staleness against the working tree.
2. Refresh locally with `@fssync/docs` APIs (MCP will not regenerate).
3. `detect_documentation_drift` when baseline + current artifacts exist.
4. Review findings; inspect affected requirements and tests.
5. Never treat drift as automatic requirement edits or code fixes.

## Project-local MCP example

Point the client at the built server (see `.cursor/mcp.example.json`). Pass absolute `projectPath` values. Keep documentation under `.fssync/documentation/` inside that project.
