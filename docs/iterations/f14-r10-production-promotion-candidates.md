# F14-R10.3 — Production Promotion Candidates

**Status:** Classifications from deterministic F14-R1–R10.2 evidence only.  
**L2 live-agent:** blocked (no API credentials) — no promotion changes from agent outcomes.  
**Constraint:** Do not change production defaults in this iteration.

| Candidate | Classification | Evidence basis |
| --- | --- | --- |
| BM25 freshness correction | **PROMOTE_CANDIDATE** | Accepted in R2; not re-tuned on held-out |
| Compact JSON / compact wire representation | **PROMOTE_CANDIDATE** | Arm D: 4110→3360 chars (~18.2%) without fixture seed MRR regression |
| Optimized references | **PROMOTE_CANDIDATE** (library / benchmark-adapter only) | R9; not a production MCP tool; must not be claimed as deployed product default |
| Lazy artifact loading / compact JSON persistence | **PROMOTE_CANDIDATE** | R8 storage evaluation |
| Adaptive ranking | **KEEP_EXPERIMENTAL** | Arm D keeps `rankingMode: off` |
| Context reservation | **KEEP_EXPERIMENTAL** | Prior limited/negative benefit |
| Adaptive-combined packing | **KEEP_EXPERIMENTAL** / neutral on seed-label set | Kept inside frozen Arm D with compact; not independently decisive on L1 seed labels |
| Model2Vec | **KEEP_EXPERIMENTAL** | Prior PARTIAL; not combined into Arm D |
| Structural packing | **KEEP_EXPERIMENTAL** | Prior PARTIAL |
| Session deduplication | **KEEP_EXPERIMENTAL** | Not proven real-client capability |
| Incremental refresh planner | **KEEP_EXPERIMENTAL** / **REQUIRES_FOLLOW_UP** | No R7 file-scoped incremental analysis claim |
| SQLite adoption | **REJECT** | Explicitly rejected for production in R8/R10 |
| Character-count → actual AI token savings claim | **REJECT** | Not established without provider token measurements |

## Notes for post-unblock L2

When L2 completes, re-evaluate using paired tasks whether compact responses produce **lower provider tokens**, **lower API cost**, and/or **equal-or-better answer accuracy** as separate outcomes.
