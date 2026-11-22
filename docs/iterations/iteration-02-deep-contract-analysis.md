# Iteration 2 — deep contract analysis

Deeper static comparison of TypeScript call sites with the OpenAPI contract. The Synprivx frontend was scanned again and was not modified. The saved contract from iteration 1 was reused. Reports stay under `.local/synprivx/`, which is gitignored.

## What changed

One source call is still one report call. When a method or a route has several statically proven alternatives, each alternative is compared. The displayed method or path joins those alternatives with `|`.

- **HTTP methods.** A string literal, both branches of a conditional, a `const` initializer, and a string-literal union are accepted when every member is an HTTP method. The condition is not executed, and neither branch is assumed to be the one that runs. A widened `string`, `null`, or `undefined` stays unresolved. If every alternative is documented, there is no finding. If one is not, only that alternative is reported as `HTTP_METHOD_MISMATCH`.
- **Routes.** Literal unions, `as const` objects, and property access whose values are a finite set of strings expand into concrete paths. The product of alternatives is capped at 32. Above that cap the call is `UNRESOLVED_CALL` and is not collapsed into a `{param}` that could match the wrong operation. A property typed as `string` stays one slot. Element access that is not a finite literal set is unresolved. Names of variables are never used as path segments.
- **Request bodies.** After `JSON.stringify` is unwrapped, identifiers, call return types, aliases, interfaces, and object-literal types are compared with the normalized schema. Nested objects, arrays, required names, optional properties, nullable properties, enums, and literal unions are walked. `any` and `unknown` produce no mismatch. An optional TypeScript property against a required schema is `MISSING_REQUIRED_REQUEST_FIELD` at warning severity. A null literal is compatible with a nullable schema. OpenAPI `type: ["integer", "string"]` is compatible with either kind.
- **Responses.** Generic wrappers, `Promise` returns, nested objects, arrays, nullability, optional fields, and literal unions are walked. A mismatch is reported only when the types are incompatible. `responseCheck: "checked"` means the success schema was walked. `partial` means a nested node was unknown and was not treated as success.
- **Report schema `1.1.0`.** `docs/report-schema.json` adds resolution and check levels on each call, plus summary counters for fully resolved calls, partially resolved calls, operations matched, request bodies checked and partial, response schemas checked and partial, and unsupported patterns. Existing rule ids are unchanged.

New rule ids, used when the evidence is a typed shape rather than only an object-literal property:

| Rule                            | When                                      |
| ------------------------------- | ----------------------------------------- |
| `REQUEST_FIELD_TYPE_MISMATCH`   | A top-level request field is incompatible |
| `NESTED_REQUEST_FIELD_MISMATCH` | A nested object field is incompatible     |
| `REQUEST_ARRAY_ITEM_MISMATCH`   | An array item is incompatible             |

## Coverage

The contract is the iteration 1 copy, `.local/synprivx/openapi.json` (OpenAPI 3.1.1, 27 paths, 33 operations). It was not refreshed.

```text
node apps/cli/dist/main.js scan \
  --project /home/devuser/Desktop/example-eval-app \
  --config .local/synprivx/fssync.config.json \
  --format json \
  --output .local/synprivx/report.json
```

Wall clock **2.50s** (`/usr/bin/time`), exit code 0. Markdown from that JSON: `.local/synprivx/report.md`. `git -C /home/devuser/Desktop/example-eval-app status --short` was empty after the scan.

| Metric                   |       Iteration 1 final | Iteration 2 |
| ------------------------ | ----------------------: | ----------: |
| Calls detected           |                      36 |          36 |
| Calls matched            |                      33 |          34 |
| Calls unresolved         |                       3 |           2 |
| Fully resolved calls     |                       — |          34 |
| Partially resolved calls |                       — |           0 |
| Errors                   |                       0 |           0 |
| Warnings                 |                       3 |           2 |
| Operations matched       |                      27 |          28 |
| Request bodies checked   |       5 closed literals |          10 |
| Request bodies partial   |                       — |           0 |
| Response schemas checked | 27 (`responseCompared`) |          21 |
| Response schemas partial |                       — |           6 |
| Unsupported patterns     |                       3 |           2 |
| Files scanned            |                      30 |          30 |
| Duration                 |                   2.71s |       2.50s |

`responseCompared` is now true only when `responseCheck` is `checked`. The six responses that dropped out of the fully checked count are the same calls as before. They are marked partial because `ExampleContentDetail.reviewedBy` is `oneOf` null or `AuthorBrief`, and `oneOf` is still an unknown schema. Those nodes are incomplete coverage. They are not reported as compatible, and they are not reported as mismatches. `estimatedReadingMinutes` is `integer | string` in the contract and `number` in TypeScript. That pair is compatible through the schema's kind list, so it does not create a finding and does not force the parent to stay partial.

Request bodies that are now checked, and were not in iteration 1:

| Call                                                     | Why it is checked now                                                                        |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `CategoriesPage.tsx:29` POST `/api/example/categories`     | Spread object; the expression type is a closed object with `name`, `slug`, and `description` |
| `ContentEditorPage.tsx:94` POST `/api/admin/content`     | `JSON.stringify(payload(...))` uses the `ContentInput` return type                           |
| `ContentEditorPage.tsx:96` PUT `/api/admin/content/{id}` | Same payload type                                                                            |
| `ProfilePage.tsx:51` PUT `/api/auth/me`                  | `JSON.stringify(values)` uses the form type, which has required `displayName`                |
| `stores/auth.ts:41` POST `/api/auth/register`            | `JSON.stringify(input)` uses `{ email, password, displayName }`                              |

