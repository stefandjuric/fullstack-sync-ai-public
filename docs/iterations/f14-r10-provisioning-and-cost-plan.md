# F14-R10 — Consolidated Provisioning & Cost Approval Gate

- **Date:** 2026-12-09
- **Verdict pending approval:** `F14_R10_BENCHMARK_READY_FOR_PROVISIONING`

## Already completed (no further approval needed)

- Repository state verification
- `@fssync/eval` infrastructure audit + reuse
- Historical F8/F14 result recovery (citations in report)
- Public-fixture task dataset (≥50 labeled queries)
- Local deterministic FSSync baseline (C) vs frozen candidate (D)
- Capability matrix, protocol, agent plan
- Competitor **metadata** pins (no clone/install)

## Explicitly NOT done (require approval)

1. Clone public benchmark repositories (Excalidraw, Dub, eShop, …)
2. Install Semble / CodeGraph / DevLens into `.local/competitive-benchmark/`
3. Download competitor embedding/model artifacts
4. Execute competitor indexers or MCP servers
5. Install published `fullstack-sync-ai@0.1.0-alpha.1` for Arm B
6. Any external/paid model inference (L2/L3)
7. Target application builds/tests for L3
8. Implement/activate a benchmark-only MCP adapter for R9 optimized refs

## Pinned versions (must not float)

See `docs/iterations/f14-r10-reference-inventory.json`.

| Tool | Pin |
| --- | --- |
| Semble | tag `v0.9.0` @ `22a6c4c6ec1a35ada3ac9dac7682df26f302576c` (MIT, Python) |
| CodeGraph | tag `v1.6.7` @ `1dd70eb2f9987e2110f8962557f467f6107a94ae` (MIT, TS) |
| DevLens | tag `v1.0.3` @ `8164fb47db591e1f13b6bcbb812e2d39d6840dea` (**AGPL-3.0**) |
| FSSync public alpha | `v0.1.0-alpha.1` @ `e24308c09aa8a8bc2fe45269f33b09094f59bcef` |

## Install destinations (after approval)

```text
.local/competitive-benchmark/
  semble/
  codegraph/
  devlens/
  fssync-alpha/
  repos/
```

Gitignored via `.local/`. No global installs. No unreviewed remote install scripts.

## Live-agent budget estimate (pilot)

Model pin: **TBD by owner** (must be identical across arms).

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

## Experimental MCP note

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
    "benchmarkOnlyAdapterImplemented": true,
    "liveAgentArmStatus": "available-via-benchmark-adapter-only-not-product-default",
    "note": "R9 optimized refs are library/harness only. F14-R10.2 adds packages/eval/src/f14-r10-benchmark-mcp-adapter.ts documenting access channels without modifying the 19-tool registry."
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

## Approval checklist (single gate)

Please approve or reject as a package:

- [ ] Competitor clone/install at pinned SHAs under `.local/competitive-benchmark/`
- [ ] AGPL review acknowledgment for DevLens
- [ ] Public benchmark repo clones at pinned SHAs
- [ ] Arm B alpha package install in isolation
- [ ] Pilot L2 inference: model ________, max spend USD ________, runs ________
- [ ] Optional: authorize benchmark-only MCP adapter implementation (still no production registry change)
- [ ] Optional: L3 target build/test execution in disposable worktrees

**Until this gate is approved, no competitor execution and no external inference will be performed.**
