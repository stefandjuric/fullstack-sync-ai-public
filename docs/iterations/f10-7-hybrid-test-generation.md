# F10.7 — Evidence-backed Hybrid Test Generation

- **Date:** 2026-12-05
- **Status:** COMPLETE — stopped for architect review (no commit)
- **Branch:** `feature/context-budget-optimization` @ `7f4bc1e` (+ large pre-existing uncommitted F6–F10.6 tree; preserved)
- **ADR:** `docs/architecture/test-intelligence-adr.md`
- **Static validation:** `docs/architecture/test-generation-static-validation.md`
- **Package:** `@fssync/test-intelligence` (TI snapshot schema `1.0.0`; generation contracts `1.0.0`; generator version `f10.7.0`)
- **Evaluation JSON:** `docs/iterations/f10-7-generation-evaluation.json`
- **Frozen expectations:** `packages/test-intelligence/src/frozen-generation-expectations.ts`
- **Frozen manifest:** `packages/test-intelligence/src/frozen-generation-manifest.json`
- **Capability matrix:** `packages/test-intelligence/examples/framework-generation-capability-matrix.json`
- **Examples:** `generation-t01.json` (Vitest), `generation-t13.json` (xUnit), `generation-t10.json` (extend), `generation-t08.json` (parameterized), `generation-t19.json` (agent), `generation-t26.json` (blocked), `generation-projections.json`

## 1. F10.6 evaluation checkpoint

Recovered from `docs/iterations/f10-6-planning-evaluation.json` (individual metrics, not scenario pass counts alone):

| Metric | Result |
| --- | --- |
| Planning action accuracy | 23/23 |
| New-test recommendation precision | 9/9 |
| New-test recommendation recall | 9/9 |
| Adequate test-level selection | 8/8 |
| Generation-readiness classification | 6/6 |
| Evidence-reference accuracy | 220/220 |
| P01–P36 | 36/36 |
| Critical negatives | 22/22 |

**Named metrics missing from retained JSON:** existing-test reuse accuracy, redundancy-elimination accuracy, dependency correctness (limitation recorded; not reconstructed).

**Generation-ready handoff note:** Example F10.6 ready handoffs often omit `expectedOutcomes` / `requiredAssertions`. F10.7 independently revalidates via `GenerationSemantics` and blocks or routes to agent packages when prerequisites are incomplete. Unresolved conflicts cannot become `GENERATED_PROPOSAL`. No critical F10.6 defect required reopen before generation.

## 2. Architecture and reused infrastructure

```text
Validated TestPlanItem (+ GenerationSemantics)
  → generation readiness revalidation (action + prerequisites)
  → snapshot / path / base-hash compatibility
  → framework capability assessment
  → mode selection (DETERMINISTIC | AGENT_ASSISTED | NONE)
  → deterministic adapters OR agent package + instruction render
  → bounded static validation
  → reviewable TestGenerationResult + projections
```

**Package decision:** Framework adapters remain **internal modules** inside `@fssync/test-intelligence` (no separate package). Reason: shared contracts, shared evidence types, and avoid circular deps; capability matrix is the public boundary.

**Reused:** F10.6 plan items / generation handoffs, F10.5 scenarios, F10.2 assertions / parameterization / frameworks, F10.1 identities, docs `EvidenceReference`, content hashing, atomic persistence patterns.

**Not introduced:** second graph, retrieval engine, impact/gap/planning engine, `@fssync/context` dependency (local 8K/16K/32K budgets), MCP tools, LLM calls, patch application, test execution.

## 3. Generation contract definitions

Schema `TEST_GENERATION_SCHEMA_VERSION = 1.0.0`:

- `TestGenerationRequest` / `TestGenerationResult` / `TestGenerationItemResult`
- `TestGenerationMode`: `DETERMINISTIC` | `AGENT_ASSISTED` | `NONE`
- `TestGenerationStatus`: `GENERATED_PROPOSAL` | `AGENT_CONTEXT_READY` | `BLOCKED` | `UNSUPPORTED` | `STALE_INPUT` | `INCOMPATIBLE_INPUT` | `NOT_APPLICABLE` | `STATIC_VALIDATION_FAILED`
- `TestGenerationProposal`, `ProposedFileChange`, `StaticValidationResult`
- `AgentGenerationPackage`, `GenerationSemantics`, lifecycle `PROPOSED` | `REVIEW_REQUIRED` | `BLOCKED` | `REJECTED` | `STALE`
- Generating actions only: `CREATE_NEW_TEST` | `EXTEND_EXISTING` | `ADD_PARAMETER_CASE`
- Volatile timings in `executionMetrics` only

Public API: `generateTests(request)`.

## 4. Framework capability matrix

| Framework | Deterministic | Agent-assisted | Notes |
| --- | --- | --- | --- |
| vitest | supported | supported | Primary TS adapter |
| jest | partial | supported | Compatible Vitest-like subset |
| react-testing-library | unsupported | partial | Project render helpers → agent |
| xunit | supported | supported | Primary C# adapter |
| nunit | unsupported | partial | Agent only initially |
| mstest | unsupported | partial | Agent only initially |

Compilation verification: **unavailable**. Runtime execution: **not-performed**. Full matrix: `F10_7_FRAMEWORK_GENERATION_CAPABILITIES`.

## 5. Deterministic generation support

**Vitest/Jest subset:** pure function call; literal bool/string/number/null/undefined; `toBe` / `toEqual` / `toStrictEqual`; sync `toThrow`; `resolves` / `rejects`; static `test.each` / `it.each` rows; additive assertion extension.

