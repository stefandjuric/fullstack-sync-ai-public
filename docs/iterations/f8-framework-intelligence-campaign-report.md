# FullStack Sync AI — F8.1–F8.5 Framework Intelligence Campaign Report

- **Campaign ID:** `f8-framework-intelligence-20261129`
- **Date:** 2026-11-29
- **Repository:** `/home/devuser/Desktop/fullstack-sync-ai` (branch `feature/context-budget-optimization`, `HEAD 7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d`)
- **Specification:** `docs/roadmap/f8-framework-intelligence-campaign.md`
- **Checkpoint:** `docs/roadmap/f8-framework-intelligence-progress.md`
- **Outcome:** All authorized phases (`A–K`) completed and verified locally; zero external dependencies added; zero commits/pushes/npm publishes; all changes left uncommitted for architect review.

---

## 1. Executive Summary

This campaign expanded FullStack Sync AI from a React + OpenAPI static scanner into a **deterministic, cross-layer full-stack framework analyzer** while preserving graph schema `1.1.0`, stable 7-tool MCP defaults, zero-execution safety, and zero new npm dependencies.

### Implemented & Locally Verified
- Minimal analyzer-adapter boundary (`packages/core/src/frameworks/adapter.ts`) reusing the single `@fssync/graph` engine (`1.1.0`) with explicit edge provenance (`observed`, `inferred`, `ambiguous`, `unresolved`).
- Deterministic static TypeScript **NestJS backend analyzer** (`packages/react-analyzer/src/nestjs.ts`) and **NestJS-to-OpenAPI contract validator** (`packages/core/src/frameworks/nestjs-contract.ts`) reusing `@fssync/openapi`.
- Formal **ASP.NET Core feasibility ADR** (`docs/architecture/aspnet-core-analysis-adr.md`) plus a narrowly scoped, comment-safe **static C# subset adapter** (`packages/core/src/frameworks/aspnet-adapter.ts`) with zero `.NET SDK` runtime dependency and explicit `inferred`/`medium` provenance.
- **Cross-layer dependency intelligence** (`packages/core/src/frameworks/cross-layer-graph.ts`) unifying backend DTOs, services, controllers, endpoints, canonical `API_OPERATION` nodes (zero duplicates), frontend `API_CALL`s, hooks, TanStack Query cache keys, and React components.
- **TanStack Query intelligence** (`packages/react-analyzer/src/tanstack-query.ts`) covering `useQuery`/`useMutation`, query-key factories, hierarchical prefix invalidation, `setQueryData`/`getQueryData`, and low-false-positive missing-invalidation warnings.
- Framework-aware discovery, `doctor`, `explain`, JSON Schema (`backend.root`, `backend.framework`, `backend.tsconfig`), MCP graph/impact integration + backend cache invalidation, and clean standalone preview tarball packaging verified across both React+OpenAPI and React+NestJS+TanStack Query workflows.

### Explicitly Deferred / Future Proposals
- Optional out-of-process Roslyn C# semantic bridge for inherited/generic/partial ASP.NET Core controllers.
- Read-only snapshot evaluation on authorized Synprivy and Synprivx snapshots (plan documented in Section 20; live repos were not touched).
- Any promotion of experimental adaptive retrieval or `analyze_api_change`.

---

## 2. Existing Architecture Audit (Phase A / F8.1)

Direct inspection of `packages/graph`, `packages/openapi`, `packages/react-analyzer`, `packages/core`, and `apps/mcp-server` established:

