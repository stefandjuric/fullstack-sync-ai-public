# F14.1 — Architecture Reconciliation Report

- **Date:** 2026-12-08
- **Branch:** `feature/context-budget-optimization`
- **HEAD:** `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d`
- **Working tree:** Dirty — large uncommitted surface spanning F7–F13 capabilities relative to early commits; **preserved** (no commits/pushes this iteration)
- **Verdict:** `ARCHITECTURE_READY_FOR_F14_2`

## 1. Repository and branch state

| Item | Value |
| --- | --- |
| Repo path | `/home/devuser/Desktop/fullstack-sync-ai` |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` (`feat(context): optimize evidence compression and budget retention`) |
| Public alpha | `v0.1.0-alpha.1` — GitHub public repo + prerelease published at commit `e24308c09aa8a8bc2fe45269f33b09094f59bcef`; npm `@alpha` **pending interactive login** |
| Private repo | Must remain private (`stefandjuric/fullstack-sync-ai`) |
| Release export | Allowlist staging under `.local/release-export/`; preview pack under `.local/pack-preview/` |
| F14.1 changes | Documentation only under `docs/` (+ minimal `AGENTS.md` guidance) |

## 2. Existing reusable components

### Reuse matrix

| Area | Classification | Notes |
| --- | --- | --- |
| `@fssync/graph` schema 1.1.0 + traversal | EXISTING_AND_REUSABLE | Protect direction/edge semantics |
| `@fssync/openapi` local JSON+$ref | EXISTING_AND_REUSABLE | Network forbidden precedent |
| `@fssync/react-analyzer` AST/structure/chunks | EXISTING_AND_REUSABLE | No emit/eval |
| Roslyn `tools/csharp-analyzer` | EXISTING_AND_REUSABLE | ASP.NET observations |
| `@fssync/core` config, matching, project graph, redact, framework adapters | EXISTING_AND_REUSABLE / EXTEND | Adapter is precursor to providers |
| `@fssync/docs` EvidenceReference, identity, persistence, drift, incremental | EXISTING_AND_REUSABLE / EXTEND | Shared evidence spine |
| `@fssync/test-intelligence` | EXISTING_AND_REUSABLE | Pattern for observation pipelines |
| `@fssync/test-execution/passive` | EXISTING_AND_REUSABLE | Passive report loading precedent |
| `@fssync/context` + `@fssync/retrieval` | EXISTING_AND_REUSABLE | Budgets, hybrid opt-in |
| `@fssync/eval` | EXISTING_AND_REUSABLE | Extend protocols later |
| CLI lifecycle refresh/status | EXTEND | Optional importer stage later |
| MCP 19-tool passive surface | EXTEND | New tools in F14.4, not F14.2 |
| Provider lifecycle contracts | NEW_CAPABILITY | F14.2 |
| SARIF importer | NEW_CAPABILITY | F14.2 |
| CSN importer | NEW_CAPABILITY | F14.3 |
| Parallel dependency engine | NOT_NEEDED | Forbidden |
| SQLite/FTS5 now | NOT_NEEDED | Revisit with evidence |
| Public plugin SDK | NOT_NEEDED | F14.x |
| Active scanner execution | NOT_NEEDED | F14.x |
| Dashboard / RAG cloud | NOT_NEEDED | Prior ADRs |

### Duplicate abstractions / cycle risks

- `COMPATIBLE_GRAPH_SCHEMA_VERSION` duplicated in docs and test-intelligence — maintenance risk; not a rewrite trigger.
- Framework adapter vs future provider lifecycle — **extend**, do not fork scan pipelines.
- `docs/roadmap.md` stale vs AGENTS.md / campaign docs — documentation drift only.
- Dependency direction is acyclic today: graph/openapi/react-analyzer at bottom; TI → docs → core; test-execution → TI; mcp → many. New `@fssync/intelligence` must depend **downward** (docs/graph), never create docs↔intelligence↔TI cycles.

## 3. Current architectural limitations

- Analyzers centered on React + ASP.NET (+ partial Nest/TanStack); no SAP/OData/Fiori model.
- No common ingress for third-party quality tools (SARIF absent).
- Refresh performs full analyzer runs on source change; true file-scoped analyzer incrementality unsupported (documented).
- Quality/runtime/Git knowledge cannot yet hang off a unified observation store.
- Controlled execution PARTIAL / disabled for public alpha.
- Planning/generation still experimental for alpha messaging.
- npm alpha unpublished; independent pilot deferred.
- Historical eval metrics exist but were **not** remeasured on this dirty HEAD in F14.1.

## 4. Decisions accepted for next phase

1. Four-projection knowledge model; dependency graph semantics protected.
2. Provider lifecycle Discover→Project; detection ≠ completion.
3. Artifact importers only in F14.2–F14.3; no managed tools/connectors.
4. Reuse `EvidenceReference`; claim class `imported-tool-claim` distinct from verified conclusions.
5. JSON `.fssync/intelligence/` persistence; no database.
6. SARIF slice implemented in F14.2; CSN in F14.3.
7. Security policy binding: no network, no process spawn, path containment, redaction.
8. No public plugin SDK.

## 5. Proposed decisions requiring validation

| Proposal | Validation needed |
| --- | --- |
| New package `@fssync/intelligence` vs docs submodule | Import-graph / release-export closure check in F14.2 |
| Annotation allowlist for CSN | Sample real CAP CSN dialects |
| When (if ever) findings may gain a non-default edge family | Separate ADR; not F14.2 |
| SQLite later | Only after size/latency evidence |
| License posture for SAP CDS tooling / SARIF producer bundling | Legal/owner review before managed-tool mode |

## 6. Baseline measurements and missing evidence

See `docs/iterations/f14-1-baseline-evaluation.json`.

Recorded highlights:

- Graph sample: 386 nodes / 996 edges / cold build ~6007 ms (f6-3d artifact)
- F8.20 packing: 0 integrity/budget violations across recorded runs
- F9.9 extraction sample 19/19 (private) + 12/12 synthetic
- F10 overall: READY_FOR_CONTROLLED_DEVELOPER_PILOT (static + passive MCP)
- npm tarball ~694 KB / 435 entries (f13-4b)

Missing (explicitly null): refresh duration on current HEAD, warm query latency aggregate, peak memory, `.fssync` artifact sizes for valid-project.

## 7. SARIF reference slice readiness

**READY** — `docs/specifications/f14-sarif-reference-slice.md` is implementation-ready with acceptance tests, security controls, correlation outcomes, and persistence layout.

## 8. SAP CSN reference slice readiness

**READY (spec)** — `docs/specifications/f14-sap-csn-reference-slice.md` is implementation-ready; **implementation deferred to F14.3**. Compiler integration/license remains `needed`.

## 9. Security and licensing blockers

| Blocker | Impact on F14.2 |
| --- | --- |
| Active scanner execution | Out of scope — not blocking passive SARIF |
| `@sap/cds` redistribution | Blocks managed CDS compile — not blocking CSN JSON import |
| npm login | Release channel only — not blocking architecture |
| Third-party provider licenses in catalog | All `not-started`/`needed` — do not claim cleared |

No security blocker prevents starting F14.2 passive SARIF work under the written policy.

## 10. Recommended implementation order

1. F14.2 provider contracts + SARIF importer + tests  
2. F14.3 CSN importer  
3. F14.4 refresh/status/MCP projections  
4. F14.5 eval protocol automation  
5. Catalog priorities via SARIF (ESLint/Semgrep/CodeQL exports) then coverage/SBOM/Git  

## 11. Exact F14.2 scope

Bounded to internal lifecycle contracts + SARIF passive importer + atomic persistence + fixtures/no-execute + measurable A1–A14 criteria in `docs/specifications/f14-2-implementation-specification.md`.  
**Not** in F14.2: CSN impl, MCP tools, DB, SDK, scanner execution, graph edge additions.

## 12. Changed files (this iteration)

- `docs/architecture/application-intelligence-v3.md` (new)
- `docs/architecture/intelligence-provider-lifecycle-adr.md` (new)
- `docs/architecture/canonical-identity-and-correlation-adr.md` (new)
- `docs/architecture/evidence-and-observation-model-adr.md` (new)
- `docs/architecture/intelligence-storage-and-snapshot-adr.md` (new)
- `docs/architecture/provider-security-and-trust-policy.md` (new)
- `docs/roadmap/f14-intelligence-foundation-roadmap.md` (new)
- `docs/roadmap/intelligence-provider-catalog.md` (new)
- `docs/specifications/f14-sarif-reference-slice.md` (new)
- `docs/specifications/f14-sap-csn-reference-slice.md` (new)
- `docs/specifications/f14-2-implementation-specification.md` (new)
- `docs/iterations/f14-1-architecture-reconciliation-report.md` (new)
- `docs/iterations/f14-1-baseline-evaluation.json` (new)
- `AGENTS.md` (minimal F14 architecture pointer)

## Deliverable index

| Deliverable | Path |
| --- | --- |
| Knowledge architecture | `docs/architecture/application-intelligence-v3.md` |
| Provider lifecycle ADR | `docs/architecture/intelligence-provider-lifecycle-adr.md` |
| Identity/correlation ADR | `docs/architecture/canonical-identity-and-correlation-adr.md` |
| Evidence/observation ADR | `docs/architecture/evidence-and-observation-model-adr.md` |
| Storage/snapshot ADR | `docs/architecture/intelligence-storage-and-snapshot-adr.md` |
| Security policy | `docs/architecture/provider-security-and-trust-policy.md` |
| Roadmap | `docs/roadmap/f14-intelligence-foundation-roadmap.md` |
| Provider catalog | `docs/roadmap/intelligence-provider-catalog.md` |
| SARIF slice | `docs/specifications/f14-sarif-reference-slice.md` |
| CSN slice | `docs/specifications/f14-sap-csn-reference-slice.md` |
| F14.2 spec | `docs/specifications/f14-2-implementation-specification.md` |
| Baseline JSON | `docs/iterations/f14-1-baseline-evaluation.json` |

## Constraints honored

Documentation and focused investigation only; no production feature implementation; no new runtime dependencies; no public plugin SDK; no external AI calls; no scanner/target execution; no Synprivx/Synprivy modification; no private data export; no commits/pushes/npm publish; existing work preserved.
