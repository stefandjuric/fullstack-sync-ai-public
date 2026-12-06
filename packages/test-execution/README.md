# `@fssync/test-execution`

F10.8 controlled test execution and evidence-backed quality evaluation.

- Explicit `TestExecutionAuthorization` required
- Separate from `@fssync/test-intelligence` (static TI must not depend on this package)
- Importing this package does not start processes
- Modes: `TRUSTED_FIXTURE` | `DOCKER_ISOLATED` (fail closed)
- No MCP tools; no automatic repair; no requirement satisfaction claims

Primary API: `executeAuthorizedTests(request)`.

See `docs/architecture/test-execution-adr.md` and `docs/iterations/f10-8-controlled-test-execution.md`.
