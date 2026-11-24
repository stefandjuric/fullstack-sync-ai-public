# Architecture

FullStack Sync AI is a pnpm workspace. A scan is a pure pipeline:

```text
fssync.config.json
        │
        ├─ OpenAPI JSON ──► @fssync/openapi ──► ApiContract
        │
        └─ frontend .ts/.tsx ──► @fssync/react-analyzer ──► DetectedCall[]
                                        │
                                        ▼
                                 @fssync/core compare
                                        │
                                        ▼
                                   ScanReport
                                        │
                    ┌───────────────────┴───────────────────┐
                    ▼                                       ▼
          @fssync/reporter / CLI                 @fssync/mcp-server
                                                 stdio tools only
```

`scanProject` does not write files. The CLI writes the report after the scan returns. The MCP server returns the summary, coverage, and findings from that report and does not write a file. That split keeps the library read-only.

## OpenAPI package

`parseOpenApi` accepts a JSON string or an already parsed object. It rejects anything that is not an OpenAPI 3.x object, including Swagger 2 and YAML. Before walking paths it rejects every `$ref` that is not a local JSON pointer (`#/...`). Those pointers are resolved in memory. A schema cycle becomes `circular: true` on the repeated node so the rest of the schema can still be compared. Missing pointers throw `OpenApiError`.

Normalized operations contain the method, path, parameters (path-level and operation-level merged), an optional JSON request body, and responses. `application/json` is preferred when several media types exist. Component schemas are also exposed on `ApiContract.schemas` for tests.

`additionalProperties` is `false` only when the document says `false`. A schema object in that field is treated as "extra properties allowed" and is not checked field by field.

## React analyzer

The analyzer walks the frontend root itself. It does not ask the TypeScript config which files to include, because that config is untrusted beyond compiler options. Default directory names (`node_modules`, `dist`, `build`, `coverage`, `.next`, `out`, `generated`, `fixtures`, `__fixtures__`, `.git`) and test declaration files are skipped. Symlinks are not followed.

Compiler options come from `readConfigFile` / `parseJsonConfigFileContent`, which parse JSON. `plugins`, `incremental`, `composite`, and `tsBuildInfoFile` are removed, and `noEmit` is forced. The ts-morph project never emits.

Call detection is syntactic:

1. Classify `fetch`, axios methods, axios config objects, and `axios.create` instances.
2. If a function contains exactly one of those calls and the URL argument is one of its parameters, treat the function as a pass-through wrapper and report the call site instead of the inner call. When that `fetch` options object spreads a function parameter, the call site supplies the method and body. An omitted method is GET. A method the wrapper writes itself stays fixed. A non-literal method stays unresolved.
3. Resolve the URL expression to static text and `{param}` placeholders. A finite union of string literals, including a `const` object property and both sides of a conditional, expands into route alternatives up to a fixed limit. A binding that is not a finite string set is one `{name}` slot. Call expressions, `new`, and tagged templates stop resolution.
4. Read object-literal payloads, `JSON.stringify` of those literals, and `const` bindings to them. Spreads and unknown expressions mark the body as not closed, which suppresses missing-field findings.
5. Read a response type from an axios type argument, an `as` assertion on the call, or `(await response.json()) as T` when `response` is the `const` that holds the fetch.

Response shapes prefer the TypeScript checker and fall back to the type-node AST (interfaces, type aliases, literals, unions, arrays). Neither path evaluates runtime code.

## Comparison

`pathsMatch` compares segments. A contract parameter matches a static value or another parameter. A contract static segment matches only the same static text, so `/api/${section}` is not assumed to be `/api/users`. If a pattern with parameters matches nothing, the result is `UNRESOLVED_CALL` rather than `ENDPOINT_NOT_FOUND`. Fully static unknown paths are `ENDPOINT_NOT_FOUND`. When several operations match, the one with more static segments wins.

Request checks run only when the body schema is an object and the payload is either absent or structurally visible. Response checks run only when the selected 2xx schema and the TypeScript shape both have a known kind. Incompatible primitives are errors. A required response property missing from the TypeScript type, a nullable client type for a non-null schema, an enum value the client type cannot accept, and an extra client property when `additionalProperties` is `false` are warnings.

## Report

The JSON shape is version `1.1.0` and is defined in [report-schema.json](report-schema.json). Paths in the report are relative to the project root. `responseCheck: "checked"` means the success schema was walked. `partial` means some nested nodes were unknown and were not treated as compatible. `responseCompared: false` means the response was not fully checked.

