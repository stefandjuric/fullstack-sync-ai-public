# Iteration 5.4b — Zustand and React callback intelligence

Graph schema stays `1.1.0`. No edge type was added. A Zustand store hook uses `USES_HOOK`. A direct action selector uses `REFERENCES`. A named `useCallback` binding uses the existing function node, `CALLS`, and `ENCLOSED_BY`.

The reference consumer is Synprivx `a08abb2`, read through `/tmp/example-eval-app-z33-fssync.config.json` and `/tmp/example-eval-app-z27-openapi.json`. Synprivx was not modified.

## What was missing

`export const useAuth = create(...)` is a variable, not a function declaration. Calls of `useAuth` had no scanned callee. The same was true for `useTheme`.

`const goToIdea = useCallback((index) => { ... }, [])` did not name the arrow. The arrow's parent is the call, so the existing assignment walk stopped. Five `goToIdea(...)` calls stayed unresolved.

`const login = useAuth((state) => state.login); login()` is two different facts. The selector mentions the store action. The later call invokes the local binding. The local binding is not the store method.

## Graph semantics

Stored direction is unchanged: source → target means target depends on source.

| Fact                                                          | Edge          | Direction                |
| ------------------------------------------------------------- | ------------- | ------------------------ |
| A file calls a hook returned by Zustand's imported `create`   | `USES_HOOK`   | hook → caller            |
| A direct selector returns one function property of that store | `REFERENCES`  | action → caller          |
| A named callback is invoked                                   | `CALLS`       | callback → caller        |
| A named callback sits inside a function, hook, or component   | `ENCLOSED_BY` | callback → nearest owner |

`CALLS` is not used for selection, for `useCallback(...)` registration, or for lexical containment. `REFERENCES` on a selector means the selector names the action. It does not mean the action runs. The impact note is unchanged: reachability is not runtime execution and is not confirmed breakage.

The hook is recorded only when the callee's symbol is the named import `create` from `zustand` or `zustand/...`, including an alias, a namespace access such as `store.create`, or `default.create` when the default import itself comes from that module. A named import in the same statement is not that default. A type-only import is not the runtime symbol. A local function or parameter named `create`, or `create` imported from another module, does not qualify. The node is the binding name. Its span is that name, so the store methods stay the function nodes they already were and are not enclosed by the hook.

The selector edge is added only when all of these hold:

- The callee is one of those store hooks.
- The first argument is an arrow or function with one identifier parameter.
- The body is `parameter.action` or `return parameter.action`, with no optional chain.
- The factory passed to `create` returns one object literal.
- That object has exactly one function property with that name, and that property is already a function node.

`state[name]`, `state.user.login`, and `state?.login` do not match. `set` and `get` parameters are not given nodes or targets.

A callback is recorded only when the callee's symbol is React's `useCallback`, including an alias or `React.useCallback` from a namespace or default import of `react`. A different named import in that statement, a type-only import, and a local binding that shadows `useCallback` do not qualify. The node name is the `const` binding. The span is the function argument, so enclosure and later calls use the existing rules. A local function named `useCallback` does not qualify. An identifier passed to `useCallback` is not copied onto the binding.

## Synprivx measurements

API matching is unchanged: 48 calls, 46 matched, 2 unresolved, 0 errors, 2 warnings. `linkedCalls` is 46. The two warnings are still the dynamic admin URLs. `TEST` and `DTO` stay 0.

|                        | F5.4a baseline |   F5.4b |
| ---------------------- | -------------: | ------: |
| Nodes                  |            356 |     359 |
| Edges                  |            885 |     932 |
| Structural diagnostics |            115 |      81 |
| `ENCLOSED_BY`          |             97 |      98 |
| Scan                   |        2186 ms | 1986 ms |
| Graph build            |        4086 ms | 4274 ms |

A second graph build measured 4524 ms. Both graph times are the same kind of full rebuild. Schema remains `1.1.0`.

Nodes by type: `FUNCTION` 156 (+`goToIdea`), `REACT_HOOK` 5 (+`useAuth`, +`useTheme`), `REACT_COMPONENT` 72, `MODULE` 47, `API_CALL` 46, `API_OPERATION` 33.

Edges by type:

