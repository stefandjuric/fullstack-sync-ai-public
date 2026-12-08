# Living Documentation — docs-foundation-fixture

- **Schema:** 1.0.0
- **Documentation revision:** 1
- **Project id:** `proj:docs-foundation-fixture`
- **Source snapshot:** `docs-fixture-admin-publish-v1`
- **Graph schema:** 1.1.0
- **Created at:** 2026-12-05T00:00:00.000Z

> Labels: **OBSERVED** = static implementation evidence; **INFERRED** = incomplete/indirect;
> **APPROVED** requirements are normative and never auto-derived from observations;
> **UNRESOLVED/UNKNOWN** must not be treated as proof of absence.

## Feature overview

### Admin content publish

- **Id:** `feat:4a61b93e75747783`
- **Revision:** 1
- **Classification:** OBSERVED
- **Confidence:** high
- **Domain:** editorial
- **Module:** admin
- **Scope:** cross-layer

Admin publishes content from the React editor through the ASP.NET publish handler.

#### Entry points

- PublishForm
- POST /api/admin/content/{id}/publish

#### Actors

- Admin

#### Frontend references

- PublishForm

#### Backend references

- PublishContentHandler

#### API operations

- POST /api/admin/content/{id}/publish

#### DTOs / persistence

- PublishContentRequest

- ContentEntity

#### Associated business rules

- rule:c580e4b402018de5
- rule:384007ae6047b181
- rule:d79e3850534ff284
- rule:4d3d12d078a40285
- rule:bc5b18c802e50513

#### Associated requirements

- req:admin-publish-no-republish-v1

#### Associated tests

- test:4586cf80fa678e3e

#### Evidence

- ev:ac33e4e947af787c
- ev:3a2944fe9e727ff5
- ev:b4a6a700d5c52aaf
- ev:73fa43251aeaff04

## Observed implementation behavior

### rule:384007ae6047b181

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Publish endpoint requires Admin role.

- **Condition:** `equals` role Admin
- **Actor:** Admin
- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - ev:b4a6a700d5c52aaf

### rule:c580e4b402018de5

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Publish handler rejects empty titles.

- **Trigger:** POST publish
- **Condition:** `truthy` request.Title  not null/whitespace
- **Rejection / alternative:** ValidationProblem
- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - ev:3a2944fe9e727ff5

### rule:d79e3850534ff284

- **Category:** state-transition
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Observed implementation rejects publish when content is already Published.

- **Condition:** `equals` entity.Status Published reject-when-already-published
- **Observed outcome:** Conflict
- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - ev:73fa43251aeaff04

## Inferred / unresolved behavior

### rule:4d3d12d078a40285

- **Category:** ownership
- **Classification:** INFERRED
- **Confidence:** low
- **Approval:** not-applicable (observations are never approved requirements)

Inferred: draft owner may edit — naming-only signal.

- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - _(none)_
- **Limitations:**
  - No direct authorization evidence for ownership edit path.

### rule:bc5b18c802e50513

- **Category:** unresolved
- **Classification:** UNRESOLVED
- **Confidence:** unknown
- **Approval:** not-applicable (observations are never approved requirements)

Unresolved policy hook mentioned near handler.

- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - ev:33a665ae65538732

## Approved requirements

### req:admin-publish-no-republish-v1

- **Status:** approved
- **Revision:** 1

A content item that is already in Published status must not be published again via the admin publish operation.

#### Acceptance criteria

- When Status is Published, publish returns a conflict or equivalent rejection.
- No silent transition that leaves Status Published after a second publish call.

#### Approval provenance

- **Approved by:** architect@example.com
- **Approved at:** 2026-12-05T00:00:00.000Z
- **Source:** human
- **Note:** Explicit F9.1 foundation approval for fixture.

#### Related features

- feat:4a61b93e75747783

#### Related business rules

- rule:d79e3850534ff284

#### Related tests

- test:4586cf80fa678e3e

## Business rules (all)

### rule:384007ae6047b181

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Publish endpoint requires Admin role.

- **Condition:** `equals` role Admin
- **Actor:** Admin
- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - ev:b4a6a700d5c52aaf

### rule:4d3d12d078a40285

- **Category:** ownership
- **Classification:** INFERRED
- **Confidence:** low
- **Approval:** not-applicable (observations are never approved requirements)

Inferred: draft owner may edit — naming-only signal.

- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - _(none)_
- **Limitations:**
  - No direct authorization evidence for ownership edit path.

### rule:bc5b18c802e50513

- **Category:** unresolved
- **Classification:** UNRESOLVED
- **Confidence:** unknown
- **Approval:** not-applicable (observations are never approved requirements)

Unresolved policy hook mentioned near handler.

- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - ev:33a665ae65538732

### rule:c580e4b402018de5

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Publish handler rejects empty titles.

