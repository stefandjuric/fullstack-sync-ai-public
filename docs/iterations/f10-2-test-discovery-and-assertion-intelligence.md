# F10.2 — Static Test Discovery and Assertion Intelligence

- **Date:** 2026-12-05
- **Status:** COMPLETE — stopped for architect review (no commit)
- **Branch:** `feature/context-budget-optimization` @ `7f4bc1e` (+ large pre-existing uncommitted F6–F10.1 tree; preserved)
- **ADR:** `docs/architecture/test-intelligence-adr.md`
- **Package:** `@fssync/test-intelligence` schema `1.0.0` (additive F10.2 fields)
- **Example snapshot:** `packages/test-intelligence/examples/discovery-assertion-snapshot.json`
- **Synthetic fixtures:** `fixtures/test-intelligence-discovery/`
- **Evaluation JSON:** `docs/iterations/f10-2-discovery-assertion-evaluation.json`
- **Frozen expectations:** `packages/test-intelligence/src/frozen-discovery-expectations.ts`

## Architect inputs preserved

- F10.1 provisionally accepted; F10.2 authorized; F10.3+ not implemented
- F9.9 remains **READY_FOR_CONTROLLED_DEVELOPER_PILOT**
- F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**
- Existing 13 MCP tools unchanged
- No live Synprivx/Synprivy modifications; no commits/pushes
- Pre-existing uncommitted work left intact

## Architecture and adapter boundaries

```text
Existing source discovery
  → Framework-specific static observations
       • @fssync/react-analyzer: listFrontendTestFiles + extractFrontendTestObservations
       • Roslyn TestAnalyzer (extended, protocol-additive)
  → Test Intelligence normalization (@fssync/test-intelligence)
  → Evidence + identity validation
  → TestIntelligenceSnapshot
```

- `@fssync/docs` does **not** depend on `@fssync/test-intelligence`
- Neutral frontend observation contracts live in `@fssync/react-analyzer` (parallel to `FrontendRuleObservation`)
- Backend reuses Roslyn `tests[]`; additive optional fields (`structuredAssertions`, parameterized/skip/lifecycle/mock metadata) without bumping `1.0.0-roslyn`
- Production `listFrontendFiles` / `analyzeFrontend` still exclude `*.test|spec.ts(x)` — explicit test path only via `listFrontendTestFiles`

## Existing infrastructure reused

- F10.1 identities, validation, persistence, docs `TestReference` bridge
- ts-morph project opening patterns (noEmit, no plugins, no emit/save/eval)
- Roslyn out-of-process host + safety discovery
- EvidenceReference / SourceSpanRef from `@fssync/docs`
- no-execute regression harness

## Framework support matrix

See `F10_2_FRAMEWORK_SUPPORT_MATRIX` in `@fssync/test-intelligence` and snapshot `frameworkSupportMatrix`.

| Framework | File | Suite | Case | Params | Assert | Setup | Invoke | Mock | Dynamic |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Vitest | supported | supported | supported | partial | supported | supported | partial | partial | explicit |
| Jest | supported | supported | supported | partial | supported | supported | partial | partial | explicit |
| RTL | supported* | n/a | n/a | n/a | partial | n/a | partial | n/a | explicit |
| xUnit | supported | supported | supported | partial | partial | partial | partial | partial | explicit |
| NUnit | partial | partial | partial | partial | partial | partial | unsupported | partial | explicit |
| MSTest | partial | partial | partial | partial | partial | partial | unsupported | unsupported | explicit |
| Playwright | partial id | unsupported | unsupported | unsupported | unsupported | unsupported | unsupported | unsupported | explicit |

\*RTL identified via imports; suites/cases come from Vitest/Jest host.

## Actual extraction results (synthetic fixture)

From `f10-2-discovery-assertion-evaluation.json`:

| Population | Count |
| --- | --- |
| Frontend test files discovered | 11 |
| Frontend test cases | 17 |
| Frontend assertions | 22 |
| Unsupported frontend assertions | 1 |
| Helper-unresolved assertions | 1 |
| Backend Roslyn test cases | 10 |
| Backend assertions | 18 |
| Combined suites / cases / assertions | 16 / 27 / 40 |
| Execution references | **0** |
| Requirement satisfaction claims | **0** |

Required frontend case names: **12/12**. Duplicate-name distinct ids: **true**. Unrelated local `test`/`expect`: **0 cases**.

