# F14-R10.3 — Live Agent Understanding Benchmark (L2)

## Verdict

**`F14_R10_LIVE_AGENT_PILOT_BLOCKED`**

Deterministic L0/L1 closure accepted. Model identity and pricing for `gpt-6.1-terra` verified from official docs. Pilot tasks and expected answers frozen. **No live-agent runs executed** because no authorized API credentials were available in the environment.

## 1. Repository state

- Worktree: `/home/devuser/Desktop/fssync-worktrees/f14-retrieval-optimization`
- Branch: `feature/f14-retrieval-optimization`
- Starting HEAD (required): `ee5a8e2` — verified `ee5a8e2443c699accd86315b4b63776db731afe3`
- Dataset split preserved: **77 tuning / 38 held-out** (115 total)
- SAP worktree untouched
- No remote pushes / merges / npm publication

## 2. Model identity and verified pricing

| Field | Value |
| --- | --- |
| Proposed model | `gpt-6.1-terra` |
| Default snapshot recorded by provider | `gpt-6.1-terra` (no separate dated snapshot ID published) |
| API | Responses API (required for tool calling) |
| Pricing verified | 2026-12-09 |
| Sources | https://developers.openai.com/api/docs/models/gpt-6.1-terra , https://developers.openai.com/api/docs/pricing |
| Input | **$1.00** / 1M |
| Cached input | **$0.05** / 1M |
| Cache writes (30m) | **$1.25** / 1M |
| Output | **$5.00** / 1M |
| Reasoning | billed within output / reasoning token accounting when reported — must not double-count |
| Frozen settings (prepared, not executed) | `reasoning.effort=low`, `max_output_tokens=4096`, standard (not Fast/Batch/Flex), sequential requests |

`gpt-5-mini` shutdown reference acknowledged (2026-12-11). No silent substitute used.

**Account availability:** not verified — blocked on missing credentials before smoke call.

## 3. Actual executed task and repetition counts

| Phase | Planned | Executed |
| --- | --- | --- |
| Smoke / connectivity | 1 cheap Responses call | **0** |
| Phase 1 (1×7) | 7 | **0** |
| Phase 2 (5×7) | 35 | **0** |
| Phase 3 (5×7×3) | up to 105 | **0** |

## 4. Completed and unavailable arms

All arms A–G remain **not executed**. Installations from R10.2 remain available under `.local/competitive-benchmark/`.

## 5–13. Correctness / tokens / latency / cost

Not measured — no model calls. Ledger total: **$0.00**. Ceiling remains **$15.00**.

## 14. Fairness limitations (recorded for when unblocked)

- Common-capability comparison uses public non-eShop corpora only (DevLens C# misdetect stays unsupported, not scored as failure).
- Do not rank FSSync vs competitors on non-equivalent task subsets.
- Distinguish in-process FSSync retrieval latency from MCP/CLI/subprocess and end-to-end task latency.
- Character reduction (4110→3360, ~18.2%) is not claimed as established LLM token savings.
- Production MCP remains **19 tools**; library-only R9 features are not product MCP capabilities.
- Absolute personal filesystem paths must not enter prompts; use approved corpus roots only.

## 15. Failed runs and negative results

- **Blocker:** `OPENAI_API_KEY` (and equivalents) absent from process env, login shell env, and searched local dotenv/credential locations. No key material printed or committed.
- No failed billable requests (none attempted).

## 16. Production promotion recommendations

Unchanged pending L2 evidence. Prior deterministic classifications retained in `f14-r10-production-promotion-candidates.md`. Compact representation remains the strongest deterministic contributor; no production default changes in this iteration.

## 17. Commit identities

- Deterministic complete tip: `ee5a8e2`
- L2 blocked deliverables tip: `c725667`

```
c725667 docs: record F14-R10.3 live-agent pilot blocked on missing API credentials
76f81e6 feat(eval): add F14-R10.3 spend ledger helpers for gpt-6.1-terra pilot
```

## 18. Remaining L3 requirements

Still unauthorized: target application execution, implementation tasks, AGPL publication, production MCP/default changes. After credentials are provided:

1. Smoke `gpt-6.1-terra` Responses call + reconcile usage accounting.
2. Phase 1 → 2 → 3 under $15 ceiling with reservation ledger.
3. Only then consider L3 approval separately.

## Deterministic benchmark closure (recorded)

- 115 tasks; Semble held-out file MRR **0.685**; CodeGraph **0.632**; DevLens **0.250**
- FSSync B/C/D tied on fixture seed ranking
- Compact context **4110 → 3360** chars (~**18.2%** reduction)
- Production MCP inventory **19 tools**

## Specification conflict resolution

1. **Model:** prior pilot doc proposed `gpt-5-mini`; campaign updates to `gpt-6.1-terra` due to shutdown — accepted; no substitute if unavailable to the account.
2. **Held-out dependency/impact categories:** frozen public held-out set lacks dedicated `dependency-trace` / `change-impact` IDs (those sit in tuning). L2 pilot freezes five **held-out-rooted** tasks and independently expands multi-file / impact evidence from source inspection without altering the 77/38 split or using FSSync retrieval as ground truth.
3. **Credentials vs model docs:** model exists publicly; pilot blocked on credentials, not on model ID absence.

## Frozen pilot task set (not executed)

See `f14-r10-l2-correctness-evaluation.json` for expected answers frozen before any model call.

| # | Task id | Type | Corpus |
| --- | --- | --- | --- |
| 1 | `excalidraw-exact-WorkerPool` | exact symbol | excalidraw-pkg |
| 2 | `dub-nl-nodemailer` | NL feature | dub-packages |
| 3 | `l2-multifile-sendEmail-providers` (rooted in held-out `dub-exact-sendEmail`) | multi-file dependency | dub-packages |
| 4 | `l2-impact-WorkerPool-callers` (rooted in held-out `excalidraw-exact-WorkerPool`) | change-impact | excalidraw-pkg |
| 5 | `excalidraw-arch-AppState` | architecture | excalidraw-pkg |

## Unblock checklist

- [ ] Export authorized `OPENAI_API_KEY` into the agent environment (do not commit)
- [ ] Confirm account can call `gpt-6.1-terra` via Responses API
- [ ] Re-run F14-R10.3 from Phase 0 smoke under the same $15 ceiling
