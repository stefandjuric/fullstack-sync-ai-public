# SAP CAP MCP provisioning (optional)

Isolated provisioning for `@cap-js/mcp-server@0.1.0`.

This directory is **not** part of default FullStack Sync AI installation.

```bash
node tools/providers/sap-cap-mcp/provision.mjs
# then
pnpm fssync -- intelligence acquire-sap-docs \
  --authorize-snapshot \
  --sap-mcp-dir .local/providers/sap-cap-mcp \
  --project <app>
```

Forces a single `onnxruntime-node@1.31.1` via npm overrides to avoid the nested 1.30.0 / 1.31.1 `VERS_1.31.1` mismatch.

Never invoked by `scan`, `refresh`, or `get_task_context`.
