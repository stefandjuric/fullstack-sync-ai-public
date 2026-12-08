# FullStack Sync AI — F8.6–F8.15 .NET Deep Intelligence Progress Checkpoint

- **Campaign ID:** `dotnet-intelligence-20261204`
- **Status:** `COMPLETED` (with documented PARTIAL items)
- **Started:** 2026-12-04 (UTC+1)
- **Finished:** 2026-12-04 (UTC+1)
- **Specification:** `docs/roadmap/dotnet-intelligence-campaign.md`
- **Final report:** `docs/iterations/dotnet-intelligence-campaign-report.md`
- **Evaluation:** `docs/iterations/dotnet-intelligence-evaluation.json`
- **Backlog:** `docs/iterations/dotnet-intelligence-remediation-backlog.md`

| Phase | Scope | Status | Gate |
| --- | --- | --- | --- |
| A — F8.6 | Roslyn analyzer architecture & TypeScript bridge | `COMPLETED` | pass |
| B — F8.7 | ASP.NET Core endpoint intelligence | `COMPLETED` | pass |
| C — F8.8 | C# DTO, validation & contract intelligence | `COMPLETED` | pass (OpenAPI field scoring backlog) |
| D — F8.9 | Services, DI & business-logic evidence | `COMPLETED` | pass |
| E — F8.10 | Authentication & authorization intelligence | `COMPLETED` | pass |
| F — F8.11 | EF Core & data intelligence | `COMPLETED` | pass |
| G — F8.12 | Unified React + .NET cross-layer graph | `COMPLETED` | pass |
| H — F8.13 | C# AST chunking & hybrid RAG integration | `PARTIAL` | chunks + ranking; budget matrix backlog |
| I — F8.14 | Documentation & existing test intelligence | `PARTIAL` | tests pass; docs drift backlog |
| J — F8.15 | Real-world React + .NET validation (Synprivx snapshot) | `COMPLETED` | pass (retrieval matrix PARTIAL) |
| K | MCP integration, regression & preview packaging | `COMPLETED` | pass (no publish) |
| L | Final quality gates & architect report | `COMPLETED` | pass |

## Final gates

- `dotnet test -c Release` (tools/csharp-analyzer): 4/4
- Vitest roslyn-bridge / frameworks / no-execute: pass
- `pnpm build` / `pnpm typecheck` / `pnpm lint`: pass
- Synprivx isolated snapshot manual workflow recall: **16/16**
- OpenAPI endpoint recall: **32/33**; precision **32/69** (extra host routes)

## F8.16 — Endpoint and DTO accuracy hardening

- **Status:** implemented, stopped for architect review (no commit)
- **Report:** `docs/iterations/f8-16-dotnet-contract-hardening.md`
- **Evaluation:** `docs/iterations/f8-16-dotnet-contract-evaluation.json`
- Endpoint extraction vs 69 source routes: **69/69**
- OpenAPI alignment: recall **33/33**, precision **33/69** (36 real routes absent from the export)
- DTO field relationships on matched operations: **495/495**, unresolved **109**, confirmed mismatches **0**
- Focused Roslyn tests 5/5. Focused Vitest, `pnpm typecheck`, `pnpm lint`, and `pnpm build` passed.
- Not run: full `pnpm test`, `tests/no-execute.test.ts`, static-subset head-to-head, retrieval budget matrix.

## Constraints honored

- No commits/pushes/npm publish
- No NestJS expansion
- No live Synprivx/Synprivy/DevBridge modifications
- No target app/DB/test execution
- Uncommitted prior work preserved

## F8.17 checkpoint (retrieval evaluation-first)

- **Status:** `COMPLETED (awaiting architect review)`
- **Report:** `docs/iterations/f8-17-cross-layer-retrieval-evaluation.md`
- **Evaluation JSON:** `docs/iterations/f8-17-cross-layer-retrieval-evaluation.json`
- **Benchmark manifest:** `docs/iterations/f8-17-cross-layer-benchmark-manifest.json`
- **Backlog:** `docs/iterations/f8-17-retrieval-remediation-backlog.md`

Focused verification gap closed:

- `pnpm vitest run tests/fixtures.test.ts` passed (3/3)
- `pnpm test:release` passed (49/49 files, 396/396 tests)
- `pnpm vitest run apps/mcp-server/src/framework-integration.test.ts` passed (1/1)

F8.17 used a separate cross-layer dataset over the frozen Synprivx snapshot and compared implemented compatible retrieval strategies at 8k/16k/32k/uncapped budgets without changing production MCP contracts. Executed task count in machine JSON is **11** (manifest narrative claimed 12).

## F8.18 checkpoint (retrieval integrity + seed discovery)

- **Status:** stopped for architect review (no commit)
- **Report:** `docs/iterations/f8-18-retrieval-integrity-and-seed-discovery.md`
- **Evaluation JSON:** `docs/iterations/f8-18-retrieval-evaluation.json`
- **Backlog:** `docs/iterations/f8-17-retrieval-remediation-backlog.md` (updated)

Phase A established that F8.17 BM25 zero-retention was an evaluator incompatibility (empty `rankedItems` scored as fragment recall). Corrected `layeredEvidence` metrics separate metadata from source-fragment retention; BM25 frontend@8k source fragments **2/7** with metadata **0/7**.

Phase B added explainable deterministic seed discovery (`packages/retrieval/src/seed-discovery.ts`) with legacy ablation. Phase C comparison is **mixed**: seed-free improves vs legacy at 16k chars (XL source 7/15 vs 5/15) but regresses at 8k chars; seeded hybrid remains strongest for API retention. Zero budget/integrity violations. No production MCP default change.

