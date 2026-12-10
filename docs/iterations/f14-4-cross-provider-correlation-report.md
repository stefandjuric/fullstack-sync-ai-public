# F14.4 — Cross-Provider Correlation Implementation Report

- **Date:** 2026-12-10
- **Branch:** `feature/f14-cross-provider-correlation`
- **Base develop:** `3e9da5f6c02590b8ba05d34c4b4eb27eea09a0c5`
- **Verdict:** `F14_4_CROSS_PROVIDER_CORRELATION_COMPLETE`
- **Full regression:** 877 passed, 0 failed, 1 skipped (103 files); +14 vs 863 baseline
- **OSS default branch:** remains `main` until manual `gh repo edit … --default-branch develop` (CLI unauthenticated)

## Extension points

Reused `CORRELATION_OUTCOMES`, SARIF `correlateLocation` vocabulary, `CsnCorrelationHooks`, `EvidenceReference`, atomic provider persistence, docs/TI non-approval contracts. New engine lives under `packages/intelligence/src/correlation/` without a separate package.

## Implemented pairs

CSN↔SARIF, CSN↔OpenAPI, CSN↔handlers, CSN↔docs proposals, CSN↔test proposals, Fiori identity hooks.

## Unsupported / hook-only

OData importer, Fiori importer, live metadata fetch, MCP/CLI wiring, deep CAP handler analysis.

## Acceptance

All A1–A12 PASS — `f14-4-correlation-acceptance-matrix.json`.

## Next

F14.5 provider discovery/lifecycle per `docs/specifications/f14-5-provider-discovery-lifecycle-specification.md`; OData passive importer after discovery.
