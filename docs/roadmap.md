# Roadmap

Iteration 0 is this repository: a local deterministic scanner, two fixtures, and tests that show each rule. Later iterations stay opt-in and local unless this document is revised.

## Iteration 1 — Synprivx validation

Completed. The record is [iterations/iteration-01-synprivx-validation.md](iterations/iteration-01-synprivx-validation.md).

These static-coverage items were listed here before that pilot and are still open:

- OpenAPI YAML, still without remote `$ref` fetches
- `servers` URL prefixes when they are static
- Required query parameters and request primitive mismatches (string vs number) with the same evidence bar as enums
- More pass-through clients only when the wrapper body is statically visible
- Explicit diagnostics when a file is skipped for size or because it is JavaScript

## Iteration 2 — deep contract analysis

Completed. The record is [iterations/iteration-02-deep-contract-analysis.md](iterations/iteration-02-deep-contract-analysis.md).

Finite HTTP methods and finite route alternatives are compared. Request and response types are walked past the top-level object. Report schema `1.1.0` records full, partial, and unchecked coverage. The Synprivx rescan stayed at zero errors.

Still planned, and still static text only: read ASP.NET Core controller attributes as a second contract source when an OpenAPI document is missing or incomplete. The scanner must not start the .NET project or run its tests.

## Iteration 3 — MCP server

Completed. The record is [iterations/iteration-03-mcp-server.md](iterations/iteration-03-mcp-server.md). How to connect Cursor is [mcp-integration.md](mcp-integration.md).

The server is a stdio adapter over `scanProject`. It does not scan a second time with different rules, and it does not call an AI provider.

## Iteration 4 — Cursor integration and release preparation

Completed. The record is [iterations/iteration-04-cursor-integration.md](iterations/iteration-04-cursor-integration.md).

The project MCP file points at the existing stdio server. The committed example uses a path placeholder. Suggested patches and AI fix suggestions are still not implemented.

## Iteration 5.1 — dependency graph

Completed. The record is [iterations/iteration-05-1-dependency-graph.md](iterations/iteration-05-1-dependency-graph.md).

`@fssync/graph` is an in-memory directed graph. It is not connected to the scanner, the CLI, or the MCP server.

## Iteration 5.2a — API graph population

Completed. The record is [iterations/iteration-05-2a-api-graph-population.md](iterations/iteration-05-2a-api-graph-population.md).

`buildDependencyGraph` adds an `API_OPERATION → API_CALL` edge only when `evaluateCalls` already proved one operation. The CI job below is unchanged.

## Iteration 5.2b — TypeScript dependencies

Completed. The record is [iterations/iteration-05-2b-typescript-dependencies.md](iterations/iteration-05-2b-typescript-dependencies.md).

The graph can include modules, functions, hooks, and components when the TypeScript AST proves the relationship. The CLI does not expose that graph.

## Iteration 5.3a — MCP dependency graph

Completed. The record is [iterations/iteration-05-3a-mcp-graph.md](iterations/iteration-05-3a-mcp-graph.md).

`get_dependency_graph` returns a page of the existing graph.

## Iteration 5.3b — Change impact

Completed. The record is [iterations/iteration-05-3b-change-impact.md](iterations/iteration-05-3b-change-impact.md).

`get_change_impact` lists static dependents of one node. It does not predict runtime execution or breakage.

## Iteration 5.4a — Lexical ownership

Completed. The record is [iterations/f5-4a-lexical-ownership.md](iterations/f5-4a-lexical-ownership.md).

`ENCLOSED_BY` connects an inner declaration to its nearest enclosing declaration. `get_change_impact` can limit the walk to semantic edges or to import edges. The default walk still uses every edge type.

## Iteration 5.4b — Zustand and React callbacks

Completed. The record is [iterations/f5-4b-zustand-callback-intelligence.md](iterations/f5-4b-zustand-callback-intelligence.md).

A named binding of Zustand's imported `create` is a hook. A direct selector records `REFERENCES` to the store action and does not record a call. A named React `useCallback` argument is the callback function.

## Iteration 5.4c — Structural diagnostic intelligence

Completed. The record is [iterations/f5-4c-diagnostic-intelligence.md](iterations/f5-4c-diagnostic-intelligence.md).

A structural diagnostic keeps its original reason and detail. `classification` says whether the missing edge is a verified framework boundary, an external dependency boundary, an unsupported static pattern, an unresolved local relationship, or unknown. The classification does not remove the diagnostic or add a graph edge.

## Evaluation project

Synprivx is the primary real-world project for development and evaluation. Later priorities come from needs observed there. They do not come from speculative feature expansion.

## Planned capabilities

These items are not implemented. None of them is part of the current scanner, CLI, or MCP server.

- Hybrid RAG beyond F6.1. Task-scoped retrieval is implemented in [iterations/f6-1-deterministic-task-context.md](iterations/f6-1-deterministic-task-context.md). Keyword indexing, BM25, embeddings, and vector search are not.
- Documentation Intelligence and documentation drift detection.
- Requirements Intelligence and business-rule traceability.
- Test Intelligence and coverage-gap detection.
- Intelligent generation of unit, integration, and end-to-end tests.
- Git Change Intelligence.
- Consistency checks across code, documentation, requirements, and tests.
- Local-first distribution. The CLI and the MCP server exist. Publishing the packages to npm does not.

## Iteration 5 — CI for a real frontend

The Synprivx pilot itself is iteration 1. What remains from this item is a CI job that fails on error findings, after the unsupported patterns in that report are either analyzed or explicitly allowed.

## F6.1 — deterministic task context

Completed. The record is [iterations/f6-1-deterministic-task-context.md](iterations/f6-1-deterministic-task-context.md).

`@fssync/context` resolves explicit seeds against an existing snapshot, walks dependencies or dependents, and returns a character-budgeted envelope. It does not embed text or parse a free-form task description. This does not replace the explanation step below.

## F6.2 — retrieval evaluation harness

Completed. The records are [iterations/f6-2-retrieval-evaluation.md](iterations/f6-2-retrieval-evaluation.md) and [iterations/f6-2-budget-retention-baseline.md](iterations/f6-2-budget-retention-baseline.md).

`@fssync/eval` evaluates the pre-F6.1 graph+impact workflow against deterministic task context across six independently labeled Synprivx tasks and budgets of 8,000, 16,000, 32,000, and 262,144 characters, separating analyzer coverage gaps, retrieval misses, and budget-related losses without changing F6.1 retrieval or ranking.

## Iteration 6 — explanations, still optional

Add an optional local explanation step for findings that already exist. It must not be required to produce a report, must not upload source, and must not change a finding's rule id. Cloud AI providers are out of scope until a separate decision says otherwise.

## Iteration 7 — suggested patches

Emit a patch the user can apply on purpose. The scanner itself still does not modify the scanned project as part of `scan`.

## Explicitly out of scope for now

- A hosted service, account system, or database
- A web dashboard
- An AI provider inside a scan or a graph build
- Auto-fix on scan
- Executing, installing, or typechecking-by-running the scanned repository's own scripts