## F8.19 checkpoint (budget-aware seeds + API anchoring)

- **Status:** stopped for architect review (no commit)
- **Report:** `docs/iterations/f8-19-budget-aware-seed-selection.md`
- **Evaluation JSON:** `docs/iterations/f8-19-retrieval-evaluation.json`
- **Backlog:** `docs/iterations/f8-17-retrieval-remediation-backlog.md` (updated)

Ablation A–F on frozen 11 + 2 synthetic tasks. **Combined** meets no-XL-source-regression vs legacy at 8/16/32k (**5/15, 9/15, 12/15**) and lifts seed-free API to **4–7/9** (legacy 1/9; seeded 9/9). Matched-token XL also improves. Mild FE dips remain. Production MCP default **unchanged**. Embeddings not justified as next mandatory step.

## F8.20 checkpoint (adaptive context packing)

- **Status:** stopped for architect review (no commit)
- **Report:** `docs/iterations/f8-20-adaptive-context-packing.md`
- **Evaluation JSON:** `docs/iterations/f8-20-context-packing-evaluation.json`
- **Backlog:** `docs/iterations/f8-17-retrieval-remediation-backlog.md` (updated)

Packing-only ablation on frozen F8.19 combined candidate pools. **`adaptive-combined`** lifts XL source @8k **8/15 vs 5/15** with API held at **4/9**, and matched ~4k **11/15 · 7/9** vs rank-first **9/15 · 7/9**. Frontend-only source unchanged (discovery-limited). Production MCP default packing **unchanged** (`rank-first`). Embeddings still not the next mandatory step.

## F8.21 / F8.21b checkpoint (local semantic embedding experiment)

- **Status:** complete — stopped for architect review (no commit)
- **Decision:** **PARTIAL**
- **ADR:** `docs/architecture/semantic-embedding-retrieval-adr.md`
- **Report:** `docs/iterations/f8-21-semantic-retrieval-experiment.md`
- **Evaluation JSON:** `docs/iterations/f8-21-semantic-retrieval-evaluation.json`
- **Backlog:** `docs/iterations/f8-17-retrieval-remediation-backlog.md` (updated)

Pulled `nomic-embed-text` (Apache-2.0, 768-d). Prior “`--embeddings`” error was a chat-model probe artifact; stock Ollama embeds without a special flag. Arms B/C/E completed with real inference. FE @8k improves **4/7 vs D 2/7**, but XL source regresses (**5/15 vs 8/15** @8k) and query embed ~6 s median. Candidate R@20 does not beat BM25. **Do not** activate embeddings as production MCP default; keep F8.19+F8.20 as experimental reference.

## F8.22 checkpoint (production-ready hybrid MCP integration)

- **Status:** **accepted** at reported integration level (architect); production default unchanged
- **Report:** `docs/iterations/f8-22-production-mcp-integration.md`
- **Evaluation JSON:** `docs/iterations/f8-22-mcp-integration-evaluation.json`
- **F8.23 spec:** `docs/roadmap/f8-23-live-agent-benchmark.md`
- **Backlog:** `docs/iterations/f8-17-retrieval-remediation-backlog.md` (updated)

Opt-in MCP mode **`experimental-hybrid-combined`** exposes F8.19 combined discovery + F8.20 adaptive-combined packing over the existing hybrid path with embeddings forced off. Built-stdio smoke: 7/7 tools, 9/9 budget scenarios, warm cache ~9 ms after ~1.1 s cold, `content`/`structuredContent` duplication documented. Readiness: **READY_FOR_LIVE_BENCHMARK** (opt-in only).

## F8.23a checkpoint (live benchmark preparation + controlled pilot prep)

- **Status:** accepted — workspaces prepared under `.local/f8-23-runs/workspaces/`
- **Readiness:** `docs/iterations/f8-23a-live-benchmark-readiness.md`
- **Runbook:** `docs/benchmarks/f8-23-live-pilot-runbook.md`
- **Frozen spec (reused):** `docs/roadmap/f8-23-live-agent-benchmark.md`
- **Pilot task:** T2 cross-layer admin content create/publish analysis (arms A/B/C → **3** sessions)
- **Profile under test:** `experimental-hybrid-combined` (embeddings disabled); production defaults unchanged

## F8.23b checkpoint (autonomous live pilot execution)

- **Status:** **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE** — Arm A hit Cursor usage limit; Arms B/C not started; **0/3** completed
- **Report:** `docs/iterations/f8-23b-live-agent-pilot-report.md`
- **Evaluation JSON:** `docs/iterations/f8-23b-live-agent-pilot-evaluation.json`
- **Model pin attempted:** `grok-4.7-high` (Auto not used)
- **Recommendation:** **INCONCLUSIVE**
- **Blocker:** `ActionRequiredError: … You're out of usage. Switch to Auto…` (Auto rejected by policy)
- **Global MCP:** unchanged (`CURSOR_DATA_DIR` isolation only)
- **Artifacts preserved** under `.local/f8-23-runs/` for future resumption (not re-run during F9.1)

CLI capability verification passed (independent sessions, explicit model, MCP disable/enable, stream-json + hooks). Re-run requires restored non-Auto quota or architect-approved alternate fixed model.

## F8 closure / F9 handoff

- F8 retrieval implementation phase: **provisionally closed**
- Production MCP default unchanged; hybrid opt-in; embeddings disabled
- F9 Living Documentation campaign started — see `docs/roadmap/f9-living-documentation-progress.md`
