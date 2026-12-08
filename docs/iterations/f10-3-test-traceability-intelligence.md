# F10.3 — Evidence-backed Test Traceability Intelligence

- **Date:** 2026-12-05
- **Status:** COMPLETE — stopped for architect review (no commit)
- **Branch:** `feature/context-budget-optimization` @ `7f4bc1e` (+ large pre-existing uncommitted F6–F10.2 tree; preserved)
- **ADR:** `docs/architecture/test-intelligence-adr.md`
- **Package:** `@fssync/test-intelligence` schema `1.0.0` (additive association fields)
- **Evaluation JSON:** `docs/iterations/f10-3-traceability-evaluation.json`
- **Frozen expectations:** `packages/test-intelligence/src/frozen-traceability-expectations.ts`
- **Frozen manifest:** `packages/test-intelligence/src/frozen-traceability-manifest.json`
- **Fixture:** `fixtures/test-intelligence-traceability/`
- **Example snapshot:** `packages/test-intelligence/examples/traceability-snapshot.json`
- **Projection examples:** `packages/test-intelligence/examples/traceability-projections.json`

## 1. F10.2 evaluation checkpoint

Inspected retained `docs/iterations/f10-2-discovery-assertion-evaluation.json` and iteration report.

| Item | Recovered value |
| --- | --- |
| Inventory | FE files 11 / cases 17 / asserts 22; BE cases 10 / asserts 18; combined 16/27/40 |
| Required FE case recall | 12/12 |
| Execution refs / satisfaction claims | 0 / 0 |
| Focused tests | 44/44 |
| Frozen expectations | Preserved |
| Framework support matrix | Present (`F10_2_FRAMEWORK_SUPPORT_MATRIX`) |
| Formal stratified discovery/assertion P/R beyond frozen inventory | **Unavailable** as separate published numerators |
| Framework ID / operand / polarity accuracy as standalone metrics | **Unavailable** — carry to F10.10 |
| Critical F10.2 defects blocking F10.3 | None confirmed |

Inventory counts are not substitutes for formal accuracy. No F10.2 re-evaluation was rerun.

## 2. Architecture

```text
Discovered TestIntelligenceSnapshot (F10.2)
  + source catalog / optional graph view
  + Living Documentation rules / features / requirements / reviewed requirement associations
  + previous reviewed|rejected|historical associations
       → associateTestsToIntelligence
       → subjects + associations (validated snapshot)
       → bounded projections / docs TestReference bridge
```

- Focused module in `@fssync/test-intelligence` (`traceability.ts`, `projections.ts`)
- `@fssync/docs` does **not** depend on Test Intelligence
- No second graph or source index
- No MCP tools added

## 3. Existing infrastructure reused

- F10.1–F10.2 identities, validation, persistence, `toDocsTestReference`
- `discoverTestsToIntelligence` / frontend + Roslyn observations
- Docs `EvidenceReference`, business rules, features, approved requirements, requirement associations
- Graph node/edge ids consumed as an optional view (bounded BFS)
- Additive frontend invocation extraction for local import calls (still noEmit / no eval)

## 4. Structural association implementation

- Resolve invocations (`render`, `hook-render`, `function-call`, `http-request`, mocks) against a canonical source catalog
- Ambiguous unqualified names retain all candidates (`AMBIGUOUS`)
- Subject roles: SUT vs setup-helper / mock / cleanup (`setup-only` relationship)
- Unused imports produce no association
- Optional bounded indirect graph walk (depth 2, fan-out 8, semantic edges)
- API operations reuse `operation:METHOD /path` identities; unmatched routes are not invented
- Mocked client/API paths stay `mock-interaction` / indirect — not backend execution

## 5. Assertion-level association implementation

- Preserve exact `assertionId` ownership
- Link assertions only to relevant SUT subjects (expression overlap or single primary SUT)
- Bounded comparison for literals / booleans / HTTP status / enum-like equals with polarity
- Unsupported semantics remain explicit; no symbolic execution

## 6. Business-rule traceability

- Structural symbol/evidence overlap **and** assertion-to-outcome consistency kept distinct
- Rules without graph membership supported via source-backed catalog/evidence
- Frontend UI assertions do not claim backend enforcement
- Weak textual co-occurrence alone does not create rule links

## 7. Feature traceability

