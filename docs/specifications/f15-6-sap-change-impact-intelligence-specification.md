# F15.6 — SAP Change Impact Intelligence (bounded specification)

- **Status:** Specification only. Not implemented in F15.5. Implementation requires separate owner authorization.
- **Date:** 2026-12-19
- **Depends on:**
  - F15.5 CAP handler bindings
  - F15.4 CSN-local lineage
  - F15.3.1 source navigation
  - F15.1 OData inventory
  - F14.4 correlation
  - `@fssync/core` `analyzeChangeImpact` over the existing dependency graph

## Objective

Given a changed CDS declaration, handler file, or OData artifact, list the statically related CAP evidence an agent should review:

- the affected service projections and lineage origins;
- the handler registrations bound to the changed targets or operations;
- the OData entity sets and operations exposed for them;
- the frontend/graph nodes already linked through existing correlations.

Each item carries its evidence chain and confidence. The result is a **review list, not a breakage prediction**.

## Proposed bounded scope

1. **Change inputs:** changed project-relative files, plus optional explicit qualified identities. Only persisted snapshots are used; reading them never refreshes or re-imports.
2. **Model walk:**
   - Reverse F15.4 lineage (`projected-from`, `includes-aspect`, `uses-type`, `extends`) from a changed definition to its consumers.
   - Bounded depth, with cycle detection.
   - Each step keeps its own resolution; nothing is promoted.
3. **Handler join:** select F15.5 bindings whose `target`, `operation`, or `related.projectionSource` matches an affected identity.
   - Only `exact` and `inferred` bindings count as direct.
   - `wildcard` bindings are listed as scoped (service-wide).
   - `ambiguous` and `unresolved` bindings appear as candidates only.
4. **Protocol join:** add F15.1 OData entity sets and operations for affected service entities and operations, and existing F14.4 correlations to the graph/frontend.
5. **Graph join:** where correlations reach existing `@fssync/graph` nodes, reuse `analyzeChangeImpact` dependents. No second graph and no new edge types; graph schema stays `1.1.0`.
6. **Packing:** a bounded impact section inside the existing `includeIntelligence` context; no new MCP tool unless a later owner decision authorizes one.

## Dependencies on later tracks (not promised by F15.6)

| Capability | Why it is out of scope | Track |
| --- | --- | --- |
| Query-level impact (which CQL reads/writes a field) | Needs a CQL/CQN analyzer | CQL/CQN understanding |
| Whether a change alters who may call an operation | Needs effective `@restrict` evaluation | Authorization |
| Cross-handler transactional effects | Needs transaction boundary analysis | Transactions |
| Draft activation side effects | Needs draft semantics | Draft behavior |
| Remote/S/4HANA consumers | Needs destination/service binding evidence | External services |
| Runtime confirmation | Needs execution or telemetry | Not planned for static analysis |

## Acceptance themes (preview)

- A frozen mutation corpus: CDS element rename, projection change, operation removal, handler move, and OData regeneration. Expected impact sets are authored independently of the implementation.
- Zero exact impact claims through ambiguous or unresolved steps.
- Zero stale evidence presented as current.
- Distinct authority per step in every chain.
- Budgeted context with zero invalid references, verified over genuine MCP stdio with the inventory still at 19 tools.
- No `cds` execution, no application start, no `search_model`, no LIVE_OPT_IN.
- Publication eligibility remains `NOT_READY_FOR_PUBLICATION`.
