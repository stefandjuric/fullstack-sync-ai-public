# F10.5 — Evidence-backed Test Gap Detection

- **Date:** 2026-12-05
- **Status:** COMPLETE — stopped for architect review (no commit)
- **Branch:** `feature/context-budget-optimization` @ `7f4bc1e` (+ large pre-existing uncommitted F6–F10.4 tree; preserved)
- **ADR:** `docs/architecture/test-intelligence-adr.md`
- **Package:** `@fssync/test-intelligence` (TI snapshot schema `1.0.0`; gap contracts `1.0.0`)
- **Evaluation JSON:** `docs/iterations/f10-5-gap-evaluation.json`
- **Frozen expectations:** `packages/test-intelligence/src/frozen-gap-expectations.ts`
- **Frozen manifest:** `packages/test-intelligence/src/frozen-gap-manifest.json`
- **Example report:** `packages/test-intelligence/examples/gap-report-full.json`
- **Projection examples:** `packages/test-intelligence/examples/gap-projections.json`

## 1. F10.4 integrity checkpoint

### I04 expectation correction

| Field | Value |
| --- | --- |
| Original frozen expectation | `expectClassificationAny: ['DIRECTLY_AFFECTED','INDIRECTLY_AFFECTED','POTENTIALLY_AFFECTED','UNRESOLVED_IMPACT']` |
| Corrected frozen expectation | Same set **plus** `'NO_IMPACT_IDENTIFIED'` |
| Reason | Implementation began emitting explicit `NO_IMPACT_IDENTIFIED` when a changed subject had no associations |
| Original result | Would fail if only `NO_IMPACT_IDENTIFIED` was emitted |
| Corrected result | PASS — representation accepted |
| Semantic ground truth changed? | **No** — report representation only |

Recovered from the F10.4 agent transcript (`StrReplace` on `frozen-impact-expectations.ts`). Retained `f10-4-impact-evaluation.json` did not store a separate original/corrected pair.

### Indirect impact evaluation

Confirmed denominator **1/1** precision and **1/1** recall. Do **not** claim general indirect impact accuracy. Broader evaluation carried to **F10.10**.

### Historical provenance

`originalSourceSnapshotId` remains preserved through F10.5 consulted associations / projections. Evidence ids are not rewritten. No critical provenance defect requiring an F10.4 reopen.

## 2. Architecture and reused infrastructure

```text
TestGapRequest
  → compatibility assessment
  → bounded scenario derivation (rules / structured acceptance / NL unresolved / human scenarios)
  → F10.3 association candidate selection
  → scenario↔assertion comparison
  → evidence classification + findings
  → validated TestGapReport + bounded projections
```

Reused: F10.2 assertions, F10.3 associations/projections, optional F10.4 impact reports, docs `BusinessRuleRecord` / `ApprovedRequirement` / `StructuredCondition`, docs comparison patterns (reimplemented locally for derivation bounds; no second semantic engine).

No second graph, no MCP tools, no test generation/execution, no requirement mutation.

## 3. Scenario derivation semantics

Supported patterns: required field, literal equality/state, boolean guards, integer numeric boundaries (inclusive/exclusive), enum membership, bounded compound AND/OR (no Cartesian product), API/source/human-authored where supplied.

Unresolved: opaque/custom unsupported forms, non-integer decimal boundaries (no invented epsilon), NL-only requirements.

## 4. Scenario authority boundaries

Origins A–F preserved via `GapScenarioOrigin` / `GapScenarioAuthority`. Observed implementation ≠ approved expectation ≠ test-authored. Derived scenarios always `normativeStatus: 'not-a-requirement'` and `satisfactionClaim: 'unverified'`. No auto-promotion.

## 5. Supported condition and boundary patterns

Integer `>= > <= <` derive at-bound and just-inside/outside values. Exclusive bounds handled. Decimal bounds → `unresolved-boundary`. Empty vs non-empty supported; whitespace not invented. Complementary allowed states are **not** invented from a single rejection guard.

## 6. Existing test candidate selection

Uses F10.3 associations by business-rule, requirement revision, explicit feature relationship, and API operation. Feature id shared across unrelated rule subjects is **not** treated as evidence. Structural associations remain candidates only.

## 7. Assertion matching semantics

Requires discriminating input **and** outcome evidence. Test names alone are insufficient. Matching outcome with wrong input is not a scenario match. Frontend/mock layers cannot satisfy backend/persistence scenarios.

## 8. Partial evidence and potential gap classifications

