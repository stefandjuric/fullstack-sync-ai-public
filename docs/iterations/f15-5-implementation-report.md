# F15.5 — SAP CAP Handler Semantic Analysis Implementation Report

- **Date:** 2026-12-19
- **Branch:** `feature/f15-5-cap-handler-semantic-analysis`
- **Specification:** [`f15-5-cap-handler-semantic-analysis-specification.md`](../specifications/f15-5-cap-handler-semantic-analysis-specification.md)
- **Architecture:**
  - [`cap-handler-semantics-adr.md`](../architecture/cap-handler-semantics-adr.md)
  - [`cap-handler-api-research.md`](../architecture/cap-handler-api-research.md)
- **Usage guide:** [`cap-handler-intelligence-guide.md`](../integrations/cap-handler-intelligence-guide.md)
- **Results:** [`f15-5-results.json`](f15-5-results.json); acceptance in [`f15-5-acceptance-matrix.json`](f15-5-acceptance-matrix.json)
- **Publication eligibility:** `NOT_READY_FOR_PUBLICATION`

## Starting state

- Public develop: `9f240cf647b9d3d4d613ccfd179b5ae769cf9131`
- Previous feature tip (already in develop): `baaca375c596301d052befc2092420a2d660ce3a`
- Protected tag `v0.1.0-alpha.1` → `e24308c09aa8a8bc2fe45269f33b09094f59bcef`

The F15.4 verification debt was closed first. See [`f15-4-verification-closure.md`](f15-4-verification-closure.md).

## Approach

F15.5 adds a passive, static view of CAP Node.js and TypeScript event handlers.

1. `@fssync/react-analyzer` lists candidate handler files inside the project root. It parses them with an in-memory ts-morph project: `allowJs`, `noResolve`, `noEmit`, no `tsconfig`, no plugins, no symlinks. It records registrations (`before`/`on`/`after`), selectors, receivers, and callback locations.
2. `@fssync/intelligence` binds each registration to a service using the upstream lookup order: `@impl`, then the sibling file, then `cds.requires.<service>.impl`. Events and targets are canonicalized with the upstream aliases. They are resolved only against the bound service in the imported CSN, then linked to F15.4 projection lineage and F15.1 OData evidence.
3. The snapshot is persisted at `.fssync/intelligence/providers/sap-cap-handlers/current.json`. Freshness is checked by byte hashes of handler files, the CSN content hash, and the CAP config hash.
4. `@fssync/context` packs ranked handler items only when `includeIntelligence` is set. MCP keeps 19 tools.
5. `fssync intelligence handlers` imports and persists the snapshot (`--dry-run` previews it). `fssync intelligence status` reports it without re-analysis.

Every binding is `claimClass: static-source-observation` with `runtimeProven: false`. A binding is `exact` only when the service, event, target, and operation all exist in the bound service's CSN. Otherwise it is `wildcard`, `inferred`, `ambiguous`, or `unresolved`, and a reason is recorded.

## Supported and unsupported patterns

The supported matrix is in the research note. In short:

- **Supported:** service classes (`cds.ApplicationService`, named imports, same-file subclasses up to depth 3), function implementations (`srv` or `this`, `cds.service.impl`), keyed exports, `const` aliases, literal/list/wildcard selectors, `this.entities` and `cds.entities('ns')` targets, and inline, local, class-method and imported callbacks. Bounded body evidence covers `req.data.<field>` and `req.<member>`.
- **Rejected or unresolved:** non-CAP receivers (Express, `server`, `process`, `cds.on`, EventEmitter, local fake `cds`), shadowed receivers, computed or loop selectors, name-only service guesses, and wrong-service bound operations. Test, generated, and dependency folders are never listed.
- **Out of scope:** `.with()` implementations, draft activation wrapping, handler ordering and dispatch, data flow, CQL/CQN, authorization, transactions, CAP Java, and change impact.

## Examples (frozen corpus, independently authored coordinates)