- **Trigger:** POST publish
- **Condition:** `truthy` request.Title  not null/whitespace
- **Rejection / alternative:** ValidationProblem
- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - ev:3a2944fe9e727ff5

### rule:d79e3850534ff284

- **Category:** state-transition
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Observed implementation rejects publish when content is already Published.

- **Condition:** `equals` entity.Status Published reject-when-already-published
- **Observed outcome:** Conflict
- **Features:**
  - feat:4a61b93e75747783
- **Evidence:**
  - ev:73fa43251aeaff04

## Associated tests

- `test:4586cf80fa678e3e` — xunit `api.Tests/PublishContentHandlerTests.cs` :: `Rejects_when_already_published`
  - coverageClaim: discovered-only
  - confidence: medium
  - features: feat:4a61b93e75747783
  - rules: rule:d79e3850534ff284
  - requirements: req:admin-publish-no-republish-v1

## Source evidence

- `ev:33a665ae65538732` (symbol, unresolved, freshness=unknown, confidence=unknown)
  - file: `api/Admin/PublishContentHandler.cs`
  - symbol: `UnknownPolicyHook`
- `ev:3a2944fe9e727ff5` (file-span, direct, freshness=current, confidence=high)
  - file: `api/Admin/PublishContentHandler.cs`
  - symbol: `PublishContentHandler`
  - graphNodeId: `n:be:PublishContentHandler`
  - span: 10:1-12:40
  - contentHash: `3fbb55b91c9890ba38801683dbbbd46656ae3b22e8c4a85c141ee044a59494b3`
  - redacted excerpt (untrusted source data):
    ```
    if (string.IsNullOrWhiteSpace(request.Title))
    return Results.ValidationProblem(...);
    ```
- `ev:73fa43251aeaff04` (file-span, direct, freshness=current, confidence=high)
  - file: `api/Admin/PublishContentHandler.cs`
  - symbol: `PublishContentHandler`
  - graphNodeId: `n:be:PublishContentHandler`
  - contentHash: `9476bd31c01c3a2f93e4b30f297f872b4bef7a2103855f694ea10f49f205305d`
  - redacted excerpt (untrusted source data):
    ```
    if (entity.Status == ContentStatus.Published)
    return Results.Conflict("Already published");
    ```
- `ev:ac33e4e947af787c` (file-span, direct, freshness=current, confidence=high)
  - file: `web/src/features/admin/PublishForm.tsx`
  - symbol: `PublishForm`
  - graphNodeId: `n:fe:PublishForm`
  - span: 1:1-4:2
  - contentHash: `126dee79ee0c233db80071430611fd8354adaec1df94d1fc536cefed6fd2557a`
  - redacted excerpt (untrusted source data):
    ```
    export function PublishForm({ canPublish, title }: Props) {
  const disabled = !canPublish || !title.trim();
  return <button disabled={disabled}>Publish</button>;
}
    ```
- `ev:b4a6a700d5c52aaf` (file-span, direct, freshness=current, confidence=high)
  - file: `api/Admin/PublishContentHandler.cs`
  - symbol: `PublishContentHandler`
  - graphNodeId: `n:be:PublishContentHandler`
  - contentHash: `25cf3b45143e09176e315146eae2d07cd9f7a262dffed5de7e2e228816f04ec1`
  - redacted excerpt (untrusted source data):
    ```
    [Authorize(Roles = "Admin")]
public async Task<IResult> Handle(...)
    ```

## Traceability relationships

- `rel:57f9b14e5bdd9348` observed-rule-associated-with-requirement: `rule:d79e3850534ff284` → `req:admin-publish-no-republish-v1` (human-approved, medium)
- `rel:60f8bbbcf713b7d9` test-associated-with-requirement: `test:4586cf80fa678e3e` → `req:admin-publish-no-republish-v1` (source-backed, medium)
- `rel:64e8a9bb5ad04214` feature-contains-rule: `feat:4a61b93e75747783` → `rule:d79e3850534ff284` (source-backed, high)
- `rel:a73fbbbfaa51b055` feature-references-operation: `feat:4a61b93e75747783` → `ev:3a2944fe9e727ff5` (source-backed, high)
- `rel:c1995ba35f47f5ca` rule-supported-by-evidence: `rule:d79e3850534ff284` → `ev:73fa43251aeaff04` (source-backed, high)
- `rel:ceb07cab18a9bb73` requirement-associated-with-feature: `req:admin-publish-no-republish-v1` → `feat:4a61b93e75747783` (human-approved, high)

## Unresolved observations

- UnknownPolicyHook could not be resolved to a graph node.

## Diagnostics

_None._

## Analysis limitations

- F9.1 foundation fixture — records are manually constructed, not auto-extracted.
- Static analysis does not prove runtime authorization or test passage.
