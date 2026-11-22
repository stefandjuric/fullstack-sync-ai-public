# Iteration 5.2b — TypeScript AST dependencies

`analyzeStructure` adds modules, functions, hooks, and components to the dependency graph when the TypeScript AST can prove them. `buildCodeDependencyGraph` keeps the API edges from iteration 5.2a and attaches each verified `API_CALL` to the declaration that contains it. The CLI, `scanProject`, and the MCP server still return the same `ScanReport`.

## AST analysis

The structural pass uses `openFrontendProject`, the same file walk and compiler options as `analyzeFrontend`. `noEmit` stays on, TypeScript plugins are removed, and symlinks are not followed. The pass does not save files, emit, evaluate expressions, or open the network. It opens its own in-memory project so a change in this walk cannot change which API calls the scanner reports. Running both passes therefore parses the frontend twice.

Each scanned file becomes a `MODULE`. The walk then records:

| Syntax                                                              | Node                                           |
| ------------------------------------------------------------------- | ---------------------------------------------- |
| Function declaration with a body                                    | `FUNCTION`, `REACT_HOOK`, or `REACT_COMPONENT` |
| Function expression assigned to a variable, or `export default`     | same                                           |
| Arrow function assigned to a variable, or `export default`          | same                                           |
| Nested function declarations                                        | separate nodes                                 |
| Object-literal method, or a function assigned to an object property | same                                           |

An unassigned arrow or function expression, including a callback passed to `map` or to `create`, is not a node. A call inside it belongs to the enclosing declaration. Class members are not nodes. Object-literal methods are described under Iteration 5.2b.1.

A declaration is a `REACT_HOOK` when its name matches `use` followed by an uppercase letter. That is the declaration's name, not a guess that React will call it. Otherwise it is a `REACT_COMPONENT` when its own body returns JSX. JSX inside a nested function does not make the outer function a component. A `use*` function that also returns JSX stays a hook.

## Symbol resolution

Edges come from the TypeScript symbol of an identifier, not from its spelling. Alias symbols are followed for a bounded number of hops, which covers a renamed import and a named re-export such as `export { getArticles as loadArticles } from './a'`. `export *` is included when that same symbol walk reaches one scanned declaration. The module edge is still recorded when the star export resolves to a scanned file.

A declaration key is the file path, node kind, start, and end. The file's module node and its first statement can share a start position, so the kind and end are part of the key. Two functions with the same name get different ids because the id also contains the project-relative path, line, and column:

```text
module:{file}
function:{file}:{line}:{column}:{name}
hook:{file}:{line}:{column}:{name}
component:{file}:{line}:{column}:{name}
```

`line` and `column` are 1-based. `(anonymous)` and `default` are used when a declaration has no name. Paths that escape the project root are omitted.

## Edge semantics

Stored direction stays `source → target`: the target depends on the source. Read an edge as `target <type> source`.

| Evidence                                                           | Edge                                      | Example                                     |
| ------------------------------------------------------------------ | ----------------------------------------- | ------------------------------------------- |
| Call expression whose callee resolves to a function or component   | `CALLS`                                   | `getArticles()`                             |
| Call expression whose callee resolves to a hook                    | `USES_HOOK`                               | `useArticles()`                             |
| Identifier that resolves to a declaration and is not the callee    | `REFERENCES`                              | `queryFn: getArticles`                      |
| Import or re-export that resolves to a scanned file or declaration | `IMPORTS`                                 | `import { getArticles as load } from './a'` |
| JSX tag that resolves to a scanned declaration                     | `RENDERS`                                 | `<ArticleList />`                           |
| Unique API match from iteration 5.2a                               | `CONSUMES_API`                            | unchanged                                   |
| Verified `API_CALL` inside a declaration                           | `CALLS` from the call to that declaration | the call sits in `getArticles`              |

A parenthesized callee such as `(getArticles)()` is still a call. A value passed as an argument is a reference. Lowercase JSX tags are treated as intrinsic elements and are not edges. External packages are not nodes. An unresolved relative import, an identifier call with no scanned declaration, a dynamic `import()`, and an element-access call such as `fns[0]()` become diagnostics. They do not become edges.

The articles chain this iteration can prove, written in stored direction, is:

```text
API_OPERATION --CONSUMES_API--> API_CALL
API_CALL --CALLS--> FUNCTION getArticles
FUNCTION getArticles --REFERENCES--> REACT_HOOK useArticles
REACT_HOOK useArticles --USES_HOOK--> REACT_COMPONENT ArticlesPage
REACT_COMPONENT ArticleList --RENDERS--> REACT_COMPONENT ArticlesPage
```

The right-hand node depends on the left-hand node. `ArticleList` is not an API dependent. Impact from the operation reaches `ArticlesPage` and does not continue into the rendered list. An ambiguous call, including a finite `POST | DELETE` bookmark call, is still omitted and is not attached to a function.

## Confidence and evidence

