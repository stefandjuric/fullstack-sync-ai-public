# F10.4 — Evidence-backed Test Impact Analysis

- **Date:** 2026-12-05
- **Status:** COMPLETE — stopped for architect review (no commit)
- **Branch:** `feature/context-budget-optimization` @ `7f4bc1e` (+ large pre-existing uncommitted F6–F10.3 tree; preserved)
- **ADR:** `docs/architecture/test-intelligence-adr.md`
- **Package:** `@fssync/test-intelligence` (TI snapshot schema `1.0.0`; impact contracts `1.0.0`)
- **Evaluation JSON:** `docs/iterations/f10-4-impact-evaluation.json`
- **Frozen expectations:** `packages/test-intelligence/src/frozen-impact-expectations.ts`
- **Frozen manifest:** `packages/test-intelligence/src/frozen-impact-manifest.json`
- **Example report:** `packages/test-intelligence/examples/impact-report-i01.json`
- **Projection examples:** `packages/test-intelligence/examples/impact-projections.json`

## 1. F10.3 integrity checkpoint

### A. Historical association provenance

| Identity | Role | Behavior on preserve |
| --- | --- | --- |
| Containing Test Intelligence snapshot `identity.sourceSnapshotId` | Snapshot envelope | Unchanged |
| Association `sourceSnapshotId` | **Containing-snapshot referential integrity** | Rewritten to current containing snapshot id so Zod validation passes |
| Association `originalSourceSnapshotId` (F10.4 additive) | Structured original provenance | Set from prior association `sourceSnapshotId` when rewritten |
| Evidence `evidenceIds` / evidence records | Source evidence identity | **Not rewritten** |
| Freshness `historical` / `stale` | Non-current marker | Preserved; does **not** substitute for structured provenance |
| Requirement revision on association | Historical requirement identity | Preserved on the association record |

**Assessment:** Only the containing association `sourceSnapshotId` was normalized. Historical evidence is not relabeled as current. Free-text limitations remain; F10.4 adds `originalSourceSnapshotId` so provenance is structured. Narrow fix + regression in `traceability.test.ts` / `impact.test.ts`.

### B. Assertion-outcome evaluation (F10.3 retained)

- **Precision 11/11:** population = assertion-outcome associations; TP = valid `assertionId` ownership.
- **Recall 10/11:** population = assertions on tests with subjects (non-unsupported); TP = any association carrying that `assertionId`.
- Populations differ; do not assume shared TP set.
- **Miss:** `tassert:091e8a256e00b469` on `ambiguous formatLabel B`.
- **Root cause:** ambiguous multi-candidate resolution emits `AMBIGUOUS` associations without populating `directSubjects`, so `associateAssertions` creates no assertion-owned link.
- **Disposition:** noncritical for impact (structural associations still exist); carry to F10.10. No full F10.3 re-evaluation.

## 2. Architecture and reused infrastructure

```text
TestImpactChangeInput
  → compatibility assessment
  → normalize seeds (files/symbols/API/rules/features/requirements/tests)
  → analyzeChangeImpact (@fssync/core) on ProjectGraphSnapshot
       or reversed TraceabilityGraphView adapter
  → F10.3 associations / subjects lookup
  → documentation ChangeSet + drift findings
  → classify findings + deterministic recommendations
  → validated TestImpactReport + bounded projections
```

Reused: `analyzeChangeImpact`, F10.3 associations/projections, docs `DocumentationChangeSet` / `DriftFinding`, `EvidenceReference`, existing snapshot validation patterns.

No second graph, no MCP tools, no execution, no gap/risk engines.

## 3. Supported change inputs

Explicit changed files/symbols; precomputed `ChangeImpact`; `DocumentationChangeSet`; drift findings; API operations; business rules; features; requirement revisions; test files/cases/assertions/fixtures; deleted/renamed/added subjects; removed tests; formatting-only; global config / unsupported dependency flags; incomplete-analysis flag.

## 4. Direct and indirect impact

- **Direct:** reliable F10.3 associations to changed subjects/rules/APIs (not `indirect-dependency`, not import-only).
- **Indirect:** `analyzeChangeImpact` dependents + F10.3 `indirect-dependency` paths; bounded depth/fan-out; paths retained.
- Import-only / module-only walks → `POTENTIALLY_AFFECTED`, never confirmed direct.
- Same-file unrelated symbols are not auto-marked direct.

