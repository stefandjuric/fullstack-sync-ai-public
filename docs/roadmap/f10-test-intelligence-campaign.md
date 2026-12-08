# F10 — Test Intelligence Campaign (Provisional)

- **Status:** Provisional roadmap — **F10.1–F10.9 implemented**; F10.8 **PARTIAL**; F10.10 real-world evaluation **COMPLETE** (stopped for architect review) — overall static+passive MCP pilot readiness; do not begin F11 without acceptance
- **ADR:** `docs/architecture/test-intelligence-adr.md`
- **Progress:** `docs/roadmap/f10-test-intelligence-progress.md`
- **Predecessor:** F9 Living Documentation — `READY_FOR_CONTROLLED_DEVELOPER_PILOT`

## Campaign objective

Deterministic Test Intelligence for inventory, frameworks, cases/suites, assertions, tested subjects, test↔source/API/rule/requirement relationships, change impact, gaps, risk-based planning, generation, controlled execution, and quality evaluation — without inventing a second graph or collapsing observed vs approved behavior.

## Iteration plan

### F10.1 — Test Intelligence Foundation

- **Objective:** Versioned contracts, ADR, capability inventory, focused fixture validation
- **Dependencies:** F9 contracts/graph/evidence; architect acceptance of F9.9 + F10.1 auth
- **Supported scope:** Contracts + persistence + identity + fixture; no discovery/execution engines
- **Deliverables:** `@fssync/test-intelligence`, ADR, campaign/progress/iteration docs, fixture, tests
- **Acceptance:** See F10.1 iteration report gates
- **Safety:** No target test execution; no MCP changes; no requirement mutation
- **Evaluation:** Unit/contract tests + no-execute regressions

### F10.2 — Test Discovery and Assertion Intelligence

- **Objective:** Static discovery adapters (Vitest/Jest/RTL/xUnit/NUnit/MSTest as feasible) populating foundation records; structured assertion extraction where reliable
- **Dependencies:** F10.1
- **Supported scope:** Read-only AST/Roslyn observation → contracts; explicit unsupported paths
- **Deliverables:** Adapters, evaluation fixtures, precision/miss reporting
- **Acceptance:** Prefer miss over guess; no execution; identities stable where evidence allows
- **Safety:** No `eval`/emit on scanned tests; extend no-execute
- **Evaluation:** Synthetic + bounded real project samples

### F10.3 — Test Traceability

- **Objective:** High-quality test↔subject associations using graph + docs ids
- **Dependencies:** F10.2 (or manual associations) + F9 docs
- **Supported scope:** Classification/review semantics already in foundation; improve evidence-backed linking
- **Deliverables:** Association builders, ambiguity handling, docs bridge
- **Acceptance:** No satisfaction claims; unassigned rules/tests allowed
- **Safety:** No auto-approval of associations as requirements
- **Evaluation:** Precision on fixture + stratified samples

### F10.4 — Test Impact Analysis

- **Objective:** Change impact → affected tests via existing graph impact (no second graph)
- **Dependencies:** F10.3 + `analyzeChangeImpact`
- **Supported scope:** Static dependents of subjects → associated tests
- **Deliverables:** Impact APIs over existing graph
- **Acceptance:** Reachability ≠ breakage prediction (same honesty as F8 impact)
- **Safety:** Read-only graph walk
- **Evaluation:** Fixture mutations + deterministic path checks

### F10.5 — Test Gap Detection

- **Objective:** Potential gaps between requirements/rules/scenarios and assertion evidence
- **Dependencies:** F10.3–F10.4; scenario records
- **Supported scope:** Explicit unresolved comparisons; never silent satisfaction
- **Deliverables:** Gap findings with evidence limitations
- **Acceptance:** Partial requirement coverage must not report satisfied
- **Safety:** No requirement rewrites
- **Evaluation:** Seeded gap fixtures (Draft-only vs Archived-only)

### F10.6 — Risk-based Test Planning

- **Objective:** Propose lowest adequate test level using risk dimensions (not keyword-only scoring)
- **Dependencies:** F10.5
- **Supported scope:** Planning proposals; human review
- **Deliverables:** Plan records consuming foundation risk/level enums
- **Acceptance:** Prefer adequate level over maximizing test count
- **Safety:** No automatic execution/generation commitment
- **Evaluation:** Rubric on synthetic plans
- **Status:** Implemented — see `docs/iterations/f10-6-risk-based-test-planning.md` (pending architect review)

### F10.7 — Test Generation

- **Objective:** Controlled generation of proposed tests/scenarios from gaps/plans
- **Dependencies:** F10.6
- **Supported scope:** Generated artifacts as proposals; not approved requirements
- **Deliverables:** Generators with explicit unsupported markers
- **Acceptance:** Human review required before treating as inventory truth
- **Safety:** No blind write into product repos; no AI provider required by default
- **Evaluation:** Snapshot tests of proposed outputs
- **Status:** Implemented — see `docs/iterations/f10-7-hybrid-test-generation.md` (pending architect review)

### F10.8 — Test Execution and Quality Evaluation

- **Objective:** Optional authorized runner references + quality metrics (flakes, assertion quality signals)
- **Dependencies:** Separate safety design + F10.2 inventory
- **Supported scope:** Explicit opt-in execution; sandboxed; never default
- **Deliverables:** Runner provenance, `TestExecutionReference` population
- **Acceptance:** Static path never emits PASSED/FAILED; execution isolated from scan pipeline
- **Safety:** Hard authorization; no production host starts; resource limits
- **Evaluation:** Controlled fixture runs only

### F10.9 — MCP Test Intelligence Integration

- **Objective:** Read-only MCP tools over persisted test intelligence (additive; preserve existing tools)
- **Dependencies:** F10.3+ useful surfaces; architect approval
- **Supported scope:** Inventory/traceability/impact/gap read APIs
- **Deliverables:** Tools + docs; character budgets
- **Acceptance:** Existing 13 tools unchanged unless explicitly versioned
- **Safety:** No regeneration/execution via MCP by default
- **Evaluation:** Budget packing + task rubrics

### F10.10 — Real-world Evaluation

- **Objective:** Bounded real-project evaluation (e.g. Synprivx) with explicit analyzer budgets
- **Dependencies:** Prior iterations as available
- **Supported scope:** Frozen snapshots; no live product mutation
- **Deliverables:** Evaluation JSON/MD; remediation backlog
- **Acceptance:** Honest PARTIAL vs READY gates; no fabricated coverage %
- **Safety:** Budget caps; no paid AI sessions unless separately approved
- **Evaluation:** Pre-registered metrics and negatives
- **Status:** COMPLETE — see `docs/iterations/f10-10-real-world-test-intelligence-evaluation.md` and `docs/iterations/f10-test-intelligence-final-report.md` (stopped for architect review; no commit)

## Global safety boundaries

- No duplicate dependency graph or source index
- No automatic requirement approval or mutation
- No embeddings / new retrieval algorithms unless separately approved
- No target application execution in foundation phases
- Prefer missed links over invented ones