Every structural edge is `high`. The edge is emitted only after one scanned declaration is found. Evidence is a location (`call file:line:column`, `reference file:line:column`, `jsx Name`) plus `import` or `re-export` text and `local name` when an alias differs from the declaration. API link evidence names the enclosing declaration. Evidence lists are sorted. The same source, target, and type keep one edge.

Diagnostics are `unresolved-import`, `unresolved-symbol`, `unresolved-callee`, `dynamic-call`, `unresolved-jsx`, and `ambiguous-symbol`. A verified call with no containing function, hook, or component is `no-enclosing-declaration`. Property calls that resolve outside the project, such as library methods, are not reported and are not given edges.

## Known limitations

- Inline callbacks and class members are not declarations. Object-literal methods are declarations; see Iteration 5.2b.1.
- Destructuring is not treated as a function reference.
- A non-relative import that does not resolve into the scanned files is omitted rather than guessed. A relative import that fails is a diagnostic.
- `export *` does not invent a symbol edge unless the checker resolves that name to one declaration. The module import is still recorded.
- Alias chains stop after eight hops.
- Hook and component classification uses the name and returned JSX. It does not ask React which function will run.
- Passing data into a child component does not make that child an API consumer.
- The structural project is separate from the call scan, so both results require two parses.
- `scanProject`, the CLI, and the MCP tools do not return this graph yet.

## Performance

The walk is one ts-morph project over the files `listFrontendFiles` already selects. Symbol lookup is limited to identifiers, calls, imports, and JSX tags. Output order is sorted by id and edge key, so two runs on the same tree match.

On the Synprivx frontend, 30 scanned files took 2483 ms for the existing call scan and 3004 ms for the structural pass. Building the combined graph from those results took 6 ms. The two parses are the cost of keeping the call scan independent.

## Measured on Synprivx

Read-only run against `/home/devuser/Desktop/example-eval-app` at `e1593f4`. The directory was not modified.

| Item                            | Count |
| ------------------------------- | ----- |
| Modules                         | 30    |
| Functions                       | 18    |
| Hooks                           | 2     |
| Components                      | 28    |
| Dependency edges                | 391   |
| `CONSUMES_API`                  | 33    |
| `CALLS`                         | 86    |
| `REFERENCES`                    | 2     |
| `IMPORTS`                       | 196   |
| `USES_HOOK`                     | 14    |
| `RENDERS`                       | 60    |
| API operations in the graph     | 27    |
| Verified API calls              | 33    |
| Calls attached to a declaration | 29    |
| Calls left unattached           | 4     |

The call scan still reports 36 calls, 34 matches, and the same three omissions: two dynamic URLs and the ambiguous bookmark call in `ContentPage.tsx`. Those three are not API nodes and are not attached. Of the 33 verified calls, 26 sit in a component, 2 sit in `persist`, and 1 sits in `useFeed`.

The four unattached calls are `GET /api/auth/me`, `POST /api/auth/login`, `POST /api/auth/register`, and `POST /api/auth/logout` in `apps/web/src/stores/auth.ts`. They are written as methods of the object passed to `zustand`'s `create`. Those methods are not variable-assigned functions, and the `create` callback is not a declaration, so there is no enclosing node to attach them to.

`useAuth()` is an unresolved callee for the same reason: `useAuth` is the store returned by `create`, not a function declaration. The run reported 64 `unresolved-callee` diagnostics and 3 `dynamic-call` diagnostics. The dynamic calls are `form.handleSubmit(...)()` in `ContentEditorPage.tsx`. A `super()` call is not treated as a dynamic call. No relative import failed to resolve.

Verified chains:

```text
API_OPERATION GET /api/feed
  --CONSUMES_API--> API_CALL apps/web/src/features/feed/HomePage.tsx:18
  --CALLS--> REACT_HOOK useFeed
  --USES_HOOK--> REACT_COMPONENT HomePage
```

The feed request is inside the `queryFn` arrow in `useFeed`. At this point that arrow was not a separate node, so the call belonged to the hook. Iteration 5.2b.1 indexes that arrow, and the enclosure moves to `queryFn`. `HomePage` calls `useFeed()`. The graph does not claim that React Query runs `queryFn`.

```text
API_OPERATION POST /api/admin/content
  --CONSUMES_API--> API_CALL apps/web/src/features/admin/ContentEditorPage.tsx:94
  --CALLS--> FUNCTION persist
  --CALLS--> REACT_COMPONENT ContentEditorPage
```

`PUT /api/admin/content/{id}` is the other call in `persist`. `ContentPage` references `toggleBookmark` and `PublicLayout` references `search`. Those two edges are `REFERENCES`, not calls. `ArticleList`-style JSX stays on `RENDERS` and is not given an API edge.

## Iteration 5.2b.1 — Object Methods and Zustand Patterns

Object-literal methods and function-valued properties are declarations. The id is still the project-relative path plus the function's own position and name, so two methods named `load` stay distinct. A computed property name is recorded as `(computed)`. A class method is still not a node.

