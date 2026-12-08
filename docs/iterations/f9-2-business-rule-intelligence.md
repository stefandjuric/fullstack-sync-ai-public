# F9.2 — Source-Backed Business Rule Intelligence

- **Date:** 2026-12-05
- **Status:** complete — stopped for architect review (no commit)
- **Schema:** documentation `1.0.0` (additive extraction API; no breaking schema bump)
- **Evaluation JSON:** `docs/iterations/f9-2-business-rule-evaluation.json`
- **Examples:** `packages/docs/examples/f9-2-extraction-fixture.{json,md}`, `f9-2-synprivx-smoke.json`

## Architect inputs preserved

- F9.1 accepted; continue on `@fssync/docs`
- F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**
- Production MCP default unchanged; hybrid opt-in; embeddings disabled
- No new MCP tools; no feature discovery; no full drift engine

## Reused analyzer capabilities

| Source | Mapped into |
| --- | --- |
| Roslyn `businessRules` (guards / early-return / exception-path) | `BusinessRuleRecord` + evidence |
| Roslyn `authDeclarations` + route `authMetadata` | authorization observations (static-only guarantee) |
| Declared DTO / DataAnnotation fields | validation **declaredOnly** |
| EF key declarations | persistence-constraint **declaredOnly** |
| Static-subset ASP.NET auth (fallback) | authorization observations |
| New FE extractor (`extractFrontendRuleObservations`) | UI disable/hide/readonly, loading guards, role render, empty checks, Zod-like schemas, comment claims |

Prefer adapters/normalization in `@fssync/docs`; FE patterns that were not previously structured observations live in `@fssync/react-analyzer`.

## Classification rules (summary)

- **Observed:** supported static pattern + evidence span/hash
- **Inferred:** incomplete/indirect association
- **Unresolved:** comment claims, unsupported/ambiguous constructs
- **Never approved:** `approvalStatus: 'not-applicable'` always; approved requirements only via explicit store merge

UI loading guards → `workflow-prerequisite` / presentational, **not** `business-invariant`.  
Named policies → observed metadata with explicit “definition not expanded” limitation.  
DTO annotations → declared validation without claiming pipeline enforcement.

## Supported / unsupported matrix

| Pattern | Support |
| --- | --- |
| FE disabled/hidden/readonly conditionals | Supported |
| FE loading-only guards | Supported (interaction restriction) |
| FE role/permission render | Supported (UI only) |
| FE empty/trim early returns | Supported |
| FE Zod min/max chains | Supported (declaration; enforce wiring not proven) |
| FE comment “business rule” claims | Unresolved (negative control) |
| BE Roslyn guards / early returns | Supported |
| BE Authorize roles | Supported (static) |
| BE named policies | Supported w/ limitation |
| BE ownership comparisons in guards | Supported (ownership category) |
| BE status transition guards | Supported |
| BE DTO Required/Range | Declared-only |
| Dynamic invocation / reflection / external policy bodies | Unsupported |
| Runtime security / persistence success claims | Unsupported |

## Synthetic evaluation

Fixture: `fixtures/docs-business-rules-fixture/`  
Frozen expectations: `expected-observations.json` (12 supported + 3 negative controls)

| Metric | Value |
| --- | --- |
| Precision | **12/12 = 1.00** |
| Recall | **12/12 = 1.00** |
| Category accuracy | **11/12 ≈ 0.917** (non-gating) |
| Negative controls | **3/3** passed |
| FE observations | 14 |
| BE observations | 12 |
| Rules after dedupe | 23 |

Exact machine JSON: `docs/iterations/f9-2-business-rule-evaluation.json`.

## Synprivx smoke (optional)

Read-only extract on `.local/example-fixture-snapshot` (not live remotes):

- Mode: `roslyn-semantic`
- FE observations: 171; BE raw: 1271; rules after dedupe: 1115
- Sample + limitations: `packages/docs/examples/f9-2-synprivx-smoke.json`
- Not a full F9.8 evaluation; many low-level guards are noisy (expected)

## Tests

```text
pnpm --filter @fssync/react-analyzer build && pnpm --filter @fssync/docs build
pnpm exec eslint packages/docs packages/react-analyzer/src/frontend-rule-observations.ts …
pnpm --filter @fssync/docs typecheck && pnpm --filter @fssync/react-analyzer typecheck
pnpm exec vitest run packages/docs
→ 18 passed
pnpm exec vitest run tests/no-execute.test.ts
→ 6 passed
```

**Docs package tests: 18** (13 F9.1 + 5 F9.2). No-execute: 6.

## Changed files (high level)

- `packages/react-analyzer/src/frontend-rule-observations.ts` (+ export)
- `packages/docs/src/extract/*` (normalize, backend adapter, extract pipeline, evaluate)
- `fixtures/docs-business-rules-fixture/**`
- docs/roadmap progress, ADR note, this report + evaluation JSON
- `AGENTS.md` package boundary update

## Performance

- Synthetic FE+BE extract ~2s/test (Roslyn warm)
- Full `packages/docs` suite ~13–21s
- Synprivx smoke ~20s wall clock in-process

## Limitations / false positives-negatives

- Synthetic FN/FP: **none** at gate time
- Synprivx: high volume of bitwise/JSON guards classified as validation — future F9.2b may filter by owner symbol / workflow seed
- FE/BE similar conditions remain **distinct** observations (no silent merge)
- No claim that observed UI rules equal backend enforcement

## Recommended next iteration

**F9.3 — Cross-layer Feature Discovery and Documentation** (seed workflows, associate FE/BE rules to features/operations without auto-approval).
