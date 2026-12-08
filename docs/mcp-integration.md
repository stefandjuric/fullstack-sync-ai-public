# MCP integration

`fssync-mcp` is a local stdio process. It exposes **19** production tools over newline-delimited JSON-RPC. It does not open a port, refresh Living Documentation for you, execute target tests, or call an AI provider.

## Installed package (recommended)

After installing the local preview tarball:

```bash
fssync-mcp
# or: npx --no-install fullstack-sync-ai mcp
# or: node node_modules/fullstack-sync-ai/dist/mcp/main.js
```

stdout is the MCP protocol. Diagnostics go to stderr.

## Monorepo developers

```bash
pnpm install
pnpm build
pnpm fssync-mcp
```

The source entrypoint is `apps/mcp-server/dist/main.js`. End-user docs should prefer the installed package paths above.

## Cursor

Use a project file, `.cursor/mcp.json`. Do not edit Cursor's global MCP settings. Copy [../.cursor/mcp.example.json](../.cursor/mcp.example.json):

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "fssync-mcp",
      "args": []
    }
  }
}
```

`.cursor/mcp.json` is gitignored. After creating or editing it, open Cursor Settings → MCP and restart `fullstack-sync-ai`, or run **Developer: Reload Window**.

Then call `scan_project` with the project you want to check:

- `projectPath`: absolute directory of the app to scan
- `configPath`: optional. A relative path is resolved from `projectPath`. An omitted path uses `fssync.config.json` in that directory. Do not point this at `.env` or another secret file.

Prepare docs/TI artifacts with `fssync refresh` before Living Documentation or Test Intelligence tools. See [integrations/cursor-and-codex.md](integrations/cursor-and-codex.md).

## Tools

| Tool                     | Arguments                                                                                           | Result                                                                                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scan_project`           | `projectPath`, optional `configPath`                                                                | Summary, coverage, and findings from `scanProject`. No report file.                                                                               |
| `get_findings`           | optional `severity`, `ruleId`, `limit` (1–100, default 50)                                          | Findings from the latest successful scan in this process, with file, line, column, and evidence.                                                  |
| `get_contract_operation` | `method`, `path`                                                                                    | Normalized operation: parameters, request schema, response schemas. No credentials.                                                               |
| `get_scan_summary`       | none                                                                                                | Call counts, errors, warnings, request and response coverage, and scan duration.                                                                  |
| `get_dependency_graph`   | `projectPath`, optional `configPath`, filters, and pages                                            | One page of the dependency graph. Schema `1.1.0`. Does not require `scan_project`.                                                                |
| `get_change_impact`      | `projectPath`, `nodeId`, optional `relation`, depth, filters, and page                              | Static dependents of one node, with evidence paths. `relation` is `semantic`, `module`, or `all` (default). Not a runtime or breakage prediction. |
| `get_task_context`       | `projectPath`, seeds (or `query` in experimental mode), `direction`, optional `mode`, depth, relation, classifications, and `characterBudget` | One context envelope from the cached graph. Defaults to production `@fssync/context`; explicit `mode: "experimental-hybrid"` returns compact hybrid context. |
| `list_features`          | `projectPath`, optional filters (`apiOperation`, `nameContains`, …), `limit`, `offset`, `characterBudget` | Compact feature inventory from `.fssync/documentation/current.json` (name-sorted). Returns `omittedCount`, `nextOffset`, `discoveryHints` when truncated. Read-only; does not run analyzers. |
| `get_feature_context`    | `projectPath`, `featureId` or `featureName`, optional `view`, `characterBudget` | Feature projection with related rules/evidence/requirements. Ambiguous names return a diagnostic, not a silent pick. |
| `get_business_rules`     | `projectPath`, optional `featureId`, `relevance`, `associationStatus`, `limit`, `characterBudget` | Observation records (not approved requirements). |
| `get_requirements`       | `projectPath`, optional filters, `characterBudget` | Approved/draft requirements from the persisted artifact. |
| `detect_documentation_drift` | `projectPath`, `baselineDocumentationPath`, optional filters/view, `characterBudget` | Drift findings over persisted snapshots. Never mutates requirements or source. |
| `get_documentation_status` | `projectPath`, optional `characterBudget` | Freshness/inventory status for persisted documentation. |
| `get_test_context` | `projectPath`, grounded selectors, optional `characterBudget` | Bounded Test Intelligence context from persisted TI artifacts. |
| `get_affected_tests` | `projectPath`, persisted impact **or** bounded change fields | F10.4 impact projection; not execution authorization. |
| `detect_test_gaps` | `projectPath`, scope **or** persisted gap report | F10.5 faceted gaps; no coverage percent. |
| `plan_tests` | `projectPath`, persisted plan **or** gap(+impact) | **EXPERIMENTAL** F10.6 recommendations; does not run or generate. |
| `generate_tests` | `projectPath`, plan items **or** persisted generation | **EXPERIMENTAL** reviewable proposals / agent packages only; never apply or execute. |
| `get_test_quality` | `projectPath`, optional execution report path | **Passive** F10.8 report inspection via `@fssync/test-execution/passive`. |

