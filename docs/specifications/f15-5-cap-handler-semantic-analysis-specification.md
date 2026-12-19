# F15.5 — CAP Handler Semantic Analysis (authoritative specification)

- **Status:** Authoritative for F15.5. It supersedes the preview written in F15.4; that preview remains in Git history.
- **Date:** 2026-12-19
- **Depends on:**
  - F14.3 CSN importer
  - F15.1 OData inventory
  - F15.3/F15.3.1 source location and navigation
  - F15.4 CSN-local lineage
  - F14.7 `includeIntelligence`
- **Architecture:**
  - [`cap-handler-semantics-adr.md`](../architecture/cap-handler-semantics-adr.md)
  - [`cap-handler-api-research.md`](../architecture/cap-handler-api-research.md) (upstream semantics and supported pattern matrix)

## Objective

Give agents bounded, evidence-backed answers to these questions about CAP Node.js/TypeScript handler code:

- Which registration, and which callback location, handles a given service, event, and target?
- Is the binding exact, wildcard, inferred, ambiguous, or unresolved, and why?
- Which CSN projection source and OData entity set or operation relate to the target?

Everything is answered without starting the application, loading handler modules, or invoking `cds`.

## Scope

**In scope:**

- Static discovery of handler files and registrations.
- Service binding through the upstream implementation lookup precedence.
- Event and target canonicalization.
- Owner-qualified bound and unbound operations, and declared events.
- Projection lineage and OData relations as related evidence.
- Callback navigation with bounded body evidence.
- Freshness, persistence, and CLI import/status.
- Opt-in context packing, with no new MCP tools.

**Out of scope:**

- General CQL/CQN analysis.
- Effective authorization.
- Transactions and draft activation semantics.
- Handler ordering and dispatch.
- Data flow.
- Change impact.
- CAP Java handlers.
- Programmatic `.with()` implementations.
- Running `cds`, the target application, `search_model`, or LIVE_OPT_IN.

## Evidence and claim model

| Layer | Producer | Authority |
| --- | --- | --- |
| Syntactic registration | `@fssync/react-analyzer` `extractCapHandlerObservations` | Native AST evidence; the origin stays `static-source-observation` |
| Receiver and scope | Same | Verified only for supported CAP scopes (see the pattern matrix) |
| Service identity | `@fssync/intelligence` `bindCapHandlers` | `impl-annotation` > `sibling-convention` > `config-impl`; name hints are candidates only |
| Event, target, and operation | Same | Exists in the bound service's imported CSN (`imported-tool-claim`) |
| Model relations | Same | F15.4 `projected-from` or CSN projection source; F15.1 OData by entity type or binding parameter |
| Runtime behavior | — | Never claimed (`runtimeProven: false`) |

Resolution values are `exact`, `wildcard`, `inferred`, `ambiguous`, and `unresolved`, as defined in the ADR. Multiple registrations for the same event and target are distinct, valid bindings; they are not an ambiguity.

### Identities and coordinates

Each persisted registration and binding carries these identities and coordinates:

| Field | Format and rule |
| --- | --- |
| Registration id | `<relative file>#<line>:<column>#<phase>`, at the start of the registration call expression (the receiver token). 1-based and project-relative. |
| Scope ids | `<file>#class@L:C` for a service class, or `<file>#function@L:C` for an implementation function. |
| Callback span | The implementation declaration span (function, method, or arrow). It is recorded separately from the registration span, even when the callback lives in another file. |
| Binding id | `cap-binding:<sha256-16>` over the registration id, service, event, target, and expansion index. |
| Bound operation | `<Service.Entity>.<operation>` |
| Unbound operation or event | `<Service>.<name>` |

## Persistence, freshness, and lifecycle

- **Snapshot:** `.fssync/intelligence/providers/sap-cap-handlers/current.json`, schema `1.0.0`, provider version `0.1.0`. It is written atomically (temporary file then rename). The loader reports one of `MISSING`, `CORRUPT`, `INCOMPATIBLE` (schema, provider, or project mismatch), `AVAILABLE_STALE`, `INCOMPLETE`, or `AVAILABLE_CURRENT`.
- **Freshness inputs:**
  - SHA-256 of every listed candidate file.
  - The CSN `modelIdentity.contentHash` used for binding.
  - A hash of the CAP config JSON (`package.json`, `.cdsrc.json`).
