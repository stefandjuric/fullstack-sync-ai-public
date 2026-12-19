# CAP handler intelligence — practical guide (F15.5)

FullStack Sync AI can tell an agent which CAP Node.js/TypeScript handler registration, and which callback, belongs to which service, event, and entity. It reads your handler source as text and binds it to the CSN model you already imported. It never starts your application, never loads handler modules, and never runs `cds`.

The results are **static source observations**. A binding shows that a registration exists and how CAP's documented lookup rules would associate it. It does not prove that the handler runs, is authorized, or behaves correctly at runtime.

## 1. Import the model first

Handler binding needs a CSN snapshot, and benefits from OData metadata if you have it. Generate both with your own toolchain, for example `cds compile srv --to csn > gen/model.csn.json` and `cds compile srv --to edmx-v4`, and then import them:

```bash
fssync intelligence import --project <dir> --provider sap-csn --artifact gen/model.csn.json
fssync intelligence import --project <dir> --provider sap-odata --artifact gen/odata/CatalogService.xml
```

Service-to-file binding uses the service's `.cds` source location. A location-enriched CSN (`withLocations`) gives the most precise coordinates. Without one, the F15.3 source index locates `service X` declarations in your `.cds` files.

## 2. Import handlers

```bash
fssync intelligence handlers --project <dir> --dry-run    # preview, writes nothing
fssync intelligence handlers --project <dir>              # persist
```

The output lists each CSN service and how its implementation file was found:

- **`impl-annotation`**: `@impl: 'srv/impl/reviews.ts'` on the service. A `./x` path is relative to the `.cds` file; any other path is relative to the project root.
- **`sibling-convention`**: `srv/cat-service.cds` → `srv/cat-service.{ts,js,mjs}`, then `srv/lib/…`, then `srv/handlers/…`.
- **`config-impl`**: `"cds": { "requires": { "CatalogService": { "impl": "…" } } }` in `package.json` or `.cdsrc.json`.

A lower-precedence file for the same service is reported as `superseded`, and its registrations stay unresolved, because CAP would not load it. A class or file that merely *looks* like a service never produces a binding; at most it lists `serviceCandidates`.

## 3. Check status and freshness

```bash
fssync intelligence status --project <dir> --format json
```

The `sap-cap-handlers` entry shows availability, freshness, stale registrations, and resolution counts. Freshness re-hashes files only. Editing a handler or callback file marks the affected registrations stale. Re-importing CSN with a different model, or editing CAP config, marks the whole provider stale until you run `fssync intelligence handlers` again.

## 4. Use it from an agent

Handler evidence is opt-in. Call `get_task_context` with `includeIntelligence: true` and seeds that name your service, entity, operation, or handler file:

```json
{
  "projectPath": "<project>",
  "symbols": ["AdminCatalogService.Products"],
  "files": ["srv/catalog-service.ts"],
  "description": "discontinue products handler",
  "includeIntelligence": true,
  "format": "compact",
  "characterBudget": 12000
}
```

Each returned `intelligence.capHandlers[]` item contains:

- the registration file, line, column, and phase;
- the service, canonical event, target, and owner-qualified operation;
- the resolution and its reason;
- the callback location and bounded `req.data` / `req.*` evidence;
- related projection source, OData entity set, and OData operation;
- `claimClass: "static-source-observation"` and `runtimeProven: false`.

Under tight budgets, body detail is compacted before items are dropped; check `omittedByBudget.capHandlers`. A task whose seeds are unrelated to any CAP service receives no handler items.

## 5. Reading resolutions

| Resolution | What it means | Example |
| --- | --- | --- |
| `exact` | Service proven, and the event/target/operation exists in that service | `this.on('discontinue', 'Products', …)` in the `AdminCatalogService` implementation |
| `wildcard` | `'*'`, or a CRUD event without an entity, scoped to the service | `this.before('*', …)` |
| `inferred` | Bound operation registered without a target; exactly one entity declares it | `this.on('preview', …)` |
| `ambiguous` | Several candidates; listed, never chosen | Bound `archive` on two entities |
| `unresolved` | Missing, dynamic, foreign, superseded, or name-only evidence | `this.on(pick(), …)`, or `this.before('READ', 'Nope', …)` |

Two registrations for the same event and entity are two separate bindings, not an ambiguity.

## Not supported

- Programmatic `cds.serve().with(impl)`.
- Remote-service or `node_modules` implementations.
- Dynamic selectors.
- Handler ordering and `next()` chains.
- Authorization, transactions, draft activation, CQL/CQN, and data flow.
- CAP Java.

See [`../architecture/cap-handler-api-research.md`](../architecture/cap-handler-api-research.md) for the full matrix.
