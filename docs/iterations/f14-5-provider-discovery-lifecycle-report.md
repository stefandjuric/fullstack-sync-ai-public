# F14.5 — Provider Discovery & Lifecycle Implementation Report

- **Date:** 2026-12-10
- **Branch:** `feature/f14-provider-discovery-lifecycle`
- **Base public develop:** `a05a0e0f9a8c1058847573e13d051bc2a0309293`
- **Prior correlation feature HEAD:** `f417ce631074b4a5ebd008e6b7b9bb4b4bd81758`
- **Verdict:** `F14_5_PROVIDER_DISCOVERY_LIFECYCLE_COMPLETE`
- **Full regression:** 908 passed, 0 failed, 1 skipped (104 files); +31 vs 877 baseline
- **OSS default branch:** remains `main` (CLI `gh repo edit … --default-branch develop` unauthenticated / not applied)
- **F14.4 closed:** `F14_4_CROSS_PROVIDER_CORRELATION_COMPLETE` preserved (A1–A12; correlation scalability 100≈22ms / 1k≈384ms / 10k≈9s noted, not optimized)

## 1. Objective

Unify provider readiness, local artifact discovery, lifecycle signaling, and correlation freshness across passive intelligence providers without automatic execution or live connectors.

## 2. Existing lifecycle infrastructure reused

| Concern | Reuse |
| --- | --- |
| Application CLI lifecycle | Unchanged (`init`/`doctor`/`scan`/`status`/`refresh`/`mcp`) — docs/TI only |
| Provider kinds + stages | `PROVIDER_KINDS`, `LIFECYCLE_STAGES` from F14.1/F14.2 contracts |
| Readiness flags | `PROVIDER_READINESS_FLAGS` + existing SARIF/CSN assess helpers |
| Artifact availability | `ARTIFACT_AVAILABILITY` / `FRESHNESS_STATES` |
| Path safety | `resolveContainedPath`, symlink/real-path containment |
| Identity / fingerprints | `cacheKey`, `configHash`, `sha256OfFileBytes` |
| Persistence pattern | Atomic temp+rename used by SARIF/CSN/correlation |
| Provider snapshots | `loadSarifImportSnapshot`, `loadCsnImportSnapshot`, `loadCorrelationSnapshot` |
| Redaction | `@fssync/core` `redactText` / `redactSourcePath` |

**Integration boundary:** Provider lifecycle metadata is **not** dependency-graph evidence and is **not** a second Application Intelligence CLI lifecycle. It projects readiness under `.fssync/intelligence/lifecycle/` only.

## 3. Provider readiness implementation

Static catalog `PROVIDER_READINESS_CATALOG` + `buildProviderReadinessRecords` / `assessProviderLifecycle`.

| Provider | Implementation | Discovery | Passive import |
| --- | --- | --- | --- |
| `sarif` | implemented | yes | yes (F14.2) |
| `sap-csn` | implemented | yes | yes (F14.3) |
| `cross-provider-correlation` | implemented | n/a | n/a (F14.4 engine) |
| `sap-odata` | discovery-only | yes | no |
| `openapi-cap` | discovery-only | yes | no (reuse `@fssync/openapi`) |
| `sap-fiori` | hook-only | no | no |

## 4. Supported discovery candidates

SARIF, CSN JSON, local OData metadata XML (string EDMX hints), CAP-generated OpenAPI JSON/YAML. Filename detection is separated from validated identification. Arbitrary JSON/XML are not assumed.

## 5. Lifecycle states and planning

Distinct states include available-unconfigured, configured-artifact-missing, artifact-candidate-unvalidated, multiple-candidates, snapshot current/stale/corrupt/incompatible/incomplete, provider-hook-only, provider-blocked, etc. Plans list required passive imports and correlation recomputation with `executed: false`.

## 6. Persistence and recovery

Atomic publish to `.fssync/intelligence/lifecycle/current.json`. Interrupted temp writes retain previous-valid artifacts.

