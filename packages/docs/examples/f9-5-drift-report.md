# Documentation Drift Report

- **Comparability:** comparable
- **Baseline snapshot:** `example-fixture-20261204`
- **Candidate snapshot:** `example-fixture-20261204-auth-dropped`
- **Findings:** 26
- **Mutates approved requirements:** false

> Severity is separate from evidence strength. Drift never auto-edits approved requirements.

## Compatibility notes

- _(none)_

## Coverage

- Matched rules: 1089
- Added: 0; Removed: 26; Changed: 0
- Unresolved matches: 0

## Findings

### drift:097d9a4ee2f95b58

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Authorization metadata references named policy without inlined definition.
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:0b388a0b5d00d753

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Authorization metadata RequireAuthorization on group.MapGroup("/admin/ai").RequireAuthorization().
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:0bac962eb806f5c3

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:c7aec290b63a8494`
- **Explanation:** Previously observed rule no longer present: Backend guard-clause: request.IsAuthor && !isAuthor
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:1c63f2648b31ee6b

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:06dadcb658b9e3ea`
- **Explanation:** Previously observed rule no longer present: Authorization metadata AllowAnonymous on backend:endpoint:aspnet-core:apps/api/Synprivx.Api/Features/Categories/CategoryEndpoints.cs:MinimalApi.GET_15.
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:1d5dd1d63ff09206

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: UI disables an action based on a role/permission expression.
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:245abdfa747cfe6c

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Authorization metadata references named policy without inlined definition.
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:39bcafe08aef12a9

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:040014615732a256`
- **Explanation:** Previously observed rule no longer present: Backend conditional-authorization: nextCover is null || (!actor.IsAdmin && nextCover.UploadedByUserId != actor.User.Id && content.CoverImageId != updateCoverId)
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:3f02efcff90f622f

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:06dadcb658b9e3ea`
- **Explanation:** Previously observed rule no longer present: Route auth metadata on ListPublic: AllowAnonymous
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:424b10becec5ff7a

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Backend exception-path: string.IsNullOrWhiteSpace(bookTitle) || string.IsNullOrWhiteSpace(bookAuthor)
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:51f859ea0fb808ad

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:c7aec290b63a8494`
- **Explanation:** Previously observed rule no longer present: Backend guard-clause: !request.IsAuthor && isAuthor
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:5818efd8f50ec3ab

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Backend conditional-authorization: !actor.IsAdmin && asset.UploadedByUserId != actor.User.Id
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:6098a58e194330ed

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Authorization metadata references named policy without inlined definition.
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:6912d0a1525a4d92

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:7f6933f143229690`
- **Explanation:** Previously observed rule no longer present: Backend conditional-authorization: asset is null || (!actor.IsAdmin && asset.UploadedByUserId != actor.User.Id)
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:7dede507a4cad68f

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Authorization metadata AddAuthorization on builder.Services.AddAuthorization().
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:8da4ee7f1bfa593c

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:ab470f2f876c5248`
- **Explanation:** Previously observed rule no longer present: Route auth metadata on Handle: RequireAuthorization
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:9dfce1d772aaf899

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Backend conditional-authorization: !string.IsNullOrWhiteSpace(options.Username)
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:a7d0550db8670722

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Backend guard-clause: !baOk || bookAuthor.Length < 1 || bookAuthor.Length > BookDetails.AuthorMaxLength
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:ace147227b869dd7

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: UI disables an action based on a role/permission expression.
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:ada807ed6fab22e5

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Backend guard-clause: ForbiddenItemFields.Contains(property.Name)
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:aeaabcc44212967e

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Backend conditional-authorization: !string.IsNullOrEmpty(parsed.UserInfo)
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:dcde366898ebef73

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Authorization metadata references named policy without inlined definition.
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:e88055eb73a39e66

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Backend conditional-authorization: !await users.IsInRoleAsync(existing, Roles.Admin)
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:f36877cd172a008f

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:ab470f2f876c5248`
- **Explanation:** Previously observed rule no longer present: Backend early-return: actor is null || (!actor.IsAdmin && !actor.IsAuthor)
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:f3bf94ebf020fa97

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:c7aec290b63a8494`
- **Explanation:** Previously observed rule no longer present: Backend conditional-authorization: !await users.IsInRoleAsync(user, Roles.Admin) && !await users.IsInRoleAsync(user, Roles.Author) && !await users.IsInRoleAsync(user, Roles.Reader)
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:f7530df47127d241

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Explanation:** Previously observed rule no longer present: Backend exception-path: response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden or HttpStatusCode.PaymentRequired
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

### drift:ff02933c597b7bea

- **Category:** removed-observed-business-rule
- **Classification:** confirmed-static-change
- **Severity:** medium
- **Evidence strength:** medium
- **Feature:** `feat:ab470f2f876c5248`
- **Explanation:** Previously observed rule no longer present: Authorization metadata Authorize on backend:endpoint:aspnet-core:apps/api/Synprivx.Api/Features/Content/CreateContent/CreateContentEndpoint.cs:MinimalApi.POST_13.
- **Recommended review:** Confirm the implementation path was removed or ownership/identity changed.

## Analysis limitations

- Drift detection is static and deterministic; it does not execute the application.
- Approved requirements are never mutated by this engine.
- Evidence strength is not a calibrated probability.
- Formatting, comments, and line shifts alone are not semantic drift.
- Guard polarity and opaque conditions may yield unresolved comparisons.
