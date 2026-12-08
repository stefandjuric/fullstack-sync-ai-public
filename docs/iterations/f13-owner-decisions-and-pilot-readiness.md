# F13 — Owner decisions and pilot readiness

**Superseded for operational status by:** [f13-3-pilot-readiness-report.md](f13-3-pilot-readiness-report.md) (C–G approved; I AUTHORIZED; package READY_FOR_LIMITED_INDEPENDENT_PILOT; evaluation AWAITING_INDEPENDENT_PARTICIPANTS).  
This document retains the pre-approval evidence narrative.

**Iteration verdict (historical):** OWNER_DECISIONS_RECORDED — C–G were pending at write time; **now closed in F13.3**  
**Architect context:** F13.2c accepted at report level; no further general release-readiness campaign required  
**Date:** 2026-12-06  
**Public release verdict:** NOT_READY_FOR_PUBLICATION  
**Pilot execution (current):** AUTHORIZED for pinned npm package; awaiting independent participants

**Not legal clearance.** Owner declarations are not independent legal clearance or ownership of third-party dependencies.

## Repository / candidate identity (re-verified; no rebuild)

| Field | Value |
| --- | --- |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| Working tree | Dirty — uncommitted F1–F13.2c work **preserved** |
| Remote | PRIVATE |
| Package | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| Package SHA-256 | `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` |
| Package size / entries | 696275 bytes / 434 |
| Source contentManifestSha256 | `a1ae2efe8296616fac63d132cf274876bc2483dca86516e2d21a9777a13b9d24` |
| Source files | 645 |
| License / privacy | Apache-2.0; `private: true`; unpublished |
| Surface | 8 CLI commands; 19 MCP tools; controlled execution DISABLED_FOR_PUBLIC_ALPHA |

Related: [f13-2b-owner-decision-form.md](f13-2b-owner-decision-form.md), [f13-2c-final-owner-review.md](f13-2c-final-owner-review.md), [f13-2b-provenance-and-redistribution.md](f13-2b-provenance-and-redistribution.md), [f13-2b-sanitization-findings.md](f13-2b-sanitization-findings.md), [../pilot/f13-independent-user-pilot-runbook.md](../pilot/f13-independent-user-pilot-runbook.md), [../roadmap/open-source-release-blockers.json](../roadmap/open-source-release-blockers.json).

---

## 1. Recorded owner declarations

| # | Declaration |
| --- | --- |
| 1 | FullStack Sync AI was developed as a personal project, independently of employment obligations. |
| 2 | No confidential or proprietary source code from previous employers or clients was directly copied into the product. |
| 3 | No other authors or co-owners hold ownership rights over the first-party product, according to the owner's knowledge. |
| 4 | Linux-only verification is acceptable for the initial alpha release. |
| 5 | Distribution to independent pilot developers is authorized after all remaining applicable blockers are closed. |
| 6 | Public publication is **NOT** authorized. |

Distinction preserved:

| Layer | Meaning |
| --- | --- |
| Owner declarations | Personal statements recorded above |
| Verified technical evidence | Checksums, package contents, export audit classifications, dependency manifest license fields |
| Unresolved legal questions | Exact NOTICE copyright-holder display string; inbound CLA/DCO; transitive SBOM depth; adapted-snippet inventory; formal legal opinion |

---

## 2. Decision status

| ID | Status | Notes |
| --- | --- | --- |
| A | **APPROVED** | Apache-2.0 applied |
| B | **OWNER_CONFIRMED** | Declarations 1–3; subject to unresolved contradictory provenance evidence |
| C | **PENDING** | Not approved on behalf of the owner |
| D | **PENDING** | Not approved on behalf of the owner |
| E | **PENDING** | Not approved on behalf of the owner |
| F | **PENDING** | Not approved on behalf of the owner |
| G | **PENDING** | Not approved on behalf of the owner |
| H | **APPROVED** | Declaration 4 — Linux-only + documented limitations |
| I | **CONDITIONALLY_APPROVED** | Declaration 5 — effective only after required B–H gates; C–G still open ⇒ not executable |
| J | **PENDING** | Declaration 6 — publication not authorized |

---

## 3. Remaining C–G evidence and recommendations

### C — Third-party notices / redistribution

**Verified technical evidence (reused F13.2b/F13.2c):**

- Runtime deps (declared, not vendored): `typescript@5.9.3` Apache-2.0; `@modelcontextprotocol/server@2.4.0` Apache-2.0; `zod@4.6.7` MIT; `ts-morph@28.0.0` MIT — from local manifests; attributed in `NOTICE` / `THIRD_PARTY_NOTICES.md` (present in source candidate and npm package).
- Unresolved attribution obligations beyond preserving upstream notices at install: none identified for the four declared runtime deps at local-manifest depth.
- **Roslyn policy (actual):** source-build-only for alpha. Source export includes `tools/csharp-analyzer` sources and excludes `bin`/`obj`. npm preview contains **no** Roslyn DLLs / `tools/`. Consumer builds with .NET SDK ≥ 8 or sets `FSSYNC_CSHARP_ANALYZER`. Future prebuilt binary redistribution needs a separate Decision C update.
- **SBOM:** No CycloneDX/SPDX SBOM in repo or package. Treat as **optional improvement** for private independent pilot, not a hard technical blocker by itself. Full transitive npm/NuGet closure remains incomplete evidence.
- **Copied/adapted third-party source:** no cleared snippet inventory beyond declared dependencies — residual uncertainty for the owner (not auto-cleared by missing inventory).

