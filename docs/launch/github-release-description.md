# Draft — GitHub release description (UNPUBLISHED)

**Tag (proposed):** `v0.1.0-alpha` — only after owner publication authorization.  
**Current reality:** Developer preview `0.1.0-preview.1`, private package, `UNLICENSED`.

## Summary

FullStack Sync AI gives AI coding agents deeper, source-backed understanding of React/TypeScript + OpenAPI (+ NestJS / ASP.NET Core) applications — locally, without executing scanned app code.

## Highlights

- CLI: `init`, `doctor`, `scan`, `status`, `refresh`, `explain`, `impact`, `mcp`
- MCP: 19 read-only production tools
- Living Documentation + Test Intelligence artifacts under `.fssync/`
- Controlled target execution: DISABLED_FOR_PUBLIC_ALPHA
- Planning/generation: EXPERIMENTAL

## Install

Publication pending. Until then, distribute only an authorized preview tarball and verify SHA-256. Do not claim npm registry availability.

## Verify

```text
fssync doctor --project <app>
fssync refresh --project <app>
fssync status --project <app>
```

## Limitations

Static analysis only. Linux clean-environment verification only. Roslyn requires .NET SDK ≥ 8 and a local analyzer build. See README limitations and capability matrix.
