# ADR: Controlled Test Execution (`@fssync/test-execution`)

- **Status:** Accepted for F10.8 (PARTIAL readiness); F10.9 passive MCP report inspection added; F10.10 confirmed PARTIAL (not COMPLETE)
- **Date:** 2026-12-05 (updated F10.10)
- **Package:** `@fssync/test-execution`
- **Schema:** `TEST_EXECUTION_SCHEMA_VERSION = 1.0.0`
- **Engine:** `f10.8.0`

## Decision

Introduce a **separate** execution package for explicitly authorized test execution and evidence-backed quality evaluation.

Static Test Intelligence (`@fssync/test-intelligence`) remains non-executing by default.

### Dependency direction

```text
@fssync/test-execution  -->  @fssync/test-intelligence
@fssync/test-intelligence  -X->  @fssync/test-execution
@fssync/core / scan path  -X->  @fssync/test-execution
@fssync/mcp-server  -->  @fssync/test-execution/passive   (read-only)
@fssync/mcp-server  -X->  executeAuthorizedTests / process adapters
```

Importing `@fssync/test-execution` does not start processes.
Importing `@fssync/test-execution/passive` only loads/validates/projects persisted reports.
Calling static TI APIs does not execute target tests.

## Why separate

1. Prevent static consumers from inheriting process-execution capabilities.
2. Keep no-execute scanner guarantees intact.
3. Allow fail-closed isolation policy without weakening discovery/generation.

## Authorization

Execution requires a validated `TestExecutionAuthorization` binding project, snapshot, optional proposal hash, mode, frameworks, disposable workspace, selection, mutation ops, resource limits, `networkPolicy: disabled`, expiration, and `explicitCallerApproval: true`.

Not authorization:

- generation-ready flags
- proposals alone
- source comments
- MCP requests

Authorization is an application-level control, not proof of authenticated human identity.

## Isolation

| Mechanism | Status |
| --- | --- |
| Docker (`--network=none`, memory/pids, `no-new-privileges`, no docker.sock mount) | Verified when local images present |
| Host bwrap / unshare | Unavailable on this host |
| Temporary directories / cwd changes | Not a security sandbox |
| `TRUSTED_FIXTURE` | Permitted for repo-owned synthetic fixtures; labeled distinctly |

**Verdict:** `PARTIAL` — trusted-fixture execution + verified Docker controls. Not COMPLETE for arbitrary untrusted code.

## Execution modes

- `TRUSTED_FIXTURE` — repo-owned fixtures; sanitized env; not sandboxed untrusted execution
- `DOCKER_ISOLATED` — fail closed unless Docker isolation capabilities are verified

## Lifecycle and outcomes

Run lifecycle is separate from per-test outcomes.
Missing runner results never become `PASSED`.
Zero exit code alone does not establish that intended tests ran.
Compilation success is not execution success.

## Mutation and quality

Bounded TypeScript AST mutation operators only.
C# mutation unsupported in F10.8.
Quality dimensions remain separate — no aggregate score, no requirement satisfaction claims.

## MCP

F10.8 added **zero** MCP tools.
F10.9 exposes **passive** `get_test_quality` over persisted reports via `@fssync/test-execution/passive`.
MCP never exposes `execute_tests` / `run_mutations`, never treats tool args as authorization, and never claims F10.8 PARTIAL readiness is COMPLETE.

## Out of scope

F10.9+, live private customer-repository execution, automatic repair, automatic apply outside disposable workspaces, network dependency installation, container image pulls.
