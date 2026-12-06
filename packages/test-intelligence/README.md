# `@fssync/test-intelligence`

F10 Test Intelligence: versioned contracts, identity helpers, Zod validation, atomic JSON persistence, docs `TestReference` bridge, F10.2 static discovery/assertion normalization, F10.3 evidence-backed test traceability, F10.4 evidence-backed test impact analysis, F10.5 evidence-backed test gap detection, F10.6 evidence-backed risk-based test planning, and F10.7 evidence-backed hybrid test generation.

## Scope

**In scope (F10.1–F10.7):** schema `1.0.0` (additive fields), validation, persistence, docs bridge, foundation fixture, `discoverTestsToIntelligence`, `associateTestsToIntelligence`, bounded traceability projections, `analyzeTestImpact`, impact projections, `analyzeTestGaps`, gap projections, `planTests`, planning projections, versioned planning policy, `generateTests`, generation projections, framework support/generation capability matrices.

**Out of scope:** automatic patch application, test runners / mutation engines, MCP tools, requirement satisfaction claims, safe-to-skip guarantees, COVERED/UNCOVERED booleans, LLM invocation, claiming runtime validity from static checks.

## Public entry

```ts
import {
  discoverTestsToIntelligence,
  associateTestsToIntelligence,
  analyzeTestImpact,
  analyzeTestGaps,
  planTests,
  generateTests,
  defaultTestPlanPolicy,
  getAssociationsForTest,
  getTestsForBusinessRule,
  projectImpactedTests,
  projectGapFindingsForBusinessRule,
  projectPlanSummary,
  projectGenerationReadyActions,
  projectGenerationSummary,
  projectDeterministicProposals,
  projectAgentAssistedPackages,
  buildFoundationTestIntelligenceArtifact,
  validateTestIntelligenceArtifact,
  toDocsTestReference,
  F10_2_FRAMEWORK_SUPPORT_MATRIX,
  F10_7_FRAMEWORK_GENERATION_CAPABILITIES,
  FROZEN_TRACEABILITY_EXPECTATIONS,
  FROZEN_IMPACT_EXPECTATIONS,
  FROZEN_GAP_EXPECTATIONS,
  FROZEN_PLANNING_EXPECTATIONS,
  FROZEN_GENERATION_EXPECTATIONS,
  TEST_INTELLIGENCE_SCHEMA_VERSION,
  TEST_IMPACT_SCHEMA_VERSION,
  TEST_GAP_SCHEMA_VERSION,
  TEST_PLAN_SCHEMA_VERSION,
  TEST_GENERATION_SCHEMA_VERSION,
} from '@fssync/test-intelligence';
```

Frontend observations are produced by `@fssync/react-analyzer` (`extractFrontendTestObservations`). Backend observations reuse Roslyn `tests[]`.

## F10.3 association semantics

Associations keep separate dimensions for relationship type, evidence classification, human review status, and freshness. `satisfactionClaim` remains `unverified`. Structural links are distinct from assertion-level behavioral evidence. Reviewed/rejected history is preserved when current analysis is incomplete. Containing `sourceSnapshotId` may be normalized for snapshot validation; `originalSourceSnapshotId` retains prior provenance; evidence ids are not rewritten.

## F10.4 impact semantics

`analyzeTestImpact` maps supported change inputs through existing `analyzeChangeImpact` and F10.3 associations into classified findings and deterministic recommendations. Reachability is not breakage prediction. Incomplete analysis recommends broader verification and never treats an empty impacted-test list as safe omission.

## F10.5 gap semantics

`analyzeTestGaps` derives bounded non-normative scenarios from business rules and approved requirements, selects candidate tests via F10.3 associations, and classifies static assertion evidence (matching / partial / structural / potential gap / conflict / stale / unresolved / insufficient discovery). Matching static evidence does not mean the test passed. Potential gaps are not defects. Derived scenarios are never auto-promoted to approved requirements.

## F10.6 planning semantics

`planTests` consumes compatible impact and gap reports to produce a prioritized `TestPlan`. Actions distinguish execution, extension, parameterized reuse, creation, expectation review, investigation, broader verification, and deferral. Risk and uncertainty stay separate; unknown business criticality remains explicit. Lowest adequate test level is selected from verification-boundary evidence. Generation-ready handoffs prepare F10.7 without generating code. Plans are recommendations, not authorization to modify or execute the target project. See `docs/architecture/test-planning-policy.md`.

## F10.7 generation semantics

`generateTests` revalidates F10.6 generating actions and prerequisites, then selects DETERMINISTIC, AGENT_ASSISTED, or NONE. Deterministic adapters cover a documented Vitest/Jest subset and xUnit patterns; complex/RTL/NUnit/MSTest and integration scenarios use agent packages. Proposals are reviewable only — no patch apply, no target writes, no test execution, no LLM. Static validation ≠ compilation ≠ runtime. See `docs/architecture/test-generation-static-validation.md` and `F10_7_FRAMEWORK_GENERATION_CAPABILITIES`.

## Boundaries

- Reuses `@fssync/docs` `EvidenceReference`; does not duplicate it.
- Thin docs `TestReference` remains `coverageClaim: 'discovered-only'`.
- Static discovery/traceability/impact/gap/planning/generation must not emit execution `PASSED` / `FAILED`.
- Associations never claim requirement satisfaction.
- Production frontend source analysis still excludes `*.test|spec` files.
- No second dependency graph or source index.
- No MCP tools through F10.7.
- Framework generation adapters remain internal (no separate package).

See `docs/architecture/test-intelligence-adr.md`.
