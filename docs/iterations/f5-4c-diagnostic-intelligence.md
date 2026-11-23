# Iteration 5.4c — Structural diagnostic intelligence

Graph schema stays `1.1.0`. `GraphJson` is still exactly `schemaVersion`, `nodes`, and `edges`. `fromJSON` accepts an existing 1.1.0 document that has none of the diagnostic fields. Each structural diagnostic keeps its original `reason` and `detail` and gains `classification` and `classificationEvidence` on the snapshot and on the MCP page. Those fields are not part of the graph document. The graph page gains `diagnosticCounts` for the whole snapshot, including diagnostics outside the current page. The output character cap is applied to the serialized page after those fields are added. No edge was added or removed, and no diagnostic was dropped.

The reference consumer is Synprivx `a08abb2`, read through `/tmp/example-eval-app-z33-fssync.config.json` and `/tmp/example-eval-app-z27-openapi.json`. Synprivx was not modified.

## What the 81 diagnostics were

The previous graph still had 81 structural diagnostics: 76 `unresolved-callee`, 3 `dynamic-call`, and 2 `unresolved-jsx`. Reading the bindings, rather than the callee names, put them in five groups.

| Root cause                | What the AST shows                                                    | Count |
| ------------------------- | --------------------------------------------------------------------- | ----: |
| React state setter        | Array index 1 of a call to React's `useState`                         |    26 |
| React Router navigation   | The binding from `useNavigate`, or array index 1 of `useSearchParams` |    20 |
| Zustand `set` / `get`     | A parameter of the function passed directly to imported `create`      |    11 |
| Zustand selected action   | A later call of a binding whose initializer is a direct selector      |     6 |
| Call through `get()`      | `get().setTheme(...)` in `stores/theme.ts`                            |     1 |
| External library result   | `buttonStyles` initialized by `cva` from `class-variance-authority`   |     1 |
| Dynamic call              | `form.handleSubmit(...)()`                                            |     3 |
| Unresolved JSX            | `Comp` is a computed local, or a component parameter                  |     2 |
| Other local relationships | A parameter, a prop, or a project function's return value             |    11 |

A name such as `setKind`, `navigate`, or `refetch` was not enough. `setActiveIndex` inside `useActiveIdea` is the React setter. The same name on `ContentPage` is the function returned by the local hook. `featured.refetch()` in `AllDiscovery` is a call on a prop, not a call on the `useInfiniteQuery` result.

## Classification

`classification` is one of `framework-boundary`, `external-boundary`, `unsupported-pattern`, `unresolved-local`, or `unknown`. `unknown` means the symbol evidence was not enough. It is not a default for a familiar name.

The evidence that qualifies:

- React `useState` or `useReducer`, imported from `react` by name, alias, namespace, or default import. Array index 1 is `framework-boundary`. Index 0, a rest element, and any other position stay `unknown`.
- `useNavigate` from `react-router` or `react-router-dom`. The binding itself is `framework-boundary`. `useSearchParams` qualifies only at array index 1.
- `@tanstack/react-query` `useQuery` and `useSuspenseQuery` method `refetch`; `useInfiniteQuery` and `useSuspenseInfiniteQuery` methods `refetch`, `fetchNextPage`, and `fetchPreviousPage`; `useMutation` methods `mutate` and `reset`. The method must be the destructured name, or the property, of a direct call of that hook. Another property of that result is `unknown`. A method copied by a local hook is not this case.
- Zustand `create` from `zustand` or `zustand/...`. A parameter of the function that is the immediate first argument is `framework-boundary`, whatever the parameter is named. `create(persist(...))` is not that shape. A later call of a direct selector is `unsupported-pattern`. `get().setTheme()` is `unsupported-pattern` because the call goes through the parameter. Neither case adds `CALLS` or `REFERENCES`.
- A call of an imported value is `external-boundary` only when that module's source file resolves under `node_modules` and the package is not React, React Router, TanStack Query, or Zustand. An unresolved specifier stays `unknown`. A type-only import stays `unknown`. A specifier that TypeScript resolves to a project file, including an alias such as `@/features/content/useActiveIdea`, is `unresolved-local`.
- `dynamic-call` is `unsupported-pattern`. `unresolved-import` is `unresolved-local`. `unresolved-symbol` and `ambiguous-symbol` are `unknown`. A parameter, a non-call local, and a property of a local binding are `unresolved-local`.

A local function named `useState`, `setState`, or `set` does not match. A type-only import does not match. Classification does not change `analyzeFrontend`, API findings, or the edge set.

`diagnosticCounts` counts structural diagnostics only. API-link diagnostics stay on the diagnostic list and are not given a classification. The graph page reports the counts for the whole snapshot, including diagnostics outside the current page. `get_dependency_graph` is still the only graph tool. Its limits and pagination are unchanged.

## Synprivx measurements

API matching is unchanged: 48 calls, 46 matched, 2 unresolved, 0 errors, 2 warnings. `linkedCalls` is 46. The two warnings are still the dynamic admin URLs.

|                        | F5.4b |   F5.4c |
| ---------------------- | ----: | ------: |
| Nodes                  |   359 |     359 |
| Edges                  |   932 |     932 |
| Structural diagnostics |    81 |      81 |
| `ENCLOSED_BY`          |    98 |      98 |
| Schema                 | 1.1.0 |   1.1.0 |
| Scan                   |       | 2362 ms |
| Graph build            |       | 4927 ms |