| Framework / Capability | Pre-F8 State | Evidence in Codebase |
| --- | --- | --- |
| React + TypeScript | **Confirmed** | `analyzeFrontend` (`fetch`, `axios`, `axios.create`, pass-through wrappers) + `analyzeStructure` (components, hooks, JSX `RENDERS`, Zustand `create(...)`) |
| OpenAPI 3.x JSON | **Confirmed** | `@fssync/openapi` local `#/` ref resolution & cycle-safe `ApiContract` |
| `@fssync/graph` (`1.1.0`) | **Confirmed (reusable)** | Already defines `DTO`, `API_OPERATION`, `FUNCTION`, `REACT_HOOK`, `REACT_COMPONENT`, `MODULE`, plus `USES_DTO`, `DEPENDS_ON`, `CALLS`, `REFERENCES`, `CONSUMES_API`, `ENCLOSED_BY` |
| TanStack Query | **Partial** | Only diagnostic classification (`useQuery.refetch`, `useMutation.mutate/reset`) in `structure.ts` and chunk markers in `chunks.ts`; zero key/invalidation extraction |
| ASP.NET Core | **Partial (markers only)** | `.csproj`/`.sln` informational markers in `discovery.ts` only; local `.NET SDK 8.0.407` present on dev machine but must never become a mandatory runtime dependency |
| NestJS | **Unsupported** | Zero detection, AST extraction, contract comparison, or graph links |
| React Native / Vue / Angular / Svelte | **Unsupported** | Vue/Angular/Svelte flagged in `discovery.ts`; React Native lacked explicit signal |

---

## 3. Analyzer Adapter Architecture (F8.1)

Designed a minimal, non-speculative adapter boundary in `packages/core/src/frameworks/adapter.ts` without introducing a parallel graph engine or heavyweight plugin loader:

- **Shared graph reuse:** Keeps `GRAPH_SCHEMA_VERSION = '1.1.0'` and existing `NODE_TYPES`/`EDGE_TYPES` 100% intact. Framework roles (`layer`, `framework`, `role`, `dtoRole`, `guards`, `canonicalKey`) live in deterministic sorted `GraphNode.metadata`.
- **Canonical operation identity:** Backend endpoints and frontend `API_CALL`s both attach to the exact same `operation:METHOD /path` `API_OPERATION` node (zero duplicate operation nodes).
- **Explicit provenance:** `provenanceEvidence(...)` embeds `provenance:observed | inferred | ambiguous | unresolved` on every framework/cross-layer edge alongside `confidence: 'high' | 'medium' | 'low'`.
- **Semantic traversal extension:** Added `USES_DTO` and `DEPENDS_ON` to `SEMANTIC_EDGE_TYPES` in `packages/core/src/impact.ts` (keeping `IMPORTS` strictly excluded from `relation: 'semantic'`), allowing `analyzeChangeImpact(..., { relation: 'semantic' })` to walk seamlessly across backend DTO -> endpoint -> `API_OPERATION` -> frontend caller -> hook/cache -> React component.

---

## 4. NestJS Analysis Implementation (Phase B / F8.2)

Implemented `analyzeNestJsBackend` in `packages/react-analyzer/src/nestjs.ts` using the exact same `noEmit: true`, `incremental: false`, plugin-stripped `ts-morph` sandbox (`openFrontendProject`) — zero execution, zero NestJS startup, zero database access:

- **Routes & Prefixes:** `@Controller('prefix' | ['a','b'] | { path })`, `@Get/@Post/@Put/@Patch/@Delete/@Head/@Options`, static `app.setGlobalPrefix('api')` (tagged `provenance: 'inferred'`), canonicalizing `:id` -> `{id}`.
- **Parameters & DTOs:** `@Param`, `@Body()` request DTOs, `@Query()` query DTOs, explicit TypeScript return types, and `@ApiOkResponse`/`@ApiCreatedResponse`/`@ApiResponse({ type })` (explicitly tagging `declaredBy: 'swagger-decorator' | 'type-annotation' | 'inferred'`).
- **Validation & Swagger metadata:** `class-validator` decorators (`@IsString`, `@IsNumber`, `@IsBoolean`, `@IsOptional`, `@IsEnum`, `@IsArray`, `@ValidateNested`, etc.), `@ApiTags`, `@ApiOperation({ summary })`, `@ApiProperty`, `@ApiPropertyOptional`.
- **DI, Services, Modules, Guards:** Constructor DI (`private readonly svc: OrdersService`), `@Inject(TOKEN)`, controller-to-service `this.<svc>.<method>(...)` calls, `@Module({ imports, controllers, providers, exports })`, `@UseGuards(...)`, `@Roles(...)`, `@Public()`.
- **Explicit unresolved diagnostics:** Dynamic `@Controller(...)`/`@Get(...)` expressions (`NEST_DYNAMIC_ROUTE_DECORATOR`), `@All()` (`NEST_UNSUPPORTED_ALL_DECORATOR`), untyped/`any` `@Body()` (`NEST_UNTYPED_DTO_PARAMETER`), dynamic `@Inject(...)` (`NEST_DYNAMIC_INJECT_TOKEN`), and `useFactory` providers (`NEST_DYNAMIC_FACTORY_PROVIDER`).
- **Regression tests:** `packages/react-analyzer/src/nestjs.test.ts` (`2/2` passed covering multi-module positive cases and all negative/dynamic cases).

