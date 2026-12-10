# F14.7 — Unified application context for agents

- **Status:** Authoritative for the F14.7 implementation slice
- **Depends on:** F14.6 incremental orchestration, F14.5 lifecycle, F14.4 correlation, existing `@fssync/context` / MCP task context
- **Owner:** `@fssync/context` (assembly/packing) + MCP adapter (opt-in load); evidence owned by `@fssync/intelligence` / docs / TI
- **Does not:** add MCP tools, change production defaults, auto-refresh providers, approve requirements, claim verified test satisfaction, mutate the dependency graph, or invent a second retrieval stack

## Goal

Make **persisted** passive provider evidence and correlation records accessible to AI agents through the **existing** context infrastructure — with provenance, freshness, generation-consistency gating, budgets, and untrusted-content labeling.

## Specification extensions (F14.7)

Documented before implementation:

1. **Opt-in MCP flag:** `includeIntelligence` (boolean, default omitted/false) on existing `get_task_context`. No new tools; inventory remains 19.
2. **Envelope field:** optional `intelligence` section on v2 and compact envelopes when enabled — absent when disabled (backward compatible).
3. **Persisted consistency:** F14.6 `generationConsistency` is refresh-transient. Context derives a conservative `generationConsistencyRef` from persisted lifecycle/provider freshness (`coherent` only when all selected providers + correlation are available-current; otherwise `partial` / `incomplete` / `failed` / `unknown`). Never fabricate coherent from missing data.
4. **Dependency:** `@fssync/context` may depend on `@fssync/intelligence` for read-only load/project helpers (one-way; intelligence must not depend on context).
5. **Budget:** when intelligence is enabled, reserve a bounded slice of the existing `characterBudget` (default 25%, capped) before base packing; intelligence never expands the production budget.

## Inputs (persisted only)

| Source | Path | Claim class |
| --- | --- | --- |
| SARIF | `.fssync/intelligence/providers/sarif/current.json` | `imported-tool-claim` |
| CSN | `.fssync/intelligence/providers/sap-csn/current.json` | `imported-tool-claim` |
| OData | `.fssync/intelligence/providers/sap-odata/current.json` | `imported-tool-claim` |
| Correlation | `.fssync/intelligence/providers/correlation/current.json` | exact/inferred proposals |
| Lifecycle | `.fssync/intelligence/lifecycle/current.json` | readiness / staleness |

Load via existing `load*` + `project*` helpers. Do not parse raw CSN/SARIF/EDMX during context. Do not call `refreshIncrementalIntelligence`.

## Integration seams

1. Load redacted projections into a contribution DTO
2. Gate by freshness / generationConsistencyRef
3. Select task-relevant evidence (qualified names, files, symbols, ops)
4. Bounded correlation expansion
5. Pack into reserved budget; report omissions
6. Attach optional `intelligence` on envelope
7. MCP `includeIntelligence: true` wires project-root load

## Non-goals

- Automatic refresh / cds / scanners / live `$metadata`
- Pair-level correlation editing
- Analyzer file-scoped incrementality claims
- Auto-approval of docs/requirements
- Runtime-proven endpoint/finding claims
- Second BM25/retrieval engine

## Acceptance sketch

A1–A27 as formalized in `docs/iterations/f14-7-context-acceptance-matrix.json`.
