# Living Documentation — docs-business-rules-fixture

- **Schema:** 1.0.0
- **Documentation revision:** 2
- **Project id:** `proj:docs-business-rules`
- **Source snapshot:** `docs-business-rules-v1`
- **Graph schema:** 1.1.0
- **Created at:** 1970-01-01T00:00:00.000Z

> Labels: **OBSERVED** = static implementation evidence; **INFERRED** = incomplete/indirect;
> **APPROVED** requirements are normative and never auto-derived from observations;
> **UNRESOLVED/UNKNOWN** must not be treated as proof of absence.

## Feature overview

_No features._

## Observed implementation behavior

### rule:074facd485162958

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

Conditional JSX render gates UI on an expression.

- **Condition:** `custom`   isAdmin
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:e41a3d3d22679b33
- **Limitations:**
  - Conditional render is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:0e14c4923380e946

- **Category:** other
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

UI marks a field read-only based on a conditional expression.

- **Condition:** `falsy` canPublish  !canPublish
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:765f940242b4d3b1
- **Limitations:**
  - Read-only UI is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:1066de54c31eb4c1

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Backend early-return: request.Quantity <= 0

- **Condition:** `equals` request.Quantity 0 request.Quantity <= 0
- **Rejection / alternative:** early-return
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:7f460e415049d06e
- **Limitations:**
  - Static control-flow observation; does not prove all alternate paths.
  - Does not prove runtime exception propagation or HTTP mapping.

### rule:1652d127238ee15b

- **Category:** other
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

UI disables an action based on a conditional expression.

- **Condition:** `custom`   disabled
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:75278aa7ed2a0d8f
- **Limitations:**
  - UI restriction is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:269eafdd42421292

- **Category:** workflow-prerequisite
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Early return guards workflow continuation.

- **Condition:** `falsy` canPublish  !canPublish
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:9094ae8947203f76
- **Limitations:**
  - Client-side guard is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:2e35dad1e3c8e185

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Backend conditional-authorization: entity.OwnerId != User.Identity?.Name

- **Condition:** `not-equals` entity.OwnerId User.Identity?.Name entity.OwnerId != User.Identity?.Name
- **Rejection / alternative:** early-return
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:b074b5a00f580cad
- **Limitations:**
  - Static control-flow observation; does not prove all alternate paths.
  - Does not prove runtime exception propagation or HTTP mapping.

### rule:2e8fcecfc9ac8d24

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

Authorization metadata references named policy without inlined definition.

- **Condition:** `custom`   policies=CanDeleteContent
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:2911138d07960d2d
- **Limitations:**
  - none-static-observation-only
  - Static authorization metadata is not proof of effective runtime security.
  - Named policy definition was not available to the analyzer.

### rule:32005104c0c30357

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.string().min(1)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:4cea7ccf8e69abbf
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:42f0138d65f96726

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Authorization metadata Authorize on PublishController.

- **Condition:** `custom`   roles=Admin
- **Actor:** Admin
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:00fc6bbfd4549d06
- **Limitations:**
  - none-static-observation-only
  - Static authorization metadata is not proof of effective runtime security.

### rule:63cfac3521f66494

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.object({
  title: z.string().min(1).max(120),
  quantity: z.number().min(1).max(100),
})
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:98cf38f7e6f18558
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:74ac4ba75e8d4d2f

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

DTO field ContentEntity.status marked required (declared).

- **Condition:** `custom`   required=true
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:4a5a7699709e37f5
- **Limitations:**
  - Declared DTO/DataAnnotation constraint; request-pipeline enforcement not confirmed.
  - Declared validation/auth metadata without confirmed enforcement wiring.

### rule:7b3846f59fcc64a3

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.string().min(1).max(120)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:87c8d8f549fac71d
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:7c8eacd67c3300db

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.number().min(1).max(100)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:17c6d65d9fd579ee
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:9a0497d57f0a15eb

- **Category:** workflow-prerequisite
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

UI disables an action while a loading/submission flag is true.

