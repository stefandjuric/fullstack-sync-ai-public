# Iteration 1 — Synprivx validation

Real-world scan of the local Synprivx React frontend against its OpenAPI 3.1.1 contract. Synprivx was not modified. The contract and both reports live under `.local/synprivx/`, which is gitignored.

## Setup

| Item                           | Value                                                                      |
| ------------------------------ | -------------------------------------------------------------------------- |
| Synprivx root                     | `/home/devuser/Desktop/example-eval-app`                                               |
| Frontend                       | `/home/devuser/Desktop/example-eval-app/apps/web`                                      |
| OpenAPI source                 | Already-running API at `http://127.0.0.1:5080/openapi/v1.json`             |
| Saved contract                 | `.local/synprivx/openapi.json` (56,241 bytes)                                 |
| Contract                       | OpenAPI 3.1.1, title `Synprivx.Api \| v1`, 27 paths, 33 operations            |
| Config                         | `.local/synprivx/fssync.config.json`                                          |
| Project root passed to the CLI | `/home/devuser/Desktop/example-eval-app`, so report paths look like `apps/web/src/...` |

Synprivx has no checked-in OpenAPI file. The API was already listening, so the contract was copied with a single GET. No Synprivx service was started, and no Synprivx script was executed. `git -C /home/devuser/Desktop/example-eval-app status --short` was empty after the scans.

Frontend TypeScript files under `apps/web`, skipping `node_modules`, `dist`, and other default ignored directories: **35**. The scanner excludes tests and declaration files, so it scanned **30**. The five excluded files are `vite-env.d.ts`, `format.test.ts`, `ContentEditorPage.test.tsx`, `editorialActions.test.ts`, and `PublicLayout.test.tsx`.

Non-test `api(` / `api<` call sites outside `src/lib/api.ts`: **36**. The final scan detected **36**. The `fetch` inside `api` is the wrapper implementation and is not reported as a second call.

## Baseline scan

Command wall clock **2.59s**, exit code 1. Copy: `.local/synprivx/report.baseline.json`.

| Metric           | Value |
| ---------------- | ----- |
| Files scanned    | 30    |
| Calls detected   | 36    |
| Calls matched    | 14    |
| Calls unresolved | 9     |
| Errors           | 21    |
| Warnings         | 14    |

`matchedCalls: 14` is not a coverage number. The wrapper below was recorded as HTTP GET for every call site, so a POST or DELETE on a path that also has GET was counted as a successful GET match.

The frontend calls `api<T>(path, init?)` in `apps/web/src/lib/api.ts`. That function spreads `init` into `fetch(path, { ...init, headers, credentials: "include" })`. The options object has no own `method` property, and the scanner treated a missing method as GET.

### Baseline findings

Every baseline finding is classified below. Paths are under `apps/web/`.

**FALSE_POSITIVE — `HTTP_METHOD_MISMATCH` (13 errors).** The call site passes a method. The scanner stored GET.

| Location                                          | Contract method | Source                     |
| ------------------------------------------------- | --------------- | -------------------------- |
| `src/features/admin/AuthorsPage.tsx:17:7`         | PUT             | `{ method: "PUT" }`        |
| `src/features/admin/CategoriesPage.tsx:29:7`      | POST            | `{ method: "POST" }`       |
| `src/features/admin/CategoriesPage.tsx:42:7`      | PUT             | `{ method: "PUT" }`        |
| `src/features/admin/CategoriesPage.tsx:53:33`     | DELETE          | `{ method: "DELETE" }`     |
| `src/features/admin/ContentEditorPage.tsx:113:14` | POST            | publish                    |
| `src/features/admin/ContentEditorPage.tsx:127:14` | POST            | submit-review              |
| `src/features/admin/StudioPage.tsx:25:7`          | POST            | generate                   |
| `src/features/admin/StudioPage.tsx:45:14`         | POST            | drafts                     |
| `src/features/bookmarks/SavedPage.tsx:17:33`      | DELETE          | `{ method: "DELETE" }`     |
| `src/features/content/ContentPage.tsx:28:13`      | POST or DELETE  | `next ? "POST" : "DELETE"` |
| `src/stores/auth.ts:34:24`                        | POST            | login                      |
| `src/stores/auth.ts:41:24`                        | POST            | register                   |
| `src/stores/auth.ts:48:11`                        | POST            | logout                     |

Two more calls were stored as GET and then matched a real GET on the same path, so they produced no method finding:

- `src/features/profile/ProfilePage.tsx:51` is `method: "PUT"` on `/api/auth/me`. Baseline matched GET.
- `src/features/admin/ContentListPage.tsx:37` is `method: "DELETE"` on `/api/admin/content/{id}`. Baseline matched GET.

