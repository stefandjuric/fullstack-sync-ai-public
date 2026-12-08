# F8.17b Retrieval Decision Report

## Decision
Hybrid retrieval is **not yet production-ready as the default** for cross-layer implementation tasks. Keep production `get_task_context` on current production mode while prioritizing seed discovery and hybrid packing improvements.

## Integrity and scope closure
- Reused existing artifacts only (no full matrix rerun).
- Dataset observed: `synprivx-f8-17-cross-layer-v1` with **11** executed tasks.
- Composition mismatch detected: manifest/evaluation markdown claim 12 tasks (3 FE / 3 BE / 6 XL), but JSON evidence has 11 tasks (3 FE / 3 BE / 5 XL).
- Frozen snapshot and contract verification passed: commit `2e4516c153ba0db90d12053589e4719d07e0e156`, OpenAPI sha256 `e6bc6b95f14134e8f46f0bf297f9d6b322cf081d8f0d2f6ec8d21258dc4db810`, operations `33`.
- Ground truth was frozen in the evaluation script prior to benchmark execution (`validateEvalDataset(...)` in `scripts/f8-17-cross-layer-eval.mjs`).
- No hidden hints for seed-free runs found; seed-free remains explicitly query-driven and is measurably weaker at tight budgets.

## Frontend-Only task comparison
Columns: required-fragment recall | FE retention | BE retention | API retention | o200k tokens | median latency ms

### Budget 8000
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 12/13 | 6/7 | 0/0 | 6/6 | 8398 | 13.236 |
| `compact-snippets` | 12/13 | 6/7 | 0/0 | 6/6 | 7834 | 20.137 |
| `bm25-lexical` | 0/13 | 0/7 | 0/0 | 0/6 | 6873 | 61.671 |
| `experimental-graph-chunks` | 6/13 | 6/7 | 0/0 | 0/6 | 8470 | 22.367 |
| `hybrid-seeded` | 7/13 | 3/7 | 0/0 | 4/6 | 8019 | 29.537 |
| `hybrid-seed-free` | 8/13 | 4/7 | 0/0 | 4/6 | 8048 | 38.117 |

### Budget 16000
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 13/13 | 7/7 | 0/0 | 6/6 | 14311 | 7.766 |
| `compact-snippets` | 12/13 | 6/7 | 0/0 | 6/6 | 15125 | 26.894 |
| `bm25-lexical` | 0/13 | 0/7 | 0/0 | 0/6 | 13666 | 44.573 |
| `experimental-graph-chunks` | 13/13 | 7/7 | 0/0 | 6/6 | 16198 | 24.251 |
| `hybrid-seeded` | 11/13 | 5/7 | 0/0 | 6/6 | 16282 | 40.145 |
| `hybrid-seed-free` | 9/13 | 5/7 | 0/0 | 4/6 | 16178 | 44.113 |

### Budget 32000
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 13/13 | 7/7 | 0/0 | 6/6 | 14664 | 6.092 |
| `compact-snippets` | 13/13 | 7/7 | 0/0 | 6/6 | 29859 | 32.147 |
| `bm25-lexical` | 0/13 | 0/7 | 0/0 | 0/6 | 27275 | 50.023 |
| `experimental-graph-chunks` | 13/13 | 7/7 | 0/0 | 6/6 | 31626 | 28.242 |
| `hybrid-seeded` | 12/13 | 6/7 | 0/0 | 6/6 | 31983 | 70.317 |
| `hybrid-seed-free` | 9/13 | 5/7 | 0/0 | 4/6 | 30696 | 62.598 |

### Budget 262144
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 13/13 | 7/7 | 0/0 | 6/6 | 14664 | 6.37 |
| `compact-snippets` | 13/13 | 7/7 | 0/0 | 6/6 | 48773 | 13.915 |
| `bm25-lexical` | 0/13 | 0/7 | 0/0 | 0/6 | 219854 | 2145.092 |
| `experimental-graph-chunks` | 13/13 | 7/7 | 0/0 | 6/6 | 95910 | 156.758 |
| `hybrid-seeded` | 13/13 | 7/7 | 0/0 | 6/6 | 110147 | 47.511 |
| `hybrid-seed-free` | 12/13 | 6/7 | 0/0 | 6/6 | 109131 | 54.532 |
## Backend-Only task comparison
Columns: required-fragment recall | FE retention | BE retention | API retention | o200k tokens | median latency ms

### Budget 8000
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 7/13 | 0/0 | 4/7 | 3/6 | 2697 | 3.02 |
| `compact-snippets` | 7/13 | 0/0 | 4/7 | 3/6 | 4540 | 4.308 |
| `bm25-lexical` | 0/13 | 0/0 | 0/7 | 0/6 | 6482 | 18.044 |
| `experimental-graph-chunks` | 7/13 | 0/0 | 4/7 | 3/6 | 6368 | 5.077 |
| `hybrid-seeded` | 6/13 | 0/0 | 6/7 | 0/6 | 7200 | 25.586 |
| `hybrid-seed-free` | 2/13 | 0/0 | 2/7 | 0/6 | 7592 | 20.671 |

