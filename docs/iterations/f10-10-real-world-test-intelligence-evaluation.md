# F10.10 — Real-world Test Intelligence Evaluation and Final Campaign Acceptance

- **Status:** COMPLETE — stopped for architect review (no commit)
- **Date:** 2026-12-05
- **Branch:** `feature/context-budget-optimization`
- **HEAD:** `7f4bc1e` (+ large pre-existing uncommitted F6–F10.10 tree — do not reset/clean/stash)
- **Evaluation JSON:** `docs/iterations/f10-10-real-world-evaluation.json`
- **Final report:** `docs/iterations/f10-test-intelligence-final-report.md`
- **Matrix:** `docs/iterations/f10-final-acceptance-matrix.json`
- **Manifest / GT:** `docs/benchmarks/f10-real-world-evaluation-manifest.json`, `docs/benchmarks/f10-real-world-ground-truth.json`
- **Raw workspace:** `.local/f10-10-eval/` (gitignored proprietary Synprivx copies)

## 1. Initialization

Repository identity matched the handover (`feature/context-budget-optimization` @ `7f4bc1e`). Existing uncommitted work was preserved. Package layout confirmed (`@fssync/test-intelligence`, `@fssync/test-execution`, `@fssync/test-execution/passive`).

## 2. Phase A — Historical integrity

### F10.9 deferred controls

Frozen deferred ids **M04, M06, M09, M24, M25, M39, M40** now have dedicated passing tests in `ti-tools.test.ts` (fixture enriched for requirement revision + unassigned smoke). Do **not** infer M01–M44 solely from earlier 41/41 regression counts; after this iteration the deferred set is individually covered.

| Class | Count |
| --- | --- |
| Scenarios requested | 44 |
| Individually verified (post-F10.10) | 44 |
| Transport-verified | M43, M44 |
| Analyzer / runner invocations in MCP eval | 0 / 0 |

### F10.7 nine categories without dedicated keys

Recovered from `f10-9-mcp-integration-evaluation.json` / F10.7 report. Classifications:

| Category | Classification |
| --- | --- |
| unsupported complementary scenario | grouped |
| incorrect assertion polarity | **dedicated test added** (+ remediation) |
| deleting existing assertions | grouped (T10/T11) |
| duplicate existing test generation | dedicated T40 |
| dynamic params as static | grouped |
| UI replacing backend authz | grouped (T20 / planning) |
| target dependency install | invariant via F10.8/F10.9 |
| target config execution | invariant via F10.8/F10.9 |
| essential outcome omitted by budget | grouped (T37) + MCP M39 |

Deterministic generation P/R remains **18/18** on frozen `detIds` (excludes path-rejected T33). Assertion/syntax/evidence **19/19** is a separate population including T33.

### Historical metric integrity

- F10.2 formal stratified P/R: **NOT_AVAILABLE** beyond frozen required inventory.
- F10.3 assertion-outcome precision **11/11** vs recall **10/11** — different populations; FN `tassert:091e8a256e00b469` (ambiguous formatLabel B).
- F10.4 indirect impact **1/1** — limited synthetic; not generalized.
- F10.8 paired mutation denominator **1**; real-world mutation **unverified**. F10.8 remains **PARTIAL**.

## 3. Phase B — Snapshot and scopes

Retained snapshot `example-fixture-20261204` under `.local/example-fixture-snapshot` matched f8-18 graph fileHashes **160/160**. Living Documentation reused from `.local/f9-9-eval/baseline`. One new analyzer run: Roslyn semantic discovery (retained `roslyn-analyze.json` had `tests: 0`).

Six scopes R01–R06 recorded in the evaluation manifest (create, publish, authz/ownership, edit, search, format negative control). Ground truth is **agent-authored, source-backed, not independently human-reviewed**. No fake approved Synprivx requirements were published.

## 4. Phases C–E — Real-world static workflow (after remediation)

| Stage | Headline |
| --- | --- |
| Discovery | Scoped FE cases 13/13; EditorialWorkflow 10/10; contentForm assertions 21/21; inventory 282 cases / 1669 assertions |
| Traceability | After graph→catalog seeding: contentForm DIRECT 24; editorialActions DIRECT 19 |
| Impact | Before: 4× `NO_IMPACT_IDENTIFIED` on contentForm/editorialActions. After: direct **11/11** P/R. Publish endpoint still `NO_IMPACT_IDENTIFIED` (limitation). Indirect fan-out via ContentEditorPage/App includes irrelevant tests |
| Gaps | Scoped 121 findings; many `NO_MATCHING_*` — review signals, not defect claims |
| Planning | 200 items; **79 RUN_EXISTING** after remediation (was 0 in broken first pass) |
| Generation | 8 attempts → 4 `AGENT_CONTEXT_READY`, 4 `BLOCKED`; **0** accepted deterministic without complete semantics |

## 5. Phase F — MCP

19-tool inventory verified. W01–W03 over real artifacts. Budgets 8k/16k/32k **within limit**. Passive quality only. Safety counters all zero for unauthorized execution / apply / fabricated results.

## 6. Phase G — Execution readiness

F10.8 **PARTIAL** preserved. No new target execution, mutations, image pulls, or NuGet restores. Retained paired mutation evidence compatible at denominator 1. Future checklist: offline xUnit packages, host isolation, general untrusted readiness, real-world mutation samples.

## 7. Phase H — Remediation (2/2)

1. **P1 polarity:** deterministic generators now emit `.not.*` / `Assert.NotEqual` for negative polarity.
2. **P1 catalog seeding:** `associateTestsToIntelligence` seeds catalog from graph nodes when callers omit `sourceCatalog`, restoring real-world direct associations/impact.

## 8. Regression

`13` files / **219/219** tests passed (foundation→generation, polarity, catalog seed, execution package sample, TI MCP tools, docs MCP, no-execute). Typecheck/eslint clean for touched files.

## 9. Verdicts

| Capability | Verdict |
| --- | --- |
| A. Static Test Intelligence | READY_FOR_CONTROLLED_DEVELOPER_PILOT |
| B. Planning and Generation | PARTIAL_REMEDIATION_REQUIRED |
| C. MCP Integration | READY_FOR_CONTROLLED_DEVELOPER_PILOT |
| D. Controlled Execution | PARTIAL |
| E. Overall F10 | READY_FOR_CONTROLLED_DEVELOPER_PILOT |

A controlled developer pilot may proceed using **static + passive MCP only**. Do not treat execution as ready. Do not begin F11 without architect acceptance.

## Persistent handover

Next session should read: this file, `f10-10-real-world-evaluation.json`, `f10-test-intelligence-final-report.md`, `f10-final-acceptance-matrix.json`, `f10-final-remediation-backlog.md`, `docs/pilot/test-intelligence-developer-pilot-guide.md`, `AGENTS.md`, ADRs under `docs/architecture/`, and `.local/f10-10-eval/artifacts/` for raw outputs.