### Precision / recall (supported synthetic patterns)

Raw counts against frozen required inventory + negative controls:

| Metric | Numerator / Denominator | Ratio |
| --- | --- | --- |
| Required frontend case recall | 12 / 12 | 1.00 |
| Unrelated-name false positives | 0 / 1 file | 0.00 FP |
| Duplicate-name ownership correctness | 2 distinct ids / 2 cases | 1.00 |
| Assertion unsupported kept explicit | 1 / 1 custom matcher | 1.00 |
| Helper assert not fan-out as direct | 1 unresolved / not duplicated | pass |
| Backend MemberData left unresolved | present | pass |

Engineering targets (≥95%/90% discovery, ≥90%/85% assertion on supported patterns) are met on the frozen supported inventory. These are **not** claims of general framework accuracy.

## False positives / false negatives

- **FP avoided:** local `test`/`expect` without framework imports; custom `[NotATest]` attribute
- **FN preferred:** dynamic `test.each(variable)` rows not expanded; FluentAssertions semantics unresolved; Assert.All body not expanded; helper-mediated expect ownership unresolved
- **Not claimed:** runtime execution, requirement satisfaction, E2E adequacy

## Evidence quality

Confirmed observations carry project id, source snapshot id, file, symbol, span, content hash, evidence classification, and optional graph node id. Test names / assertion text marked `untrustedSourceData`.

## Verification

```text
pnpm --filter @fssync/react-analyzer build && typecheck
pnpm --filter @fssync/core build
pnpm --filter @fssync/test-intelligence build && typecheck
pnpm exec eslint packages/test-intelligence packages/react-analyzer/src/files.ts \
  packages/react-analyzer/src/frontend-test-observations.ts packages/react-analyzer/src/index.ts \
  packages/core/src/frameworks/roslyn-protocol.ts tests/no-execute.test.ts
pnpm exec vitest run \
  packages/react-analyzer/src/frontend-test-observations.test.ts \
  packages/test-intelligence/src/discovery.test.ts \
  packages/test-intelligence/src/foundation.test.ts \
  tests/no-execute.test.ts \
  packages/core/src/frameworks/roslyn-bridge.test.ts
→ 44/44 passed
dotnet build tools/csharp-analyzer/... -c Release → 0 warnings / 0 errors
```

## Optional Synprivx smoke

**Skipped** — no safe bounded Synprivx test subset wired in this session; synthetic + Roslyn fixture path used instead. Do not extrapolate.

## Remaining limitations

- No F10.3 traceability / impact / gap engines
- No MCP tools added
- Analyzer-level incremental analysis still unsupported
- Nested C# class display depends on Roslyn symbol formatting
- Playwright/Cypress not analyzed beyond identification
- Shared assertion helpers remain ownership-unresolved (by design)

## Recommended F10.3 scope

Evidence-backed test↔subject associations using graph + docs ids; ambiguity handling; no satisfaction claims; precision evaluation on fixture + stratified samples.

## Public interfaces added

- `listFrontendTestFiles`, `extractFrontendTestObservations` (`@fssync/react-analyzer`)
- `discoverTestsToIntelligence`, `buildSnapshotFromObservations`, `normalizeObservationsTo*`, `evaluateDiscoveryResults`, `F10_2_FRAMEWORK_SUPPORT_MATRIX`, `FROZEN_DISCOVERY_EXPECTATIONS`
- Additive snapshot fields: `staticModifiers`, `lifecycleObservations`, `invocationObservations`, `frameworkSupportMatrix`
- Additive Roslyn test fields (optional): `structuredAssertions`, parameterized/skip/lifecycle/mock metadata

## Files for next session

1. `AGENTS.md`
2. `docs/architecture/test-intelligence-adr.md`
3. `docs/roadmap/f10-test-intelligence-progress.md`
4. `docs/iterations/f10-2-test-discovery-and-assertion-intelligence.md`
5. `docs/iterations/f10-2-discovery-assertion-evaluation.json`
6. `packages/test-intelligence/src/index.ts`
7. `packages/test-intelligence/src/discover.ts`
8. `packages/react-analyzer/src/frontend-test-observations.ts`
9. `tools/csharp-analyzer/src/Fssync.CSharpAnalyzer/Analysis/TestAndChunkAnalyzer.cs`
10. `fixtures/test-intelligence-discovery/`
