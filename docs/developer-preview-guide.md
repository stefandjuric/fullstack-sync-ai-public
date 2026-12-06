# FullStack Sync AI — Developer Preview Guide

Companion to the [README](../README.md) for the `0.1.0-preview.1` local developer preview. Prefer [quickstart.md](quickstart.md), [cli-reference.md](cli-reference.md), and [mcp-integration.md](mcp-integration.md) as the canonical user guides; this document retains packaging inventory and changelog notes.

## 1. Local onboarding flow

1. Install the local preview tarball ([quickstart.md](quickstart.md)).
2. Preview discovery: `fssync init --project . --dry-run`
3. Write config: `fssync init --project .`
4. Validate: `fssync doctor --project .`
5. Contract scan: `fssync scan --project .`
6. Application Intelligence: `fssync refresh --project .` then `fssync status --project .`
7. Optional: `fssync explain <RULE_ID>` and `fssync impact --project . --operation "GET /api/..."`
8. Configure project-scoped MCP ([integrations/cursor-and-codex.md](integrations/cursor-and-codex.md)).
9. Confirm **19** production tools; call `scan_project`; call docs/TI tools only after refresh.

## 2. Statically analyzable vs unresolved patterns

FullStack Sync AI prefers a missed issue over a guessed false positive.

| Category | Statically analyzable | Unresolved / skipped |
| --- | --- | --- |
| HTTP clients | `fetch`, `window.fetch`/`globalThis.fetch`, `axios`, `axios.create({ baseURL })`, simple wrappers | `ky`, `got`, GraphQL, custom class clients outside root |
| URL construction | Literals, simple templates, const strings/imports, finite unions | Helper-built URLs, dynamic `new URL`, non-finite variables |
| Request payloads | Closed object literals, nested objects/arrays, literal unions | `any`/`unknown` incomplete coverage |
| Unknown request fields | When `additionalProperties: false` | Omitted/`true` additionalProperties |
| Response types | Explicit TS types vs 2xx schemas | Unannotated / `any` / `unknown` |
| OpenAPI | Local 3.x JSON + local `#/` `$ref` | YAML, Swagger 2.0, remote `$ref` |
| Graph & impact | Imports, components/hooks, Zustand, TanStack Query, NestJS, ASP.NET subset/Roslyn | Dynamic import, reflection, unsupported C# inheritance without Roslyn evidence |

## 3. OpenAPI troubleshooting

- Missing file → export OpenAPI 3.x JSON locally; never auto-fetched.
- YAML / Swagger 2.0 → convert first.
- Stale contract after backend changes → regenerate JSON and re-scan.
- Path prefix mismatch → align exported path keys with frontend paths (origins stripped; `servers[].url` not auto-prepended).

## 4. Supported Node.js versions

- Minimum: Node.js `>=22`
- Verified validation runtime: Node.js `v24.14.1` (Linux) and Docker `node:22-alpine` install smoke (F11.6)
- Windows/macOS: not verified

## 5. Packaging inventory (`0.1.0-preview.1`)

- Tarball: `fullstack-sync-ai-0.1.0-preview.1.tgz` (`private: true`, `UNLICENSED`)
- SHA-256: `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`
- Bins: `fullstack-sync-ai`, `fssync`, `fssync-mcp`
- Runtime deps: `@modelcontextprotocol/server`, `ts-morph`, `typescript`, `zod`
- Includes compiled docs + test-intelligence + test-execution **passive** surface
- Excludes eval harness, credentials, execute-engine modules where feasible
- Staging: `.local/pack-preview/`
- Roslyn: **not** bundled; build `tools/csharp-analyzer` and set `FSSYNC_CSHARP_ANALYZER`
- MCP: 19 tools; run `fssync refresh` before docs/TI tools

## 6. Security and privacy summary

See [SECURITY.md](../SECURITY.md). Analysis is local; MCP clients may forward results to external model providers.

## 7. Known limitations

1. Unsupported frontend frameworks remain unsupported.
2. ASP.NET full semantics need Roslyn + .NET SDK ≥ 8; static subset is narrower.
3. Experimental context modes and planning/generation stay opt-in / experimental.
4. Controlled execution: `DISABLED_FOR_PUBLIC_ALPHA`.
5. Codex host integration not independently verified.
6. Scan `--output` path containment is enforced under `--project` (V26 hardened in F13.1).
7. No approved open-source license yet.

## 8. Changelog highlights (`0.1.0-preview.1`)

- Framework intelligence (NestJS, ASP.NET subset/Roslyn path, TanStack Query)
- Living Documentation + Test Intelligence + MCP docs/TI tools
- Unified CLI lifecycle: `status` / `refresh`
- Developer preview packaging with UNLICENSED private tarball
- F11.6 clean-environment install verification on Linux

## 9. Versioning strategy (proposed)

- `0.1.0-preview.N`: local tarballs only; `private: true`
- Public beta only after license approval and publication authorization
- Stable MCP contracts versioned carefully; experimental tools remain opt-in
