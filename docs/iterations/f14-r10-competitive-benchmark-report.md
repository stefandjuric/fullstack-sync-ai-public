# F14-R10.2 — Competitive Deterministic Benchmark Report

## Verdict

**`F14_R10_DETERMINISTIC_BENCHMARK_COMPLETE`**

Preparation gate `F14_R10_BENCHMARK_READY_FOR_PROVISIONING` accepted. Competitor provisioning, public corpus preparation, L0/L1 deterministic evaluation (arms B–G), optimization ablations, and live-agent approval package completed. External paid inference and L3 target execution remain unauthorized.

## 1. Starting repository state

- Worktree: `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- Branch: `feature/f14-retrieval-optimization`
- Starting HEAD: `0902995a982ee7b3468a65d001972c05947322d9`
- SAP worktree untouched

## 2. Provisioned competitors

| Arm | Tool | SHA | Result |
| --- | --- | --- | --- |
| E | Semble 0.9.0 | `22a6c4c6ec1a35ada3ac9dac7682df26f302576c` | OK |
| F | CodeGraph 1.6.7 | `1dd70eb2f9987e2110f8962557f467f6107a94ae` | OK |
| G | DevLens 1.0.3 | `8164fb47db591e1f13b6bcbb812e2d39d6840dea` | OK (AGPL isolated) |
| B | FSSync alpha | `e24308c09aa8a8bc2fe45269f33b09094f59bcef` | OK |

## 3. Failed / unavailable

- Arm A: no deterministic scores (by design)
- DevLens × eShop C#: unsupported (language misdetect)
- No arm blocked for external transmission

## 4. Public repository revisions

See `f14-r10-provisioning-report.md` / `f14-r10-reference-inventory.json`.

Bounded corpora: Excalidraw `packages/excalidraw`, Dub `packages/` (non-ee), eShop full, FSSync alpha source.

## 5. Dataset

| Split source | Count |
| --- | --- |
| Fixture tasks (preserved) | 50 |
| Public independently labeled | 65 |
| **Total** | **115** |
| Tuning / held-out | 77 / 38 |

Held-out public labels frozen before final competitor comparison. Labels from independent source inspection — **not** FSSync retrieval.

## 6. Common-capability comparison (public, file-normalized)

Held-out mean metrics (definition-file relevance):

| Arm | P@5 | R@5 | MRR | Warm p50 |
| --- | --- | --- | --- | --- |
| E Semble | 0.165 | 0.826 | 0.685 | ~2343 ms |
| F CodeGraph | 0.139 | 0.696 | 0.632 | ~264 ms |
| G DevLens | 0.078 | 0.389 | 0.250 | ~952 ms |

**Leaderboard (held-out file MRR):** E > F > G

## 7. Specialized capability comparison

| Capability | FSSync | Competitors |
| --- | --- | --- |
| React/.NET cross-layer | Supported (fixture) | Unsupported / generic |
| OpenAPI contract tracing | Supported | Unsupported |
| Living docs / TI / SARIF | Supported specialized | Unsupported (CodeGraph partial affected-tests) |
| C# indexing | Partial Roslyn | CodeGraph strong; DevLens unsupported; Semble generic |

## 8. Retrieval accuracy leaderboard

1. **E Semble** — best held-out file recall/MRR (chunk retrieval)
2. **F CodeGraph** — strong exact-symbol L0; fastest warm queries
3. **G DevLens** — solid L0 on TS; weaker NL file-normalized recall; eShop N/A

FSSync B/C/D on fixture held-out: identical ranking metrics; D reduces payload size.

## 9. Indexing performance

| Tool / corpus | Index time | Peak RSS (approx) | Disk |
| --- | --- | --- | --- |
| CodeGraph excalidraw-pkg | 17.2 s | ~943 MiB | 44.8 MiB |
| CodeGraph dub-packages | 7.1 s | ~472 MiB | 9.0 MiB |
| CodeGraph eShop | 6.3 s | ~614 MiB | 13.5 MiB |
| DevLens excalidraw-pkg | 23.4 s | ~1019 MiB | isolated graphs |
| DevLens alpha | 20.2 s | ~1792 MiB | |
| Semble | lazy on first search | ~216 MiB first | HF ~71 MiB |
| FSSync fixture cold | ~1.1–1.6 s | process RSS | in-memory |

## 10. Query latency (warm)

- CodeGraph p50 ≈ **264 ms**
- DevLens p50 ≈ **952 ms**
- Semble p50 ≈ **2343 ms**
- FSSync library warm p50 ≈ **4–6 ms** (in-process)

## 11. Memory / storage

Install footprints ≈ 157–303 MiB per tool. CodeGraph indexes up to ~45 MiB. DevLens graphs ≈ 69 MiB. Semble model cache ≈ 71 MiB.

## 12. Alpha vs optimized FSSync

| Arm | MRR | Mean serialized chars | Tokens (o200k) |
| --- | --- | --- | --- |
| B alpha | 0.778 | 4110 | ~1531 |
| C current defaults | 0.778 | 4110 | ~1531 |
| D frozen candidate | 0.778 | **3360** | **~1132** |

## 13. Per-task improvements / regressions

- Compact representation: systematic char reduction
- Adaptive-combined alone: roughly neutral on single-seed labels
- Competitor per-task rows: `.local/competitive-benchmark/results/competitor-l1-raw.json` (26 failures recorded, not omitted)

## 14. Accepted / rejected optimizations

| Candidate | Decision |
| --- | --- |
| Compact representation | **ACCEPTED_CONTRIBUTOR** (Arm D) |
| Adaptive-combined packing | NEUTRAL_ON_THIS_SET (kept in Arm D freeze) |
| BM25 freshness | PROMOTE_CANDIDATE (prior) |
| Optimized refs | PROMOTE_CANDIDATE library/benchmark-adapter only |
| Reservation / adaptive ranking / Model2Vec / structural / session dedup | KEEP_EXPERIMENTAL |
| R7 incremental / SQLite / character→token savings | **Rejected** |

## 15. Integrity and fairness limitations

- File-normalized metrics favor early definition-file hits
- Single-file labels understate multi-hop quality
- Graph edge semantics not equated across tools
- Dub/DevLens AGPL constrain publication
- Competitor agent installers intentionally unused

## 16. Revised live-agent pilot budget

Pinned model: **`gpt-5-mini`** (pricing verified 2026-12-09).

Arms A–G × 5 tasks × 3 repeats = **105 runs**. Estimated ≈ **$0.64**; **hard ceiling $15**. See `f14-r10-live-agent-pilot-approval.md`.

## 17. Commit identities

- Prep gate HEAD: `0902995`
- R10.2 harness: `51287bd`
- R10.2 evidence docs: `e45bbe2` (tip before SHA-table fill: `e45bbe2dee606403aa4b579a8a918b280d8bc4cd`)
- Competitor / public repo SHAs: `f14-r10-reference-inventory.json`

```
e45bbe2 docs: record F14-R10.2 deterministic competitive benchmark results
51287bd feat(eval): add F14-R10.2 competitive run harness and benchmark adapter
```


## 18. Remaining approvals

1. L2 live-agent pilot
2. External corpus transmission if ever required
3. L3 target application execution
4. AGPL artifact publication

## Specification conflict resolution

Campaign authorization expands L0–L3 with hard stop before inference — **resolved by executing L0/L1 only**. Arm D remains compact + adaptive-combined + embeddings off. Production MCP stays **19 tools**.
