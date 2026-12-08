# Test Execution Authorization and Isolation Policy (F10.8)

## Authorization

Validated `TestExecutionAuthorization` is mandatory before any runner invocation.

Must bind:

- `projectId`, `sourceSnapshotId`
- optional `proposalId` + `proposalContentHash`
- `allowedMode` (`TRUSTED_FIXTURE` | `DOCKER_ISOLATED`)
- `allowedFrameworks`, `allowedWorkspaceRoot`, `allowedTestSelection`
- `allowedMutationOps`, `resourceLimits`, `networkPolicy: disabled`
- `expiresAt`, `explicitCallerApproval: true`

Rejected without inference:

- generation-ready / planning readiness
- proposal presence alone
- MCP tool invocation
- source comments

F10.8 evaluation authorization is restricted to repository-owned synthetic fixtures and disposable evaluation workspaces. No live private customer-repository execution.

## Isolation policy

### Required for untrusted / `DOCKER_ISOLATED`

Verified controls where claimed:

- disposable writable workspace
- original source not mutated
- no docker.sock mount into containers
- network disabled (`--network=none`)
- sanitized environment (no production credentials)
- memory / pids / no-new-privileges
- bounded timeout and output size
- process-tree termination

### `TRUSTED_FIXTURE`

Allowed only for repo-owned synthetic fixtures.
Must be labeled `trusted-fixture` in reports.
Does **not** establish safe execution of arbitrary target code.

### Fail closed

If required isolation for the requested mode cannot be enforced, execution is `BLOCKED` / `ISOLATION_FAILURE`.

Temporary directories and cwd changes are not security sandboxes.

## Resource budgets (campaign defaults)

- max 2 concurrent workers
- max 1 concurrent mutation workspace
- max 12 mutation attempts
- max 3 stability repeats
- max 30 runner invocations
- max 120s per runner
- max 20 minutes campaign wall time

Exceeding limits yields explicit `BUDGET_EXHAUSTED`.
