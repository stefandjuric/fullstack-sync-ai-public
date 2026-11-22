# Iteration 5.1 — dependency graph core

`@fssync/graph` is an in-memory directed graph. It does not read source files, compare a contract, or add an MCP tool. The CLI, the scanner, and the four existing MCP tools behave as they did in iteration 4.

The package has no runtime dependencies. Vitest resolves `@fssync/graph` to `packages/graph/src/index.ts`, the same way the other workspace packages are tested.

## Architecture

The scan pipeline is unchanged:

```text
OpenAPI JSON ──► @fssync/openapi ──► ApiContract
frontend .ts/.tsx ──► @fssync/react-analyzer ──► DetectedCall[]
                              │
                              ▼
                       @fssync/core compare ──► ScanReport
                              │
              ┌───────────────┴───────────────┐
              ▼                               ▼
     @fssync/reporter / CLI            @fssync/mcp-server
```

`@fssync/graph` sits beside that pipeline. Nothing in `scanProject` calls it yet. Iteration 5.2 can build a graph from a `ScanReport` and an `ApiContract` without changing this storage layer.

```text
packages/graph/src
  types.ts       node, edge, and JSON shapes
  validate.ts    structural checks and copies
  traverse.ts    iterative BFS, DFS, shortest path, cycles
  graph.ts       adjacency lists and the public graph object
  index.ts       package exports
```

## Graph data model

Schema version: `1.0.0` (`GRAPH_SCHEMA_VERSION`).

Node types: `API_OPERATION`, `DTO`, `API_CALL`, `FUNCTION`, `REACT_HOOK`, `REACT_COMPONENT`, `MODULE`, `TEST`.

Edge types: `DEPENDS_ON`, `CALLS`, `IMPORTS`, `CONSUMES_API`, `USES_HOOK`, `USES_DTO`.

Every node has a stable caller-supplied `id`, a `type`, and a display `name`. `filePath`, `location` (`line` and `column`, both 1-based), and `metadata` are optional. Metadata is JSON data only: strings, finite numbers, booleans, null, arrays, and plain objects. Keys are sorted. Empty metadata is omitted. Nesting deeper than 32 containers is rejected. Keys named `__proto__`, `constructor`, or `prototype` are rejected.

Every edge has `source`, `target`, and `type`. `evidence` (a list of strings) and `confidence` (`high`, `medium`, or `low`) are optional. Empty evidence is omitted.

The graph does not generate ids and does not read the file path. The id is the caller's stable key.

## Edge direction

One stored direction:

**`source → target` means `target` depends on `source`.**

Read the label as **`target <type> source`**, not as `source <type> target`. The arrow is the impact direction. Follow outgoing edges to answer "what depends on this node?"

| Edge type      | Who is `source`     | Who is `target`      | Reading                              |
| -------------- | ------------------- | -------------------- | ------------------------------------ |
| `CONSUMES_API` | the operation       | the call or function | target consumes the source operation |
| `CALLS`        | the callee          | the caller           | target calls source                  |
| `IMPORTS`      | the imported module | the importer         | target imports source                |
| `USES_HOOK`    | the hook            | the component        | target uses the source hook          |
| `USES_DTO`     | the DTO             | the user of that DTO | target uses the source DTO           |
| `DEPENDS_ON`   | the dependency      | the dependent        | target depends on source             |

A self-loop is allowed. It means the node depends on itself.

Impact queries:

- `getDirectDependents` / `getTransitiveDependents` follow outgoing edges.
- `getDirectDependencies` / `getTransitiveDependencies` follow incoming edges.
- `findShortestDependencyPath(from, to)` is the shortest outgoing path. It is the impact path from a dependency to a dependent. The reverse direction returns `null` when there is no outgoing path.

Direct results are unique neighbor ids, sorted by id. A self-loop includes the node itself.

Transitive results are BFS discovery order with the start node removed. A cycle that returns to the start does not put the start back into the list. The visited set is what ends the walk.

`findShortestDependencyPath(id, id)` is `[id]` and does not need a self-loop.

## Duplicate policy

Live updates (`addNode`, `addEdge`):

- Same identity and same value: no-op, return a copy of the stored record.
- Same identity and a different value: throw `GraphError` and keep the stored record.