Nodes by type are unchanged: `FUNCTION` 156, `REACT_COMPONENT` 72, `MODULE` 47, `API_CALL` 46, `API_OPERATION` 33, `REACT_HOOK` 5.

Edges by type are unchanged: `CALLS` 248, `IMPORTS` 346, `RENDERS` 138, `ENCLOSED_BY` 98, `CONSUMES_API` 46, `USES_HOOK` 35, `REFERENCES` 21.

`diagnosticCounts`:

| Classification        | Count |
| --------------------- | ----: |
| `framework-boundary`  |    57 |
| `unresolved-local`    |    13 |
| `unsupported-pattern` |    10 |
| `external-boundary`   |     1 |
| `unknown`             |     0 |

Representative evidence:

| Classification        | Location                    | Original detail                                    | Evidence                                              |
| --------------------- | --------------------------- | -------------------------------------------------- | ----------------------------------------------------- |
| `framework-boundary`  | `BookCover.tsx:28`          | Call of `setFailed`                                | `react useState setter`                               |
| `framework-boundary`  | `BookmarkButton.tsx:54`     | Call of `navigate`                                 | `react-router useNavigate`                            |
| `framework-boundary`  | `ExplorePage.tsx:45`        | Call of `setParams`                                | `react-router useSearchParams setter`                 |
| `framework-boundary`  | `stores/auth.ts:20`         | Call of `set`                                      | `zustand create parameter set`                        |
| `external-boundary`   | `components/ui.tsx:40`      | Call of `buttonStyles`                             | `external module class-variance-authority import cva` |
| `unsupported-pattern` | `AuthPages.tsx:44`          | Call of `login`                                    | `selected zustand action login`                       |
| `unsupported-pattern` | `stores/theme.ts:51`        | Call of `setTheme`                                 | `call through zustand create parameter get`           |
| `unsupported-pattern` | `ContentEditorPage.tsx:490` | Call target is not a static identifier or property | `call target is not a static identifier or property`  |
| `unresolved-local`    | `ContentPage.tsx:68`        | Call of `setActiveIndex`                           | `local call useActiveIdea`                            |
| `unresolved-local`    | `HomePage.tsx:192`          | Call of `refetch`                                  | `property refetch on local binding featured`          |
| `unresolved-local`    | `CategoryArt.tsx:23`        | JSX tag `Comp`                                     | `local binding Comp`                                  |
| `unresolved-local`    | `components/ui.tsx:121`     | JSX tag `Comp`                                     | `parameter Comp`                                      |

There are no `unknown` diagnostics on this tree. The two `setActiveIndex` calls on `ContentPage` are `unresolved-local` because `@/features/content/useActiveIdea` resolves to a project file. The setter inside that file remains `framework-boundary`. The five `refetch` and `fetchNextPage` calls stay `unresolved-local` because the called binding is a prop or a local result, not the query object.

### Impact paths

`POST /api/auth/login` still reaches `LoginPage` by `REFERENCES`, then `App` and `main.tsx` by `RENDERS`. `AuthPages.tsx:44` is still the unresolved call of the selected `login` binding.

`GET /api/ideas/{cardId}` still runs `publicContent.ts:62` → `getIdea` → `queryFn` → `ENCLOSED_BY` `IdeaPage` → `RENDERS` `App`.

`GET /api/content/{slug}` still runs `publicContent.ts:58` → `getContent` → `queryFn` → `ENCLOSED_BY` `ContentPage` → `RENDERS` `App`.

`GET /api/feed` still reaches `ExplorePage` through its `queryFn`, and `HomePage` through `getFeed`, the `queryFn` enclosed by `useHomeFeed`, and `USES_HOOK`.

## Limits

These cases stay unclassified as framework calls, and they do not gain edges:

- A store wrapped as `create(persist(...))`. The factory is not the immediate argument of `create`.
- Data flow from a selected binding to a later call. Selection remains `REFERENCES`. The later call remains a diagnostic.
- A TanStack method that a local hook copies and a child receives as a prop.
- A direct `query.refetch()` whose symbol resolves into `node_modules`. The analyzer already omits that call. This slice does not start reporting it.
- A package result is `external-boundary` only when its module source file resolves under `node_modules`. An unresolved specifier, a type-only import, and a named import that is not one of the verified hooks stay `unknown`.
- Computed selectors, computed JSX, and `import()` stay `unsupported-pattern` or unresolved. The library behind a dynamic call is not guessed.

## RAG

A later context step can separate a known framework boundary from a relationship the graph could not prove. `framework-boundary` and `external-boundary` are expected stops. `unsupported-pattern` is a static-analysis limit. `unresolved-local` is a project relationship that may still be worth retrieving. `unknown` must not be treated as either a framework fact or a missing project edge. API findings remain a separate list. The classification is not a retrieval index and does not rank or suppress diagnostics.

Task-scoped diagnostic retrieval is not implemented. A later context-engineering step can ask for the structural diagnostics that belong to the files or symbols in one task, and use the classification to keep framework boundaries apart from unresolved project relationships.
