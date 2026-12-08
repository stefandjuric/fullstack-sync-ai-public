# F8.6–F8.15 React + .NET Deep Intelligence — Campaign Report

- **Campaign ID:** `dotnet-intelligence-20261204`
- **Date:** 2026-12-04
- **Branch:** `feature/context-budget-optimization` (uncommitted work preserved; no commits/pushes)

## 1. Executive summary

React + ASP.NET Core is now the primary deep full-stack path via an optional out-of-process Roslyn analyzer (`tools/csharp-analyzer`, Microsoft.CodeAnalysis.CSharp **4.11.0**) with a versioned stdin/stdout protocol (`1.0.0-roslyn`). Results integrate into existing `@fssync/graph`, SourceChunk, doctor, and MCP workflows. NestJS is preserved without expansion. Synprivx was evaluated only via an isolated gitignored snapshot.

## 2. Strategic product alignment

Corrects the NestJS-heavy imbalance from F8.1–F8.5: ASP.NET Core moves from a narrow static subset to semantic Roslyn analysis when .NET SDK ≥ 8 and the analyzer binary are available. React-only / NestJS remain zero-.NET-cost.

## 3. Architecture and analyzer protocol

- **Host:** `tools/csharp-analyzer` (net8.0 console)
- **Bridge:** `packages/core/src/frameworks/roslyn-bridge.ts` + `roslyn-aspnet-adapter.ts`
- **Config:** `backend.csharpAnalyzer`: `auto` | `roslyn` | `static-subset`
- **Safety:** no target execution, no MSBuild/restore/generators, no target `bin/` loads; analyzer-owned AspNetCore/EF/FluentValidation metadata only
- **No silent downgrade:** `roslyn` mode errors without subset merge; `auto` labels `static-subset-fallback`
- **ADR:** `docs/architecture/aspnet-core-analysis-adr.md` updated

## 4. Supported C# / ASP.NET Core capabilities

| Area | Status |
| --- | --- |
| Controllers + Http* + routes | COMPLETED |
| Minimal APIs + MapGroup + extension registrars + fluent chains | COMPLETED |
| Dynamic routes | Explicit omissions (not fabricated) |
| TypedResults / method groups / lambdas | PARTIAL (handlers named; deep result typing limited) |
| API version attributes | PARTIAL (when statically present) |

## 5. DTO and contract intelligence

Classes/records, NRT, DataAnnotations, STJ names/ignore, FromBody/route/query/header, ActionResult/Task unwrap, FluentValidation `RuleFor` evidence. OpenAPI field-level scoring remains backlog (P0).

## 6. DI and service intelligence

AddScoped/Transient/Singleton, ctor/primary ctor injection, ambiguous multi-registration flags, MediatR handler links, business-rule evidence (guards/early returns/exceptions/tx usings). Factories/Scrutor remain unresolved omissions.

## 7. Authorization intelligence

Authorize/AllowAnonymous/roles/policies/RequireAuthorization observations with explicit `securityGuarantee: none-static-observation-only`. Never claims runtime security.

## 8. EF Core intelligence

DbContext/DbSet entities (semantic + syntax fallback), declared-model-not-deployed-schema guarantee, operation observations without DB access. Synprivx: **14** entities detected after fallbacks.

## 9. Cross-layer graph integration

Reuses `@fssync/graph` node/edge types; additive metadata (`analyzerMode`, ef-entity, authorization, test). No parallel graph; no breaking schema version bump.

## 10. C# chunking and retrieval

Roslyn chunks map into SourceChunk kinds (`csharp-*`); materialization reuses redaction/freshness/budget. Hybrid retrieval ranking updated for new kinds. Full cross-layer budget matrix deferred (backlog P1).

## 11. Documentation and test intelligence

xUnit/NUnit/MSTest discovery with syntax fallback; referenced symbols + assertion strings. Synprivx: **125** tests. Documentation drift vs approved baselines not automated (PARTIAL).

## 12. Synprivx evaluation results

- Snapshot: `.local/example-fixture-snapshot` (gitignored), commit `2e4516c153ba0db90d12053589e4719d07e0e156`, clean tree
- Live Synprivx untouched
- Ground truth: `docs/iterations/example-fixture-ground-truth.json`
- Metrics: `docs/iterations/dotnet-intelligence-evaluation.json`

**Manual workflow sample recall:** 16/16 (1.0)  
**vs OpenAPI:** precision 32/69 (0.4638), recall 32/33 (0.9697) — FP largely host routes absent from OpenAPI export  
**Endpoints:** 69 · **DI:** 10 · **Auth decls:** 90 · **EF entities:** 14 · **Tests:** 125 · **~8s** analyze

## 13. Static subset vs Roslyn

| | Static subset | Roslyn |
| --- | --- | --- |
| .NET required | No | Optional ≥8 |
| Provenance | inferred/medium | observed/high when resolved |
| Extension MapGroup composition | Unsupported / partial | Supported (Synprivx `/api/...`) |
| DTO fields / EF / tests / chunks | No | Yes |
| Silent downgrade | N/A | Forbidden |

## 14. Accuracy and coverage metrics

See evaluation JSON for raw numerators/denominators. Sampled workflow accuracy separated from full-project OpenAPI coverage.

## 15. Performance and memory

Synprivx endpoints+auth+di+ef+tests path ~8–20s wall on this host after registrar indexing; peak memory not instrumented (backlog). Output bounds enforced.

## 16. Safety and integrity

No-execute tests pass. Analyzer never emits/runs target code. Symlink/path escape skips. Context budget mechanisms unchanged; new chunk kinds ranked explicitly.

## 17. MCP and packaging

Seven stable MCP tools unchanged in contract. AspNet path uses `analyzeAspNetCore` inside graph build. Fixture: `fixtures/react-aspnet-preview`. Analyzer not bundled as SDK; document `FSSYNC_CSHARP_ANALYZER`. Not published.

## 18. Regression test results

- `dotnet test -c Release` (csharp-analyzer): 4/4 pass
- Vitest roslyn-bridge + frameworks + no-execute: pass
- `pnpm typecheck`: pass
- `pnpm lint`: pass (`.local/**` ignored)
- `pnpm build`: run as part of final gates

## 19. Remaining limitations and backlog

See `docs/iterations/dotnet-intelligence-remediation-backlog.md`.

## 20. Recommended next development phase

1. Source-based (not OpenAPI-only) endpoint eval harness + DTO field metrics  
2. Cross-layer retrieval budget matrix for C# chunks  
3. Doctor/README UX for optional Roslyn prerequisites  
4. Keep NestJS frozen; deepen React↔ASP.NET impact narratives in MCP task context

## Phase classification

| Phase | Classification |
| --- | --- |
| A F8.6 Roslyn architecture | COMPLETED |
| B F8.7 Endpoints | COMPLETED |
| C F8.8 DTOs/contracts | COMPLETED (OpenAPI field scoring PARTIAL) |
| D F8.9 DI/business rules | COMPLETED |
| E F8.10 Auth | COMPLETED |
| F F8.11 EF Core | COMPLETED |
| G F8.12 Cross-layer graph | COMPLETED |
| H F8.13 Chunking/RAG | PARTIAL (chunks integrated; full hybrid budget eval pending) |
| I F8.14 Docs/tests | PARTIAL (tests COMPLETED; docs drift pending) |
| J F8.15 Synprivx validation | COMPLETED (retrieval matrix PARTIAL) |
| K MCP/packaging | COMPLETED (preview fixture; no publish) |
| L Final gates/report | COMPLETED |
