# F10.1 — Test Intelligence Foundation

- **Date:** 2026-12-05
- **Status:** COMPLETE — stopped for architect review (no commit)
- **Branch:** `feature/context-budget-optimization` @ `7f4bc1e` (+ large pre-existing uncommitted F6–F9 tree; preserved)
- **ADR:** `docs/architecture/test-intelligence-adr.md`
- **Package:** `@fssync/test-intelligence` schema `1.0.0`
- **Examples:** `packages/test-intelligence/examples/foundation-snapshot.json`
- **Synthetic sources:** `fixtures/test-intelligence-foundation/`
- **Evaluation JSON:** `docs/iterations/f10-1-foundation-evaluation.json`

## Architect inputs preserved

- F9.9 provisionally accepted: **READY_FOR_CONTROLLED_DEVELOPER_PILOT**
- F10.1 authorized; F10.2–F10.10 not implemented
- F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**
- Existing 13 MCP tools unchanged
- No live Synprivx/Synprivy analysis; no commits/pushes
- Pre-existing uncommitted work left intact

## Material discrepancies (repo vs prior F9 “do not begin F10” text)

| Item | Disposition |
| --- | --- |
| AGENTS.md / F9 reports said do not begin F10 without acceptance | Updated: F10.1 authorized; F10.2+ still gated |
| Graph `TEST` node type vs Roslyn wiring | Inventory: Roslyn tests often land as `FUNCTION` + `metadata.role=test`, not `TEST` nodes |
| Frontend test files | Analyzer skips `*.test.ts` — discovery deferred to F10.2 |
| Docs `TestReference` | Reused via bridge; not duplicated as the rich inventory model |

## Existing capability inventory (concise)

| Capability | Status |
| --- | --- |
| Graph `TEST` node type | Implemented (schema); incompletely used in producers |
| Roslyn test observations (framework/class/method/span/string assertions) | Implemented and partially evaluated |
| Frontend/Vitest/Jest/RTL test observations | Not implemented (files skipped) |
| Docs thin `TestReference` + `coverageClaim: discovered-only` | Implemented and verified in F9 |
| Evidence / SourceChunk / requirement associations | Implemented (docs/core) |
| `analyzeChangeImpact` | Implemented (reuse later; not wrapped in F10.1) |
| Business-rule observations + unassigned rules | Implemented (F9) |
| no-execute safety | Implemented; extended for TI foundation |
| Automatic assertion intelligence / gap / planning / generation / runner / MCP TI tools | Not implemented (planned F10.2+) |

## Architecture decision

Dedicated `@fssync/test-intelligence` package with dependencies on `@fssync/docs` + `@fssync/core` + `zod`. No new external dependencies. No circular docs↔TI dependency. Second graph forbidden.

## Contracts delivered

`TestIntelligenceSnapshot` / artifact, suites, cases, frameworks, assertions, subjects, evidence links (compose docs `EvidenceReference`), associations, scenarios, execution references, diagnostics, faceted coverage, summary. Identity helpers + deterministic serialization + atomic persistence.

Mandatory separations enforced in schema/validation:

- Observed implementation vs approved requirements vs assertions vs proposed scenarios vs execution
- Static discovery vs `PASSED`/`FAILED`
- `satisfactionClaim: 'unverified'` / scenario `normativeStatus: 'not-a-requirement'`
- Forbidden aggregate coverage claims structurally false/null

## Fixture highlights

Manually constructed records covering: React component + validation tests, ASP.NET handler + business-rule + auth tests, multi-assertion, multi-subject, unassigned test, ambiguous associations, parameterized theory, duplicate names across suites, approved Draft-only requirement, observed Archived rejection, proposed Published-rejection scenario, historical FAILED execution ref, unresolved requirement↔assertion comparison diagnostic.

**Requirement not marked satisfied** despite partial Archived assertion coverage.

## Validation results

```text
pnpm --filter @fssync/docs build
pnpm --filter @fssync/test-intelligence build
pnpm --filter @fssync/test-intelligence typecheck
pnpm exec eslint packages/test-intelligence
pnpm exec vitest run packages/test-intelligence/src/foundation.test.ts tests/no-execute.test.ts
→ 24/24 passed (17 foundation + 7 no-execute, including new TI case)
```

## Public interfaces (entry)

See `packages/test-intelligence/src/index.ts`: schema versions, types/enums, identity helpers, `validate*` / `serialize*` / file IO, `buildFoundation*`, `toDocsTestReference`.

## Known limitations

- No automatic discovery or assertion extraction
- Framework ids in the model ≠ analyzer support
- Roslyn `FUNCTION`+`role:test` vs graph `TEST` normalization deferred
- No MCP / CLI / impact / gap / planning / generation / runner
- Historical execution refs are manually constructed samples only

## Recommended F10.2 scope

Static discovery adapters populating these contracts from Vitest/Jest/RTL and Roslyn/xUnit observations where reliable; structured assertion extraction with explicit unsupported/unresolved paths; prefer miss over guess; extend no-execute; no execution engine; no MCP tools yet.

## Files for next session

Listed in `docs/roadmap/f10-test-intelligence-progress.md`.
