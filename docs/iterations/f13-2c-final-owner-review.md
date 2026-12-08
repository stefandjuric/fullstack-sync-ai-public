# F13.2c — Final Owner Review Evidence

**Iteration verdict:** COMPLETE (evidence review only; no new implementation)  
**Architect context:** F13.2b accepted at report level; Apache-2.0 approved (Decision A); B–J remain PENDING  
**Public release verdict:** NOT_READY_FOR_PUBLICATION  
**Recommended next step:** Owner answers the direct questions below; do not start F13.3 without Decision I  
**Date:** 2026-12-06  
**Not legal clearance.** This document does not approve decisions B–J on behalf of the owner.

## Repository identity (verified)

| Field | Value |
| --- | --- |
| Path | `/home/devuser/Desktop/fullstack-sync-ai` |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| Working tree | Dirty — uncommitted F1–F13.2b work **preserved** (no commit/push) |
| Remote | PRIVATE |
| Candidate package | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| Package SHA-256 (re-verified) | `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` |
| Package size / entries | 696275 bytes / 434 |
| Source candidate | `.local/release-export/candidate` |
| Source contentManifestSha256 (re-verified) | `a1ae2efe8296616fac63d132cf274876bc2483dca86516e2d21a9777a13b9d24` |
| Source files / bytes | 645 / 6030121 |
| Export status | `NOT_READY_FOR_PUBLICATION` |
| License status | `APACHE_2_0_APPLIED_PUBLICATION_PENDING` |
| Package metadata | `license: Apache-2.0`, `private: true`, unpublished |

Artifacts were **not rebuilt**. Checksums and package contents were inspected in place.

Related F13.2b evidence reused:

- [f13-2b-final-license-and-owner-gate.md](f13-2b-final-license-and-owner-gate.md)
- [f13-2b-provenance-and-redistribution.md](f13-2b-provenance-and-redistribution.md)
- [f13-2b-sanitization-findings.md](f13-2b-sanitization-findings.md)
- [f13-2b-owner-decision-form.md](f13-2b-owner-decision-form.md)
- [f13-2b-release-evaluation.json](f13-2b-release-evaluation.json)
- `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`
- [../roadmap/open-source-release-blockers.json](../roadmap/open-source-release-blockers.json)
- [../architecture/open-source-release-export-policy.md](../architecture/open-source-release-export-policy.md)

---

## Task 1 — Ownership evidence

### First-party source ownership evidence

- Product tree under `apps/*`, `packages/*`, `tools/csharp-analyzer`, `tools/release-export`, allowlisted fixtures/examples is presented as first-party FullStack Sync AI material and stamped `Apache-2.0` after Decision A.
- `NOTICE` deliberately **does not invent** a personal or corporate copyright holder name; it states ownership confirmation is Decision B.
- Local git history reachable here shows a single author string: `Stefan Djuric <oss-maintainer@example.com>` (14 commits on `--all` shortlog). That is **contributor identity evidence only**, not proof of sole copyright ownership or assignment rights.

### Known contributors

| Evidence | Observation |
| --- | --- |
| `git shortlog -sn --all` | `Stefan Djuric` only |
| Unique `Author` emails in log | one address |
| CLA / DCO | **None in force** (`CONTRIBUTING.md` states inbound licensing is an owner decision) |

Absence of additional git authors is **not** ownership clearance.

### Copied or adapted third-party source

- No cleared inventory of copied/adapted third-party **snippets** (beyond declared dependencies) exists in provenance docs or `THIRD_PARTY_NOTICES.md`.
- Do **not** infer “none exist” from missing inventory.

### Generated source and provenance

| Class | Evidence | In npm preview? |
| --- | --- | --- |
| Compiled JS under `dist/` | Preview ships built `package/dist/**` | Yes |
| Roslyn `bin`/`obj` | Excluded from source export; DLLs not in npm tarball | No |
| Staging under `.local/` | Observational `LOCAL_SNAPSHOT`; excluded | No |

### Potential employer or client-owned material

- **No in-repo evidence** of employment contract, client assignment, or work-for-hire terms.
- Historical private-evaluation path markers and excluded `*synprivx*` example names indicate prior private evaluation work; content under those excluded paths is **not** asserted cleared for public redistribution.
- Owner must confirm whether any employer/client assignment or confidential-contract restriction applies.

