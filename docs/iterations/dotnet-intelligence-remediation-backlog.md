# .NET Deep Intelligence — Remediation Backlog

Prioritized follow-ups after F8.6–F8.15. Items are not marked complete in the campaign report.

## P0 — Accuracy & coverage

1. **OpenAPI vs Roslyn precision gap — addressed in F8.16.** Source extraction is now scored separately from OpenAPI alignment. Post-fix extraction is 69/69. OpenAPI alignment is precision 33/69 and recall 33/33. The previous miss was `GET /api/admin/users` (`MapGet("/")` trailing slash). The remaining 36 OpenAPI-only “false positives” are real host routes absent from the export (collections, learning, media, SEO, auth recovery). See `docs/iterations/f8-16-dotnet-contract-evaluation.json`.
2. **DTO ↔ OpenAPI field-level scoring — addressed in F8.16.** `validateAspNetAgainstContract` compares Roslyn fields with `@fssync/openapi` for matched operations. Post-fix field relationships: 495/495 precision and recall, 0 confirmed mismatches, 109 unresolved rows excluded from those denominators.
3. **Static-subset vs Roslyn head-to-head table on Synprivx:** automated dual run with identical ground truth (currently qualitative). Still open.

## P1 — Graph & retrieval

4. **C# chunk hybrid retrieval budgets:** run 8K/16K/32K/uncapped cross-layer tasks on a versioned dataset without mutating historical F6 results.
5. **EF entity property impact edges:** connect entity properties to endpoints/services with higher confidence when LINQ receivers resolve.
6. **Test→production adequacy caveats in MCP payloads:** surface explicit “reference ≠ coverage” notices on `get_task_context` when C# tests are attached.

## P2 — Analyzer robustness

7. **Primary-constructor DbContext / partial entity configs:** broaden EF Fluent API and `IEntityTypeConfiguration` coverage when semantic types are ErrorType.
8. **MediatR / keyed DI / Scrutor:** keep unresolved; add explicit omission codes per pattern.
9. **Authorization policy body analysis:** parse `RequireAssertion` / handler classes without claiming runtime enforcement.

## P3 — Packaging & DX

10. **Document `FSSYNC_CSHARP_ANALYZER` + `dotnet build -c Release` in user-facing README/doctor.**
11. **Optional CI job building `tools/csharp-analyzer` on Linux** (no SDK bundle in npm).
12. **Detached preview tarball checklist** for `fixtures/react-aspnet-preview` without publishing.

## Won't do (this campaign)

- NestJS expansion
- Live Synprivx/Synprivy/DevBridge modifications
- Embedding provider / vector DB
- npm publish / commits / pushes
- Executing target apps, migrations, or tests
