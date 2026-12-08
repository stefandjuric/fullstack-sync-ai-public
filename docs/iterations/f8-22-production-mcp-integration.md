# F8.22 — Production-Ready Hybrid MCP Integration

- **Date:** 2026-12-05
- **Status:** stopped for architect review (no commit; production default unchanged)
- **Evaluation JSON:** `docs/iterations/f8-22-mcp-integration-evaluation.json`
- **Live benchmark prep:** `docs/roadmap/f8-23-live-agent-benchmark.md`
- **Repro:** `pnpm --filter @fssync/mcp-server build && node scripts/f8-22-mcp-integration-eval.mjs`

## Architect inputs preserved

- F8.21 **PARTIAL** — embeddings stay disabled; infrastructure retained for research
- Selected reference: **F8.19 combined** + **F8.20 adaptive-combined** + BM25/graph/RRF
- No new retrieval algorithms, models, or vector DB

## 1) Integration assessment

Minimum change: add opt-in `get_task_context` mode **`experimental-hybrid-combined`** on the existing MCP server, reusing `assembleVerifiedHybridContext` / cached hybrid BM25+chunk index. Seven stable tools unchanged. Production compact / v2 default unchanged. Legacy `experimental-hybrid` (rank-first) preserved.

## 2) Retrieval profiles

| Mode | Behavior | Default? |
| --- | --- | --- |
| `production` (omit / explicit) | Existing `@fssync/context` v2/compact | **Yes** |
| `experimental-hybrid` | Compact hybrid, packing `rank-first`, RRF 0.55/0.45 | No |
| **`experimental-hybrid-combined`** | Compact hybrid, `seedDiscoveryMode: combined`, packing `adaptive-combined`, RRF 1.0/1.0, **`embeddingWeight: 0`** | No (opt-in) |
| `experimental-adaptive-graph-first` | Existing adaptive graph-first | No |

Embeddings do not run for either hybrid profile (no candidates; weight forced 0). Works without Ollama.

### Invocation examples

```json
{
  "name": "get_task_context",
  "arguments": {
    "projectPath": "/abs/path/to/project",
    "mode": "experimental-hybrid-combined",
    "query": "load content by slug",
    "direction": "both",
    "characterBudget": 16000
  }
}
```

```json
{
  "name": "get_task_context",
  "arguments": {
    "projectPath": "/abs/path/to/project",
    "mode": "experimental-hybrid-combined",
    "symbols": [{ "name": "loadContent", "file": "web/src/api.ts" }],
    "direction": "dependencies",
    "characterBudget": 16000
  }
}
```

## 3) MCP response efficiency

Built-stdio measurement (`fixtures/valid-project`, combined @16k seeded):

| Field | Size |
| --- | ---: |
| `content[0].text` UTF-16 / UTF-8 | 1972 / 1972 |
| `structuredContent` UTF-16 / UTF-8 | 1972 / 1972 |
| Payloads equal | yes |

**Limitation (documented, not changed):** `runTool` duplicates the same envelope into text content and `structuredContent` for client compatibility. Removing either side would risk breaking existing MCP clients. Internal envelope budget accounting remains the authoritative character/UTF-8 budgets on `budget.*`.

## 4) Cache / performance (same MCP process)

| Stage | Latency |
| --- | ---: |
| Cold combined `get_task_context` | ~1138 ms |
| Warm identical repeat | ~9 ms (deterministic byte-identical) |
| Warm related request | ~8 ms |

No embedding inference. Hybrid index built once per fingerprint and reused; freshness revalidated on return. Smoke rows after first hybrid call are single-digit milliseconds.

## 5) Safety / compatibility

- No target execution; existing no-execute tests pass
- Redaction / fail-closed freshness unchanged
- React fixture smoke green; ASP.NET path unchanged (hybrid uses existing analyzers)
- Embeddings-disabled / Ollama-unavailable: combined profile succeeds

## 6) Built-stdio results

- All **7** stable tools exercised successfully
- Combined profile smoke @8k/16k/32k × FE seeded / XL query-only / BE operation seed: **9/9** `packing: adaptive-combined`, **0** budget/integrity errors
- Legacy `experimental-hybrid` still returns `rank-first`
- Production compact still works

## 7) F8.23

Spec frozen at `docs/roadmap/f8-23-live-agent-benchmark.md` (3 tasks × arms A/B/C). **Not executed** in F8.22.

## Changed files

- `apps/mcp-server/src/hybrid-context.ts` — combined profile defaults + assembly wiring
- `apps/mcp-server/src/session.ts` — profile argument
- `apps/mcp-server/src/server.ts` — mode enum / routing / docs
- `apps/mcp-server/src/hybrid-context.test.ts` — F8.22 stdio/in-memory tests
- `scripts/f8-22-mcp-integration-eval.mjs`
- `docs/iterations/f8-22-*.md/json`, `docs/roadmap/f8-23-live-agent-benchmark.md`
- `AGENTS.md`, backlog, progress checkpoint

## Tests run

- `pnpm --filter @fssync/mcp-server build` / typecheck
- `pnpm exec vitest run apps/mcp-server/src/hybrid-context.test.ts apps/mcp-server/src/server.test.ts tests/no-execute.test.ts`
- `node scripts/f8-22-mcp-integration-eval.mjs`
- lint/typecheck on touched packages (see session log)

## Readiness recommendation

**READY_FOR_LIVE_BENCHMARK** as an **opt-in** MCP profile. Do **not** flip the global production default until F8.23 live results and architect approval.

## Stop point

Stop for architect review. No commits, pushes, or production MCP default changes.