---

## 5. NestJS Contract Matching (Phase C / F8.2b)

Implemented `validateNestJsAgainstContract` in `packages/core/src/frameworks/nestjs-contract.ts` directly reusing `@fssync/openapi` `ApiContract` and `pathsMatch` (no second OpenAPI parser):

- **Confirmed findings (`error`):** `BACKEND_HTTP_METHOD_MISMATCH`, `BACKEND_PATH_MISMATCH` (near-match prefix/segment discrepancy), `BACKEND_REQUEST_DTO_MISMATCH` (missing required field, type mismatch, extra field under `additionalProperties: false`), `BACKEND_RESPONSE_DTO_MISMATCH`.
- **Potentially relevant warnings (`warning`):** `BACKEND_ROUTE_MISSING_IN_OPENAPI`, `OPENAPI_OPERATION_UNMATCHED_IN_BACKEND` (confidence lowered to `low`/`ambiguous` whenever unresolved backend routes exist), and `BACKEND_UNRESOLVED_METADATA` (dynamic routes or untyped `@Body()`).
- Preserves exact `file:line:column`, expected/observed values, provenance, and evidence strings (`packages/core/src/frameworks/frameworks.test.ts`).

---

## 6. ASP.NET Core Implementation & Feasibility Decision (Phase D / F8.3)

Documented formal ADR in `docs/architecture/aspnet-core-analysis-adr.md` and implemented a narrowly scoped, verified static C# subset in `packages/core/src/frameworks/aspnet-adapter.ts`:

- **Why not regex-only claiming full support:** C# partial classes, inherited/generic base controllers, custom route attributes, extension-method endpoint mappers, and assembly-scanned DI cannot be semantically resolved without Roslyn.
- **Why `.NET` is NOT a mandatory dependency:** React and NestJS users must pay zero `.NET SDK` requirement. Full semantic C# analysis is architecturally scoped as a future optional out-of-process Roslyn bridge.
- **What IS implemented and verified in F8.3 (zero `.NET` required):**
  - Finite-state comment stripper (`stripCSharpCommentsPreservingLines`) preserving line numbers and string/verbatim string literals.
  - String-safe attribute matching (correctly handling `[Route("api/[controller]")]` and `{id:guid}` -> `{id}`).
  - Direct controller `[Route("...")]` + `[HttpGet/Post/Put/Patch/Delete("...")]`, `[Authorize]`/`[AllowAnonymous]`, direct constructor service interfaces, `[FromBody]` & `ActionResult<T>` type names.
  - Minimal API literal `app.MapGroup("...")` + `MapGet/Post/Put/Patch/Delete` + `.RequireAuthorization()`.
  - `builder.Services.AddScoped/Transient/Singleton<I, T>()` DI registrations.
  - Every ASP.NET Core edge is explicitly tagged `provenance: 'inferred'` and `confidence: 'medium'`; partial classes, generic controllers, and dynamic templates emit explicit `ASPNET_UNSUPPORTED_CLASS_SHAPE` / `ASPNET_DYNAMIC_*` diagnostics.
- Live Synprivx was not modified.

---

## 7. Cross-Layer Dependency Intelligence (Phase E / F8.4)

Implemented in `packages/core/src/frameworks/cross-layer-graph.ts` and integrated into `packages/core/src/project-graph.ts`:

- **End-to-end acyclic impact chain:**
  `DTO` (`USES_DTO`) -> `Backend Endpoint` (`DEPENDS_ON`) -> canonical `API_OPERATION` (`CONSUMES_API`) -> `API_CALL` (`CALLS`) -> `Frontend Function/Hook` (`USES_HOOK`/`REFERENCES`/`DEPENDS_ON`) -> `React Component` / `TanStack CacheKey`.
  And `Backend Service` (`CALLS`/`DEPENDS_ON`) -> `Backend Endpoint` -> `API_OPERATION` -> Frontend callers & components.
- **Verified cross-layer change scenarios (`frameworks.test.ts` + Phase I evaluation):**
  - Backend DTO change (`CreateOrderDto`) impacts `OrdersController.create`, `POST /api/orders`, `createOrder`, `useCreateOrder`, and `OrdersPage`.
  - Backend service change (`OrdersService` / `BillingService` / `ProductService`) reaches frontend UI components (`OrdersPage` / `BillingPage` / `ProductsPage`).
  - Endpoint path/method changes surface via `validateNestJsAgainstContract` and canonical `API_OPERATION` links.
  - Zero duplicate `API_OPERATION` nodes verified (`snap.nodes.filter(n => n.id === 'operation:POST /api/orders').length === 1`).
- Static reachability disclaimer preserved: reachability is not claimed to be complete runtime impact analysis.

---

## 8. TanStack Query Intelligence (Phase F / F8.5)

Implemented `analyzeTanStackQuery` and `matchQueryKeyPrefix` in `packages/react-analyzer/src/tanstack-query.ts` plus graph wiring in `addTanStackQueryToGraph`:

- **Supported patterns:** `useQuery`, `useSuspenseQuery`, `useInfiniteQuery`, `useMutation`, `queryKey`, `queryFn`, `mutationFn`, `invalidateQueries`, `setQueryData`, `setQueriesData`, `getQueryData`, `refetchQueries`, `removeQueries`, object/function query-key factories (including `[...orderKeys.all, 'detail', id]` spreads), and hierarchical prefix matching.
- **Low-false-positive missing-invalidation heuristic:** Emits `TANSTACK_MISSING_INVALIDATION_CANDIDATE` strictly as a **`warning`** (never error) ONLY when a mutation performs a static write (`POST`/`PUT`/`PATCH`/`DELETE`) on a resource read by a `useQuery`, has NO `invalidateQueries`/`setQueryData`/`setQueriesData`/`refetchQueries`/`removeQueries`, and has NO opaque `onSuccess`/`onSettled` callback.
- **All 8 fixture cases verified (`packages/react-analyzer/src/tanstack-query.test.ts`):** correct prefix invalidation, missing invalidation warning, direct `setQueryData` (0 warnings), dynamic query key (`TANSTACK_DYNAMIC_QUERY_KEY` + `TANSTACK_AMBIGUOUS_INVALIDATION`), query-key factories, multiple dependent queries matched by prefix, unrelated cache keys untouched, and opaque `onSuccess` helper (0 false-positive warnings).

---

## 9. Framework-Aware Diagnostics (Phase G)

- **Discovery (`packages/core/src/discovery.ts`):** Detects NestJS backend packages (`@nestjs/common`/`@nestjs/core`) as `backendCandidates` (preventing NestJS `apps/api` from being misclassified as an ambiguous second TypeScript frontend!), detects ASP.NET Core `.csproj` markers, detects `@tanstack/react-query` frontend usage, flags `react-native`/`expo` as unsupported, and populates optional `backend.root`/`backend.framework` in `suggestedConfig` for clean React + NestJS monorepos.
- **Doctor (`packages/core/src/doctor.ts`):** Adds `detected-frameworks` and optional `backend-adapter` checks plus `DoctorReport.frameworks` (`detectedFrontend`, `detectedBackend`, `availableAdapters`, `configuredBackendAdapter`, `unsupportedSignals`) without requiring `.NET` for React/NestJS projects.
- **Schema & Explain (`schemas/fssync.config.schema.json`, `apps/cli/src/explain.ts`):** Added backward-compatible optional `backend.root`, `backend.framework`, `backend.tsconfig`, `backend.include`, `backend.exclude` fields; updated `explain supported`.

