# F15-R2 bounded verification debt closure

- **Date:** 2026-12-11
- **Parent verdict preserved:** `F15_R2_EXTERNAL_MCP_FOUNDATION_PARTIAL`
- **Publication eligibility:** `NOT_READY_FOR_PUBLICATION`
- **Does not upgrade F15-R2 to COMPLETE**

## Actions

1. **Provisioned authentic CAP profile** — ran `f14-8-authentic-eval` + `f15-1-multi-service-eval` after `f14-8-provision-corpus.mjs`: **11 passed / 0 failed / 0 pending**.
2. **False sapDocs associations (Zustand t23)** — root cause: weak needle `create` matched Capire excerpts. Production `selectTaskRelevantIntelligence` now drops weak description stop-tokens and requires sapDocs score ≥ 40. Eval harness needles updated. Re-measured `C_falseAssociations: 0`.
3. **Private absolute paths** — replaced developer-home absolute paths in `f15-r2-authentic-sap-mcp-gate.json`, `f15-r2-offline-docker-results.json`, and `f15-r2-pack-preview.sha256.txt` with `<repo-worktree>/...`. Added `tools/research/external-mcp/f15-r2-publication-hygiene.test.ts`.
4. **Containment docs** — unchanged honest claim: Docker offline containment verified; zero outbound attempts **not** observed; LIVE_OPT_IN rejected.

## Evidence

- `docs/iterations/f15-r2-context-evaluation-results.json` (updated totals)
- `docs/iterations/f15-r2-bounded-closure-results.json`