### Budget 16000
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 7/13 | 0/0 | 4/7 | 3/6 | 2697 | 3.027 |
| `compact-snippets` | 7/13 | 0/0 | 4/7 | 3/6 | 4540 | 5.294 |
| `bm25-lexical` | 0/13 | 0/0 | 0/7 | 0/6 | 13122 | 19.772 |
| `experimental-graph-chunks` | 7/13 | 0/0 | 4/7 | 3/6 | 7828 | 5.061 |
| `hybrid-seeded` | 7/13 | 0/0 | 6/7 | 1/6 | 14507 | 44.411 |
| `hybrid-seed-free` | 2/13 | 0/0 | 2/7 | 0/6 | 14933 | 29.245 |

### Budget 32000
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 7/13 | 0/0 | 4/7 | 3/6 | 2697 | 3.031 |
| `compact-snippets` | 7/13 | 0/0 | 4/7 | 3/6 | 4540 | 4.091 |
| `bm25-lexical` | 0/13 | 0/0 | 0/7 | 0/6 | 25722 | 42.018 |
| `experimental-graph-chunks` | 7/13 | 0/0 | 4/7 | 3/6 | 7828 | 4.919 |
| `hybrid-seeded` | 6/13 | 0/0 | 6/7 | 0/6 | 28797 | 55.912 |
| `hybrid-seed-free` | 4/13 | 0/0 | 4/7 | 0/6 | 29303 | 62.717 |

### Budget 262144
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 7/13 | 0/0 | 4/7 | 3/6 | 2697 | 3.153 |
| `compact-snippets` | 7/13 | 0/0 | 4/7 | 3/6 | 4540 | 3.81 |
| `bm25-lexical` | 0/13 | 0/0 | 0/7 | 0/6 | 212954 | 484.103 |
| `experimental-graph-chunks` | 7/13 | 0/0 | 4/7 | 3/6 | 7828 | 5.495 |
| `hybrid-seeded` | 10/13 | 0/0 | 7/7 | 3/6 | 97215 | 43.505 |
| `hybrid-seed-free` | 10/13 | 0/0 | 7/7 | 3/6 | 97432 | 43.532 |
## Cross-Layer task comparison
Columns: required-fragment recall | FE retention | BE retention | API retention | o200k tokens | median latency ms

### Budget 8000
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 15/25 | 4/7 | 2/9 | 9/9 | 9586 | 10.188 |
| `compact-snippets` | 15/25 | 4/7 | 2/9 | 9/9 | 9819 | 15.34 |
| `bm25-lexical` | 0/25 | 0/7 | 0/9 | 0/9 | 10784 | 22.564 |
| `experimental-graph-chunks` | 15/25 | 4/7 | 2/9 | 7/9 | 10577 | 10.181 |
| `hybrid-seeded` | 15/25 | 3/7 | 3/9 | 9/9 | 12689 | 27.536 |
| `hybrid-seed-free` | 4/25 | 0/7 | 3/9 | 1/9 | 12182 | 24.661 |

### Budget 16000
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 16/25 | 5/7 | 2/9 | 9/9 | 15106 | 4.078 |
| `compact-snippets` | 15/25 | 4/7 | 2/9 | 9/9 | 16782 | 18.866 |
| `bm25-lexical` | 0/25 | 0/7 | 0/9 | 0/9 | 21331 | 38.071 |
| `experimental-graph-chunks` | 16/25 | 5/7 | 2/9 | 9/9 | 18576 | 11.055 |
| `hybrid-seeded` | 18/25 | 3/7 | 6/9 | 9/9 | 24862 | 35.278 |
| `hybrid-seed-free` | 7/25 | 3/7 | 3/9 | 1/9 | 24342 | 30.439 |

### Budget 32000
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 16/25 | 5/7 | 2/9 | 9/9 | 17009 | 4.204 |
| `compact-snippets` | 16/25 | 5/7 | 2/9 | 9/9 | 30830 | 24.131 |
| `bm25-lexical` | 0/25 | 0/7 | 0/9 | 0/9 | 42803 | 64.011 |
| `experimental-graph-chunks` | 16/25 | 5/7 | 2/9 | 9/9 | 33563 | 20.106 |
| `hybrid-seeded` | 19/25 | 3/7 | 7/9 | 9/9 | 47645 | 56.326 |
| `hybrid-seed-free` | 12/25 | 4/7 | 7/9 | 1/9 | 47673 | 65.538 |

### Budget 262144
| Strategy | Metrics |
|---|---|
| `compact-metadata` | 16/25 | 5/7 | 2/9 | 9/9 | 17009 | 4.244 |
| `compact-snippets` | 16/25 | 5/7 | 2/9 | 9/9 | 52346 | 10.536 |
| `bm25-lexical` | 0/25 | 0/7 | 0/9 | 0/9 | 355846 | 1132.498 |
| `experimental-graph-chunks` | 16/25 | 5/7 | 2/9 | 9/9 | 77406 | 23.266 |
| `hybrid-seeded` | 23/25 | 5/7 | 9/9 | 9/9 | 204152 | 54.05 |
| `hybrid-seed-free` | 17/25 | 4/7 | 9/9 | 4/9 | 202475 | 46.995 |

