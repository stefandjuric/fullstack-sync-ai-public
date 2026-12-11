# F15.4 — CAP Semantic Depth (bounded specification)

- **Status:** Spec only — **not implemented in F15.3.1**
- **Date:** 2026-12-11
- **Depends on:** F15.3 / F15.3.1 CAP source-location & navigation

## Objective

Deepen CAP semantic understanding beyond declaration navigation: aspects/extensions, handlers, CQL/CQN, and authorization correlation — without breaking passive defaults.

## In scope (later iteration)

1. Aspects, extensions, and inheritance beyond the flat CSN + lexical index subset
2. CAP event handler semantic analysis (Node/TypeScript; no target execution)
3. CQL / CQN understanding for queries and projections
4. Authorization (`@restrict`, roles) correlation with docs + model + handlers
5. Deeper projection / redirect / mixin semantics
6. Quoted-identifier and advanced naming edge cases beyond F15.3.1 best-effort support

## Explicit non-goals (carry forward)

- No LIVE_OPT_IN external MCP / `search_model` execution
- No production CAP compiler execution on ordinary analysis/context paths
- No new MCP tools unless separately authorized (inventory stays 19 unless changed by ADR)
- No second retrieval engine or authoritative dependency-graph mutation for model relations
- No paid inference / AI provider calls
- Publication remains `NOT_READY_FOR_PUBLICATION` until enterprise evaluation completes

## Inputs from F15.3.1

- Verified declaration spans and ambiguous candidates
- Ordinary vs enriched CSN coverage metrics
- Practical user navigation guide
- Independent ≥30-task navigation corpus pattern

## Exit criteria (preview)

Separate acceptance matrix required before implementation. Do not begin F15.4 until F15.3.1 is accepted or explicitly deferred.
