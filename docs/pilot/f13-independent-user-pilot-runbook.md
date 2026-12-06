# F13 — Independent user pilot runbook (preparation only)

**Status:** Prepared for a future F13.3 pilot. **No pilot has occurred** under this runbook. Do not contact external developers until owner decision **I** is APPROVE. No telemetry.

## Target

An independent developer with a supported React + TypeScript frontend and OpenAPI 3.x JSON contract, optionally ASP.NET Core or NestJS.

## Eligibility

- Node.js ≥22
- Local OpenAPI 3.x JSON available
- Willing to install a **private preview tarball** (until publication)
- Willing to use project-local MCP config
- Understands static-analysis limitations and DISABLED controlled execution
- Linux preferred (only OS with clean-environment verification evidence); other OS participation is exploratory and unverified

## Prerequisites

- Preview tarball + verified SHA-256 (below)
- Optional: .NET SDK ≥ 8 + built Roslyn analyzer for ASP.NET Roslyn mode
- AI coding agent with MCP stdio support (Cursor verified at transport level)

## Release candidate (F13.2b)

| Field | Value |
| --- | --- |
| Filename | `fullstack-sync-ai-0.1.0-preview.1.tgz` |
| Maintainer staging path | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| SHA-256 | `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` |
| Metadata | `private: true`, `license: Apache-2.0`, unpublished |
| Supersedes | `9997d8414d2a31666f48e10d0231d00413d3fc0ddafa7b93ed566aea5a44926e` (F13.2) and `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4` (pre-V26 — do not distribute) |

Verify before install:

```bash
sha256sum fullstack-sync-ai-0.1.0-preview.1.tgz
# expect 029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866
```

## Installation

Follow [../quickstart.md](../quickstart.md):

```bash
npm install --ignore-scripts --no-fund --no-audit ./fullstack-sync-ai-0.1.0-preview.1.tgz
./node_modules/.bin/fssync --version
# expect 0.1.0-preview.1
```

## Initial configuration

```bash
fssync init --project <app>
fssync doctor --project <app>
```

Resolve ambiguous discovery manually. Do not commit secrets into config.

## First useful analysis task

```bash
fssync scan --project <app>
fssync refresh --project <app>
fssync status --project <app>
fssync impact --project <app> --operation "GET /api/<known-operation>"
```

Success signal: at least one actionable contract finding, impact view, or documentation/test inventory the developer finds useful.

## First useful MCP task

1. Configure project-local `fssync-mcp`.
2. Confirm 19 tools.
3. `scan_project` + `list_features` or `get_test_context`.
4. Ask a grounded question with evidence citations.

## Feedback questions

1. Installation friction (Node, npm, path, Roslyn)?
2. Analysis correctness (false positives/negatives, unresolved calls)?
3. Missing evidence that blocked a task?
4. Unexpected behavior (stale artifacts, MCP errors, confusing status)?
5. Did you refresh after a real edit?
6. Privacy expectations clear (MCP client may exfiltrate tool output)?
7. Would you continue using it next week?

## Privacy expectations

- Analysis local; artifacts under `.fssync/`
- MCP host may send results to a model provider
- No product telemetry in this pilot design

## Uninstallation and cleanup

```bash
# remove package from the pilot project
npm uninstall fullstack-sync-ai
# remove derived artifacts if desired
rm -rf <app>/.fssync
# remove project MCP config if added
rm -f <app>/.cursor/mcp.json
```

## Proposed success criteria (for F13.3 evaluation)

- [ ] Independent installation succeeds
- [ ] Developer obtains ≥1 useful result on a supported project
- [ ] Developer correctly understands stated limitations
- [ ] Developer successfully refreshes application knowledge after an explicit artifact refresh
- [ ] Developer voluntarily provides feedback
- [ ] Continued usage assessed without intrusive telemetry

## Explicit non-claims

- This document does not record completed pilot results.
- F11.6 / F13.2 maintainer verification is not an independent user pilot.
- Owner decision I remains PENDING until signed.
