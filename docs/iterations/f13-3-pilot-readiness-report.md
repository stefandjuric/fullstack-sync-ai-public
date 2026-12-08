# F13.3 — Independent developer pilot readiness report

**Date:** 2026-12-06  
**Branch / HEAD:** `feature/context-budget-optimization` / `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d`  
**Architect context:** Internal release preparation accepted; historical campaigns not rerun  
**Package status:** `READY_FOR_LIMITED_INDEPENDENT_PILOT`  
**Evaluation status:** `AWAITING_INDEPENDENT_PARTICIPANTS`  
**Publication:** `NOT_READY_FOR_PUBLICATION` (Decision J NOT AUTHORIZED)  
**F13.3 complete?** **No** — requires ≥1 genuine completed independent evaluation  

**Not legal clearance.**

## 1. Recorded owner decisions

| ID | Status |
| --- | --- |
| A | APPROVED — Apache-2.0 |
| B | OWNER_CONFIRMED |
| C | APPROVED for limited pilot (documented licenses/attribution; subject to outstanding rights affecting distributed material) |
| D | ACKNOWLEDGED — 55 heuristics, 0 confirmed secrets |
| E | ACCEPTED — residual private markers for verified **npm package** distribution |
| F | APPROVED — sanitized source candidate **INTERNAL USE ONLY** (do not distribute to pilots) |
| G | APPROVED — pinned package for limited independent pilot |
| H | APPROVED — Linux-only verification |
| I | AUTHORIZED — limited independent pilot (npm package only) |
| J | NOT AUTHORIZED — public publication |

Form: [f13-2b-owner-decision-form.md](f13-2b-owner-decision-form.md).

## 2. Remaining actual blockers (pilot vs publication)

| Class | Items |
| --- | --- |
| Confirmed blocking issues for limited npm pilot | **None identified** after C–G on the pinned package (checksum re-verified; no contradictory ownership evidence in-repo affecting the tarball) |
| Unresolved material rights (not silently waived) | No cleared adapted-snippet inventory beyond declared deps; NOTICE copyright-holder display name unset; full transitive SBOM absent; C remains subject to outstanding rights on distributed material — **monitor**, do not treat as automatic package veto without new evidence |
| Documented residual risks accepted by owner | D (heuristics ≠ proof); E (source-export markers; absent from npm) |
| Optional future improvements | SBOM; inbound CLA/DCO; multi-OS verification; NOTICE holder string; publication (J) |

**Do not distribute the source candidate.** Distribute only the pinned npm tarball if/when outreach begins.

## 3. Verified package identity (no rebuild)

| Field | Value |
| --- | --- |
| Path | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| SHA-256 | `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` |
| Bytes / entries | 696275 / 434 |
| Source manifest | `a1ae2efe8296616fac63d132cf274876bc2483dca86516e2d21a9777a13b9d24` (645 files; internal only) |
| Metadata | Apache-2.0; `private: true`; unpublished; 8 CLI; 19 MCP; execution DISABLED_FOR_PUBLIC_ALPHA |

If identity changes, G/I do not transfer automatically.

## 4. Pilot authorization status

**AUTHORIZED** under Decision I for limited independent pilot of the pinned npm package.  
Materials prepared. **No contact or distribution in this session.**

## 5. Participant kit contents

| File | Role |
| --- | --- |
| [../pilot/f13-3-participant-quickstart.md](../pilot/f13-3-participant-quickstart.md) | Getting started (standalone) |
| [../pilot/f13-3-evaluation-workflow.md](../pilot/f13-3-evaluation-workflow.md) | 10-step usefulness evaluation |
| [../pilot/f13-3-example-prompts.md](../pilot/f13-3-example-prompts.md) | Ten technical prompts |
| [../pilot/f13-3-feedback-questionnaire.md](../pilot/f13-3-feedback-questionnaire.md) | &lt;10 min feedback |
| [../pilot/f13-3-recruitment-messages.md](../pilot/f13-3-recruitment-messages.md) | Three invitation drafts (unsent) |
| [../pilot/f13-3-pilot-tracking.json](../pilot/f13-3-pilot-tracking.json) | Counts + PASS/PARTIAL/FAIL/NOT_VERIFIED |
| [../pilot/f13-independent-user-pilot-runbook.md](../pilot/f13-independent-user-pilot-runbook.md) | Maintainer runbook (updated) |

## 6. Exact participant installation workflow

```bash
sha256sum fullstack-sync-ai-0.1.0-preview.1.tgz
# 029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866
npm install --ignore-scripts --no-fund --no-audit ./fullstack-sync-ai-0.1.0-preview.1.tgz
./node_modules/.bin/fssync --version   # 0.1.0-preview.1
./node_modules/.bin/fssync init --project /absolute/path/to/app
./node_modules/.bin/fssync doctor --project /absolute/path/to/app
./node_modules/.bin/fssync scan --project /absolute/path/to/app
./node_modules/.bin/fssync refresh --project /absolute/path/to/app
./node_modules/.bin/fssync status --project /absolute/path/to/app --format json
# MCP: project .cursor/mcp.json → fssync-mcp; confirm 19 tools; scan_project
```

## 7. Pilot success criteria

Target **1–3** independent developers; exit gate requires **≥1** completed independent evaluation.

| Result | Meaning |
| --- | --- |
| PASS | Install + useful real-project result + evidence check + limitations understood + feedback; continued-use intent recorded |
| PARTIAL | Partial workflow / mixed accuracy or incomplete feedback |
| FAIL | Supported-stack install/use failure or persistently unsupported evidence without value |
| NOT_VERIFIED | No independent completion yet (current state) |

Distinguish installation vs workflow vs accuracy vs usefulness vs continued-use intent ([tracking JSON](../pilot/f13-3-pilot-tracking.json)).

## 8. Recruitment readiness

Invitation drafts ready; **unsent**. Stop for architect review and explicit outreach authorization/scheduling.

## 9. Actual counts

| Metric | Count |
| --- | --- |
| Participants contacted | **0** |
| Completed independent evaluations | **0** |

## 10. Recommended next action

1. Architect review of this report + participant kit.  
2. Maintainer-led recruitment (1–3 people) using drafts + pinned tarball only.  
3. Record outcomes in `f13-3-pilot-tracking.json`.  
4. Do **not** mark F13.3 COMPLETE until ≥1 genuine independent evaluation exists.  
5. Keep **J** blocked; no npm publish; keep `private: true`.

## Constraints honored

No new features/deps; no analyzer campaigns; no target app execution; no rebuild; no outreach/distribution this session; no commits/pushes; no visibility change; no npm publish; existing work preserved.