Node identity is `id`. Edge identity is `(source, target, type)`. Evidence order and confidence are part of the value, so a second edge with the same ends and type but different evidence is a conflict. Two different types between the same ends are two edges. Traversal still visits that neighbor once.

Normalization before compare: metadata keys are sorted, and empty metadata or evidence is dropped. A second add that differs only by key order is the same value.

`fromJSON` is stricter. A repeated node id or a repeated edge identity in one document throws, even when the two copies are equal. The document is malformed. No graph is returned.

An edge whose source or target is absent throws. The failed call does not add the edge.

## Storage

The graph keeps a map of nodes and two adjacency lists of edge records (outgoing and incoming). Each edge object is stored once and referenced from both lists. Outgoing lists are sorted by target id, then edge type. Incoming lists are sorted by source id, then edge type. `getNodes` and `getEdges` sort on read, so insertion order does not change results.

`getNode`, `getNodes`, `getEdges`, and `toJSON` return copies. Metadata and evidence are copied as well. A caller can mutate the returned arrays and objects. The next read still sees the stored graph.

Unknown ids: `getNode` returns `undefined`. Every other query that takes an id throws `GraphError`. An unknown id is not an empty dependency list.

## BFS

`breadthFirst` in `traverse.ts` is iterative. It records the start id in a visited set, then appends unseen neighbors to a queue. The queue is consumed with an index, not `Array.prototype.shift`. Neighbors are visited in the order `neighborsOf` returns. The graph passes sorted ids.

Used for:

- reachability (`getTransitiveDependents`, `getTransitiveDependencies`, which drop the start id)
- shortest unweighted paths

When several paths have the same number of edges, the first time BFS reaches the target is the stable path: at the first difference, the smaller neighbor id was expanded first.

## DFS

Two iterative DFS procedures share the neighbor function and a visited set. Neither one calls itself.

`depthFirst` is recursive preorder on an explicit frame stack. A frame is a node and the index of its next neighbor. The node is marked visited when the frame is created, and the first neighbor is fully explored before the next sibling. A neighbor that is already visited, including a cycle or a self-loop, is skipped.

`findDirectedCycles` is a separate color DFS (`white`, `gray`, `black`) with an explicit path stack. A neighbor that is `gray` is still on the active path, so that edge is a back edge. The cycle is the path from that node back to itself, including a self-loop `[id, id]`. A `black` neighbor is a cross or forward edge and is not another cycle entry. Roots start in sorted id order. The returned cycles are sorted lexicographically.

This reports one cycle per back edge. It does not list every simple cycle in a dense component.

## Complexity

`V` is the node count. `E` is the edge count. `D` is the number of edges already stored on the adjacency list that receives a new edge.

| Operation                                   | Time                                            | Memory                        |
| ------------------------------------------- | ----------------------------------------------- | ----------------------------- |
| `addNode`                                   | O(1) expected, plus copying the node            | O(size of the node)           |
| `addEdge`                                   | O(D) for the sorted insert                      | O(1) extra besides the edge   |
| `getNode`                                   | O(1) expected                                   | O(size of the copy)           |
| `getNodes` / `getEdges` / `toJSON`          | O(V log V + E log E) for the sort, plus copying | O(V + E) for the copy         |
| Direct neighbors                            | O(D)                                            | O(D)                          |
| BFS, DFS, shortest path, transitive queries | O(V + E) in the reachable subgraph              | O(V)                          |
| `detectCycles`                              | O(V + E)                                        | O(V) plus the reported cycles |
| Stored graph                                | —                                               | O(V + E)                      |

The walks allocate their own stacks and queues. A chain of 10,000 nodes is covered by a unit test and does not recurse.

## Public API

```ts
createGraph(): DependencyGraph
fromJSON(input: unknown): DependencyGraph

GRAPH_SCHEMA_VERSION
NODE_TYPES
EDGE_TYPES
GraphError

breadthFirst(startId, neighborsOf)
depthFirst(startId, neighborsOf)
shortestPath(fromId, toId, neighborsOf)
findDirectedCycles(nodeIds, neighborsOf)
```

`DependencyGraph` methods: `addNode`, `addEdge`, `getNode`, `getNodes`, `getEdges`, `getDirectDependents`, `getDirectDependencies`, `getTransitiveDependents`, `getTransitiveDependencies`, `findShortestDependencyPath`, `detectCycles`, `toJSON`.

