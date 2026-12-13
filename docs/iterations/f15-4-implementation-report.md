# F15.4 — CAP Semantic Lineage Implementation Report

- **Date:** 2026-12-13
- **Branch:** `feature/f15-4-cap-semantic-lineage`
- **Architecture:** Hybrid D′ (passive CSN + F15.3.1 CDS source index + enriched locations)
- **Verdict candidate:** `F15_4_CAP_SEMANTIC_LINEAGE_COMPLETE` (pending final regression/push verification)

## Starting state

- Public develop expected: `1597af060234a3ad1216572467af064fb91cb33d`
- Prior F15.3.1 tip referenced: `70c7dc87a04a5e24ca4061ab1b42dbc082ba38d6`
- Protected tag `v0.1.0-alpha.1` → `e24308c09aa8a8bc2fe45269f33b09094f59bcef`

## What shipped

- Authoritative F15.4 lineage specification + ADR + research note + acceptance matrix
- `aspect` / `extend` first-class CSN kinds; `includes`, projection columns, typeRef, extendTarget
- `resolveCsnLineage` producing CSN-local edges (not graph 1.1.0 edges)
- Source index records `extend` / `annotate` for contribution evidence
- Context + MCP `includeIntelligence` surfaces budgeted lineage fields
- Frozen ≥56 assertion corpus + synthetic/authentic eval harness
- Bounded F15.5 handler specification (docs only)

## Supported constructs

Aspects/includes (multi + transitive edges), element origins, reusable types, extensions, annotation origin (bounded), projections/aliases/chains/wildcards/excluding, association targets, inferred redirects, generated FK heuristic, ambiguity/cycles/stale freshness.

## Unsupported / deferred

Full CDS precedence, joins/unions as simple origins, handlers, general CQL/CQN, effective authorization, full change impact, `search_model` / LIVE_OPT_IN, new MCP tools.

## Publication eligibility

`NOT_READY_FOR_PUBLICATION`


## Verified publication

- Feature remote HEAD: `7052671eeb80e3c41aea3bc3350c386c7944ab12`
- Develop remote HEAD: `723e77a83b6d6216c93a8ebae24427218da6663e` (merge commit)
- Protected tag `v0.1.0-alpha.1` unchanged: `e24308c09aa8a8bc2fe45269f33b09094f59bcef`
- Verdict: `F15_4_CAP_SEMANTIC_LINEAGE_COMPLETE`
- Publication eligibility: `NOT_READY_FOR_PUBLICATION`
