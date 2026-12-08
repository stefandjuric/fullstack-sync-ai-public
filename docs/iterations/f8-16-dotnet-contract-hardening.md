# F8.16 — ASP.NET Core Endpoint and DTO Accuracy Hardening

- **Date:** 2026-12-04
- **Snapshot:** `.local/example-fixture-snapshot` at `2e4516c153ba0db90d12053589e4719d07e0e156`
- **Evaluation:** `docs/iterations/f8-16-dotnet-contract-evaluation.json`
- **Status:** Stopped for architect review. No commit, push, or live Synprivx change.

## 1. What the reported counts were

F8.15 reported 69 detected endpoints, 33 OpenAPI operations, 32 matched operations, and 16/16 manually selected workflow endpoints. Those counts reproduce on the isolated snapshot. OpenAPI is not the ground truth for every application route. Endpoint extraction and OpenAPI alignment are scored separately.

The frozen source set is the 69 literal `MapGet` / `MapPost` / `MapPut` / `MapPatch` / `MapDelete` calls under `apps/api`. The manual workflow list in `docs/iterations/example-fixture-ground-truth.json` stays the 16-endpoint recall sample.

## 2. Unmatched detected endpoints (pre-fix)

Of the 37 detected endpoints that did not string-match an OpenAPI operation:

| Class | Count |
| --- | --- |
| Valid application endpoints missing from OpenAPI | 36 |
| Infrastructure or framework endpoints | 0 |
| Duplicate detections | 0 |
| Incorrect route composition | 1 |
| False positives | 0 |
| Unresolved | 0 |

The incorrect path was `GET /api/admin/users/`. `AuthorEndpoints` maps `users.MapGet("/")` on the group `/admin/users`, which itself hangs off `/api`. The application route and the OpenAPI operation `ListUsers` are `GET /api/admin/users`. The analyzer kept the empty template as a trailing slash.

The other 36 are real host routes: collections, learning, media, card bookmarks, auth recovery, SEO (`/robots.txt`, `/sitemap.xml`, `/og/...`), and admin import. They are absent from `openapi.json`. They are alignment gaps, not extraction false positives. None are MapOpenAPI, Swagger, or health-check framework endpoints. `GET /api/health` is an application route and is already in the OpenAPI document.

No second detection shared a method and canonical path. The source file contains 69 literal map calls and the analyzer reported 69 endpoints.

## 3. Missing OpenAPI operation

`GET /api/admin/users` (`ListUsers`) was the one OpenAPI operation without a canonical match. After empty templates are collapsed, recall against the exported document is 33/33.

## 4. Post-fix metrics

Exact method and canonical path. A trailing slash is not ignored.

| Metric | True positives | False positives | False negatives | Ratio |
| --- | --- | --- | --- | --- |
| Endpoint extraction vs 69 source routes | 69 | 0 | 0 | precision 69/69, recall 69/69 |
| OpenAPI contract alignment | 33 | 36 | 0 | precision 33/69, recall 33/33 |
| Manual workflow sample | 16 | n/a | 0 | recall 16/16 |
| DTO field relationships on matched operations | 495 | 0 | 0 | precision 495/495, recall 495/495 |

DTO relationships also leave **109 unresolved** rows. Those rows are outside the precision and recall denominators. Zero confirmed field-mismatch findings remain. The unresolved rows are C# properties that have no schema property while `additionalProperties` is not `false`, or nested shapes the comparer will not guess.

Pre-fix OpenAPI alignment was 32/69 and 32/33. The extraction set was already 68 correct paths plus one mis-composed path.

## 5. Analyzer fixes

Confirmed defects, each covered by `tools/csharp-analyzer/tests/Fssync.CSharpAnalyzer.Tests/Fixtures/ContractAccuracy.cs.txt` or the existing sample fixture:

- `MapGet("/")` and `MapGet("")` compose to the group path. `GET /api/admin/users/` becomes `GET /api/admin/users`.
- Minimal API handlers record a request DTO from a method group, a lambda, or `WithValidation<T>()`. A method group whose delegate conversion fails because another parameter type is missing still yields its body DTO.
- `Produces<T>()` records the success contract. `Produces<IReadOnlyList<T>>()` is an array of `T`, not `IResult`.
- DTO lookup uses the full type name, so `Synprivx.Api.Tests.CardBookmarkTests.FeedPage` does not replace `Synprivx.Api.Features.FeedPage`.
- Positional record parameters without a default are required, including `string?`. Parameters with a default are optional. `[Required]`, `required`, and `[JsonRequired]` stay required. The old rule that skipped non-nullable `string` is gone.
- `[JsonPropertyName]` wins. Otherwise the JSON name is camelCase, which is the ASP.NET Core default. A non-camel `[JsonObject]` naming policy stays unresolved.
- `Guid` and date/time types map to JSON strings. `IReadOnlyList<T>`, `List<T>`, and arrays map to JSON arrays even when interface metadata is thin. Inherited record properties are kept.
- Simple FluentValidation chains (`NotEmpty`, `EmailAddress`, `MinimumLength`, `MaximumLength`) are stored on the target property with their numeric arguments.

Contract comparison lives in `packages/core/src/frameworks/aspnet-contract.ts` and reuses `@fssync/openapi`. Confirmed mismatches become `BACKEND_REQUEST_DTO_MISMATCH` or `BACKEND_RESPONSE_DTO_MISMATCH` on the ASP.NET graph. Routes that exist only in source are not reported as defects. Unresolved serializer and schema cases stay `BACKEND_UNRESOLVED_METADATA` and are omitted from the graph diagnostic list so an incomplete export is not treated as a confirmed break.

OpenAPI parsing now treats two patterns as confirmed rather than unknown:

- `type: ["integer", "string"]` is compatible with a C# number when `integer` is one of the listed kinds.
- `oneOf: [{ type: "null" }, { $ref }]` is the referenced schema, nullable. A `oneOf` with several non-null members stays unknown.

Enum fields are a mismatch only when string enum serialization is declared (`JsonStringEnumConverter`) and the names differ, or when the names already agree. Otherwise enum JSON form stays unresolved.

## 6. Focused checks

- `dotnet test tools/csharp-analyzer/Fssync.CSharpAnalyzer.sln -c Release`: 5/5 passed.
- Vitest: `packages/openapi/src/parse.test.ts`, `packages/core/src/frameworks/frameworks.test.ts`, `packages/core/src/frameworks/roslyn-bridge.test.ts`.
- `pnpm typecheck`, `pnpm lint`, and `pnpm build` passed.

Not run: the full `pnpm test` suite, `tests/no-execute.test.ts`, a static-subset versus Roslyn table, and the retrieval budget matrix. Those remain outside this iteration.

## 7. Left for the architect

The 36 host routes still missing from the exported OpenAPI document are product coverage, not analyzer defects. Nested or extra C# properties that the document does not list stay unresolved instead of being called mismatches. Custom JSON naming policies other than camelCase, numeric enums without a converter, and `oneOf` unions with more than one non-null schema stay unresolved.
