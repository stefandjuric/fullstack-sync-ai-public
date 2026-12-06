# Test Intelligence foundation fixture (F10.1)

Synthetic React + ASP.NET Core sources used as **illustrative** backing for manually constructed `@fssync/test-intelligence` contracts.

## Important

- Records in `packages/test-intelligence` foundation tests are **manually constructed**.
- This fixture is **not** automatic test discovery output.
- Do **not** execute these tests as part of F10.1 validation.
- Do **not** import these files from scanners in a way that runs them.

## Includes (representative)

| Example | Path |
| --- | --- |
| React component test | `web/src/features/admin/PublishForm.test.tsx` |
| React validation-related test | same file (`blocks empty title`) |
| ASP.NET handler test | `api.Tests/PublishContentHandlerTests.cs` |
| Backend business-rule assertion | archived publish rejection |
| Authorization test | `api.Tests/AuthorizationTests.cs` |
| Multiple assertions | `Publish_success_sets_status_and_returns_ok` |
| Multiple subjects | `submit calls publish API` |
| Unassigned smoke test | `web/src/misc/smoke.test.ts` |
| Ambiguous helper association | `api.Tests/AmbiguousHelperTests.cs` |
| Parameterized / theory test | `Rejects_invalid_status` |
| Approved requirement (docs) | Only Draft content may be published |
| Observed implementation rule | Archived → BadRequest |
| Proposed scenario | Published-state rejection still open |

## Requirement vs assertion (mandatory separation)

Approved requirement: only Draft may be published (Archived **and** Published rejected).

Observed test: Archived returns BadRequest.

The foundation model must **not** mark the requirement satisfied.
