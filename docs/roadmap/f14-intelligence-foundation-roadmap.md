# F14 — Intelligence Foundation Roadmap

- **Status:** Active (F14.1–F14.2 complete; **F14-GIT.3 local checkpoint verified**; remote push pending approval; F14.3 ready on `feature/f14-sap-csn` after product go-ahead)
- **Date:** 2026-12-08
- **Private checkpoint:** product `a3e5fd6d3cc60e47af4ed2155f1e7959a52189ae` on `checkpoint/private-alpha-f14-2` / `develop` (live tip: `git rev-parse …` or operator `LIVE_STATE.json`)
- **Baseline release:** public alpha `v0.1.0-alpha.1` remains **frozen** (unchanged by F14-GIT).

## Goals

Architect the next generation of FullStack Sync AI as a local-first evidence-backed intelligence ecosystem while preserving React/ASP.NET Core capabilities, graph semantics, MCP compatibility, and approved knowledge.

## Non-goals (entire F14 campaign unless revised)

- Public plugin SDK / marketplace
- Mandatory LLM or cloud services
- Automatic installation or execution of third-party scanners
- Live external system connections
- Dashboard product
- Database dependency
- Parallel dependency-graph engine
- Rewriting Living Documentation or Test Intelligence
- Public republish / npm publish as part of F14 docs work
- Live Synprivx or Synprivy modification in agent sessions

## Phase map

| Phase | Title | Depends on | Outcome |
| --- | --- | --- | --- |
| **F14.1** | Architecture reconciliation + foundation spec | F13 baseline | ADRs, catalog, SARIF/CSN specs, F14.2 plan, baselines |
| **F14.2** | Provider contracts + SARIF passive importer | F14.1 | **COMPLETE** — `@fssync/intelligence` + SARIF slice (synthetic eval) |
| **F14-GIT** | Private repository stabilization | F14.2 | **LOCAL COMPLETE (F14-GIT.3)** — checkpoint/develop/feature branches + offline bundle; **remote push not yet authorized** |
| **F14.3** | SAP CAP CSN passive importer | F14.2 contracts + local checkpoint (`feature/f14-sap-csn`) | CSN normalize/correlate/persist; no cds compiler — see `docs/specifications/f14-3-sap-csn-implementation-specification.md` |
| **F14.4** | Refresh/MCP wiring for intelligence artifacts | F14.2 | status/refresh/MCP read paths; budgets |
| **F14.5** | Evaluation harness extensions | F14.2–F14.4 | Precision/recall, false merges, stale rejection protocols |
| **F14.6+** | Next providers (Semgrep-via-SARIF, coverage, OTel, …) | Catalog priorities + license review | One provider per iteration preferred |

## F14.1 acceptance (this iteration)

See `docs/iterations/f14-1-architecture-reconciliation-report.md`.

## F14.2 bounded scope

Completed — see `docs/iterations/f14-2-intelligence-foundation-sarif-report.md` and `docs/iterations/f14-2-acceptance-matrix.json` (A1–A14 all PASS).

CSN implementation is **F14.3** and is **blocked** until F14-GIT private checkpoint acceptance (`docs/specifications/f14-git-repository-stabilization.md`, plan `docs/iterations/f14-git-stabilization-plan.md`).

## Dependency notes

- Reuse `@fssync/docs` `EvidenceReference` and identity patterns.
- Do not add finding edges to graph schema `1.1.0`.
- CLI refresh may gain an optional importer stage only after contracts land.
- MCP remains passive.

## Unfinished adjacent work (not F14 blockers)

- npm `@alpha` publish auth (owner)
- Independent pilot deferred
- Planning/generation still experimental messaging
- Controlled execution PARTIAL / disabled for public alpha
- F8.23 live agent pilot inconclusive / quota-blocked historically
