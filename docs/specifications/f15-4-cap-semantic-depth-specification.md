# F15.4 — CAP Semantic Depth (roadmap placeholder)

- **Status:** Partially superseded for F15.4 implementation
- **Date:** 2026-12-13
- **Depends on:** F15.3.1 CAP source-navigation completion

## Scope reconciliation

F15.4 **implementation** is narrowed to **CDS semantic lineage**.  
Authoritative spec: `docs/specifications/f15-4-cap-semantic-lineage-specification.md`  
ADR: `docs/architecture/cap-semantic-lineage-adr.md`

### Implemented in F15.4 (lineage)

Aspects/`includes`, inheritance, extensions, reusable types, effective element origins, supported annotation origins, projection lineage, association targets/redirects.

### Deferred (not discarded)

| Track | Scope |
| --- | --- |
| **F15.5** | CAP event handler semantic analysis (Node/TS; no target execution) |
| Later | General CQL/CQN analyzer |
| Later | Effective authorization evaluation (`@restrict` / roles) |
| Later | Full automatic change-impact traversal |

## Explicit non-goals (carry forward)

- No LIVE_OPT_IN / `search_model`
- No production CAP compiler execution on ordinary paths
- No new MCP tools unless separately authorized (inventory 19)
- No second retrieval engine or graph mutation for model relations
- No paid inference
- Publication remains `NOT_READY_FOR_PUBLICATION`
