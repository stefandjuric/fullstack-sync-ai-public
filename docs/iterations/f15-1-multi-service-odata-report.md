# F15.1 — Multi-artifact / multi-service OData intelligence

## Verdict

**F15_1_MULTI_SERVICE_ODATA_COMPLETE**

Publication: feature branch `feature/f15-multi-service-odata` from public `develop` `19594dc4de1430dd7554d3b40fe75fad7e105158`.

Final regression: **987 passed / 0 failed / 1 skipped** (112 files). Pack-preview OK. Release readiness: **RELEASE_PREPARATION_BLOCKED** (unchanged owner gates; F15.1 clears the multi-service OData blocker only).

## Starting state

| Item | Value |
| --- | --- |
| Public develop HEAD | `19594dc4de1430dd7554d3b40fe75fad7e105158` |
| Feature branch | `feature/f15-multi-service-odata` |
| F14.8 baseline | 973 passed / 0 failed / 1 skipped |

## Singular assumptions discovered

| Area | Assumption |
| --- | --- |
| Persistence | One `sap-odata/current.json` overwrite |
| Orchestration | Single `selectedArtifacts['sap-odata']` path |
| Lifecycle | Multiple configured OData paths treated as `multiple-candidates` block |
| Correlation | One `ODataImportSnapshot` |
| Context | One OData snapshot contribution |

## Chosen architecture

1. Per-artifact snapshots schema `1.0.0` under `artifacts/<artifactId>/current.json`
2. Authoritative inventory schema `1.1.0` at `inventory.json`
3. Legacy `current.json` mirror + loader synthesizes inventory when missing
4. `artifactId` = path-derived SHA-256 prefix (16 hex)
5. Orchestration resolves all configured/selected OData paths; fingerprint-selective reimport
6. Correlation loads all current inventory snapshots; target evidence ids carry `#artifactId`
7. Context projects independently current artifacts with provenance fields

## Measured authentic results (v9)

- Procurement: 2 EDMX artifacts; selective refresh `2 → 0 → 1` OData imports; correlation exact 50 / false exact 0
- Bookshop: 2 EDMX artifacts; duplicate short name `Books` preserved with distinct provenance
- Compiler pins unchanged: CAP 9.9.4 / 10.2.2 evaluation-only

## Correlation recomputation scope

Monolithic when any OData/CSN participant changes. Pair-level incremental correlation is **not** claimed.

## MCP

Inventory remains **19**. `includeIntelligence` default off. No new tools.

## Acceptance

See `docs/iterations/f15-1-acceptance-matrix.json`.

## F15.2

Spec only: `docs/specifications/f15-2-intelligence-cli-integration-specification.md`.
