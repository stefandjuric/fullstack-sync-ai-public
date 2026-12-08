# Living Documentation MCP Tool Reference (F9.7)

Production MCP tool count: **19** (original 7 scanner/graph tools + 6 documentation tools + 6 Test Intelligence tools).  
This page documents the **6 Living Documentation tools**. Experimental `analyze_api_change` remains opt-in via `--experimental-tools` and is not part of the default 19.

Default artifact path: `.fssync/documentation/current.json` under `projectPath`.

Read-only tools **never** regenerate documentation, approve requirements, mutate associations, execute project code, or call AI providers.

## Common inputs

| Field | Notes |
| --- | --- |
| `projectPath` | Absolute project root |
| `documentationPath` | Optional artifact path (project-relative or absolute under root) |
| `associationsPath` | Optional associations JSON |
| `frontendRoot` / `backendRoot` / `openApiPath` / `configPath` | Freshness inventory only |
| `characterBudget` | UTF-16 JSON chars (default 16000; try 8000 / 16000 / 32000) |
| `verifyWorkingTree` | Default true — compare inventory hash to `sourceSnapshotContentHash` |

## Tools

### `list_features`
Bounded feature inventory (id, name, candidate/human status, API ops, observation counts). Discovered candidates are **not** human-approved.

### `get_feature_context`
Reuses `projectFeatureContext` / `getFeatureContextProjection`. Summary default. Ambiguous names return candidates (`AMBIGUOUS_FEATURE`) without picking one.

### `get_business_rules`
Normalized observations. Default relevance=`business`. Use `relevance=any` / `associationStatus=unassigned` for technical and unassigned rules. Never approved requirements.

### `get_requirements`
Human-authored requirements only. Empty state is explicit. `satisfactionClaim` / `verificationClaim` always `unverified`. No mutation.

### `detect_documentation_drift`
Calls `detectDocumentationDrift` on baseline + current artifacts. Does not regenerate snapshots. `mutatesApprovedRequirements: false`. F9.5 formal P/R remains unavailable.

### `get_documentation_status`
Availability, revision, freshness (`CURRENT` / `STALE` / `PARTIALLY_ANALYZED` / `UNAVAILABLE` / `INCOMPATIBLE` / `UNKNOWN`), inventory counts, refresh flags. File existence ≠ freshness.

## Local prepare / refresh workflow

```bash
fssync init --project <dir>
fssync doctor --project <dir>
fssync refresh --project <dir>
fssync status --project <dir>
# Optional: copy previous revision to .fssync/documentation/baseline.json for drift.
```

MCP will not run analyzers or regenerate documentation. If artifacts are missing, recovery guidance points to `fssync refresh`.

## Errors

Codes include `DOCUMENTATION_UNAVAILABLE`, `DOCUMENTATION_STALE` (status), `UNKNOWN_FEATURE`, `AMBIGUOUS_FEATURE`, `UNKNOWN_REQUIREMENT`, `UNKNOWN_RULE`, `INCOMPATIBLE_SNAPSHOTS`, `INVALID_ARTIFACT`, `INSUFFICIENT_CONTEXT_BUDGET`.
