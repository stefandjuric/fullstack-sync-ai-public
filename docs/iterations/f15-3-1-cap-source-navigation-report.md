# F15.3.1 — CAP Source Navigation Completion

- **Date:** 2026-12-11
- **Feature branch:** `feature/f15-3-1-cap-source-navigation-completion`
- **Starting public develop:** `11f52d62f0b4caf342765b542eea2bb94a878ce8`
- **Feature tip:** `bc8ec080146e6062794233a26d91b0ad77a2bad1` (pre-HEAD-sync; tip advances with this commit)
- **Non-squash develop merge:** `7c87e997faee318d13042c6481f4f832c37e1530`
- **Verified public develop tip:** `29b5f1b9c796a1897308f49d6961ee117f8e1ad7` (pre-repair; tip advances with this commit)
- **Protected tag:** `v0.1.0-alpha.1` → `e24308c09aa8a8bc2fe45269f33b09094f59bcef` (unchanged)
- **F15.3 feature tip (historical):** `d8a6b1854f393fe17e684a3473d4f3799ecf78ca` (post-merge docs sync; not develop ancestor)

## Verdict

`F15_3_1_CAP_SOURCE_NAVIGATION_COMPLETE`

Publication eligibility: **`NOT_READY_FOR_PUBLICATION`**

Preserved historical verdicts:

- F15.3 → `F15_3_CAP_SOURCE_LOCATION_INTELLIGENCE_PARTIAL`
- F15-R2 → `F15_R2_EXTERNAL_MCP_FOUNDATION_PARTIAL`

## Chosen approach

**Hybrid D amended (ADR):** passive enriched CSN + user-controlled enrichment docs + **bounded CDS declaration indexing** for ordinary CSN + source verification of identity/spans + explicit ambiguous candidates.

No production CAP compiler execution. No full CDS parser. No `search_model`. No new MCP tools.

## Practical workflow

See `docs/integrations/cap-source-navigation-guide.md`.

| Mode | Behavior |
| --- | --- |
| Enriched CSN (`$location` / name-token ends) | Preferred; verify + upgrade to `declaration-verified` when body bounds known |
| Ordinary CSN | Index project `.cds` files; unique FQN → verify; multi-hit → `ambiguous` |
| Unsupported | Conservative `unresolved` / diagnostics — never fabricate |

## Supported / unsupported

**Supported subset:** entities, services, projections, elements/associations, actions/functions, namespaces, simple types; multiline bodies; comments/strings/braces; CRLF.

**Unsupported / deferred (F15.4):** aspect/inheritance propagation, handlers, CQL/CQN, deep auth correlation, arbitrary CDS grammar; quoted identifiers best-effort only.

## Evidence examples

**Declaration span (located fixture):** `demo.located.Books` → `db/located-schema.cds:3:8` name start; span end line 6; `spanCompleteness=declaration-verified`; `nameTokenEndColumn=13`.

**Ambiguity:** short name `Books` with `demo.adversarial.alpha.Books` + `demo.adversarial.beta.Books` → `origin=ambiguous`, candidates on `db/dup-a.cds` and `db/dup-b.cds`.

## Evaluation

- Frozen tasks: **43** (`packages/eval/fixtures/f15-3-1/navigation-tasks.json`)
- Scoring: exact `expectedFile` + start coordinates (never `.cds` suffix alone)
- Ordinary vs enriched reported separately; cds-v9 and cds-v10 both evaluated after provision
- Adversarial false exact: **0**

## F15.3 verification debt

Closed in `docs/iterations/f15-3-1-verification-debt-closure.json` without rewriting historical F15.3 JSON results.

## MCP

Stdio proof: `apps/mcp-server/src/cap-source-navigation-stdio.test.ts` — inventory **19**.

## Regression (non-overlapping)

| Profile | Result |
| --- | --- |
| Unprovisioned Vitest | **1042** passed / **0** failed / **17** skipped |
| Provisioned authentic CAP + navigation | **19** passed |
| Typecheck / build / pack-preview | PASS |
| Export plan | `REVIEW_REQUIRED` / `NOT_READY_FOR_PUBLICATION` |

## Recommended F15.4 scope

See updated `docs/specifications/f15-4-cap-semantic-depth-specification.md`. Do not begin F15.4 implementation in this iteration.
