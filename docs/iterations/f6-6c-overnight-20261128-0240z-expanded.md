# F6.6c.4 — Expanded Balanced Six-Task Evaluation Report (18 Cells)

- **Campaign ID:** `f6-6c-overnight-20261128-0240z`
- **Generated (UTC):** `2026-11-28T04:25:15.137602Z`
- **Frozen Expanded Suite SHA-256:** `b2ffe08d7c35ece36d7d26da3153675a23aee3ba2205d8687e65241316d736f5`
- **Protocol Separation:** Distinct from the 300s P1 pilot block (`f6-6c-overnight-20261128-0240z-pilot.*`); `T2` reuses the 3 completed valid pilot P2 cells without re-running; `T6` is explicitly labeled `previously_evaluated_calibration` (not held-out).
- **Repetition Stopping Decision (E3):** Stopped after 1 complete balanced repetition (18 cells; 22 total campaign sessions including 3 pilot P1 300s timeouts and 1 invalidated `--mode ask` remediation cell; 9,351,590 measured tokens + 5 unmeasured timeout sessions ≈ 12.85M conservative estimate vs. 15M target).

## 18-Cell Task-by-Task Results

| Task | Category | Arm | Outcome | Score | Agent (s) | Calls | Tools | Reads (Uniq/Dup) | MCP Mode / Bytes (Spill) | Uncached In | Cache Read | Output | Reasoning | Total (excl. Reas.) |
|---|---|---|---|---:|---:|---:|---:|---|---|---:|---:|---:|---:|---:|
| `T1_ext` | `held_out_expanded_ceiling_480s` | `A_native` | `completed` | 100/100 | 457.1 | 15 | 73 | 52 (43/9) | compliant (0 B) | 181,355 | 700,928 | 27,653 | 18,610 | 909,936 |
| `T1_ext` | `held_out_expanded_ceiling_480s` | `B_prod_mcp` | `timeout` | 0/100 | 480.2 | 14 | 67 | 43 (36/7) | compliant (12563 B) | unavail | unavail | unavail | unavail | unavail |
| `T1_ext` | `held_out_expanded_ceiling_480s` | `C_hybrid_mcp` | `completed` | 97/100 | 407.2 | 16 | 66 | 42 (32/10) | compliant (0 B, spill 48025 B) | 249,221 | 724,224 | 24,546 | 15,742 | 997,991 |
| `T2` | `held_out_reused_pilot_cell` | `A_native` | `completed` | 100/100 | 196.1 | 9 | 36 | 14 (10/4) | compliant (0 B) | 108,854 | 252,160 | 13,809 | 9,892 | 374,823 |
| `T2` | `held_out_reused_pilot_cell` | `B_prod_mcp` | `completed` | 100/100 | 188.2 | 10 | 39 | 16 (12/4) | zero_use_retained (0 B) | 128,073 | 273,152 | 13,478 | 9,256 | 414,703 |
| `T2` | `held_out_reused_pilot_cell` | `C_hybrid_mcp` | `completed` | 100/100 | 210.8 | 16 | 45 | 15 (11/4) | compliant (15991 B) | 181,351 | 585,600 | 13,546 | 8,848 | 780,497 |
| `T3` | `held_out_negative_control` | `A_native` | `completed` | 100/100 | 33.9 | 3 | 11 | 7 (7/0) | compliant (0 B) | 65,758 | 11,776 | 2,152 | 668 | 79,686 |
| `T3` | `held_out_negative_control` | `B_prod_mcp` | `completed` | 100/100 | 56.4 | 5 | 13 | 9 (9/0) | compliant (9108 B) | 44,997 | 88,064 | 3,274 | 1,540 | 136,335 |
| `T3` | `held_out_negative_control` | `C_hybrid_mcp` | `completed` | 100/100 | 59.7 | 5 | 12 | 8 (7/1) | compliant (15984 B) | 70,206 | 70,912 | 3,465 | 1,739 | 144,583 |
| `T4` | `held_out_cross_file_frontend` | `A_native` | `completed` | 100/100 | 103.0 | 6 | 25 | 16 (16/0) | compliant (0 B) | 35,235 | 165,888 | 7,072 | 4,022 | 208,195 |
| `T4` | `held_out_cross_file_frontend` | `B_prod_mcp` | `completed` | 100/100 | 98.8 | 7 | 19 | 11 (11/0) | compliant (28984 B) | 75,135 | 161,152 | 5,759 | 3,004 | 242,046 |
| `T4` | `held_out_cross_file_frontend` | `C_hybrid_mcp` | `completed` | 100/100 | 111.7 | 8 | 28 | 18 (15/3) | compliant (31991 B) | 149,822 | 162,304 | 6,820 | 3,464 | 318,946 |
| `T5` | `held_out_cross_file_fullstack` | `A_native` | `completed` | 100/100 | 276.2 | 14 | 64 | 37 (32/5) | compliant (0 B) | 154,145 | 721,536 | 17,680 | 11,787 | 893,361 |
| `T5` | `held_out_cross_file_fullstack` | `B_prod_mcp` | `completed` | 100/100 | 306.5 | 15 | 60 | 36 (28/8) | compliant (8380 B) | 100,401 | 679,680 | 17,476 | 12,097 | 797,557 |
| `T5` | `held_out_cross_file_fullstack` | `C_hybrid_mcp` | `completed` | 100/100 | 257.3 | 13 | 51 | 30 (28/2) | compliant (31989 B) | 75,205 | 639,104 | 15,426 | 10,551 | 729,735 |
| `T6` | `previously_evaluated_calibration` | `A_native` | `completed` | 100/100 | 178.9 | 13 | 49 | 26 (25/1) | compliant (0 B) | 150,636 | 392,064 | 10,866 | 6,103 | 553,566 |
| `T6` | `previously_evaluated_calibration` | `B_prod_mcp` | `completed` | 100/100 | 267.0 | 15 | 46 | 24 (22/2) | compliant (15608 B) | 146,706 | 574,208 | 17,120 | 12,271 | 738,034 |
| `T6` | `previously_evaluated_calibration` | `C_hybrid_mcp` | `completed` | 100/100 | 167.6 | 21 | 56 | 24 (22/2) | compliant (31976 B) | 61,887 | 959,232 | 10,477 | 5,067 | 1,031,596 |

## Balanced 5-Task Completed Aggregate (T2, T3, T4, T5, T6 — 15/15 Completed)

| Arm | Completed | Avg Score | Total Tokens (excl. Reas.) | vs. Native | Uncached In | Cache Read | Output | Reasoning | Total Time (s) | Model Calls | Tools | Reads (Dup) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `A_native` | 5/5 | 100.0 | 2,109,631 | baseline | 514,628 | 1,543,424 | 51,579 | 32,472 | 788.2 | 45 | 185 | 100 (10) |
| `B_prod_mcp` | 5/5 | 100.0 | 2,328,675 | +10.4% | 495,312 | 1,776,256 | 57,107 | 38,168 | 917.0 | 52 | 177 | 96 (14) |
| `C_hybrid_mcp` | 5/5 | 100.0 | 3,005,357 | +42.5% | 538,471 | 2,417,152 | 49,734 | 29,669 | 807.1 | 63 | 192 | 95 (12) |