---

## 10. MCP Integration (Phase H)

- **Default production surface preserved:** Exactly **7 stable tools** (`scan_project`, `get_findings`, `get_contract_operation`, `get_dependency_graph`, `get_change_impact`, `get_task_context`, `get_scan_summary`); `analyze_api_change` remains opt-in experimental.
- **Zero payload bloat on existing projects:** `GraphPage.frameworkCoverage` is emitted ONLY when TanStack Query or a configured backend adapter is active.
- **Backend cache & freshness integration:** `projectGraphFingerprint` and `snapshot.fileHashes` now include scanned NestJS and ASP.NET Core backend files, so editing a backend DTO/controller invalidates the MCP graph cache automatically.
- **Real built stdio test (`apps/mcp-server/src/framework-integration.test.ts`):** Verified 7-tool discovery, cross-layer `get_dependency_graph`, cross-layer `get_change_impact` (`CreateItemDto -> ItemsPage`), cache hit (`cached: true`), and backend-edit cache invalidation (`cached: false`).

---

## 11. Synthetic Evaluation Results (Phase I)

Evaluated across **7 deterministic synthetic fixtures** (explicitly labeled synthetic; does not prove enterprise readiness; live Synprivy and Synprivx were not accessed):

| # | Fixture | Expected / Extracted Routes | Contract Matches | DTO Links | Cross-Layer Reachable | Cache Links | False Positives | Unresolved Patterns | Runtime | Graph (Nodes / Edges) | MCP Prod / Adaptive Bytes |
| --- | --- | --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `1-react-openapi` | `1 / 1` | `1` | `0` | `true` | `0` | `0` | `0` | `845 ms` | `5 / 3` | `1,383 B` / `2,393 B` |
| 2 | `2-react-nestjs` | `2 / 2` | `2` | `2` | `true` | `0` | `0` | `0` | `455 ms` | `11 / 12` | `1,975 B` / `2,782 B` |
| 3 | `3-react-nestjs-tanstack` | `2 / 2` | `2` | `2` | `true` | `1` | `0` | `0` | `447 ms` | `20 / 24` | `2,077 B` / `3,940 B` |
| 4 | `4-monorepo-multi-module-nest` | `6 / 6` | `6` | `0` | `true` | `0` | `0` | `0` | `408 ms` | `33 / 36` | `1,840 B` / `3,644 B` |
| 5 | `5-aspnet-core-subset` | `2 / 2` | `2` | `1` | `true` | `0` | `0` | `0` | `415 ms` | `10 / 7` | `1,915 B` / `2,662 B` |
| 6 | `6-unsupported-dynamic` | `1 / 1` | `1` | `0` | `true` | `0` | `0` | `4` | `703 ms` | `11 / 8` | `2,256 B` / `2,851 B` |
| 7 | `7-synthetic-cross-layer-scale` (**128 files, synthetic**) | `32 / 32` | `32` | `80` | `true` | `16` | `0` | `0` | `988 ms` | `400 / 576` | `2,376 B` / `8,481 B` |

---

## 12. Graph Correctness Measurements

- **Route extraction precision & recall (fixtures 1–7):** `46/46` expected static routes extracted (`100.0%` precision, `100.0%` recall on synthetic ground truth); `0` fabricated routes on dynamic decorators (`fixture 6`).
- **Contract-operation matching:** `46/46` (`100.0%`) static operations matched to canonical `operation:METHOD /path` nodes with zero duplicate `API_OPERATION` nodes.
- **Cross-layer impact reachability:** `7/7` fixtures reached expected downstream frontend pages from backend DTOs (`CreateTaskDto`, `CreateOrderDto`, `CreateDomain7Dto`) or services (`BillingService`, `ProductService`).
- **TanStack Query cache precision & recall:** `17/17` expected prefix invalidation links recovered across fixtures 3 & 7, plus `2/2` prefix matches and `0` cross-resource leaks in `tanstack-query.test.ts`.
- **Serialized context budgets:** All 7 fixtures stayed strictly below the `16,000 B` ceiling (`1,383–2,376 B` production; `2,393–8,481 B` adaptive graph-first).

