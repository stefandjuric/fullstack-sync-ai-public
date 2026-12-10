# F15.2.2 — Release preparation report

## Verdicts

| Gate | Result |
| --- | --- |
| Engineering preparation | **`F15_2_2_RELEASE_CANDIDATE_PREPARATION_COMPLETE`** |
| Technical candidate readiness | **`RELEASE_CANDIDATE_READY`** |
| Export / publication eligibility | **`NOT_READY_FOR_PUBLICATION`** (repository gate; not overridden) |

Cursor IDE validation: **PENDING**. Independent pilot: **PENDING** (protocol only).

## Baseline

- Worktree: `feature/f15-release-candidate-preparation`
- Starting public `develop`: `e4f1216d9874e5ad670c8b4dad5b6a339de0af8f`
- Accepted: `F15_2_1_VERIFICATION_COMPLETE`, `TECHNICALLY_READY_FOR_RELEASE_PREPARATION`

## Implementation summary

1. **Export audit** — Reconciled prior ~106 findings / `reviewRequiredCount` 122. After sanitization classification, plan status is `PLAN_READY` with **0** blocking findings and `reviewRequiredCount=0`. Eligibility remains `NOT_READY_FOR_PUBLICATION`.
2. **Sanitization / hygiene** — Synthetic test/fixture/detector hits stay detectable but non-blocking; `.sarif` allowed; bearer prose tightened; personal absolute paths replaced with portable roots; AGENTS publication hygiene added.
3. **A21** — Confirmed defect (not expected flag behavior). CLI correlate/import-correlate and orchestration recomputation omit inventory fingerprints as `expectedSourceSnapshotContentHash`. Covered by `odata-multi` A21 test. A1–A31 reconstruction limitation preserved.
4. **RC package** — `fullstack-sync-ai-0.1.0-preview.1.tgz` (Apache-2.0, `private: true`), SHA-256 `0043c8495f9a69f6142177679dc58eddb0a22787bdc80140d23185efae02714b`. Proposed public version `0.2.0-alpha.1` pending owner approval.
5. **Isolated install** — Harness OK (CLI workflow, exit codes, MCP 19 tools, intelligence budgets). Evidence under `.local/f15-2-2-rc/` (not committed).
6. **Regressions** — Profile A (no authentic corpus): **990 passed / 0 failed / 10 skipped**. Profile B (provisioned): **999 passed / 0 failed / 1 skipped** (Model2Vec). Typecheck, Roslyn source-build, no-execute, pack-preview PASS.

## Commits

```
93f3098 docs(release): embed measured commit list in F15.2.2 report
f4e7bde docs(release): record remaining owner approval gates
1d22a8a docs(release): prepare next alpha release candidate materials
6dc466d fix(reporting): use portable paths in public-bound eval evidence
48d8e4e fix(security): classify synthetic export findings without weakening detection
81eff29 fix(intelligence): keep correlation current after selective refresh
```

Verified remotes (`public`):

- `feature/f15-release-candidate-preparation` = `93f3098927dc450ff80fb6c4eff3284b7530f653`
- `develop` merge tip = `e824759d2c59006e2958bbe52410dc69bd3e93d7` (non-squash merge from feature)
## Explicit non-actions

- No npm publish, no release tag, no `main` merge, no force-push
- No Cursor IDE claim without IDE evidence
- No independent pilot claim
- No deeper SAP feature work

## Owner next steps

See `docs/iterations/f15-2-2-remaining-owner-gates.md`.