**FALSE_POSITIVE — `RESPONSE_TYPE_MISMATCH` warnings (5) at `ContentEditorPage.tsx:94:14`.** The call is `api<AdminContent>("/api/admin/content", { method: "POST", body })`. It was compared with GET `AdminContentPage` (`hasMore`, `items`, `page`, `pageSize`, `totalCount`). POST returns `ExampleContentDetail`.

**FALSE_POSITIVE — `RESPONSE_TYPE_MISMATCH` errors (8).** TypeScript `boolean` is the union `true | false`. `getLiteralValue()` is undefined for those literals, so the shape became the strings `undefined | undefined`.

| Location                                     | Property                                                         |
| -------------------------------------------- | ---------------------------------------------------------------- |
| `src/features/admin/DashboardPage.tsx:12:20` | `recent[].isFeatured`                                            |
| `src/features/admin/StudioPage.tsx:20:69`    | `configured`                                                     |
| `src/features/bookmarks/SavedPage.tsx:14:20` | `hasMore`, `items[].isBookmarked`, `items[].isFeatured`          |
| `src/features/content/ContentPage.tsx:21:20` | `isBookmarked`, `related[].isBookmarked`, `related[].isFeatured` |

The generated types in `src/types/api.generated.ts` declare these properties as `boolean`, and the contract schemas are boolean.

**UNSUPPORTED_PATTERN — `UNRESOLVED_CALL` (9 warnings).** These were scanner limits, not Synprivx defects.

| Location                                                                                | Baseline reason                   | What the source does                                                         |
| --------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------- |
| `ContentEditorPage.tsx:46`, `:96`, `:139`, `:149`                                       | `Constant id is not a string`     | `const id = mode === "edit" ? params.id : undefined`, then one template hole |
| `ContentListPage.tsx:24`, `ExplorePage.tsx:26`, `ExplorePage.tsx:28`, `HomePage.tsx:18` | `Constant search is not a string` | `const search = new URLSearchParams(...)` interpolated after `?`             |
| `ContentListPage.tsx:28`                                                                | dynamic segment                   | `` `/api/admin/content/${action.id}/${action.path}` ``                       |

No baseline finding was a confirmed contract bug (`TRUE_POSITIVE`). Nothing was left as `NEEDS_INVESTIGATION` after reading the call site and the operation.

## Scanner changes

General rules only. No Synprivx path, file, or operation name is special-cased.

1. **Forwarded `fetch` options.** If the single `fetch` inside a wrapper spreads a parameter and does not set `method` itself, the call site supplies the method and body. An omitted method is GET. A method written on the wrapper's own object stays fixed. A non-literal method stays unresolved. A shorthand property such as `{ body }` is the same expression as `{ body: body }`, resolved through the shorthand value symbol. A body that is not a closed object literal stays open, so missing-field findings are not emitted for it.
2. **Boolean shapes.** A `boolean` type, including the union of the literals `true` and `false`, is `{ kind: "boolean" }`. `boolean | null` stays nullable.
3. **Template holes.** A `const` or `let` that is not a string becomes one `{name}` slot. Call expressions, `new`, conditionals, and tagged templates still stop resolution.

An intermediate rescan, after the method fix and before the shorthand-body fix, emitted 18 `MISSING_REQUIRED_REQUEST_FIELD` errors on `ContentEditorPage.tsx:94` and `:96`. The source is `const body = JSON.stringify(payload(...)); api(..., { method: "POST", body })`. The shorthand was treated as an absent body. That was a false positive and is covered by the regression test below. It is gone from the final report.

## Final scan

```text
node apps/cli/dist/main.js scan \
  --project /home/devuser/Desktop/example-eval-app \
  --config .local/synprivx/fssync.config.json \
  --format json \
  --output .local/synprivx/report.json
```

Wall clock **2.71s** (`/usr/bin/time`), exit code 0. Markdown from that same JSON: `.local/synprivx/report.md`.

| Metric                               | Baseline | Final |
| ------------------------------------ | -------- | ----- |
| Frontend source files (`.ts`/`.tsx`) | 35       | 35    |
| Files scanned                        | 30       | 30    |
| Calls detected                       | 36       | 36    |
| Calls matched                        | 14       | 33    |
| Calls unresolved                     | 9        | 3     |
| Errors                               | 21       | 0     |
| Warnings                             | 14       | 3     |
| Infos                                | 0        | 0     |
| Analysis duration                    | 2.59s    | 2.71s |

### Final findings

