# Iteration 5.3b — Read-only change impact

`get_change_impact` answers which graph nodes statically depend on a starting node. It uses the graph and cache built for `get_dependency_graph`. It does not parse the frontend a second way, and it does not claim that a dependent runs at runtime or will break if the starting node changes.

## Tool

Required input: `projectPath`, `nodeId`.

Optional input: `configPath`, `maxDepth` (1–20, default 5), `nodeType`, `edgeType`, `offset` (default 0), `limit` (1–100, default 50).

`nodeId` is a graph id such as `operation:GET /api/feed`. An unknown id returns `found: false` and an empty impact list. A depth of 0, a limit of 0, or an unknown enum is an error.

The success payload does not include the project directory. File paths on impacted nodes are project-relative.

## Traversal

Stored edges point from the dependency to the dependent. The walk follows outgoing edges:

```text
API_OPERATION → API_CALL → FUNCTION → REACT_COMPONENT
```

The algorithm is BFS from `@fssync/graph`. Neighbor ids are sorted, so the order does not depend on insertion. Each node is recorded once, at its shortest distance. A cycle cannot extend the walk or repeat the start node. When two shortest paths diverge, the smaller target id is kept. When several edges share the same source and target, the path uses the first edge after sorting by type and evidence. `REFERENCES` stays `REFERENCES`.

`edgeType` constrains the walk. A `CALLS` filter does not cross a `CONSUMES_API` edge, and the reverse is also true. `nodeType` filters the returned nodes after the walk. Intermediate nodes of other types remain in the evidence path.

`maxDepth` counts edges. The default of 5 avoids returning the whole graph. `boundedByDepth` is true when a visited node still had an eligible edge past that depth. `traversedCount` is every dependent reached before the node-type filter. `impactedCount` is the filtered total. The page is a slice of that filtered list, in BFS order. `pagination.truncated` is true when the page omits nodes. A returned path is complete: its node count is `distance + 1`. A page that does not fit in the 256 KiB cap is rejected. Paths are not shortened in place.

The payload includes the API omissions and structural diagnostics for the project. Those lists are the unresolved boundaries. An ambiguous call stays an omission and is not an impacted node.

Every result carries this note:

> These nodes are statically reachable by following dependency edges. Reachability does not mean the code runs at runtime, and it does not mean a change will break the dependent.

## Example

```json
{
  "projectPath": "/absolute/path/to/project",
  "nodeId": "operation:GET /api/items",
  "maxDepth": 5,
  "nodeType": "FUNCTION",
  "limit": 50
}
```

```json
{
  "ok": true,
  "found": true,
  "schemaVersion": "1.0.0",
  "cached": true,
  "edgeTypeConstrainsTraversal": true,
  "nodeTypeFiltersResultsOnly": true,
  "boundedByDepth": false,
  "traversedCount": 3,
  "impactedCount": 1,
  "impacted": [
    {
      "id": "function:web/src/api.ts:1:17:load",
      "type": "FUNCTION",
      "name": "load",
      "distance": 2,
      "path": [
        { "id": "operation:GET /api/items", "type": "API_OPERATION", "name": "GET /api/items" },
        { "id": "call:items", "type": "API_CALL", "name": "GET /api/items" },
        { "id": "function:web/src/api.ts:1:17:load", "type": "FUNCTION", "name": "load" }
      ],
      "edges": [
        { "type": "CONSUMES_API", "evidence": ["consumes"] },
        { "type": "CALLS", "evidence": ["enclosing load"] }
      ]
    }
  ],
  "pagination": { "offset": 0, "limit": 50, "returned": 1, "omitted": 0, "truncated": false }
}
```

## Performance

The impact query reuses the graph cache. On Synprivx the graph build took 5353 ms. Each of the impact queries below then took under 1 ms of walk time, and the tool call took about 4 ms.

## Synprivx

Read-only run at `e1593f4`. The directory was not modified. Each query used `maxDepth` 8 and `limit` 100. `boundedByDepth` was false for all three.

### `operation:GET /api/feed`

4 impacted nodes. Two calls and the `queryFn` arrows that contain them:

```text
API_OPERATION GET /api/feed
  --CONSUMES_API--> API_CALL apps/web/src/features/explore/ExplorePage.tsx:28
  --CALLS--> FUNCTION queryFn apps/web/src/features/explore/ExplorePage.tsx:21

API_OPERATION GET /api/feed
  --CONSUMES_API--> API_CALL apps/web/src/features/feed/HomePage.tsx:18
  --CALLS--> FUNCTION queryFn apps/web/src/features/feed/HomePage.tsx:15
```

The walk does not continue to `useFeed` or `HomePage`. Nothing in the graph calls `queryFn`. The tool does not infer that React Query runs it.

### `operation:POST /api/auth/login`

2 impacted nodes:

```text
API_OPERATION POST /api/auth/login
  --CONSUMES_API--> API_CALL apps/web/src/stores/auth.ts:34
  --CALLS--> FUNCTION login apps/web/src/stores/auth.ts:33
```

`LoginPage` is not a dependent. `const login = useAuth((state) => state.login)` does not resolve to the store method. That call remains an `unresolved-callee` diagnostic. The response still carries all 67 structural diagnostics and the 3 API omissions, including the ambiguous bookmark call, which is not given an impact path.

### `operation:POST /api/admin/content`

5 impacted nodes:

```text
API_OPERATION POST /api/admin/content
  --CONSUMES_API--> API_CALL apps/web/src/features/admin/ContentEditorPage.tsx:94
  --CALLS--> FUNCTION persist apps/web/src/features/admin/ContentEditorPage.tsx:91
  --CALLS--> FUNCTION mutationFn
```

Three `mutationFn` arrows, at lines 100, 110, and 125 of `ContentEditorPage.tsx`, call `persist`. `ContentEditorPage` itself is not a dependent. The graph does not record the component calling those arrows, and it does not infer that React Query runs `mutationFn`.

## Known limitations

- A selector or a framework callback is not a dependent unless a static edge already exists.
- `nodeType` can hide a node that the walk crossed. The evidence path of a later node still shows it.
- `edgeType` can hide a dependent that is only reachable through another edge type. `boundedByDepth` stays false in that case because those edges were not eligible.
- Default depth and page size omit dependents beyond the bound. `boundedByDepth` and `pagination.truncated` say so.
- Impact does not rank risk and does not suggest a patch.

## Next step

A later graph edge can record that a component lexically encloses a nested function, with a type other than `CALLS`. Impact could then show `ContentEditorPage` around `mutationFn` without treating React Query or Zustand as an executor.
