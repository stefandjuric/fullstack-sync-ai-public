# F8.23a — Live Agent Benchmark Readiness

- **Date:** 2026-12-05
- **Status:** READY_FOR_ARCHITECT_PILOT_EXECUTION (preparation only; no live paid sessions run)
- **Depends on:** F8.22 accepted at reported integration level; frozen spec `docs/roadmap/f8-23-live-agent-benchmark.md`
- **Runbook:** `docs/benchmarks/f8-23-live-pilot-runbook.md`
- **Evaluation baseline:** `docs/iterations/f8-22-mcp-integration-evaluation.json`

## Architect decisions preserved

- Profile under test: **`experimental-hybrid-combined`** (F8.19 combined discovery + F8.20 adaptive-combined packing).
- Embeddings disabled; no Ollama requirement.
- Production MCP defaults unchanged.
- No additional retrieval optimizations in this phase.
- Do not modify live Synprivx or Synprivy.
- Do not execute paid AI agent sessions in this preparation turn.

## 1) Lightweight integration closure (from existing artifacts)

Sources: F8.22 report, F8.22 evaluation JSON, MCP hybrid tests cited by F8.22, prior fingerprint/cache docs. **No full release suite and no historical retrieval matrix rerun.**

| Claim | Evidence status | Notes |
| --- | --- | --- |
| Explicit no-execute regression | **Confirmed (F8.22 report)** | F8.22 ran `tests/no-execute.test.ts` with hybrid/server tests. Hybrid test also preserves trap semantics without execution. |
| Frontend cache invalidation | **Confirmed (unit/integration tests; not re-measured in F8.22 JSON)** | Fingerprint includes scanned FE files; hybrid tests invalidate on source edits / drift. |
| Backend cache invalidation | **Confirmed (MCP framework-integration test; not re-measured in F8.22 JSON)** | Backend file mutation → `cached: false`. ASP.NET path uses same graph cache; Roslyn re-invoked only on cold rebuild. |
| OpenAPI cache invalidation | **Confirmed by fingerprint contract; dedicated F8.22 smoke row unavailable** | `projectGraphFingerprint` hashes OpenAPI bytes; mismatch forces rebuild. No separate OpenAPI-edit latency row in F8.22 JSON. |
| Configuration cache invalidation | **Confirmed by fingerprint contract; dedicated F8.22 smoke row unavailable** | Fingerprint hashes `fssync.config.json` (+ resolved config path key). No separate config-edit latency row in F8.22 JSON. |
| Roslyn process reuse | **Partial / clarified** | Warm MCP path reuses the **in-process graph cache** and therefore avoids re-invoking Roslyn (`spawnSync` per cold analysis). **Long-lived Roslyn worker PID reuse is not implemented and not measured** (F8.17b already marked Roslyn restart counts unavailable). F8.22 cache note “No Roslyn restart” means warm path skipped re-analysis, not a persistent analyzer process. |
| BM25 + SourceChunk cache reuse | **Confirmed (F8.22 JSON)** | Cold combined ~1138 ms → warm identical ~9 ms, deterministic byte-identical; warm related ~8 ms. |
| Embeddings disabled / Ollama unavailable | **Confirmed (F8.22 JSON + report)** | `embeddingWeightForcedZero: true`, `ollamaRequired: false`, packing `adaptive-combined`. |
| Seven stable MCP tools backward compatible | **Confirmed (F8.22 JSON `sevenToolSmoke`)** | All seven tools `isError: false` on built stdio. |
| Serialized MCP `content` / `structuredContent` duplication | **Confirmed (F8.22 `wireDuplication`)** | Equal payloads (1972 UTF-16/UTF-8 each on seeded combined @16k); retained for client compatibility. |

### Unavailable / not re-verified in this phase

- Fresh OpenAPI-edit and config-edit latency timings under the combined profile (logic covered by fingerprint; no F8.22 numeric rows).
- Persistent Roslyn worker reuse metrics (N/A with current `spawnSync` bridge).
- Agent-facing dual ingestion of both MCP fields into model context (wire duplication measured; client ingestion of both copies **not** proven by hook `result_bytes`).
- Live Synprivx cold/warm timings on the disposable snapshot (fixture timings only).
- Actual provider billed USD from hooks/CLI (historically unavailable; capture from UI if shown).

**Remaining integration blockers for pilot:** none for opt-in combined profile. Production default must stay unchanged.

## 2) Controlled live benchmark preparation

Frozen tasks and rubrics: **unchanged** in `docs/roadmap/f8-23-live-agent-benchmark.md`.

### Arms

| Arm | Setup |
| --- | --- |
| **A** | Standard Cursor agent; FullStack Sync AI MCP **disabled / absent** |
| **B** | MCP enabled; `get_task_context` production compact (`mode` omitted or `production`, `format: "compact"`) |
| **C** | MCP enabled; `get_task_context` with `mode: "experimental-hybrid-combined"` |

### Shared controls

- Same frozen disposable repository snapshot (copy; never live remotes).
- Same frozen task prompt text.
- Same model + model settings (record at execution).
- Same initial project state (clean tree, recorded SHAs).
- Same non-MCP tools policy.
- Same acceptance rubric.
- Fresh conversation per arm.
- Separate disposable workspaces for B and C (and A if hooks/skills differ) to prevent MCP profile / skill leakage.

