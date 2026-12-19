# CAP Node.js handler API research and supported pattern matrix (F15.5)

- **Date:** 2026-12-19
- **Upstream reviewed:** `@sap/cds` 9.9.4 and 10.2.2, as pinned by the F14.8 evaluation toolchains: `lib/srv/srv-handlers.js` (registration canonicalization) and `lib/srv/factory.js` (implementation lookup). The sources were read as text from the evaluation-only provisioned toolchains and were never executed by production analysis.
- **Related:** [`cap-handler-semantics-adr.md`](cap-handler-semantics-adr.md), [`../specifications/f15-5-cap-handler-semantic-analysis-specification.md`](../specifications/f15-5-cap-handler-semantic-analysis-specification.md)

## Upstream registration semantics (`srv-handlers.js` `register(srv, phase, event, path, handler)`)

| Upstream behavior | v9.9.4 | v10.2.2 | FullStack Sync AI |
| --- | --- | --- | --- |
| A missing handler shifts the arguments: `on(event, handler)` means path `*` | yes | yes | Two-argument form means target `absent` |
| A path of `*`, or no path, means all entities | yes | yes | `wildcard` resolution, never per-entity exact |
| An array path registers each element | yes | yes | `list` target, one binding per element |
| An object path (entity definition) uses `path.name` | yes | yes | `this.entities.X` / destructured member resolves to `<Service>.X` |
| A string path without the `<srv.name>.` prefix gets the prefix | yes | yes (not for DB services) | `<Service>.<path>`; a qualified-looking foreign name becomes `<Service>.<name>` and is then reported `target-not-in-model` |
| Event `*` or no event means all events | yes | yes | `wildcard` resolution |
| An array event registers each element | yes | yes | `list` event, Cartesian product with a bounded target list |
| `SAVE` expands to CREATE, UPSERT, UPDATE | yes (draft special case) | yes (draft special case) | Expanded. `.drafts` activation wrapping is unsupported, so the target stays unresolved |
| `WRITE` expands to CREATE, UPSERT, UPDATE | yes | yes | Expanded |
| `DISCARD` becomes CANCEL | explicit branch | alias table | Alias |
| `after 'each'` becomes READ | yes | yes | Alias (phase `after` only) |
| An object event (action definition) uses its last name segment | yes | yes | `this.actions.X` / `this.events.X` member forms |
| HTTP aliases: SELECT/GET→READ, PUT/PATCH→UPDATE, POST/INSERT→CREATE | yes | yes | Alias table |
| Event `error` goes to the error handler list | yes | yes | `error` event kind |

## Upstream implementation lookup (`factory.js`)

`o.with || def['@impl'] || _sibling(def) || o.impl || _kind()` (remote services use `o.impl` only).

| Step | Upstream | FullStack Sync AI |
| --- | --- | --- |
| `o.with` (programmatic `cds.serve().with()`) | Highest precedence | **Unsupported**. Not visible in CSN or config; never assumed |
| `@impl` annotation | String path | `impl-annotation` authority. `./x` is relative to the service's `.cds` directory; any other path, including `../`, is project-root relative; paths leaving the project never resolve. A missing target stays unresolved and does not fall back |
| Sibling | `@source` / `$location.file`, then `dir + ['/', '/lib/', '/handlers/'] + name + ['.ts','.js','.mjs']` (v9 adds `.ts` only under `CDS_TYPESCRIPT`) | `sibling-convention` authority with the same order. `.ts` is always considered (TypeScript projects run through cds-ts/tsx) |
| `o.impl` (`cds.requires.<name>.impl`) | String path | `config-impl` authority from `package.json` `cds.requires` / `.cdsrc.json` `requires`, read as JSON only (≤ 1 MB) |
| Function export | Service class → `new impl(...)`; plain class → `new impl(...)` (v10); function → `cds.service.impl` style | `service-class` / `impl-function` scopes |
| Object export | `impl[name] || impl.default` with the fully qualified `name` | Exact key on the qualified name, then a single default export. A short-name key for a namespaced service stays unresolved |
| Lower-precedence files | Not loaded | Recorded as `superseded`; their scopes stay unresolved with `superseded-by-<authority>` |

## Supported pattern matrix

| Pattern | JS | TS | Notes |
| --- | --- | --- | --- |
| `class X extends cds.ApplicationService { init() { this.on(...) } }` | ✓ | ✓ | `require('@sap/cds')`, `import cds from '@sap/cds'`, namespace import, or the unbound global `cds` |
| `class X extends ApplicationService` with a named import / destructured require | ✓ | ✓ | `Service` is also accepted |
| Same-file subclass of a verified service base | ✓ | ✓ | Depth ≤ 3 |
| `module.exports = function (srv) { srv.on(...) }` / `this.on(...)` | ✓ | — | `this` is rejected inside an arrow scope |
| `module.exports = cds.service.impl(function (srv) {...})` | ✓ | ✓ | The wrapper is recorded |
| `export default class` / `export default function` | ✓ | ✓ | |
| `module.exports = { [QualifiedName]: X }`, `exports.X = ...` | ✓ | ✓ | Selected by qualified service name |
| `const s = this; s.on(...)` (`const` alias), chained `this.before(...).on(...)` | ✓ | ✓ | Alias depth ≤ 3 |
| Two- and three-argument registrations | ✓ | ✓ | Other arities produce the `CAP_HANDLER_UNSUPPORTED_ARITY` diagnostic |
| Literal / list / wildcard / same-file `const` alias selectors | ✓ | ✓ | |
| `this.entities.X`, `const { X } = this.entities`, `this.entities['X']` | ✓ | ✓ | Service-relative |
| `const { X } = cds.entities('ns')` | ✓ | ✓ | Namespace-qualified, never service-prefixed |
| Inline arrow / function callbacks, local functions / `const` functions, class methods (`this.m`) | ✓ | ✓ | Implementation span recorded |
| Imported callbacks (`require('./x')` member/destructuring, ESM named/default import) | ✓ | ✓ | Project-local relative specifiers only, resolved to listed files |
| Callback body evidence: request parameter, `req.data.<field>`, `req.<member>`, entity identifiers | ✓ | ✓ | Bounded to 16 items each; not data flow |

## Explicitly rejected or unresolved

| Case | Result |
| --- | --- |
| `app.on`, `server.on`, `process.on`, `cds.on`, `req.on`, `EventEmitter` subclasses, local fake `cds` | No registration (`CAP_HANDLER_RECEIVER_UNVERIFIED` when the file references CAP) |
| A shadowed `this` (nested `function`), a parameter of a non-exported helper | No registration |
| Computed event/target, loop variables, template literals with substitutions | `dynamic` selector, `unresolved` binding |
| A class / file name matching a service without lookup evidence | `serviceCandidates` only, `unresolved` (`ambiguous` with ≥ 2 candidates) |
| A bound operation name used with the wrong target / service | `unresolved` (`operation-not-bound-to-target` / `event-not-declared-in-service`) |
| Test files, `test/`, `node_modules`, `gen/`, `dist/`, `@cds-models`, dot-directories, `*.d.ts`, symlinks | Never listed |
| `x.js` beside `x.ts` | The TypeScript source wins (`CAP_HANDLER_DUPLICATE_COMPILED_COPY`) |
