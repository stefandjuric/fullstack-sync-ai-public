# FullStack Sync AI — F8.1–F8.5 Framework Intelligence Campaign

## 1. Architect decision

The F6.6h and F7 Developer Productization Campaign is accepted at the report-review level.

FullStack Sync AI now has an installable local developer-preview package, a coherent CLI, project discovery, structured diagnostics, configuration schema, and stable MCP integration.

The next objective is to increase the semantic understanding of real full-stack applications.

Do not continue optimizing retrieval indefinitely on the same dataset.

Do not build a SaaS platform.

Focus on deterministic framework-aware analysis, backend contract intelligence, cross-layer dependencies and API-related cache behavior.

Maximum campaign duration: 6 hours.

Execute authorized phases autonomously when their acceptance gates pass.

Do not artificially prolong execution.

## 2. Repository and baseline

Repository: `/home/devuser/Desktop/fullstack-sync-ai`

Read `AGENTS.md` and existing architecture documentation, plus:

- `docs/iterations/f7-productization-campaign-report.md`
- `docs/roadmap/f7-productization-campaign.md`
- `docs/roadmap/f7-productization-progress.md`
- `docs/iterations/f6-6g-integrated-adaptive-report.md`
- `docs/developer-preview-guide.md`
- `schemas/fssync.config.schema.json`

Accepted reported baseline:

- 378 TypeScript tests passing in a single bounded execution.
- 30 Python tests passing.
- 10 packages building successfully.
- Lint and typecheck passing.
- Clean local package installation verified.
- Seven deterministic synthetic project fixtures.
- Stable MCP discovery surface containing seven tools.
- Experimental `analyze_api_change` operation available through explicit opt-in.
- Experimental adaptive retrieval remains opt-in.
- Existing production defaults unchanged.

Preserve all accepted functionality and unrelated working-tree changes.

## PHASE A — F8.1 Framework analysis architecture audit

Inspect the actual existing scanner, graph, contract and analyzer implementations. Identify reusable abstractions and extension points. Determine whether existing analysis supports React, TypeScript, React Native, NestJS, ASP.NET Core, TanStack Query, and other frameworks. Document confirmed, partial, and unsupported capabilities. Design a minimal analyzer-adapter boundary reusing the existing graph model (no parallel graph engine, no large premature plugin framework).

## PHASE B — F8.2 NestJS backend analyzer

Implement an initial deterministic NestJS static TypeScript analyzer supporting controller decorators, HTTP method decorators, route prefixes, route parameters, request body DTOs, query DTOs, response type annotations, Swagger/OpenAPI decorators, controller-to-service dependencies, constructor dependency injection, module relationships, guards and authorization metadata, and validation decorators. Distinguish inferred vs explicitly declared information. Never execute code, start NestJS, connect to databases, or evaluate dynamic decorator expressions. Report unsupported/ambiguous patterns explicitly. Add realistic multi-module synthetic fixtures + positive/negative regression tests.

## PHASE C — NestJS contract validation

Connect supported NestJS route extraction to existing contract intelligence (`@fssync/openapi` / `@fssync/core` — no second OpenAPI parser). Compare statically extracted backend routes against OpenAPI artifacts to detect missing route, HTTP method mismatch, path mismatch, request DTO inconsistency, response contract inconsistency, and missing/unresolved API metadata. Distinguish confirmed findings from warnings; preserve source locations and evidence.

## PHASE D — F8.3 ASP.NET Core backend analysis feasibility

Audit existing ASP.NET Core support. Investigate deterministic extraction for controller routes, HTTP method attributes, Minimal API routes, route groups, request/response DTOs, authorization metadata, endpoint-to-service relationships, and DI registrations. Evaluate TypeScript-only vs optional local Roslyn analyzer without making `.NET` mandatory for React/NestJS projects and without passing regex-only hacks as complete semantic support. Implement a narrowly scoped verified subset OR produce a documented architecture decision and representative fixtures. Do not modify live Synprivx.

## PHASE E — F8.4 Cross-layer dependency intelligence

Extend the existing dependency graph with verified framework-aware relationships reusing existing graph identities/canonicalization (no duplicate operation nodes): frontend component -> API client -> HTTP operation -> OpenAPI contract / backend endpoint -> service -> DTO/dependency, plus request/response type relationships. Preserve explicit provenance (`observed`, `inferred`, `ambiguous`, `unresolved`). Verify cross-layer impact analysis across endpoint path/method/DTO/response/controller-service changes.

## PHASE F — F8.5 TanStack Query intelligence

Inspect existing TanStack Query / React Query support and add missing deterministic relationships: `useQuery`, `useMutation`, `queryKey`, `queryFn`, `mutationFn`, `invalidateQueries`, `setQueryData`, `getQueryData`, query-key factory functions, and supported query-key prefix matching. Connect API operations, query hooks, mutation hooks, cache keys, cache invalidation, and consuming components. Flag low-false-positive missing-invalidation candidates strictly as warnings (accounting for `setQueryData` / alternative cache strategies). Add fixtures covering all 8 specified cases.

## PHASE G — Framework-aware diagnostics

Integrate verified findings into CLI (`doctor`, `scan`, `init`, `impact`, `explain`) exposing detected frontend/backend frameworks, available adapters, supported capabilities, missing prerequisites, unsupported framework patterns, and cross-layer graph coverage. Preserve existing CLI behavior and backward-compatible configuration schema.

## PHASE H — MCP integration

Integrate verified framework-aware semantic graph/impact information into existing stable MCP operations without breaking schemas or unnecessarily inflating default payloads. Keep `analyze_api_change` experimental. Preserve freshness, integrity, deterministic ordering, UTF-8 budgets, omissions, redaction, and project boundaries. Add real built-stdio MCP integration tests.

## PHASE I — Multi-framework evaluation

Evaluate 7 deterministic repository-owned fixtures (React+OpenAPI, React+NestJS, React+NestJS+TanStack Query, multi-module backend monorepo, ASP.NET Core supported subset/fixture, unsupported dynamic routing, larger synthetic cross-layer app). Measure route extraction, contract matching, DTO relationships, cross-layer precision/recall, cache relationships, false positives, unresolved patterns, runtime, graph size, and serialized context size. Prepare a future read-only snapshot evaluation plan for Synprivy and Synprivx without accessing live repos.

## PHASE J — Package and documentation integration

Update `scripts/pack-preview.mjs` and docs (`README.md`, `docs/developer-preview-guide.md`, `schemas/fssync.config.schema.json`, `docs/architecture.md`, supported-framework matrix, diagnostics, limitations, example projects). Verify clean tarball installation for both React+OpenAPI and new framework-aware workflows. Do not publish to npm.

## PHASE K — Final validation

Run `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test:release`, all Python suites, framework adapter/graph/contract tests, real MCP stdio tests, and clean local package installation.

## 3. Global constraints

No embeddings, no vector DB, no SaaS/cloud/payments/accounts, no live coding-agent benchmark sessions, no paid external API calls, no production promotion of experimental retrieval, no live Synprivy/Synprivx/DevBridge modifications, no global Cursor/Codex edits, no credential access, no commits/pushes/npm publishes. Preserve all historical artifacts and unrelated working-tree changes.

## 4. Persistent checkpoints & 5. Final report

- Checkpoint: `docs/roadmap/f8-framework-intelligence-progress.md`
- Final 20-section report: `docs/iterations/f8-framework-intelligence-campaign-report.md`
