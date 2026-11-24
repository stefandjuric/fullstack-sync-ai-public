# F6.1 — Deterministic task context

Graph schema stays `1.1.0`. `@fssync/context` is a new workspace package. It consumes a `ProjectGraphSnapshot` and does not scan, read source, or call a model. `get_task_context` is a thin MCP adapter over the graph cache that `get_dependency_graph` and `get_change_impact` already share.

Synprivx was not modified. Its checkpoint stayed `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`.

## Package responsibilities

| Package              | Responsibility                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `@fssync/core`       | Analysis and the snapshot. `edgesForRelation` is the shared relation filter. Symbol spans are attached beside the graph. |
| `@fssync/graph`      | Stores edges and provides BFS. Schema `1.1.0` is unchanged.                                                              |
| `@fssync/context`    | Seed lookup, directed retrieval, ranking, diagnostic scope, and the character budget.                                    |
| `@fssync/mcp-server` | Loads the cached snapshot and the OpenAPI summary, then returns the envelope.                                            |

Symbol spans are start line/column and an exclusive end for functions, hooks, and components. Module spans are not included. They are not fields on `GraphJson`.

## Retrieval

A request names seeds and a direction. The optional `description` is copied onto the envelope after secret and absolute-path redaction. `descriptionUsedForRetrieval` is `false`. This iteration does not parse it.

Seeds:

- `nodeIds`: exact graph ids.
- `symbols`: exact `name`, optionally with a project-relative `file`.
- `files`: every node whose `filePath` is that relative path.
- `operations`: `GET /api/feed` or `{ method, path }`. The id is `operation:METHOD /path`.

One match becomes a traversal seed. Zero matches become a missing seed. Two or more matches become an ambiguous seed: every match is listed, sorted by node id, and none of them is expanded. The response never picks one.

Paths must be project-relative. An absolute path or a `..` segment is rejected, and the error does not echo the rejected path. Evidence strings pass through the existing redactor.

`direction` is required:

- `dependents` follows outgoing edges, the same direction as `get_change_impact`. The caller and the rendering parent are dependents.
- `dependencies` follows incoming edges, toward callees and operations.
- `both` runs each walk and labels every provenance with its direction.

`relation` defaults to `semantic`. That set is `CONSUMES_API`, `CALLS`, `USES_HOOK`, `RENDERS`, `REFERENCES`, and `ENCLOSED_BY`. `IMPORTS` is excluded. `module` and `all` remain available. `edgeType` intersects the relation and does not fall back.

Each seed is a BFS. Depth counts edges. The default is 5 and the maximum is 20. A node is recorded once per seed at its shortest distance. A cycle cannot extend the walk. When several seeds reach one node, the node is kept once and every provenance is kept. `boundedByDepth` is true when a walk still had an edge past `maxDepth`. `unretrievedBeyondDepth` counts nodes that were seen only past that bound. Those two fields are separate from `budgetTruncated`.

The envelope states that reachability is not execution and is not a breakage prediction.

## Diagnostics

Task scope is the files of seeds, ambiguous matches, and nodes reached within `maxDepth`, before the character budget. `excludedByScope` is the global diagnostic count minus that set. The returned `diagnostics` array is narrower: a diagnostic is included only when its file still belongs to a node that survived the budget. Diagnostics that leave because a node was dropped, or because the item itself was dropped, count as `excludedByBudget`. These three exclusion counts plus `returnedCount` add up to `globalCount`.

A returned diagnostic is symbol-owned when a function, hook, or component span of a node that remains in the envelope contains its line and column. The end position is exclusive. The innermost span wins. A diagnostic in a remaining file but outside those spans stays `ownership: "file"`. If the snapshot has no spans, every returned diagnostic stays file-scoped and a limitation says so. An `ownerNodeId` always names a node in the envelope.

`classifications` keeps structural diagnostics of those classes. Omit it to keep every class. `unresolved-local` is not dropped unless the filter says so. Framework and external boundaries can be excluded by omitting them from the filter. API-link diagnostics have no classification; a filter excludes them and counts them in `excludedByClassification`.

`diagnosticSummary` reports the global count and the snapshot's structural counts separately from the task-scoped counts, the returned count, and the counts excluded by scope, classification, or budget.

## Ranking and budget

Nodes sort by role, then distance, then id:

1. Resolved seeds, distance 0.
2. Ambiguous matches, distance 0. They are visible and not expanded.
3. Retrieved nodes, shorter distance first.

Diagnostics sort by classification, then symbol ownership before file ownership, then file, line, column, and detail. The classification order is `unresolved-local`, `unknown`, `unsupported-pattern`, `external-boundary`, `framework-boundary`. Framework boundaries stay in the result when the filter includes them or when no filter is set, and they sort after unresolved project relationships.

