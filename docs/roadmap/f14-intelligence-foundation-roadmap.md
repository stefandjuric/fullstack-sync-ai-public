# F14 — Intelligence Foundation Roadmap

- **Status:** Active (F14.1–F14.2 complete; F14-GIT stabilized; **F14-R1 research at review gate** on `feature/f14-retrieval-optimization`; F14.3 on separate SAP worktree)
- **Date:** 2026-12-08
- **Private checkpoint tip:** `ee5ca43a7da417d01d734ae21bdca24d3a01eed4` on `checkpoint/private-alpha-f14-2` / `develop`
- **Baseline release:** public alpha `v0.1.0-alpha.1` remains **frozen** (unchanged by F14 feature work).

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
| **F14-GIT** | Private repository stabilization | F14.2 | **COMPLETE** — private remote `develop` + `checkpoint/private-alpha-f14-2` at tip `ee5ca43…` |
| **F14-R1** | Competitive retrieval research + baseline | F14-GIT | **REVIEW GATE** — see `docs/iterations/f14-r1-architecture-reconciliation-report.md` |
| **F14-R2** | First optimization experiment | F14-R1 | H1/H2+ per `docs/iterations/f14-r2-acceptance-matrix.json` (not started) |
| **F14.3** | SAP CAP CSN passive importer | F14.2 contracts + local checkpoint (`feature/f14-sap-csn`) | CSN normalize/correlate/persist; no cds compiler — see `docs/specifications/f14-3-sap-csn-implementation-specification.md` |
| **F14.4** | Cross-provider correlation | F14.2–F14.3 | **COMPLETE** — `correlateProviders` library slice |
| **F14.5** | Provider discovery / lifecycle | F14.2–F14.4 | **COMPLETE** — readiness catalog, bounded discovery, lifecycle persistence |
| **F14.5.1** | Passive OData metadata importer | F14.5 | **COMPLETE** — `importODataArtifact` + CSN correlation |
| **F14.6** | Incremental intelligence orchestration | F14.5.1 | **COMPLETE** — `refreshIncrementalIntelligence` library slice; see `docs/integrations/incremental-intelligence.md` |
| **F14.7** | Unified application context for agents | F14.6 | **COMPLETE** — opt-in `includeIntelligence` on `get_task_context`; see `docs/integrations/unified-application-context.md` |
| **F14.8** | Real-world evaluation | F14.7 | Specified only — `docs/specifications/f14-8-real-world-evaluation-specification.md` |
| **F14.8+** | Next providers / deeper SAP evaluation | Catalog priorities + license review | One provider/eval slice per iteration preferred |

## F14.1 acceptance (this iteration)

See `docs/iterations/f14-1-architecture-reconciliation-report.md`.

## F14.2 bounded scope

Completed — see `docs/iterations/f14-2-intelligence-foundation-sarif-report.md` and `docs/iterations/f14-2-acceptance-matrix.json` (A1–A14 all PASS).

CSN implementation is **F14.3** on `feature/f14-sap-csn` (separate worktree). Retrieval optimization continues on `feature/f14-retrieval-optimization` after F14-R1 review.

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
