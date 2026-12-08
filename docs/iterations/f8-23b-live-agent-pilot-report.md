# F8.23b — Live Agent Pilot Report (T2 × A/B/C)

- **Date:** 2026-12-05
- **Status:** **BLOCKED** — stopped after Arm A launch failure; Arms B/C not started
- **Recommendation:** **INCONCLUSIVE**
- **Evaluation JSON:** `docs/iterations/f8-23b-live-agent-pilot-evaluation.json`
- **Artifacts:** `/home/devuser/Desktop/fullstack-sync-ai/.local/f8-23-runs/artifacts/`

## Capability verification (passed)

| Check | Result |
| --- | --- |
| Cursor Agent CLI | `agent` `2026.11.22-e9042b2` (`cursor agent` / `/home/devuser/.local/bin/agent`) |
| Independent sessions | Supported (`agent -p --workspace … --output-format stream-json`) |
| Explicit model selection | Supported (`--model`); **Auto forbidden** |
| Model pin | `grok-4.7-high` (available via `--list-models`; prior F6.6c pin) |
| Workspace MCP | Project `.cursor/mcp.json` per arm; isolation via per-arm `CURSOR_DATA_DIR` + `agent mcp disable/enable` |
| Global MCP file | **Unchanged** (SHA-256 `c2179c0723a28f6f18506c36a3c0c9de8c525d52407c924ddb82989f456ecc47` before/after) |
| Telemetry | Hooks → `artifacts/raw-telemetry/`; stream-json → `artifacts/transcripts/`; `summarize.py --format json` |
| Equivalent settings | Same model string, sandbox, trust, force for all planned arms |
| Rubric vs snapshot | Scorable: FE `ContentEditorPage` / `contentForm`; BE admin content handlers/tests; OpenAPI `POST /api/admin/content`, `…/publish`, `…/approve`, etc. |
| Workspaces | Pre-prepared A/B/C equivalent tree SHA match; relative `fssync.config.json` |

## Exact blocker

Arm A started successfully (session init + user prompt accepted) then failed immediately:

```text
ActionRequiredError: Increase limits for faster responses You're out of usage.
Switch to Auto, or ask your admin to increase your limit to continue.
```

- **Exit code:** 1  
- **Duration:** ~15 s  
- **Timed out:** no  
- **Conversation / session id:** `63f767fd-1990-4bf4-ae5e-535df3c89342`  
- **Model reported in stream:** `Grok 4.7 256K High`  
- **Paid sessions completed:** **0 / 3**  
- **Additional sessions launched:** none (B/C not started; Auto not used)

This is a **genuine execution blocker**: non-Auto paid quota is exhausted. Continuing B/C would burn failed paid attempts under the same limit. Nested-agent simulation in this chat is disallowed.

## Sessions table

| Arm | Status | Strategy verified? | Pass? | Uncached in | Cache read | Output | Total | Billed $ | MCP calls | Reads | Grep | Tools | Duration |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| A | **failed_usage_limit** | N/A (no completion) | N/A | unavailable | unavailable | unavailable | unavailable | unavailable | 0 observed | unavailable | unavailable | unavailable | 15 s |
| B | **not_started** | — | — | — | — | — | — | — | — | — | — | — | — |
| C | **not_started** | — | — | — | — | — | — | — | — | — | — | — | — |

## Comparisons

B vs A / C vs A / C vs B: **not available** (no completed arms).

## Correctness evaluation

Not performed — no final agent responses.

## Configuration restoration

- Global `~/.cursor/mcp.json` hash unchanged (isolation used `CURSOR_DATA_DIR` only).
- No live Synprivx/Synprivy modifications.
- No production MCP default changes.
- No application source modifications intended; Arm A did not complete tool use.

## Recommendation

**INCONCLUSIVE** — cannot prefer hybrid, compact, or selective usage without three completed scored sessions.

### Architect unblock options

1. Increase Cursor usage / rate limits for non-Auto models, then re-run A→B→C with the same pin `grok-4.7-high`.
2. Approve a different **fixed** (non-Auto) model that still has quota, then re-run all three arms with that single pin.
3. Do **not** use Auto; do **not** simulate arms in-chat.

Prepared workspaces remain ready under `.local/f8-23-runs/workspaces/`.
