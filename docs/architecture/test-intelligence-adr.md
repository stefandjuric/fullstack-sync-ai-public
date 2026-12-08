# ADR — Test Intelligence (F10.1–F10.7) + Execution Boundary

- **Status:** Accepted for F10.1–F10.7; F10.8 execution lives in separate package (PARTIAL); F10.9 MCP COMPLETE (non-executing); F10.10 real-world evaluation COMPLETE — static+passive MCP pilot readiness; F11.4 remediates publish-endpoint HTTP association/impact, explicit missing graph membership, generation/gap trustworthiness (planning/generation remain experimental for alpha messaging; execution PARTIAL / disabled for public alpha)
- **Date:** 2026-12-06 (updated F11.4)
- **Package:** `@fssync/test-intelligence`
- **Schema:** `1.0.0` (additive optional fields in F10.2–F10.7; no major bump). Impact, gap, planning, and generation contracts each use separate schema `1.0.0`. Planning policy schema `1.0.0`.

## Context

F9 Living Documentation is provisionally accepted at **READY_FOR_CONTROLLED_DEVELOPER_PILOT**. Architect acceptance authorized F10.1–F10.7. Later F10 iterations require separate approval.

Existing capabilities already touch tests lightly:

| Capability | State |
| --- | --- |
| Graph `TEST` node type | Schema-supported; sparsely used |
| Roslyn test observations | Implemented — framework/class/method/span/string assertions; graph nodes often `FUNCTION` + `role:test` |
| Frontend `*.test.ts` analysis | F10.2–F10.7: `listFrontendTestFiles` / `extractFrontendTestObservations` (production source scan still skips tests) |
| Docs `TestReference` | Thin link with `coverageClaim: 'discovered-only'` |
| Impact / evidence / requirements | Core graph impact + docs change/drift reused by F10.4; gap detection reuses rules/requirements/assertions/traceability/impact; planning reuses impact+gap; generation reuses planning handoffs + scenarios |

F10 must not duplicate the dependency graph, invent a second evidence model, or collapse observed implementation / approved requirements / assertions / execution into one claim.

## Decision

### Package boundary

Introduce **`@fssync/test-intelligence`** as a focused package (parallel to `@fssync/docs`):

- Versioned Test Intelligence domain model
- Deterministic identity helpers
- Zod validation + referential integrity
- Local JSON persistence (atomic writes, bounded paths)
- Foundation fixture builders
- Bridge `toDocsTestReference` → existing thin `TestReference`
- F10.2: `discoverTestsToIntelligence`
- F10.3: `associateTestsToIntelligence` + bounded projections
- F10.4: `analyzeTestImpact` + impact projections (reuses `@fssync/core` `analyzeChangeImpact`)
- F10.5: `analyzeTestGaps` + gap projections (reuses assertions, associations, optional impact, docs rules/requirements)
- F10.6: `planTests` + planning projections (reuses impact + gap; versioned policy)
- F10.7: `generateTests` + generation projections (reuses planning handoffs; internal framework adapters)

Dependencies:

```text
@fssync/test-intelligence
  ├─ @fssync/docs            (EvidenceReference, ConfidenceLevel, TestReference bridge, ChangeSet/DriftFinding types, BusinessRuleRecord, ApprovedRequirement)
  ├─ @fssync/core            (Roslyn observations / analyzeAspNetCore / analyzeChangeImpact)
  ├─ @fssync/react-analyzer  (frontend test observations only; F10.2+)
  └─ zod
```

`@fssync/docs` must **not** depend on `@fssync/test-intelligence` (no cycles). Frontend observation contracts remain in `@fssync/react-analyzer` so analyzers do not depend on the full Test Intelligence package. Framework generation adapters remain **internal** to this package (no separate adapter package).

The package does **not** (through F10.7):

- Apply generated patches to target projects or execute generated/target tests
- Build a second graph or source index
- Call AI providers or add external dependencies
- Auto-approve associations as requirements or claim satisfaction
- Guarantee that unselected tests are safe to skip
- Claim COVERED/UNCOVERED booleans or aggregate coverage percent
- Claim compilation or runtime validity from static proposal checks alone

F10.9 registers six **non-executing** MCP tools in `@fssync/mcp-server` that reuse this package’s APIs and projections. MCP still does not apply patches, execute targets, or call AI providers.

### Capability modes the architecture must allow

