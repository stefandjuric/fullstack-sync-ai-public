# Iteration 5.2a — API graph population

`buildDependencyGraph` turns matches from `evaluateCalls` into an `@fssync/graph`. It does not scan again, and it does not read imports, functions, or React components. The CLI report and the four MCP tools are unchanged. `scanProject` still returns the same `ScanReport`.

## Architecture

`ScanReport` keeps a call's method, path, file, and `matched` flag. It does not keep which OpenAPI operation won. That identity is already on `EvaluatedCall.operations`, as `METHOD /route` strings produced by `evaluateCalls`. The builder reads those strings. It does not call `pathsMatch`.

```text
DetectedCall[] + ApiContract
        │
        ▼
  evaluateCalls
        │
        ▼
  EvaluatedCall[]  ──► buildDependencyGraph ──► DependencyGraph
        │                      │
        │                      └─ omissions for calls that are not a unique match
        ▼
    ScanReport                 (not modified)
```

The function lives in `@fssync/core` because that package already owns the match result. `@fssync/graph` stays a generic graph and does not import the scanner.

## Scanner-to-graph mapping

An edge is added only when `matched` is true and `operations` has exactly one entry.

| Scan result                                          | Graph                                                      |
| ---------------------------------------------------- | ---------------------------------------------------------- |
| One matched operation                                | `API_OPERATION` node, `API_CALL` node, `CONSUMES_API` edge |
| Two or more operations                               | Omission `ambiguous`. No edge.                             |
| `UNRESOLVED_CALL`, or the call is unresolved         | Omission `unresolved`                                      |
| `ENDPOINT_NOT_FOUND`                                 | Omission `missing-endpoint`                                |
| `HTTP_METHOD_MISMATCH`                               | Omission `method-mismatch`                                 |
| Any other non-match, including a partial alternative | Omission `unmatched`                                       |
| Absolute path, `..`, or an empty path segment        | Omission `unsafe-path`. The path is not copied.            |

A matched call can still have request or response findings. Those findings do not remove the edge. The match is what the edge claims, not that the payload is valid.

Stored direction: `API_OPERATION → API_CALL`. The call depends on the operation. `getTransitiveDependents(operationId)` lists the calls. `getDirectDependencies(callId)` is the operation.

## Node IDs

Operation id: `operation:{METHOD} {route}`

The method is uppercased and must be one of the HTTP methods the OpenAPI parser accepts. The route is the contract path after the first space. Parameter names are not rewritten. A route that does not start with `/` is not turned into an edge.

Call id:

```text
call:{file}:{line}:{column}:{METHOD} {route}:{client}:{confidence}:{sourceMethod}:{sourcePath}
```

`sourceMethod` and `sourcePath` are the call's own values. They are empty when the call does not have that value. `\` becomes `/`. A leading `./` is removed. The path must not be absolute and must not contain `..` or an empty segment. Line and column must be integers greater than or equal to 1.

Records with the same id and the same node value are one call. Their evidence strings are combined and sorted, so input order does not choose which string survives. Records that share an id but not a node value are omitted with `id-collision`. The builder does not append `~2` or `~3`. Those suffixes would change when the input is reversed, and they are not present in the scan evidence.

`toJSON` sorts nodes and edges. Reversing or shuffling the same matches produces the same JSON.

## Bookmark call

`ContentPage.tsx` contains one call:

```ts
await api(`/api/example/bookmarks/${content.data.id}`, { method: next ? 'POST' : 'DELETE' });
```

`api` forwards that options object to `fetch`. The method expression is a conditional of two string literals, so the analyzer records one call with the finite set `POST` and `DELETE`. It is not two call sites, and it is not an unknown method. Both methods exist on `/api/example/bookmarks/{contentId}`. `evaluateCalls` therefore reports a match to both operations. The runtime value of `next` is not in the source, so neither operation is the unique match. The graph omits the call as `ambiguous` and does not choose one.

## Evidence

Each `CONSUMES_API` edge carries:

- `operation {METHOD} {route}`
- `call {file}:{line}:{column}`
- `match {resolution}` from the evaluated call
- scanner evidence strings that are not absolute paths

The edge confidence is the call's confidence. Identical calls contribute one edge. Their scanner evidence is combined and sorted. Nothing is added that the evaluated calls did not already contain, except the operation, location, and match labels.

## Determinism

The builder copies operation lists before sorting them. It does not write the evaluated objects. Omissions are sorted and identical ones are collapsed. Node and edge order in JSON does not follow input order.

## Limitations

- There is no edge unless `evaluateCalls` already selected one operation.
- A call whose alternatives disagree is omitted, even when `matched` is true because every alternative matched a different operation. The bookmark toggle is that case: `POST` and `DELETE` are both real operations.
- Call ids do not use an occurrence counter. Two different calls that the id fields cannot separate are reported as `id-collision` and left out of the graph.
- A partial call, where some alternatives matched and some did not, is omitted.
- The graph has no import, function, hook, component, or DTO nodes.
- `ScanReport` alone is not enough input, because it dropped the operation identity.
- The builder is not called by the CLI or the MCP server.

## Example

```ts
const graph = buildDependencyGraph(matches).graph;
graph.findShortestDependencyPath(
  'operation:GET /api/orders',
  'call:apps/web/src/api.ts:10:4:GET /api/orders:fetch:high:GET:/api/orders',
);
// [
//   'operation:GET /api/orders',
//   'call:apps/web/src/api.ts:10:4:GET /api/orders:fetch:high:GET:/api/orders',
// ]
```

Two calls of that operation show up together from `getTransitiveDependents('operation:GET /api/orders')`, sorted by call id.

## Next step — iteration 5.2b

Add nodes for files, functions, hooks, and components only where the analyzer can already name them without guessing. Connect those nodes to the `API_CALL` nodes from this iteration. Do not add an MCP tool until that graph is produced from a scan the same way this one is.