**xUnit subset:** pure method call; equality / null; `Assert.Throws` / async assert; `InlineData` row add; additive assertion extension.

No invented signatures, imports, DI, endpoints, or expected values. Missing prerequisites → agent-assisted or `BLOCKED`.

## 6. Existing-test modification boundaries

- `EXTEND_EXISTING`: verified base hash, additive assertions only, preserve existing body/modifiers/expectations; unsafe structure → agent package.
- `ADD_PARAMETER_CASE`: static tables / `InlineData` only; duplicate rows rejected; dynamic providers blocked.
- No full-file rewrite, no blind regex edits, no application-source targets.

## 7. Agent-assisted generation architecture

`AgentGenerationPackage` + deterministic instruction rendering. Packages include scenario authority, required assertions, forbidden shortcuts, mock boundaries, untrusted-delimited source snippets, missing info, and review requirements. Agent context is **not** completed test-code generation (`AGENT_CONTEXT_READY` ≠ `GENERATED_PROPOSAL`). No external agent/LLM invocation.

## 8. Context assembly and budgets

Budgets: `8000` | `16000` | `32000` characters (default 16000). Reports returned size, omitted evidence, truncation, completeness. Essential expected outcomes / required assertions are not silently dropped — incomplete context is explicit. No tokenizer dependency; no token-savings claims.

## 9. Assertion integrity safeguards

Every generated assertion traces to scenario expectation / `GenerationSemantics`. Rejects constant self-comparison, missing required assertions, polarity/async mismatches, subject mocking, and assertion weakening on extend. Static assertion presence ≠ behavioral effectiveness.

## 10. Static validation results

Accepted deterministic proposals: syntax validity **19/19**; required assertion preservation **19/19**. Layers documented in `docs/architecture/test-generation-static-validation.md`. No compilation or runtime claims.

## 11. Path and source safety

Rejects absolute paths, traversal, cross-project destinations, application/config/manifest/CI/env targets. Generated code remains data. Embedded source instructions delimited as untrusted and cannot override policy. No shell construction, `eval`, or target module import.

## 12. Raw evaluation metrics

| Metric | Result |
| --- | --- |
| Generation mode selection accuracy | 32/32 (100%) |
| Deterministic generation precision | 18/18 (100%) |
| Supported deterministic generation recall | 18/18 (100%) |
| Required assertion preservation | 19/19 (100%) |
| Static syntax validity (accepted deterministic) | 19/19 (100%) |
| Evidence-reference accuracy | 19/19 (100%) |
| T01–T40 scenarios | 40/40 |
| False positives / false negatives | none on frozen populations |

Targets (≥95% mode/precision, ≥85% recall, 100% assertion preservation / syntax) **met**.

## 13. False positives and false negatives

None on frozen populations. Prefer blocked / agent-assisted over unsupported deterministic code.

## 14. Critical negative controls

20/20 recorded controls passed (blocked plan, forged readiness, fabricated behavior/signature/import/DI, assertion weakening, duplicate rows, level downgrade, mock-for-persistence, historical relabel, stale base, cross-project, unsafe path, app modification, embedded instruction override, agent-as-executable, fabricated execution, requirement mutation, automatic patch application).

## 15. Performance observations

Example (volatile, non-identity): total generation ~0–few ms on fixture; serialized proposal ~9KB; agent context size reported when used. Not optimization campaign; no token/financial claims.

## 16. Exact regression test counts

```text
pnpm exec vitest run packages/test-intelligence \
  packages/react-analyzer/src/frontend-test-observations.test.ts \
  tests/no-execute.test.ts --pool=forks --maxWorkers=3
→ 9 files / 175 tests passed
```

## 17. Build, lint and typecheck results

- `@fssync/test-intelligence` `tsc` build: pass
- `tsc --noEmit`: pass
- `eslint packages/test-intelligence`: pass

## 18. Known limitations

- Formal stratified F10.2 discovery accuracy still unavailable (F10.10).
- F10.3 ambiguous formatLabel B association unresolved.
- F10.4 indirect impact still one positive case.
- Real-world generation accuracy unestablished (Synprivx smoke skipped → F10.10).
- F10.6 named reuse/redundancy/dependency metrics missing from retained JSON.
- F10.6 ready handoffs often incomplete without `GenerationSemantics`.
- NUnit/MSTest/RTL: agent-assisted only; no deterministic adapters.
- No semantic compilation verification.
- No automatic source reanalysis on stale input.
- 34 F9 observations without graph membership; editor-page membership incomplete (F9 not reopened).
- F8.23 remains BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE.

## 19. Recommended F10.8 scope

Controlled **execution** of authorized proposals (not automatic apply): run generated/target tests in a sandbox, record empirical results, mutation/quality signals, flakiness bounds — without fabricating `PASSED`/`FAILED` from static inference. Explicitly validate what static validation cannot: runtime behavior, real compilation against target projects, and execution-backed quality.

## Persistent handover (next fresh session)

- **Branch / HEAD:** `feature/context-budget-optimization` @ `7f4bc1e` (+ uncommitted tree including F10.7 — do not reset/clean)
- **Public API:** `generateTests`, `F10_7_FRAMEWORK_GENERATION_CAPABILITIES`, generation projections, `TEST_GENERATION_SCHEMA_VERSION`
- **Do not start F10.8+ without architect approval**
- **Read next:** this report, `f10-7-generation-evaluation.json`, ADR, static-validation doc, progress, `packages/test-intelligence/src/generation.ts`, `generation-types.ts`, `generation-capability.ts`, `frozen-generation-expectations.ts`, `index.ts`
