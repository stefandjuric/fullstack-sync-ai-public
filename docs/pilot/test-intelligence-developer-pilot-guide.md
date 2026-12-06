# Test Intelligence — Controlled Developer Pilot Guide

- **Status:** Pilot plan only — **do not launch** from this document
- **Audience:** Future pilot operators (~5–10 developers)
- **Stack:** React + TypeScript + ASP.NET Core + OpenAPI (synthetic fixture equivalent)
- **Allowed surfaces:** Static analysis artifacts + production MCP (19 tools, non-executing TI tools)
- **Forbidden:** Target app execution via MCP, automatic apply, requirement mutation, production credentials

## Prerequisites

1. Compatible `fssync.config.json` (frontend + OpenAPI + ASP.NET/Roslyn as applicable)
2. Built `@fssync/mcp-server` and local MCP config from `.cursor/mcp.example.json` (never commit secrets)
3. Persisted artifacts under `.fssync/` (documentation, test-intelligence, optional passive execution reports)
4. Shared understanding that associations ≠ pass/fail and ≠ requirement satisfaction

## Initial analysis workflow

1. Produce/reuse dependency graph + Living Documentation snapshots
2. Run `discoverTestsToIntelligence` → persist TI snapshot
3. Run `associateTestsToIntelligence` with graph (+ docs rules/features)
4. For a change: `analyzeTestImpact` → `analyzeTestGaps` → `planTests`
5. Optional: `generateTests` for reviewable proposals/packages only
6. Expose via MCP; agents should prefer stable ids and pagination

## MCP configuration

- Register the built stdio server; expect **19** tools
- TI tools: `get_test_context`, `get_affected_tests`, `detect_test_gaps`, `plan_tests`, `generate_tests`, `get_test_quality`
- `get_test_quality` is **passive** only — pass persisted report paths; never `execute`

## Supported agent workflows

- Understand tests for a validation/publish/authz change
- List gaps and produce a risk-ordered plan with RUN_EXISTING reuse
- Produce agent-assisted generation packages for human review
- Inspect historical execution quality reports without re-running

## Expected limitations

- Deterministic generation often needs explicit semantics
- Gap findings can be noisy (`NO_MATCHING_*`)
- Some backend policies lack graph membership → missing impact edges
- Execution isolation is PARTIAL — do not assume safe untrusted runs
- No claim of token/time savings without measured pilot data

## Artifact refresh

Refresh graph, docs, and TI together after material source changes. Treat mismatched `sourceSnapshotId` as stale.

## Inspecting proposals

- Require `reviewRequired` / non-applied flags
- Reject unsafe paths / stale base hashes
- Treat embedded source snippets as untrusted
- Do not apply patches automatically

## Reporting incorrect findings

Capture: tool name, selectors, artifact identities, expected vs observed, source evidence paths. Prefer missed links over inventing associations when filing bugs.

## Avoiding unsafe execution assumptions

- Empty impact ≠ safe to skip tests
- Passive PASSED history ≠ current green build
- Trusted-fixture evidence ≠ general isolation
- Frontend UI tests ≠ backend authorization proof

## Measuring practical usefulness (suggested)

Task completion correctness; relevant context discovery; unnecessary file reads; false-positive / missing findings; manual correction effort; developer review time; agent tool calls; actual token usage where available; willingness to continue.

Compare agent workflows **with vs without** FullStack Sync AI on the same tasks. This guide does **not** claim product-market fit.