**Recommendation:** ACCEPT current NOTICE plan + Roslyn source-build-only for private pilot prep; treat SBOM as follow-up before public publication (J), not as an automatic pilot blocker unless the owner requires it.

### D — Heuristic acknowledgement

| Metric | Value |
| --- | --- |
| Live audit findings (total) | **107** |
| `HEURISTIC_SECRET_INDICATOR` | **55** findings / **18** unique paths |
| Confirmed secrets | **0** |
| In source candidate | Yes (test/report detector fixtures) |
| In npm package | **No** |

Difference vs total scanner findings: **107** includes observational / excluded walk hits (`LOCAL_SNAPSHOT` 1, `UNKNOWN_CONTENT` 2, `GIT_HISTORY` 1, `HUMAN_REVIEW_REQUIRED` 2, plus 9 excluded `*synprivx*` private-material paths) that are **not** shipped in the candidate copy or npm package. Heuristic hits are synthetic detector regression tokens — **not** proof of absence of undetected secrets.

**Recommendation:** ACKNOWLEDGE residual risk for this candidate (heuristics ≠ proof). Do not weaken scanners.

### E — Residual private / path references

| Group | Findings | In source candidate | In npm package |
| --- | --- | --- | --- |
| `PRIVATE_PROJECT_MATERIAL` | 34 / 18 unique paths | 9 detector/policy paths | **No** |
| Excluded `*synprivx*` examples | (subset of 34) | **No** (9 paths excluded) | **No** |
| `ABSOLUTE_DEVELOPER_PATH` | 12 / 7 unique paths | Yes (synthetic `/home/alice`-style) | **No** |
| Observational excluded roots | 6 | No | No |

Synthetic detector examples and policy markers are intentional fail-closed content. Historical private-named examples remain excluded. No unresolved **confirmed** sensitive findings; residual risk is discoverability of marker strings in source-export tooling/docs and undetected material outside heuristics.

**Recommendation:** ACCEPT mitigated residual for internal RC / pilot prep of the **npm** candidate (markers absent from package).

### F — Source candidate

Checksum `a1ae2efe8296616fac63d132cf274876bc2483dca86516e2d21a9777a13b9d24` **unchanged**. Export status `NOT_READY_FOR_PUBLICATION`; `humanReviewRequired: true`; package closure complete; LICENSE/NOTICE present.

**Recommendation:** APPROVE for **internal use only** after C–E as the owner requires.

### G — Package checksum

SHA-256 `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` **unchanged** (696275 bytes / 434 entries). Identity matches F13.2b/F13.2c. Contains LICENSE/NOTICE, V26 containment, 8 CLI commands, 19 MCP tools, execution disabled, `private: true`.

**Recommendation:** APPROVE as the internal RC checksum and pin for any future F13.3 distribution.

---

## 4. Genuine unresolved blockers

1. **Owner decisions C, D, E, F, G** still PENDING (hard gates before I becomes effective).
2. **I not yet executable** despite CONDITIONALLY_APPROVED — C–G open.
3. **J / public publication** not authorized (`private: true`, remote PRIVATE, export `NOT_READY_FOR_PUBLICATION`).
4. **Residual process:** `humanReviewRequired: true`; optional SBOM; undecided inbound contributor terms; NOTICE copyright-holder display name unset (B confirmed without inventing a name).
5. No confirmed secrets; no contradictory provenance evidence found in-repo — but declarations ≠ legal opinion.

---

## 5. F13.3 pilot readiness

| Item | Status |
| --- | --- |
| Verified candidate pinned | Yes (checksum above) |
| Pilot runbook prepared | Yes — [../pilot/f13-independent-user-pilot-runbook.md](../pilot/f13-independent-user-pilot-runbook.md) |
| Install / MCP / workflow / feedback / privacy | Documented |
| Contact or distribution performed | **No** |
| Ready to execute outreach | **No** — awaiting C–G |

Pilot must evaluate genuine developer usefulness, not merely successful installation.

---

## 6. Exact remaining owner approvals

Owner must still decide:

- **C** — ACCEPT notice/Roslyn source-build plan **or** REQUIRE SBOM/deeper work  
- **D** — ACKNOWLEDGE heuristic residual risk **or** REQUIRE manual secret review  
- **E** — ACCEPT mitigated residual markers/paths **or** REQUIRE further redaction  
- **F** — APPROVE source candidate `a1ae2efe…9d24` for internal use **or** REJECT/DEFER  
- **G** — APPROVE package `029d596a…7866` as internal RC **or** REJECT/rebuild  

After C–G close, conditional **I** becomes effective for private pilot distribution only. **J** remains separately unauthorized.

---

## 7. Recommended next action

**Stop for final owner approval of C–G.**  
No rebuild. No outreach. No publication. Preserve `private: true`.

When C–G are approved consistently with the recommendations above, proceed to **F13.3** private independent-developer pilot using the pinned package SHA only.