1. Static test intelligence **without** test execution
2. Test intelligence **without** approved requirements
3. Associations to **unassigned** business rules (no feature membership required)
4. Operation with **incomplete** source analysis (explicit limitations / unresolved)
5. Explicit **unsupported** framework handling (`supportStatus: model-only | planned-adapter | unsupported`)
6. Future controlled execution as a **separate** capability (`TestExecutionReference`)
7. Evidence-backed test impact recommendations without claiming breakage or safe omission
8. Evidence-backed gap findings without claiming defects or requirement dissatisfaction
9. Evidence-backed risk-based plans without generating code or authorizing modifications
10. Evidence-backed hybrid generation (deterministic proposals + agent packages) without apply/execute/LLM

### Observed vs expected vs asserted vs executed (mandatory)

| Layer | Normative? | Produced by static discovery? |
| --- | --- | --- |
| A. Observed implementation behavior | No | Via docs/analyzers (referenced, not rewritten) |
| B. Human-approved expected behavior | Yes | Never auto-derived from tests |
| C. Observed test assertions | No | F10.2 static adapters + unresolved/unsupported markers |
| D. Proposed / derived scenarios | No (`normativeStatus: not-a-requirement`) | F10.5 bounded derivation; never auto-approved |
| E. Actual execution results | Empirical | Never from static discovery (`PASSED`/`FAILED` forbidden unless authorized historical refs) |
| F. Planning recommendations | No | F10.6; not authorization to modify/execute |
| G. Generated proposals / agent packages | No | F10.7; reviewable only; never auto-applied or executed |

### F10.3 association semantics

Keep orthogonal dimensions:

- **Relationship type** (invokes / renders / API / asserts / rule / feature / requirement / indirect / mock / setup)
- **Evidence classification** (existing `TestAssociationClassification`)
- **Human review status**
- **Freshness** (`current` | `stale` | `historical` | `unknown`)

Human review does not transform unsupported static evidence into confirmed runtime behavior. `satisfactionClaim` remains `unverified`.

Canonical resolution prefers imports, catalog identities, graph node ids, and explicit API operations. Unqualified names with multiple candidates stay `AMBIGUOUS`. Graph membership is optional for source-backed associations. Reviewed/rejected history is preserved when current analysis is incomplete.

**Historical provenance:** When preserved associations are merged into a newer snapshot, only the containing association `sourceSnapshotId` is rewritten for referential integrity. `originalSourceSnapshotId` retains the prior identity. Evidence record ids are never rewritten. Freshness markers do not substitute for structured provenance.

### F10.4 impact semantics

- Reuse `analyzeChangeImpact` for graph dependents; do not invent a second impact engine.
- Reuse F10.3 associations for test selection evidence.
- Reuse documentation ChangeSet / drift findings when provided.
- Classifications: `DIRECTLY_AFFECTED` | `INDIRECTLY_AFFECTED` | `POTENTIALLY_AFFECTED` | `TEST_SOURCE_CHANGED` | `HISTORICALLY_ASSOCIATED` | `UNRESOLVED_IMPACT` | `NO_IMPACT_IDENTIFIED`.
- `NO_IMPACT_IDENTIFIED` means no supported path in scope — not a safe-to-skip guarantee.
- F11.4: xUnit/HTTP assertion route text may yield `http-request` invocations; catalog seeding attaches `apiOperation` to `backend:endpoint:*` via `DEPENDS_ON` edges; endpoint change seeds expand to implemented operations. Policy/types without evidence-backed membership must not fabricate impact paths.
- Reachability / association ≠ breakage prediction; `executionStatusClaim` is always `null`; satisfaction remains `unverified`.
- F10.3 `indirect-dependency` associations must not be promoted to direct impact when the dependency changes.

### F10.5 gap semantics

- Derive bounded scenarios from approved structured acceptance, NL requirements (unresolved), observed business rules, API/source/human-authored inputs.
- Preserve distinct scenario origins and authority; never promote derived scenarios to approved requirements.
- Reuse F10.3 associations for candidate tests; do not treat test names or structural links as complete verification.
- Compare scenario input+outcome to assertion evidence; partial and conflicting evidence are first-class.
- Classifications are faceted (matching / partial / structural / potential gap / conflict / stale / unresolved / insufficient discovery) — never a single COVERED boolean.
- Incomplete discovery must not claim confirmed missing tests.
- Frontend/UI and mock evidence cannot eliminate backend/persistence gaps.
- Optional F10.4 impact reports enable scoped / freshness-aware analysis without a second impact engine.
- No test generation, planning, execution, or requirement mutation.

### F10.6 planning semantics

