# F15.4 — CAP Semantic Lineage Intelligence (authoritative)

- **Status:** Implementation specification (bounded)
- **Date:** 2026-12-13
- **Depends on:** F15.3.1 CAP source-navigation completion
- **Supersedes for this iteration:** broad “semantic depth” placeholder in `f15-4-cap-semantic-depth-specification.md`

## Scope decision (reconciled)

This iteration implements **CDS semantic lineage only**:

| In scope | Deferred (roadmap tracks) |
| --- | --- |
| Aspects / `includes` | CAP handler semantic analysis → **F15.5** |
| Entity inheritance / inclusion | General CQL/CQN analyzer → later |
| Extensions (`extend`) | Effective authorization evaluation → later |
| Reusable types | Full change-impact engine → later |
| Effective element origins | |
| Supported annotation origins | |
| Projection lineage (select / alias / chain / wildcard) | |
| Association targets + bounded redirects | |

The previous placeholder spec listed handlers, CQL/CQN, and authorization together. Those capabilities are **documented as deferred**, not discarded.

## Objective

Answer, with evidence-backed confidence:

1. Where was this element originally declared?
2. Direct vs inherited vs aspect-contributed vs extended vs projected/renamed vs generated vs unknown.
3. Which aspect / reusable type / extension contributes it?
4. Which service projection exposes or renames it?
5. Which source declaration should a developer inspect?
6. Which related definitions may be affected (bounded related-set only — not full impact analysis).

## Architecture

**Hybrid D′** (see ADR `docs/architecture/cap-semantic-lineage-adr.md`):

- **A** Passive CSN extraction of surviving compiler fields (`includes`, projection `from`/columns, targets, aspect/extend kinds).
- **B** Existing F15.3.1 CDS source index for declaration locations and `extend`/`annotate` source hits.
- **C** User-supplied enriched CSN (locations) when present.
- **D** Correlate A+B into CSN-local lineage edges — **not** `@fssync/graph` edges.

No full CDS compiler. No production `cds` execution. Graph schema **1.1.0** unchanged.

## Relationship categories (conceptual)

`declared-in` · `includes-aspect` · `inherits-from` · `contributed-by-extension` · `uses-type` · `projected-from` · `renamed-from` · `annotation-origin` · `association-target` · `redirected-to` · `generated-origin`

## Confidence / freshness

Distinguish: explicit source declaration · compiler-declared · source-verified · inferred · ambiguous · unresolved · stale.

Source freshness ≠ artifact freshness ≠ relationship freshness ≠ generation coherence.

## Constraints

- MCP inventory remains **19**; `includeIntelligence` opt-in.
- No LIVE_OPT_IN / `search_model`.
- Publication eligibility: **NOT_READY_FOR_PUBLICATION**.
- Preserve F15.3 and F15-R2 historical PARTIAL verdicts.

## Acceptance

See `docs/iterations/f15-4-acceptance-matrix.json` (A1–A33).