---

## 13. False-Positive Assessment

- **Zero false-positive errors (`0`)** across all 7 synthetic fixtures, `fixtures/valid-project`, `examples/minimal-react-openapi`, and `examples/react-nestjs-tanstack`.
- Dynamic patterns (`fixture 6`: dynamic `fetch`, NestJS `@Get(getPath())`, `@All()`, TanStack `[k]`) produced `4` explicit warnings/unresolved diagnostics and `0` false-positive errors.
- TanStack Query direct cache updates (`setQueryData`) and opaque `onSuccess` helpers produced `0` false-positive missing-invalidation warnings.
- Commented-out ASP.NET Core attributes (`/* [HttpDelete("fake")] */`, `// AddScoped<IFake, Fake>()`) produced `0` false-positive routes or DI edges.

---

## 14. Supported Framework Matrix

| Framework | Layer | Support Level | Runtime Prerequisites |
| --- | --- | --- | --- |
| React + TypeScript (`.ts`/`.tsx`) | Frontend | **Supported** | Node.js `>=22` |
| TanStack Query (`@tanstack/react-query`) | Frontend Cache | **Supported** | Node.js `>=22` |
| OpenAPI 3.x JSON (local `#/` refs) | Contract | **Supported** | Node.js `>=22` |
| NestJS (TypeScript AST) | Backend | **Supported** | Node.js `>=22` |
| ASP.NET Core (`.cs` static subset) | Backend | **Partial (verified subset)** | Node.js `>=22` (no `.NET` required) |
| React Native / Vue / Angular / Svelte | Frontend | **Unsupported** | Explicitly flagged |
| OpenAPI YAML / Swagger 2.0 / Remote `$ref` | Contract | **Unsupported** | Explicitly rejected |

---

## 15. Unsupported Patterns

Explicitly reported rather than guessed:
- Dynamic runtime URL expressions, non-fetch/non-axios HTTP clients (`ky`, `got`, GraphQL), `.js`/`.jsx`.
- NestJS dynamic decorator expressions (`@Controller(expr)`, `@Get(expr)`), `@All()`, dynamic `useFactory` DI graphs, untyped/`any` `@Body()` parameters, runtime custom decorators/interceptors.
- ASP.NET Core inherited/generic/partial controllers, custom route attributes, extension-method endpoint registrars, assembly-scanned DI, full C# DTO property/DataAnnotation type resolution (deferred to optional future Roslyn bridge).
- TanStack Query dynamic runtime root keys (`[dynamicVar]`) and opaque cross-file cache wrapper helpers.

---

## 16. Packaging Results (Phase J)

Rebuilt and audited standalone preview tarball via `scripts/pack-preview.mjs`:
- **Artifact:** `fullstack-sync-ai-0.1.0-preview.1.tgz` (`"private": true`, never published to npm).
- **Size & Contents:** `300,646` B gzipped (`1,339,081` B unpacked), `173` files, `0` forbidden matches, `4` runtime dependencies (`@modelcontextprotocol/server`, `ts-morph`, `typescript`, `zod`).
- **Clean detached installations verified:**
  1. `examples/minimal-react-openapi`: `doctorOk: true`, `scanErrors: 0`, `matchedCalls: 2`.
  2. `examples/react-nestjs-tanstack`: `init` (`confirmed`, `detectedFrontend: ["react", "tanstack-query", "typescript"]`, `detectedBackend: ["nestjs"]`), `doctor` (`ok: true`, `configuredBackendAdapter: "nestjs"`), `scan` (`0` errors), CLI `impact` (`CreateOrderDto -> OrdersPage`: `true`), and installed `fullstack-sync-ai mcp` stdio (`7` tools, `backendFramework: "nestjs"`, `tanstackDetected: true`, `get_change_impact` reaches `OrdersPage`: `true`).

---

