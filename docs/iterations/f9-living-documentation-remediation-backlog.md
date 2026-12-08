# F9 Living Documentation — Remediation Backlog

- **Updated:** 2026-12-05 (after F9.9)
- **Status:** F9.9 remediation complete for architect review — remaining items are noncritical / future
- **Verdict context:** F9.8 PARTIAL_REMEDIATION_REQUIRED → F9.9 READY_FOR_CONTROLLED_DEVELOPER_PILOT

## F9.8 priority items (R1–R5) — F9.9 disposition

1. **R1 — Frontend Zod/schema extraction on real projects** — **DONE (F9.9)**  
   Site-distinct backend dedupe + Zod/isAdmin observation enrichment. Synprivx sample **19/19**.

2. **R2 — Missing feature associations for business-oriented observations** — **PARTIAL (F9.9)**  
   2/36 avoidable EditorialPolicy rules → shared. 34/36 ContentEditorPage observations remain unassigned due to **missing graph membership** (not restored via file fan-out). Broader assigned lift 207→401.

3. **R3 — Business vs technical relevance misclassification** — **DONE (F9.9)**  
   Actual cases were Cards.Count and CanTouch (not IsAdmin). Both corrected.

4. **R4 — MCP large-inventory listing guidance** — **DONE (F9.9)**  
   Compact inventory, deterministic name sort, `nextOffset` / `discoveryHints`, packer meta headroom. Create/publish locatable via pagination/filters under 8k/16k/32k.

5. **R5 — Analyzer-level incremental execution (later)** — **OPEN (explicit limitation)**  
   Documentation merge is incremental; React/ASP.NET analyzers remain full-project.

## Carry-forward (noncritical / architectural)

### From F9.5

1. Bounded condition comparator — opaque/custom guards often unresolved (acceptable as unresolved, not confirmed drift).
2. Association-store comparison remains optional input (not embedded in snapshot).
3. High unassigned observation count by design (refuse file-fan-out).

### From F9.6

1. OpenAPI consumer impact is conservatively broad when API nodes are sparse.
2. Rename detection limited to reliable 1:1 content-hash matches.

### From F9.7 / F9.9

1. MCP is read-only — local refresh workflow required for stale docs.
2. `get_task_context` documentation enrichment deferred.
3. Freshness depends on `sourceSnapshotContentHash` being present on artifacts.
4. Frontend pages not present in API-feature memberFiles stay unassigned unless call-graph membership is improved later.

### External

1. F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**.

## Explicit non-goals (do not start without architect ask)

- Broad drift optimization campaign
- Embeddings / retrieval algorithm changes
- Auto-approval of requirements or associations
- Background watcher / daemon
- Database-backed documentation store
- Restoring broad file-level direct membership fan-out
- F10.8+ Test Intelligence engines (execution/MCP) without separate architect approval (F10.1–F10.7 implemented; F10.7 pending architect review)

## F10 handoff

- F10.1–F10.5 are **implemented** (`@fssync/test-intelligence`, schema `1.0.0` additive; impact/gap contracts `1.0.0`).
- F10.2 formal stratified P/R beyond frozen inventory remains **unavailable** — carry to F10.10.
- See `docs/roadmap/f10-test-intelligence-progress.md`, `docs/iterations/f10-test-intelligence-remediation-backlog.md`, and F10.1–F10.7 iteration reports.
- F9 reports and evaluation history remain authoritative for Living Documentation; do not reopen the F9 remediation campaign from F10 work.