Classifications include `MATCHING_STATIC_ASSERTION_EVIDENCE`, `PARTIAL_SCENARIO_EVIDENCE`, `STRUCTURAL_TEST_ASSOCIATION_ONLY`, `POTENTIAL_TEST_GAP`, `NO_MATCHING_TEST_EVIDENCE_IN_ANALYZED_SCOPE`, conflicts, stale, ambiguous, unsupported, unresolved, insufficient discovery. No COVERED/UNCOVERED boolean. Missing analyzer output ≠ confirmed missing tests.

## 9. Conflict detection

Approved-vs-test and observed-vs-test conflicts are reported without rewriting assertions or requirements. Conflicts surface even when other assertions match.

## 10. Incomplete analysis behavior

Incompatible/cross-project → blocked. Incomplete discovery / unsupported framework → `INSUFFICIENT_TEST_DISCOVERY`. Historical evidence retains `originalSourceSnapshotId` and is not relabeled current.

## 11. Raw evaluation metrics (synthetic supported patterns)

| Metric | Numerator / Denominator | Ratio |
| --- | --- | --- |
| Scenario derivation precision | 12 / 12 | 1.00 |
| Scenario derivation recall | 12 / 12 | 1.00 |
| Matching assertion evidence precision | 10 / 10 | 1.00 |
| Matching assertion evidence recall | 10 / 10 | 1.00 |
| Potential gap detection precision | (evidence-backed gap findings) | ≥ 0.90 |
| Partial / conflict / unresolved accuracy | see evaluation JSON | pass |

Scenarios G01–G36: **36/36** passed. Critical negatives: **18/18** passed.

## 12. False positives / false negatives

None on the frozen supported matching/derivation populations in this evaluation run (see JSON).

## 13. Unsupported / unresolved patterns

- Natural-language-only requirements
- Decimal boundary epsilon
- Dynamic parameterized rows
- Opaque conditions
- Truncated compound combinations (non-exhaustive)

## 14. Critical negative controls

All 18 passed (see evaluation JSON), including no complementary invention, no UI→backend, no mock→persistence, no NL machine-verification, no satisfaction/execution fabrication, no requirement mutation, cross-project rejection.

## 15. Performance observations

Example full-fixture run (volatile): total analysis on the order of tens of ms; derived scenario / candidate / assertion counts recorded in `executionMetrics`. Not a CI or token-savings claim.

## 16. Exact regression test counts

```text
pnpm exec vitest run \
  packages/test-intelligence \
  packages/react-analyzer/src/frontend-test-observations.test.ts \
  tests/no-execute.test.ts \
  --pool=forks --maxWorkers=3
→ 7 files / 94 tests passed
```

## 17. Build, lint, typecheck

```text
pnpm --filter @fssync/test-intelligence build && typecheck
pnpm exec eslint packages/test-intelligence
→ pass
```

## 18. Known limitations

- F10.2 formal stratified discovery/assertion P/R still unavailable (F10.10)
- F10.3 ambiguous formatLabel B assertion association still unresolved (F10.10)
- F10.4 indirect impact GT population still size 1 (F10.10)
- Synprivx smoke skipped — no compatible TI+docs subset wired
- Gap fixture is **isolated-manual** (distinct from analyzer-derived end-to-end)
- Matching precision/recall scored on supported synthetic key populations
- No F10.6+ risk/planning/generation/execution/MCP

## 19. Recommended F10.6 scope

Risk-based test planning proposals consuming F10.5 gap findings — human review required; separate architect approval.

## Public interfaces added

- `analyzeTestGaps`, `assessTestGapCompatibility`, `deriveGapScenarios`, `assessScenarioEvidence`
- Gap contracts: `TestGapRequest`, `TestGapReport`, classifications, scenarios, assessments
- Projections: summary, by rule/feature/API/requirement, matching/partial/conflict/unresolved, completeness
- `FROZEN_GAP_EXPECTATIONS`, `evaluateGapResults` / `evaluateGapScenario`
- Fixture: `buildGapEvaluationFixture`

## Persistent handover

- **Branch / HEAD:** `feature/context-budget-optimization` / `7f4bc1e` (+ uncommitted tree including F10.5; do not reset)
- **No commit / push**
- Next session should read: `AGENTS.md`, ADR, progress, this report, evaluation JSON, `packages/test-intelligence/src/index.ts`, `gap.ts`, `gap-types.ts`, `scenario-derivation.ts`, `assertion-match.ts`, `frozen-gap-expectations.ts`
