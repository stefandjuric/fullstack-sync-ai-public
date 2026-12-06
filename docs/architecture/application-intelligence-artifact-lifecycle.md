# Application Intelligence Artifact Lifecycle

- **Status:** Accepted for F11.3
- **Date:** 2026-12-05
- **Scope:** User-facing CLI orchestration over existing Living Documentation and Test Intelligence engines

## Decision

FullStack Sync AI exposes a bounded CLI lifecycle for Application Intelligence artifacts:

| Command | Role |
| --- | --- |
| `fssync init` | Write / preview `fssync.config.json` |
| `fssync doctor` | Prerequisite validation |
| `fssync scan` | Contract findings only (unchanged) |
| `fssync status` | Inspect artifact availability (zero analyzers) |
| `fssync refresh` | Generate or refresh documentation + Test Intelligence |
| `fssync mcp` | Start passive MCP over persisted artifacts |

`scan` remains the OpenAPI contract checker. Intelligence artifacts are owned by `refresh`.

## Default artifact paths

Aligned with MCP loaders:

- `.fssync/documentation/current.json`
- `.fssync/documentation/associations.json`
- `.fssync/test-intelligence/current.json`
- `.fssync/lifecycle/manifest.json`

Optional derived artifacts (impact / gaps / plan / generation / execution) are **not** produced by standard refresh.

## Dependency ordering

1. Configuration (`fssync.config.json`)
2. Source inventory (content hashes; not mtime)
3. Unified dependency graph (`buildProjectDependencyGraph`)
4. Living Documentation observations + feature discovery
5. Preservation merge (approved requirements, human features, reviewed associations)
6. Test discovery + assertion normalization
7. Test traceability associations (using the same snapshot + graph)
8. Atomic persistence of docs + TI + associations + manifest

## Availability states

`AVAILABLE_CURRENT` · `AVAILABLE_STALE` · `MISSING` · `INCOMPATIBLE` · `CORRUPT` · `INCOMPLETE` · `UNSUPPORTED` · `BLOCKED`

A file on disk is not proof of validity. Status compares schema version, project identity, and `sourceSnapshotContentHash` against the working-tree inventory.

## Freshness and refresh

- Inventory content hash is the authoritative freshness signal for CLI reuse.
- Matching docs + TI hashes → `NO_CHANGE` reuse (zero analyzer invocations).
- Hash mismatch or `--force` → full refresh with explicit reason.
- Standard refresh does **not** claim true file-scoped incremental analyzer execution.
- Incremental documentation merge semantics from `@fssync/docs` preserve reviewed knowledge after observation regeneration.

## Preservation

Refreshing observations must not destroy:

- Approved / deprecated / superseded requirements and revisions
- Human-defined features
- Accepted / rejected associations
- Historical evidence ids retained by existing merge helpers

Observations are never auto-approved as requirements. Associations never claim satisfaction.

## Failure recovery

- Stage failures return `PARTIAL_FAILURE` or `BLOCKED` and do not report success.
- Prior valid artifacts are left in place when generation fails before persistence.
- Status and MCP recovery guidance point to `fssync refresh` / `fssync doctor` / `fssync init`.

## MCP boundary

MCP remains passive: it loads persisted artifacts and does not run analyzers, refresh artifacts, execute target tests, apply proposals, or mutate approved requirements.

## Controlled execution

`DISABLED_FOR_PUBLIC_ALPHA`. Lifecycle modules must not import `@fssync/test-execution` unsafe entry points.

## Non-goals (F11.3)

- Dashboard
- Plugin SDK
- External knowledge-source adapters
- Automatic generation of impact/gap/plan/proposal artifacts
- Public packaging / license changes
