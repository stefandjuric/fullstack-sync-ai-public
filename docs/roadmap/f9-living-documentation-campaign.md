# F9 — Living Documentation Campaign

- **Status:** Complete for architect review — F9.9 verdict **READY_FOR_CONTROLLED_DEVELOPER_PILOT** (F9.8 PARTIAL preserved)
- **Primary stack:** React + TypeScript, ASP.NET Core + C#
- **Compatibility:** Preserve React-only and NestJS paths
- **Depends on:** Existing unified graph, SourceChunks, analyzers (no second graph)
- **Final report:** `docs/iterations/f9-living-documentation-final-report.md`

## Preconditions (preserved)

- F8 retrieval implementation provisionally closed
- F8.23 live benchmark: **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE** — workspaces/artifacts retained
- Production MCP default unchanged; hybrid opt-in; embeddings disabled

## Phases

| Id | Scope | Status |
| --- | --- | --- |
| **F9.1** | Architecture & documentation foundation (model, identity, validation, persistence, Markdown) | **Complete (accepted)** |
| **F9.2** | Source-backed business rule extraction | **Complete — provisionally accepted** |
| **F9.3** | Cross-layer feature discovery & documentation | **Complete — provisionally accepted** |
| **F9.4** | Approved requirements & precise traceability | **Complete — provisionally accepted** |
| **F9.5** | Documentation drift detection | **Complete — provisionally accepted** (E–R evaluated in F9.8) |
| **F9.6** | Incremental documentation updates | **Complete — provisionally accepted** |
| **F9.7** | MCP documentation integration | **Complete — provisionally accepted** |
| **F9.8** | Evaluation and release readiness | **Complete — PARTIAL_REMEDIATION_REQUIRED** (preserved) |
| **F9.9** | Targeted remediation / pilot readiness | **Complete — READY_FOR_CONTROLLED_DEVELOPER_PILOT** |

## F10 dependency

F10 Test Intelligence and Generation must **consume** documentation + traceability from F9 rather than duplicating requirement/test models. F10 implementation must not begin until architect acceptance of F9.9; schema/model consumption is allowed. Noncritical remaining gaps: frontend page graph membership, analyzer-level incremental (R5), finding-level drift P/R, F8.23 quota.

## Constraints

- Reuse existing intelligence packages
- No new retrieval algorithms / embeddings / paid AI in F9
- No DB / vector DB / new deps without approval
- No live Synprivx/Synprivy modifications
- No production MCP default changes
