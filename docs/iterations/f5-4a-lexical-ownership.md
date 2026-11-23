# Iteration 5.4a — Lexical ownership and impact precision

Graph schema `1.1.0`. This slice adds `ENCLOSED_BY` and a `relation` argument on `get_change_impact`. It does not infer that a framework runs a callback, and it does not change `CALLS`.

The reference consumer is Synprivx `a08abb2`, read through `/tmp/example-eval-app-z33-fssync.config.json` and `/tmp/example-eval-app-z27-openapi.json`. Synprivx was not modified.

## Root cause

`get_change_impact` treated every outgoing edge as one walk. `IMPORTS` means "this module imports that declaration." From a helper such as `getIdea`, that edge climbs `IdeaPage.tsx` → `App.tsx` → `main.tsx`. The named component was missing for a different reason: `queryFn` is the enclosing declaration of the call, and nothing recorded that `queryFn` sits inside `IdeaPage`.

A call, a JSX tag, an import, and lexical containment answer different questions. One unlabeled walk mixed them.

## Edge

Stored direction stays dependency → dependent. `ENCLOSED_BY` is stored as inner declaration → nearest enclosing function, hook, or component. Read it as "source is enclosed by target." Impact follows that edge, so the owner is a dependent of the inner declaration.

The owner is chosen from TypeScript spans already represented as functions, hooks, or components. The smallest strictly containing span wins. A declaration with no such owner does not get an edge to its module. The edge is not a self-loop. One pair is stored once. Evidence is the inner span and the owner:

```text
lexical apps/web/src/features/content/IdeaPage.tsx:35:14-35:35
owner REACT_COMPONENT IdeaPage apps/web/src/features/content/IdeaPage.tsx:23:1
```

`CALLS` is unchanged. A nested hook call remains `USES_HOOK`. Containment does not mean the inner declaration runs.

## Relation modes

`get_change_impact` takes `relation`:

| Relation   | Edges the walk may cross                                                     |
| ---------- | ---------------------------------------------------------------------------- |
| `semantic` | `CONSUMES_API`, `CALLS`, `USES_HOOK`, `RENDERS`, `REFERENCES`, `ENCLOSED_BY` |
| `module`   | `IMPORTS`                                                                    |
| `all`      | every supported edge type                                                    |

`all` is the default, so existing callers keep today's walk plus any new enclosure edges. `edgeType` still filters the walk. When both are set, an edge must belong to the relation and have that type. The intersection can be empty. The walk does not then continue through another relation. A module walk from an operation with no outgoing `IMPORTS` edge returns no dependents.

`CALLS` and `USES_HOOK` are function calls. `ENCLOSED_BY` is lexical containment. `RENDERS` is JSX. `IMPORTS` is import reachability. The result note still says reachability is not runtime execution and is not confirmed breakage.

## Backward compatibility

`relation` defaults to `all`. Pagination, depth, shortest paths, cycle protection, and the output cap are unchanged. `nodeType` still filters after the walk.

Graph schema `1.1.0` does not accept a `1.0.0` document. `fromJSON` rejects it, including a `1.0.0` document that has no `ENCLOSED_BY` edge. The edge vocabulary changed, and there is no migrator. That incompatibility is intentional.

The CLI does not write a dependency graph. Scan reports stay on report schema `1.1.0` and do not embed one. The MCP server keeps one graph in process memory. A new process starts with an empty cache. The cache is reused only when the config, OpenAPI file, tsconfig, and scanned frontend bytes match, and that snapshot was built by the same process at schema `1.1.0`. Restarting the server rebuilds the graph. There is no saved `1.0.0` cache to invalidate.

Iteration records for 5.1 through 5.3b still say schema `1.0.0`. Those records describe the schema at the time.

## Synprivx evidence

Scan: 48 calls, 46 matched, 2 unresolved, 0 errors, 2 warnings. The two warnings are still the dynamic admin URLs.

Graph: 356 nodes, unchanged from the reproduced baseline. 885 edges, of which 97 are new `ENCLOSED_BY` edges. `CALLS` stays 245. `IMPORTS` stays 330. `RENDERS` stays 138. Diagnostics stay 115. `TEST` and `DTO` stay 0.

