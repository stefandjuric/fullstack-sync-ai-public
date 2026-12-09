# Contributing

Thank you for interest in FullStack Sync AI. This guide covers the public contributor surface for the developer preview. Maintainer agent rules live in [AGENTS.md](AGENTS.md).

No Contributor License Agreement is in force. Inbound contribution licensing for a future public repository is an **owner decision** (see [docs/owner-release-decision-checklist.md](docs/owner-release-decision-checklist.md)). Do not invent governance commitments here.

## Development setup

Prerequisites:

- Node.js `>=22`
- `pnpm`
- .NET SDK ≥ 8 when working on ASP.NET analysis, Documentation Intelligence accuracy gates, or Roslyn bridge paths (`pnpm build:csharp-analyzer`)

```bash
pnpm install
pnpm build:csharp-analyzer   # required for F9 docs accuracy / Roslyn-semantic fixtures
pnpm build
pnpm test
pnpm lint
pnpm typecheck
```

`csharpAnalyzer: 'auto'` falls back to a labeled static subset when the analyzer DLL is missing. F9 synthetic accuracy gates **require** `roslyn-semantic` and will fail closed with an actionable message instead of silently reporting false recall regressions.

CLI and MCP tests spawn built `apps/cli/dist/main.js` and `apps/mcp-server/dist/main.js` — rebuild after changing those apps.

Branch conventions for the public development workflow: `main` (release-oriented), `develop` (integration), `feature/*`, `fix/*`, plus versioned tags.

Full workflow, history-preservation rules, Conventional Commits, and iteration completion reporting: [docs/development-workflow.md](docs/development-workflow.md).

## Git history and commits (mandatory)

The owner requires a **complete public project with meaningful Git history**.

- Prefer preserving original history (or sanitized history that keeps individual commits, authors, timestamps, and messages). Squashed single-snapshot publication is a **last resort** and needs explicit owner approval.
- Do not fabricate historical commits or contribution activity.
- Commit each completed logical unit of work. Do not bundle multiple finished iterations into one commit.
- Use [Conventional Commits](https://www.conventionalcommits.org/): `feat`, `fix`, `refactor`, `test`, `docs`, `perf`, `build`, `ci`, `chore` (scope by package/area when useful).
- After the public repository transition is approved and completed: push reviewed iteration commits to the public remote, verify the remote SHA, and never treat a local-only commit as “published.”
- Do not force-push. Do not publish secrets, private application source, private datasets, or unauthorized third-party code.
- The initial publication security audit still gates exposure of previously private history (`docs/iterations/f14-oss-1-publication-plan.md`).

## Repository structure

| Path | Role |
| --- | --- |
| `apps/cli` | Argument parsing, lifecycle, reports |
| `apps/mcp-server` | MCP stdio adapter (19 production tools) |
| `packages/openapi` | Local OpenAPI parse (`#/` refs only) |
| `packages/react-analyzer` | Frontend AST structure / calls (ts-morph) |
| `packages/core` | Config, matching, graph build, impact, doctor |
| `packages/graph` | In-memory directed graph |
| `packages/context` | Task envelope assembly |
| `packages/docs` | Living Documentation |
| `packages/test-intelligence` | Test Intelligence (static; no execution package import) |
| `packages/test-execution` | Controlled execution (public alpha disabled; MCP uses `/passive` only) |
| `packages/reporter` | Console/JSON/Markdown rendering |
| `packages/eval` | Offline retrieval eval harness (not product runtime) |
| `fixtures/` | Synthetic regression fixtures |
| `examples/` | Public-compatible walkthrough projects |
| `tools/csharp-analyzer` | Optional Roslyn host (source-build) |
| `tools/release-export` | Sanitized release export (maintainer) |

## Commands

```bash
pnpm fssync -- scan --project fixtures/valid-project --format json
pnpm fssync -- refresh --project fixtures/valid-project
pnpm fssync -- status --project fixtures/valid-project --format json
pnpm fssync-mcp
```

Focused tests: use Vitest filters for the package you changed (for example `pnpm exec vitest run packages/core`).

## Contribution guidelines

1. Prefer a missed issue over a guessed one.
2. Add analyzer rules only with a fixture or unit test that fails when the rule is removed.
3. Unsupported syntax → `UNRESOLVED_CALL` or ignore — do not invent paths/types.
4. Keep file/line/column 1-based and relative to the project root.
5. Do not execute scanned files (`project.emit`, `eval`, `child_process` on scanned trees, etc.). Extend `tests/no-execute.test.ts` when touching scan I/O.
6. Living Documentation approved requirements must never be auto-approved from observations.
7. Do not add a database, dashboard, RAG product index, or AI provider.
8. External integrations should preserve canonical identity and existing intelligence contracts — no parallel graphs or silent schema forks.

## Synthetic fixtures and regression tests

- `fixtures/valid-project` must finish with **zero** findings.
- `fixtures/broken-project` must keep the rule ids asserted in `tests/fixtures.test.ts`.
- Decoy calls in `*.test.ts`, `dist/`, `generated/`, and `node_modules/` must stay invisible to the contract scanner.
- Never import `fixtures/broken-project/apps/web/src/do-not-execute.ts` from the scanner.

When adding coverage, prefer a small synthetic fixture over copying private application code.

## Evidence and provenance

Public claims need reproducible commands and fixtures. Evaluation reports under `docs/iterations/` are internal evidence unless explicitly promoted. Do not invent demo output.

## Bug reports and feature requests

Use the templates under [`.github/ISSUE_TEMPLATE/`](.github/ISSUE_TEMPLATE/) when filing issues.

## Supported contribution areas

- Synthetic fixtures and regression tests
- Documentation accuracy (CLI/MCP schemas, limitations)
- Analyzer precision for supported React/OpenAPI/NestJS/ASP.NET subsets
- Accessibility and clarity of public docs

## Unsupported contribution areas (preview)

- Enabling controlled execution for public alpha
- Auto-applying generated tests
- Publishing packages or changing license metadata without owner approval
- New MCP tools without architect acceptance