- **Condition:** `custom`   loading
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:a0398608e02e08e0
- **Limitations:**
  - UI restriction is not proof of backend enforcement.
  - Loading/submission guards are interaction restrictions, not business invariants.
  - Frontend observation; does not establish backend enforcement.

### rule:a65e3b9b04d4c6b9

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.number().min(1)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:b550eadc272db575
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:bdcd9315e1f7f106

- **Category:** state-transition
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Backend early-return: entity.Status == ContentStatus.Published

- **Condition:** `equals` entity.Status ContentStatus.Published entity.Status == ContentStatus.Published
- **Rejection / alternative:** early-return
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:5f02bafc4f0e5255
- **Limitations:**
  - Static control-flow observation; does not prove all alternate paths.
  - Does not prove runtime exception propagation or HTTP mapping.

### rule:c5880dc600cddd79

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

DTO field PublishRequest.title marked required (declared).

- **Condition:** `custom`   Required
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:935dd9f3e1021431
- **Limitations:**
  - Declared DTO/DataAnnotation constraint; request-pipeline enforcement not confirmed.
  - Declared validation/auth metadata without confirmed enforcement wiring.

### rule:c89073f5ac2c3074

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Early return rejects empty/whitespace input.

- **Condition:** `falsy` title.trim()  !title.trim()
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:91240cd709432953
- **Limitations:**
  - Client-side guard is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:d56d5e67b136e2a3

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

DTO field PublishRequest.quantity marked required (declared).

- **Condition:** `custom`   Range:1:100
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:e22d79737ae19fb8
- **Limitations:**
  - Declared DTO/DataAnnotation constraint; request-pipeline enforcement not confirmed.
  - Declared validation/auth metadata without confirmed enforcement wiring.

### rule:e3c2af1bc800c6d1

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Early return rejects empty/whitespace input.

- **Condition:** `falsy` title.trim()  !title.trim()
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:627d90ed5a178cce
- **Limitations:**
  - Client-side guard is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:efd29ec2c9c50a57

- **Category:** other
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

UI hides an element based on a conditional expression.

- **Condition:** `custom`   hidden
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:309bfe1d01745fc9
- **Limitations:**
  - Hidden UI is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:faf93a3cd52bd953

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Backend early-return: string.IsNullOrWhiteSpace(request.Title)

- **Condition:** `falsy` string.IsNullOrWhiteSpace(request.Title)  string.IsNullOrWhiteSpace(request.Title)
- **Rejection / alternative:** early-return
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:e2ea8065fa00a871
- **Limitations:**
  - Static control-flow observation; does not prove all alternate paths.
  - Does not prove runtime exception propagation or HTTP mapping.

## Inferred / unresolved behavior

### rule:2e0c43cd6ea13f1a

- **Category:** unresolved
- **Classification:** UNRESOLVED
- **Confidence:** unknown
- **Approval:** not-applicable (observations are never approved requirements)

Source comment claims a business rule without executable evidence.

- **Condition:** `custom`   business rule: owners always bypass checks (comment claim — not executable)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:c9db546358c0ab1d
- **Limitations:**
  - Comments are untrusted and do not establish implementation behavior.
  - Frontend observation; does not establish backend enforcement.

## Approved requirements

### req:fixture-no-republish-v1

- **Status:** approved
- **Revision:** 1

Published content must not be published again.

#### Acceptance criteria

- Conflict or equivalent when Status is Published

#### Approval provenance

- **Approved by:** architect@example.com
- **Approved at:** 2026-12-05T00:00:00.000Z
- **Source:** human

#### Related features

- _(none)_

#### Related business rules

- _(none)_

#### Related tests

- _(none)_

## Business rules (all)

### rule:074facd485162958

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

Conditional JSX render gates UI on an expression.

- **Condition:** `custom`   isAdmin
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:e41a3d3d22679b33
- **Limitations:**
  - Conditional render is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:0e14c4923380e946

- **Category:** other
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

UI marks a field read-only based on a conditional expression.

