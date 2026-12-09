# F14-R10 — Competitive Benchmark Campaign (Preparation Report)

- **Date:** 2026-12-09
- **Worktree:** `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- **Branch:** `feature/f14-retrieval-optimization`
- **Starting HEAD:** `8b7ce7a` (verified `8b7ce7a1668310b35a8117af64d0cf3068baf4d5`)
- **Verdict:** `F14_R10_BENCHMARK_READY_FOR_PROVISIONING`

## 1. Starting repository state

Clean feature branch at expected HEAD. F14-R1–R9 preserved. SAP worktree untouched.

## 2. R9 closure

Accepted `F14_R9_COMPACT_MCP_COMPLETE` without restart.

Preserved measurements: full 3391; compact 2911; optimized refs 2579; text 2735; compact+structural 2720; seven-call full 24641; compact 20931. Progressive disclosure can increase cumulative size. Combined session optimization limited. No actual LLM token savings established. Production MCP remains 19 tools.

## 3. Benchmark protocol

See `docs/evaluation/f14-r10-competitive-benchmark-protocol.md`.

Reuses `@fssync/eval` rather than a duplicate framework. Levels L0–L3 kept separate.

## 4. Pinned competitor versions

See `docs/iterations/f14-r10-reference-inventory.json` (Semble v0.9.0, CodeGraph v1.6.7, DevLens v1.0.3, FSSync public alpha v0.1.0-alpha.1). **Not installed.**

## 5. Repository and task selection

Authorized fixtures measured now: `valid-project`, `react-aspnet-preview`.

Public repos inventoried (Excalidraw, Dub, eShop, public alpha) — **clone pending approval**.

Task dataset: **50** independently graph-labeled queries (≥50 target) with tuning/held-out fixture split. Synprivx/Synprivy remain private/local-only; SAP deferred.

## 6. Evaluation fairness

Documented in protocol: identical pins, separate specialized capability matrix, unit-normalization rules required before cross-tool score merge.

## 7–8. FSSync baseline vs optimized candidate (L1 local)

```json
[
  {
    "armId": "C_dev_production_defaults",
    "label": "Current private development production-like defaults (full + adaptive-combined)",
    "fixtureId": "valid-project",
    "taskCount": 18,
    "coldIndexMs": 1532.8880559999998,
    "warmQueryP50Ms": 3.237,
    "warmQueryP95Ms": 30.642,
    "meanPrecisionAt5": 0.15555555555555556,
    "meanRecallAt5": 0.7777777777777778,
    "meanMrr": 0.7620611111111112,
    "meanSerializedChars": 4628.944444444444,
    "meanPayloadTokensO200k": 1720.5555555555557,
    "integrityViolations": 0,
    "peakRssBytes": 546279424
  },
  {
    "armId": "D_dev_candidate_compact_adaptive",
    "label": "Frozen F14 candidate (compact + adaptive-combined, embeddings off)",
    "fixtureId": "valid-project",
    "taskCount": 8,
    "coldIndexMs": 1505.0696989999997,
    "warmQueryP50Ms": 5.962,
    "warmQueryP95Ms": 7.073,
    "meanPrecisionAt5": 0.1,
    "meanRecallAt5": 0.5,
    "meanMrr": 0.4646375,
    "meanSerializedChars": 4345.875,
    "meanPayloadTokensO200k": 1472.625,
    "integrityViolations": 0,
    "peakRssBytes": 675254272
  },
  {
    "armId": "C_dev_production_defaults",
    "label": "Current private development production-like defaults (full + adaptive-combined)",
    "fixtureId": "react-aspnet-preview",
    "taskCount": 17,
    "coldIndexMs": 2080.2381829999995,
    "warmQueryP50Ms": 1.916,
    "warmQueryP95Ms": 2.64,
    "meanPrecisionAt5": 0.12941176470588234,
    "meanRecallAt5": 0.6470588235294118,
    "meanMrr": 0.6911764705882353,
    "meanSerializedChars": 2834.5882352941176,
    "meanPayloadTokensO200k": 1034.2941176470588,
    "integrityViolations": 0,
    "peakRssBytes": 788369408
  },
  {
    "armId": "D_dev_candidate_compact_adaptive",
    "label": "Frozen F14 candidate (compact + adaptive-combined, embeddings off)",
    "fixtureId": "react-aspnet-preview",
    "taskCount": 7,
    "coldIndexMs": 1861.2481209999987,
    "warmQueryP50Ms": 3.091,
    "warmQueryP95Ms": 3.579,
    "meanPrecisionAt5": 0.19999999999999998,
    "meanRecallAt5": 1,
    "meanMrr": 1,
    "meanSerializedChars": 2530.285714285714,
    "meanPayloadTokensO200k": 845.5714285714286,
    "integrityViolations": 0,
    "peakRssBytes": 863645696
  }
]
```

Hardware: Node v24.14.1, 12 CPUs, ~33 GiB (Intel(R) Core(TM) i7-9850H CPU @ 2.60GHz).

## 9. Experimental MCP availability

```json
{
  "productionToolCount": 19,
  "productionDefaultsUnchanged": true,
  "experimentalHybridCombinedMode": {
    "availableViaGetTaskContext": true,
    "modeArgument": "experimental-hybrid-combined",
    "note": "Opt-in MCP argument; not a new tool; already covered by F8.22/F8.23 harnesses"
  },
  "optimizedRefsRepresentation": {
    "availableViaProductionMcp": false,
    "availableViaLibraryHarness": true,
    "benchmarkOnlyAdapterDesigned": true,
    "benchmarkOnlyAdapterImplemented": false,
    "liveAgentArmStatus": "unavailable-until-benchmark-adapter-approved",
    "note": "R9 optimized refs are library/harness only. A separate benchmark-only MCP entrypoint may wrap get_task_context without modifying the 19-tool registry — not implemented in R10 prep."
  },
  "sessionDedup": {
    "availableViaProductionMcp": false,
    "liveAgentArmStatus": "unavailable"
  },
  "textPackets": {
    "availableViaProductionMcp": false,
    "liveAgentArmStatus": "unavailable"
  }
}
```

## 10. Competitor provisioning requirements

See `docs/iterations/f14-r10-provisioning-and-cost-plan.md`.

## 11. Live-agent cost estimate

```json
{
  "model": "pinned-provider-model-TBD",
  "assumptions": {
    "usdPerMInput": 3,
    "usdPerMOutput": 15,
    "pilotTasks": 5,
    "pilotArms": 4,
    "repeats": 3,
    "avgInputTokens": 25000,
    "avgOutputTokens": 2500,
    "note": "Estimates only — actual provider pricing and cache hits will differ. No inference executed in prep."
  },
  "pilot": {
    "runs": 60,
    "estimatedInputTokens": 1500000,
    "estimatedOutputTokens": 150000,
    "estimatedUsd": 6.75,
    "requestedApprovalCeilingUsd": 10.13
  },
  "mainCampaignRough": {
    "estimatedUsd": 27,
    "requestedApprovalCeilingUsd": 40.5,
    "note": "Authorize pilot first; expand only after pilot review"
  }
}
```

## 12. Limitations / unavailable measurements

- No competitor index/query timings
- No Arm B published-alpha install measurements
- No provider-billed token usage
- No L2/L3 outcomes
- Fixture auto-labels are seed-centric (incompleteLabelsNote on each task)
- CodeGraph pin uses annotated tag commit; re-verify at provision time

## 13. Remaining approval requirements

Single consolidated gate in the provisioning plan (install + AGPL + clones + inference spend + optional benchmark MCP adapter + optional L3 execution).

## Promotion candidates (not applied)

```json
{
  "bm25FreshnessCorrection": "PROMOTE_CANDIDATE",
  "contextReservation": "KEEP_EXPERIMENTAL",
  "adaptiveRanking": "KEEP_EXPERIMENTAL",
  "model2vec": "KEEP_EXPERIMENTAL",
  "structuralPacking": "KEEP_EXPERIMENTAL",
  "sessionDeduplication": "KEEP_EXPERIMENTAL",
  "incrementalRefreshPlanner": "KEEP_EXPERIMENTAL",
  "compactJsonPersistence": "PROMOTE_CANDIDATE",
  "lazyArtifactLoading": "PROMOTE_CANDIDATE",
  "optimizedReferences": "PROMOTE_CANDIDATE",
  "textRepresentation": "KEEP_EXPERIMENTAL"
}
```

## Commits

| Change | SHA |
| --- | --- |
| Prep harness | `4110893` |
| Documentation / artifacts / approval gate | `5ef0c89` |

## Repro (prep only)

```bash
pnpm exec vitest run packages/eval/src/f14-r10-competitive-prep.test.ts
pnpm typecheck
```
