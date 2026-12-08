# Public Distribution ADR (F11.5 / F11.6)

- **Status:** Accepted for F11.5 technical packaging; F11.6 clean-environment verification complete; F12 public docs/DX complete; F13.1 technical gate complete (V26 hardened); F13.2 internal RC regenerated; F13.2b Apache-2.0 applied (Decision A); owner decisions B–J PENDING; not publication authorization
- **Date:** 2026-12-06
- **Public readiness:** NOT READY

## Decision

Ship a **single consolidated npm-compatible developer-preview package** named `fullstack-sync-ai` (registry currently unpublished / 404 as of 2026-12-06; availability is not a reservation), built by `scripts/pack-preview.mjs`.

Do **not** introduce a new bundler or multi-package publish graph in F11.5/F11.6.

## Installation entry points

| Surface | Binary / entry | Notes |
| --- | --- | --- |
| CLI | `fssync`, `fullstack-sync-ai` → `dist/cli/main.js` | Commands: init, doctor, scan, status, refresh, explain, impact, mcp |
| MCP | `fssync-mcp` → `dist/mcp/main.js` | stdio; newline-delimited JSON-RPC; 19 production tools |
| Library | `exports['.']` → core index; `./passive-execution` → passive report reader | No public execute API |

## Runtime package closure (compiled into one tarball)

Required internal modules rewritten to relative imports:

`openapi`, `graph`, `react-analyzer`, `core`, `context`, `retrieval`, `reporter`, `docs`, `test-intelligence`, `test-execution` (passive surface; execution-engine modules omitted from the tarball where feasible), `cli`, `mcp-server`.

External runtime dependencies (declared, not vendored in the tarball):

- `@modelcontextprotocol/server`
- `ts-morph`
- `typescript`
- `zod`

Node.js: `>=22`.

## Clean-environment install (F11.6)

Verified install workflow (disposable directory outside the development monorepo):

```bash
npm install --ignore-scripts --no-fund --no-audit \
  /path/to/fullstack-sync-ai-0.1.0-preview.1.tgz
```

- Use an isolated npm cache; leave `NODE_PATH` unset.
- Do not link against the development workspace.
- F11.5 `npm --offline` install was BLOCKED_DEPENDENCY; F11.6 authorized bounded registry acquisition for declared dependencies only.
- Also verified inside `node:22-alpine` with the tarball mounted read-only.

Recorded internal release candidate (F13.2b):

- Path: `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz`
- SHA-256: `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`
- Size / entries: 696275 bytes / 434
- Supersedes F13.2 pack SHA-256: `9997d8414d2a31666f48e10d0231d00413d3fc0ddafa7b93ed566aea5a44926e`
- Supersedes pre-V26 pack SHA-256: `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4`

## License metadata

Preview package stamps `license: "Apache-2.0"` and `private: true` (owner Decision A).  
LICENSE/NOTICE ship in the tarball. Public publication remains blocked by remaining owner gates (B–J).

## Roslyn / .NET

Roslyn analyzer ships as **source under `tools/csharp-analyzer`** in the sanitized source export. Prebuilt DLLs are **not** bundled in the npm preview tarball (unreviewed binary policy).

Prerequisites when `backend.csharpAnalyzer=roslyn|auto`:

- .NET SDK ≥ 8
- Local build of `Fssync.CSharpAnalyzer.dll`
- Or `FSSYNC_CSHARP_ANALYZER` pointing at a built DLL

`csharpAnalyzer=roslyn` never silently downgrades. `auto` may fall back to the static subset with explicit diagnostics.

F11.6 verified disposable source build of the analyzer and successful analysis with `FSSYNC_CSHARP_ANALYZER` on Linux x86_64 only.

## Controlled execution

`DISABLED_FOR_PUBLIC_ALPHA`.

- No public CLI execute command
- No `execute_tests` MCP tool
- Preview tarball excludes `execute.js` and related engine modules where feasible
- MCP may use `@fssync/test-execution/passive` only

## Staging locations (ignored)

- Source candidate: `.local/release-export/candidate`
- Package candidate: `.local/pack-preview/*.tgz`

## Source build from sanitized export (F11.6)

Sanitized export includes workspace manifests, lockfile, TypeScript packages, and analyzer sources. Isolated verification:

```bash
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
```

Status: `SOURCE_BUILD_VERIFIED` on Linux x86_64 (F11.6 evidence).

## Non-goals

- npm publish, GitHub release, public remote, visibility change
- New MCP tools / frameworks / dashboard
- Owner license approval (F12/F13)
- Full historical private-name documentation campaign (F12)
- Cross-platform claims without evidence