Scan duration 2186 ms. Graph build 4086 ms. Later impact queries on the cached graph were under 2 ms. A semantic impact page for `GET /api/ideas/{cardId}` was 32291 bytes. The `all` page for the same node was 34542 bytes. Both include the 115 diagnostics.

### `GET /api/ideas/{cardId}`

Before, the only walk was the import climb. `queryFn` was a dependent. `IdeaPage` was not. `IdeaPage.tsx`, `App.tsx`, and `main.tsx` were.

Semantic walk now:

```text
GET /api/ideas/{cardId}
  CONSUMES_API  API call publicContent.ts:62
  CALLS         getIdea
  CALLS         queryFn IdeaPage.tsx:35
  ENCLOSED_BY   IdeaPage
  RENDERS       App
  RENDERS       main.tsx          (<App /> at module scope)
```

`IdeaPage.tsx` and `App.tsx` modules are not on this walk. Those files were import-only dependents. `main.tsx` remains because the file renders `<App />`, and the JSX is not inside a function, so the render target is the module. That step is `RENDERS`, with evidence `jsx App`.

`all` keeps the previous six nodes and adds `IdeaPage` and `App`. The shortest path to `main.tsx` is still the import chain, at distance 5. The render path is longer, so `all` does not use it for `main.tsx`.

`module` from the operation returns nothing. `module` from `getIdea` returns only:

```text
getIdea IMPORTS IdeaPage.tsx IMPORTS App.tsx IMPORTS main.tsx
```

### `GET /api/content/{slug}`

Same shape. Semantic edges reach `getContent`, `queryFn` at `ContentPage.tsx:56`, `ContentPage` through `ENCLOSED_BY`, `App` through `RENDERS`, and `main.tsx` through module-scoped `<App />`. The content page module and the `App.tsx` module are absent from the semantic walk and present in `all`.

### `GET /api/feed`

Semantic reaches both call sites and the named owners that the spans support:

- `ExplorePage.tsx` `queryFn` is `ENCLOSED_BY` `ExplorePage`. `App` renders `ExplorePage`.
- `HomePage.tsx` `queryFn` is `ENCLOSED_BY` `useHomeFeed`. `HomePage` then uses that hook (`USES_HOOK`). The component is not treated as the nearest owner of the callback.

`all` keeps the previous feed dependents, including the `HomePage.tsx` module import, and adds `ExplorePage`, `useHomeFeed`, `HomePage`, and `App`.

## Measured comparison

|                                  | Reproduced baseline |        5.4a |
| -------------------------------- | ------------------: | ----------: |
| API calls / matched / unresolved |         48 / 46 / 2 | 48 / 46 / 2 |
| Errors / warnings                |               0 / 2 |       0 / 2 |
| Nodes                            |                 356 |         356 |
| Edges                            |                 788 |         885 |
| `ENCLOSED_BY`                    |                   0 |          97 |
| Diagnostics                      |                 115 |         115 |
| Scan                             |             2277 ms |     2186 ms |
| Graph build                      |             5963 ms |     4086 ms |

Node and edge counts other than `ENCLOSED_BY` match the baseline. The build-time difference is a fresh run, not a second graph algorithm.

## Known limitations

- Only represented functions, hooks, and components participate. An anonymous callback that is not assigned a name is not a node and has no owner edge.
- The owner is the nearest span. `queryFn` inside `useHomeFeed` does not point directly at `HomePage`.
- Module-scoped JSX makes the file module a `RENDERS` dependent. Semantic mode can still list `main.tsx`. It lists it because of `<App />`, not because `main.tsx` imports `App`.
- In `all`, the shorter import path wins for `main.tsx`, so enclosure is not the evidence on that path.
- `relation` defaults to `all`.
- Zustand selectors, TanStack Query execution, dynamic admin URLs, DTO nodes, and test nodes are unchanged.

## Later retrieval and test intelligence

Semantic paths are the useful context for a named screen: helper, callback, component, and the JSX parent. Import paths are a separate file-level index and should not be retrieved as if they were callers. `ENCLOSED_BY` is a containment fact a later index can store beside a chunk. It is not a statement that the callback ran.

Test files are still excluded, so this graph cannot attach a test to `IdeaPage`. When a later iteration scans tests, the same owner edge can connect a nested test callback to its test or page without inventing a runtime result. DTO links are still absent, so a schema chunk cannot yet be retrieved from a component through `USES_DTO`.
