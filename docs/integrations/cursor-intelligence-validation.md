# Cursor IDE intelligence validation checklist (owner-executable)

**Status:** Manual Cursor IDE verification **PENDING** in this evaluation environment.  
Scripted MCP stdio verification against the installed preview package is recorded in `docs/iterations/f15-2-1-mcp-workflow-results.json` and is **not** a substitute for IDE interaction.

## 1. Install preview package

1. From a clean machine or disposable directory: `pnpm pack:preview` in a `develop` checkout that includes F15.2+.
2. `npm install ./fullstack-sync-ai-0.1.0-preview.1.tgz --ignore-scripts`
3. Note absolute paths to `node_modules/.bin/fssync` and `node_modules/.bin/fssync-mcp`.

## 2. Prepare a sample project

1. Copy or point at a project with local SARIF, CSN, and ≥2 OData EDMX files.
2. Run the [intelligence CLI quickstart](./intelligence-cli-quickstart.md) import/correlate flow with the installed `fssync`.
3. Confirm `fssync intelligence status --format json` shows both OData artifacts and correlation availability.

## 3. MCP configuration (installed package)

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "/ABS/PATH/node_modules/.bin/fssync-mcp",
      "args": [],
      "env": {}
    }
  }
}
```

Restart Cursor MCP after saving. Do not point at monorepo `apps/mcp-server` source for this checklist.

## 4. Verify nineteen tools

In Cursor tool inventory, confirm exactly these production tools (alphabetical):

`detect_documentation_drift`, `detect_test_gaps`, `generate_tests`, `get_affected_tests`, `get_business_rules`, `get_change_impact`, `get_contract_operation`, `get_dependency_graph`, `get_documentation_status`, `get_feature_context`, `get_findings`, `get_requirements`, `get_scan_summary`, `get_task_context`, `get_test_context`, `get_test_quality`, `list_features`, `plan_tests`, `scan_project`

## 5. Example tasks

### SAP entity discovery

- Tool: `get_task_context`
- Args: `projectPath`, `symbols: ["fssync.eval.procurement.Suppliers"]` (or your CSN qualified name), `characterBudget: 12000`, **omit** `includeIntelligence` first
- Expect: no `intelligence` section
- Repeat with `includeIntelligence: true`
- Expect: `intelligence.enabled === true`, CSN items with `claimClass` / untrusted markers, `runtimeProven: false`

### Multi-service OData

- Args: symbols for two services (e.g. catalog + admin entity sets), `includeIntelligence: true`, `characterBudget: 80000`
- Expect: OData items carrying artifact provenance (`artifactId` / path), not a single collapsed service

### SARIF-related

- After importing a SARIF file via CLI, request context with a rule id or file path seed and `includeIntelligence: true`
- Expect: SARIF entries actionable=false; prompt-like text treated as data

### Stale-evidence / correlation freshness (F15.2.2 A21)

- Mutate one OData artifact among ≥2 configured artifacts.
- Run selective `fssync intelligence refresh` (**with** correlation, default): expect changed artifact re-imported, siblings reused, correlation freshness **current**, generation coherent.
- Run refresh with `--skip-correlation` (or equivalent): expect `generationConsistency` incomplete / not labeled coherent current; MCP `includeIntelligence` must not present that generation as fully current.
- Run explicit `fssync intelligence correlate` after a completed selective refresh: expect correlation availability current when providers are intrinsically fresh.
- Do **not** treat scripted MCP stdio verification as a substitute for this IDE checklist.

## 6. Trust markers to confirm

- `untrustedSourceData: true`
- `importedClaimsAreNotVerifiedFacts: true`
- `analysisCompleted: false`
- No automatic import/refresh as a side effect of MCP calls (`.fssync/intelligence` fingerprints unchanged)

## 7. Record outcome

Owner should attach: Cursor version, MCP config path, tool count observed, pass/fail per example task, and whether IDE UX blocked tool argument entry.