### Fixture provenance

- Allowlisted fixtures/examples are **intended** synthetic (`CONTRIBUTING.md`, provenance report, export classifications `PUBLIC_SYNTHETIC_FIXTURE`).
- Intent ≠ confirmation. Owner must confirm no private customer code remains in the public candidate set.

### Unresolved ownership questions (owner must answer)

1. Who is the copyright holder (individual and/or entity) to name for Apache-2.0 NOTICE / attribution?
2. Does any employer or client assignment restrict open-source release of this tree?
3. Do any confidential-contract terms forbid redistribution of any included fixture, example, doc, or tool marker content?
4. Confirm allowlisted fixtures/examples contain no private customer/application code.
5. Confirm there is no uncleared copied/adapted third-party snippet requiring separate license/notice beyond declared deps.
6. Choose inbound contributor terms for any future public repo: CLA, DCO, or inbound=outbound (none currently in force).

---

## Task 2 — Dependency and redistribution evidence

### Direct runtime dependency license metadata (local manifests)

| Package | Version observed | Manifest license field | Redistributed how |
| --- | --- | --- | --- |
| `typescript` | 5.9.3 | Apache-2.0 | Installed separately from registry at `npm install` |
| `@modelcontextprotocol/server` | 2.4.0 (as recorded in NOTICE / F13.2b) | Apache-2.0 | Installed separately |
| `zod` | 4.6.7 | MIT | Installed separately |
| `ts-morph` | 28.0.0 | MIT | Installed separately |

Preview `package.json` declares these four runtime dependencies; the tarball does **not** vendor their source trees. Full license texts accompany installed dependency trees after install.

### Transitive dependencies

- No CycloneDX/SPDX **SBOM** file is present in the repo or npm candidate (`tar` search negative; F11.1 noted full transitive SBOM not generated).
- Transitive license closure is therefore **incomplete evidence**. Treat SBOM as optional/required follow-up under Decision C — not as cleared.

### Attribution / NOTICE sufficiency (evidence only)

| Artifact | Present in source candidate | Present in npm tarball |
| --- | --- | --- |
| `LICENSE` (Apache-2.0 official text) | Yes | Yes (`package/LICENSE`) |
| `NOTICE` | Yes | Yes |
| `THIRD_PARTY_NOTICES.md` | Yes | Yes |

NOTICE attributes the four runtime deps and states Roslyn/NuGet packages are build-time / source-build, not bundled in the npm preview. **This is attribution for review, not a compatibility opinion or legal clearance.**

### Roslyn source-build-only policy (actual)

1. Source export includes `tools/csharp-analyzer` sources; excludes `**/bin/**` and `**/obj/**`.
2. npm preview does **not** include Roslyn DLLs or `tools/`.
3. Consumer builds with .NET SDK ≥ 8 or sets `FSSYNC_CSHARP_ANALYZER` to a local DLL.
4. Any future prebuilt binary redistribution needs separate owner Decision C + notices.

### Unknown / incompatible license metadata

- No `UNAPPROVED_LICENSE` finding remains after Decision A + LICENSE/NOTICE (audit after: 0).
- No affirmative scan proved all transitive npm/NuGet licenses compatible; unknown transitive metadata remains a Decision C residual.

### Inbound contributor terms

- `CONTRIBUTING.md`: **No CLA in force**; inbound terms undecided.
- Blocks clean public contribution governance until owner chooses CLA / DCO / inbound=outbound.

---

## Task 3 — Sanitization evidence

Live internal audit totals (`.local/release-export/candidate` manifest): **107** classified findings. **Zero confirmed secrets.** Heuristics ≠ proof.