| Class               | Location                      | Evidence                                                                                                                                                                                                                                                                                        |
| ------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UNSUPPORTED_PATTERN | `ContentEditorPage.tsx:139:7` | ``api(`/api/admin/content/${id}/${action.path}`, { method: "POST", body: action.body })``. Call sites pass the literals `"approve"` (`:266`), `"return-draft"` (`:272`), and `"unpublish"` (`:279`). The scanner sees the parameter, not those literals, and does not pick one documented path. |
| UNSUPPORTED_PATTERN | `ContentListPage.tsx:28:59`   | Same shape with `${action.id}/${action.path}`. Buttons pass `"publish"`, `"approve"`, `"return-draft"`, and `"unpublish"` at lines 84–93.                                                                                                                                                       |
| UNSUPPORTED_PATTERN | `ContentPage.tsx:28:13`       | `method: next ? "POST" : "DELETE"` on `/api/example/bookmarks/${content.data.id}`. Both methods exist on `/api/example/bookmarks/{contentId}`. The scanner does not guess between them.                                                                                                                         |

The final report has no `TRUE_POSITIVE`, no remaining `FALSE_POSITIVE`, and no `NEEDS_INVESTIGATION`.

Direct publish and submit-review calls are separate and matched:

- `ContentEditorPage.tsx:113` POST `/api/admin/content/{saved.id}/publish`
- `ContentEditorPage.tsx:127` POST `/api/admin/content/{saved.id}/submit-review`

## Coverage

A matched call means the method and the path aligned with one operation. It does not mean the request body or the response type was validated.

|                                      | Count | Meaning                                                                                                           |
| ------------------------------------ | ----: | ----------------------------------------------------------------------------------------------------------------- |
| Call sites in non-test source        |    36 | Every `api` call outside the wrapper                                                                              |
| Detected                             |    36 | Same 36 sites, all `client: "wrapper"`                                                                            |
| Matched                              |    33 | Method and path aligned                                                                                           |
| Unresolved                           |     3 | The three findings above                                                                                          |
| Response compared                    |    27 | Success JSON schema and the TypeScript type argument were both known, and no `RESPONSE_TYPE_MISMATCH` was emitted |
| Matched, response not compared       |     6 | See below                                                                                                         |
| Closed request object, field-checked |     5 | Every required name was present; no unknown-field finding                                                         |
| Body present, not a closed object    |     3 | Presence is known; required names were not checked                                                                |
| Body expression not visible          |     2 | `JSON.stringify` of a parameter                                                                                   |
| Matched, no request body             |    23 | Absence produced no missing-body finding                                                                          |

**Closed request objects that were field-checked**

| Call                                                     | Required fields present                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `AuthorsPage.tsx:17` PUT `/api/admin/users/{id}/author`  | `isAuthor`                                                                                       |
| `CategoriesPage.tsx:42` PUT `/api/example/categories/{id}` | `name`, `slug`, `description`                                                                    |
| `StudioPage.tsx:25` POST `/api/admin/ai/generate`        | `mode`, `url`, `topic`, `text`, `categorySlug`                                                   |
| `StudioPage.tsx:45` POST `/api/admin/ai/drafts`          | `title`, `summary`, `categoryId`, `sourceUrl`, `sourceTitle`, `estimatedReadingMinutes`, `cards` |
| `stores/auth.ts:34` POST `/api/auth/login`               | `email`, `password`                                                                              |

`additionalProperties` is unspecified on these schemas, so extra properties would not be reported. The listed required names were the properties the scanner saw.

**Body present, fields not fully checked**

- `CategoriesPage.tsx:29` POST uses `JSON.stringify({ ...values, slug })`. The spread keeps the object open.
- `ContentEditorPage.tsx:94` and `:96` POST/PUT `CreateContentRequest` through `JSON.stringify(payload(...))`. The payload is a function call, so the nine required fields were not read.

**Matched calls whose body was not visible**

- `stores/auth.ts:41` POST `/api/auth/register` is `JSON.stringify(input)`. `RegisterRequest` requires `email`, `password`, and `displayName`. Those names were not checked. The `User` response was compared.
- `ProfilePage.tsx:51` PUT `/api/auth/me` is `JSON.stringify(values)`. `UpdateProfileRequest` requires `displayName`. The response type was compared.

**Matched calls with no response comparison**

| Call                                        | Why                                                                                          |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `CategoriesPage.tsx:42` PUT                 | No type argument. The 200 JSON body was not compared. The request object was field-checked.  |
| `CategoriesPage.tsx:53` DELETE              | No type argument. Success response is 204 with no schema.                                    |
| `ContentEditorPage.tsx:149` DELETE          | No type argument. Success response is 204.                                                   |
| `ContentListPage.tsx:37` DELETE             | No type argument. Success response is 204.                                                   |
| `SavedPage.tsx:17` DELETE                   | No type argument. Success response is 200 `application/json`, so that body was not compared. |
| `stores/auth.ts:48` POST logout `api<void>` | 204 has no schema. `void` is not a positive type match.                                      |

**Operations with no matched frontend call (6 of 33)**

