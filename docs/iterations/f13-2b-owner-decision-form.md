# F13.2b — Owner decision form

**Product:** FullStack Sync AI  
**Target public label:** `v0.1.0-alpha`  
**Internal candidate version:** `0.1.0-preview.1`  
**Date prepared:** 2026-12-06  
**Prepared by:** Maintainer / coding agent (F13.2b)

**This form does not grant legal clearance.**  
**Do not treat unchecked items as owner approval.**

Related:

- [f13-2b-final-license-and-owner-gate.md](f13-2b-final-license-and-owner-gate.md)
- [f13-2b-provenance-and-redistribution.md](f13-2b-provenance-and-redistribution.md)
- [f13-2b-sanitization-findings.md](f13-2b-sanitization-findings.md)
- [../owner-release-decision-checklist.md](../owner-release-decision-checklist.md)

## Candidate identity (for decisions F–G)

| Field | Value |
| --- | --- |
| Package path | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| Package SHA-256 | `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` |
| Package size / entries | 696275 bytes / 434 |
| Metadata | `private: true`, `license: Apache-2.0`, unpublished |
| Source candidate | `.local/release-export/candidate` |
| Source contentManifestSha256 | `cd6fa029cc8eabe64c780fc267a86cc5cd4061e4b818081cb8c4246c34bbf54e` |
| Source copied files / bytes | 645 / 6030121 |
| Export status | `NOT_READY_FOR_PUBLICATION` |
| License status | `APACHE_2_0_APPLIED_PUBLICATION_PENDING` |
| Supersedes F13.2 package SHA | `9997d8414d2a31666f48e10d0231d00413d3fc0ddafa7b93ed566aea5a44926e` |

---

## A. Apache-2.0 license selection — APPROVED

**Status:** APPROVED (owner explicit selection, 2026-12-06)

- [x] APPROVE Apache-2.0 as the public license

Applied: `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`; manifests + preview stamp `Apache-2.0`; `private: true` retained.

---

## B. Source ownership and provenance confirmation

**Default:** PENDING  
**Evidence:** First-party apps/packages/tools sources; fixtures intended synthetic; no invented copyright holder name in NOTICE.  
**Uncertainty:** Employer/client assignment, confidential-contract restrictions, and exact copyright ownership are not evidenced in-repo.  
**Recommended decision:** CONFIRM ownership/assignment permits Apache-2.0 open-source release **or** DEFER distribution.

- [ ] CONFIRM sole/joint ownership permits open-source release
- [ ] CONFIRM employer/client assignment (if any) permits release
- [ ] CONFIRM no confidential-contract redistribution restriction
- [ ] REJECT / DEFER

Owner initials / date: ________ / ________

---

## C. Third-party notices and redistribution requirements

**Default:** PENDING  
**Evidence:** NOTICE/THIRD_PARTY_NOTICES from local manifests (typescript + MCP server Apache-2.0; zod + ts-morph MIT). Roslyn source-build only; DLL not in npm tarball. No cleared copied-snippet inventory.  
**Uncertainty:** Full SBOM depth; NuGet obligations if binaries ever ship; fixture/example final confirmation.  
**Recommended decision:** ACCEPT current NOTICE plan for internal RC / pilot prep **or** REQUIRE additional SBOM before any external handoff.

- [ ] ACCEPT notice/attribution plan for Apache-2.0 + runtime deps
- [ ] REQUIRE additional NOTICE/SBOM work before any distribution
- [ ] DEFER

Owner initials / date: ________ / ________

---

## D. Acknowledgement of reviewed synthetic heuristic findings

**Default:** PENDING  
**Evidence:** 55 HEURISTIC_SECRET_INDICATOR findings in test/report detector fixtures; 0 confirmed sensitive. See [f13-2b-sanitization-findings.md](f13-2b-sanitization-findings.md).  
**Uncertainty:** Heuristics ≠ proof.  
**Recommended decision:** ACKNOWLEDGE residual risk for this candidate **or** REQUIRE additional manual secret review.

- [ ] ACKNOWLEDGE heuristics ≠ proof; accept residual risk for this candidate
- [ ] REQUIRE additional manual secret review before any distribution
- [ ] DEFER

Owner initials / date: ________ / ________

---

## E. Acceptance of harmless residual references

