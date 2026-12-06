# CLI Artifact Lifecycle (F11.3)

Minimal user-facing workflow for Application Intelligence artifacts consumed by MCP. Full command reference: [cli-reference.md](cli-reference.md). Quickstart: [quickstart.md](quickstart.md).

## Commands

```bash
fssync init --project <dir>
fssync doctor --project <dir>
fssync refresh --project <dir>
fssync status --project <dir> --format json
fssync mcp
```

Existing commands remain available:

```bash
fssync scan --project <dir>
fssync explain <ruleId>
fssync impact --project <dir> --operation "GET /api/orders"
```

## What `refresh` writes

Under the project root:

- `.fssync/documentation/current.json`
- `.fssync/documentation/associations.json`
- `.fssync/test-intelligence/current.json`
- `.fssync/lifecycle/manifest.json`

`refresh` does **not** write impact/gap/plan/generation proposals and does **not** execute target tests.

## What `status` does

Reports artifact availability (`AVAILABLE_CURRENT`, `AVAILABLE_STALE`, `MISSING`, `INCOMPATIBLE`, `CORRUPT`, `INCOMPLETE`, …) without invoking analyzers or modifying files.

## Safety

- Controlled execution: `DISABLED_FOR_PUBLIC_ALPHA`
- Approved requirements and reviewed associations are preserved across refresh
- Public release readiness remains separate from MCP artifact readiness
