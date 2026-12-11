# F15-R1 — External MCP Intelligence Federation Research Report

- **Date:** 2026-12-11
- **Feature branch:** `feature/f15-r1-external-mcp-intelligence-research`
- **Starting public develop HEAD:** `418b2777dfdc76a435a8bedfae44e9cebb27285a`
- **Accepted F15.2.2 feature HEAD:** `cd9a458af88936e3b52f8465691318153d716e5e`
- **Canonical remote:** `stefandjuric/fullstack-sync-ai-public`
- **Release tag integrity:** `v0.1.0-alpha.1` → `e24308c09aa8a8bc2fe45269f33b09094f59bcef` (unchanged)

## Verdict

`F15_R1_EXTERNAL_MCP_RESEARCH_PARTIAL`

| Area | Status |
| --- | --- |
| Architecture research | COMPLETE |
| Mock protocol feasibility | VERIFIED |
| Authentic SAP MCP feasibility | PARTIAL (connect/discover OK; docs embedding provisioning failed) |
| SonarQube live backend verification | NOT_VERIFIED |
| Security verification | PARTIAL→strong mock coverage; offline network claim NOT_VERIFIED |
| Production integration | NOT_IMPLEMENTED |
| Public source publication | Feature branch / develop integration only — npm `NOT_READY_FOR_PUBLICATION` |

## 1–3. Baseline

Public develop matched expected HEAD. Feature branch created cleanly from `public/develop`. F15.2.2 baseline preserved as acceptance target (990/0/10 standard; 999/0/1 provisioned; inventory 19; export PLAN_READY). Prior parallel-load timeout flakes remain recorded; no assertion weakening.

## 4. Architecture audit

Existing F14 contracts already provide the right spine:

- Provider lifecycle stages and readiness flags (`@fssync/intelligence`)
- `EvidenceReference` + claim classes (`imported-tool-claim`)
- Cross-provider correlation outcomes
- Provider security/trust policy and no-execution defaults
- Unified context budgets / compact opt-in

No second graph, retrieval engine, or evidence identity system is required.

## 5–6. Provider catalog and licensing

See `f15-r1-provider-capability-matrix.json` and `docs/roadmap/external-mcp-provider-catalog.md`.

Pinned examples:

- `@cap-js/mcp-server@0.1.0` / `657bd80…` (Apache-2.0)
- `@ui5/mcp-server@0.3.3` / `c0df687…` (Apache-2.0)
- `@sap-ux/fiori-mcp-server@1.18.12` (Apache-2.0)
- SonarQube MCP `1.34.0.5518` / `0e9e75ee…` (SonarSource terms — redistribute only after review)
- Sentry `@sentry/mcp-server@4.8.0` (FSL-1.1-ALv2)
- Grafana `v2.7.0` (Apache-2.0)
- GitHub MCP `v2.3.0` (MIT)

## 7. SAP CAP MCP findings

Tools: `search_docs`, `search_model` (unstable API warning). Hybrid semantic+BM25 docs search; optional rerank; offline env vars experimental. Distinguishes development-assistance MCP from CAP plugins exposing business services.

Authentic probe: stdio connect VERIFIED; tools discovered; allowlist kept `search_docs` only; `search_model` not executed. Docs call returned embedding/onnxruntime provisioning failure content → semantic retrieval PARTIAL.

## 8. SonarQube MCP findings

Rich toolsets; `SONARQUBE_READ_ONLY` and `SONARQUBE_TOOLSETS` available. Useful as complementary imported claims. Live backend NOT_VERIFIED. Mock Sonar-style provider used only to prove abstraction reuse.

## 9. Acquisition decision matrix

Prefer passive artifacts when they are stronger (SARIF, CSN, EDMX). Prefer external MCP for specialized maintained knowledge (CAP docs, UI5 API guidance). Reject transparent proxying and silent live context acquisition.

## 10–12. Integration architecture and evidence

ADR: `docs/architecture/external-mcp-intelligence-federation-adr.md`  
Threat model: `docs/security/external-mcp-threat-model.md`  
Modes: DISABLED / SNAPSHOT / LIVE_OPT_IN (future). Reuse `EvidenceReference`; distinguish acquisition vs analysis time; never promote external links into verified graph edges.

## 13–16. Prototype results

Research harness: `tools/research/external-mcp/` (12 tests passed).

- Mock CAP docs protocol + projection: VERIFIED
- Allowlist / validation / injection / recursion / cleanup: VERIFIED
- Second Sonar-style mock: VERIFIED (explicitly not live Sonar)
- Normalization/correlation exact|inferred|ambiguous|unresolved: VERIFIED
- Context enrichment: normalized budgeted retains external evidence under 900-char budget where raw JSON does not

## 17–20. Evaluation / performance / adversarial

See `f15-r1-context-evaluation-results.json`, `f15-r1-performance-results.json`, `f15-r1-security-results.json`.

Authentic CAP cold start ~52s; tool discovery ~35ms; docs attempt ~10s then failure payload. No LLM token savings or productivity claims.

## 21–22. Regression and acceptance

Regression results recorded in `f15-r1-regression-results.json` after mandatory profiles. Acceptance matrix: `f15-r1-acceptance-matrix.json`.

## 23–25. Commits / remote HEADs

| SHA | Message |
| --- | --- |
| `f86112b3013e33b24ac4c1db9153ed6c288c538e` | docs(research): establish external MCP provider research scope |
| `10d6508e27d984722ea286fdf30bb5d9611c5211` | docs(research): evaluate SAP and specialized MCP capabilities |
| `f75c46ec883244586fb7f6e8221960ea3ed2aee2` | docs(architecture): define external intelligence federation boundaries |
| `b914d6862098abc55f45112a67bbb28499376fa7` | test(research): demonstrate bounded MCP client feasibility |
| `ca2a236b0eec00f5c5ae3d9398286512d1b9a5cd` | docs(research): record context and performance evaluation |
| `af114c706dec868bf2fac2db33512765f82240ac` | docs(roadmap): prioritize deep SAP CAP intelligence before release |
| `b43de9077eeda2d7f122268985fb1518affb7475` | docs(spec): prepare F15-R2 external MCP foundation |
| `e6f19e4902a45e37346d8aa4d20265b7cc26fbe4` | test(research): fix MCP SDK resolution for research harness |

| Remote tip | SHA |
| --- | --- |
| Feature `feature/f15-r1-external-mcp-intelligence-research` | `f68be053d0742335f82dd49c0640fc26767a6c97` |
| Public `develop` (merge commit) | `daa88910b3ecd27ff8ea205bdb0b1e20b53d6dd6` |
| `v0.1.0-alpha.1` | `e24308c09aa8a8bc2fe45269f33b09094f59bcef` (unchanged) |

## 26. Remaining limitations

- Authentic CAP `search_docs` blocked by onnxruntime embedding provisioning in research environment
- Offline zero-network guarantee for `CDS_MCP_OFFLINE` not measured
- Live Sonar backend not available/authorized
- Production client NOT_IMPLEMENTED
- Several adversarial items PARTIAL/NOT_VERIFIED as listed in security results

## 27–28. Roadmap and F15-R2

SAP-first roadmap: `docs/roadmap/sap-cap-enterprise-intelligence-roadmap.md`  
F15-R2 spec: `docs/specifications/f15-r2-external-mcp-foundation-specification.md`

## 29. Publication eligibility

`NOT_READY_FOR_PUBLICATION`

Owner accepted F15.2.2 RC readiness but deferred next public npm release until comprehensive SAP CAP Enterprise Intelligence is implemented and evaluated. Proposed `0.2.0-alpha.1` remains unauthorized.
