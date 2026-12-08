# F8.17 — React + .NET Cross-Layer Hybrid Retrieval Evaluation

- **Date:** 2026-12-04
- **Scope:** evaluation-first checkpoint over existing retrieval and graph infrastructure
- **Frozen target:** `.local/example-fixture-snapshot` (`2e4516c153ba0db90d12053589e4719d07e0e156`)
- **Machine-readable output:** `docs/iterations/f8-17-cross-layer-retrieval-evaluation.json`
- **Benchmark manifest:** `docs/iterations/f8-17-cross-layer-benchmark-manifest.json`
- **Repro script:** `scripts/f8-17-cross-layer-eval.mjs`

## 1) Focused checkpoint verification

Reviewed artifacts:

- `docs/iterations/dotnet-intelligence-campaign-report.md`
- `docs/iterations/f8-16-dotnet-contract-hardening.md`
- `docs/iterations/f8-16-dotnet-contract-evaluation.json`
- `docs/iterations/dotnet-intelligence-remediation-backlog.md`
- Relevant F6 retrieval reports and JSON artifacts (`f6-5*`, `f6-6*`)

Executed F8.16 verification gap suites:

- `pnpm vitest run tests/fixtures.test.ts` -> **3/3 passed** (includes no-execute regression coverage)
- `pnpm test:release` -> **49/49 files, 396/396 tests passed**
- `pnpm vitest run apps/mcp-server/src/framework-integration.test.ts` -> **1/1 passed** (built stdio MCP integration, stable toolset contract)

## 2) Implemented retrieval strategies actually available

Validated from current code and evaluation harness:

- `compact-metadata` (graph context, no snippets)
- `compact-snippets` (graph context with bounded source snippets)
- `bm25-lexical` (pure lexical source-chunk retrieval)
- `experimental-graph-chunks` (graph-assisted chunk retrieval)
- `hybrid-seeded` (graph + lexical fusion with explicit seeds)
- `hybrid-seed-free` (graph + lexical fusion without explicit seeds)

Not evaluated:

- Embedding-only retrieval (not implemented/approved in this repository)

## 3) Cross-layer dataset freeze

Created separate versioned dataset and manifest for F8.17:

- `datasetId`: `synprivx-f8-17-cross-layer-v1`
- `tasks`: 12 total
  - 3 frontend-focused
  - 3 backend-focused
  - 6 cross-layer
- preserved historical F6 datasets unchanged

Task themes include content creation/editing, editorial review/publication, auth/authz, bookmarks/saved-content, persistence, and query invalidation semantics.

## 4) Budget matrix and strategy comparison

Budgets:

- `8,000`
- `16,000`
- `32,000`
- `262,144` (effectively uncapped)

High-level aggregate outcomes (micro relevant-unit recall):

- **Frontend-focused:** strongest at all tested budgets -> `compact-metadata` (0.923 at 8k, 1.000 at >=16k)
- **Backend-focused:** strongest at uncapped -> `hybrid-seeded` (0.769); at tight budgets, several strategies tied lower (0.538)
- **Cross-layer:** strongest at >=16k -> `hybrid-seeded` (0.750 at 16k, 0.792 at 32k, 0.958 uncapped)
- **Seed-free unknown-symbol scenarios:** `hybrid-seed-free` remains materially below seeded hybrid at small/mid budgets

Additional observed behavior:

- `bm25-lexical` remains source-chunk-only and does not retain contract operations in this harness (`0/21` retained operations by design).
- `experimental-graph-chunks` improves over pure BM25, but still trails seeded hybrid for cross-layer recall at larger budgets.

## 5) Token/size and budget compliance

Recorded per run in JSON output:

- serialized UTF-16 characters
- UTF-8 bytes
- local `o200k_base` estimate
- local `cl100k_base` estimate
- budget-valid and integrity-valid flags

Important caveat maintained:

- Token numbers are **offline serialized-payload estimates only**, not provider-billed token usage.

## 6) Cross-layer graph integrity checks

Representative path checks were performed through retrieval outcomes and graph-backed strategies across React symbols, API operations, ASP.NET endpoint symbols, and DTO symbols.

Observed:

- Cross-layer operation anchoring is reliable for seeded strategies.
- Backend symbol retention under tight budgets is weaker than frontend retention.
- Seed-free retrieval remains sensitive to lexical query quality and misses backend evidence at low budgets.

No graph schema change was introduced.

## 7) MCP verification

Built stdio integration verified by test:

- `apps/mcp-server/src/framework-integration.test.ts` passed and confirms stable MCP contract behavior with seven production tools.

Accessibility conclusion for evaluated strategies:

- Production MCP directly exposes production context assembly.
- Experimental hybrid modes remain opt-in and not default production behavior.
- Offline strategy matrix (BM25/graph-assisted/hybrid variants) is currently evaluated via `@fssync/eval` harness, not by changing production MCP contracts.

## 8) Findings (evaluation-only)

- **P1**: Seed-free cross-layer retrieval remains significantly weaker than seeded hybrid at 8k/16k budgets for backend evidence retention.
- **P2**: Backend-focused tasks show lower tight-budget retention than frontend-focused tasks, indicating backend context crowding under compact budgets.
- **P2**: Pure BM25 remains unsuitable alone for operation/contract retention in cross-layer tasks.
- **P3**: Additional benchmark instrumentation is needed for explicit p95 memory and explicit cold/warm Roslyn split timing in this harness.

See remediation details in `docs/iterations/f8-17-retrieval-remediation-backlog.md`.

## 9) Constraints and limitations honored

- Evaluation-only iteration; no retrieval optimization rollout.
- No production MCP contract changes.
- No embedding provider or vector database introduction.
- No external AI calls.
- No target application execution.
- No live Synprivx modification.
- No commits/pushes/deployments.

Known limitations in this iteration:

- No independent live-MCP replay benchmark was run for all strategy variants; strategy ablations were run through the deterministic local eval harness.
- p95/median timing split for cold frontend analysis vs cold Roslyn analysis was not broken out as separate counters in this output artifact.
- Peak memory was not recorded with a dedicated profiler in this pass.

## 10) Stop point

Evaluation artifacts are complete for architect review; optimization and production strategy changes are deferred.

## 11) Progress checkpoint update (F8.17b)

- Follow-up closure report created:
  - `docs/iterations/f8-17b-retrieval-decision-report.md`
  - `docs/iterations/f8-17b-retrieval-decision-report.json`
- Integrity reconciliation noted in closure report:
  - F8.17 manifest and narrative claim 12 tasks, while the machine output contains 11 executed tasks.
  - F8.17b uses observed machine evidence as source of truth for quantitative comparisons.
- Production status decision:
  - Cross-layer hybrid retrieval remains non-default pending seed-discovery and packing improvements.