`characterBudget` is the maximum JavaScript string length of `JSON.stringify` of the envelope, including metadata, seeds, and the budget field itself. It is not a token count and it is not a byte count. No tokenizer is installed. The reported `serializedCharacters` is that length.

The MCP adapter also measures UTF-8 bytes of the same JSON. The existing 256 KiB cap applies to that byte length independently of `characterBudget`. Multibyte text can pass the character budget and still exceed the byte cap. The fitter then drops whole items until both limits hold. A result that cannot hold the seeds and the omission metadata throws. It is not sliced into invalid JSON.

Items are dropped whole, from the worst rank: diagnostics, then in-scope analysis omissions, then farthest retrieved nodes, then operation summaries. Seeds, ambiguous matches, missing seeds, and the summary counts stay. Dropping a node removes provenance that named it, and a retrieved node left without a complete path is omitted too. Every path id and relationship endpoint in the result names a node that remains. Diagnostics that were only in a dropped file count as excluded by budget. Strings and evidence are not sliced. If a drop does not shrink the JSON, or nothing droppable remains, the call throws and names the minimum size. The MCP tool rejects a character budget above the 256 KiB cap.

Operation summaries on the envelope are method, path, operation id, parameter name/location/required flag, request-body required flag, and response statuses. Full schemas stay on `get_contract_operation`.

## MCP

`get_task_context` uses the existing graph cache. The first call for a project builds the snapshot. A later call with the same config and unchanged files sets `timing.cached` to true and does not analyze again. The other six tools are unchanged. `get_change_impact` still returns the project-wide diagnostic list.

Cursor's connected tool catalog during this iteration still described the older server: graph schema text `1.0.0`, no `relation` argument, and no `get_task_context`. The rebuilt process, checked through the MCP client tests against `apps/mcp-server/dist/main.js`, lists seven tools. Reload the project MCP server before calling the new tool from Cursor. That catalog lag is the same host behavior recorded in Z3.4.

## Synprivx validation

