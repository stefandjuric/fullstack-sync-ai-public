# Test Planning Policy (F10.6)

- **Schema:** `TEST_PLAN_POLICY_SCHEMA_VERSION` = `1.0.0`
- **APIs:** `defaultTestPlanPolicy()`, `mergeTestPlanPolicy()`, `validateTestPlanPolicy()`
- **Package:** `@fssync/test-intelligence`

## Purpose

Provide a small deterministic, versioned planning policy so callers can express business priorities and bounds without hardcoding product-specific heuristics into the planner.

## Default conservative policy

- `policyKind: 'default-conservative'`
- Empty critical requirement/feature/rule id lists
- Preferred levels: UNIT → COMPONENT → CONTRACT → INTEGRATION → END_TO_END
- Empty supported frameworks (inferred from inventory when present)
- Default budgets: maxPlanItems 200, maxCandidateActions 500, maxEvidencePerItem 12
- Explicit notes that unknown business criticality remains unknown

## Caller-defined overrides

Callers may supply:

- `criticalRequirementIds`
- `criticalFeatureIds`
- `criticalBusinessRuleIds`
- `preferredTestLevels`
- `supportedFrameworks`
- `existingTestConventions` (preferred directories/notes — exact file paths are not invented)
- `maxPlanItems` / `maxCandidateActions` / `maxEvidencePerItem`
- `executionConstraints` / `infrastructureConstraints`

Policy provenance is retained on risk factors via `policyProvenance` when criticality comes from caller ids.

## Distinctions preserved

| Concern | Policy role |
| --- | --- |
| Default heuristics | Evidence-backed categorical assessment only |
| Human-defined priorities | Explicit critical ids |
| Planning budget | Truncation/reporting only — not business priority |
| Cost / duration estimates | Not fabricated; caller-provided costs keep provenance if later added |

## Non-goals

- No private-customer-repository-specific hardcoded priorities
- No requirement that every feature be configured before planning is useful
- No calibrated probability scores presented as truth
- No automatic execution or generation authorization
