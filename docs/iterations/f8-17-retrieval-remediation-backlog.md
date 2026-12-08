# F8.17–F8.23a Retrieval Remediation Backlog

Prioritized issues from F8.17+, updated through F8.23a live-benchmark preparation.

## Resolved

1. **BM25 zero “required-fragment” anomaly (evaluator defect)** — F8.18
2. **11 vs 12 task discrepancy** — documented; no filler task.
3. **F8.18 seed-free 8k regression vs legacy (partial)** — F8.19 combined
4. **Seed-free API under-anchoring (partial)** — F8.19 combined
5. **API-anchor packing crowding source @8k (partial)** — F8.20 adaptive-combined
6. **F8.21 embedding experiment** — PARTIAL; embeddings not production-default
7. **F8.22 hybrid MCP profile exposure** — `experimental-hybrid-combined` opt-in on built MCP
   - F8.19+F8.20 behavior wired; embeddings forced off; production default unchanged
   - Built-stdio smoke READY_FOR_LIVE_BENCHMARK; **architect accepted** at reported level
8. **F8.23a live pilot preparation** — readiness + runbook written; workspaces prepared
9. **F8.23b live pilot execution** — **BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE**; artifacts preserved; do not re-run during F9.1
   - Unblock: restore quota or approve alternate fixed model; then re-run A→B→C
10. **F9 Living Documentation** — F9.1–F9.4 provisionally accepted; **F9.5 drift detection delivered** (architect review); F9.6+ deferred
    - F9.4: ambiguous association edges 11896→47; human features + explicit approval; stale/rejected associations preserved
    - F9.5: inventory partition integrity (207+1+907=1115); `detectDocumentationDrift` without auto-edit of approved requirements

## P1 — Remaining quality gaps

1. **Seed-free API still below explicit seeding**
   - **Evidence:** combined XL API 7/9 vs seeded 9/9 at 16k/32k (offline F8.20).
   - **Next:** tighter operation-neighborhood expansion after accepted API seeds.
   - **Gate:** do not flip production MCP default to combined until closer to seeded API retention **and** F8.23 live results.

2. **Frontend-only source retention**
   - Offline: packing alone flat; embeddings niche FE gains with XL regressions (rejected for default).
   - **Next:** deterministic FE seed/ranking; optional experimental embeddings remain research-only.

## P2

3. **MCP `content` + `structuredContent` duplication** — measured; retained for client compatibility (F8.22).
4. **Pure BM25 remains source-only** — baseline channel inside hybrid.
5. **Embedding CPU cost** — not used in MCP combined profile.

## P3

6. **Cold hybrid index build** — ~1 s on valid fixture; warm ~ms. Larger projects TBD in F8.23.

## Deferred

- Production MCP default flip to hybrid-combined (pending F8.23 live results + architect)
- Full F8.23 matrix (T1–T3 × A/B/C) until T2 pilot review
- Embedding production rollout
- ANN / vector database
- Unrelated graph redesign
