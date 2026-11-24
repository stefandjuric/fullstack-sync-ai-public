# F6.2 — Budget-retention baseline

The retrieval algorithm is the F6.1 algorithm. This iteration does not change ranking, traversal, or the order in which the character budget drops items. It records what that order keeps.

Structural proximity is graph distance from the seed. Task relevance is an independent label: an API operation, a diagnostic, or another node that a completed Synprivx investigation already verified. A node can be close and irrelevant. A relevant operation can be several edges away.

## SavedPage observation

The user-level Cursor MCP server `user-fullstack-sync-ai` answered `get_task_context` for Synprivx at `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`. The contract was `/tmp/example-eval-app-z27-fssync.config.json`, the verified Z2.7 OpenAPI file. The request was the exact symbol `SavedPage` in `apps/web/src/features/bookmarks/SavedPage.tsx`, direction `dependencies`, relation `semantic`, `maxDepth` 4.

The same walk contains 59 nodes. Twelve more nodes sit past the depth bound at every budget. `descriptionUsedForRetrieval` was `false`. The global diagnostic count is 92. Twenty-one diagnostics are in the files of those 59 nodes.

The uncapped envelope is 119,772 characters. It is not budget-truncated. It contains four operation contracts, all of the bookmark list and delete operations:

- `GET /api/example/bookmarks` at distance 3
- `GET /api/card-bookmarks` at distance 3
- `DELETE /api/example/bookmarks/{contentId}` at distance 4
- `DELETE /api/card-bookmarks/{cardId}` at distance 4

The two list calls are distance 2. `flattenUnique` is distance 1. `claimRemoval`, `releaseRemoval`, `takePagedItem`, and `restorePagedItem` are distance 3. The 21 task-scoped diagnostics include nine unresolved-local diagnostics in `SavedPage.tsx` and `savedLibrary.ts`. The other twelve are framework or external diagnostics on files reached through a nearby render or hook, including `auth.ts` through `useAuth` and `BookCover.tsx` through the card render chain.

| Character budget | Characters | Nodes | Omitted nodes | Omitted relationships | Returned diagnostics | Returned operations |
| ---------------: | ---------: | ----: | ------------: | --------------------: | -------------------: | ------------------: |
|             8000 |       7696 |     5 |            54 |                    54 |                    0 |                   0 |
|            16000 |      14776 |    10 |            49 |                    49 |                    0 |                   0 |
|            32000 |      31839 |    21 |            38 |                    38 |                    0 |                   0 |
|           262144 |     119772 |    59 |             0 |                     0 |                   21 |                   4 |

The 16,000-character row is the live verification. Ten plus 49 is 59, so those omissions are budget omissions inside the depth bound, not the 12 nodes past it.

At 8,000 and 16,000 characters the envelope keeps distance-1 renders and local helpers: `ContentCard`, `Button`, `Library`, `IdeaBookmarkCard`, and, at 16,000, `flattenUnique` plus one `queryFn`. It does not keep either list call or any operation contract. At 32,000 characters the two list calls appear, and the operation contracts still do not. Diagnostics are absent at all three tight budgets because the budget drops diagnostics before it drops nodes. The relevant unresolved calls in `savedLibrary.ts` therefore leave before the nearby `Button` does.

That is the baseline. Proximity is not relevance. The bookmark operations and the task-scoped diagnostics are in the uncapped walk, and the current budget order removes them while leaving rendered children. A later change to that order has to beat this table. This document does not claim a better order, a token saving, or a retrieval-accuracy score.
