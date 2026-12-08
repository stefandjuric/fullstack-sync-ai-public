# F13.3 — Example technical prompts

Use with CLI and/or MCP after `scan` / `refresh` as needed. Replace paths and operation names with your project’s real ones.

**Labels for answers you receive:**

- **Observed evidence** — grounded in tool output + source
- **Potential finding** — needs human review
- **Unsupported** — runtime, satisfaction, or invented detail

`plan_tests` and `generate_tests` are **EXPERIMENTAL**. Impact is static reachability, not a breakage guarantee. Controlled execution is disabled.

---

### 1. Application architecture

> Using FullStack Sync AI, summarize the main frontend modules that call the API and list the OpenAPI operations they appear to use. Cite file paths. Separate observed evidence from guesses.

Suggested tools: `get_dependency_graph`, `get_task_context`, `scan_project` / `get_findings`.

### 2. Frontend-to-backend request tracing

> Trace how the UI reaches `GET /api/<your-operation>` (or the closest match). Which call sites and symbols are involved? Flag any unresolved or unsupported call patterns.

Suggested tools: `get_contract_operation`, `get_findings`, `get_task_context`.

### 3. Business rules

> After refresh, list business-rule observations related to `<feature or area>`. Clarify that these are observations, not approved requirements, unless a requirement record says otherwise.

Suggested tools: `get_business_rules`, `get_documentation_status` (CLI: `fssync refresh` first).

### 4. API contracts

> Which contract findings (errors/warnings) apply to `<METHOD /path>`? For each, show file, line, and whether you can confirm it in source/OpenAPI.

Suggested tools: `scan_project`, `get_findings`, `get_contract_operation`; CLI `fssync scan`, `fssync explain <ruleId>`.

### 5. Feature understanding

> List discovered features whose names contain `<term>`. For one feature, summarize related rules and evidence without inventing ids.

Suggested tools: `list_features`, `get_feature_context`.

### 6. Change impact

> If we change operation `PUT /api/<resource>`, which dependents does FullStack Sync AI report? State that this is static impact, not a runtime prediction.

Suggested tools: `get_change_impact`; CLI `fssync impact --operation "PUT /api/<resource>"`.

### 7. Existing test discovery

> What tests and assertions does Test Intelligence discover for `<area>`? Do not claim PASSED/FAILED execution results.

Suggested tools: `get_test_context` (after `fssync refresh`).

### 8. Potential test gaps

> What static test-gap signals exist for `<operation or feature>`? Treat gaps as faceted evidence, not coverage percentages or requirement satisfaction.

Suggested tools: `detect_test_gaps`.

### 9. Test planning (experimental)

> Using `plan_tests` only if artifacts allow, summarize recommended next test actions for `<change>`. Label the whole answer EXPERIMENTAL and do not apply or run anything.

Suggested tools: `plan_tests` (optional `generate_tests` for review-only proposals).

### 10. Developer onboarding

> I am new to this repo. Using FullStack Sync AI, give a 10-minute onboarding brief: key features, risky contract mismatches, and where tests appear thin. Cite evidence; mark uncertainties.

Suggested tools: `get_documentation_status`, `list_features`, `get_findings`, `get_test_context`, `get_scan_summary`.
