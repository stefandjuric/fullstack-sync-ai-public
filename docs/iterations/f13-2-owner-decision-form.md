# F13.2 — Owner decision form

**Product:** FullStack Sync AI  
**Target public label:** `v0.1.0-alpha`  
**Internal candidate version:** `0.1.0-preview.1`  
**Date prepared:** 2026-12-06  
**Prepared by:** Maintainer / coding agent (F13.2)  

**This form does not grant legal clearance.**  
**Every decision defaults to PENDING on this F13.2 form.**  
**Do not treat this document as owner approval.**

> **F13.2b update:** Decision **A** is now **APPROVED** (Apache-2.0 applied). Use the current executable form [f13-2b-owner-decision-form.md](f13-2b-owner-decision-form.md) for B–J and the regenerated checksum `5a34f08a…fe07e3`.

Related:

- [f13-2-owner-approval-and-release-candidate.md](f13-2-owner-approval-and-release-candidate.md)
- [../owner-release-decision-checklist.md](../owner-release-decision-checklist.md)
- [../../tools/release-export/license-decision-checklist.md](../../tools/release-export/license-decision-checklist.md)

## Candidate identity (for decisions F–G)

| Field | Value |
| --- | --- |
| Package path | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| Package SHA-256 | `9997d8414d2a31666f48e10d0231d00413d3fc0ddafa7b93ed566aea5a44926e` |
| Package size / entries | 691272 bytes / 431 |
| Metadata | `private: true`, `license: UNLICENSED`, unpublished |
| Source candidate | `.local/release-export/candidate` |
| Source contentManifestSha256 | `eadd4e71724701790a1783e7545633f872c5e1516854b6cec7b112f655e2149a` |
| Source copied files / bytes | 637 / 5980614 |
| Export status | `NOT_READY_FOR_PUBLICATION` |
| Supersedes prior package SHA | `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4` (pre-V26 pack) |

---

## A. Apache-2.0 license selection

**Default:** PENDING  
**Recommendation (non-binding):** Apache-2.0 remains the preferred candidate.

- [ ] APPROVE Apache-2.0 as the public license
- [ ] REJECT Apache-2.0 — select alternate: ________
- [ ] DEFER

Owner initials / date: ________ / ________

Notes: No LICENSE/NOTICE may be added until this decision is APPROVE (or alternate approved).

---

## B. Source ownership and provenance confirmation

**Default:** PENDING

- [ ] CONFIRM sole/joint ownership permits open-source release
- [ ] CONFIRM employer/client assignment (if any) permits release
- [ ] CONFIRM no confidential-contract redistribution restriction
- [ ] REJECT / DEFER

Owner initials / date: ________ / ________

---

## C. Third-party notices and redistribution requirements

**Default:** PENDING

Summary for review (not clearance):

- Runtime npm deps (declared, not vendored): `@modelcontextprotocol/server`, `ts-morph`, `typescript`, `zod` — license fields must be re-checked at approval time.
- Roslyn / EF / FluentValidation: source-build prerequisite; prebuilt DLL redistribution not authorized.
- Fixtures/examples in export allowlist are intended synthetic; Private-evaluation-derived evaluation materials remain excluded.
- Copied/adapted third-party source beyond normal dependencies: no separate inventory claiming clearance exists.

- [ ] ACCEPT notice/attribution plan for chosen license + runtime deps
- [ ] REQUIRE additional NOTICE/SBOM work before any distribution
- [ ] DEFER

Owner initials / date: ________ / ________

---

## D. Acknowledgement of reviewed synthetic heuristic findings

**Default:** PENDING

Export audit (F13.2 regenerate): **55** `HEURISTIC_SECRET_INDICATOR` findings, all in test/report files exercising detectors. **0** confirmed sensitive values reported. Heuristics do **not** prove absence of secrets.

- [ ] ACKNOWLEDGE heuristics ≠ proof; accept residual risk for this candidate
- [ ] REQUIRE additional manual secret review before any distribution
- [ ] DEFER

Owner initials / date: ________ / ________

---

## E. Acceptance of harmless residual references