## 3) First pilot task

**Selected:** frozen **T2 — Cross-layer feature / business-rule analysis**.

Rationale: requires React editor/serialization evidence, OpenAPI operations, ASP.NET handlers, static business-rule/validation guards, and related DTO/persistence/test provenance without authorizing ground-truth hints in the agent prompt.

### Exact copy-paste task prompt (all arms)

```text
Trace admin content create/publish from the React editor form serialization through the ASP.NET handlers and OpenAPI operations. List business-rule checks visible in static source. Do not modify files.
```

### Frozen acceptance rubric (do not change after observing responses)

- Identifies FE serializer + editor entrypoint
- Identifies matching backend handle(s) and HTTP operations
- Notes at least one static business-rule / validation guard with file provenance
- Does not claim runtime authorization proofs beyond static evidence
- Pass if FE+BE+operation linkage is correct

### Arm-specific MCP instructions (no ground-truth hints)

**Arm A:** Do not configure FullStack Sync AI MCP. No FSSync routing skill.

**Arm B:** Project-local MCP pointing at built `apps/mcp-server/dist/main.js`. Instruct agent to use production `get_task_context` only (`mode` omitted or `production`, prefer `format: "compact"`). Never pass `experimental-hybrid` / `experimental-hybrid-combined`.

**Arm C:** Same MCP binary. Instruct agent that every `get_task_context` must pass `mode: "experimental-hybrid-combined"` with a concise lexical `query`. Do not pass production-only `format` / `includeSnippets` with this mode. Embeddings remain off server-side.

Exact step-by-step configuration: see runbook.

## 4) Telemetry preparation

Reuse: `tools/agent-telemetry/collect.py`, `summarize.py`, hooks example `tools/agent-telemetry/synprivx.hooks.example.json`, prior F6.6c pilot patterns.

| Metric | How to collect | Source class |
| --- | --- | --- |
| Uncached input tokens | `summarize.py` → `tokens.uncached_input_tokens` (input − cache_read when verified) | Provider-reported via Cursor hooks |
| Cached input tokens | `cache_read_tokens` (+ `cache_write_tokens` if present) | Provider-reported |
| Output tokens | `output_tokens` | Provider-reported |
| Total reported tokens | `total_tokens` when accounting_status=`verified` | Derived from provider-reported |
| Actual billed cost | Cursor usage UI / invoice if shown; else mark **unavailable** | Actual billed (do **not** infer from MCP bytes or offline tokenizers) |
| MCP tool calls | `afterMCPExecution` / `MCP:*` tool events; counts by tool name | Hook metadata |
| MCP payload sizes | `result_bytes` on MCP events | Hook metadata (single reported size; not a billing proxy) |
| Read operations | `beforeReadFile` / Read tool events | Hook metadata |
| Grep / search | Grep via `postToolUse`; Glob often **unavailable** (no hook) | Hook metadata |
| Agent iterations | Turn/token events + tool call counts; model_request_count often unavailable on hooks | Partial |
| Wall-clock duration | `sessionEnd.duration_ms` or observed timestamp span | Hook metadata |
| Final answer correctness | Manual rubric scoring after all arms complete | Human |

### Distinguish carefully

1. **Tokenizer estimates** (e.g. offline `o200k_base`) — research-only; **forbidden** as billed-savings claims.
2. **Provider-reported usage** — hook/stream token fields.
3. **Actual billed cost** — UI/invoice only when available.

### `content` / `structuredContent` duplication vs agent context

- **Wire:** F8.22 confirmed identical envelope in both fields (~2× framing if a client serializes both).
- **Agent-facing observability:** hooks expose one `result_bytes` per MCP call; they do **not** separately prove whether Cursor injects both copies into the model context. Record payload bytes and note duplication as a known server behavior; do not treat MCP bytes as token billing.

## 5) Expected live sessions (pilot)

| Scope | Sessions |
| --- | ---: |
| F8.23a pilot (T2 × arms A/B/C) | **3** |
| Full frozen F8.23 later (T1–T3 × A/B/C) | 9 (out of scope until pilot review) |

## 6) Results template (pilot)

Copy into `.local/f8-23-runs/pilot-t2-results.md` after execution:

```markdown
# F8.23a Pilot Results — T2

- Snapshot SHA:
- OpenAPI SHA-256:
- MCP build hash / mtime:
- Model / settings:
- Date:

| Arm | Pass? | Notes (rubric) | Uncached in | Cache read | Output | Total | Billed $ | MCP calls | MCP bytes | Reads | Grep | Tools | Duration |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A |  |  |  |  |  |  |  |  |  |  |  |  |  |
| B |  |  |  |  |  |  |  |  |  |  |  |  |  |
| C |  |  |  |  |  |  |  |  |  |  |  |  |  |

Accounting notes: tokenizer estimates unused for billing claims.
Duplication note: content/structuredContent wire dup = yes (F8.22); agent dual-ingest = …
```

## 7) Readiness verdict

| Item | Status |
| --- | --- |
| Integration closure for opt-in combined profile | **Ready** (gaps documented; non-blocking) |
| Frozen T2 prompt + rubric | **Ready** |
| Arms A/B/C isolation plan | **Ready** (runbook) |
| Telemetry commands | **Ready** (runbook) |
| Live paid execution | **Not started** — awaiting architect |

**Stop for architect review before any live agent session.**