Supported shapes:

| Syntax                       | Example                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| Method                       | `async load() { return api("/api/data"); }`                    |
| Property arrow               | `save: async () => api("/api/data", { method: "POST" })`       |
| Property function expression | `save: async function () { return api("/api/data"); }`         |
| Nested object                | `group: { async load() { return api("/api/data"); } }`         |
| Store factory                | `create((set) => ({ load: async () => api("/api/auth/me") }))` |

The factory passed to `create` is an argument, so it is not a node and it is not recorded as calling `load`. The method is a node because it is a function-valued property. An API call inside that method attaches to the method.

`service.load()` is `CALLS` when the property symbol resolves to that method. `const callback = service.load` is `REFERENCES`. `service[methodName]()` stays a `dynamic-call` diagnostic. `service.load?.()` is a call when the same symbol resolves. A property call whose symbol is local but is not one indexed function is `unresolved-callee`. Library property calls stay unreported.

A Zustand selector does not add an edge. In Synprivx, `const login = useAuth((state) => state.login)` gives `login` its own symbol. `login()` is not treated as a call of the store method, and `create` is not treated as executing the factory.

### Synprivx after 5.2b.1

Same read-only tree, `e1593f4`. This run took 1938 ms for the call scan, 2314 ms for the structural pass, and 21 ms to build the graph.

| Item                | 5.2b | 5.2b.1 |
| ------------------- | ---: | -----: |
| Graph nodes         |  138 |    204 |
| Modules             |   30 |     30 |
| Functions           |   18 |     84 |
| Hooks               |    2 |      2 |
| Components          |   28 |     28 |
| Edges               |  391 |    425 |
| `CONSUMES_API`      |   33 |     33 |
| `CALLS`             |   86 |    120 |
| `REFERENCES`        |    2 |      2 |
| `IMPORTS`           |  196 |    196 |
| `USES_HOOK`         |   14 |     14 |
| `RENDERS`           |   60 |     60 |
| Verified API calls  |   33 |     33 |
| Attached calls      |   29 |     33 |
| Unattached calls    |    4 |      0 |
| `unresolved-callee` |   64 |     64 |
| `dynamic-call`      |    3 |      3 |

The node total of 138 for 5.2b is 30 modules, 18 functions, 2 hooks, 28 components, 27 operations, and 33 calls. The three API omissions are unchanged. All 33 verified calls now have an enclosing declaration: 32 functions and `ProfilePage` for `PUT /api/auth/me`, which is written directly in that component.

`apps/web/src/stores/auth.ts` now has function nodes for `setUser`, `load`, `login`, `register`, and `logout`, plus the existing `isEditor` and `isAdmin` functions. The four auth requests attach as follows:

```text
API_OPERATION GET /api/auth/me
  --CONSUMES_API--> API_CALL apps/web/src/stores/auth.ts:23
  --CALLS--> FUNCTION load

API_OPERATION POST /api/auth/login
  --CONSUMES_API--> API_CALL apps/web/src/stores/auth.ts:34
  --CALLS--> FUNCTION login

API_OPERATION POST /api/auth/register
  --CONSUMES_API--> API_CALL apps/web/src/stores/auth.ts:41
  --CALLS--> FUNCTION register

API_OPERATION POST /api/auth/logout
  --CONSUMES_API--> API_CALL apps/web/src/stores/auth.ts:48
  --CALLS--> FUNCTION logout
```

`GET /api/feed` in `HomePage.tsx:18` now attaches to the `queryFn` arrow at line 15, not to `useFeed`. `HomePage` still has a `USES_HOOK` edge to `useFeed` because it calls that hook. The 64 unresolved callees still include `useAuth()` and the local `load()` selected from the store in `App.tsx`. The 3 dynamic calls are still `form.handleSubmit(...)()`.

### Remaining limitations

- Class fields, class methods, and callbacks passed as arguments are not declarations.
- Selecting a store method and calling the local binding does not prove a `CALLS` edge to the method.
- A computed call such as `service[methodName]()` is not resolved, even when a method of that name exists.
- `create`, React Query, and other factories are not given execution edges.

## Preparation for MCP

`buildCodeDependencyGraph(analysis, evaluatedCalls)` is a pure function. A later MCP tool can call `analyzeStructure`, the existing `evaluateCalls`, and this builder, then return `graph.toJSON()` with the omissions and diagnostics. That tool should stay read-only and should not call an AI provider. This iteration does not add the tool, so current MCP clients see the same four tools and the same scan payload.

## Public API

```ts
const structure = analyzeStructure({ projectRoot, frontendRoot, tsconfigPath });
const { graph, omissions, linkedCalls, linkDiagnostics } = buildCodeDependencyGraph(
  structure,
  evaluatedCalls,
);
```

`addStructureToGraph` and `linkApiCalls` are the two steps inside that builder. `buildDependencyGraph` is unchanged and can still be used on its own.
