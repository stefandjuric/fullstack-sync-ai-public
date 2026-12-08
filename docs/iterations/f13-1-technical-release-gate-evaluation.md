# F13.1 — Technical release gate evaluation

**Iteration verdict:** COMPLETE (technical gate)  
**Public release verdict:** NOT_READY_FOR_PUBLICATION  
**Recommended next:** AUTHORIZE_F13_2_OWNER_APPROVAL_ONLY  
**Date:** 2026-12-06

## Executive summary

F13.1 resolved the outstanding technical safety blocker (V26 scan `--output` containment), checked npm package-name availability without publishing, reconciled remaining blockers into owner vs technical classes, and prepared an evidence-backed owner decision package. Public `v0.1.0-alpha` remains blocked on license, heuristic acknowledgement, residual sanitization acceptance, and explicit publication authorization.

Frozen scenarios **T01–T18: 18 PASS / 0 PARTIAL / 0 FAIL**.

## Identity

| Field | Value |
| --- | --- |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| Working tree | Preserved uncommitted F1–F13.1 work (no reset/clean/stash) |
| Preview SHA-256 | `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4` (unchanged) |
| Remote | PRIVATE |

## Prompt truncation note

The authorizing F13.1 brief was truncated mid–Phase B in the session transcript. Work completed against the stated objective: resolve remaining **technical** release blockers and prepare an owner decision package. Phases beyond that objective (F13.2–F13.4) were not executed.

## Changes

### Code

- `apps/cli/src/lifecycle/paths.ts` — `resolveContainedPath`, symlink-aware containment; lifecycle reuses it
- `apps/cli/src/main.ts` — `writeReport` uses contained resolution
- `apps/cli/src/help.ts` — `--output` help clarifies rejection of escapes
- Tests in `lifecycle.test.ts` and `cli.test.ts`

### Documentation / release metadata

- Blocker reconciliation, V26 investigation, owner package, frozen manifest
- Public docs updated for hardened policy
- Pilot path alias `docs/pilot/public-alpha-developer-pilot-runbook.md`
- Blockers JSON + export allowlist updated

## Verification commands

```bash
pnpm exec tsc -p apps/cli
pnpm exec vitest run apps/cli/src/lifecycle/lifecycle.test.ts apps/cli/src/cli.test.ts
npm view fullstack-sync-ai   # expect 404
```

## Remaining publication blockers

1. LICENSE_UNAPPROVED  
2. HEURISTIC_SECRET_REVIEW acknowledgement  
3. PRIVATE_PROJECT_REFERENCES owner acceptance of mitigated residual  
4. FINAL publication / visibility / outreach authorization  

## Non-goals confirmed

- No new product capabilities  
- No LICENSE file  
- No publish / outreach / pilot contact  
- No removal of `private: true`  

## Recommended architect decision

**ACCEPT_F13_1_TECHNICAL_RELEASE_GATE**

Authorize F13.2 owner approval work only. Keep public release NOT READY.