The first measurement used `.local/synprivx/openapi.json` from iteration 1. That file has no `card-bookmarks` operations. It is not the current-contract result. The measurement that replaces it is in [Corrected contract validation](#corrected-contract-validation).

The frontend was read at `08c3d41`. The contract was the existing local file `.local/synprivx/openapi.json`: OpenAPI 3.1.1, 27 paths, 33 operations, saved during iteration 1. It has no `card-bookmarks` paths. The API on port 5080 was not running, and this iteration did not start it or write a new contract.

Cold `buildProjectDependencyGraph`: 6445 ms. A second process measured `analysisDurationMs` 6229. Cached context assembly on that snapshot was 2–11 ms.

|                             | This run |                   Z3.5 record |
| --------------------------- | -------: | ----------------------------: |
| Nodes                       |      375 |                           386 |
| Edges                       |      982 |                           996 |
| Structural diagnostics      |       92 |                            92 |
| `framework-boundary`        |       62 |                            62 |
| `unresolved-local`          |       19 |                            19 |
| `unsupported-pattern`       |       10 |                            10 |
| `external-boundary`         |        1 |                             1 |
| API calls on the graph      |       37 |                   46 detected |
| API operations on the graph |       29 | not published as a node count |

The diagnostic classification totals match the Z3.5 frontend. The smaller node and edge totals follow from the older contract: calls the old document cannot match do not become `API_CALL` nodes.

Representative envelopes, budget 256 KiB, so nothing was budget-truncated:

| Task                                                                                       | Seeds      | Nodes | Returned diagnostics | Excluded by scope | Characters |
| ------------------------------------------------------------------------------------------ | ---------- | ----: | -------------------: | ----------------: | ---------: |
| `ExplorePage` in `ExplorePage.tsx`, dependencies, depth 4                                  | 1 resolved |    67 |                   20 |                72 |     126708 |
| `GET /api/feed`, dependents, depth 6                                                       | 1 resolved |    12 |                   16 |                76 |      34483 |
| `SavedPage` in `SavedPage.tsx`, dependencies, depth 4                                      | 1 resolved |    55 |                   21 |                71 |     108868 |
| `DELETE /api/example/bookmarks/{contentId}`, dependents, depth 6, uncertainty classifications only | 1 resolved |    27 |                   13 |                66 |      80867 |

`ExplorePage` dependencies reached `GET /api/feed`, `GET /api/search`, and `GET /api/categories`. They also reached `BookCover.tsx`, because a `RENDERS` edge points from the child to the parent and the dependency walk follows it. `SavedPage` dependencies reached `GET /api/example/bookmarks`, `DELETE /api/example/bookmarks/{contentId}`, and `savedLibrary.ts`. `GET /api/card-bookmarks` was not an operation in the saved contract, so this run cannot show that edge.

Same snapshot, depth 5, semantic dependents, compared with `analyzeChangeImpact` for the same node. Impact pages include all 92 diagnostics. Context pages do not.

| Start                               | Impact characters | Impact diagnostics | Context characters | Context diagnostics | BookCover diagnostic in context |
| ----------------------------------- | ----------------: | -----------------: | -----------------: | ------------------: | ------------------------------- |
| `GET /api/feed`                     |             43043 |                 92 |              31644 |                  16 | no                              |
| `GET /api/example/bookmarks`                |             36603 |                 92 |              17330 |                   7 | no                              |
| `DELETE /api/example/bookmarks/{contentId}` |             67899 |                 92 |              79284 |                  26 | no                              |

The feed and bookmark-list envelopes are smaller. The delete envelope is larger: scoped diagnostics removed 66 diagnostics, and the copied evidence paths added more text than that saved. These are character counts for three examples. They are not a token saving, a retrieval-accuracy score, or a claim that an agent would do better with the envelope.

`boundedByDepth` was true for the feed and delete walks at depth 5. That is separate from the budget, which did not truncate any of these examples.

Known missing information, unchanged by this package:

- TanStack query keys and `invalidateQueries` are not edges. Home, Explore, and the reader still do not appear as cache dependents of the saved lists.
- Callback parameters such as `idOf` remain diagnostics, not links to the passed function.
- Dynamic `page` and `pageSize` values are not recovered.
- Test files, backend handlers, documentation, and requirements are outside the snapshot.
- The saved contract does not contain the card-bookmark operations.

## Corrected contract validation

F6.1b reviewed the uncommitted implementation. Three defects were fixed. No evidence format was changed.

- A task description was copied without the redaction already applied to evidence. Secrets and absolute machine paths in the description, evidence, diagnostic text, and analysis omissions are now redacted. The description is still not used for retrieval.
- `characterBudget` counted JavaScript characters. Multibyte JSON could pass that budget and the MCP character check while exceeding 256 KiB of UTF-8. The fitter now applies the existing numeric cap as a UTF-8 byte limit as well. A minimum envelope that fits neither limit throws. JSON is not sliced.
- The iteration note said a diagnostic is in scope when its file belongs to a returned node. The summary's task scope is the retrieval set before the budget. The returned list is the nodes that remain. The note now matches that split. Exclusion counts stay disjoint.
- `assemblyDurationMs` previously included two assemblies. It now records one assembly. The envelope is sealed again so that number is part of the returned JSON.

Provenance paths are still copied onto each node. That repeated text is the reason the delete-bookmark envelope can be larger than the raw impact page. It was measured, not redesigned.

The corrected scan uses the Z2.7 contract that Z3.5's frontend still calls. Z3.5 did not regenerate OpenAPI. `/tmp/example-eval-app-z27-openapi.json` is present: OpenAPI 3.1.1, 72,702 bytes, SHA-256 `bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`, 37 operations. The bookmark operations are `GET`, `POST`, and `DELETE` for `/api/example/bookmarks/{contentId}`, the same three for `/api/card-bookmarks/{cardId}`, plus `GET /api/example/bookmarks`, `GET /api/card-bookmarks`, and `GET /api/feed`. The config `/tmp/example-eval-app-z27-fssync.config.json` points at that file and at the Synprivx frontend. Synprivx was not modified. The API on port 5080 was not started.

Cold `buildProjectDependencyGraph` was 4334 ms. A later assembly on that snapshot was 1–3 ms. The snapshot matches the recorded Z3.5 graph size: 386 nodes, 996 edges, 92 diagnostics (62 framework-boundary, 19 unresolved-local, 10 unsupported-pattern, 1 external-boundary).

Depth is 5 and the relation is `semantic`. Page tasks walk dependencies. Operation tasks walk dependents. The uncapped budget is the 256 KiB cap. Nothing at that cap was budget-truncated. ASCII JSON in these examples has equal character and UTF-8 byte counts.

| Task                                             | Nodes | Diagnostics | Excluded by scope | Characters | Depth bound   | BookCover |
| ------------------------------------------------ | ----: | ----------: | ----------------: | ---------: | ------------- | --------- |
| ExplorePage dependencies                         |    70 |          20 |                72 |     136500 | no            | yes       |
| SavedPage dependencies                           |    71 |          21 |                71 |     153303 | yes, 1 beyond | yes       |
| `GET /api/feed` dependents                       |    11 |          16 |                76 |      31448 | yes, 1 beyond | no        |
| `GET /api/example/bookmarks` dependents                  |     6 |           7 |                85 |      16882 | no            | no        |
| `GET /api/card-bookmarks` dependents             |     6 |           7 |                85 |      17311 | no            | no        |
| `DELETE /api/example/bookmarks/{contentId}` dependents   |    25 |          26 |                66 |      78404 | yes, 2 beyond | no        |
| `DELETE /api/card-bookmarks/{cardId}` dependents |    14 |          13 |                79 |      40172 | yes, 1 beyond | no        |

Every seed resolved. None were ambiguous or missing. SavedPage dependencies reach both bookmark lists and both deletes. ExplorePage dependencies reach `GET /api/feed`, `GET /api/search`, `GET /api/categories`, and the content bookmark writes. BookCover is included on the page dependency walks because `RENDERS` points from the child to the parent. It is absent from the operation dependent walks.

Same snapshot, depth 5, semantic dependents, compared with `analyzeChangeImpact` for the same node. Impact pages include all 92 diagnostics. Context pages do not. Context node counts are the impacted nodes plus the seed.

| Start                                 | Impact characters | Impact diagnostics | Context characters | Context diagnostics | Provenance characters |
| ------------------------------------- | ----------------: | -----------------: | -----------------: | ------------------: | --------------------: |
| `GET /api/feed`                       |             41599 |                 92 |              31448 |                  16 |                 16148 |
| `GET /api/example/bookmarks`                  |             35159 |                 92 |              16882 |                   7 |                  8341 |
| `GET /api/card-bookmarks`             |             35362 |                 92 |              17311 |                   7 |                  8659 |
| `DELETE /api/example/bookmarks/{contentId}`   |             66455 |                 92 |              78404 |                  26 |                 49471 |
| `DELETE /api/card-bookmarks/{cardId}` |             46523 |                 92 |              40172 |                  13 |                 22692 |

The content-delete envelope is larger than its impact page. Its copied provenance is 49,471 characters, about 63% of the envelope, which is more text than the 66 excluded diagnostics remove. The other four envelopes are smaller. These are character counts, not token savings or a retrieval-accuracy score.

Smaller budgets keep the seed and the nearest remaining nodes, drop whole diagnostics first, and report the omission counts. At 8,000 characters the returned diagnostic list is empty for every task above, and `excludedByBudget` names how many were omitted. The 8,000 content-delete envelope still contains `BookmarkButton.tsx` and `SavedPage.tsx`. The 16,000 envelope adds `ContentPage.tsx`. The card-delete envelope keeps `SavedPage.tsx` and `ContentPage.tsx` at 8,000, and adds `IdeaPage.tsx` at 16,000. `GET /api/feed` still fits at 32,000 characters without truncation (31,447 characters). The one-character difference from the uncapped envelope is the shorter budget number, and `budgetTruncated` stays false.

| Task                                  | 32,000 nodes / diagnostics / truncated | 16,000       | 8,000       |
| ------------------------------------- | -------------------------------------- | ------------ | ----------- |
| ExplorePage dependencies              | 23 / 0 / yes                           | 11 / 0 / yes | 5 / 0 / yes |
| SavedPage dependencies                | 21 / 0 / yes                           | 10 / 0 / yes | 5 / 0 / yes |
| `GET /api/feed`                       | 11 / 16 / no                           | 7 / 0 / yes  | 3 / 0 / yes |
| `GET /api/example/bookmarks`                  | 6 / 7 / no                             | 6 / 4 / yes  | 3 / 0 / yes |
| `GET /api/card-bookmarks`             | 6 / 7 / no                             | 6 / 3 / yes  | 3 / 0 / yes |
| `DELETE /api/example/bookmarks/{contentId}`   | 13 / 0 / yes                           | 7 / 0 / yes  | 3 / 0 / yes |
| `DELETE /api/card-bookmarks/{cardId}` | 12 / 0 / yes                           | 7 / 0 / yes  | 3 / 0 / yes |

## Concepts this iteration implements

The task is an explicit query: seeds, direction, depth, and filters. It is not a prompt. Lookup refuses to silently link an ambiguous name. Retrieval is a bounded walk over edges the analyzer already proved, with the direction written on each path. File scope and classification are filters over existing diagnostics, and symbol ownership is claimed only from a span. Ranking is a published sort, not a model score. The budget is a measured character length, and every exclusion is counted. What the snapshot cannot know stays in `limitations` and in the missing-seed list.

Generation, embeddings, and keyword indexes are not part of this step. F6.2 is the evaluation harness that can compare this envelope with raw MCP pages on frozen labels.

## Deferred

- BM25, embeddings, vector storage, and hybrid fusion.
- LLM parsing of the task description.
- TanStack cache edges, callback dataflow, backend analysis, and test scanning.
- Documentation or requirements generation.
- A tokenizer, and any claim of token savings.
