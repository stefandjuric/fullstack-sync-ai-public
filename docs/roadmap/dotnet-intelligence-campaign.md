# FullStack Sync AI — F8.6–F8.15 React + .NET Deep Intelligence Campaign

## 1. Strategic Product Direction

FullStack Sync AI was originally designed for full-stack developers working with React, TypeScript, C#, and ASP.NET Core.

The previous F8.1–F8.5 campaign introduced substantial NestJS support, a shared analyzer-adapter architecture, cross-layer dependency intelligence, and TanStack Query analysis.

However, ASP.NET Core support remains limited to a narrow static subset.

Correct this strategic imbalance.

React + ASP.NET Core must become the primary and most deeply supported technology stack of FullStack Sync AI.

Preserve existing NestJS capabilities, but do not expand NestJS or introduce additional frameworks during this campaign.

The long-term objective is to understand the complete application flow:

React Component → Hook / State / Cache → API Client → OpenAPI Contract → ASP.NET Core Endpoint → C# Business Service → Repository / EF Core → Data Model → Existing Tests.

This campaign must strengthen the existing deterministic analysis, graph, retrieval, documentation, and test intelligence foundations rather than introduce disconnected implementations.

## 2. Execution Protocol

Before implementation: read roadmap, architecture, framework campaign report, ASP.NET Core ADR, retrieval reports, and progress checkpoints; inspect repository implementation; verify branch/HEAD/working-tree; preserve uncommitted changes; identify completed/incomplete/experimental capabilities; reuse existing infrastructure.

Create:
- `docs/roadmap/dotnet-intelligence-campaign.md` (this file)
- `docs/roadmap/dotnet-intelligence-progress.md`

Maintain progress after every phase. Proceed autonomously when acceptance criteria pass. Stop on safety defects, architectural blockers, unavailable mandatory dependencies, incompatible graph changes, or unresolved integrity regressions.

## Phase A — F8.6: Roslyn Analyzer Architecture
Optional out-of-process C# analyzer based on Microsoft.CodeAnalysis. Keep TypeScript core and graph engine. Versioned deterministic protocol. Detect local .NET. Preserve static subset fallback. Never silently downgrade. Never execute analyzed application code.

## Phase B — F8.7: ASP.NET Core Endpoint Intelligence
Semantic endpoint extraction: controllers, Minimal APIs, MapGroup, extension methods, TypedResults. Canonical `operation:METHOD /path`. No fabricated dynamic routes.

## Phase C — F8.8: C# DTO, Validation and Contract Intelligence
Semantic request/response analysis with DataAnnotations, System.Text.Json, FluentValidation where statically resolvable. Integrate with `@fssync/openapi`.

## Phase D — F8.9: Services, DI and Business Logic
Constructor injection, DI registrations, service/repository calls, MediatR where supported. Preserve uncertainty for factories/reflection. Extract source-backed business-rule evidence without speculation.

## Phase E — F8.10: Authentication and Authorization Intelligence
Authorize, policies, roles, claims. Connect to endpoints/services/frontend. Never claim security solely from attributes.

## Phase F — F8.11: EF Core and Data Intelligence
DbContext, entities, Fluent API, LINQ relationships, SaveChanges. No database connections or migration execution.

## Phase G — F8.12: Unified React + .NET Cross-Layer Graph
Integrate into existing `@fssync/graph`. Preserve identities. Cross-layer impact. Stop for architect review if breaking schema change is unavoidable.

## Phase H — F8.13: C# AST Chunking and Hybrid RAG
Extend SourceChunk infrastructure via Roslyn. Reuse BM25/graph/hybrid retrieval. No new embedding provider or vector DB.

## Phase I — F8.14: Documentation and Existing Test Intelligence
Discover xUnit/NUnit/MSTest relationships. No test execution or automatic test generation.

## Phase J — F8.15: Real-World React + .NET Validation
Isolated read-only Synprivx snapshot. Frozen ground-truth. Precision/recall metrics. No live Synprivx modification. No live LLM calls.

## Phase K — MCP Integration, Regression and Preview Packaging
Preserve 7 stable MCP tools. Synthetic React+.NET example. Detached preview install. Do not publish.

## Phase L — Final Quality Gates and Architect Report
Full validation suites + `docs/iterations/dotnet-intelligence-campaign-report.md` and related artifacts.

## Global Constraints
Preserve uncommitted work. No NestJS expansion. No live Synprivx/Synprivy/DevBridge mods. No commits/pushes/npm publish. No application execution. No external AI calls.

## Delivery artifacts (2026-12-04)

- Progress: `docs/roadmap/dotnet-intelligence-progress.md`
- Report: `docs/iterations/dotnet-intelligence-campaign-report.md`
- Evaluation: `docs/iterations/dotnet-intelligence-evaluation.json`
- Backlog: `docs/iterations/dotnet-intelligence-remediation-backlog.md`
- ADR: `docs/architecture/aspnet-core-analysis-adr.md`
- Analyzer: `tools/csharp-analyzer/`
- Fixtures: `fixtures/aspnet-roslyn-sample`, `fixtures/react-aspnet-preview`
