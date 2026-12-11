# Roadmap

FullStack Sync AI is transitioning to **full open-source development**. Open-source availability is **not** the same as stable release maturity: the product remains a developer preview / pre-1.0 Application Knowledge Infrastructure.

## Near-term public tracks

| Track | Status | Notes |
| --- | --- | --- |
| F14 retrieval optimization integration | Integrated on local `develop` | BM25 1.1.0; compact opt-in; experimental modules flagged |
| F14 Documentation Intelligence baseline | Green after R12.1 | Requires `pnpm build:csharp-analyzer` for F9 accuracy gates |
| F14.3 SAP CAP CSN passive importer | Implemented (library slice) | `@fssync/intelligence` `importCsnArtifact`; no cds/MCP/CLI; see `docs/integrations/csn-importer.md` |
| F14.4 Cross-provider correlation | Implemented (library slice) | `correlateProviders`; see `docs/integrations/cross-provider-correlation.md` |
| F14.5 Provider discovery / lifecycle | Implemented (library slice) | `assessProviderLifecycle`; `.fssync/intelligence/lifecycle/`; see `docs/integrations/provider-discovery-lifecycle.md` |
| F14.5.1 Passive OData metadata importer | Implemented (library slice) | `importODataArtifact` + CSN correlation; see `docs/integrations/odata-importer.md` |
| F14.6 Incremental intelligence orchestration | Implemented (library slice) | `refreshIncrementalIntelligence`; see `docs/integrations/incremental-intelligence.md` |
| F14.7 Unified application context | Implemented (library + MCP opt-in) | `includeIntelligence` on `get_task_context`; see `docs/integrations/unified-application-context.md` |
| F14.8 Real-world evaluation | Implemented (L0/L1 authentic CAP eval) | `docs/iterations/f14-8-real-world-evaluation-report.md`; repro `docs/integrations/f14-8-authentic-evaluation.md` |
| F15.1 Multi-service OData | Implemented (library slice) | Multi-artifact inventory + selective refresh; `docs/iterations/f15-1-multi-service-odata-report.md` |
| F15.2 Intelligence CLI | Implemented | `fssync intelligence …`; `docs/iterations/f15-2-intelligence-cli-report.md` |
| F15.2.1 Verification closure | Implemented | Installed preview CLI/MCP verification; `docs/iterations/f15-2-1-verification-closure-report.md` |
| F15.2.2 Release candidate preparation | Engineering complete | Owner gates remain; publication eligibility `NOT_READY_FOR_PUBLICATION` |
| F15-R1 External MCP intelligence research | Research complete (mock VERIFIED; authentic SAP docs PARTIAL) | Federation ADR + threat model + feasibility prototype; production integration `NOT_IMPLEMENTED` |
| F15-R2 External MCP foundation + SAP docs intelligence | Specified, not implemented | `docs/specifications/f15-r2-external-mcp-foundation-specification.md` |
| SAP CAP Enterprise Intelligence (deep) | Next product focus | CAP Node.js/TypeScript first — see `docs/roadmap/sap-cap-enterprise-intelligence-roadmap.md` |
| Full open-source repository transition (F14-OSS.1–OSS.3) | Public `develop` publication + workflow | History-preserving sanitized source on `fullstack-sync-ai-public`; see `docs/development-workflow.md` |
| npm public package | Deferred | Next public npm release deferred until comprehensive SAP CAP Enterprise Intelligence is implemented and evaluated. Proposed `0.2.0-alpha.1` is a future target only. |

## Compatibility invariants (until explicitly versioned)

- Production MCP inventory: **19** tools
- Graph schema: **1.1.0**
- BM25 index: **1.1.0**
- Compact / experimental hybrid modes: **opt-in**
- Controlled target execution: **disabled by default**

## Historical roadmap detail

Long-form iteration history remains in [docs/roadmap.md](docs/roadmap.md) and under `docs/iterations/`. Some older documents reference private evaluation projects by name; those markers are inventoried for scrubbing before any private-history publish (see F14-OSS.1 audit).

## Research honesty

- L2/L3 agent benchmarks remain deferred.
- Character-budget reductions ≠ proven LLM token savings.
- SQLite was rejected for production persistence in F14-R8.
- Incremental analysis remains limited; full-project analyzer runs are still the safe default when sources change.