| Group | Count | Safe refs (no values) | Classification | Harmless / unresolved | In public source candidate? | In npm candidate? | Recommended owner decision |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G1 Synthetic heuristic detector fixtures | **55** | Test files under `apps/mcp-server/src/*.test.ts`, `packages/{context,core,docs,react-analyzer,retrieval}/src/*.test.ts`, `tools/release-export/release-export.test.ts` (18 unique paths; all in candidate) | `HEURISTIC_SECRET_INDICATOR` | Classified as detector/regression tokens; **unresolved as proof of absence** | Yes (tests) | **No** (no `*.test.js` packed) | Decision **D**: ACKNOWLEDGE residual risk **or** REQUIRE manual secret review |
| G2 Intentional private-marker detector/policy | **34** findings / 18 unique paths | In candidate (9): `tools/release-export/{policy.v1.json,src/{classify,sensitive,validate}.ts,release-export.test.ts,sanitization-classification-report.md,frozen-verification-manifest.json}`, `scripts/pack-preview.mjs`, `docs/iterations/f13-2b-sanitization-findings.md`. Excluded (9): `packages/docs/examples/*synprivx*` | `PRIVATE_PROJECT_MATERIAL` | Detector/policy markers justified for fail-closed export; excluded private-named examples stay out of candidate — **residual discoverability of marker strings in source export** | Partially (detector/policy yes; `*synprivx*` examples no) | **No** (pack script/tests/tools not in npm tarball; npm has no those marker files) | Decision **E**: ACCEPT mitigated residual **or** REQUIRE further redaction |
| G3 Synthetic absolute developer paths | **12** | `packages/context/src/{compact,context,snippets}.test.ts`, `packages/core/src/{api-graph,chunks}.test.ts`, `tools/release-export/{release-export.test.ts,sanitization-classification-report.md}` | `ABSOLUTE_DEVELOPER_PATH` | `/home/alice`-style fixtures for path redaction/containment; synthetic | Yes | **No** | Covered by Decision **E** |
| G4 Observational excluded roots / sentinels | **6** (2+2+1+1) | `node_modules`, `fixtures/valid-project/fssync-report.json`, `.prettierignore`, `fixtures/test-execution-isolation/credential-sentinel.env`, `.local`, `.git` | `UNKNOWN_CONTENT` / `HUMAN_REVIEW_REQUIRED` / `LOCAL_SNAPSHOT` / `GIT_HISTORY` | Observed on walk; **excluded** from candidate copy | No | No | Residual process risk under **D/E**; do not treat as shipped content |
| G5 License | **0** `UNAPPROVED_LICENSE` | `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md` | Resolved for Decision A; publication still pending B–J | Apache-2.0 applied | Yes | Yes | A done; **J** still blocks publication |

**Do not weaken scanners.** Detector markers were retained intentionally in F13.2b.

---

## Task 4 — Final candidate approval evidence

### Checksums (re-verified this session; no rebuild)

| Artifact | Expected | Observed |
| --- | --- | --- |
| npm preview SHA-256 | `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` | **Match** |
| Size / entries | 696275 / 434 | **Match** |
| Source `contentManifestSha256` | `a1ae2efe8296616fac63d132cf274876bc2483dca86516e2d21a9777a13b9d24` | **Match** (public + internal manifests) |
| Source files / bytes | 645 / 6030121 | **Match** |

### Package contains (inspected via `tar`)

| Requirement | Evidence |
| --- | --- |
| `LICENSE` | `package/LICENSE` |
| Required attribution | `package/NOTICE`, `package/THIRD_PARTY_NOTICES.md` |
| V26 safety correction | `package/dist/cli/lifecycle/paths.js` implements project-root containment; help text documents absolute/traversal rejection; F13.2b disposable install: absolute + traversal `--output` → exit 2, no outside write |
| Eight CLI commands | Help lists: `init`, `doctor`, `scan`, `status`, `refresh`, `explain`, `impact`, `mcp` |
| Nineteen MCP tools | `PRODUCTION_TOOL_NAMES` length **19**; `fssyncDistribution.mcpProductionTools: 19` |
| No enabled controlled execution engine | `controlledExecution: DISABLED_FOR_PUBLIC_ALPHA`; `test-execution/execute` **absent**; passive modules only; exports `./passive-execution` |
| `private: true` / unpublished | Confirmed in packaged `package.json` |

### Reused installed-package evidence (F13.2b; not rerun)

Disposable install with `--ignore-scripts`: CLI `0.1.0-preview.1`; eight commands; MCP tools/list = 19; passive `get_documentation_status` after refresh; controlled execution disabled; no unintended outside writes. Full F11.6 campaign not rerun.

Owner Decisions **F** (source candidate) and **G** (package checksum) remain PENDING.