The five closed literals from iteration 1 remain checked: author role, category update, AI generate, AI drafts, and login.

Operations still without a matched frontend call (5 of 33):

| Operation                                   | Why                        |
| ------------------------------------------- | -------------------------- |
| GET `/api/health`                           | No frontend call           |
| GET `/api/admin/sources`                    | No frontend call           |
| POST `/api/admin/content/{id}/approve`      | Only through `action.path` |
| POST `/api/example/content/{id}/return-draft` | Only through `action.path` |
| POST `/api/admin/content/{id}/unpublish`    | Only through `action.path` |

POST `/api/example/bookmarks/{contentId}` is matched. `ContentPage.tsx:28` is `method: next ? "POST" : "DELETE"`. Both methods exist and neither requires a body, so the call is fully resolved and emits no finding. The call has no type argument, so its response stays unchecked.

## Confirmed findings

None. The final Synprivx report has zero errors.

## False positives

One false positive appeared on the first rescan and was removed before the final scan.

**FALSE_POSITIVE — `REQUEST_FIELD_TYPE_MISMATCH` at `StudioPage.tsx:25`, `body.categorySlug`.** The call sends `categorySlug: null`. `GenerateContentBody.categorySlug` is `string | null`. A null literal is a valid value of a nullable schema. The comparator treated kind `null` as incompatible with kind `string` and ignored `nullable`. The same acceptance is applied to response shapes. Regression: `accepts a null literal for a nullable request field` in `packages/core/src/deep-contract.test.ts`.

No Synprivx-specific exception was added. Synprivx source was not edited.

## Remaining unsupported patterns

| Class               | Location                    | Evidence                                                                                                                                                                                                                                    |
| ------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UNSUPPORTED_PATTERN | `ContentEditorPage.tsx:139` | `` `/api/admin/content/${id}/${action.path}` ``. `action.path` is typed `string`. Call sites pass `"approve"`, `"return-draft"`, and `"unpublish"`. Those literals are not connected to the parameter, and the scanner does not guess them. |
| UNSUPPORTED_PATTERN | `ContentListPage.tsx:28`    | `` `/api/admin/content/${action.id}/${action.path}` ``. Same widened `string`. Buttons pass `"publish"`, `"approve"`, `"return-draft"`, and `"unpublish"`.                                                                                  |

Also still unchecked, by design:

- Query strings built with `URLSearchParams` (`page`, `pageSize`, `status`, `featured`, `category`, `q`).
- Calls with no type argument, including DELETE `/api/example/bookmarks/{id}`, whose 200 body is JSON.
- `oneOf` / `anyOf` schemas, including `reviewedBy`.
- Header and cookie values. The scanner does not read `.env` files.
- A wrapper whose own `fetch` uses a finite set of methods is not registered as a wrapper. Synprivx's wrapper does not do this. Call-site methods are forwarded.
- TypeScript `enum` declarations are not expanded. String-literal unions are.

## Tests

`packages/react-analyzer/src/analyze.test.ts` covers a conditional `POST | DELETE` method, an `as const` route object, a widened `string` route that stays one slot, a 33-member union that hits the expansion limit, and a conditional method whose condition calls `writeFileSync`. The sentinel file is absent and the source bytes are unchanged.

`packages/core/src/deep-contract.test.ts` covers both methods valid, one method invalid, const-object routes, typed nested request mismatches (`REQUEST_FIELD_TYPE_MISMATCH`, `NESTED_REQUEST_FIELD_MISMATCH`, `REQUEST_ARRAY_ITEM_MISMATCH`), an `unknown` payload with no findings, an optional property as a warning, `api<Item[]>` as a checked response, `api<unknown>` as unchecked, and a null literal on a nullable field. The helper asserts the scanned file bytes are unchanged.

`tests/no-execute.test.ts` expects schema version `1.1.0`. `fixtures/valid-project` still finishes with zero findings.

## Test results

| Gate                | Result                                              |
| ------------------- | --------------------------------------------------- |
| `pnpm test`         | Build succeeded. 8 files, 33 tests, all passed      |
| `pnpm typecheck`    | Passed                                              |
| `pnpm lint`         | Passed                                              |
| `pnpm format:check` | Passed after Prettier wrote the files it flagged    |
| Production build    | Included in `pnpm test` (`pnpm build`, then Vitest) |
| Synprivx scan          | Exit 0, 2.50s, 0 errors, 2 warnings                 |

Nothing was committed or pushed.

## Next recommended steps

1. Connect a function parameter that is a single path segment to the string literals passed at its call sites. That is the remaining editorial `action.path` gap, and it must stay unresolved when a call site passes a non-literal.
2. Read `oneOf` when every branch is a statically known schema, starting with `null | object`, so `reviewedBy` can move from partial to checked.
3. Read `new URLSearchParams({ ... })` into named query arguments.
4. OpenAPI YAML and static `servers` prefixes are still open. A CI job that fails on error findings is reasonable now that the Synprivx scan exits 0, with the two `UNRESOLVED_CALL` warnings allowed on purpose.