- **Condition:** `falsy` canPublish  !canPublish
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:765f940242b4d3b1
- **Limitations:**
  - Read-only UI is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:1066de54c31eb4c1

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Backend early-return: request.Quantity <= 0

- **Condition:** `equals` request.Quantity 0 request.Quantity <= 0
- **Rejection / alternative:** early-return
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:7f460e415049d06e
- **Limitations:**
  - Static control-flow observation; does not prove all alternate paths.
  - Does not prove runtime exception propagation or HTTP mapping.

### rule:1652d127238ee15b

- **Category:** other
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

UI disables an action based on a conditional expression.

- **Condition:** `custom`   disabled
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:75278aa7ed2a0d8f
- **Limitations:**
  - UI restriction is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:269eafdd42421292

- **Category:** workflow-prerequisite
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Early return guards workflow continuation.

- **Condition:** `falsy` canPublish  !canPublish
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:9094ae8947203f76
- **Limitations:**
  - Client-side guard is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:2e0c43cd6ea13f1a

- **Category:** unresolved
- **Classification:** UNRESOLVED
- **Confidence:** unknown
- **Approval:** not-applicable (observations are never approved requirements)

Source comment claims a business rule without executable evidence.

- **Condition:** `custom`   business rule: owners always bypass checks (comment claim — not executable)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:c9db546358c0ab1d
- **Limitations:**
  - Comments are untrusted and do not establish implementation behavior.
  - Frontend observation; does not establish backend enforcement.

### rule:2e35dad1e3c8e185

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Backend conditional-authorization: entity.OwnerId != User.Identity?.Name

- **Condition:** `not-equals` entity.OwnerId User.Identity?.Name entity.OwnerId != User.Identity?.Name
- **Rejection / alternative:** early-return
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:b074b5a00f580cad
- **Limitations:**
  - Static control-flow observation; does not prove all alternate paths.
  - Does not prove runtime exception propagation or HTTP mapping.

### rule:2e8fcecfc9ac8d24

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

Authorization metadata references named policy without inlined definition.

- **Condition:** `custom`   policies=CanDeleteContent
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:2911138d07960d2d
- **Limitations:**
  - none-static-observation-only
  - Static authorization metadata is not proof of effective runtime security.
  - Named policy definition was not available to the analyzer.

### rule:32005104c0c30357

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.string().min(1)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:4cea7ccf8e69abbf
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:42f0138d65f96726

- **Category:** authorization
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Authorization metadata Authorize on PublishController.

- **Condition:** `custom`   roles=Admin
- **Actor:** Admin
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:00fc6bbfd4549d06
- **Limitations:**
  - none-static-observation-only
  - Static authorization metadata is not proof of effective runtime security.

### rule:63cfac3521f66494

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.object({
  title: z.string().min(1).max(120),
  quantity: z.number().min(1).max(100),
})
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:98cf38f7e6f18558
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:74ac4ba75e8d4d2f

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

DTO field ContentEntity.status marked required (declared).

- **Condition:** `custom`   required=true
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:4a5a7699709e37f5
- **Limitations:**
  - Declared DTO/DataAnnotation constraint; request-pipeline enforcement not confirmed.
  - Declared validation/auth metadata without confirmed enforcement wiring.

### rule:7b3846f59fcc64a3

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.string().min(1).max(120)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:87c8d8f549fac71d
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:7c8eacd67c3300db

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.number().min(1).max(100)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:17c6d65d9fd579ee
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:9a0497d57f0a15eb

- **Category:** workflow-prerequisite
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

UI disables an action while a loading/submission flag is true.

- **Condition:** `custom`   loading
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:a0398608e02e08e0
- **Limitations:**
  - UI restriction is not proof of backend enforcement.
  - Loading/submission guards are interaction restrictions, not business invariants.
  - Frontend observation; does not establish backend enforcement.

### rule:a65e3b9b04d4c6b9

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Zod schema declares a field constraint.

- **Condition:** `custom`   z.number().min(1)
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:b550eadc272db575
- **Limitations:**
  - Schema declaration does not prove runtime parse/enforce unless call sites are linked.
  - Frontend observation; does not establish backend enforcement.

