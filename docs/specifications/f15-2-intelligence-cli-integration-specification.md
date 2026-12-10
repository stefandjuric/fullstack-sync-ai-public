# F15.2 — Intelligence CLI Integration (specification only)

- **Status:** Prepared scope — **not implemented in F15.1**
- **Depends on:** F15.1 multi-artifact OData inventory, F14.5 lifecycle, F14.6 orchestration
- **Does not authorize:** npm release, new MCP tools, automatic provider execution

## Objective

Expose existing passive intelligence library capabilities through a simple, explicit, local-first CLI workflow.

## Investigate before naming commands

Inspect current `@fssync/cli` conventions for `init`, `doctor`, `scan`, `status`, `refresh`, `explain`, `impact`, and `mcp`. Prefer extending existing commands where architecturally appropriate rather than inventing parallel surfaces.

## Recommended scope

1. **Provider discovery projection** — surface F14.5 candidates and configuration readiness without importing.
2. **Explicit artifact import** — caller-selected SARIF / CSN / OData paths (including multi-path OData from F15.1).
3. **Intelligence status** — inventory freshness, aggregate completeness, generationConsistency.
4. **Incremental refresh** — wrap `refreshIncrementalIntelligence` with explicit selection and dry-run.
5. **Correlation preparation** — optional recompute after imports; never silent.
6. **Readiness diagnostics** — blocked/missing/multiple-candidate guidance.

## Constraints

- Passive and local-first only
- No automatic scanner / `cds` / `$metadata` execution
- No new MCP tools by default
- Preserve `includeIntelligence` MCP opt-in semantics
- Keep controlled execution disabled for public alpha

## Out of scope for F15.2 kickoff

- Live OData connectors
- Pair-level incremental correlation
- SQLite / second retrieval engine
- Graph schema changes
