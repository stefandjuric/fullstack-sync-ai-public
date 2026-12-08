# ADR — Intelligence Storage and Snapshot Lifecycle

- **Status:** Accepted for F14.1
- **Date:** 2026-12-08
- **Extends:** `application-intelligence-artifact-lifecycle.md` (F11.3)

## Context

Current persistence is versioned JSON under `.fssync/`:

- `.fssync/documentation/current.json`
- `.fssync/documentation/associations.json`
- `.fssync/test-intelligence/current.json`
- `.fssync/lifecycle/manifest.json`

Optional derived artifacts (impact/gap/plan/generation/execution) are not produced by standard refresh. Writes are atomic; status compares schema version, project identity, and `sourceSnapshotContentHash`. Matching hashes yield `NO_CHANGE` reuse. Docs incremental merge preserves approved knowledge after full-project analyzer runs (`FULL_ANALYSIS_FALLBACK` when needed).

No database dependency exists; AGENTS.md forbids adding a database without a later decision.

## Decision

### Keep JSON artifact persistence for F14.2

Do **not** introduce SQLite/FTS5 or other DB dependencies in F14.1/F14.2.

**Justification:** Current cardinality is handled by in-memory graph + JSON artifacts; retrieval uses graph/BM25 indices built from snapshots; no demonstrated storage failure requiring a DB. SQLite remains a **candidate** only after measured pain (multi-GB artifacts, slow warm queries, concurrent readers) with an ADR.

### Provider artifact layout (proposed)

```text
.fssync/
  lifecycle/manifest.json
  documentation/...
  test-intelligence/...
  intelligence/
    providers/<providerId>/current.json
    providers/<providerId>/correlations.json
    cache/<providerId>/<cacheKey>.json   # optional opaque cache; gitignore recommended
```

Paths stay project-relative, bounded, and subject to existing path-containment rules.

### Snapshot publication

1. Build inventory content hash (authoritative freshness).
2. Run configured providers (native refresh first, then importers).
3. Validate schema + referential integrity.
4. Stage to temp files.
5. Atomic rename/publish + update lifecycle manifest.
6. On failure before publish: **retain previous valid results**.

### Provider cache keys

Cache keys MUST cover:

| Component | Why |
| --- | --- |
| Relevant source content hashes | Correctness |
| Provider version | Behavior changes |
| Configuration hash | Option drift |
| Artifact input hashes | Report identity |
| Dependency versions (when used) | Tooling drift |
| Schema version | Compatibility |

Cache hits skip Collect/Normalize only when all key parts match. Detection-only results are not cached as `analysis-completed`.

### Partial vs incremental

| Mode | Meaning |
| --- | --- |
| Genuine partial execution | Provider completed a declared subset; status `partial-analysis` |
| Full analysis + merge | Analyzers ran fully; docs/TI merge preserves reviewed knowledge (existing) |
| False scoped claim | Forbidden — do not advertise file-scoped analyzer increments without implementation |

### Full-analysis fallback triggers

Reuse docs incremental policy patterns:

- Graph schema outside compatible `1.1.0`
- Analyzer version incompatibility
- Corrupt/missing previous snapshot
- Inventory impossibility / unbounded rename storms (conservative)
- Provider schema migration requiring rebuild

### Recovery

Availability states unchanged. MCP/CLI recovery guidance points to `fssync refresh` / `doctor` / `init`. Incompatible provider artifacts surface `INCOMPATIBLE` without deleting sibling valid docs/TI.

## Consequences

- F14.2 importers write JSON only.
- Release export allowlist must eventually include new `.fssync/intelligence` patterns for fixtures/docs, not private project data.
- Future SQLite evaluation needs: artifact size growth curves, warm query latency, and FTS needs unmet by BM25 indices.

## Non-goals

- Multi-tenant server database
- Vector DB
- Cloud artifact sync
- Rewriting docs/TI stores into a unified DB in F14.x
