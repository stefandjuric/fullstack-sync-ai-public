# ADR — CAP Source Location Intelligence

- **Status:** Accepted for F15.3
- **Date:** 2026-12-11
- **Iteration:** F15.3
- **Related:** F14.3 CSN importer, evidence model, F14.7 unified context, F14.8 authentic CAP eval, F15-R2 external MCP (docs only; no search_model)

## Context

Agents need project-relative CDS declaration locations for CAP entities, elements, services, projections, and operations. Default `cds compile --to json` artifacts used by F14.8 **omit** `$location`. Official CAP APIs support opt-in location metadata:

- `cds.compile(..., { locations: true })` — start positions
- `@sap/cds-compiler` `withLocations: 'withEndPosition'` — enumerable start+end on the **name token**

## Decision

Select **Hybrid D**:

1. **Passive extraction (A)** of compiler-provided `$location` / `location` from imported CSN (already partially implemented).
2. **Evaluation-time enrichment (B)** for authentic corpora only: isolated compile with `withLocations: 'withEndPosition'` under `.local/` — never production analysis paths.
3. **Bounded read-only source verification** against authorized project `.cds` files (existence, containment, fingerprint, identity evidence near coordinates).
4. Reject a complete CDS parser as the primary approach (C).
5. Reject SAP MCP `search_model` (E).

## Coordinate conventions

- Line and column are **1-based**.
- When only `line`/`col` are present, record a **start-only** location; do **not** claim a complete declaration span.
- When `endLine`/`endCol` are present from the compiler, treat them as the **name-token span** unless independently source-verified as a wider declaration span.
- Paths are normalized to project-relative POSIX form; absolute/escape paths are rejected.

## Origins and confidence

| Origin | Meaning |
| --- | --- |
| `compiler-declared` | Present in imported CSN `$location` |
| `source-verified` | Compiler location confirmed against current source fingerprint + identity evidence |
| `inferred` | Heuristic candidate (must not be labeled exact/current without verification) |
| `ambiguous` | Multiple candidates |
| `unresolved` | Missing or rejected |

Stale source fingerprints invalidate `current` claims. Missing positions are never fabricated.

## Consequences

- Graph schema `1.1.0` unchanged — locations are intelligence evidence, not dependency edges.
- Context packing surfaces compact location fields for selected CSN items within existing budgets.
- MCP inventory remains 19; no automatic compiler execution; no LIVE_OPT_IN.