- Derived from reliable source / API / rule links and feature symbol/operation membership
- Create vs publish kept separate; shared `AuthService` infrastructure does not merge features
- Feature association ≠ coverage claim

## 8. Approved requirement traceability

- Uses reviewed requirement↔rule/feature associations + revision identity (`req@revision`)
- NL-only requirements → `UNRESOLVED` / unsupported-semantic
- Superseded revisions not proposed as current
- Partial structured criterion matches never claim full satisfaction
- `satisfactionClaim: 'unverified'` always; approved text not mutated

## 9. Raw evaluation metrics (synthetic analyzer-derived fixture)

| Metric | Numerator / Denominator | Ratio |
| --- | --- | --- |
| Direct structural precision | 7 / 7 | 1.00 |
| Direct structural recall | 7 / 7 | 1.00 |
| Business-rule precision | 4 / 4 | 1.00 |
| Supported business-rule recall | 4 / 4 | 1.00 |
| Assertion-outcome precision | 11 / 11 | 1.00 |
| Supported assertion-outcome recall | 10 / 11 | 0.91 |

Snapshot summary: 11 tests, 14 assertions, 47 associations, 0 execution refs, 3 preserved historical/reviewed/rejected.

## 10. False positives / false negatives

- **FP avoided:** unused import; setup helper as SUT; create↔publish feature merge; frontend UI→backend archived rule; requirement satisfaction; superseded-as-current
- **FN preferred / remaining:** 1 assertion without owned outcome link on multi-assert edge case (reported in recall 10/11); backend Roslyn-derived associations not required for frontend-gated synthetic targets in this run

## 11. Unsupported / unresolved patterns

- Natural-language-only requirements
- Ambiguous `formatLabel` dual-module candidates
- Mock ≠ real dependency execution
- Helper-mediated assertion ownership (F10.2 carry-forward)
- Analyzer-level incremental analysis still unsupported

## 12. Critical negative control results

All frozen critical controls passed (`criticalNegativeControls` all `true` in evaluation JSON), including unused import, setup-not-SUT, ambiguous candidates, feature non-merge, no satisfaction claims, historical preservation.

## 13. Exact regression test counts

```text
pnpm exec vitest run \
  packages/test-intelligence \
  packages/react-analyzer/src/frontend-test-observations.test.ts \
  tests/no-execute.test.ts \
  --pool=forks --maxWorkers=3
→ 5 files / 47 tests passed
```

## 14. Build, lint, typecheck

```text
pnpm --filter @fssync/react-analyzer build && typecheck
pnpm --filter @fssync/test-intelligence build && typecheck
pnpm exec eslint packages/test-intelligence packages/react-analyzer/src/frontend-test-observations.ts
→ pass
```

## 15. Known limitations

- F10.2 formal stratified P/R beyond frozen inventory remains unavailable (carry to F10.10)
- Synprivx smoke skipped (no safe bounded compatible artifact subset)
- Backend Roslyn path optional in synthetic frontend-gated eval; catalog supplies backend identities for contract/lifecycle cases
- Indirect associations establish relevance only
- No F10.4 impact / gap / planning / generation / execution / MCP work

## 16. Recommended F10.4 scope

Test impact analysis over existing graph + F10.3 associations: change → affected subjects → associated tests; reachability ≠ breakage; no second graph.

## Public interfaces added

- `associateTestsToIntelligence`
- Projections: `getAssociationsForTest`, `getTestsForSourceSymbol`, `getTestsForApiOperation`, `getTestsForBusinessRule`, `getTestsForFeature`, `getTestsForRequirementRevision`, `getUnassignedTests`, `getUnresolvedAssociations`, `projectTraceabilityToDocsTestReferences`
- `FROZEN_TRACEABILITY_EXPECTATIONS`, `evaluateTraceabilityResults`, fixture builders
- Additive association fields: `relationshipType`, `assertionId`, `subjectRole`, `behavioralEvidenceKind`, `requirementRevision`, `relationshipPath`, `candidateCanonicalIds`, freshness `historical`
- Frontend: local-import `function-call` invocation observations

## Persistent handover

- **Branch / HEAD:** `feature/context-budget-optimization` / `7f4bc1e` (+ uncommitted tree including F10.3; do not reset)
- **No commit / push**
- Next session should read: `AGENTS.md`, ADR, progress, this report, evaluation JSON, `packages/test-intelligence/src/index.ts`, `traceability.ts`, `fixtures/test-intelligence-traceability/`
