# F10.6 — Evidence-backed Risk-based Test Planning

- **Date:** 2026-12-05
- **Status:** COMPLETE — stopped for architect review (no commit)
- **Branch:** `feature/context-budget-optimization` @ `7f4bc1e` (+ large pre-existing uncommitted F6–F10.5 tree; preserved)
- **ADR:** `docs/architecture/test-intelligence-adr.md`
- **Package:** `@fssync/test-intelligence` (TI snapshot schema `1.0.0`; planning contracts `1.0.0`; policy schema `1.0.0`)
- **Evaluation JSON:** `docs/iterations/f10-6-planning-evaluation.json`
- **Frozen expectations:** `packages/test-intelligence/src/frozen-planning-expectations.ts`
- **Frozen manifest:** `packages/test-intelligence/src/frozen-planning-manifest.json`
- **Example plan:** `packages/test-intelligence/examples/test-plan-full.json`
- **Projection examples:** `packages/test-intelligence/examples/plan-projections.json`
- **Generation-ready / blocked examples:** `packages/test-intelligence/examples/generation-ready-handoffs.json`, `generation-blocked-handoffs.json`
- **Planning policy:** `docs/architecture/test-intelligence-adr.md` (F10.6 section) + `defaultTestPlanPolicy()` / `mergeTestPlanPolicy()` / `validateTestPlanPolicy()`

## 1. F10.5 evaluation checkpoint

Retained F10.5 evaluation JSON confirms:

| Metric | Result |
| --- | --- |
| Potential gap detection precision | 10/10 |
| Potential gap detection recall | 10/10 |
| Partial scenario evidence accuracy | 8/8 |
| Conflict classification accuracy | 12/12 |
| Unsupported/unresolved accuracy | 10/10 |
| Evidence-reference accuracy | 85/85 |
| False positives / false negatives | none on frozen populations |
| Duplicate scenarios / findings | 0 / 58 |
| G01–G36 | 36/36 preserved |
| Critical negatives | 18/18 |

### G04 positive-only min-length rule

| Field | Value |
| --- | --- |
| Determination | **Fixture implementation correction consistent with frozen ground truth** |
| Detail | `rule:title-min-length-pos-only` isolates positive-only boundary evidence for G04 so G03 can keep matching both boundaries |
| Semantic ground truth changed? | **No** |
| Evaluation semantics changed? | **No** |
| Invalid expectation corrected? | **No** |

No critical F10.5 defect requiring reopen before planning. Historical provenance (`originalSourceSnapshotId`) remains preserved. Gap-specific P/R was available in retained artifacts (not missing). Formal stratified discovery accuracy and real-world accuracy remain F10.10 carry-forwards.

## 2. Architecture and reused infrastructure

```text
TestPlanRequest (+ optional policy)
  → compatibility assessment
  → candidate actions from F10.4 impact + F10.5 gap
  → evidence-backed risk assessment
  → lowest adequate test-level selection
  → existing-test reuse assessment
  → redundancy elimination
  → deterministic prioritization + dependencies
  → budget truncation (critical overflow explicit)
  → validated TestPlan + bounded projections
```

Reused: F10.1 scenario/risk/level contracts, F10.2 inventory/assertions/modifiers/parameterization, F10.3 associations, F10.4 impact reports/recommendations, F10.5 gap findings/scenarios, docs evidence references.

No second graph, impact engine, gap engine, MCP tools, test generation/execution, or requirement mutation.

## 3. Risk assessment semantics

Separate dimensions: business criticality, technical impact, change exposure, evidence confidence, analysis completeness, existing assertion evidence, planning urgency.

- Unknown business criticality is explicit (`unknownBusinessCriticality`).
- Insufficient evidence ≠ low risk.
- Critical unresolved scenarios stay P0/P1 investigation — not silent deferral.
- Risk factors retain evidence ids and optional `policyProvenance`.
- Keyword-only financial criticality is forbidden (`inventedFromKeyword: false`).

## 4. Priority policy

Priorities: `P0` | `P1` | `P2` | `P3` | `UNDETERMINED`.

Caller-defined `criticalRequirementIds` / `criticalFeatureIds` / `criticalBusinessRuleIds` override default heuristics. Default policy is conservative and product-agnostic. Each item records `priorityRationale`.

## 5. Test-level selection

Levels: `UNIT` | `COMPONENT` | `CONTRACT` | `INTEGRATION` | `END_TO_END` | `UNKNOWN`.

Selection uses layer + intended behavior + enforcement/persistence boundaries. Records minimum adequate, acceptable higher, inadequate, why lower is insufficient, and alternatives when incomplete. Unit is never treated as real DB verification; mock ≠ persistence; FE UI ≠ backend authz; E2E not forced for pure calculation.

## 6. Existing-test reuse

- `RUN_EXISTING` from F10.4 recommendations when identity is valid and not removed.
- Skipped/todo → `REVIEW_EXPECTATION` (modifiers not silently changed).
- Removed → never `RUN_EXISTING`.
- `EXTEND_EXISTING` for partial compatible same-subject evidence.
- `ADD_PARAMETER_CASE` only for known static parameterized declarations.
- Dynamic parameter providers → `INVESTIGATE`.

