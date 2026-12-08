# F9.1 — Living Documentation Foundation

- **Date:** 2026-12-05
- **Status:** complete — stopped for architect review (no commit)
- **ADR:** `docs/architecture/living-documentation-adr.md`
- **Package:** `@fssync/docs`
- **Examples:** `packages/docs/examples/foundation-fixture.json`, `foundation-fixture.md`
- **Synthetic sources:** `fixtures/docs-foundation-fixture/`

## Architect inputs preserved

- F8 retrieval provisionally closed
- F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**; benchmark artifacts untouched for resumption
- No live benchmark in F9.1
- Production MCP default unchanged; hybrid opt-in; embeddings disabled

## Focused reuse assessment

| Existing capability | Reuse in F9.1 |
| --- | --- |
| Unified dependency graph (`@fssync/graph` / core builders) | Reference `graphNodeId` only — no second graph |
| React / Nest / ASP.NET analyzers | Not invoked; F9.2+ may feed observations |
| Roslyn business-rule / auth observations | Future extraction input; not auto-imported here |
| `SourceChunk` + hashes + redaction (`@fssync/core`) | Evidence references chunk ids; `redactSourceText` for excerpts |
| Source provider / snapshot validation patterns | Snapshot id + file hash freshness checks |
| Test discovery on graph | `TestReference` with `coverageClaim: discovered-only` |
| Retrieval / context assembly | Unchanged; docs layer is separate |
| Reporter Markdown | Separate deterministic docs renderer (no LLM) |

**Integration boundary:** analyzers/graph produce evidence ids → `@fssync/docs` validates/persists/renders documentation artifacts. Docs never scan or execute application code.

## Implemented contracts

- `DocumentationSnapshot` / `DocumentationArtifact` (+ separate `DocumentationExecutionMetadata`)
- `FeatureRecord`, `BusinessRuleRecord`, `ApprovedRequirement`, `EvidenceReference`, `TestReference`
- Typed `DocumentationRelationship` + origins (source-backed / inferred / human-approved / unresolved)
- Observation classifications: observed / inferred / unknown / unresolved
- Requirement statuses: draft / approved / deprecated / superseded (approval provenance required for approved)
- Drift prep: `DocumentationRevisionPair`, `DRIFT_CATEGORY_HINTS`

## Identity strategy

Deterministic fingerprints for features, rules, evidence, relationships, tests. Requirements require explicit `req:` ids. Line-only edits do not define identity. Semantic rewrites may fork ids; ambiguity > silent merge.

## Persistence

Stable key-sorted JSON, atomic temp+rename writes, optional `rootDir` sandbox, `mergeObservationsPreservingRequirements` keeps approved store authoritative.

## Deterministic Markdown

`renderDocumentationMarkdown` validates then renders fixed section order; labels OBSERVED / INFERRED / APPROVED / UNRESOLVED. No LLM. Identical input → identical output.

## Validation results / tests

```text
pnpm --filter @fssync/docs build
pnpm --filter @fssync/docs typecheck
pnpm exec eslint packages/docs
pnpm exec vitest run packages/docs/src/docs-foundation.test.ts
→ 13/13 passed
```

Coverage includes: identities, JSON round-trip, Markdown determinism, invalid refs, duplicates, stale evidence, snapshot mismatch, missing approval provenance, requirement revision preservation after observation updates, satisfaction-claim guard, redaction/untrusted markers, no target execution.

### Regression (requirement vs observation)

Approved requirement forbids republish when already Published. Newer observation permits republish. After `mergeObservationsPreservingRequirements`, the approved statement remains unchanged while the observed rule updates — enabling future F9.5 drift detection.

## Example artifact (abridged)

See full files under `packages/docs/examples/`. Feature id is deterministic from name/domain/entry points; requirement id is explicit `req:admin-publish-no-republish-v1`.

## Known limitations

- No automatic extraction (F9.2)
- No project-wide feature discovery (F9.3)
- No drift engine (F9.5) — contracts only
- No MCP docs tools (F9.7)
- Relationship `feature-references-operation` uses evidence linkage in the fixture as a foundation stand-in
- Renderer does not re-redact author-supplied excerpts (authors must redact at write time)

## Deferred

F9.2–F9.8 as listed in the campaign roadmap. F10 must consume this model.

## Recommended next iteration

**F9.2 — Source-backed Business Rule Extraction** from existing analyzer/graph observations into `BusinessRuleRecord`s, still without auto-approval.

## MCP / production

Existing MCP tool contracts unchanged. No production default flip.
