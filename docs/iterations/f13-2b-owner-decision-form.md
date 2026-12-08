# F13.2b — Owner decision form

**Product:** FullStack Sync AI  
**Target public label:** `v0.1.0-alpha`  
**Internal candidate version:** `0.1.0-preview.1`  
**Date prepared:** 2026-12-06  
**Updated:** 2026-12-06 (F13.3 — owner approvals C–G recorded; limited pilot authorized)  
**Prepared by:** Maintainer / coding agent  
**Pilot readiness:** [f13-3-pilot-readiness-report.md](f13-3-pilot-readiness-report.md)

**This form does not grant legal clearance.**  
**Owner approvals are not independent legal clearance of third-party dependencies.**  
**Do not silently waive unresolved redistribution rights.**

Related:

- [f13-3-pilot-readiness-report.md](f13-3-pilot-readiness-report.md)
- [f13-owner-decisions-and-pilot-readiness.md](f13-owner-decisions-and-pilot-readiness.md)
- [f13-2c-final-owner-review.md](f13-2c-final-owner-review.md)
- [../pilot/f13-independent-user-pilot-runbook.md](../pilot/f13-independent-user-pilot-runbook.md)
- [../owner-release-decision-checklist.md](../owner-release-decision-checklist.md)

## Candidate identity (for decisions F–G)

| Field | Value |
| --- | --- |
| Package path | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| Package SHA-256 | `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` |
| Package size / entries | 696275 bytes / 434 |
| Metadata | `private: true`, `license: Apache-2.0`, unpublished |
| Source candidate | `.local/release-export/candidate` |
| Source contentManifestSha256 | `a1ae2efe8296616fac63d132cf274876bc2483dca86516e2d21a9777a13b9d24` |
| Source copied files | 645 |
| Export status | `NOT_READY_FOR_PUBLICATION` |
| Pilot package status | `READY_FOR_LIMITED_INDEPENDENT_PILOT` |
| Supersedes F13.2 package SHA | `9997d8414d2a31666f48e10d0231d00413d3fc0ddafa7b93ed566aea5a44926e` |

If package identity changes, prior G/I approvals do **not** transfer automatically.

---

## Recorded owner declarations (2026-12-06)

1. Personal project, independent of employment obligations.
2. No confidential/proprietary employer or client source directly copied into the product.
3. No other authors/co-owners of the first-party product, according to the owner's knowledge.
4. Linux-only verification acceptable for initial alpha.
5. Independent pilot distribution authorized after applicable blockers close.
6. Public publication is **NOT** authorized.

---

## A. Apache-2.0 — APPROVED

- [x] APPROVE Apache-2.0 as the public license

Owner / 2026-12-06

---

## B. First-party ownership — OWNER_CONFIRMED

- [x] OWNER_CONFIRMED (declarations 1–3; subject to contradictory provenance evidence)

Owner / 2026-12-06

---

## C. Third-party notices / redistribution — APPROVED (limited pilot)

**Status:** APPROVED for the limited independent pilot of the pinned npm package.  
**Scope:** Documented licenses and attribution accepted for the limited pilot, **subject to resolving any outstanding rights affecting distributed material**.  
**Not waived:** Full SBOM depth; future Roslyn binary redistribution; formal legal opinion; adapted-snippet inventory completeness for publication.

- [x] ACCEPT notice/attribution plan for Apache-2.0 + runtime deps + Roslyn source-build-only (limited pilot)
- [ ] REQUIRE additional NOTICE/SBOM work before any distribution
- [ ] DEFER

Owner / 2026-12-06

---

## D. Heuristic residual risk — ACKNOWLEDGED

**Status:** ACKNOWLEDGED — 55 heuristic findings documented; **0** confirmed secrets; heuristics ≠ proof.

- [x] ACKNOWLEDGE heuristics ≠ proof; accept residual risk for this candidate
- [ ] REQUIRE additional manual secret review before any distribution
- [ ] DEFER

Owner / 2026-12-06

---

## E. Residual private markers — ACCEPTED (npm package)

**Status:** ACCEPTED for distribution of the **verified npm package** (marker/test files absent from tarball). Source-export detector markers remain internal.

- [x] ACCEPT residual detector/test marker risk as mitigated for npm package pilot distribution
- [ ] REQUIRE further redaction before any distribution
- [ ] DEFER

Owner / 2026-12-06

---

## F. Sanitized source candidate — APPROVED INTERNAL USE ONLY

**Status:** APPROVED for **INTERNAL USE ONLY**. Do **not** distribute the source candidate to pilot participants.

- [x] APPROVE this source candidate for internal use only
- [ ] REJECT
- [ ] DEFER

Owner / 2026-12-06

---

## G. Package checksum — APPROVED (limited pilot)

**Status:** APPROVED for the limited independent pilot under SHA `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`.

- [x] APPROVE this package checksum as the internal release candidate / limited pilot package
- [ ] REJECT — require rebuild
- [ ] DEFER

Owner / 2026-12-06

---

## H. Linux-only verification — APPROVED

- [x] ACCEPT Linux-only + PARTIAL claims for alpha messaging
- [x] ACKNOWLEDGE hardened V26 absolute/traversal report-path rejection

Owner / 2026-12-06

---

## I. Independent pilot distribution — AUTHORIZED

**Status:** AUTHORIZED for limited independent pilot distribution/contact of the pinned npm package only (B–H satisfied).  
**Separate from publication (J).** Source candidate must not be distributed.

- [x] AUTHORIZE F13.3 independent pilot distribution/contact under SHA `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`
- [ ] DEFER pilot
- [ ] REJECT

Owner / 2026-12-06

---

## J. Public publication — AUTHORIZED (F13.4b)

- [ ] AUTHORIZE F13.4 public publication steps
- [x] DEFER (explicit: publication not authorized)
- [ ] REJECT

Owner / 2026-12-06

---

## Decision rollup

| ID | Status |
| --- | --- |
| A | **APPROVED** |
| B | **OWNER_CONFIRMED** |
| C | **APPROVED** (limited pilot; subject to outstanding rights on distributed material) |
| D | **ACKNOWLEDGED** |
| E | **ACCEPTED** (npm package) |
| F | **APPROVED — INTERNAL USE ONLY** |
| G | **APPROVED** (limited pilot package) |
| H | **APPROVED** |
| I | **AUTHORIZED** |
| J | **AUTHORIZED** (GitHub done; npm pending auth) |

**Package pilot status:** `READY_FOR_LIMITED_INDEPENDENT_PILOT`  
**Publication readiness:** `NOT_READY_FOR_PUBLICATION`  
**Evaluation status:** `AWAITING_INDEPENDENT_PARTICIPANTS` (0 completed independent evaluations)


---

## F13.4a public preparation note

Public alpha candidate `0.1.0-alpha.1` prepared under `.local/public-release/`.
**Decision J remains NOT AUTHORIZED.** Final publication checklist: [f13-4a-public-release-readiness.md](f13-4a-public-release-readiness.md).
Pilot exit criterion unmet (0 evaluations); deferral until after public alpha is **proposed**, not auto-approved.


### F13.4b Decision J execution record

- Copyright holder: **Stefan Đurić**
- DCO: APPROVED
- Pilot: deferred until after public alpha
- SBOM: basic
- GitHub: published `stefandjuric/fullstack-sync-ai-public` @ `e24308c09aa8a8bc2fe45269f33b09094f59bcef`
- npm: pending authentication (`npm login`)
- Announcements: approved after successful release; not sent this session