### rule:bdcd9315e1f7f106

- **Category:** state-transition
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Backend early-return: entity.Status == ContentStatus.Published

- **Condition:** `equals` entity.Status ContentStatus.Published entity.Status == ContentStatus.Published
- **Rejection / alternative:** early-return
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:5f02bafc4f0e5255
- **Limitations:**
  - Static control-flow observation; does not prove all alternate paths.
  - Does not prove runtime exception propagation or HTTP mapping.

### rule:c5880dc600cddd79

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

DTO field PublishRequest.title marked required (declared).

- **Condition:** `custom`   Required
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:935dd9f3e1021431
- **Limitations:**
  - Declared DTO/DataAnnotation constraint; request-pipeline enforcement not confirmed.
  - Declared validation/auth metadata without confirmed enforcement wiring.

### rule:c89073f5ac2c3074

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Early return rejects empty/whitespace input.

- **Condition:** `falsy` title.trim()  !title.trim()
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:91240cd709432953
- **Limitations:**
  - Client-side guard is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:d56d5e67b136e2a3

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

DTO field PublishRequest.quantity marked required (declared).

- **Condition:** `custom`   Range:1:100
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:e22d79737ae19fb8
- **Limitations:**
  - Declared DTO/DataAnnotation constraint; request-pipeline enforcement not confirmed.
  - Declared validation/auth metadata without confirmed enforcement wiring.

### rule:e3c2af1bc800c6d1

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Early return rejects empty/whitespace input.

- **Condition:** `falsy` title.trim()  !title.trim()
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:627d90ed5a178cce
- **Limitations:**
  - Client-side guard is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:efd29ec2c9c50a57

- **Category:** other
- **Classification:** OBSERVED
- **Confidence:** medium
- **Approval:** not-applicable (observations are never approved requirements)

UI hides an element based on a conditional expression.

- **Condition:** `custom`   hidden
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:309bfe1d01745fc9
- **Limitations:**
  - Hidden UI is not proof of backend enforcement.
  - Frontend observation; does not establish backend enforcement.

### rule:faf93a3cd52bd953

- **Category:** validation
- **Classification:** OBSERVED
- **Confidence:** high
- **Approval:** not-applicable (observations are never approved requirements)

Backend early-return: string.IsNullOrWhiteSpace(request.Title)

- **Condition:** `falsy` string.IsNullOrWhiteSpace(request.Title)  string.IsNullOrWhiteSpace(request.Title)
- **Rejection / alternative:** early-return
- **Features:**
  - _(none)_
- **Evidence:**
  - ev:e2ea8065fa00a871
- **Limitations:**
  - Static control-flow observation; does not prove all alternate paths.
  - Does not prove runtime exception propagation or HTTP mapping.

## Associated tests

_None._

## Source evidence

- `ev:00fc6bbfd4549d06` (file-span, direct, freshness=current, confidence=high)
  - file: `api/PublishApi.cs`
  - symbol: `PublishController`
  - span: 14:21-14:38
  - contentHash: `dad57c90d7bc2418f7d186ac1bb26562da12350cfa6547b30b44c86461eda256`
  - redacted excerpt (untrusted source data):
    ```
    Authorize roles=[Admin] policies=[]
    ```
- `ev:17c6d65d9fd579ee` (file-span, direct, freshness=current, confidence=high)
  - file: `src/PublishForm.tsx`
  - span: 9:13-9:39
  - contentHash: `6c8e104576c9be536af9627cc79bdfd03c57389150de5e97bb59a48ac8cd500c`
  - redacted excerpt (untrusted source data):
    ```
    z.number().min(1).max(100)
    ```
- `ev:2911138d07960d2d` (file-span, direct, freshness=current, confidence=medium)
  - file: `api/PublishApi.cs`
  - symbol: `IActionResult PublishController.Delete(string id)`
  - span: 37:26-37:32
  - contentHash: `fede46881cc7a21feaab189bf42f73e21fa34c9003cd396e67d61abd6fd0684b`
  - redacted excerpt (untrusted source data):
    ```
    Authorize roles=[] policies=[CanDeleteContent]
    ```
