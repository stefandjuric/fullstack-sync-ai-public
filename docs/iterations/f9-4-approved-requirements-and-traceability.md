# F9.4 — Approved Requirements and Precise Source Traceability

- **Date:** 2026-12-05
- **Status:** complete — stopped for architect review (no commit)
- **Schema:** documentation `1.0.0` (additive optional requirement/feature/association fields)
- **Evaluation JSON:** `docs/iterations/f9-4-traceability-evaluation.json`

## Architect inputs preserved

- F9.3 provisionally accepted
- Address 11896 ambiguous association edges before semantic drift
- Two bounded phases: precise association (A) + human features/requirements (B)
- No complete F9.5 drift engine
- F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**
- No commits / MCP tools / embeddings / live Synprivx edits

## Baseline ambiguity causes (11896)

Denominator: **association edges** with `membership === "ambiguous"` (not unique rules).

Primary drivers:

1. **File-level fallback fan-out** — one observation × many features sharing a file → N edges
2. **Over-expanded frontend neighborhoods** — inflated `memberFiles`
3. **Multi-handler / multi-component files** without span ownership
4. **Shared infrastructure proximity** treated like membership

Genuine multi-feature business rules were a minority of the edge count.

## Phase A — Precise association

Evidence hierarchy (highest wins):

1. Exact graph node id  
2. Source-span containment in uniquely/narrowest resolved owner  
3. Symbol-name match (unique)  
4. Semantic endpoint ownership  
5. Shared helper relationships  
6. File-level fallback → **collapsed** to one ambiguous/unassigned record (no fan-out)

Handler spans: file-global peers split multiple endpoints/components in one file; trailing owners capped so helpers are not absorbed into the last endpoint.

Expansion: primary depth 2, API-bridge hops for page→operation linking, shared auth/layout/UI chrome/DTOs stopped as shared refs.

### Association metrics (same 1115-rule inventory)

| Metric | F9.3 baseline | F9.4 improved |
| --- | ---: | ---: |
| Unique observations | 1115 | 1115 (reconciled) |
| Ambiguous association **edges** | **11896** | **47** |
| Relative reduction | — | **99.6%** (≥80% target) |
| Direct edges | (mixed) | 54 |
| Indirect edges | — | 117 |
| Shared edges | 25 | 462 |
| Unassigned observations | 538 | 907 |
| Assigned rules (non-ambiguous) | 577 | 207 |
| Incorrect merges (focused subset) | 0 | 0 |

Tradeoff (intentional): removing file-proximity “direct” membership increases unassigned/shared rather than manufacturing precision. Relevant span/symbol/graph associations are preserved; avoidable fan-out is not.

Synthetic feature/association gates remain **5/5** and **3/3**; negatives **6/6**.

## Phase B — Human features and requirements

### Human-defined features

`defineHumanFeature` creates `candidateStatus: 'human-defined'` records with exclusions, linked candidates, and human provenance. Discovery refresh does **not** replace human scope (`mergeDiscoveryPreservingHumanDecisions`).

### Requirement lifecycle

Typed store APIs:

- `createRequirementDraft` / `updateRequirementDraft` / `validateRequirementDraft`
- `approveRequirementRevision` (explicit provenance required)
- `createRequirementRevision` (approved text immutable; new draft revision)
- `supersedeRequirement` / `deprecateRequirement`
- `inspectRequirementHistory`

Approval trust boundary: local `approvedBy` / `approvedAt` strings are **recorded only** — no authentication service and no cryptographic identity verification.

### Associations and suggestions

`RequirementAssociationRecord` carries independent `origin` + `reviewStatus` (`proposed|accepted|rejected|stale|unresolved`).  
`claimsRequirementSatisfaction` is always `false` in this package.

`suggestRequirementAssociations` uses explicit ids, API operation mentions, structured condition compatibility, and lexical overlap — never embeddings; never auto-approved.

Rejected associations survive observation refresh. Missing/changed evidence marks associations **stale**.

### Traceability report

`buildTraceabilityReport` / `renderTraceabilityReportMarkdown` report per-requirement:

- feature / implementation / rule / test availability  
- review statuses  
- stale / ambiguous evidence  
- non-machine-comparable criteria  

Explicitly **not** a single coverage %, and **not** satisfaction/verification claims.

## Drift-readiness (prepared, not detected)

Scenarios A–D covered in tests as relationship/evidence states for F9.5:

- Approved text stable while implementation observations can differ  
- Reviewed handler association → stale when evidence disappears  
- FE-only restrictions do not imply backend satisfaction  
- Test links remain `discovered-only` / verification unverified  

## Examples

- `packages/docs/examples/f9-4-requirement-authoring-example.json`
- `packages/docs/examples/f9-4-requirement-lifecycle-example.json`
- `packages/docs/examples/f9-4-traceability-report.{md,json}`

## Tests

```text
pnpm --filter @fssync/docs build && typecheck
pnpm exec eslint packages/docs --max-warnings 0
pnpm exec vitest run packages/docs   → 29 passed
pnpm exec vitest run tests/no-execute.test.ts → 6 passed
```

**Docs tests: 29** (23 prior + 6 F9.4). No-execute: 6.

## Known limitations

1. Lower assigned-rule count vs F9.3 is the cost of removing file-proximity direct membership  
2. Minimal-API helper methods may still resolve as shared across sibling endpoints in one file  
3. No web UI / DB / MCP tools for authoring  
4. F9.5 semantic drift engine not implemented  

## Recommended F9.5 scope

- Semantic drift detection using prepared revision pairs + stale/ambiguous association states  
- Compare approved requirements against refreshed observations without auto-editing requirements  
- Keep satisfaction/verification claims out of automated drift unless independently established  
