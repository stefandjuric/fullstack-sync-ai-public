# F9.7 — Living Documentation MCP Integration

- **Date:** 2026-12-05
- **Status:** complete — stopped for architect review (no commit)
- **Evaluation JSON:** `docs/iterations/f9-7-mcp-documentation-evaluation.json`
- **Tool reference:** `docs/mcp/living-documentation-tools.md`
- **Agent guide:** `docs/mcp/living-documentation-agent-guide.md`
- **Examples:** `packages/docs/examples/f9-7-mcp-*`

## Architect inputs preserved

- F9.6 provisionally accepted at reported level
- Evaluation gaps **not** marked completed (carried to F9.8)
- F8.23 remains **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**
- Benchmark artifacts + production retrieval defaults unchanged
- No commits / embeddings / requirement mutation / live Synprivx edits

## Integration architecture

Smallest compatible design: MCP handlers in `apps/mcp-server/src/docs/` call existing `@fssync/docs` APIs over **persisted** artifacts. No duplicated extraction, discovery, lifecycle, or drift engines.

| Concern | Approach |
| --- | --- |
| Artifact load | `loadDocumentationArtifactFile` under project root (default `.fssync/documentation/current.json`) |
| Feature projection | `projectFeatureContext` |
| Drift | `detectDocumentationDrift` |
| Freshness | working-tree `buildSourceInventory` vs `sourceSnapshotContentHash` |
| Budget | `packDocumentationPayload` (8000/16000/32000 representative) |
| Writes | **None** from MCP |

`get_task_context` documentation enrichment: **deferred** (would expand scope; production defaults unchanged).

## Final tool inventory

**13 production tools** (stdio discovery):

1–7. Existing: `scan_project`, `get_findings`, `get_contract_operation`, `get_dependency_graph`, `get_change_impact`, `get_task_context`, `get_scan_summary`  
8–13. New: `list_features`, `get_feature_context`, `get_business_rules`, `get_requirements`, `detect_documentation_drift`, `get_documentation_status`

Experimental `analyze_api_change` remains opt-in only.

## Lifecycle

1. Prepare docs locally via `@fssync/docs` (`discoverFeaturesToDocumentation` / extract + `writeDocumentationArtifactFile`).
2. Optional: `baseline.json`, `associations.json`, `latest-drift.json`.
3. MCP tools read/validate/report freshness.
4. Stale → agent refreshes locally; MCP does not auto-update.

## Backward compatibility

- Existing seven tools retain schemas and default behavior.
- Discovery length assertions updated **7 → 13**.
- Hybrid / experimental modes unchanged aside from tool count.

## Stdio / tests

```text
pnpm --filter @fssync/mcp-server build && typecheck
pnpm exec eslint apps/mcp-server/src/docs ...
pnpm exec vitest run apps/mcp-server/src/docs/docs-tools.test.ts \
  apps/mcp-server/src/server.test.ts \
  apps/mcp-server/src/framework-integration.test.ts \
  apps/mcp-server/src/analyze-api-change.test.ts \
  tests/no-execute.test.ts
node scripts/f9-7-mcp-docs-eval.mjs
```

**Affected suites: 38/38.** Focused F9.7 docs MCP tests: **6/6**.

## Performance (bounded synthetic fixture, in-process)

Read-only handler timings ~4–8ms after fixture prepare; status ~3.1k chars; unassigned rule page ~12k chars at budget 16k. Analyzer invocations during read-only retrieval: **0**.

## Synprivx smoke

**Skipped** — no frozen documentation snapshot for MCP-only reads without reanalysis.

## F9.8 must retain

- Missing F9.5 P/R
- Unverified F9.5 scenarios E–R
- Remaining F9.6 mutations / limited equivalence evidence
- High unassigned rule count
- Real-world association accuracy
- Real-project MCP usability / response-size evaluation

## Recommended next

F9.8 real-world evaluation; optional later opt-in `get_task_context` documentation enrichment behind an explicit parameter.
