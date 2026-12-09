# F14-R10.3 — Live-Agent Pilot Approval / Execution Status

**Status:** Owner authorized L2 under USD 15 ceiling with model `gpt-6.1-terra` — **BLOCKED on missing API credentials**  
**Deterministic prerequisite:** `F14_R10_DETERMINISTIC_BENCHMARK_COMPLETE` (accepted)

## Resume attempt (F14-R10.3)

- Checked at HEAD `fe2a933`.
- Authorized ceiling for resume: **USD 5**.
- Model unchanged: `gpt-6.1-terra`.
- Result: still **BLOCKED** — `OPENAI_API_KEY` not present in process env / project-local dotenv.
- Actual spend: **$0.00**.

## Model (updated from gpt-5-mini)

| Field | Value |
| --- | --- |
| Model | `gpt-6.1-terra` |
| Default snapshot | `gpt-6.1-terra` (no separate dated snapshot ID) |
| Provider | OpenAI Responses API |
| Pricing verified | 2026-12-09 |
| Input / cached / cache-write 30m / output | $1.00 / $0.05 / $1.25 / $5.00 per 1M |
| Hard ceiling | **USD 15** (authorized) |
| Actual spend | **USD 0.00** |

Reason for model change: `gpt-5-mini` scheduled shutdown 2026-12-11 (OpenAI deprecations).

## Blocker

No `OPENAI_API_KEY` (or equivalent) available in the agent environment. Smoke test not started. No silent model substitution.

---

## Historical R10.2 draft (superseded for model id)


**Status:** Prepared — **NOT AUTHORIZED** until owner approval  
**Prerequisite:** Deterministic L0/L1 complete (`F14_R10_DETERMINISTIC_BENCHMARK_COMPLETE`)

## Proposed pinned model

| Field | Value |
| --- | --- |
| Model | `gpt-5-mini` |
| Provider | OpenAI API |
| Pricing verified | 2026-12-09 |
| Source | https://developers.openai.com/api/docs/pricing |
| Input | **$0.25** / 1M tokens |
| Cached input | **$0.025** / 1M tokens |
| Output | **$2.00** / 1M tokens |
| Reasoning | **$0** separate (standard table; no reasoning surcharge listed for gpt-5-mini) |

Rationale: current non-deprecated mini-class model with reliable token usage reporting; cheaper than deprecated `gpt-4.1-mini` input/output mix for agent tool loops at listed rates.

## Arms in pilot (recalculated from 4 → 7)

| Arm | Description |
| --- | --- |
| A | Agent-only baseline (no code-intel MCP) |
| B | Published FSSync alpha |
| C | Current development defaults |
| D | Frozen optimized candidate (compact + adaptive-combined; embeddings off) |
| E | Semble |
| F | CodeGraph |
| G | DevLens (isolated AGPL process) |

## Scale

- Pilot tasks: **5** (subset of held-out; fixed before runs)
- Repeats: **3**
- Runs: 5 × 7 × 3 = **105**
- Mean payload token assumptions (o200k / approx): A 1500, B/C ~1531, D ~1132, E 6000, F 4000, G 5000 (+ ~2k overhead)
- Assumed 20% cached input after first repeat within an arm

## Cost estimate

| Item | Estimate |
| --- | --- |
| Input tokens | ~451k |
| Cached input tokens | ~69k |
| Output tokens | ~262.5k |
| Reasoning tokens | 0 |
| **Estimated USD** | **~$0.64** |
| **Hard spending ceiling** | **$15.00** |

Main-campaign expansion remains unauthorized until pilot review (rough 4× ≈ $2.50 estimate; ceiling would need a new approval, not this document).

## Stop conditions

1. Cumulative spend reaches **$15** hard ceiling  
2. Any private-data / credential exposure  
3. Any competitor requires transmitting benchmark source to an external service  
4. Pilot task set completes — do not expand task count or arms without new approval  
5. Provider outage / billing anomaly — pause and report  

## Explicitly still unauthorized

- Paid external inference until this gate is approved  
- L3 target application build/test execution  
- Production MCP registry changes  
- Global agent config mutation via competitor installers  
- Private FSSync / Synprivx / Synprivy data in competitor processes  

## Owner checklist

- [ ] Approve model `gpt-5-mini` (or name replacement __________)
- [ ] Approve hard ceiling USD ________ (proposed 15)
- [ ] Approve arms A–G as listed (strike any ________)
- [ ] Approve 5×3 pilot scale (or revise ________)
- [ ] Confirm API key will be provided via env not written into repo

**No inference will run until this checklist is signed off.**