Production discovery exposes **19** tools (original seven + six documentation tools + six Test Intelligence tools). Documentation tools load persisted `@fssync/docs` artifacts only; they do not regenerate documentation, approve requirements, or invoke analyzers. Test Intelligence tools are non-executing and non-applying; see [mcp/test-intelligence-tools.md](./mcp/test-intelligence-tools.md) and [mcp/test-intelligence-agent-guide.md](./mcp/test-intelligence-agent-guide.md). Prepare or refresh persisted artifacts with the CLI (`fssync refresh --project <dir>`; inspect with `fssync status`). MCP never runs that refresh for you. See [cli-artifact-lifecycle.md](./cli-artifact-lifecycle.md) and [cli-reference.md](./cli-reference.md). Controlled target execution remains **DISABLED_FOR_PUBLIC_ALPHA** and is not exposed through MCP. On large inventories, unfiltered `list_features` may omit candidates under 8k/16k/32k character budgets; use `nextOffset` / `discoveryHints` or filters (`apiOperation`, `nameContains`) to continue discovery without knowing internal feature ids. `get_task_context` documentation enrichment remains deferred.

### Tool families

| Family | Tools | Passive over persisted artifacts? |
| --- | --- | --- |
| Scanner / session | `scan_project`, `get_findings`, `get_contract_operation`, `get_scan_summary` | Scan cache is in-process (not `.fssync/`) |
| Graph / impact / context | `get_dependency_graph`, `get_change_impact`, `get_task_context` | Build/cache graph from sources; no refresh required |
| Living Documentation | `list_features`, `get_feature_context`, `get_business_rules`, `get_requirements`, `detect_documentation_drift`, `get_documentation_status` | Yes — need `fssync refresh` |
| Test Intelligence | `get_test_context`, `get_affected_tests`, `detect_test_gaps`, `plan_tests`, `generate_tests`, `get_test_quality` | Yes — TI artifact; quality needs optional execution report |

`get_findings`, `get_contract_operation`, and `get_scan_summary` fail with `No scan has been performed` until `scan_project` succeeds. A failed scan does not erase the previous successful one. `get_dependency_graph`, `get_change_impact`, and `get_task_context` read the project themselves and share one graph cache. A second context call for the same unchanged project does not build the graph again. State lives in the process. A new Cursor connection starts empty.

`get_task_context` production example (`mode` omitted or `"production"`):

```json
{
  "projectPath": "/absolute/path/to/project",
  "symbols": [{ "name": "ExplorePage", "file": "apps/web/src/features/explore/ExplorePage.tsx" }],
  "operations": ["GET /api/feed"],
  "direction": "dependencies",
  "relation": "semantic",
  "maxDepth": 4,
  "classifications": ["unresolved-local", "unsupported-pattern", "unknown"],
  "characterBudget": 32000,
  "description": "Explore search and pagination"
}
```

`direction` is required. `dependents` walks toward callers. `dependencies` walks toward callees and operations. `both` walks each way and labels every path. `relation` defaults to `semantic`, which does not cross `IMPORTS`. An ambiguous symbol is listed and is not expanded. `description` is returned as metadata and does not select nodes. In production mode, `characterBudget` counts JSON UTF-16 code units (`serialized.length`), including envelope metadata (not a token budget), defaults to the 256 KiB (`262,144`) tool cap, and cannot exceed it; the 256 KiB tool cap is enforced on both UTF-16 character length and UTF-8 byte length of the serialized JSON. A budget that cannot hold the seeds and the omission block is an error. Secrets and absolute machine paths in `description` are redacted. The envelope does not contain the absolute project path.

### Experimental hybrid mode (opt-in)

`get_task_context` accepts an optional `mode` parameter:

- Omitted or `"production"`: runs the unchanged production `@fssync/context` pipeline with production defaults (`format: "v2"`, `includeSnippets: false`, default 256 KiB budget).
- `"experimental-hybrid"`: explicitly opts into the experimental compact hybrid context assembler (`@fssync/retrieval`, schema `0.2.0-experimental-compact`, `experimental: true`).
- Any other `mode` value fails validation immediately; it never falls back to production. Production-only arguments (`format`, `includeSnippets`, `description`) are rejected in experimental mode, and `query` is rejected in production mode.