| Operation                                   | Why it is uncovered                                            |
| ------------------------------------------- | -------------------------------------------------------------- |
| GET `/api/health`                           | No frontend call                                               |
| GET `/api/admin/sources`                    | No frontend call                                               |
| POST `/api/example/bookmarks/{contentId}`           | Only reached by the conditional method in `ContentPage.tsx:28` |
| POST `/api/admin/content/{id}/approve`      | Only through `action.path`                                     |
| POST `/api/example/content/{id}/return-draft` | Only through `action.path`                                     |
| POST `/api/admin/content/{id}/unpublish`    | Only through `action.path`                                     |

27 operations have at least one matched call. Several of those calls are repeated (`GET /api/categories` appears six times), which is why matched calls are 33.

**Patterns called out in the brief**

- **Custom client.** One local `fetch` wrapper. Call-site method, body, and type argument are now read. Header values, including `X-Synprivx-Request`, are not copied. `credentials: "include"` is not modeled.
- **TanStack Query.** `useQuery`, `useInfiniteQuery`, and `useMutation` are visible only because `api` sits inside `queryFn` / `mutationFn`. Query keys and `getNextPageParam` are not checked. `useFeed` in `HomePage.tsx` is one call site used by two queries.
- **Generated types.** `src/types/api.generated.ts` is scanned and contains no calls. Response comparisons use those interfaces through the type argument (`FeedPage`, `AdminContent`, `User`, and the rest). A comparison that emits no finding is a structural check of the success schema, not a certificate that the generator matches every operation.
- **Dynamic URLs.** One non-string binding is one `{name}` slot, so `/api/admin/content/${id}` matches `/api/admin/content/{id}`. A last segment that is itself dynamic (`action.path`) stays unresolved.
- **Query strings.** `ContentListPage.tsx:24`, `ExplorePage.tsx:26`, `ExplorePage.tsx:28`, and `HomePage.tsx:18` interpolate a `URLSearchParams` value. The path matches. `page`, `pageSize`, `status`, `featured`, `category`, and `q` are not checked.
- **Auth.** GET `/api/auth/me`, POST login, POST register, POST logout, and PUT `/api/auth/me` are all detected. Login is the only auth call whose request fields were checked. Logout has no success schema to compare.
- **Admin.** Dashboard, users, categories, content list, content by id, publish, submit-review, AI status, generate, and drafts are matched. Sources and the three dynamic transitions above are not.
- **Request and response typing.** See the tables above. Matched endpoints are not treated as fully validated contracts.

## Tests added

Four regression tests in `packages/react-analyzer/src/analyze.test.ts`:

| Test                                                                        | Behavior locked in                                                                                                                                            |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reads method and JSON body from a fetch wrapper that forwards RequestInit` | POST body fields are read from the call site, a call with no init stays GET, a conditional method stays unresolved, and an explicit wrapper method still wins |
| `reads a boolean response property as boolean`                              | `configured: boolean` and `note: string \| null`                                                                                                              |
| `treats a non-string binding inside a template as one URL slot`             | `` `/api/items/${id}` `` and `` `/api/feed?${search}` `` resolve; `new URL(...)` stays unresolved                                                             |
| `does not treat a shorthand body binding as a missing request body`         | `{ body }` after `JSON.stringify(build())` is present and open, and compare emits no `MISSING_REQUIRED_REQUEST_FIELD`                                         |

## Remaining limitations

- String-literal arguments passed through `useMutation` are not connected back to the template that consumes them.
- A method chosen with a conditional of two literals is unresolved, even when both literals are documented methods.
- `URLSearchParams` is one dynamic query value, so query names and enums are unchecked.
- `JSON.stringify` of a parameter or of a function call does not use the TypeScript type of that value as the request shape.
- Calls with no type argument skip response comparison, including DELETE `/api/example/bookmarks/{id}`, whose 200 body is JSON.
- Header and cookie auth are out of scope. The scanner does not read `.env` files or send source anywhere.
- Test files are excluded, so calls that exist only in tests are outside this coverage number.

## Recommended next iteration

Stay deterministic and local.

1. Read `new URLSearchParams({ ... })` into named query arguments, including later `.set` calls on that same binding.
2. When a local function parameter is a single path segment, and the call sites pass string literals, check each literal against the contract. That covers the editorial `path: "approve"` buttons without hardcoding those names.
3. When `method` is a conditional of two HTTP-method literals, evaluate both operations.
4. If `JSON.stringify` is given an identifier, use that identifier's type as an open request shape so register and profile update can be field-checked.
5. The original static-coverage list is still open: OpenAPI YAML, static `servers` prefixes, required query parameters, and primitive request mismatches. A CI job for Synprivx is useful after items 1–3, so the three current warnings are either resolved or allowed on purpose.

## Verification

`pnpm test` builds every package and runs Vitest: 7 files, 26 tests, all passed. `pnpm typecheck` and `pnpm lint` passed. Nothing was committed or deployed. Synprivx's git status stayed empty.