## 17. Final Test Results (Phase K)

All checks executed cleanly after final edits (single bounded runs; no isolated reruns):

| Check | Command | Exact Result | Duration | Exit Code |
| --- | --- | --- | --- | ---: |
| Build | `pnpm build` | `10/10` packages compiled | ~12s | `0` |
| Lint | `pnpm lint` | `0` errors, `0` warnings | ~3s | `0` |
| Typecheck | `pnpm typecheck` | `10/10` packages passed | ~9s | `0` |
| Full bounded TS suite | `pnpm test:release` (`vitest run --maxWorkers=2`) | **`48/48` files passed, `386/386` tests passed, `0` failed, `0` skipped** | `127.72s` | `0` |
| Python telemetry suite | `python3 -m unittest discover -s tools/agent-telemetry -p 'test_*.py' -v` | **`10/10` passed, `0` failed, `0` skipped** | `2.634s` | `0` |
| Python pilot/policy suite | `python3 -m unittest discover -s tools/agent-telemetry/f6_6c_pilot -p 'test_*.py' -v` | **`20/20` passed, `0` failed, `0` skipped** | `1.046s` | `0` |
| Clean tarball packaging & dual detached E2E | `pack-preview.mjs` + React/OpenAPI + React/NestJS/TanStack + MCP stdio | **All checks passed (`0` forbidden matches)** | `12.33s` | `0` |

---

## 18. Exact Changed-File Inventory

Files modified or added **specifically by this F8.1–F8.5 Framework Intelligence Campaign**:

### Modified Files (12)
1. `packages/react-analyzer/src/index.ts` — exported NestJS and TanStack Query analyzers & types.
2. `packages/core/src/config.ts` — added optional backward-compatible `backend.root`, `backend.framework`, `backend.tsconfig`, `backend.include`, `backend.exclude`.
3. `packages/core/src/impact.ts` — included `USES_DTO` and `DEPENDS_ON` in `SEMANTIC_EDGE_TYPES` (preserving `IMPORTS` exclusion).
4. `packages/core/src/project-graph.ts` — integrated TanStack Query, NestJS, and ASP.NET Core subset graph enrichment, backend fingerprinting, backend file hashes, and optional `frameworkCoverage`.
5. `packages/core/src/discovery.ts` — added NestJS/ASP.NET Core backend candidate detection, TanStack Query detection, and React Native unsupported detection.
6. `packages/core/src/doctor.ts` — added `detected-frameworks` and `backend-adapter` checks and `DoctorReport.frameworks`.
7. `packages/core/src/index.ts` — exported all F8 framework adapter, NestJS, ASP.NET Core, and TanStack Query APIs.
8. `apps/cli/src/explain.ts` — updated `supported` topic explanation.
9. `apps/mcp-server/src/graph-page.ts` — added optional `frameworkCoverage` field (omitted when no framework extensions are active).
10. `schemas/fssync.config.schema.json` — added optional `backend.root`, `backend.framework`, `backend.tsconfig`, `backend.include`, `backend.exclude`.
11. `tests/no-execute.test.ts` — verified `analyzeNestJsBackend`, `analyzeTanStackQuery`, and `analyzeAspNetCoreSubset` never execute scanned code.
12. `README.md`, `docs/developer-preview-guide.md`, `docs/architecture.md` — updated supported-framework matrix, architecture, diagnostics, changelog, and examples.

