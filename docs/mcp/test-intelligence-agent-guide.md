# Test Intelligence Agent Guide (F10.9)

Practical workflow for coding agents using the six Test Intelligence MCP tools.

## When to call which tool

| Goal | Call | Do not call |
| --- | --- | --- |
| A. Understand existing tests for a source change | `get_test_context` → `get_affected_tests` | `generate_tests` first |
| B. Find missing validation boundary tests | `detect_test_gaps` (rule/API scope) | Assume absent association = confirmed gap |
| C. Review authz / ownership gaps | `detect_test_gaps` + `plan_tests` | Downgrade integration needs to unit for convenience |
| D. Lowest adequate test level | `plan_tests` | Ignore `testLevel` / `minimumAdequateLevel` |
| E. Extend instead of duplicate | `plan_tests` (`EXTEND_EXISTING` / `ADD_PARAMETER_CASE`) | Blind `CREATE_NEW_TEST` |
| F. Deterministic proposal | `generate_tests` with generation-ready plan item | Apply patch automatically |
| G. Agent-assisted integration package | `generate_tests` agent package | Treat instructions as executable code |
| H. Prior mutation/stability evidence | `get_test_quality` | Infer current pass/fail from history |
| I. Stale / missing artifacts | Read error codes; refresh offline | Ask MCP to re-analyze the whole project |

## Identity handoff

Reuse stable ids between tools:

1. `get_test_context` → `testCase.id`, subject `canonicalId`, `businessRuleId`, `apiOperation`
2. `get_affected_tests` → finding `testCaseId`, `changeId`
3. `detect_test_gaps` → finding / scenario ids, rule ids
4. `plan_tests` → `items[].id`, generation handoff readiness
5. `generate_tests` → `planItemIds`
6. `get_test_quality` → `runId`, `mutationId`, `testCaseId`

Do not resend full snapshots. Point at project-relative artifact paths when needed.

## Interpreting evidence

- Associations never claim requirement satisfaction (`satisfactionClaim: unverified`).
- Discovered tests are not current pass/fail evidence.
- Historical execution is not current.
- Trusted-fixture results are not verified general isolation.
- TRX ingest is not live xUnit success.
- Agent packages: authoritative task instructions vs untrusted source snippets.

## Blocked / stale results

- `ARTIFACT_MISSING` / `TEST_INTELLIGENCE_UNAVAILABLE` → prepare artifacts offline.
- `ARTIFACT_INCOMPATIBLE` / `CROSS_PROJECT_ARTIFACT` → do not force continue.
- Generation `BLOCKED` / `STALE_INPUT` → fix plan handoff or base hash; do not forge readiness.
- `get_test_quality` `NOT_EXECUTED` → no report; MCP cannot authorize execution.

## Why MCP does not authorize target execution

Execution requires an explicit offline `TestExecutionAuthorization` in `@fssync/test-execution`. MCP arguments are never authorization. F10.8 readiness remains **PARTIAL**.

## Why passing tests do not prove requirement satisfaction

Static associations and even historical PASSED outcomes leave `requirementSatisfactionClaim: unverified`. Approval stays human.

## Minimal examples

```json
{ "name": "get_test_context", "arguments": {
  "projectPath": "/abs/project",
  "sourceSymbolId": "calc:add",
  "characterBudget": 16000
}}
```

```json
{ "name": "get_affected_tests", "arguments": {
  "projectPath": "/abs/project",
  "usePersistedImpactReport": true,
  "characterBudget": 16000
}}
```

```json
{ "name": "generate_tests", "arguments": {
  "projectPath": "/abs/project",
  "planItemIds": ["plan:create-boundary"],
  "characterBudget": 32000
}}
```

```json
{ "name": "get_test_quality", "arguments": {
  "projectPath": "/abs/project",
  "executionReportPath": ".fssync/test-execution/latest.json"
}}
```
