# Changelog

All notable changes to publicly released versions will be documented here.

## 0.1.0-alpha.1 — 2026-12-06 (candidate; unpublished)

First proposed public alpha candidate.

### Included

- CLI: `init`, `doctor`, `scan`, `status`, `refresh`, `explain`, `impact`, `mcp`
- MCP: 19 production tools (stdio)
- Contract scan for React/TypeScript + local OpenAPI 3.x JSON
- Dependency graph and static change impact
- Living Documentation + Test Intelligence via `fssync refresh` (static; no target execution)
- Apache-2.0 license, NOTICE, THIRD_PARTY_NOTICES
- Linux x86_64 verified install path
- Scan report output containment (project-root fail-closed)

### Explicit limitations

- Controlled target execution: DISABLED_FOR_PUBLIC_ALPHA
- Planning / generation MCP tools: experimental
- Roslyn ASP.NET analyzer: source-build prerequisite (not bundled in npm tarball)
- Platforms other than Linux x86_64: not claimed verified
- Independent developer pilot exit criterion not yet met (0 completed evaluations at preparation time)
