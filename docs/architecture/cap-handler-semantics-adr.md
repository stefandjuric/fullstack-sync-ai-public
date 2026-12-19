# ADR — CAP Handler Binding Evidence

- **Status:** Accepted for F15.5
- **Date:** 2026-12-19
- **Iteration:** F15.5
- **Related:** F14.3 CSN importer, F15.1 OData inventory, F15.3/F15.3.1 source location, F15.4 lineage ([`cap-semantic-lineage-adr.md`](cap-semantic-lineage-adr.md)), F14.7 unified context, [`cap-handler-api-research.md`](cap-handler-api-research.md)

## Context

Agents working on SAP CAP Node.js services need to know which handler code runs for which service, event, and entity. The CSN model holds service, entity, operation, and event identities, but no handler code. The handler code holds `before` / `on` / `after` registrations, but service identity comes from CAP's runtime implementation lookup, not from the source text alone. A registration in a file does not prove that CAP loads the file, dispatches to the handler, authorizes the request, or that the handler runs in production.

## Options considered

| Option | Verdict |
| --- | --- |
| A. Passive CSN + existing TypeScript AST (ts-morph) + upstream lookup rules + F15.4 lineage / F15.1 OData correlation | **Selected** |
| B. Text/regex scan of handler files | Rejected: cannot verify receivers, scopes, shadowing, or aliases; high false-exact risk |
| C. Runtime instrumentation (start the app, hook `srv.on`) | Rejected: executes target code; violates the no-execution boundary |
| D. Invoke the CAP compiler / `cds` during production analysis | Rejected: production paths never run `cds`; compilation stays evaluation-only |
| E. Official SAP MCP `search_model` | Rejected: live provider path, LIVE_OPT_IN unimplemented, sends project data to a provider |

No new runtime dependency is added. `@fssync/intelligence` gains a workspace dependency on `@fssync/react-analyzer`, which already ships ts-morph for the React and structure analyzers.

## Decision

Keep the six evidence layers separate:

1. **Syntactic registration** (`@fssync/react-analyzer` `extractCapHandlerObservations`). This layer records phase, selector forms, callback forms, spans, and control-flow flags, and lists candidate files deterministically. It never claims a service.
2. **Verified receiver and scope.** A registration counts only on `this` inside the `init()` of a class extending `cds.ApplicationService` / `cds.Service`, or on the first parameter / `this` of an exported implementation function (optionally wrapped in `cds.service.impl`). Base-class evidence must come from a `@sap/cds` require/import binding, the unbound global `cds`, or a same-file subclass of one. `const` aliases and chained calls are followed within bounded depth.
3. **Service identity** (`@fssync/intelligence` `bindCapHandlers`). Identity comes from the upstream implementation lookup order:
   1. `@impl` on the CSN service.
   2. The sibling file of the service's `.cds` source (directory, then `lib/`, then `handlers/`; `.ts`, `.js`, `.mjs`).
   3. `cds.requires.<service>.impl` read as JSON from `package.json` / `.cdsrc.json`.

   Object exports select `impl[<qualified service name>]`, then the default export. Class names, parameter names, and file names are recorded only as `serviceCandidates`, never as a binding.
4. **Event and target.** Upstream canonicalization applies: aliases, `after 'each'`, SAVE/WRITE expansion, and service-relative target prefixing. Targets and operations must exist in the bound service's CSN. Bound operations are owner-qualified (`<Service.Entity>.<op>`), and unbound operations are service-qualified.
5. **Model correlation.** Projection lineage (F15.4 `projected-from`, or the CSN projection source) is attached as *related* evidence on the service target. It is never presented as a registration on the domain entity. An OData entity set is linked by entity type, and an OData operation by binding-parameter type.
6. **Runtime behavior** is never verified. Every snapshot carries `claimClass: 'static-source-observation'` and `runtimeProven: false`.

Each binding carries one resolution:

| Resolution | Meaning |
| --- | --- |
| `exact` | Service proven by lookup precedence, plus an event/target/operation that exists in that service's CSN |
| `wildcard` | `'*'` event, or a CRUD event with no target, scoped to the proven service (never expanded into per-entity exact bindings) |
| `inferred` | Bound operation registered without a target, where exactly one entity in the service declares it |
| `ambiguous` | Several candidates (for example, a bound operation name on several entities, or several default-export scopes); candidates are listed |
| `unresolved` | Missing, dynamic, outside-service, superseded, or name-only evidence; the reason is recorded |

Persistence lives under `.fssync/intelligence/providers/sap-cap-handlers/current.json` (atomic write). Freshness hashes listed handler source bytes, the CSN model content hash, and a CAP config hash. Context gates the whole provider when CSN or config changed, and drops individual registrations whose declaring or callback file changed.

## Unsupported (conservative by design)

- Programmatic `cds.serve(...).with(impl)` / `o.with`, remote-service `impl`, and `node_modules` impl paths.
- Dynamic event/target expressions, `cds.entities` without a literal namespace, and registrations in helpers that receive the service as a non-scope parameter.
- Handler ordering, `next()` chains, effective dispatch, authorization, transactions, draft activation semantics (`SAVE` on `.drafts`), CQL/CQN, and data flow.
- CAP Java handlers.

## Consequences

- `@fssync/graph` schema `1.1.0` and the BM25 index `1.1.0` are unchanged. Handler relationships are intelligence evidence, not dependency-graph edges.
- The MCP inventory stays at 19 tools. Handlers appear only in `get_task_context` with `includeIntelligence`.
- CSN importer fix: entity `actions` bag entries are bound operations and keep their own `kind`. Operation ids are unchanged.
- `@impl` is added to the CSN annotation allowlist so the binding can read it from imported CSN.