- `ev:309bfe1d01745fc9` (file-span, direct, freshness=current, confidence=medium)
  - file: `src/PublishForm.tsx`
  - symbol: `PublishForm`
  - span: 36:31-36:46
  - contentHash: `b06d7c5c70e830434132012ef37f8fcf41fe47652b355bcc47717043dc26b9e6`
  - redacted excerpt (untrusted source data):
    ```
    hidden={hidden}
    ```
- `ev:4a5a7699709e37f5` (file-span, direct, freshness=current, confidence=medium)
  - file: `api/PublishApi.cs`
  - symbol: `ContentEntity.status`
  - span: 40:21-40:21
  - contentHash: `c0196b665b72ef697422d2869e4e66edf936768b52d39e929b4624ea0f1a20bc`
  - redacted excerpt (untrusted source data):
    ```
    ContentEntity.status required=true validation=[]
    ```
- `ev:4cea7ccf8e69abbf` (file-span, direct, freshness=current, confidence=high)
  - file: `src/PublishForm.tsx`
  - span: 8:10-8:27
  - contentHash: `05cd5a9eb8e22eef6a8bedd6e5c25b175b49a4495f8166df41781d9d923ee00c`
  - redacted excerpt (untrusted source data):
    ```
    z.string().min(1)
    ```
- `ev:5f02bafc4f0e5255` (file-span, direct, freshness=current, confidence=high)
  - file: `api/PublishApi.cs`
  - symbol: `IActionResult PublishController.Publish(string id, PublishRequest request, ContentEntity entity)`
  - span: 28:9-29:50
  - contentHash: `a54d6576282bf9d3fd9487d8f11c00b1c4ceb04b2a3473e725a6289724d75bfe`
  - redacted excerpt (untrusted source data):
    ```
    if (entity.Status == ContentStatus.Published)
    ```
- `ev:627d90ed5a178cce` (file-span, direct, freshness=current, confidence=high)
  - file: `src/PublishForm.tsx`
  - symbol: `PublishForm`
  - span: 25:3-27:4
  - contentHash: `105de3b94b83efe39898c56e42a111af18da95670389c188991710ab1d3d0207`
  - redacted excerpt (untrusted source data):
    ```
    if (!title.trim()) {
    return null;
  }
    ```
- `ev:75278aa7ed2a0d8f` (file-span, direct, freshness=current, confidence=medium)
  - file: `src/PublishForm.tsx`
  - symbol: `PublishForm`
  - span: 32:29-32:48
  - contentHash: `7f7496a9ae2c97dd923a4f2d6437a303bb7a272f65ee014649461656db42d04a`
  - redacted excerpt (untrusted source data):
    ```
    disabled={disabled}
    ```
- `ev:765f940242b4d3b1` (file-span, direct, freshness=current, confidence=medium)
  - file: `src/PublishForm.tsx`
  - symbol: `PublishForm`
  - span: 31:28-31:50
  - contentHash: `c2a3742b8b59c566850787a10303ec39ee146074009a0610f732416450fc251a`
  - redacted excerpt (untrusted source data):
    ```
    readOnly={!canPublish}
    ```
- `ev:77fbc8fc8e45d4ff` (file-span, direct, freshness=current, confidence=high)
  - file: `api/PublishApi.cs`
  - symbol: `backend:endpoint:aspnet-core:api/PublishApi.cs:PublishController.Delete:DELETE`
  - span: 37:26-37:32
  - contentHash: `dad57c90d7bc2418f7d186ac1bb26562da12350cfa6547b30b44c86461eda256`
  - redacted excerpt (untrusted source data):
    ```
    Authorize roles=[Admin] policies=[]
    ```
