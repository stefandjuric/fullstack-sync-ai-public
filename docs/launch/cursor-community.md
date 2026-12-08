# Draft — Cursor community (UNPUBLISHED)

**Title:** Project-local MCP: 19 tools for app structure, OpenAPI, docs, and test intelligence

**Body:**

Sharing a local MCP server (`fssync-mcp`) that Cursor can launch from project `.cursor/mcp.json`. After `fssync refresh`, agents can list features, inspect business-rule observations vs approved requirements, walk static impact, and explore test associations — without the server calling an LLM itself.

Note: tool outputs may still go to your model provider through Cursor. Planning/generation tools are experimental. Target test execution is disabled for public alpha.

Feedback welcome on tool naming, freshness errors, and first-session usefulness.