**Default:** PENDING

Evidence class (no secret values printed):

- `PRIVATE_PROJECT_MATERIAL`: 38 audit hits; 29 paths present in source candidate — primarily detector/policy/tests/`pack-preview` marker strings retained intentionally.
- `ABSOLUTE_DEVELOPER_PATH`: 12 hits — synthetic test inputs / report text (`/home/alice`-style), not live workstation export of private apps.
- Historical private evaluation narratives remain private-repo evidence (export allowlist exclusions).
- Unknown/review items `node_modules`, `.git`, `.local`, `credential-sentinel.env`, fixture `fssync-report.json` observed as excluded from candidate copy.

- [ ] ACCEPT residual detector/test marker risk as mitigated for internal RC
- [ ] REQUIRE further redaction before any distribution
- [ ] DEFER

Owner initials / date: ________ / ________

---

## F. Approval of the final sanitized source candidate

**Default:** PENDING

- Staging: `.local/release-export/candidate`
- `contentManifestSha256`: `eadd4e71724701790a1783e7545633f872c5e1516854b6cec7b112f655e2149a`
- `pnpm release:export:verify` → `ok=true`, `status=NOT_READY_FOR_PUBLICATION`

- [ ] APPROVE this source candidate for internal use only
- [ ] REJECT
- [ ] DEFER

Owner initials / date: ________ / ________

---

## G. Approval of the final package checksum

**Default:** PENDING

- Path: `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz`
- SHA-256: `9997d8414d2a31666f48e10d0231d00413d3fc0ddafa7b93ed566aea5a44926e`

- [ ] APPROVE this package checksum as the internal release candidate
- [ ] REJECT — require rebuild
- [ ] DEFER

Owner initials / date: ________ / ________

---

## H. Acceptance of Linux-only verification and documented limitations

**Default:** PENDING

- Clean-env / F13.2 targeted install verified on Linux x86_64 only.
- F11.6 `CLEAN_ENVIRONMENT_PARTIAL`: Docker covered npm install; Roslyn used host .NET SDK.
- No Windows/macOS verified claim.
- Controlled execution DISABLED_FOR_PUBLIC_ALPHA; planning/generation EXPERIMENTAL.

- [ ] ACCEPT Linux-only + PARTIAL claims for alpha messaging
- [ ] REQUIRE additional OS verification before pilot/publication
- [ ] DEFER

Owner initials / date: ________ / ________

Also acknowledge hardened V26 behavior (external absolute scan report paths rejected):

- [ ] ACKNOWLEDGE
- [ ] DEFER

---

## I. Authorization to distribute the candidate to independent pilot developers

**Default:** PENDING  
**Separate from publication.** Requires A–H as owner directs; pilot contact remains unauthorized until this is APPROVE.

- [ ] AUTHORIZE F13.3 independent pilot distribution/contact under the regenerated candidate
- [ ] DEFER pilot
- [ ] REJECT

Owner initials / date: ________ / ________

---

## J. Authorization for eventual public publication

**Default:** PENDING  
**Separate from pilot.** Includes visibility change, npm publish, GitHub release, and public outreach.

- [ ] AUTHORIZE F13.4 public publication steps (explicit list required at authorization time)
- [ ] DEFER
- [ ] REJECT

Owner initials / date: ________ / ________

---

## Decision rollup (all PENDING until signed)

| ID | Decision | Status |
| --- | --- | --- |
| A | Apache-2.0 license selection | PENDING |
| B | Source ownership / provenance | PENDING |
| C | Third-party notices / redistribution | PENDING |
| D | Heuristic acknowledgement | PENDING |
| E | Residual reference acceptance | PENDING |
| F | Sanitized source candidate | PENDING |
| G | Package checksum | PENDING |
| H | Linux-only / limitations | PENDING |
| I | Pilot distribution authorization | PENDING |
| J | Public publication authorization | PENDING |

**Publication readiness while any of A–E/J remain open:** `NOT_READY_FOR_PUBLICATION`  
**Technical internal RC readiness (maintainer):** prepared for owner review — not owner-approved.