Experimental hybrid mode uses fixed F6.5c defaults (no benchmark-driven tuning, no embeddings, no vector database, no AI provider calls):

- Representation: `compact` (`0.2.0-experimental-compact`)
- Packing policy: `rank-first`
- Diagnostic scoping: `diagnosticScopeHops = 1`, `maxOneHopDiagnostics = 6`
- RRF fusion: `rrfK = 60`, `graphWeight = 0.55`, `bm25Weight = 0.45`
- Orphan preservation: enabled (`true`)
- Default `characterBudget`: `16000` UTF-16 code units (independent of the 256 KiB / `262,144`-byte UTF-8 MCP tool cap; token counts are external measurements only, not MCP enforcement limits)

Experimental hybrid mode requires at least one explicit seed (`nodeIds`, `symbols`, `files`, `operations`) or a non-empty `query` string (redacted for secrets and absolute machine paths before echo). Source chunks are derived strictly from the cached snapshot via `createProjectSourceProvider({ requireFreshHash: true })` and `extractProjectSourceChunks`, verified fail-closed against the internal `HybridContextIntegrityReceipt` (`validateHybridContextEnvelope`) before returning. Both post-construction (on initial build) and pre-return (on every call, including cached calls), the server revalidates the project fingerprint and SHA-256 hashes of analyzed/referenced source files via a fresh source provider; any drift, missing/malformed/mismatched receipt, or stale source hash evicts stale cache state and returns a clear tool error with no partial result and no fallback. Remaining observation window: filesystem reads verify freshness up to the final pre-return check and cannot prove that files remain unchanged after the response leaves the process. Returned envelopes mark all source chunks as untrusted data (`chunksUntrusted: true`, `uncertainty` includes `"source-chunks-untrusted-data"` and `"static-reachability-only"`).

Reproducible stdio MCP invocation against the checked-in `fixtures/valid-project` fixture:

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "method": "tools/call",
  "params": {
    "name": "get_task_context",
    "arguments": {
      "projectPath": "<absolute-path-to-this-repo>/fixtures/valid-project",
      "mode": "experimental-hybrid",
      "direction": "dependencies",
      "symbols": ["loadContent"],
      "query": "loadContent articles api"
    }
  }
}
```

Send `initialize`, `notifications/initialized`, and the `tools/call` payload above on newline-delimited stdin to `node apps/mcp-server/dist/main.js`. Repeat calls against an unchanged project return identical JSON (`version: "0.2.0-experimental-compact"`, `experimental: true`, `chunksUntrusted: true`, `budget.characterBudget: 16000`, `budget.maxUtf8Bytes: 262144`, `retrieval.packing: "rank-first"`, `retrieval.rrf: [60, 0.55, 0.45]`, `retrieval.verified: true`).

`path` may be the OpenAPI template (`/api/content/{slug}`) or a concrete path that matches one operation. If two templates match equally, the tool lists the candidates and does not pick one.

## Trust model

The scanner stays on the machine. It reads the frontend as text, parses the local OpenAPI JSON, and does not execute project code, follow remote `$ref`s, or read `.env`, `credentials.json`, or key files.

The MCP client is a separate trust boundary. Cursor, or any other host, receives the tool result and may send that text to its model provider. Do not treat a connected agent session as fully local. Do not put secrets in `configPath` or in a project path you would not want included in a finding.

Limits:

- `projectPath` must be an existing local directory. URLs and null bytes are rejected.
- `configPath` must be a local JSON file of at most 1 MB. A relative config is resolved from the project directory.
- One tool result is capped at 256 KiB. Larger scan results set `truncated` and drop findings first. Call `get_findings` with a filter to page them. A dependency-graph or impact page that does not fit is rejected instead of being shortened. Request a smaller page or a lower `maxDepth`. `get_task_context` rejects a `characterBudget` above that cap and drops whole context items until both the character budget and the UTF-8 byte cap hold.
- Scan and finding tools do not copy header values or source file bodies into results; findings keep only the evidence strings the scanner already produced. `get_task_context` returns source excerpts only when explicitly opted into (`format: "compact"` with `includeSnippets: true`, or `mode: "experimental-hybrid"`), always redacted for common secrets/paths and explicitly marked as untrusted data (`chunksUntrusted: true` in experimental hybrid mode), never instructions.
- The server does not follow a symlink to a secret file name.

## What this server does not do

- No HTTP transport, authentication service, database, or dashboard.
- No second scanner and no AI provider.
- No automatic edit of the scanned project.
- No write of `fssync-report.json`, even when the config names an output path. The CLI still writes reports when you ask it to.