### Newly Added Files (23)
1. `docs/roadmap/f8-framework-intelligence-campaign.md`
2. `docs/roadmap/f8-framework-intelligence-progress.md`
3. `docs/iterations/f8-framework-intelligence-campaign-report.md`
4. `docs/architecture/aspnet-core-analysis-adr.md`
5. `packages/react-analyzer/src/nestjs.ts`
6. `packages/react-analyzer/src/nestjs.test.ts`
7. `packages/react-analyzer/src/tanstack-query.ts`
8. `packages/react-analyzer/src/tanstack-query.test.ts`
9. `packages/core/src/frameworks/adapter.ts`
10. `packages/core/src/frameworks/nestjs-contract.ts`
11. `packages/core/src/frameworks/aspnet-adapter.ts`
12. `packages/core/src/frameworks/cross-layer-graph.ts`
13. `packages/core/src/frameworks/index.ts`
14. `packages/core/src/frameworks/frameworks.test.ts`
15. `apps/mcp-server/src/framework-integration.test.ts`
16. `examples/react-nestjs-tanstack/README.md`
17. `examples/react-nestjs-tanstack/pnpm-workspace.yaml`
18. `examples/react-nestjs-tanstack/fssync.config.json`
19. `examples/react-nestjs-tanstack/openapi.json`
20. `examples/react-nestjs-tanstack/apps/api/package.json`
21. `examples/react-nestjs-tanstack/apps/api/tsconfig.json`
22. `examples/react-nestjs-tanstack/apps/api/src/{orders.dto.ts,orders.service.ts,orders.controller.ts}`
23. `examples/react-nestjs-tanstack/apps/web/{package.json,tsconfig.json,src/OrdersPage.tsx}`

---

## 19. Remaining Technical Limitations

1. **ASP.NET Core semantic depth:** The F8.3 subset intentionally avoids `.NET` runtime coupling, so inherited/generic/partial C# controllers, extension-method Minimal API registrars, and C# DTO property schemas require a future optional Roslyn bridge.
2. **NestJS CLI `scan` integration:** `validateNestJsAgainstContract` is implemented, exported, and verified via unit/evaluation tests; surfacing backend contract findings directly inside `ScanReport` (`1.1.0` schema) without breaking existing `REPORT_SCHEMA_VERSION = '1.1.0'` consumers should be decided explicitly (e.g., additive optional `backendFindings` block or schema `1.2.0`).
3. **TanStack Query custom hooks & cross-file key factories:** Query-key factories in separate files work when imported with matching variable names; deeply nested or destructured custom query-client wrappers remain conservatively marked opaque to avoid false positives.
4. **No live real-world multi-repo validation yet:** All F8 measurements above are on deterministic synthetic fixtures and must not be interpreted as proof of enterprise readiness.

---

## 20. Recommended Real-Project Evaluation Plan (Synprivx & Synprivy — Read-Only Snapshots)

Neither live Synprivx nor live Synprivy was accessed or modified during F8. In a dedicated follow-up evaluation session, run strictly against **isolated, immutable, read-only git archive snapshots** in `/tmp`:

### A. Synprivx Read-Only Snapshot Evaluation (React + TanStack Query + ASP.NET Core)
1. Export a clean read-only snapshot of Synprivx at a pinned commit SHA (never touching live workspace or `.env` files).
2. Run `fullstack-sync-ai init --dry-run --json` and `doctor --format json` to verify React + TanStack Query + ASP.NET Core detection and zero `.NET` execution.
3. Measure TanStack Query extraction coverage: total `useQuery`/`useMutation` hooks, resolved vs dynamic query keys, prefix invalidation edges, `setQueryData` updates, and manually audit every `TANSTACK_MISSING_INVALIDATION_CANDIDATE` warning for precision (target: `<10%` false-positive rate before considering any stricter severity).
4. Enable `backend.root` with `framework: "aspnet-core"` on the snapshot to measure what percentage of real Synprivx controllers/Minimal APIs are captured by the F8.3 static subset vs flagged `ASPNET_UNSUPPORTED_*` — use that empirical coverage ratio to make an evidence-based Go/No-Go decision on building the optional Roslyn bridge.

### B. Synprivy Read-Only Snapshot Evaluation (Authorized Snapshot Only)
1. Confirm framework stack on a clean read-only snapshot (without touching live Synprivy or credentials).
2. Measure `discoverProject` classification accuracy, `doctor` diagnostics, NestJS (if present) route/DTO/service/guard extraction recall against exported OpenAPI 3.x JSON, cross-layer DTO-to-UI impact precision, runtime latency, and serialized MCP context budgets (`<= 16 KB`).
3. Record every real-world unsupported pattern encountered as concrete backlog items for F8.6 / F9 rather than silently guessing.
