# F14-R9 — Compact MCP Interface & Progressive Evidence Disclosure

- **Date:** 2026-12-09
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`
- **Starting HEAD:** `ed76ff7` (verified `ed76ff79f8d909ce1e912b5ea0617e58368dfcd9`)
- **Verdict:** `F14_R9_COMPACT_MCP_COMPLETE`

## 1. Starting repository state

Verified expected HEAD. F14-R1–R8 preserved. SAP worktree untouched. Production MCP defaults unchanged.

## 2. R8 closure

Accepted `F14_R8_STORAGE_EVALUATION_COMPLETE` without restart.

- Optimize existing JSON / in-memory loading
- Compact JSON + selective/lazy loading accepted as architectural candidates
- SQLite production migration rejected at tested scales
- FTS5 ≠ BM25
- Zero unexplained storage divergences
- Selective cold load latency ≠ complete graph materialization latency
- R7 timing correction preserved (2024/2357; 531/731; 4/7; ratio ≈3.81×; representative ≈1.96×; pure storage speedup unavailable)

## 3–4. Overhead attribution

See `f14-r9-overhead-attribution.json`.

Tool inventory frozen at **19** production tools. Description+schema proxy overhead measured from `apps/mcp-server/src/server.ts` (zod source length proxy — not live JSON Schema export).

Model-facing vs transport-only: integrity receipts remain internal unless explicitly embedded. Code-aware `rawTokenCount` labeled separately from character metrics; **not** LLM tokenizer counts.

## 5. Implemented compact representations

Library-only (`packages/retrieval/src/compact-mcp.ts`):

- Optimized shared reference dictionaries + cost-aware pointers
- Deterministic text packets
- Progressive disclosure projections (DISCOVERY / TASK_CONTEXT / FULL_EVIDENCE)
- Reuse of existing compactifyHybridEnvelope + structural packing + session dedup

No new production MCP tools or schemas.

## 6–11. Ablation / progressive / R5 / R6 / savings

See JSON artifacts:

- `f14-r9-ablation-results.json`
- `f14-r9-progressive-disclosure-evaluation.json`
- `f14-r9-session-dedup-reconciliation.json`
- `f14-r9-serialization-evaluation.json`

Single-call frozen step0 characters: A=3391, B=2911, C=2579, D=2735.

Pointer rule retained negative finding when pointer ≥ source ({"substitute":false,"sourceChars":12,"pointerChars":64,"reason":"pointer more expensive than fragment — retain source"}).

## 12–15. Equivalence, performance, integrity, hypotheses

Hard gates and hypotheses are in `f14-r9-acceptance-matrix.json`.

## 16. Accepted / rejected

**Accepted:** C optimized refs (~24% single-call vs full); existing compact JSON; compact JSON sequence (~15% cumulative vs full); text packets as alternate form; progressive DISCOVERY for initial exploration

**Rejected:** H_combined as stronger-than-B multi-call win on this fixture; new production MCP tools/schemas; unsafe history-only suppression; equating code-aware tokens with LLM tokens

ADR: `docs/architecture/f14-r9-compact-context-representation-adr.md`

## 17. Commits

| Change | SHA |
| --- | --- |
| Compact MCP harness | `0354e7c` |
| Documentation / artifacts / ADR / R10 spec | `291a797` |

## 18. Remaining limitations

- No live Cursor/Claude Code ack channel proof
- Code-aware tokens ≠ model billing tokens
- Progressive cumulative size can exceed single TASK packet when all levels requested
- Tool-profile consolidation not activated; deferred to R10 live-agent study

## 19. F14-R10 recommendation

See `docs/specifications/f14-r10-competitive-benchmark-specification.md` and preparation artifacts under `docs/iterations/f14-r10-*` / `docs/evaluation/f14-r10-competitive-benchmark-protocol.md` (verdict `F14_R10_BENCHMARK_READY_FOR_PROVISIONING`; competitor install/inference blocked pending approval).

## Repro

```bash
pnpm exec vitest run packages/retrieval/src/compact-mcp.test.ts packages/retrieval/src/compact-mcp-eval.test.ts
pnpm typecheck
```