- **Freshness check:** `assessCapHandlerFreshness` re-hashes bytes only; it never parses or executes code.
- **Context gating:**
  - A CSN or config change gates the whole provider as `stale`.
  - A changed, added, or missing declaring or callback file excludes that registration.
- **Incremental granularity:** No-change checks are file-hash comparisons. Any change requires a full handler re-import, because extraction is per project. No per-file incremental claim is made.
- **Containment:**
  - Discovery stays inside the project root and skips symlinks and dot-directories.
  - It also skips `node_modules`, `gen`, `dist`, `build`, `out`, `coverage`, `@cds-models`, `vendor`, the test directories, test/spec files, and `*.d.ts`.
  - Analysis does not read `tsconfig` and loads no plugins.
  - It uses an in-memory ts-morph project (`allowJs`, `noResolve`, `noEmit`, `incremental: false`).
  - Selector text and import specifiers are redacted with the source-line redactor and bounded to 160 characters.

### Limits

| Limit | Default |
| --- | --- |
| Files | 2,000 |
| File size | 512,000 bytes |
| Directory depth | 12 |
| Registrations per file | 200 |
| Diagnostics | 500 |
| Body items per list | 16 |
| Base-class / alias / const-alias depth | 3 |
| Config JSON | 1 MB |

## Context and MCP

- **Opt-in only:** Handler items are packed only through `get_task_context` / `assembleTaskContext` with `includeIntelligence`. The default context is unchanged, and the MCP inventory stays at 19 tools.
- **Ranking:** Items are ranked against task seeds (service, target, operation, file, callback file). At most 24 items are packed by default.
- **Compaction:**
  - Body detail is compacted before any item is dropped (`INTELLIGENCE_CAP_HANDLER_DETAIL_COMPACTED`).
  - Omissions are counted in `omittedByBudget.capHandlers`.
- **Shrink order when over budget:** `sapDocs`, `sarif`, `odataOperations`, `correlations`, `odata`, `capHandlers`, `csn`.
- **Diagnostics:** `INTELLIGENCE_CAP_HANDLERS_GATED` and `INTELLIGENCE_CAP_HANDLERS_PARTIALLY_STALE`.
- **Unrelated tasks:** A task whose seeds match no handler service, target, operation, projection source, or file receives no handler items. A task with no seeds at all receives at most 8 items.

## CLI

- `fssync intelligence handlers [--dry-run]` imports handler evidence over the persisted CSN/OData snapshots and persists it (`--dry-run` previews without writing).
- `fssync intelligence status` reports handler availability, freshness, stale registrations, and resolution counts, without re-analysis.

## Frozen evaluation targets (frozen with the corpus before scoring)

The corpus is `packages/eval/fixtures/f15-5/handler-assertions.json`: 76 assertions, `frozenAt` 2026-12-19, with one documented pre-scoring amendment (M04). Each supported assertion stays in its denominator, and ambiguity never counts as an exact success.

| Metric | Target |
| --- | --- |
| Supported binding recall | ≥ 0.90 |
| Exact-binding precision | ≥ 0.95 |
| Adversarial false exact | 0 |
| False CAP detections | 0 |
| Stale bindings marked current | 0 |
| Invalid context references | 0 |

Performance ceilings are frozen in `packages/eval/src/f15-5-handler-performance.test.ts`. They are p95 values on a generated 40-service, 282-file synthetic project:

| Stage | p95 ceiling |
| --- | --- |
| Discovery | 500 ms |
| Extraction | 6,000 ms |
| Binding | 750 ms |
| End-to-end import | 8,000 ms |
| Persist | 500 ms |
| Load | 500 ms |
| No-change freshness | 750 ms |
| Default context | 1,000 ms |
| Opt-in context | 2,000 ms |
