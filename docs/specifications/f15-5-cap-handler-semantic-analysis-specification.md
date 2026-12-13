# F15.5 — CAP Handler Semantic Analysis (bounded specification)

- **Status:** Specification only (not implemented in F15.4)
- **Date:** 2026-12-13
- **Depends on:** F15.4 CAP semantic lineage, F15.3.1 source navigation
- **Out of F15.4:** Complete CAP handler analysis was explicitly deferred.

## Objective

Bound Node.js / TypeScript CAP service handler understanding so agents can answer:

- Which handler file/function binds to which service entity/action/event?
- Is the binding explicit (`srv.on`, `srv.before`, `srv.after`) with recoverable target identity?
- Which model definitions (from F15.4 lineage) are implicated by a handler change?

## In scope (proposed)

- Static TS/JS AST scan of CAP handler registration patterns (no target app execution).
- Correlation of handler targets to CSN service/entity/action/event identities.
- EvidenceReference-backed bindings with confidence / ambiguity / unresolved states.
- Budgeted context packing via existing `includeIntelligence` path.
- Reuse F15.4 lineage for implicated aspects/projections — not a second graph engine.

## Out of scope

- General CQL/CQN analyzer
- Effective authorization evaluation
- Full change-impact engine
- Running `cds`, starting apps, or LIVE_OPT_IN / `search_model`
- CAP Java handlers
- New MCP tools (inventory remains 19 unless a later iteration authorizes otherwise)

## Acceptance themes (preview)

- Deterministic fixture corpus with adversarial ambiguous bindings
- Zero invented handler→entity edges without evidence
- Freshness after handler/source/CSN mutation
- MCP stdio verification without new tools
- Publication eligibility remains `NOT_READY_FOR_PUBLICATION`

## Stop condition for F15.4

F15.4 delivers CDS semantic lineage only and prepares this F15.5 specification without implementing it.
