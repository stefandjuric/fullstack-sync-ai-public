# F9 Living Documentation — Final Report

- **Campaign:** F9 Living Documentation (F9.1–F9.9)
- **Date:** 2026-12-05
- **Overall readiness verdict:** **READY_FOR_CONTROLLED_DEVELOPER_PILOT** (after F9.9)
- **F9.8 verdict (preserved):** PARTIAL_REMEDIATION_REQUIRED
- **F9.9 report:** `docs/iterations/f9-9-living-documentation-remediation.md`
- **F10.1:** authorized and delivered as foundation-only (`docs/iterations/f10-1-test-intelligence-foundation.md`)
- **F10.2+:** do not begin without separate architect acceptance
- **F10 model consumption:** allowed (schema/contracts stable; no critical integrity blocker)
- **F8.23:** BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE (artifacts preserved)

## 1. Executive summary

Living Documentation is implemented end-to-end as a deterministic, source-backed, non-AI documentation layer over the existing graph and analyzers. Synthetic gates for extraction, feature discovery, drift (including deferred E–R), incremental updates, and MCP read-only tools pass. Bounded Synprivx evaluation confirms create/publish separation, drift on controlled mutations, and task-oriented MCP retrieval.

F9.8 found supported extraction recall **12/19** and **36** unassigned business-oriented observations. F9.9 remediations recover **19/19** supported extraction at **19/19** precision, correct the two relevance defects, make create/publish discoverable under MCP budgets, and account for all 36 unassigned observations (2 shared; 34 missing graph membership without restoring file fan-out). Controlled developer pilot readiness is recommended; general production readiness is not.

## 2. Final architecture

`@fssync/docs` owns schema `1.0.0` artifacts: features, business-rule observations, approved requirements, evidence, relationships, drift reports, and incremental update plans. Analyzers and `@fssync/graph` supply evidence ids only. MCP exposes six read-only documentation tools among **13** production tools. Observations never auto-approve requirements; drift never mutates approvals; documentation merge is incremental while React/ASP.NET analysis remains full-project.

## 3. Implemented capability inventory

| Capability | Package / API |
| --- | --- |
| Foundation model + persistence + Markdown | `@fssync/docs` |
| Rule extraction | `extractBusinessRulesToDocumentation` |
| Feature discovery + inventory | `discoverFeaturesToDocumentation` |
| Precise ownership + requirements lifecycle | F9.4 APIs |
| Drift detection | `detectDocumentationDrift` |
| Incremental docs update | `planDocumentationUpdate` / `executeDocumentationUpdate` |
| MCP docs tools | `list_features`, `get_feature_context`, `get_business_rules`, `get_requirements`, `detect_documentation_drift`, `get_documentation_status` |

## 4. Synthetic evaluation results

- F9.2 / F9.8-B: precision **12/12**, recall **12/12**, negatives **3/3**
- F9.3 features: precision/recall **5/5**, incorrect merges **0** (retained)
- F9.5 A–D retained; F9.8-D E–R **14/14**; targets ≥90% / ≥85% met
- F9.6/F9.8-E mutations **16/16** on fixture expectations
- Critical negatives: no false confirmed contradictions; no false removals from incomplete analysis; no requirement mutations; no satisfaction claims

## 5. Real-world evaluation results

Shared baseline `example-fixture-20261204` (cached once, **46692 ms**):

- Inventory partition **207 + 1 + 907 = 1115** (matches F9.4)
- Create/publish features remain separate; overlapping assigned rule ids **0**
- Phase F mutations: publish status guard + create auth gate → drift findings detected; approvals preserved
- Phase G MCP against installed baseline: freshness **CURRENT**; T1–T3 **3/3**

## 6. Business-rule extraction quality

| Population | Metric | N/D |
| --- | --- | --- |
| Synthetic | supported recall | 12/12 |
| Synthetic | category accuracy | 11/12 |
| Synprivx sample | supported recall | 12/19 |
| Synprivx sample | category accuracy | 8/12 |
| Synprivx sample | relevance accuracy | 10/12 |
| Synprivx sample | evidence refs | 12/12 |
| Synprivx sample | negatives | 4/4 |

Do **not** extrapolate the Synprivx sample to the full 1115-rule inventory. Frontend Zod rules on `ContentEditorPage` were a primary miss class.

## 7. Feature association quality

