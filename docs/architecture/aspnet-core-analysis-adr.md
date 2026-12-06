# ADR: ASP.NET Core Backend Analysis (F8.3 → F8.6+)

- **Status:** Accepted — Option C implemented; Roslyn tier delivered in F8.6+
- **Date:** 2026-11-29 (updated 2026-12-04)
- **Scope:** FullStack Sync AI backend static/semantic analysis for ASP.NET Core (`.cs` / `.csproj` / `.sln`)

## 1. Context & Prior State

Prior to F8, FullStack Sync AI treated ASP.NET Core projects strictly through:
1. Informational `.csproj` / `.sln` file-marker detection in `discoverProject()`, and
2. Local OpenAPI 3.x JSON contracts exported by the backend.

F8.3 added a narrowly scoped TypeScript static subset (`packages/core/src/frameworks/aspnet-adapter.ts`) with zero .NET runtime dependency.

F8.6+ delivers the deferred optional Roslyn tier as the primary React + ASP.NET Core analysis path when a compatible local .NET SDK is present.

## 2. Requirements & Constraints

- Must **not** require `.NET SDK` at runtime for React-only or React + NestJS projects.
- Must **not** execute scanned C# code, invoke target `dotnet build` / `dotnet run`, or start target web hosts.
- Must **not** present fragile regex scraping as full semantic C# analysis.
- Must preserve deterministic ordering, exact `file:line:column` provenance, and explicit unsupported-pattern reporting.
- Must **never silently downgrade** semantic Roslyn results to heuristic/static-subset claims.

## 3. Options Evaluated

### Option A — Pure TypeScript / Regex-Only Scraping Claiming Full Support (**Rejected**)
Fails on partial classes, inherited generic controllers, custom route attributes, extension-method registrars, Scrutor, `#if`, and `global using`. Violates "prefer a missed issue over a guessed one".

### Option B — Mandatory Roslyn Host in Core (**Rejected**)
Would force a .NET prerequisite on React/NestJS users and complicate cross-OS packaging.

### Option C — Two-Tier Architecture (**Accepted and Implemented**)

1. **F8.3 static subset (always available):** `analyzeAspNetCoreSubset` — comment-safe token-aware TypeScript extractor. Provenance `inferred` / confidence `medium`. Explicit unsupported diagnostics.
2. **F8.6+ optional Roslyn host:** `tools/csharp-analyzer` (`Fssync.CSharpAnalyzer`) using Microsoft.CodeAnalysis.CSharp **4.11.0**, invoked out-of-process via versioned JSON protocol `1.0.0-roslyn`. TypeScript bridge: `roslyn-bridge.ts` + `roslyn-aspnet-adapter.ts`. Config: `backend.csharpAnalyzer`: `auto` | `roslyn` | `static-subset`.

### Safety (Roslyn tier)

- No target assembly load from project `bin/`
- No MSBuild target execution, package restore, or source generators for the target
- Analyzer-owned framework metadata references only (`Microsoft.AspNetCore.App`, EF Core, FluentValidation)
- Bounded file discovery (symlink skip, max files/bytes, path escape checks)
- Bounded JSON output with explicit omissions when truncated
- Cancellation / timeout / malformed-response validation on the TypeScript side

## 4. Capability Matrix

| Construct | Static subset | Roslyn tier |
| --- | --- | --- |
| Controller `[Route]` + `[Http*]` literals | inferred/medium | observed/high (semantic symbols) |
| Minimal API `Map*` + `MapGroup` | inferred/medium | observed/high; nested groups; extension methods when resolvable |
| Dynamic route expressions | diagnostic; no fabricate | diagnostic; no fabricate |
| DTOs / DataAnnotations / STJ names | type names only | field-level declared contracts |
| DI `AddScoped/Transient/Singleton<I,T>` | inferred | observed; ambiguous multi-registration flagged |
| Auth attributes / policies | basic | endpoint + policy registration observations (not security proof) |
| EF Core DbContext / DbSet / entities | unsupported | declared model (not deployed schema) |
| Business-rule evidence | unsupported | observed guards / early returns / exception paths / tx usings |
| Tests (xUnit/NUnit/MSTest) | unsupported | discovery + referenced symbols (not adequacy proof) |
| Source chunks | unsupported | Roslyn syntax units with hashes / untrusted markers |

## 5. Mode Selection (no silent downgrade)

| `csharpAnalyzer` | Behavior |
| --- | --- |
| `auto` (default) | Prefer Roslyn; if unavailable, **explicit** `analyzerMode: static-subset-fallback` + warning diagnostic |
| `roslyn` | Require Roslyn; on failure emit `ROSLYN_ANALYZER_REQUIRED` and return empty routes (no subset merge) |
| `static-subset` | Subset only; `analyzerMode: static-subset` |

## 6. Consequences

- React and NestJS users pay zero .NET cost (analyzer is not invoked).
- ASP.NET Core teams get semantic endpoints/DTOs/DI/auth/EF when .NET ≥ 8 and the analyzer binary are available.
- Graph integration reuses `@fssync/graph` (no parallel graph).
- Live customer repositories remain unmodified; evaluation uses isolated snapshots only.
