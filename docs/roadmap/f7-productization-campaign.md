# FullStack Sync AI — F6.6h and F7 Developer Productization Campaign

## 0. Autonomous execution authorization
This document is a complete, self-contained specification.
Persist it in the repository before implementation.
Execute all authorized phases autonomously when their acceptance gates pass.
Do not ask for intermediate approval.
Do not stop after producing a plan.
Make routine technical decisions independently.
If a phase is blocked, attempt at most two focused remediation cycles, document the limitation and continue independent safe work.
Maximum campaign duration: 6 hours.
The primary objective is to turn FullStack Sync AI into a maintainable, installable and practically useful developer tool.
Do not continue optimizing retrieval indefinitely on the same benchmark dataset.

## 1. Repository and accepted baseline
Repository: `/home/devuser/Desktop/fullstack-sync-ai`
Read `AGENTS.md` and relevant architecture, package and iteration documentation.
Accepted reports:
- `docs/iterations/f6-6f-adaptive-context-report.md`
- `docs/iterations/f6-6g-integrated-adaptive-report.md`
- `docs/roadmap/f6-6g-integrated-adaptive-campaign.md`
- `docs/roadmap/f6-6g-progress.md`

Current reported state:
- 10 packages build successfully.
- Lint passes.
- Typecheck passes.
- 30 Python tests pass.
- 359 TypeScript tests pass across combined execution and isolated reruns.
- Two subprocess-heavy tests timed out during the complete suite.
- Stable production MCP defaults remain unchanged.
- Integrated adaptive graph-first mode is available experimentally.
- Graph recall: 66/67 on the frozen Synprivx dataset.
- Zero spill events across 18 evaluated sessions.
- Adaptive MCP achieved correctness parity with Native Cursor.
- Adaptive MCP reduced uncached input by 15.9% on the primary balanced benchmark.
- Adaptive MCP still increased cross-layer total session tokens by 11.3%.
- Production promotion gates G3 and G5 were not fully satisfied.
The integrated adaptive MCP must remain experimental.
Do not change production defaults.
Embeddings remain deferred.

## PHASE A — F6.6h.1: Deterministic release validation
Investigate the two timeout failures in `packages/eval/src/mcp-benchmark.test.ts`.
Reproduce them under controlled conditions.
Identify root cause (CPU contention, process startup, excessive repeated fixture initialization, subprocess cleanup, build execution, timeout assumptions, or other concrete issue).
Do not simply increase all test timeouts without investigating root cause.
Improve test isolation, fixture reuse or execution configuration where justified.
Ensure the release validation process uses bounded concurrency.
Run the entire TypeScript suite in one controlled execution.
Run all Python suites.
Document exact exit codes, failures, skips and durations.
Preserve meaningful existing assertions.
Do not hide flaky behavior.

## PHASE B — F6.6h.2: Task-oriented MCP operation experiment
Investigate whether fewer, more targeted MCP calls can reduce agent interaction overhead and repeated context processing.
Inspect existing MCP tools (`get_task_context`, `get_change_impact`, `get_contract_operation`, `get_dependency_graph`, `get_findings`, `get_scan_summary`, `scan_project`), graph-first retrieval, complete-file context, freshness protections, byte-budget enforcement, and previous raw telemetry.
Implement at most one or two narrowly scoped experimental composite operations if justified by evidence (e.g. `analyze_api_change`), strictly opt-in behind explicit configuration so default production MCP tool-discovery payload does not increase.
Reuse existing deterministic components; no LLM classifier; preserve freshness, redaction, untrusted-data protections, and final serialized UTF-8 byte budgets.
Validate with real MCP stdio integration tests and deterministic offline evaluation (no live coding-agent sessions).

## PHASE C — F7.1: Developer CLI audit and completion
Inspect all existing CLI entry points and packages first; reuse existing functionality.
Provide consistent CLI operations equivalent to: `init`, `scan`, `doctor`, `explain`, `impact`, `mcp`, `--help`, `--version`.
Requirements: predictable argument parsing, useful help text, clear human-readable errors, machine-readable JSON output, stable documented exit codes, explicit project-root selection, non-destructive defaults, no hardcoded user paths, works from external directories and paths with spaces/non-ASCII characters.
Init must not overwrite existing config without explicit authorization and supports dry-run/preview.
Scan distinguishes contract errors, warnings, unresolved calls, unsupported patterns, missing artifacts, and scanner failures.