| Case                                      | Registration                                      | Result                                                                                            |
| ----------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| JS `before CREATE`, local callback        | `srv/orders-service.js:8:3`                       | `OrdersService` / `CREATE` / `OrdersService.Orders`, exact; callback `srv/orders-service.js:60:1` |
| JS `after READ`                           | `srv/orders-service.js:25:3`                      | exact, request parameter `req`                                                                    |
| JS unbound action                         | `srv/orders-service.js:14:3`                      | `OrdersService.submitOrder`, exact; `req.data` fields `customer`, `product`, `quantity`           |
| JS bound action, callback in another file | `srv/orders-service.js:19:3`                      | `OrdersService.Orders.cancel`, exact; callback `srv/lib/order-handlers.js:1:20`                   |
| JS bound function                         | `srv/orders-service.js:21:3`                      | `OrdersService.Orders.preview`, exact                                                             |
| Declared custom event                     | `srv/orders-service.js:29:3`                      | `OrdersService.OrderSubmitted`, exact                                                             |
| Undeclared event                          | `srv/orders-service.js:35:3`                      | unresolved                                                                                        |
| Wildcard                                  | `srv/orders-service.js:33:3`                      | wildcard, never exact                                                                             |
| TS class method callback                  | `srv/catalog-service.ts:8:5`                      | `CatalogService.Products` `READ`, exact; callback `srv/catalog-service.ts:29:3`                   |
| TS imported unbound action                | `srv/catalog-service.ts:14:5`                     | `CatalogService.restock`, exact; callback `srv/handlers/stock.ts:1:1`                             |
| Same short name, other service            | `srv/catalog-service.ts:36:5`                     | `AdminCatalogService.Products.discontinue`, exact                                                 |
| Wrong-service bound action                | `srv/catalog-service.ts:24:5`                     | unresolved; `AdminCatalogService.Products.discontinue` forbidden                                  |
| Misleading file name, two services        | `srv/legacy/catalog-service.ts:6:5`               | ambiguous; candidates `AdminCatalogService`, `CatalogService`                                     |
| Express `app.on`                          | `srv/server.js:5:1`                               | no registration                                                                                   |
| Projection lineage                        | `srv/orders-service.js:8:3`                       | `OrdersService.Orders` projected from `fssync.orders.Orders`                                      |
| Stale mutation (M01)                      | callback body edit in `srv/lib/order-handlers.js` | registration `srv/orders-service.js#19:3#on` stale; current after re-import                       |
| Authentic Bookshop                        | `srv/admin-service.js:6:3`                        | `before NEW`/`CREATE` on `AdminService.Books` and `AdminService.Authors`, exact                   |

## Results summary

- **Corpus:** 76 unique frozen assertions: 33 positive bindings, 32 adversarial, and 0 unsupported. They are split into 66 synthetic (JS 37, TS 29) and 10 authentic (Bookshop 9, procurement 1).
- **Primary run:** 73/73 pass, plus X01–X03 in the context eval.
  - Supported binding recall is 33/33 (target ≥ 0.90).
  - Exact-binding precision is 30/30 with 0 unjudged (target ≥ 0.95).
  - Adversarial false exact: 0. False CAP detections: 0. Stale-marked-current: 0.
- **Toolchain matrix:** cds-v9 and cds-v10, each with ordinary and location-enriched CSN, across all four corpora. That is 16 variants and 276/276 executions, with 0 false exact.
- **Context:**
  - X01 packs 9 handlers in 12,018 characters, compacting detail and omitting 6.
  - X02 respects a 4,000-character budget.
  - X03 (an unrelated task) gets no handler items.
  - Default output is byte-identical to develop apart from timing fields.
- **MCP stdio:** 19 tools.
  - The full response is 14,437 characters with 10 handlers; compact is 12,970 characters with 10.
  - A 4,000-character compact request returns 1,411 characters.
  - Round-trip p95 is 10.8 ms opt-in and 1.6 ms default.
- **Performance:** every stage is below its frozen p95 ceiling on the 40-service synthetic project. Isolated end-to-end import p95 is 353 ms (ceiling 8,000 ms); under heavy external load it was 1,902 ms.
- **Packaging:**
  - The preview tarball sha256 is `4aaff17f09a7fd255d64fbd225646df5f5546ed2d0be718027a00c2f9b5f6347` (636 files). It has no SAP, ONNX, or Docker dependencies.
  - The isolated install passes both the existing harness and the new 26-check handler harness.
- **Regressions:** build, typecheck, and the Roslyn build pass.
  - Unprovisioned: 1114 passed, 0 failed, 23 skipped, all for missing corpus or research runtime.
  - Provisioned: 1135 passed, 1 skipped (Model2Vec), and 1 failed. The failure is a 30 s timeout in `packages/docs` feature discovery under external load. That package is unchanged since develop, and the test passed 2/2 beside a develop control.
- **Export audit:** `REVIEW_REQUIRED`, with 110 findings. That matches the F15.4 closure plan, and none are in F15.5 files. The one blocking item is pre-existing policy text in `AGENTS.md` line 94.

## Limitations

- The analysis is static. No binding is runtime proof, and handler ordering or dispatch is not modeled.
- Freshness is per project. Any handler, CSN, or config change requires a full re-import.
- Authentic handler depth is small. Bookshop has two registrations, and the procurement sample has no handlers. Private enterprise corpora were not evaluated, which remains an owner gate.
- MCP validation is scripted stdio, not Cursor IDE or an independent pilot.
- The corpus freeze is recorded in its amendment log. The corpus commit itself lands after the implementation commits.

## Next iteration

[`f15-6-sap-change-impact-intelligence-specification.md`](../specifications/f15-6-sap-change-impact-intelligence-specification.md) is a specification only. F15.5 does not implement it.