## 7. New-test recommendation semantics

`CREATE_NEW_TEST` only when scenario authority/provenance is explicit, evidence is missing/insufficient, reuse is inadequate, and expected behavior is sufficiently specified. Characterization proposals remain labeled non-normative. NL-only / unresolved / conflict → review or investigate, not generation-ready create.

## 8. Conflict and uncertainty handling

Conflicts → `REVIEW_EXPECTATION` with generation blocked. Stale/historical evidence retains provenance and is not relabeled current. Incomplete discovery → broader verification / investigate — never safe-to-skip.

## 9. Redundancy elimination

Identical actions for one scenario are deduplicated. Frontend vs backend enforcement, distinct actors/outcomes/requirement revisions, and distinct verification boundaries are preserved.

## 10. Generation readiness

Code-producing actions carry `GenerationHandoff` with readiness, level, framework, scenario origin, preconditions, evidence, blocking uncertainties, and human-review flags. No code is generated. Unresolved semantics / conflicts / NL requirements are generation-blocked.

## 11. Planning dependencies and limits

Dependencies are deterministic and acyclic (review/investigate before generate/extend). Budget truncation never silently drops critical items; overflow emits `CRITICAL_ITEMS_EXCEED_BUDGET` and marks completeness partial/incomplete.

## 12. Raw evaluation metrics (synthetic supported patterns)

| Metric | Numerator / Denominator | Ratio |
| --- | --- | --- |
| Planning action accuracy | 36 / 36 (action-bearing scenarios in aggregate gate) | ≥ 0.90 |
| New-test recommendation precision | see evaluation JSON | ≥ 0.90 |
| New-test recommendation recall | see evaluation JSON | ≥ 0.85 |
| Adequate test-level selection | see evaluation JSON | ≥ 0.90 |
| Generation-readiness accuracy | see evaluation JSON | ≥ 0.95 |
| Evidence-reference accuracy | see evaluation JSON | 1.00 |
| P01–P36 | **36/36** | |
| Critical negatives | **22/22** | |

## 13. False positives and false negatives

None on the frozen supported planning populations in this evaluation run (see JSON).

## 14. Critical negative controls

All 22 passed (see evaluation JSON), including no automatic create-per-gap, no removed-test execution, no historical relabel, no cross-project accept, no fabricated execution, no requirement mutation, no code generation/execution, no silent critical budget drop.

## 15. Performance observations

Example full-fixture plan (volatile): total planning on the order of tens of ms; candidate/final counts and `naiveOneNewTestPerGapCount` recorded in `executionMetrics` as a structural comparison only. Not a CI/runtime/token-savings claim.

## 16. Exact regression test counts

```text
pnpm exec vitest run \
  packages/test-intelligence \
  packages/react-analyzer/src/frontend-test-observations.test.ts \
  tests/no-execute.test.ts \
  --pool=forks --maxWorkers=3
→ 8 files / 133 tests passed
```

## 17. Build, lint, typecheck

```text
pnpm --filter @fssync/test-intelligence build && typecheck
pnpm exec eslint packages/test-intelligence
→ pass
```

## 18. Known limitations

- F10.2 formal stratified discovery/assertion accuracy still unavailable (F10.10)
- F10.3 ambiguous formatLabel B assertion association still unresolved (F10.10)
- F10.4 indirect impact GT population still size 1 (F10.10)
- Real-world Test Intelligence / planning accuracy not established (F10.10)
- Synprivx planning smoke skipped — no compatible TI+docs+gap+impact subset wired
- Planning fixture is **isolated-manual**
- No F10.7+ generation/execution/MCP

## 19. Recommended F10.7 scope

Controlled test generation from generation-ready handoffs only — proposals, not approved requirements; no blind writes; separate architect approval.

## Public interfaces added

- `planTests`, `assessTestPlanCompatibility`
- `defaultTestPlanPolicy`, `mergeTestPlanPolicy`, `validateTestPlanPolicy`
- Planning contracts: `TestPlanRequest`, `TestPlan`, `TestPlanItem`, actions/priorities/risk/level/reuse/generation/dependencies
- Projections: summary, by priority/level/action, run/extend/param/create/review/investigate, generation-ready/blocked, deferred/omitted, by feature/rule/API/requirement
- `FROZEN_PLANNING_EXPECTATIONS`, `evaluatePlanningResults` / `evaluatePlanningScenario`
- Fixture: `buildPlanningEvaluationFixture`

## Persistent handover

- **Branch / HEAD:** `feature/context-budget-optimization` / `7f4bc1e` (+ uncommitted tree including F10.6; do not reset)
- **No commit / push**
- Next session should read: `AGENTS.md`, ADR, progress, this report, evaluation JSON, `packages/test-intelligence/src/index.ts`, `plan.ts`, `plan-types.ts`, `plan-policy.ts`, `plan-compatibility.ts`, `plan-projections.ts`, `frozen-planning-expectations.ts`