Focused create/publish business associations: **4/4**. Incorrect create↔publish merges: **0**. Synthetic feature gates remain green.

## 8. Unassigned observation analysis

Among **125** unassigned business-oriented observations:

- **36** relevant-business-rule-missing-feature-association
- **81** genuine-unresolved-ownership
- **8** correctly-unassigned-technical (despite business-tagged relevance filter edge cases)

Technical stratified sample **40/40** correctly unassigned. High unassigned rate remains intentional where file-fan-out would invent ownership.

## 9. Requirement lifecycle integrity

Draft → explicit approve → immutable revisions preserved across observation refresh and drift. Local `approvedBy` is trust-boundary metadata only. F9.8 used synthetic evaluation requirements only — no real Synprivx approvals.

## 10. Drift detection precision and recall

Supported synthetic E–R: **14/14** (precision/recall targets met). Incomplete analysis fails closed (`L`). Ambiguous multi-hash identity does not silently merge (`O`). Auth-drop / mutation drifts emit findings without mutating requirements.

## 11. Incremental equivalence results

All expected mutations **M01–M16** evaluated or confirmed. Source changes use **FULL_ANALYSIS_FALLBACK** with full-project analyzer scope. Equivalence checks (where enabled) exclude volatile metadata. Analyzer-level incremental execution remains **unsupported**.

## 12. MCP usability and response budgets

- Production tools: **13** (original 7 unchanged + 6 docs)
- Read-only analyzer invocations: **0**
- Budgets exercised: 8k / 16k / 32k with explicit omission/diagnostic metadata
- Unfiltered `list_features` at 16k truncates large inventories; `apiOperation` filters retrieve create/publish
- Tasks T1–T3: **3/3** pass (offline deterministic rubric; not a live agent benchmark)

## 13. Performance measurements

| Work | Timing |
| --- | --- |
| Synprivx baseline discovery | ~47 s |
| Synprivx mutation rediscovery | ~50 s each |
| Synprivx MCP status/list/context | ~0.7–0.8 s cold-ish handler path |
| Task bundles T1–T3 | ~1.8–3.1 s |
| Historical synthetic MCP | ~4–8 ms (F9.7 retained) |

No claim of analyzer incremental performance savings.

## 14. Safety verification

- No target application execution
- No-execute suite pass
- Cross-project isolation / invalid artifact / stale-base / atomic persistence covered by package tests
- Drift cannot mutate approved requirements
- Incomplete analysis does not claim semantic removals

## 15. Exact test counts (Phase H)

| Suite | Result |
| --- | --- |
| `@fssync/docs` vitest | **48/48** (maxWorkers=1) |
| MCP docs + server + no-execute | **34/34** |
| build | pass |
| typecheck (`docs`, `mcp-server`) | pass |
| eslint (`packages/docs`, `apps/mcp-server`) | pass |

## 16. Remaining limitations

1. Bounded real-world extraction gaps (esp. frontend Zod)
2. Missing associations for some business-oriented observations
3. Relevance misclassification edge cases
4. Full-project analyzer on every source change
5. Large-inventory MCP listing requires filters/budgets
6. Deferred `get_task_context` enrichment
7. F8.23 external quota blocker

## 17. Prioritized remediation

1. **R1** Frontend Zod/schema extraction on real projects  
2. **R2** Associate EditorialPolicy/create/publish business observations that are currently unassigned  
3. **R3** Relevance classification for authorization-like guards  
4. **R4** MCP usage guidance for `apiOperation` + budgets  
5. **R5** (later) Analyzer-level incremental execution  

## 18. Release readiness verdict

### PARTIAL_REMEDIATION_REQUIRED

Critical safety/integrity gates pass and MCP integration works, but important real-world correctness/evaluation gaps remain before declaring readiness for controlled developer pilot usage.

This is **not** general production readiness and **not** commercial readiness.

## 19. Recommended F10 scope

F10 Test Intelligence and Generation should **consume** existing:

- Approved requirements + acceptance criteria
- Feature/requirement/test association records
- Drift findings as change signals
- Evidence references / SourceChunk ids

F10 must **not** invent a parallel requirement model, auto-approve observations, or depend on embeddings. Begin F10 only after architect acceptance of this report; prefer starting with contract/schema consumption while R1–R3 remediation can proceed in parallel if desired.
