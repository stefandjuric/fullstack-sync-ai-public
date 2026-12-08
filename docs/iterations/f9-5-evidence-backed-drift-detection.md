# F9.5 — Evidence-Backed Documentation and Requirement Drift Detection

- **Date:** 2026-12-05
- **Status:** complete — stopped for architect review (no commit)
- **Schema:** documentation `1.0.0` (additive drift contracts)
- **Evaluation JSON:** `docs/iterations/f9-5-drift-evaluation.json`
- **Example report:** `packages/docs/examples/f9-5-drift-report.md`

## Architect inputs preserved

- F9.4 provisionally accepted at reported level
- Bounded integrity checkpoint before drift (no broad association re-optimization)
- F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**
- Benchmark artifacts and production retrieval defaults unchanged
- No commits / MCP tools / embeddings / live Synprivx edits
- Approved requirements are never auto-edited by drift

## 1. Bounded F9.4 integrity checkpoint

Reused `docs/iterations/f9-3-feature-discovery-evaluation.json` and `docs/iterations/f9-4-traceability-evaluation.json`. Did not rerun F8 retrieval or a full F9.2 extraction campaign.

### Why assigned + unassigned = 1114 (not 1115)

F9.4 reported **assigned 207** + **unassigned 907** = **1114**, with inventory **1115**.

Root cause: **one observation** had membership `ambiguous` **with a non-null `featureId`** and was excluded from both the assigned bucket (direct|indirect|shared) and the unassigned bucket. F9.4 eval recorded `ambiguousEdgesWithFeatureId: 1`.

Fix (narrow, inventory-only):

- `ObservationInventoryReconciliation.ambiguousOnlyRuleCount`
- Mutually exclusive partitions: `assigned + ambiguousOnly + unassigned === outputRuleCount`
- Current verify on frozen Synprivx: **207 + 1 + 907 = 1115**, `reconciled: true`

Shared associations remain inside **assigned** when present; they did not create the off-by-one. The gap was separately classified **ambiguous-only**.

### Previously assigned rules that lost associations

Aggregate delta F9.3 → F9.4: **577 → 207** (≈ **370** rules left the assigned bucket).

F9.3 did not persist per-rule assignment lists, so this is an aggregate. Interpretation from strategy change (not observation deletion):

- File-proximity “direct” membership removed → many rules become **unassigned** or **shared**
- Ambiguous edge fan-out collapsed (11896 → 47)
- Observations remain in inventory (1115 → 1115)

### Create / publish source-backed subset

| Check | Result |
| --- | --- |
| Create feature | `POST admin content` |
| Publish feature | `POST content publish` |
| Overlapping rule ids | **0** |
| Incorrect create↔publish merge | **false** |
| Create assigned rules (sample) | Auth / RequireAuthorization / actor gates stay on create |
| Publish assigned rules (sample) | Publish-related DTO/validation observations stay on publish |

Verdict: ambiguity reduction preserved meaningful create/publish traceability. Lost “assignments” in the aggregate are predominantly **removed incorrect file-fan-out**, not lost unique create/publish ownership. No additional ownership defect requiring a broad campaign; inventory partition regression covered in tests.

### Remaining traceability limitations

- High unassigned count by design (refuse file-fan-out precision theater)
- Shared helpers intentionally non-unique
- Rare ambiguous-with-featureId must stay in the partition sum
- Not a complete real-world association accuracy study

## 2. Drift detection engine (`@fssync/docs`)

Primary API: `detectDocumentationDrift({ baseline, candidate, baselineAssociations?, candidateAssociations? })` → `DriftReport`.

Also exported: `assessSnapshotCompatibility`, `matchBusinessRules`, `compareStructuredConditions`, `renderDriftReportMarkdown`.

### Contracts

`DriftReport`, `DriftFinding`, `DriftCategory`, `DriftSeverity`, `DriftClassification`, `EvidenceComparison`, `RequirementImpact`, `FeatureImpact`, `AnalysisCoverage`, `UnresolvedComparison`, extended `DocumentationRevisionPair`.

Severity is separate from `evidenceStrength` (not calibrated probability). `mutatesApprovedRequirements` is always `false`.

### Compatibility

Fail-closed / unresolved when project identity or analyzer/scope incompatibility prevents removal claims. Distinguishes comparable / partially-comparable / incompatible.

### Rule matching

Exact logical id → evidence content-hash + category (line-shift tolerant) → symbol + condition fingerprint. Ambiguous candidates are not silently merged.

### Condition comparison (bounded)

Equality/inequality polarity, truthy/falsy, numeric bounds, set membership (`in (...)`), explicit AND/OR custom raw forms, outcome deltas. Opaque / incompatible operands → unresolved. No expression execution; no unrestricted symbolic reasoning.

### Categories covered where evidence permits

New/removed rules, condition/outcome/category-specific changes, stale evidence, missing evidence, feature/test/requirement association churn, potential divergence, confirmed static contradiction, unresolved comparison.

Formatting/comments/line shifts with equivalent supported semantics do not emit semantic drift.

## 3. Evaluation scenarios (A–D)

| Scenario | Behavior |
| --- | --- |
| A | Implementation condition/outcome changes; approved requirement statement unchanged |
| B | Removed observations → removed-rule / missing-evidence findings; requirements not edited |
| C | Frontend-oriented description churn does not claim backend satisfaction |
| D | Test association churn does not prove acceptance-criteria coverage |

Frozen Synprivx auth-drop smoke: 26 findings; `mutatesApprovedRequirements: false`.

## Tests

```text
pnpm --filter @fssync/docs build && typecheck
pnpm exec vitest run packages/docs
pnpm exec vitest run tests/no-execute.test.ts
node scripts/f9-5-integrity-and-drift-eval.mjs
```

## Known limitations

1. Bounded condition language — many custom/opaque guards stay unresolved  
2. No automatic requirement revisions or satisfaction claims  
3. Association-store comparison is optional input (lifecycle store not embedded in snapshot)  
4. F8.23 remains blocked / inconclusive  
5. No new MCP documentation tools (F9.7)

## Recommended F9.6 scope

Incremental documentation updates that reuse F9.5 drift findings without rewriting approved requirements.