**Default:** PENDING  
**Evidence:** PRIVATE_PROJECT_MATERIAL 33 (down from 38); intentional detector markers retained; synthetic absolute paths 12; historical private evidence excluded; seed-discovery test paths sanitized to `Demo.Api`.  
**Uncertainty:** Residual marker strings remain discoverable in source export tooling.  
**Recommended decision:** ACCEPT mitigated residual risk for internal RC **or** REQUIRE further redaction.

- [ ] ACCEPT residual detector/test marker risk as mitigated for internal RC
- [ ] REQUIRE further redaction before any distribution
- [ ] DEFER

Owner initials / date: ________ / ________

---

## F. Approval of the final sanitized source candidate

**Default:** PENDING  
**Evidence:** Staging `.local/release-export/candidate`; contentManifestSha256 `cd6fa029cc8eabe64c780fc267a86cc5cd4061e4b818081cb8c4246c34bbf54e`; `pnpm release:export:verify` → `ok=true`, status `NOT_READY_FOR_PUBLICATION`; LICENSE/NOTICE present.  
**Uncertainty:** Subject to B–E.  
**Recommended decision:** APPROVE for internal use only after B–E as owner requires.

- [ ] APPROVE this source candidate for internal use only
- [ ] REJECT
- [ ] DEFER

Owner initials / date: ________ / ________

---

## G. Approval of the final package checksum

**Default:** PENDING  
**Evidence:** Path `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz`; SHA-256 `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`; Apache-2.0 + private; V26 packaged; 19 MCP tools; controlled execution disabled.  
**Uncertainty:** Subject to F and platform claims (H).  
**Recommended decision:** APPROVE as internal RC checksum **or** require rebuild.

- [ ] APPROVE this package checksum as the internal release candidate
- [ ] REJECT — require rebuild
- [ ] DEFER

Owner initials / date: ________ / ________

---

## H. Acceptance of Linux-only verification and documented limitations

**Default:** PENDING  
**Evidence:** F11.6 + F13.2b targeted install on Linux x86_64; CLEAN_ENVIRONMENT_PARTIAL (Docker npm vs host Roslyn); no Windows/macOS verified claim; planning/generation EXPERIMENTAL; controlled execution DISABLED_FOR_PUBLIC_ALPHA; V26 hardened.  
**Uncertainty:** Other OS behavior unknown.  
**Recommended decision:** ACCEPT Linux-only + PARTIAL claims for alpha messaging.

- [ ] ACCEPT Linux-only + PARTIAL claims for alpha messaging
- [ ] REQUIRE additional OS verification before pilot/publication
- [ ] DEFER

Also acknowledge hardened V26 behavior (external absolute scan report paths rejected):

- [ ] ACKNOWLEDGE
- [ ] DEFER

Owner initials / date: ________ / ________

---

## I. Authorization to distribute the candidate to independent pilot developers

**Default:** PENDING  
**Separate from publication.** Requires A (done) plus B–H as owner directs.

- [ ] AUTHORIZE F13.3 independent pilot distribution/contact under SHA `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`
- [ ] DEFER pilot
- [ ] REJECT

Owner initials / date: ________ / ________

---

## J. Authorization for eventual public publication

**Default:** PENDING  
**Separate from pilot.** Visibility change, npm publish, GitHub release, outreach.

- [ ] AUTHORIZE F13.4 public publication steps (explicit list required at authorization time)
- [ ] DEFER
- [ ] REJECT

Owner initials / date: ________ / ________

---

## Decision rollup

| ID | Decision | Status |
| --- | --- | --- |
| A | Apache-2.0 license selection | **APPROVED** |
| B | Source ownership / provenance | PENDING |
| C | Third-party notices / redistribution | PENDING |
| D | Heuristic acknowledgement | PENDING |
| E | Residual reference acceptance | PENDING |
| F | Sanitized source candidate | PENDING |
| G | Package checksum | PENDING |
| H | Linux-only / limitations | PENDING |
| I | Pilot distribution authorization | PENDING |
| J | Public publication authorization | PENDING |

**Publication readiness:** `NOT_READY_FOR_PUBLICATION`  
**Technical internal RC readiness (maintainer):** regenerated after Apache-2.0 application — awaiting owner B–J.