---

## Task 5 — Owner decision summary (B–J)

Decision **A** is already **APPROVED** (Apache-2.0). This section does **not** mark B–J approved.

### B — Source ownership / provenance

| Field | Content |
| --- | --- |
| What is being approved | Confirmation that copyright/assignment permits Apache-2.0 open-source release of the candidate tree (and naming of copyright holder) |
| Evidence | First-party layout; single git author string; NOTICE without invented holder; fixtures *intended* synthetic; no CLA |
| Remaining uncertainty | Employer/client assignment; confidential contracts; uncleared adapted snippets; exact legal holder |
| Recommended decision | CONFIRM ownership/assignment **or** DEFER all external distribution |
| Blocks pilot? | **Yes** (recommended gate before I) |
| Blocks public publication? | **Yes** |

### C — Third-party notices / redistribution

| Field | Content |
| --- | --- |
| What is being approved | NOTICE/THIRD_PARTY_NOTICES plan; runtime dep attribution; Roslyn source-build-only; optional SBOM depth |
| Evidence | Local manifest licenses for four runtime deps; NOTICE in source + npm; Roslyn DLLs absent from npm; no SBOM |
| Remaining uncertainty | Transitive npm/NuGet closure; future binary redistribution; fixture final confirmation |
| Recommended decision | ACCEPT notice plan for internal RC / pilot prep **or** REQUIRE SBOM/additional NOTICE before any external handoff |
| Blocks pilot? | **Owner choice** (recommended resolve before I) |
| Blocks public publication? | **Yes** until accepted or deepened as owner requires |

### D — Heuristic acknowledgement

| Field | Content |
| --- | --- |
| What is being approved | Acknowledgement that 55 heuristic hits ≠ proof of no secrets; accept residual risk or require manual review |
| Evidence | 55 `HEURISTIC_SECRET_INDICATOR` in tests; 0 confirmed sensitive; all heuristic paths in source candidate tests; none in npm tarball |
| Remaining uncertainty | Undetected secrets outside heuristic patterns |
| Recommended decision | ACKNOWLEDGE residual risk for this candidate **or** REQUIRE additional manual secret review |
| Blocks pilot? | **Yes** (recommended) |
| Blocks public publication? | **Yes** |

### E — Residual private / path references

| Field | Content |
| --- | --- |
| What is being approved | Acceptance of intentional detector markers + synthetic absolute paths + excluded historical private-named examples |
| Evidence | 34 private-material findings (9 detector/policy paths in candidate; 9 `*synprivx*` examples excluded); 12 synthetic absolute paths; scanners not weakened |
| Remaining uncertainty | Marker strings remain discoverable in source export tooling/docs |
| Recommended decision | ACCEPT mitigated residual for internal RC **or** REQUIRE further redaction |
| Blocks pilot? | **Yes** (recommended) |
| Blocks public publication? | **Yes** |

### F — Sanitized source candidate

| Field | Content |
| --- | --- |
| What is being approved | Internal use of `.local/release-export/candidate` at contentManifestSha256 `a1ae2efe…13b9d24` |
| Evidence | 645 files / 6030121 bytes; package closure complete; LICENSE/NOTICE present; export `NOT_READY_FOR_PUBLICATION`; `humanReviewRequired: true` |
| Remaining uncertainty | Subject to B–E |
| Recommended decision | APPROVE for **internal use only** after B–E as owner requires |
| Blocks pilot? | **Yes** if pilot ships from this source tree |
| Blocks public publication? | **Yes** |

### G — Package checksum

| Field | Content |
| --- | --- |
| What is being approved | Internal RC identity: SHA-256 `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` |
| Evidence | Re-verified tarball; Apache-2.0 + private; LICENSE/NOTICE; V26 paths; 8 CLI cmds; 19 MCP tools; execution disabled |
| Remaining uncertainty | Subject to F and H |
| Recommended decision | APPROVE as internal RC checksum **or** REJECT/rebuild |
| Blocks pilot? | **Yes** (pilot must pin this SHA) |
| Blocks public publication? | **Yes** |

### H — Linux-only verification / limitations