String fields pass through a redactor for `Bearer` tokens and common `sk_` / `pk_` keys. The analyzer also drops literal values of sensitive query parameter names before they reach the report.

## Dependency graph

`@fssync/context` reads a finished snapshot. It does not scan. A task names node ids, symbol names, project-relative files, or API operations. A description is copied onto the envelope and is not used to choose nodes. Lookup is exact. An ambiguous name returns every match and is not expanded. The walk reuses the impact relation sets: `semantic` is the default and does not cross `IMPORTS`. `direction` is `dependents`, `dependencies`, or `both`, and each provenance records which way it walked. Task-scoped diagnostic counts use the files of every retrieved node. The returned diagnostic list keeps only files of nodes that remain after the character budget. A diagnostic is symbol-owned only when its position falls inside a function, hook, or component span of one of those nodes. Those spans travel on the snapshot and are not part of graph schema `1.1.0`. Ranking is a fixed sort. The character budget drops whole nodes, diagnostics, and operation summaries. It is not a token limit. If the budget cannot hold the seeds and the omission metadata, the call fails instead of returning partial JSON.

`@fssync/graph` stores directed edges in memory. `buildDependencyGraph` adds an `API_OPERATION → API_CALL` edge for each unique match from `evaluateCalls`. `analyzeStructure` uses the same frontend walk and compiler options as the call scan, then records modules, functions, hooks, and components. `buildCodeDependencyGraph` places both results on one graph and attaches each verified call to the declaration that contains it.

A function mention such as `queryFn: getArticles` is a `REFERENCES` edge. A direct Zustand selector such as `useAuth((state) => state.login)` is also `REFERENCES`: it names the store action and does not call it. A call expression is `CALLS`, or `USES_HOOK` when the callee is a hook, including a hook created by Zustand's imported `create`. A named `useCallback` argument is represented by its binding name; the `useCallback(...)` registration is not a call of that function. A structural diagnostic keeps its reason and detail and adds `classification` plus `classificationEvidence`. `diagnosticCounts` on the graph page summarizes those structural diagnostics. The classification does not add an edge or drop a diagnostic. API findings stay separate. A JSX tag is `RENDERS`. `ENCLOSED_BY` points from an inner function, hook, or component to the nearest enclosing function, hook, or component. It records lexical containment and does not mean the inner declaration runs. The graph schema is `1.1.0`. The CLI still returns `ScanReport` only. `get_dependency_graph` returns a page of the same graph. `get_change_impact` follows outgoing edges from one node and returns the static dependents with their shortest evidence paths. `relation: "semantic"` crosses call, hook, render, reference, API, and enclosure edges. `relation: "module"` crosses `IMPORTS` only. `relation: "all"` is the default and crosses every edge type. When `edgeType` is also set, the walk uses the intersection of the two filters.

## MCP adapter

`apps/mcp-server` is a stdio process. It calls `loadConfig`, `scanProject`, and `parseOpenApi`. It does not start an HTTP server, and it does not keep findings on disk. Each process remembers the latest successful scan in memory for `get_findings`, `get_contract_operation`, and `get_scan_summary`. `get_dependency_graph`, `get_change_impact`, and `get_task_context` share an in-memory graph cache for the same project and config. `get_task_context` does not analyze the frontend again when that cache is valid. A new process starts empty. The cache is rebuilt when the config, OpenAPI file, tsconfig, or a scanned frontend file changes. It does not read or write a saved graph, so a schema `1.0.0` payload cannot remain cached after the process stops.

Tool results are JSON, capped at 256 KiB. Diagnostics go to stderr. stdout is reserved for MCP messages. Connection details are in [mcp-integration.md](mcp-integration.md). The project file `.cursor/mcp.json` points Cursor at the built server. It is gitignored because the path is machine-specific. The committed template is `.cursor/mcp.example.json`.

## Trust boundary

| Trusted                  | Untrusted                                                 |
| ------------------------ | --------------------------------------------------------- |
| This repository's source | The scanned frontend, its tsconfig, and its OpenAPI file  |
| The user's CLI flags     | Strings inside scanned source, including shell snippets   |
| The MCP server process   | `projectPath` and `configPath` supplied by the MCP client |

Untrusted input is parsed as JSON or as a TypeScript AST. It is not executed. The MCP client can forward findings to its own model provider, so a scan that stays on this machine is not a fully local workflow once an agent host is connected.