## PHASE D — F7.2: Project discovery and configuration inference
Inspect existing discovery capabilities; detect only what current analyzers support (`package.json`, workspace manifests, `tsconfig`, React source roots, OpenAPI JSON artifacts, ASP.NET Core project/solution files for context, monorepo layouts).
Distinguish confirmed structure, likely candidates, ambiguous candidates, missing requirements, unsupported projects.
Never silently pick an arbitrary candidate when multiple frontend roots or OpenAPI files exist.
Filesystem safety: stay strictly inside project root, exclude `node_modules`, `.git`, build outputs, vendor, generated, sensitive env files; never execute app code or scripts.
Test with deterministic repository-owned fixtures covering all 10 required scenarios.

## PHASE E — F7.3: Configuration schema and onboarding experience
Inspect current `fssync.config.json` model; provide machine-readable JSON Schema (`fssync.config.schema.json`) aligned with Zod validation, preserving 100% compatibility with existing accepted configs (including frozen Synprivx).
Provide practical onboarding workflow, synthetic example configurations, OpenAPI troubleshooting, and supported vs unresolved pattern docs.

## PHASE F — F7.4: Cursor and Codex integration
Inspect locally available Cursor and Codex capabilities and official conventions without touching global settings or credentials.
Cursor: project-scoped MCP template, minimal recommended stable skill, separate clearly labeled experimental adaptive skill (never default).
Codex: investigate verified MCP configuration mechanisms (only document verified mechanisms, clearly distinguishing verified vs examples).
Verify via disposable projects and real stdio MCP protocol tests (no live model sessions).

## PHASE G — F7.5: Developer diagnostics and usability
Implement/improve `doctor` command checking Node.js version, package installation, config validity, frontend root, OpenAPI availability & parsing, supported analyzer capabilities, MCP startup readiness, filesystem permissions, experimental config validity.
Actionable structured + human diagnostics (problem, affected path/component, severity, suggested resolution, whether scanning can continue); opt-in debug details; no stack-trace spam; never auto-install prerequisites.

## PHASE H — F7.6: Packaging and installation
Prepare an installable local developer-preview tarball (`pnpm pack` or equivalent smallest maintainable single-package/bundled distribution strategy — do NOT publish to npm).
Include all required runtime artifacts (`dist/`, schema, CLI + MCP entrypoints) and exclude secrets, snapshots, transcripts, benchmarks, temp files, dev configs.
Install tarball into a clean disposable project outside the source repo and verify `--help`, `--version`, `init`, config validation, `scan`, `doctor`, `explain`, `impact`, MCP startup, and representative MCP tool calls.

## PHASE I — F7.7: Multi-project generalization
Evaluate across 7 deterministic representative fixtures:
1. Small React + OpenAPI project.
2. Multi-feature frontend project.
3. Frontend/backend monorepo layout.
4. Multiple API clients.
5. Ambiguous OpenAPI configuration.
6. Dynamic/unsupported API-call patterns.
7. Larger synthetic repository (`>= 500` meaningful source files — explicitly labeled synthetic).
Measure discovery correctness, config usability, scan correctness, finding quality, false positives, unresolved patterns, runtime duration, dependency graph size, MCP tool usability, and serialized context budgets.

## PHASE J — F7.8: Developer preview preparation
Prepare accurate, hype-free developer-facing `README.md`, complete 10-step disposable-project example workflow, developer-preview changelog, known limitations, packaging inventory, supported Node versions, installation instructions, config schema, example project, troubleshooting guide, security/privacy docs, and proposed versioning strategy.

## 3. Explicit exclusions
No embeddings, vector DB, cloud scanning, SaaS dashboard, accounts, billing, telemetry upload, cloud agent platform, unverified frameworks, live coding-agent benchmark sessions, paid external APIs, production default promotion of adaptive retrieval, commits, pushes, or npm publishing.

## 4. Safety and preservation
Preserve existing user changes, historical benchmark artifacts, live Synprivx/Synprivy/DevBridge, and global Cursor/Codex configs. Leave all changes uncommitted for architect review.

## 5. Persistent checkpoints & Final deliverables
- `docs/roadmap/f7-productization-campaign.md`
- `docs/roadmap/f7-productization-progress.md`
- `docs/iterations/f7-productization-campaign-report.md` (20 sections)