- Consume compatible F10.4 impact and F10.5 gap artifacts; do not reimplement impact or gap engines.
- Actions: `RUN_EXISTING` | `EXTEND_EXISTING` | `ADD_PARAMETER_CASE` | `CREATE_NEW_TEST` | `REVIEW_EXPECTATION` | `INVESTIGATE` | `BROADER_VERIFICATION` | `DEFER`.
- Risk dimensions remain separate from uncertainty; unknown criticality stays explicit.
- Priority is explainable (`P0`–`P3` | `UNDETERMINED`) with rationale; caller policy critical ids are first-class.
- Lowest adequate test level uses verification boundary evidence; `UNKNOWN` when unresolved.
- Existing-test reuse preferred over create; conflicts and NL requirements block generation-ready create.
- Generation handoffs prepare F10.7 but do not generate code or invent unknown target paths.
- Dependencies are validated and acyclic; budget truncation never silently drops critical actions.
- Plans are recommendations, not authorization to modify or execute the target project.
- See also `docs/architecture/test-planning-policy.md`.

### F10.7 generation semantics

- Consume validated F10.6 plan items; independently revalidate generating actions and prerequisites (`GenerationSemantics`).
- Modes: `DETERMINISTIC` | `AGENT_ASSISTED` | `NONE`. Agent context ≠ completed test code.
- Statuses include `GENERATED_PROPOSAL`, `AGENT_CONTEXT_READY`, `BLOCKED`, `UNSUPPORTED`, `STALE_INPUT`, `INCOMPATIBLE_INPUT`, `NOT_APPLICABLE`, `STATIC_VALIDATION_FAILED`.
- Generating actions only: `CREATE_NEW_TEST` | `EXTEND_EXISTING` | `ADD_PARAMETER_CASE`. Readiness flag alone is insufficient.
- Deterministic adapters: Vitest (primary), Jest (compatible subset), xUnit (primary C#). NUnit/MSTest/RTL → agent-assisted initially.
- Preserve scenario boundaries; do not invent signatures, imports, DI, expected values, or complementary scenarios.
- Proposed file changes are reviewable artifacts only — no apply API, no target writes, no dependency installs.
- Static validation ≠ compilation ≠ runtime execution. See `docs/architecture/test-generation-static-validation.md`.
- Lifecycle: `PROPOSED` | `REVIEW_REQUIRED` | `BLOCKED` | `REJECTED` | `STALE` — never fabricated approval/applied/executed/satisfied.
- Capability matrix: `F10_7_FRAMEWORK_GENERATION_CAPABILITIES`.

### Identity

Logical test ids fingerprint framework + project + suite key + name (+ parameterized shape). Association ids prefer relationship type (+ assertion id / requirement revision) when present. Gap scenario ids fingerprint origin, related rule/requirement revision, input/outcome, layer, and actor. Plan item ids fingerprint action + candidate key. Line numbers are never sole keys.

### Coverage terminology

Faceted `TestAnalysisCoverage` only. Forbidden claims are structurally false/null:

- feature fully tested
- requirement satisfied
- business rule completely covered
- associated test passes
- aggregate coverage percent

### Persistence

Schema `1.0.0`, stable key-sorted JSON, atomic temp+rename, optional `rootDir` sandbox. No database or new cache subsystem. Volatile timings live in `executionMetadata` / impact `executionMetrics` / gap `executionMetrics` / plan `executionMetrics` / generation `executionMetrics`, not semantic snapshot identity.

## Consequences

- F10.2 discovery/assertion adapters populate inventory contracts
- F10.3 traceability populates subjects/associations with additive fields
- F10.4 impact produces versioned reports and projections without MCP registration
- F10.5 gap detection produces versioned reports and projections without MCP registration
- F10.6 planning produces versioned plans and projections without MCP registration
- F10.7 generation produces versioned results and projections without MCP registration, apply, or execution
- Roslyn protocol remains `1.0.0-roslyn` with optional additive test fields
- F10.8 controlled execution is implemented in `@fssync/test-execution` (PARTIAL). See `docs/architecture/test-execution-adr.md`. Static TI must not depend on that package.
- F10.9 MCP tools require separate architect approval
- Existing 13 MCP tools remain unchanged through F10.8

## Non-goals (F10.1–F10.7)

Test runners / mutation engines, automatic patch application, embeddings, paid AI / LLM invocation, requirement auto-approval/mutation, live private customer-repository modifications, duplicate graphs, comprehensive E2E analysis, MCP Test Intelligence tools, claiming runtime validity from static checks.