JSON shape:

```json
{
  "schemaVersion": "1.0.0",
  "nodes": [],
  "edges": []
}
```

`toJSON` emits nodes sorted by id and edges sorted by source, target, then type. Optional fields that were omitted stay omitted. `fromJSON` accepts any order, then validates. It rejects a value that is not a plain object, an unsupported `schemaVersion`, a non-array `nodes` or `edges`, unknown properties, malformed nodes or edges, duplicate ids, duplicate edge keys, and edges that name a missing node. Functions, bigints, and non-finite numbers are not graph data. A string that looks like code is stored as a string and is not evaluated.

## Worked example

`OrdersPage` uses `useOrders`, which calls `ordersApi`, which consumes `GET /api/orders`.

```ts
const graph = createGraph();
graph.addNode({ id: 'op:GET /api/orders', type: 'API_OPERATION', name: 'GET /api/orders' });
graph.addNode({ id: 'fn:ordersApi', type: 'FUNCTION', name: 'ordersApi' });
graph.addNode({ id: 'hook:useOrders', type: 'REACT_HOOK', name: 'useOrders' });
graph.addNode({ id: 'cmp:OrdersPage', type: 'REACT_COMPONENT', name: 'OrdersPage' });

graph.addEdge({ source: 'op:GET /api/orders', target: 'fn:ordersApi', type: 'CONSUMES_API' });
graph.addEdge({ source: 'fn:ordersApi', target: 'hook:useOrders', type: 'CALLS' });
graph.addEdge({ source: 'hook:useOrders', target: 'cmp:OrdersPage', type: 'USES_HOOK' });

graph.getTransitiveDependents('op:GET /api/orders');
// ['fn:ordersApi', 'hook:useOrders', 'cmp:OrdersPage']

graph.findShortestDependencyPath('op:GET /api/orders', 'cmp:OrdersPage');
// ['op:GET /api/orders', 'fn:ordersApi', 'hook:useOrders', 'cmp:OrdersPage']
```

The diagram reads in the stored direction. Each arrow points at the node that depends on the previous one:

```text
GET /api/orders → ordersApi → useOrders → OrdersPage
```

Changing the operation's impact set is that transitive dependent list. `OrdersPage` does not have an outgoing edge to the operation, so the shortest path from the page back to the operation is `null`. The page's dependencies are the incoming walk: `useOrders`, then `ordersApi`, then the operation.

## Test coverage

`packages/graph/src/graph.test.ts` builds small synthetic graphs. It covers an empty graph, a single node, the orders chain, branching, a diamond, a cycle, a self-loop, disconnected nodes, duplicate nodes, duplicate edges, missing endpoints, direct versus transitive results, BFS shortest path, DFS preorder, DFS back-edge cycles, stable order after reversed inserts, a JSON round-trip, invalid documents, prototype keys, metadata depth, mutation isolation, and a 10,000-node chain.

Synprivx was not modified. No fixture under `fixtures/` changed.

## Limitations

- The graph is empty until a caller adds nodes. This iteration does not extract imports, calls, components, or OpenAPI operations from source.
- Cycle detection reports one cycle per DFS back edge, not every simple cycle.
- Paths are unweighted. There is no "more important edge" ranking.
- Multi-edges between the same pair collapse to one neighbor during traversal. The edge records themselves remain.
- Transitive lists omit the start node even when a cycle can return to it. Use `detectCycles` or the direct self-loop result for that fact.
- `fromJSON` rejects duplicate ids that `addNode` would have treated as a no-op.
- The package is not called by `@fssync/core`, the CLI, or the MCP server.

## Next step — iteration 5.2

Build the graph from data the scanner already has. Add an `API_OPERATION` node for each normalized operation and nodes for detected calls whose file, line, and URL are already known. Add a `CONSUMES_API` edge only when the comparison already matched that call. Leave `UNRESOLVED_CALL` out of the graph rather than guessing a target.

Do not add an MCP tool in that step. After a scan can produce a graph, a later read-only tool can answer "what depends on this operation?" from the in-memory graph. That tool should return ids, names, and locations. It should not call an AI provider, write a patch, or modify the scanned project.