- `ev:7f460e415049d06e` (file-span, direct, freshness=current, confidence=high)
  - file: `api/PublishApi.cs`
  - symbol: `IActionResult PublishController.Publish(string id, PublishRequest request, ContentEntity entity)`
  - span: 22:9-23:43
  - contentHash: `c3a25b323de9a4e64264c9b2fb0a3db334a336bada44a93942517ffa70b4e6ca`
  - redacted excerpt (untrusted source data):
    ```
    if (request.Quantity <= 0)
    ```
- `ev:87c8d8f549fac71d` (file-span, direct, freshness=current, confidence=high)
  - file: `src/PublishForm.tsx`
  - span: 8:10-8:36
  - contentHash: `a45e49a45bfefabe19ae290d1ace8f00d2cd4332538c519418d54c90635f9798`
  - redacted excerpt (untrusted source data):
    ```
    z.string().min(1).max(120)
    ```
- `ev:9094ae8947203f76` (file-span, direct, freshness=current, confidence=high)
  - file: `src/PublishForm.tsx`
  - symbol: `submitIfReady`
  - span: 48:3-48:33
  - contentHash: `70eab26e04065ffcd3ee0c0af1894da295156cf04d11bb7beaabb271fb2e2ada`
  - redacted excerpt (untrusted source data):
    ```
    if (!canPublish) return false;
    ```
- `ev:91240cd709432953` (file-span, direct, freshness=current, confidence=high)
  - file: `src/PublishForm.tsx`
  - symbol: `submitIfReady`
  - span: 49:3-49:35
  - contentHash: `7134f8db38c31cb264a11eda5a2948a7ffc750543f4a5fcc4335e41a863f2329`
  - redacted excerpt (untrusted source data):
    ```
    if (!title.trim()) return false;
    ```
- `ev:935dd9f3e1021431` (file-span, direct, freshness=current, confidence=medium)
  - file: `api/PublishApi.cs`
  - symbol: `PublishRequest.title`
  - span: 7:15-7:15
  - contentHash: `a94553c79fade895148aaa5864a2db7c66aaabebd745e291767091638ec8044f`
  - redacted excerpt (untrusted source data):
    ```
    PublishRequest.title required=true validation=[Required]
    ```
- `ev:98cf38f7e6f18558` (file-span, direct, freshness=current, confidence=high)
  - file: `src/PublishForm.tsx`
  - span: 7:30-10:3
  - contentHash: `340a8461029e303e6c5c5f49668f3080a299f5da3d076a93e52fb5f9179848b0`
  - redacted excerpt (untrusted source data):
    ```
    z.object({
  title: z.string().min(1).max(120),
  quantity: z.number().min(1).max(100),
})
    ```
- `ev:a0398608e02e08e0` (file-span, direct, freshness=current, confidence=high)
  - file: `src/PublishForm.tsx`
  - symbol: `PublishForm`
  - span: 40:29-40:47
  - contentHash: `57d998783b2168b37c5741b66898be3b94545c44a8ee350eefa83ffa9a30e381`
  - redacted excerpt (untrusted source data):
    ```
    disabled={loading}
    ```
- `ev:ab47553ea3d52c1a` (file-span, direct, freshness=current, confidence=high)
  - file: `api/PublishApi.cs`
  - symbol: `backend:endpoint:aspnet-core:api/PublishApi.cs:PublishController.Publish:POST`
  - span: 17:26-17:33
  - contentHash: `dad57c90d7bc2418f7d186ac1bb26562da12350cfa6547b30b44c86461eda256`
  - redacted excerpt (untrusted source data):
    ```
    Authorize roles=[Admin] policies=[]
    ```
- `ev:b074b5a00f580cad` (file-span, direct, freshness=current, confidence=high)
  - file: `api/PublishApi.cs`
  - symbol: `IActionResult PublishController.Publish(string id, PublishRequest request, ContentEntity entity)`
  - span: 25:9-26:29
  - contentHash: `f63eb45166e620fe8d3bacb6b6f874af82b235f93ffb860854063f8710db77aa`
  - redacted excerpt (untrusted source data):
    ```
    if (entity.OwnerId != User.Identity?.Name)
    ```
