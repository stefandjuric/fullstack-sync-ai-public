# F14-R8 — Incremental Storage & Snapshot Cache Evaluation

- **Status:** Evaluated in F14-R8 — see `docs/iterations/f14-r8-storage-evaluation-report.md` (verdict COMPLETE; no production DB migration)
- **Depends on:** F14-R7 incremental analysis (PARTIAL)

## Objective

Evaluate storage/cache strategies for incremental analysis state and snapshot publication safety at larger artifact scales, without changing production defaults or introducing a database migration.

## In scope (bounded)

1. Measure lifecycle manifest, docs/TI/intelligence artifact growth across representative fixtures and mutation sequences.
2. Evaluate cache-key integrity for reusable state (source hash + analyzer version + config hash + schema version).
3. Validate stale/corrupt/missing cache behavior and fallback safety.
4. Measure write amplification and publication latency under repeated refresh cycles.
5. Compare in-memory-only vs file-cache reuse where already available.
6. Define acceptance gates for any future storage-architecture change proposal.

## Out of scope

- SQLite adoption/migration
- New MCP tools or schema changes
- Live watcher/background daemon
- External service storage
- Production default flips

## Acceptance sketch

- Zero mixed-generation publish incidents
- Zero stale snapshots presented as current without explicit stale status
- Deterministic cache invalidation for equivalent inputs
- Explicit corruption recovery path preserving previous valid generation
- Measurable evidence whether current JSON storage remains sufficient
