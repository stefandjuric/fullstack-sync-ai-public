# F14.3 — SAP CAP CSN Passive Importer Implementation Report

- **Date:** 2026-12-10
- **Branch:** `feature/f14-sap-csn` (from public `develop` `e2d95b8b622ac3fb7af904422623ab89e602ea52`)
- **Canonical remote:** `git@github.com:stefandjuric/fullstack-sync-ai-public.git`
- **Verdict:** `CSN_SLICE_COMPLETE`
- **Feature HEAD:** `f0f2806a694c23a42c6c13f7a03992c27b154b2a`
- **Full regression:** 863 passed, 0 failed, 1 skipped (102 files); +20 vs 843 baseline
- **Publication status (OSS default branch):** `F14_OSS_3_PUBLICATION_PARTIAL` — public `develop` published; default branch remains `main` until owner runs `gh repo edit stefandjuric/fullstack-sync-ai-public --default-branch develop` (CLI credentials unavailable in this environment)

## 1. Scope delivered

Library-only passive importer in `@fssync/intelligence`:

- `importCsnArtifact` / `importCsnArtifactDeterministic`
- Zod-validated `CsnImportSnapshot`
- Atomic persistence under `.fssync/intelligence/providers/sap-csn/current.json`
- Redacted projection (`projectCsnModel`)
- Provider readiness (`assessCsnProviderReadiness`, `CSN_PROVIDER_CAPABILITY`)
- Correlation **hooks only** for future F14.4 (no correlation engine)

Explicitly **not** delivered: MCP tools, CLI `refresh` wiring, cds execution, OData/Fiori importers, dependency-graph mutation, npm publish, `main` merge.

## 2. Supported CSN constructs

- Namespaces / contexts (when kind present)
- Entities, elements, keys, nullability, length/precision/scale, safe defaults
- Associations / compositions with cardinality and resolved|unresolved targets
- Services, projections, bound and unbound actions/functions
- Allowlisted annotations (`@title`, `@UI.*` entries listed in contracts, `@restrict`, `@requires`, …)

## 3. Unsupported / deferred

- `aspect`, `event`, `extend`, and unknown kinds → `csn-unsupported-definition`
- Arbitrary annotation keys → omitted with `annotationOmissionCount`
- Expression evaluation / CAP runtime / HTTP endpoint claims
- Authentic multi-version compiler corpus validation (future)

## 4. Architecture alignment

CSN relationships live in the **semantic evidence** projection. Application dependency graph schema `1.1.0` is untouched. Evidence uses `imported-tool-claim` and `@fssync/docs` `EvidenceReference`.

## 5. Acceptance (C1–C10)

All PASS — see `f14-3-sap-csn-acceptance-matrix.json`.

## 6. Accuracy / security / performance

See companion JSON artifacts. Fixture identity stability verified. Synthetic scale: 1000 entities ≈ 68 ms on the evaluation host.

## 7. Documentation updates

- `docs/integrations/csn-importer.md`
- `AGENTS.md`, `README.md`, `ROADMAP.md`, `CHANGELOG.md`
- `docs/roadmap/intelligence-provider-catalog.md` (`sap-csn` → implemented bounded slice)
- `docs/specifications/f14-4-cross-provider-correlation-specification.md` (spec only)

## 8. Recommended F14.4 scope

Implement cross-provider correlation over persisted SARIF + CSN snapshots per `docs/specifications/f14-4-cross-provider-correlation-specification.md`. Do not expand CAP runtime integration in that slice.