| Type           | Before | After | Change                                                           |
| -------------- | -----: | ----: | ---------------------------------------------------------------- |
| `CALLS`        |    245 |   248 | three verified `goToIdea` call edges                             |
| `CONSUMES_API` |     46 |    46 | unchanged                                                        |
| `ENCLOSED_BY`  |     97 |    98 | `goToIdea` inside `ContentPage`                                  |
| `IMPORTS`      |    330 |   346 | 16 named imports of `useAuth` or `useTheme`                      |
| `REFERENCES`   |     13 |    21 | 7 direct selectors, plus the `goToIdea` dependency-array mention |
| `RENDERS`      |    138 |   138 | unchanged                                                        |
| `USES_HOOK`    |     16 |    35 | 19 edges from callers of `useAuth` or `useTheme`                 |

Diagnostics by category: `unresolved-callee` 76 (was 110), `dynamic-call` 3, `unresolved-jsx` 2. The 34 removed diagnostics are the 26 `useAuth` calls, 3 `useTheme` calls, and 5 `goToIdea` calls. No category was reclassified. `set` stays 9. `get` stays 2.

### `POST /api/auth/login`

`LoginPage` is reachable. The connecting edge is a reference, not a call.

```text
POST /api/auth/login
  CONSUMES_API  API call stores/auth.ts:34
  CALLS         login                         stores/auth.ts:33
  REFERENCES    LoginPage                     selector login
                                              store action login
  RENDERS       App
  RENDERS       main.tsx
```

The selector is `const login = useAuth((state) => state.login)` at `apps/web/src/features/auth/AuthPages.tsx:30`. The submit handler still calls the local binding at `AuthPages.tsx:44`. That call remains `unresolved-callee` for `login`. The same split holds for `register` (`RegisterPage`), `logout` and `setUser` (`ProfilePage`), `load` and `hydrate` (`Boot`), and `toggleTheme` (`PublicLayout`). `get().setTheme(next)` at `stores/theme.ts:51` stays unresolved.

### Reader and feed paths

These walks are the same shape as in 5.4a.

`GET /api/ideas/{cardId}`: API call `publicContent.ts:62` → `getIdea` → `queryFn` → `ENCLOSED_BY` `IdeaPage` → `RENDERS` `App`.

`GET /api/content/{slug}`: API call `publicContent.ts:58` → `getContent` → `queryFn` → `ENCLOSED_BY` `ContentPage` → `RENDERS` `App`.

`GET /api/feed`: `ExplorePage` through its `queryFn` and `ENCLOSED_BY`, and `HomePage` through `getFeed`, `queryFn`, `ENCLOSED_BY` `useHomeFeed`, then `USES_HOOK`. `main.tsx` is still the module-scoped `<App />` render.

`goToIdea` is a function at `ContentPage.tsx:65`. It is enclosed by `ContentPage`. Calls at lines 140 and 144 target `onKey`. Calls at lines 269, 374, and 388 target `ContentPage`. The dependency-array mention at line 149 is `REFERENCES`. The `useCallback(...)` registration is not one of those calls.

## Unsupported patterns

- The local call after a selector. `login()` is not the store method.
- Calls through `get()`, including `get().setTheme(next)`.
- `set` and `get` parameters.
- Computed, optional, or nested selectors.
- `create(persist(...))` and any factory that does not return one object literal directly.
- A shorthand property that points at a function declared outside the object.
- `useCallback(existingFunction)` when the argument is not an arrow or function expression.
- `useMemo`, `useEffect`, and other unnamed callbacks.
- TanStack Query execution, dynamic URL resolution, and backend analysis.

## Implications for later RAG and test intelligence

A retriever can now attach `LoginPage` to the `login` action as a reference, and `ContentPage` to `goToIdea` as a call plus lexical ownership. The reference is not evidence that the submit handler executes the action. A test-gap check should keep the unresolved `login()` diagnostic instead of treating the selector edge as a covered call. Connecting that local binding to the store method needs dataflow beyond this slice. The reader and feed paths do not depend on that dataflow.

The stdio MCP session returned schema `1.1.0`, 359 nodes, 932 edges, 81 diagnostics, and the same semantic paths for login, ideas, content, and feed.
