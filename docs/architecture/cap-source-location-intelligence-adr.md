# ADR — CAP Source Location Intelligence

- **Status:** Accepted for F15.3; **amended for F15.3.1**
- **Date:** 2026-12-11
- **Iteration:** F15.3 / F15.3.1
- **Related:** F14.3 CSN importer, evidence model, F14.7 unified context, F14.8 authentic CAP eval, F15-R2 external MCP (docs only; no search_model)

## Context

Agents need project-relative CDS declaration locations for CAP entities, elements, services, projections, and operations. Default `cds compile --to json` artifacts used by F14.8 **omit** `$location`. Official CAP APIs support opt-in location metadata:

- `cds.compile(..., { locations: true })` — start positions
- `@sap/cds-compiler` `withLocations: 'withEndPosition'` — enumerable start+end on the **name token**

F15.3 delivered Hybrid D without ordinary-CSN indexing, declaration-body verification, or ambiguous-candidate production. F15.3.1 completes those bounded gaps.

## Decision

Select **Hybrid D**:

1. **Passive extraction (A)** of compiler-provided `$location` / `location` from imported CSN.
2. **User-controlled / evaluation-time enrichment (B)** with `withLocations: 'withEndPosition'` under `.local/` or an explicit maintainer workflow — never ordinary production analysis or context requests.
3. **Bounded read-only CDS declaration indexing (C′)** over authorized project `.cds` files as a fallback when CSN lacks locations. Lexical/brace-aware only; not a full CDS grammar or compiler.
4. **Source verification** of identity, fingerprints, name tokens, and (when supported) declaration spans; emit `ambiguous` with bounded `candidates[]` instead of silent first-match.
5. Reject embedding a complete CDS parser/compiler as the primary approach.
6. Reject SAP MCP `search_model`.

## Coordinate conventions

- Line and column are **1-based**.
- Columns use UTF-16 code units (JavaScript string indices).
- When only `line`/`col` are present, record a **start-only** location; do **not** claim a complete declaration span.
- When `endLine`/`endCol` are present from the compiler, treat them as the **name-token span** unless independently source-verified as a wider declaration span.
- `spanCompleteness: 'declaration-verified'` requires independently validated declaration boundaries; preserve compiler name-token ends in `nameTokenSpan` when the primary `span` is upgraded.
- Paths are normalized to project-relative POSIX form; absolute/escape paths are rejected.

## Origins and confidence

| Origin | Meaning |
| --- | --- |
| `compiler-declared` | Present in imported CSN `$location` |
| `source-verified` | Location confirmed against current source fingerprint + identity evidence |
| `inferred` | Single index candidate without compiler coords (must verify before `current`) |
| `ambiguous` | Multiple candidates; `candidates[]` required |
| `unresolved` | Missing or rejected |

Stale source fingerprints invalidate `current` claims. Missing positions are never fabricated. Source-location freshness is distinct from CSN model freshness.

## Consequences

- Graph schema `1.1.0` unchanged — locations are intelligence evidence, not dependency edges.
- Context packing surfaces compact location fields (including bounded candidates) for selected CSN items within existing budgets.
- MCP inventory remains 19; no automatic compiler execution; no LIVE_OPT_IN.
- Ordinary installation does not require SAP MCP, ONNX, Docker, or CAP compiler dependencies.
