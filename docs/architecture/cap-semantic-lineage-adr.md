# ADR — CAP Semantic Lineage Intelligence

- **Status:** Accepted for F15.4
- **Date:** 2026-12-13
- **Iteration:** F15.4
- **Related:** F14.3 CSN importer, F15.3.1 source navigation, EvidenceReference, F14.4 correlation, F14.7 context

## Context

Agents need to know where effective CAP model elements come from (aspects, inheritance, extensions, types, projections). Ordinary CSN often flattens included elements into the consumer while retaining an `includes` array; aspect/extend definitions may appear as separate `kind` entries. Compiler location metadata is incomplete unless enriched. F15.3.1 already indexes `.cds` for navigation but does not emit semantic lineage.

## Decision

Adopt **Hybrid D′**:

1. Extract lineage from imported CSN fields that survive compilation (`includes`, projection `from`/columns/aliases, association `target` / redirect hints, type refs, aspect/extend definitions).
2. Reuse F15.3.1 bounded CDS source index for declaration locations and project-local `extend`/`annotate` evidence.
3. Prefer user-supplied enriched CSN for coordinates; never run `cds` on production paths.
4. Store lineage as **CSN-local edges** with EvidenceReference-style claims — not dependency-graph edges.
5. Reject a second graph/retrieval engine and a full CDS compiler.

## Supported constructs (bounded)

- Local reusable aspects; multiple + transitive `includes` (bounded depth).
- Entity inclusion / inheritance when expressed as `includes` or equivalent CSN evidence.
- Reusable scalar/structured types (`uses-type`).
- Project-local `extend` contributions when indexed or present in CSN.
- Allowlisted annotation origin (direct vs contributed) when evidence sufficient.
- Direct projections, explicit columns, aliases, supported wildcards, projection chains.
- Association targets; redirected associations when compiler/source evidence exists.
- Standard CAP common aspects (`cuid`, `managed`, …) as **qualified identities**; source may remain unavailable for external libraries.

## Unsupported / conservative

- Complete CAP precedence / mixin closure equivalence to the compiler.
- Joins, unions, complex calculated/virtual elements as simple direct origins.
- Handler registration, general CQL/CQN, effective authorization evaluation.
- Invented locations for external library source.
- Silent resolution of ambiguous origins.

## Confidence rules

| Origin class | Typical claim |
| --- | --- |
| Field present in CSN (`includes`, `projection.from`) | `imported-tool-claim` / compiler-declared |
| Matched to unique project source declaration | source-verified (when location fresh) |
| Reconstructed without unique evidence | inferred |
| Multiple plausible origins | ambiguous (+ candidates) |
| Missing / external-only / unsupported query | unresolved |

Never label stale relationships as verified current.

## Consequences

- `CsnDefinitionKind` gains first-class `aspect` (and bounded `extend` handling).
- Snapshot may carry `lineage[]` beside existing assoc/compose relationships.
- Context packs compact lineage for task-relevant CSN items within existing budgets.
- MCP inventory stays 19; graph schema 1.1.0 unchanged.