- `ev:b550eadc272db575` (file-span, direct, freshness=current, confidence=high)
  - file: `src/PublishForm.tsx`
  - span: 9:13-9:30
  - contentHash: `10be575d8742c09ff11d03cceef6df64c1c019a145958caaf55ec22ddd7acdd2`
  - redacted excerpt (untrusted source data):
    ```
    z.number().min(1)
    ```
- `ev:baf79485ed0ccb7e` (file-span, direct, freshness=current, confidence=medium)
  - file: `api/PublishApi.cs`
  - symbol: `backend:endpoint:aspnet-core:api/PublishApi.cs:PublishController.Delete:DELETE`
  - span: 37:26-37:32
  - contentHash: `fede46881cc7a21feaab189bf42f73e21fa34c9003cd396e67d61abd6fd0684b`
  - redacted excerpt (untrusted source data):
    ```
    Authorize roles=[] policies=[CanDeleteContent]
    ```
- `ev:c9db546358c0ab1d` (file-span, unresolved, freshness=current, confidence=unknown)
  - file: `src/PublishForm.tsx`
  - span: 21:3-21:81
  - contentHash: `2dc48b0cbe0aeb7d420ab8cc754fa8a9a005dbb75c1e2c27884b5171cba3f694`
  - redacted excerpt (untrusted source data):
    ```
    // business rule: owners always bypass checks (comment claim — not executable)
    ```
- `ev:e22d79737ae19fb8` (file-span, direct, freshness=current, confidence=medium)
  - file: `api/PublishApi.cs`
  - symbol: `PublishRequest.quantity`
  - span: 7:15-7:15
  - contentHash: `b2156ae49a75f4052bfe47905c92c952cb0e5e3723a8ca829b8904237912d633`
  - redacted excerpt (untrusted source data):
    ```
    PublishRequest.quantity required=true validation=[Range:1:100]
    ```
- `ev:e2ea8065fa00a871` (file-span, direct, freshness=current, confidence=high)
  - file: `api/PublishApi.cs`
  - symbol: `IActionResult PublishController.Publish(string id, PublishRequest request, ContentEntity entity)`
  - span: 19:9-20:40
  - contentHash: `141a51fc7348c509bf1178a907c2e1854d119f6352d064c851aac0fad0ee0c33`
  - redacted excerpt (untrusted source data):
    ```
    if (string.IsNullOrWhiteSpace(request.Title))
    ```
- `ev:e41a3d3d22679b33` (file-span, direct, freshness=current, confidence=medium)
  - file: `src/PublishForm.tsx`
  - symbol: `PublishForm`
  - span: 35:8-39:8
  - contentHash: `040b8d96b4f5492a63fddfcdfe3184772d549b5b968673d812f43cc5d38a413a`
  - redacted excerpt (untrusted source data):
    ```
    isAdmin && (
        <button type="button" hidden={hidden}>
          Force
        </button>
      )
    ```

## Traceability relationships

