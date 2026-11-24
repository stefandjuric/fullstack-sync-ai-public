# Working on FullStack Sync AI

This file is for humans and coding agents changing the scanner.

## Commands

```bash
pnpm install
pnpm build
pnpm test
pnpm lint
pnpm typecheck
pnpm fssync -- scan --project fixtures/valid-project --format json --output /tmp/fssync-valid.json
pnpm fssync-mcp
```

`pnpm test` builds first. Unit tests import TypeScript source through Vitest aliases. CLI tests spawn `apps/cli/dist/main.js`, and MCP tests spawn `apps/mcp-server/dist/main.js`, so a stale bundle is not what they run.

## Package boundaries

- `@fssync/openapi` parses JSON and resolves local `#/` refs. It must not open the network.
- `@fssync/react-analyzer` reads `.ts` and `.tsx` with ts-morph. It must not emit, save source files, or evaluate expressions. `analyzeStructure` records modules, functions, hooks, and components from that AST. A named binding of Zustand's imported `create` is a hook, and a direct `state => state.action` selector records `REFERENCES` to that action. A named React `useCallback` argument is the callback function. `ENCLOSED_BY` links an inner declaration to its nearest enclosing function, hook, or component. Structural diagnostics keep their original reason and detail and add a classification. Classification does not add an edge, remove a diagnostic, or change `analyzeFrontend`.
- `@fssync/core` validates `fssync.config.json` with Zod, compares calls to the contract, and builds the report object. `buildDependencyGraph` turns unique matches from `evaluateCalls` into an `@fssync/graph`. `addStructureToGraph` and `linkApiCalls` add those structural nodes to a graph. They do not scan. `buildProjectDependencyGraph` calls the existing frontend and structure analyzers and then those graph functions. It does not reimplement matching. `analyzeChangeImpact` walks an existing graph toward dependents and does not scan. `relation` selects semantic edges, import edges, or every edge type. The default is every edge type. The project snapshot may include symbol spans beside the graph. Those spans are not part of graph schema `1.1.0`.
- `@fssync/context` assembles a task envelope from an existing snapshot. It resolves explicit seeds, walks semantic dependencies or dependents, ranks nodes and diagnostics, and applies a character budget. A description is stored and is not used for retrieval. It does not scan, read source files, or call an AI provider.
- `@fssync/eval` is a deterministic retrieval evaluation harness separate from production retrieval. It defines versioned datasets, a common `RetrievalStrategy` interface, IR/coverage/budget/latency metrics, and JSON/Markdown reporting. It does not modify production ranking or call an AI provider.
- `@fssync/reporter` turns that object into console text, JSON, or Markdown. It does not scan.
- `@fssync/graph` stores a directed dependency graph and traverses it in memory. It does not read source files, scan a project, or call an AI provider.
- `@fssync/cli` parses arguments and writes the report. It does not reimplement rules.
- `@fssync/mcp-server` exposes the same scan over MCP stdio. `get_dependency_graph` returns a page of `buildProjectDependencyGraph`. `get_change_impact` walks that cached graph toward dependents. `get_task_context` calls `@fssync/context` on that cached snapshot. It does not reimplement rules, write reports by default, or call an AI provider.

Do not add a database, dashboard, RAG index, or AI provider. Do not implement suggested patches or AI fix suggestions unless a later iteration asks for them.

`.cursor/mcp.json` is local and gitignored. Commit `.cursor/mcp.example.json` instead. Do not commit `.env`, `.local/`, `dist/`, or `node_modules/`.

## Rules for findings

Prefer a missed issue over a guessed one.

- Add a rule only with a fixture or unit test that fails when the rule is removed.
- Unsupported syntax becomes `UNRESOLVED_CALL` or is ignored. Do not invent a path or a type.
- Do not report `UNKNOWN_REQUEST_FIELD` unless `additionalProperties` is `false`.
- Do not report `RESPONSE_TYPE_MISMATCH` when the TypeScript shape or the schema kind is `unknown`.
- Keep file, line, and column 1-based and relative to the project root.

## Safety checks before changing the analyzer

- Do not call `project.emit()`, `sourceFile.save()`, `transpileModule`, `eval`, `Function`, `child_process`, or dynamic `import()` on scanned files.
- Do not follow symlinks out of the frontend root.
- Do not load `plugins` from the scanned `tsconfig`.
- Keep `noEmit` and `incremental: false` on the in-memory TypeScript project so it cannot write `.tsbuildinfo`.
- Extend `tests/no-execute.test.ts` if a new subsystem touches scanned files.

## Fixtures

`fixtures/valid-project` must finish with zero findings. `fixtures/broken-project` must keep producing the rule ids listed in `tests/fixtures.test.ts`, at the source location of each call. Decoy calls live in `*.test.ts`, `dist/`, `generated/`, and `node_modules/` and must stay invisible.

`fixtures/broken-project/apps/web/src/do-not-execute.ts` exits the process and writes sentinel files if it is ever executed. Do not import it from the scanner.
