# Security

FullStack Sync AI is a local-first static analysis and knowledge tool. This document describes actual behavior for the developer preview. It is **not** a formal security certification.

## Local analysis vs external AI clients

| Boundary | Behavior |
| --- | --- |
| Scanner / CLI / MCP server process | Runs locally. Does not call an AI provider. Does not upload telemetry. |
| Connected MCP client (Cursor, Codex, other) | May send tool results — including findings, graph snippets, and optional source excerpts — to its configured model provider. |

**Do not claim that project information never leaves the machine if an external AI client is connected.**

## What is analyzed

- Configured frontend TypeScript/React sources under `frontend.root`
- Local OpenAPI 3.x JSON named by `backend.openapi`
- Optional NestJS or ASP.NET Core sources under `backend.root`
- Test files for Test Intelligence discovery during `refresh` (production `listFrontendFiles` for contract scan still excludes `*.test|spec`)

Treated as **untrusted input**. Scanned code is parsed in memory (`noEmit`, non-incremental). It is not imported as modules, written via emit, or executed.

## What is persisted

Under the project root (defaults):

- `.fssync/documentation/current.json`
- `.fssync/documentation/associations.json`
- `.fssync/test-intelligence/current.json`
- `.fssync/lifecycle/manifest.json`
- Optional report path from `scan --output` / config `output.path`

Treat `.fssync/` as project-local derived data. It may contain symbol names, paths, rule text, and evidence strings from your sources.

## MCP responses may contain

- Finding messages and evidence strings
- OpenAPI operation summaries
- Graph node/edge identifiers and paths
- Documentation and test-intelligence projections
- Optional source snippets when explicitly requested (`get_task_context` compact snippets or experimental hybrid modes), marked untrusted

Authorization header values and common sensitive query keys are omitted/redacted where the redaction layer applies. This is **not** comprehensive secret detection.

## Artifact redaction and path boundaries

- Symlink escapes outside configured roots are rejected for analysis paths.
- Lifecycle artifact resolution fails closed under the project root.
- `scan --output` / config `output.path` must resolve under `--project` (V26 hardened in F13.1; absolute/symlink escapes rejected).
- Do not pass `.env`, credential files, or secret stores as `configPath`.

## Dependency acquisition

- Preview install fetches declared runtime npm dependencies from the public registry unless you vendor them yourself.
- Roslyn analyzer restore uses NuGet when you build `tools/csharp-analyzer`.
- Target application dependencies are not installed by FullStack Sync AI.

## Controlled execution

**DISABLED_FOR_PUBLIC_ALPHA.**

- No public CLI execute command
- No MCP tool that runs target application tests
- `get_test_quality` inspects persisted reports only (passive)
- Isolation for any future execution remains partial and out of public-alpha scope

## Responsible disclosure

No dedicated security email has been published for this private preview.

Until a public contact is designated by the owner:

1. Prefer private contact with the repository owner through an already-established channel.
2. Do not file public issues that include exploit details or secrets while the repository remains private.
3. Do not expect a published SLA; response times are not promised.

When the project becomes public, this section should be updated with an owner-approved contact address.

## What we do not claim

- Comprehensive secret scanning
- Formal certification (SOC 2, ISO, etc.)
- That MCP usage is “fully local”
- Safe-to-skip test guarantees
- That every future write path is covered without review (scan report + lifecycle paths are contained; other flags remain least-privilege reviewed)