## 5. Business-rule and API impact

Rule and API identity matching via associations. Rules without graph membership supported when source-backed associations exist. Mocked frontend API interactions stay `POTENTIALLY_AFFECTED` with explicit “not backend verification” limitations.

## 6. Requirement revision impact

Changed approved requirement revisions surface `POTENTIALLY_AFFECTED` for associated tests. `satisfactionClaim` always `unverified`. No requirement mutation.

## 7. Assertion-level impact

Changed assertion ids and assertion-owned associations produce `AffectedAssertionReference` entries. Structural test impact does not imply every assertion is behaviorally affected.

## 8. Conservative fallback

Incompatible/cross-project → blocked + broader verification. Incomplete/stale/global-config → incomplete completeness + broader verification. Empty impacted lists never imply safe omission when incomplete. `NO_IMPACT_IDENTIFIED` ≠ safe-to-skip guarantee.

## 9. Raw evaluation metrics (synthetic)

| Metric | Numerator / Denominator | Ratio |
| --- | --- | --- |
| Direct impacted-test precision | 11 / 11 | 1.00 |
| Direct impacted-test recall | 11 / 11 | 1.00 |
| Indirect impacted-test precision | 1 / 1 | 1.00 |
| Indirect impacted-test recall | 1 / 1 | 1.00 |

Scenarios I01–I26: **26/26** passed. Critical negatives: **12/12** passed.

## 10. False positives / false negatives

None on frozen direct/indirect ground-truth populations in this evaluation run.

## 11. Unsupported / unresolved patterns

- Ambiguous unqualified symbols (I24)
- Backend subjects without FE associations → `NO_IMPACT_IDENTIFIED` within analyzed scope (I04/I06)
- Formal F10.2 stratified accuracy still unavailable
- Analyzer-level incremental analysis still unsupported
- Synprivx smoke skipped

## 12. Critical negative controls

All passed (see evaluation JSON), including import-only, same-file fan-out, shared infra, mock≠backend, historical provenance, incomplete≠deletion, empty≠safe-skip, cross-project, satisfaction, execution, removed-test, formatting-only.

## 13. Performance observations

Example I01 (volatile): total ~6ms; 3 candidate/selected tests. Not a CI or token-savings claim.

## 14. Exact regression test counts

```text
pnpm exec vitest run \
  packages/test-intelligence \
  packages/react-analyzer/src/frontend-test-observations.test.ts \
  tests/no-execute.test.ts \
  --pool=forks --maxWorkers=3
→ 6 files / 55 tests passed
```

## 15. Build, lint, typecheck

```text
pnpm --filter @fssync/test-intelligence build && typecheck
pnpm exec eslint packages/test-intelligence
→ pass
```

## 16. Known limitations

- F10.2 formal stratified P/R unavailable (F10.10)
- F10.3 assertion FN on ambiguous multi-SUT (F10.10)
- Synprivx smoke skipped
- Indirect GT population intentionally small (one frozen pair)
- No F10.5+ gap/risk/planning/generation/execution/MCP

## 17. Recommended F10.5 scope

Test gap detection between requirements/rules/scenarios and assertion evidence — never silent satisfaction; separate architect approval required.

## Public interfaces added

- `analyzeTestImpact`, `assessTestImpactCompatibility`, `traceabilityViewToImpactGraph`
- Impact contracts: `TestImpactRequest`, `TestImpactReport`, classifications, paths, recommendations
- Projections: summary, impacted tests, reasons-for-test, assertions, by API/rule/feature/requirement, unresolved, broader verification
- `FROZEN_IMPACT_EXPECTATIONS`, `evaluateImpactResults` / `evaluateImpactScenario`
- Additive association field: `originalSourceSnapshotId`

## Persistent handover

- **Branch / HEAD:** `feature/context-budget-optimization` / `7f4bc1e` (+ uncommitted tree including F10.4; do not reset)
- **No commit / push**
- Next session should read: `AGENTS.md`, ADR, progress, this report, evaluation JSON, `packages/test-intelligence/src/index.ts`, `impact.ts`, `impact-types.ts`, `frozen-impact-expectations.ts`