## 7. Correlation freshness integration

Changed CSN/SARIF fingerprints or cacheKeys mark correlation stale and set `recomputationRequired` without silently recomputing during discovery.

## 8. OData discovery-only status

OData importer **not** implemented. Placement: **F14.5.1** before F14.6 — see `docs/specifications/f14-5x-odata-metadata-importer-specification.md`.

## 9. Security boundaries

Containment, symlink escape rejection, size/depth/candidate budgets, no network/subprocess, redacted projection, cross-project isolation.

## 10. Evaluation

See:

- `f14-5-provider-discovery-accuracy-results.json`
- `f14-5-provider-discovery-security-results.json`
- `f14-5-provider-discovery-performance-results.json`
- `f14-5-provider-discovery-acceptance-matrix.json`
- `f14-5-provider-lifecycle-regression-results.json`

Discovery synthetic trees: 100 files ≈ 22 ms; 1,000 ≈ 26 ms; 10,000 ≈ 172 ms (examined paths ≈ file count + fixture roots).

## 11. Compatibility preserved

- MCP inventory: **19**
- Graph schema: **1.1.0**
- BM25 index: **1.1.0**
- Compact context: opt-in
- Controlled execution: disabled for public alpha
- No new MCP tools / CLI refresh wiring

## 12. Recommended next scope

1. **F14.5.1** passive OData metadata importer (XXE-safe XML; local artifacts only)
2. **F14.6** incremental intelligence orchestration (broader than provider lifecycle)
3. Optional later: MCP/CLI read paths for lifecycle projection (F14.7 agent context)

## 13. Remaining limitations

- No authentic SAP compiler corpus validation
- OData/Fiori importers absent
- CAP OpenAPI discovery does not parse via `@fssync/openapi` automatically
- Correlation 10k-record ~9s scalability concern deferred
- Default GitHub branch still `main` until owner auth applies `gh repo edit`

## 14. Feature commits

| SHA | Message |
| --- | --- |
| `c137e61e783f38c6c7a331f77485556b268976db` | feat(intelligence): add provider readiness projection |
| `8b0abd18eeea659517f94d85c3513ceef1c0f6b7` | feat(intelligence): discover bounded local provider artifacts |
| `841313069c4e05d282b37c9308562d94a19eee06` | feat(intelligence): add provider lifecycle planning |
| `bff24e0cf707d0c914b9f1b2f9d054e57b843b06` | feat(intelligence): propagate provider correlation freshness |
| `e01d105e044ce6713bba1695dbc3c6073f1b67c2` | feat(intelligence): persist provider lifecycle status |
| `d808a83a2e4a4bf6024b84a5b888f461160ae168` | test(intelligence): verify discovery and lifecycle security |
| `a5aaaaaf91b8c5c07cacc3c8fc012907d0304127` | docs(intelligence): document F14.5 results and OData roadmap |
| `21e7c99dc16f30e8ab450c2abc97e6fed0a0758c` | docs(intelligence): pin F14.5 feature commit SHA table |
| `4153323b35b3ded365f2d97fad60dbd0ec8dc767` | docs(intelligence): record F14.5 public develop publication HEAD |

## 15. Publication

| Ref | SHA |
| --- | --- |
| Remote feature HEAD | `4153323b35b3ded365f2d97fad60dbd0ec8dc767` |
| Integration merge | `0775fa24dfce58d3a060539d992efdf52e30c37d` |
| Publication-record merge | `124c42b9d3e4434efbff3c3da3587df5b1671916` |
| Feature URL | https://github.com/stefandjuric/fullstack-sync-ai-public/tree/feature/f14-provider-discovery-lifecycle |
| Develop URL | https://github.com/stefandjuric/fullstack-sync-ai-public/tree/develop |

Publication status: **PUBLISHED** to public feature + develop (non-squash merge). No `main` merge. No npm publish. Default branch remains `main`. Verified develop tip is re-checked after this documentation pin lands.
