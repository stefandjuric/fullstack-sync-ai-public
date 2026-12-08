# F9.9 — Targeted Living Documentation Remediation and Pilot Readiness

- **Status:** COMPLETE — stopped for architect review
- **Verdict:** **READY_FOR_CONTROLLED_DEVELOPER_PILOT**
- **Not declared:** general production readiness; F10 not begun
- **F8.23:** remains BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE
- **Evaluation JSON:** `docs/iterations/f9-9-remediation-evaluation.json`
- **Working artifacts:** `.local/f9-9-eval/` (does not modify original F9.8 frozen snapshot)

## Architect framing

F9.8 PARTIAL_REMEDIATION_REQUIRED accepted. F9.9 is a bounded remediation iteration only.

## R1–R5 mapping (actual backlog → this iteration)

| ID | Backlog text | Spec phase | Outcome |
| --- | --- | --- | --- |
| R1 | Frontend Zod/schema extraction on real projects | B | Fixed (+ backend site-dedupe). Recall 12/19 → **19/19** |
| R2 | 36 unassigned business observations | D | 2 avoidable EditorialPolicy → shared; 34 editor-page → missing graph membership (no file fan-out) |
| R3 | Auth-like → technical (summary said IsAdmin) | C | Actual cases were **Cards.Count** and **CanTouch**; both corrected |
| R4 | MCP large-inventory discoverability | E | Compact summaries, name sort, `nextOffset`/`discoveryHints`; create/publish locatable via filter/pagination |
| R5 | Analyzer-level incremental | — | Explicit out-of-scope limitation retained |

## Evaluation integrity

### Scenario O

- Original frozen expectation: unresolved match / no silent merge.
- Original scoring: `unresolvedMatchCount >= 0` (always true) → lenient pass.
- Correction: require multi-hash ambiguity (`ambiguousPairs >= 2`) plus unresolved finding.
- Original result preserved: lenient pass with `silent-or-other`.
- Corrected result: `unresolved-match` pass; ambiguity remains unresolved by design.
- Implementation change: **none** (`matchBusinessRules` already correct).

### Auth-drop relationship integrity

- Classification: **evaluation harness fixture-construction defect** (not production merge/persistence/association).
- Harness filtered relationships whose endpoints referenced removed current-snapshot rule ids only.
- Did not delete approved requirements, reviewed/rejected association stores, or historical evidence.
- Production follow-up: callers synthesizing partial snapshots must reconcile relationships (documented).

### Drift metrics

- F9.8 reported P/R as **14/14 scenario pass counts**, not finding-level TP/(TP+FP).
- Finding-level precision/recall: **unavailable** (no frozen finding-level gold set).
- Critical negative controls from F9.8 retained: no false confirmed contradictions; no false removals from incomplete analysis; no requirement mutations; no satisfaction claims.

## Phase A — Root causes of seven misses

See `.local/f9-9-eval/phase-a/missed-rules-rca.json`.

| Miss | Root cause | Fix |
| --- | --- | --- |
| Create MissingCategory | Incorrect dedupe across files | Site-salted backend fingerprint |
| Publish RequireAuthorization | Same | Site-distinct static-auth evidence + fingerprint |
| Zod title/summary | Generic description; description-only matcher | Property+constraint descriptions |
| sourceUrl refine | `.refine` under-detected + generic description | Capture `.email/.url/.refine` |
| isAdmin gate | Helper/flag not observed | `isAdmin` call + flag binding observations |
| Login email Zod | `.email()` gate + generic description | Same Zod enrichment |

## Phase B — Extraction results

| Metric | Pre | Post |
| --- | --- | --- |
| Synprivx supported recall | **12/19** | **19/19** |
| Extraction precision (matched supported) | 12/12 | **19/19** |
| Synthetic fixture | 12/12 | **12/12 preserved** |
| Negatives | 4/4 | **4/4** |
| New false positives | — | **0** |
| Fabricated evidence / FE-as-BE claims | — | **0** |