## Matched-token comparison (cross-layer, strongest strategies)
| Budget | Strategy | Retained relevant | o200k tokens | Retained / 1k tokens | Recall |
|---|---|---:|---:|---:|---:|
| 8000 | `compact-metadata` | 15/25 | 9586 | 1.565 | 0.600 |
| 8000 | `hybrid-seed-free` | 4/25 | 12182 | 0.328 | 0.160 |
| 8000 | `hybrid-seeded` | 15/25 | 12689 | 1.182 | 0.600 |
| 16000 | `compact-metadata` | 16/25 | 15106 | 1.059 | 0.640 |
| 16000 | `hybrid-seed-free` | 7/25 | 24342 | 0.288 | 0.280 |
| 16000 | `hybrid-seeded` | 18/25 | 24862 | 0.724 | 0.720 |
| 32000 | `compact-metadata` | 16/25 | 17009 | 0.941 | 0.640 |
| 32000 | `hybrid-seeded` | 19/25 | 47645 | 0.399 | 0.760 |
| 32000 | `hybrid-seed-free` | 12/25 | 47673 | 0.252 | 0.480 |
| 262144 | `compact-metadata` | 16/25 | 17009 | 0.941 | 0.640 |
| 262144 | `hybrid-seed-free` | 17/25 | 202475 | 0.084 | 0.680 |
| 262144 | `hybrid-seeded` | 23/25 | 204152 | 0.113 | 0.920 |

## MCP production accessibility (built stdio + live tool checks)
- Built stdio suite `apps/mcp-server/src/framework-integration.test.ts` passed and verifies 7 stable tools unchanged.
- Default retrieval mode is `production` for `get_task_context`; experimental modes are opt-in only.
- Hybrid seeded is accessible (experimental mode with explicit seeds).
- Hybrid seed-free is accessible (experimental mode with query-only request; `retrieval.seeded=false`).
- C# evidence appears in returned context envelopes (`apps/api/...` and `csharp-*` chunks present).
- Graph cache reuse verified (`cached=false` then `cached=true` on repeated `get_dependency_graph`).

## Representative MCP response sizes (cross-layer request, 16k budget)
| Mode | UTF-16 chars | UTF-8 bytes | o200k tokens | cl100k tokens |
|---|---:|---:|---:|---:|
| Production compact+snippets | 14707 | 14707 | 4487 | 4421 |
| Experimental hybrid seeded | 16003 | 16003 | 5002 | 4883 |
| Experimental hybrid seed-free | 16029 | 16029 | 4846 | 4761 |

## Focused performance verification
- Cold graph build+analysis duration observed from MCP metadata: **16,643 ms**.
- Warm graph reuse observed: repeated graph calls return `cached=true`.
- Warm production context assembly observed: **71 ms** (cached graph).
- Repeated production context requests are deterministic aside from timing metadata (payloads equal after removing `timing`).
- Roslyn-only cold timing, Roslyn restart count, and reliable peak memory are not currently emitted by MCP/eval artifacts (marked unavailable).

## Safety and integrity checks
- Executed `pnpm vitest run tests/no-execute.test.ts`: **6/6 passed**.
- Graph references remain valid in sampled MCP responses (no integrity violations reported).
- Context budgets respected in sampled responses (all under declared limits).
- No benchmark-specific ranking logic detected in production `get_task_context` path; strategy wiring remains explicit by mode.

## Priority ranking recommendation
1. **B — Seed discovery improvement** (benefit: Highest quality gain at tight budgets; closes seeded vs seed-free cross-layer gap. complexity: medium; evidence: cross-layer recall at 16k: hybrid-seeded 18/25 vs hybrid-seed-free 7/25)
2. **A — Hybrid context packing optimization** (benefit: Improve retained evidence per token without sacrificing cross-layer recall. complexity: medium; evidence: at 16k cross-layer, compact-metadata yields 1.059 retained units/1k tokens vs hybrid-seeded 0.724 despite lower recall)
3. **D — Roslyn and retrieval caching** (benefit: Large latency reduction for repeated MCP workflows. complexity: medium; evidence: cold graph analysis 16643 ms; warm graph requests return cached=true; warm production assembly 71 ms)
4. **F — Production MCP hybrid integration** (benefit: Enable higher cross-layer recall path after quality/packing readiness gates. complexity: medium-high; evidence: hybrid-seeded uncapped cross-layer 23/25 recall, but token efficiency and seed-free robustness not ready)
5. **C — Cross-layer graph remediation** (benefit: Incremental retention uplift in backend-heavy cross-layer paths. complexity: high; evidence: cross-layer backend retention at 16k for best strategy 6/9; backend-only API retention remains 3/6 at uncapped for non-hybrid baselines)
6. **E — Embedding retrieval** (benefit: Unproven in this repository; defer until deterministic gaps are closed. complexity: high; evidence: no embedding strategy evaluated in F8.17 artifacts)

## Stop point
Evaluation closure is complete. No production contract or retrieval behavior changes were made. Stop here for architect review.
