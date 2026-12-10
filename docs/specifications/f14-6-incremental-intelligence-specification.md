# F14.6 — Incremental intelligence orchestration

- **Status:** Authoritative specification — implemented as library slice (`refreshIncrementalIntelligence`); see `docs/integrations/incremental-intelligence.md` and `docs/iterations/f14-6-incremental-intelligence-report.md`
- **Depends on:** F14.5 provider discovery/lifecycle, F14.5.1 OData importer, F14.4 correlation, F14-R7/R8 findings
- **Owner package:** `@fssync/intelligence`
- **Does not:** introduce a second lifecycle engine, MCP tools, CLI refresh wiring, SQLite, analyzers file-scoped incrementality, watchers, or automatic third-party execution

## Goal

Orchestrate **explicit, fingerprint-driven selective refresh** of passive intelligence providers and dependent correlations.

Reuse unchanged valid artifacts. Do **not** claim full analyzer-level incremental execution (React/Roslyn remain project-scoped per F14-R7).

## Relationship to F14.5

The F14.5 lifecycle plan remains the authoritative **required-work projection** (`executed: false`).

F14.6 adds a separate, **caller-requested** execution entrypoint that:

1. Assesses lifecycle (reuse `assessProviderLifecycle`)
2. Derives refresh actions from the plan + fingerprint state
3. Executes only required passive imports
4. Reuses NO_CHANGE / current snapshots
5. Recomputes correlation only when the plan requires it
6. Publishes coherent lifecycle results with generation-consistency signaling

Discovery never auto-imports. Planning never implies execution.

## In scope

1. Explicit refresh request / result contracts
2. Provider dependency model (required vs optional; not application graph edges)
3. Fingerprint-driven invalidation (content + config + schema/provider versions — not mtime alone)
4. NO_CHANGE reuse path with measured importer/correlation invocation counts
5. Selective provider refresh (SARIF / CSN / OData independently)
6. Correlation recomputation when `recomputationRequired` (monolithic snapshot scope when pair-level is unsupported)
7. Cross-provider generation consistency signaling (coherent / partial / incomplete)
8. Failure recovery retaining previous-valid artifacts
9. Budgeted diagnostics (what ran, skipped, blocked, why)
10. Public-safe fixtures, acceptance matrix, performance measurements

## Out of scope

- File/module-scoped React or Roslyn analyzer execution
- Background watchers / schedulers
- Automatic scanner / cds / network execution
- New MCP tools
- CLI `refresh` wiring (unless separately authorized)
- SQLite or alternate storage
- Pair-level correlation patching when persistence is monolithic
- Fiori importer; CAP OpenAPI importer beyond discovery
- Full incremental documentation/TI orchestration redesign (reuse seams only where already supported)

## Provider dependency model (orchestration)

| Provider | Required deps | Optional deps | Notes |
| --- | --- | --- | --- |
| `sarif` | — | source inventory | Passive import |
| `sap-csn` | — | source inventory | Passive import |
| `sap-odata` | — | `sap-csn` (for correlation value) | Passive import |
| `cross-provider-correlation` | `sap-csn` (for useful results) | `sarif`, `sap-odata`, OpenAPI/docs/TI hints | Monolithic snapshot |
| `openapi-cap` | — | existing OpenAPI stack | Discovery-only |
| `sap-fiori` | — | `sap-csn` | Hook-only |

Provider dependency relationships are **not** ordinary `@fssync/graph` edges.

## Refresh actions

| Action | Meaning |
| --- | --- |
| `no-change` | Authoritative fingerprints/config match; skip import and correlation |
| `reuse` | Valid current snapshot retained without re-import |
| `reimport` | Passive importer executed for this provider |
| `recorrelate` | Full correlation snapshot recomputed (monolithic) |
| `blocked` | Preconditions failed; previous-valid retained |
| `unsupported` | Discovery-only / hook-only / planned work |
| `skipped` | Not required by the authoritative plan |

Planned work ≠ executed work. Execution status is recorded separately.

## Consistency rule

Individual provider files use atomic rename. That does **not** imply multi-file transactional atomicity.

When stages partially succeed:

- Preserve successful provider snapshots
- Mark dependent correlation `stale` / incomplete when inputs drifted or correlation failed
- Never present mixed-generation evidence as fully current (`generationConsistency !== coherent`)

## Acceptance gates (A1–A20)

| ID | Gate |
| --- | --- |
| A1 | Explicit caller-requested refresh only |
| A2 | Lifecycle plan remains non-executing projection |
| A3 | NO_CHANGE skips importer and correlation execution |
| A4 | Selective SARIF change does not reimport CSN/OData |
| A5 | Selective CSN change does not reimport SARIF/OData |
| A6 | Selective OData change does not reimport SARIF/CSN |
| A7 | Multi-provider change refreshes only affected providers |
| A8 | Correlation recomputed only when plan requires |
| A9 | Unrelated provider freshness preserved |
| A10 | Failed import retains previous-valid snapshot |
| A11 | Provider success + correlation failure → correlation not current |
| A12 | Generation consistency reported honestly |
| A13 | Blocked / unsupported work explicit |
| A14 | Discovery-only / hook-only not auto-executed |
| A15 | No network / cds / scanner / subprocess by default |
| A16 | Project-root containment |
| A17 | Dependency graph unchanged |
| A18 | No new MCP tools; no CLI refresh wiring in this slice |
| A19 | Existing production defaults preserved |
| A20 | Public documentation of capabilities and limitations |

## Historical measurements to preserve

OData import (F14.5.1 synthetic): ~33 ms / 100, ~91 ms / 1k, ~644 ms / 10k definitions.

Correlation (F14.4 synthetic): ~22 ms / 100, ~384 ms / 1k, ~9 s / 10k records — scalability follow-up remains open; F14.6 measures avoided vs executed correlation runs only.

Authentic SAP compiler corpus validation remains outstanding.
