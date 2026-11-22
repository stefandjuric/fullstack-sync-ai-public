# Iteration 5.3a — Read-only MCP dependency graph

`get_dependency_graph` returns one page of the dependency graph that `buildProjectDependencyGraph` already builds. The CLI still returns `ScanReport` only. This tool does not trace the impact of a change.

## Tool

`get_dependency_graph` takes the same `projectPath` and optional `configPath` as `scan_project`. It does not require a previous scan. Relative config paths resolve from the project directory. `.env` and other secret filenames are refused.

The tool is read-only. It does not write a report, modify source, execute the scanned project, open the network, or call an AI provider. Node file paths in the result are project-relative. The success payload does not include the project directory or the config path.

## Input

| Field                                                            | Rule                                                                                                              |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `projectPath`                                                    | Required local directory.                                                                                         |
| `configPath`                                                     | Optional. Defaults to `fssync.config.json` in the project.                                                        |
| `nodeType`                                                       | One of the graph node types, such as `FUNCTION` or `API_CALL`.                                                    |
| `edgeType`                                                       | One of the graph edge types, such as `CALLS` or `CONSUMES_API`.                                                   |
| `nodeId`                                                         | One node id. The page contains that node, when it also matches `nodeType`, and the edges that start or end there. |
| `nodeOffset`, `edgeOffset`, `diagnosticOffset`, `omissionOffset` | Integers from 0 to 1000000. Default 0.                                                                            |
| `nodeLimit`, `edgeLimit`                                         | Integers from 1 to 100. Default 50.                                                                               |
| `diagnosticLimit`, `omissionLimit`                               | Integers from 1 to 200. Default 100.                                                                              |

An unknown enum, a limit of 0, or a negative offset is an error. The previous graph cache is left in place when a request fails.

## Output

The graph schema version is `1.0.0`, the version stored by `@fssync/graph`. That is separate from report schema `1.1.0`.

| Field                      | Meaning                                                                                 |
| -------------------------- | --------------------------------------------------------------------------------------- |
| `nodeCount`, `edgeCount`   | Full graph, before filters.                                                             |
| `nodeCounts`, `edgeCounts` | Full graph, one count for every node type and edge type.                                |
| `linkedCalls`              | Verified API calls attached to a declaration.                                           |
| `nodes`, `edges`           | The requested page, in graph serialization order.                                       |
| `omissions`                | API calls that were not given an `API_CALL` node. Ambiguous matches stay here.          |
| `diagnostics`              | Structural diagnostics and API-link diagnostics. `source` is `structure` or `api-link`. |
| `pagination`               | Offsets, limits, matched counts, returned counts, omitted counts, and `truncated`.      |
| `cached`                   | True when this process reused a graph for the same inputs.                              |
| `analysisDurationMs`       | Time spent building the cached graph.                                                   |

`pagination.truncated` is true when any returned list is shorter than the matched set. The omitted counts say what is missing. A page that does not fit in the 256 KiB tool cap is rejected with an output-limit error. It is not shortened in place.

`nodeFound` is present only when `nodeId` was sent. A missing id returns `nodeFound: false`, empty node and edge lists, and the full graph counts.

Example request:

```json
{
  "projectPath": "/absolute/path/to/project",
  "nodeType": "FUNCTION",
  "edgeType": "CALLS",
  "nodeOffset": 0,
  "nodeLimit": 50,
  "edgeOffset": 0,
  "edgeLimit": 50
}
```

Example response, with the page shortened in this document:

```json
{
  "ok": true,
  "schemaVersion": "1.0.0",
  "cached": false,
  "analysisDurationMs": 12,
  "nodeCount": 4,
  "edgeCount": 2,
  "linkedCalls": 1,
  "nodeCounts": { "FUNCTION": 2, "API_CALL": 1, "API_OPERATION": 1 },
  "edgeCounts": { "CALLS": 1, "CONSUMES_API": 1 },
  "filters": { "nodeType": "FUNCTION", "edgeType": "CALLS", "nodeId": null },
  "nodes": [
    {
      "id": "function:web/src/api.ts:1:17:load",
      "type": "FUNCTION",
      "name": "load",
      "filePath": "web/src/api.ts",
      "location": { "line": 1, "column": 17 }
    }
  ],
  "edges": [],
  "omissions": [],
  "diagnostics": [],
  "pagination": {
    "nodeOffset": 0,
    "nodeLimit": 50,
    "matchedNodes": 2,
    "returnedNodes": 2,
    "omittedNodes": 0,
    "edgeOffset": 0,
    "edgeLimit": 50,
    "matchedEdges": 1,
    "returnedEdges": 1,
    "omittedEdges": 0,
    "diagnosticCount": 0,
    "omissionCount": 0,
    "truncated": false
  }
}
```

The live payload includes a count for every node type and edge type, including zeroes, and the full pagination object.

## Lifecycle

`buildProjectDependencyGraph` uses `resolveScanLayout`, then `analyzeFrontend`, `analyzeStructure`, `evaluateCalls`, and `buildCodeDependencyGraph`. The two frontend parses stay separate, so this tool does not change which calls `scanProject` reports.

The MCP process keeps the last graph for one resolved project and config. The next call reuses it when a SHA-256 of the config, OpenAPI document, tsconfig, and scanned frontend files is unchanged. A content change rebuilds the graph. A timestamp change with the same bytes does not. The scan cache used by `get_findings` is a different object. A new process starts empty.

## Synprivx

Read-only run of `get_dependency_graph` against the existing Synprivx tree at `e1593f4`. The directory was not modified.

| Item                        |  Result |
| --------------------------- | ------: |
| Graph nodes                 |     204 |
| Graph edges                 |     425 |
| `CONSUMES_API`              |      33 |
| Verified API calls attached |      33 |
| API omissions               |       3 |
| First build                 | 5665 ms |
| Cached page                 |    4 ms |

The first tool call took 5694 ms, of which 5665 ms was the graph build. The next page of the same inputs took 4 ms and was served from the process cache. The three omissions are the two unresolved calls and the ambiguous bookmark call. The structural diagnostic list has 67 entries. Paging with `nodeLimit` 100 and `edgeLimit` 100 returns every node and edge: 204 unique nodes and 425 unique edges. The success payload does not contain the absolute project path.

## Known limitations

- A page with `truncated: true` is not the whole filtered set. The omitted counts name the gap.
- The cache can lag by one call if a file changes while a build is reading it. The next call hashes the files again.
- Building a graph parses the frontend twice. Later pages of the same inputs do not.
- A Zustand selector such as `useAuth((state) => state.login)` does not add a `CALLS` edge to the store method.
- Class methods and argument callbacks are still not declarations.
- The graph contains matched API operations only. It does not list the rest of the contract.
- This tool does not follow edges to answer which declarations a change would affect.

## Preparation for 5.3b

A later read-only tool can take a node id and walk dependents from this graph, with the same pagination and the same refusal to invent selector edges. Impact analysis is not part of this tool.