| Field | Content |
| --- | --- |
| What is being approved | Alpha messaging: Linux x86_64 verified; CLEAN_ENVIRONMENT_PARTIAL; no Windows/macOS verified claim; planning/generation EXPERIMENTAL; execution DISABLED; V26 hardened |
| Evidence | F11.6 + F13.2b targeted install (reused); V26 packaged |
| Remaining uncertainty | Other OS behavior unknown |
| Recommended decision | ACCEPT Linux-only + PARTIAL claims **or** REQUIRE more OS verification |
| Blocks pilot? | **Messaging gate** (recommended before I) |
| Blocks public publication? | **Yes** for honest public claims |

### I — Independent pilot distribution

| Field | Content |
| --- | --- |
| What is being approved | Authorization to contact/distribute to independent pilot developers under package SHA `029d596a…7866` |
| Evidence | Pilot runbook exists; technical candidate regenerated; A approved; B–H still PENDING |
| Remaining uncertainty | Depends on B–H; still not public publication |
| Recommended decision | AUTHORIZE only after required upstream decisions **or** DEFER/REJECT |
| Blocks pilot? | **This is the pilot gate** |
| Blocks public publication? | Separate — I does not authorize J |

### J — Public publication

| Field | Content |
| --- | --- |
| What is being approved | Visibility change, npm publish, GitHub release, public outreach |
| Evidence | Remote PRIVATE; `private: true`; export `NOT_READY_FOR_PUBLICATION`; name unpublished (historical 404) |
| Remaining uncertainty | All prior gates + launch steps |
| Recommended decision | DEFER until B–I cleared and explicit F13.4 authorization list provided |
| Blocks pilot? | No (pilot ≠ publish) |
| Blocks public publication? | **Yes — hard block** |

---

## Questions requiring a direct owner answer

Only the owner can answer these. No defaults are approvals.

1. **Copyright holder:** What exact name/entity should appear as copyright holder for NOTICE / Apache-2.0 attribution?
2. **Assignment:** Does any employer or client own or restrict rights in this codebase such that open-source release is not permitted?
3. **Confidential contracts:** Is any included candidate content (including fixtures/examples) barred from redistribution by confidentiality terms?
4. **Fixtures/examples:** Do you confirm allowlisted fixtures/examples contain no private customer/application source?
5. **Adapted code:** Are you aware of any copied/adapted third-party snippets needing notices beyond the four runtime deps + Roslyn build-time policy?
6. **Inbound terms:** CLA, DCO, or inbound=outbound for future public contributions?
7. **NOTICE/SBOM (C):** Accept current NOTICE plan for pilot prep, or require SBOM/deeper attribution first?
8. **Roslyn binaries (C):** Confirm source-build-only for alpha, or authorize a different binary redistribution policy?
9. **Heuristics (D):** Acknowledge residual secret-detection risk for this candidate, or require additional manual secret review before any distribution?
10. **Residual markers (E):** Accept intentional detector/test markers and synthetic paths as mitigated, or require further redaction?
11. **Source candidate (F):** Approve contentManifestSha256 `a1ae2efe8296616fac63d132cf274876bc2483dca86516e2d21a9777a13b9d24` for internal use only?
12. **Package (G):** Approve package SHA-256 `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` as the internal RC?
13. **Platform claims (H):** Accept Linux-only + PARTIAL clean-env + EXPERIMENTAL planning/generation + DISABLED execution + hardened V26 for alpha messaging?
14. **Pilot (I):** Authorize F13.3 independent pilot contact/distribution under that SHA, defer, or reject?
15. **Publication (J):** Explicitly defer or reject public publication for now? (Do not authorize F13.4 without a written step list.)

Executable checkboxes: [f13-2b-owner-decision-form.md](f13-2b-owner-decision-form.md) (updated with F13.2c evidence pointer; statuses unchanged except evidence fixes).

---

## Constraints honored

- No new features, analyzer campaigns, target app builds/tests, new dependencies, external AI, outreach, pilot distribution, commits/pushes, visibility changes, or npm publish
- `private: true` retained
- Existing uncommitted work preserved
- Stop for owner review

## Recommended architect posture

**ACCEPT_F13_2C_OWNER_EVIDENCE_REVIEW_AND_STOP**

Technical Apache-2.0 application and internal RC checksums are evidenced. Publication and pilot remain owner-gated on B–J.
