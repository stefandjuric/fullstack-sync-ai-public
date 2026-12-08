# MCP tool reference (19 production tools)

Authoritative registration: `apps/mcp-server/src/tool-names.ts`. Schemas live in `apps/mcp-server/src/server.ts`. This page summarizes contracts for public docs; see also [../mcp-integration.md](../mcp-integration.md), [living-documentation-tools.md](living-documentation-tools.md), [test-intelligence-tools.md](test-intelligence-tools.md).

Experimental registration (not counted in 19): `analyze_api_change` via `fssync mcp --experimental-tools` or `FSSYNC_MCP_EXPERIMENTAL_TOOLS=1`.

Character budgets for docs/TI tools: default `16000`, min `256`, max `262144` UTF-16 JSON characters unless noted. Graph/impact tools paginate instead of silently truncating oversized pages.

---

## Scanner / session

### `scan_project`
- **Purpose:** Run contract scan in-process; cache snapshot.
- **Inputs:** required `projectPath`; optional `configPath`.
- **Artifacts:** none on disk; process cache only.
- **Output:** summary, coverage, findings.
- **Limits:** read-only; no report file write.

### `get_findings`
- **Purpose:** Filter/page findings from latest successful scan in this process.
- **Inputs:** optional `severity`, `ruleId`, `limit` (1–100, default 50).
- **Requires:** prior `scan_project` in this process.

### `get_contract_operation`
- **Purpose:** OpenAPI operation summary for one method/path.
- **Inputs:** required `method`, `path`.
- **Requires:** prior `scan_project`.

### `get_scan_summary`
- **Purpose:** Counts and duration from latest scan.
- **Inputs:** none.
- **Requires:** prior `scan_project`.

---

## Graph / impact / context

### `get_dependency_graph`
- **Purpose:** Page dependency graph schema `1.1.0`.
- **Inputs:** required `projectPath`; optional `configPath`, `nodeType`, `edgeType`, `nodeId`, offsets/limits for nodes/edges/diagnostics/omissions.
- **Artifacts:** builds graph from sources (no `scan_project`, no `refresh`).
- **Limits:** oversized pages rejected — request smaller pages.

### `get_change_impact`
- **Purpose:** Static dependents of one node.
- **Inputs:** required `projectPath`, `nodeId`; optional `configPath`, `maxDepth` (1–20, default 5), `nodeType`, `edgeType`, `relation` (`semantic`|`module`|`all`, default `all`), `offset`, `limit` (default 50).
- **Limits:** not a runtime/breakage prediction.

### `get_task_context`
- **Purpose:** Bounded task envelope from cached graph.
- **Inputs:** required `projectPath`, `direction` (`dependents`|`dependencies`|`both`); optional seeds (`nodeIds`/`symbols`/`files`/`operations`, each ≤32), `configPath`, `mode`, `query` (experimental modes), `description` (production only), `maxDepth`, `relation` (default **`semantic`** for this tool), `edgeType`, `classifications`, `characterBudget`, `format`, `includeSnippets`, adaptive-only `maxUtf8Bytes` / `includeCompleteFiles`.
- **Modes:** omit/`production` (default); `experimental-hybrid`; `experimental-hybrid-combined`; `experimental-adaptive-graph-first` (**EXPERIMENTAL**).
- **Notes:** `description` is metadata, not retrieval. Snippets are untrusted data when enabled.

---

## Living Documentation (require `fssync refresh`)

Common optional path/freshness fields: `documentationPath`, `associationsPath`, `frontendRoot`, `backendRoot`, `openApiPath`, `configPath`, `characterBudget`, `verifyWorkingTree` (default true). Required: `projectPath`.

### `list_features`
Inventory of features; pagination via `offset`/`limit`; filters include `nameContains`, `apiOperation`, `candidateStatus`, etc. Truncation returns `omittedCount` / `nextOffset` / `discoveryHints`.

### `get_feature_context`
`featureId` or `featureName`; optional `view` (`summary`|`detailed`). Ambiguous names return candidates.

### `get_business_rules`
Observation records (not approved requirements). Filters: feature/rule/operation/symbol/layer/category/relevance/classification/associationStatus; `includeTechnical`; pagination.

### `get_requirements`
Human requirements only. Filters include status and association review fields. Satisfaction claims remain `unverified`.

### `detect_documentation_drift`
Compare current vs baseline (`baselineDocumentationPath` default `.fssync/documentation/baseline.json`). Does not mutate requirements.

### `get_documentation_status`
Freshness/inventory (`CURRENT`/`STALE`/…). Optional `driftReportPath`.

---

## Test Intelligence (require TI artifact from `refresh`)

Common: required `projectPath`; optional `testIntelligencePath`, `documentationPath`, `characterBudget`, `offset`, `limit`, `verifySnapshotAlignment`.

### `get_test_context`
Discovered tests/assertions/associations via grounded selectors (`testCaseId`, `sourceSymbolId`, `file`, `apiOperation`, rule/feature/requirement selectors, `framework`, …). Static only.

### `get_affected_tests`
Impact projection from persisted impact report **or** bounded change fields (`changedFiles`, operations, symbols, …). Not execution authorization.

### `detect_test_gaps`
Faceted potential gaps from scope and/or persisted gap report. Not confirmed missing coverage percentages.

### `plan_tests` — EXPERIMENTAL
Persisted plan and/or gap(+impact) inputs. Recommendations only; does not run or generate tests.

### `generate_tests` — EXPERIMENTAL
Plan items and/or persisted generation; `mode` `DETERMINISTIC`|`AGENT_ASSISTED`|`AUTO`. Reviewable proposals only — never apply/execute/compile claims without separate evidence.

### `get_test_quality` — passive
Inspect persisted execution report (default `.fssync/test-execution/latest.json`). Controlled execution remains DISABLED_FOR_PUBLIC_ALPHA.

---

## Representative examples

`scan_project`:

```json
{ "projectPath": "/absolute/path/to/fixtures/valid-project" }
```

`list_features`:

```json
{
  "projectPath": "/absolute/path/to/fixtures/valid-project",
  "limit": 50,
  "characterBudget": 16000
}
```

`get_task_context` (production):

```json
{
  "projectPath": "/absolute/path/to/fixtures/valid-project",
  "direction": "dependencies",
  "symbols": ["loadContent"],
  "relation": "semantic",
  "characterBudget": 32000
}
```

Missing docs/TI artifacts fail closed with recovery pointing to `fssync refresh`.