- `rel:0688ab85630d370c` rule-supported-by-evidence: `rule:faf93a3cd52bd953` → `ev:e2ea8065fa00a871` (source-backed, high)
- `rel:10d53fb3a18618af` rule-supported-by-evidence: `rule:42f0138d65f96726` → `ev:ab47553ea3d52c1a` (source-backed, high)
- `rel:10e553e02c751f71` rule-supported-by-evidence: `rule:2e8fcecfc9ac8d24` → `ev:2911138d07960d2d` (source-backed, medium)
- `rel:1e5cf2fae24b109a` rule-supported-by-evidence: `rule:269eafdd42421292` → `ev:9094ae8947203f76` (source-backed, high)
- `rel:213646a09ba1a6ec` rule-supported-by-evidence: `rule:2e0c43cd6ea13f1a` → `ev:c9db546358c0ab1d` (unresolved, unknown)
- `rel:240a73e3cf344878` rule-supported-by-evidence: `rule:7c8eacd67c3300db` → `ev:17c6d65d9fd579ee` (source-backed, high)
- `rel:241665673333bb7a` rule-supported-by-evidence: `rule:7b3846f59fcc64a3` → `ev:87c8d8f549fac71d` (source-backed, high)
- `rel:25742a557b0a7b73` rule-supported-by-evidence: `rule:efd29ec2c9c50a57` → `ev:309bfe1d01745fc9` (source-backed, medium)
- `rel:46c493b00fdd2faf` rule-supported-by-evidence: `rule:2e35dad1e3c8e185` → `ev:b074b5a00f580cad` (source-backed, high)
- `rel:4835161a519faf8c` rule-supported-by-evidence: `rule:bdcd9315e1f7f106` → `ev:5f02bafc4f0e5255` (source-backed, high)
- `rel:5e49d166a1804961` rule-supported-by-evidence: `rule:9a0497d57f0a15eb` → `ev:a0398608e02e08e0` (source-backed, high)
- `rel:623912ab66768820` rule-supported-by-evidence: `rule:c5880dc600cddd79` → `ev:935dd9f3e1021431` (source-backed, medium)
- `rel:851cf4b2d38d0d1b` rule-supported-by-evidence: `rule:c89073f5ac2c3074` → `ev:91240cd709432953` (source-backed, high)
- `rel:87d7a93e7aa30ac5` rule-supported-by-evidence: `rule:a65e3b9b04d4c6b9` → `ev:b550eadc272db575` (source-backed, high)
- `rel:89efb1773b177693` rule-supported-by-evidence: `rule:32005104c0c30357` → `ev:4cea7ccf8e69abbf` (source-backed, high)
- `rel:8acdcf5d03e771a9` rule-supported-by-evidence: `rule:63cfac3521f66494` → `ev:98cf38f7e6f18558` (source-backed, high)
- `rel:959a1389e32ceaf4` rule-supported-by-evidence: `rule:1066de54c31eb4c1` → `ev:7f460e415049d06e` (source-backed, high)
- `rel:988fd1d952ad3335` rule-supported-by-evidence: `rule:074facd485162958` → `ev:e41a3d3d22679b33` (source-backed, medium)
- `rel:9f1e2b402ffa5a3e` rule-supported-by-evidence: `rule:42f0138d65f96726` → `ev:00fc6bbfd4549d06` (source-backed, high)
- `rel:ab3b423078de9bae` rule-supported-by-evidence: `rule:0e14c4923380e946` → `ev:765f940242b4d3b1` (source-backed, medium)
- `rel:cc96c7fe7b559415` rule-supported-by-evidence: `rule:2e8fcecfc9ac8d24` → `ev:baf79485ed0ccb7e` (source-backed, medium)
- `rel:ce9a5c7173459a34` rule-supported-by-evidence: `rule:1652d127238ee15b` → `ev:75278aa7ed2a0d8f` (source-backed, medium)
- `rel:d2a8ef4e4a54b7ba` rule-supported-by-evidence: `rule:d56d5e67b136e2a3` → `ev:e22d79737ae19fb8` (source-backed, medium)
- `rel:df9b973c312e395a` rule-supported-by-evidence: `rule:e3c2af1bc800c6d1` → `ev:627d90ed5a178cce` (source-backed, high)
- `rel:e4918c396a381175` rule-supported-by-evidence: `rule:74ac4ba75e8d4d2f` → `ev:4a5a7699709e37f5` (source-backed, medium)
- `rel:e948bd82949c45cb` rule-supported-by-evidence: `rule:42f0138d65f96726` → `ev:77fbc8fc8e45d4ff` (source-backed, high)

## Unresolved observations

- Unresolved comment claim in src/PublishForm.tsx: business rule: owners always bypass checks (comment claim — not executable)

## Diagnostics

_None._

## Analysis limitations

- F9.2 extraction produces observations only; nothing is auto-approved.
- UI restrictions do not establish backend enforcement.
- Declared DTO/EF/auth metadata may lack confirmed enforcement wiring.
- Named authorization policies are not expanded unless definitions are analyzed.
- Static analysis does not prove runtime security, persistence success, or test passage.
