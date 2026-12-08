# F9.3 — Cross-Layer Feature Discovery and Documentation

- **Date:** 2026-12-05
- **Status:** complete — stopped for architect review (no commit)
- **Schema:** documentation `1.0.0` (additive optional FeatureRecord / BusinessRuleRecord / relationship fields; no breaking bump)
- **Evaluation JSON:** `docs/iterations/f9-3-feature-discovery-evaluation.json`
- **Examples:** `packages/docs/examples/f9-3-*.{json,md}`

## Architect inputs preserved

- F9.2 provisionally accepted at reported implementation level
- Address noise via feature organization, observation classification, evidence-backed associations — not a broad extraction rewrite
- F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**
- Production retrieval defaults and benchmark artifacts preserved
- No LLM / embeddings / new MCP tools / no Synprivx or Synprivy modification / no commits

## Feature discovery architecture

Pipeline in `@fssync/docs` (`discoverFeaturesToDocumentation`):

| Stage | Module | Behavior |
| --- | --- | --- |
| A Anchors | `features/anchors.ts` | API_OPERATION, page/form components, named user-action handlers, backend endpoints — each with a selection reason |
| B Expand | `features/expand.ts` | Semantic edges only (no IMPORTS). Shared auth/helpers/cross-cutting DTOs recorded and **not** traversed as merge signals |
| C Group | `features/discover-features.ts` | Parent feature-groups from shared API path prefixes; leaf workflows remain separate subfeatures |
| D Boundaries | same | Overlap diagnostics; ambiguous multi-op pages noted without forced merges; unresolved items preserved |
| Relevance | `features/relevance.ts` | Documentation relevance separate from confidence / approval |
| Associate | `features/associate-rules.ts` | Rules linked without duplication; inventory reconciliation |
| Render | `features/render-feature-markdown.ts` | Summary vs detailed deterministic Markdown |
| Context | `features/feature-context.ts` | F9.7-ready projection (no MCP registration) |

Reuses `buildProjectDependencyGraph` and `extractBusinessRulesToDocumentation`. Does not create a parallel graph or source index.

## Grouping and boundary strategy

- Operation-seeded workflows pin `apiOperations` to the seed operation
- Related content create/publish share a path-prefix group (`/api/admin/content`) but remain distinct workflows
- Shared `AuthService`, `validationHelper`, and `NoteDto` are shared dependencies — **not** merge reasons
- Multi-operation pages (ambiguous dashboards) attach notes only; expansions are not merged across workflows
- Dynamic/unresolved calls stay unresolved rather than inventing membership

## Business-rule relevance classification

Relevance kinds (additive on `BusinessRuleRecord.relevance`):

- domain-business-rule, workflow-prerequisite, authorization-ownership, input-validation, state-transition
- technical-interaction-restriction, technical-implementation-guard, declarative-constraint
- persistence-observation, error-handling, side-effect, unresolved-observation

Summary views prefer business-oriented rules and expose omitted technical counts by category. Observations are never deleted for low relevance.

## Supported / unsupported patterns

| Pattern | Support |
| --- | --- |
| Canonical API_OPERATION anchors | Supported |
| Page/Form component + fetch/API_CALL linkage | Supported |
| ASP.NET endpoint ↔ operation unification | Supported |
| Feature groups via API path prefix | Supported (structural, not domain naming) |
| Shared infra without merge | Supported |
| Frontend-only / backend-only candidates | Supported |
| Ambiguous multi-op pages | Supported (no forced merge) |
| Dynamic path segments | Unresolved / omitted from forced membership |
| LLM / embedding feature labeling | Unsupported (by design) |
| Runtime execution sequences | Not claimed |

## Identity guarantees

- Feature ids via existing `featureLogicalId` over name + sorted entry/seed keys
- Deterministic under reordered-equivalent discovery (fixture replay byte-identical artifact)
- New observations do not mint new feature ids when seeds/anchors are stable
- Discovered candidates (`candidateStatus: discovered-candidate`) remain distinct from approved requirements
- No promise of identity stability across arbitrary app restructuring; ambiguity is preferred over silent merges

## Synthetic evaluation

Fixture: `fixtures/docs-feature-discovery-fixture/`  
Frozen expectations: `expected-features.json` (5 supported workflows + 6 negative controls)

| Metric | Value |
| --- | --- |
| Feature precision | **5/5 = 1.00** |
| Feature recall | **5/5 = 1.00** |
| Association precision | **3/3 = 1.00** |
| Association recall | **3/3 = 1.00** |
| Incorrect merges | **0** |
| Incorrect splits | **0** |
| Negative controls | **6/6** |
| Inventory reconciled | **30/30** rules |
| Deterministic | **true** |

Wall clock (fixture discovery ×2 + eval) ≈ **11s**.

## Bounded Synprivx evaluation

Snapshot: `.local/example-fixture-snapshot` (`example-fixture-20261204`). Extraction compatible with F9.2 smoke inventory (**1115** rules).

Expected anchors defined **before** scoring:

- Create: `POST /api/admin/content`
- Publish: `POST /api/admin/content/{id}/publish`
- Unrelated boundary: bookmarks / feed / collections workflows

| Metric | Value |
| --- | --- |
| Feature candidates | 179 |
| Feature groups | 10 |
| Anchors | 249 |
| Rules in / rules out | **1115 / 1115** (reconciled) |
| Assigned / unassigned rules | 577 / 538 |
| Shared associations | 25 |
| Ambiguous associations | 11896 (file fan-out; see limitations) |
| Business-oriented / technical | 87 / 1028 |
| Create feature | `POST admin content` |
| Publish feature | `POST content publish` |
| Incorrect merges vs unrelated | **0** |
| Wall clock | ≈ **39s** |
| Full artifact JSON | 17 909 062 bytes |
| Publish summary MD | 9 718 bytes |
| Publish detailed MD | 11 460 bytes |

This is **not** a claim of complete real-world feature-discovery accuracy. Summary omission is not extraction precision.

## Example artifacts

- Synthetic JSON: `packages/docs/examples/f9-3-feature-discovery-fixture.json`
- Synthetic summary/detailed: `packages/docs/examples/f9-3-publish-{summary,detailed}.md`
- Synprivx compact + publish views: `packages/docs/examples/f9-3-synprivx-*`

## Tests

```text
pnpm --filter @fssync/docs build
pnpm --filter @fssync/docs typecheck
pnpm exec eslint packages/docs --max-warnings 0
pnpm exec vitest run packages/docs
→ 23 passed
pnpm exec vitest run tests/no-execute.test.ts
→ 6 passed
```

**Docs package tests: 23** (13 F9.1 + 5 F9.2 + 5 F9.3). No-execute: 6.

## Performance

- Synthetic discovery ≈ 5–6s per run (Roslyn warm)
- Full `packages/docs` suite ≈ 45s
- Synprivx bounded discovery ≈ 39s wall clock

## Known limitations

1. Bidirectional expansion can still pull large frontend neighborhoods on real apps (Synprivx publish linked dozens of symbols) — needs tighter operation-centric hops in F9.4
2. File-level rule association across many leaf features yields high ambiguous association counts; inventory remains complete
3. Actors/roles from auth metadata are sparse when Roslyn auth nodes are shared-stopped
4. No semantic equivalence between FE and BE observations
5. F8.23 still blocked externally

## Recommended F9.4 scope

- Human/import workflows for approved feature definitions and requirement binding
- Tighter expansion fences and handler-span–aware rule association
- Optional curated feature seeds without auto-approval
- Keep MCP docs tools deferred to F9.7