Generalization fixture: `fixtures/docs-f9-9-extraction-fixture` (frozen before scoring).

Analyzer executions this iteration: **1** (post-remediation baseline).

## Phase C — Relevance

| Case | Original | Corrected |
| --- | --- | --- |
| Cards.Count == 0 | technical-implementation-guard | **workflow-prerequisite** |
| !CanTouch(...) | error-handling | **authorization-ownership** |

Remaining errors: **0**. New false positives: **0**.

## Phase D — Traceability (original 36)

| Classification | Count |
| --- | --- |
| Legitimately shared (EditorialPolicy status) | **2** |
| Missing graph relationship (ContentEditorPage not in feature memberFiles) | **34** |
| Incorrect create/publish direct merges | **0** |
| Inventory reconciled | **36/36 accounted** |

Broader lift (full baseline, different population size due to site-distinct rules): assigned **207 → 401**; shared associations **462 → 533**.

## Phase E — MCP discovery

Before (F9.8): unfiltered 16k omitted create/publish; filters worked.

After:

| Budget | Returned | Omitted | Create/publish locatable | Budget violation |
| --- | --- | --- | --- | --- |
| 8000 | 15 | 207 | yes (filter/continuation) | no |
| 16000 | 45 | 147 | yes | no |
| 32000 | 50 | 137 | yes | no |

Production tools remain **13**. Packer reserves meta footer so serialized JSON stays ≤ budget.

### Before/after discovery example

```text
# Before (F9.8): list_features budget=16000 → page without create/publish; no nextOffset hints
# After (F9.9):
list_features({ characterBudget: 16000 })
  → truncated=true, omittedCount>0, nextOffset, discoveryHints[]
list_features({ apiOperation: "POST /api/admin/content" })
  → returns create feature without knowing internal id
get_feature_context({ featureId }) / get_business_rules({ featureId })
```

## Implementation changes (exact)

- `packages/docs/src/extract/normalize.ts` — site-salted fingerprints (structured fingerprint raw includes file/owner)
- `packages/docs/src/extract/from-backend.ts` — static-auth site-distinct condition/evidence
- `packages/docs/src/extract/extract-business-rules.ts` — apply relevance at extract time
- `packages/docs/src/features/relevance.ts` — Cards.Count / CanTouch / exception FP guard
- `packages/docs/src/features/associate-rules.ts` — shared-helper names; related file-fallback → shared
- `packages/react-analyzer/src/frontend-rule-observations.ts` — Zod enrichment; isAdmin; trivial `as const` skip
- `apps/mcp-server/src/docs/handlers.ts` — compact `list_features`, sort, pagination hints
- `apps/mcp-server/src/docs/pack.ts` — meta placeholders so finish() cannot overrun budget

## Tests

- Docs + MCP docs + no-execute: **65/65**
- Build / typecheck / eslint (touched packages): **pass**
- New fixtures/tests: `fixtures/docs-f9-9-extraction-fixture`, `f9-9-remediation.test.ts`, `frontend-rule-observations.test.ts`, MCP discovery pagination case

## Final verdict

**READY_FOR_CONTROLLED_DEVELOPER_PILOT**

Evidence: supported Synprivx extraction **19/19** at ≥90% precision; synthetic preserved; classification defects corrected; MCP features discoverable under budgets without violations; 13 tools compatible; integrity issues documented; no target app execution; original F9.8 snapshot untouched.

### Distinctions

- **Critical F10 blockers:** none identified from F9.9 evidence.
- **Noncritical F10 limitations:** editor-page graph membership gap; finding-level drift P/R unavailable; analyzer-level incremental (R5); F8.23 quota.
- **Future analyzer work:** wire frontend pages into API-feature members via existing call-graph edges (still no file fan-out of direct membership).
- **Unsupported patterns:** remain explicit (named policy bodies, comment claims, incomplete analysis).

Do not begin F10 without architect acceptance.
