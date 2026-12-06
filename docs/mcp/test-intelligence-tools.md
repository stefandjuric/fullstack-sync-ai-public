# Test Intelligence MCP Tools (F10.9 / F10.10)

Production discovery exposes **19** tools: the original 7 scanner/graph/context tools, 6 Living Documentation tools, and **6 Test Intelligence tools**. F10.10 verified real-world passive MCP workflows on private evaluation artifacts; execution remains outside MCP.

## Capability matrix

| Capability | MCP tool | Status |
| --- | --- | --- |
| Static discovery inventory (persisted) | `get_test_context` | Supported (read persisted TI) |
| Traceability projections | `get_test_context` | Supported (F10.3 APIs) |
| Impact analysis | `get_affected_tests` | Supported (F10.4 / persisted or bounded compute) |
| Gap detection | `detect_test_gaps` | Supported (F10.5) |
| Risk-based planning | `plan_tests` | **EXPERIMENTAL** (F10.6; advertise limitations) |
| Deterministic generation proposals | `generate_tests` | **EXPERIMENTAL** (reviewable only; needs GenerationSemantics) |
| Agent-assisted generation packages | `generate_tests` | **EXPERIMENTAL** (not executable code) |
| Passive execution/quality inspection | `get_test_quality` | Supported (persisted reports only) |
| Actual Vitest trusted-fixture execution | — | Outside MCP (F10.8 PARTIAL); **DISABLED_FOR_PUBLIC_ALPHA** |
| xUnit live execution | — | BLOCKED_DEPENDENCY without restored packages |
| General untrusted-code execution | — | PARTIAL (not COMPLETE) |
| MCP-triggered execution | — | **Unsupported** / DISABLED_FOR_PUBLIC_ALPHA |
| Proposal apply / file writes | — | **Unsupported** |

## Dependency direction

```text
@fssync/mcp-server
  ├─ @fssync/test-intelligence     (domain APIs + projections)
  └─ @fssync/test-execution/passive (report load + projections only)

@fssync/test-intelligence ↛ @fssync/test-execution
@fssync/mcp-server ↛ executeAuthorizedTests / process adapters
```

## Artifact prerequisites

| Tool | Required | Optional |
| --- | --- | --- |
| `get_test_context` | `.fssync/test-intelligence/current.json` | documentation artifact for richer selectors |
| `get_affected_tests` | TI snapshot + (`impact-latest.json` **or** bounded change fields) | |
| `detect_test_gaps` | TI snapshot + (`gaps-latest.json` **or** bounded scope) | documentation rules/requirements |
| `plan_tests` | TI + (`plan-latest.json` **or** gap report; impact optional) | |
| `generate_tests` | TI + (`generation-latest.json` **or** plan-latest.json) | semantics for deterministic items |
| `get_test_quality` | TI snapshot identity + `.fssync/test-execution/*.json` | selectors |

Missing artifacts fail closed with explicit codes (`TEST_INTELLIGENCE_UNAVAILABLE`, `ARTIFACT_MISSING`, `NOT_EXECUTED`, …). MCP does **not** regenerate snapshots via analyzers.

User-facing prepare / refresh:

```bash
fssync refresh --project <dir>
fssync status --project <dir>
```

Standard refresh writes `.fssync/test-intelligence/current.json` (and Living Documentation). It does **not** auto-generate impact/gap/plan/generation proposals or execute tests.

## Freshness / compatibility

Availability values: `AVAILABLE_CURRENT`, `AVAILABLE_STALE`, `HISTORICAL`, `MISSING`, `INCOMPATIBLE`, `CORRUPT`, `INCOMPLETE`, `UNSUPPORTED`.

Stale or mismatched snapshot ids are reported; they are never silently treated as current. Historical execution evidence stays historical.

## Safety

- No target runners, builds, compilation, mutation workers, or workspace creation.
- No proposal application or approved-requirement mutation.
- No external LLM invocation.
- Caller arguments are never interpreted as execution authorization.
- `get_test_quality` is strictly passive.

## Budgets and pagination

Character budgets reuse Living Documentation packing (representative 8k / 16k / 32k; hard max 256 KiB). Responses report `total`, `returned`, `omittedCount`, `nextOffset`, `truncated`, `serializedCharacters`, `serializedUtf8Bytes`. Generation proposals are never truncated into apparently complete code.
