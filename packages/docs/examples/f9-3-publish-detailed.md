# Feature: POST content publish

- **Id:** `feat:51399cef1dd9f987`
- **Candidate status:** discovered-candidate
- **Feature kind:** subfeature
- **View:** detailed
- **Classification:** observed
- **Confidence:** high
- **Parent group:** `feat:7c56a83765bf922d`
- **Scope:** /api/admin/content

Discovered feature candidate anchored on operation:POST /api/admin/content/{id}/publish, function:web/src/features/admin/PublishContentPage.tsx:15:3:handlePublish, component:web/src/features/admin/PublishContentPage.tsx:11:1:PublishContentPage. API operations: POST /api/admin/content/{id}/publish. Frontend symbols linked: 8. Backend symbols linked: 1. This is a discovered candidate, not an approved feature definition. Relationships are static and source-backed; runtime sequencing is not verified.

## Discovery anchors

- anchor:action:function:web/src/features/admin/PublishContentPage.tsx:15:3:handlePublish
- anchor:op:operation:POST /api/admin/content/{id}/publish
- anchor:page:component:web/src/features/admin/AmbiguousDashboardPage.tsx:5:1:AmbiguousDashboardPage
- anchor:page:component:web/src/features/admin/PublishContentPage.tsx:11:1:PublishContentPage

## Discovery reasons

- Canonical API_OPERATION node from OpenAPI/backend unification.
- Named user-action handler enclosed by a page/form component.
- Page/action AmbiguousDashboardPage also reaches this operation; multi-op page kept as separate workflows (expansion not merged).
- Page/form component naming or features/pages path boundary.

## Actors / roles (static metadata)

- _(none)_

## Entry points

- component:web/src/features/admin/PublishContentPage.tsx:11:1:PublishContentPage
- function:web/src/features/admin/PublishContentPage.tsx:15:3:handlePublish
- operation:POST /api/admin/content/{id}/publish
- POST /api/admin/content/{id}/publish

## Frontend workflow

_Inferred from static component/hook/API_CALL relationships; not a verified runtime sequence._

- call:web/src/features/admin/AmbiguousDashboardPage.tsx:11:11:POST /api/admin/content/{id}/publish:fetch:medium:POST:/api/admin/content/{id}/publish
- call:web/src/features/admin/AmbiguousDashboardPage.tsx:7:11:POST /api/admin/content:fetch:high:POST:/api/admin/content
- call:web/src/features/admin/PublishContentPage.tsx:18:11:POST /api/admin/content/{id}/publish:fetch:medium:POST:/api/admin/content/{id}/publish
- component:web/src/features/admin/AmbiguousDashboardPage.tsx:5:1:AmbiguousDashboardPage
- component:web/src/features/admin/PublishContentPage.tsx:11:1:PublishContentPage
- function:web/src/features/admin/AmbiguousDashboardPage.tsx:18:3:dynamicUnsupported
- function:web/src/features/admin/AmbiguousDashboardPage.tsx:6:3:loadBoth
- function:web/src/features/admin/PublishContentPage.tsx:15:3:handlePublish

## API operations

- POST /api/admin/content/{id}/publish

## Backend implementation

- backend:endpoint:aspnet-core:api/Admin/ContentApi.cs:ContentController.Publish:POST

## DTOs

- dto:aspnet-core:api/Admin/ContentApi.cs:PublishContentRequest

## Persistence observations

- _(none)_

## Business-oriented rules

- `rule:179ed2a6b600bee5` [workflow-prerequisite] Early return guards workflow continuation.
- `rule:2e35dad1e3c8e185` [authorization-ownership] Backend conditional-authorization: entity.OwnerId != User.Identity?.Name
- `rule:42f0138d65f96726` [authorization-ownership] Authorization metadata Authorize on ContentController.
- `rule:63e56671da4ffd9e` [authorization-ownership] Backend conditional-authorization: !_auth.IsAuthenticated(User.Identity?.Name)
- `rule:bdcd9315e1f7f106` [state-transition] Backend early-return: entity.Status == ContentStatus.Published

## Technical observations

- `rule:023736de429e4130` [declarative-constraint] DTO field CreateContentRequest.body marked required (declared).
- `rule:1652d127238ee15b` [technical-implementation-guard] UI disables an action based on a conditional expression.
- `rule:3b6d438a7d6dd945` [declarative-constraint] DTO field CreateContentRequest.meta marked required (declared).
- `rule:479fd47b6249d0a8` [declarative-constraint] DTO field PublishContentRequest.meta marked required (declared).
- `rule:74ac4ba75e8d4d2f` [declarative-constraint] DTO field ContentEntity.status marked required (declared).
- `rule:825f9bde05bdb5a0` [declarative-constraint] DTO field PublishContentRequest.title marked required (declared).
- `rule:9a553034c1f55f06` [declarative-constraint] DTO field CreateContentRequest.title marked required (declared).
- `rule:e3c2af1bc800c6d1` [input-validation] Early return rejects empty/whitespace input.
- `rule:efd29ec2c9c50a57` [technical-implementation-guard] UI hides an element based on a conditional expression.
- `rule:faf93a3cd52bd953` [error-handling] Backend early-return: string.IsNullOrWhiteSpace(request.Title)

## Approved requirements

_No explicitly associated approved requirements._

## Associated tests

- _(none)_

## Shared dependencies

- aspnet:auth:api/Admin/ContentApi.cs:51:Admin
- aspnet:service-ref:api/Admin/ContentApi.cs:AuthService
- function:web/src/shared/validationHelper.ts:2:1:isNonEmpty

## Unresolved relationships

- _(none)_

## Source evidence refs

- _(none)_

## Analysis limitations

- Discovered candidate only — not an approved feature definition.
- Static associations are not runtime guarantees.
- Frontend restrictions do not prove backend enforcement.
- F9.3 feature candidates are discovered-candidate only; not human-approved feature definitions.
- Static analysis does not prove runtime security, persistence success, or test passage.
- Static graph relationships are not verified runtime execution sequences.
