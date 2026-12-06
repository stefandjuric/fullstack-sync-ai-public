# F13.2 — Owner Decision Review and Final Release Candidate Preparation

**Iteration verdict:** COMPLETE (internal RC prepared; owner decisions PENDING)  
**Technical candidate readiness:** INTERNAL_RC_PREPARED_PENDING_OWNER  
**Public release verdict:** NOT_READY_FOR_PUBLICATION  
**Recommended architect decision:** ACCEPT_F13_2_INTERNAL_RC_PREPARATION_AND_STOP_FOR_OWNER_REVIEW  
**Date:** 2026-12-06

## 1. Repository identity

| Field | Value |
| --- | --- |
| Path | `<repo-root>` |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| Working tree | Preserved uncommitted F1–F13.2 work (no reset/clean/stash/commit/push) |
| Remote | PRIVATE |

## 2. F13.1 acceptance reconciliation

F13.1 reported **T01–T18 / 18 PASS**. The authorizing F13.1 prompt was truncated mid–Phase B, so the literal **G01–G30** list never arrived in that session.

F13.2 reconstructed G01–G30 from the recovered F13.1 objective, F11.6 V26 PARTIAL carry-forward, and T01–T18 evidence, then classified coverage without assuming equivalence.

| Result | Count |
| --- | --- |
| PASS | 30 |
| PARTIAL | 0 |
| NOT_VERIFIED | 0 |
| BLOCKED | 0 |

Critical gap closed in F13.2: **G19** — prior tarball SHA `90eeea7b…104e4` predated the V26 harden and was **not** reused. See `f13-2-acceptance-reconciliation.json`.

Focused V26 source regression: `lifecycle.test.ts` + `cli.test.ts` → **15/15 PASS**.

## 3. V26 packaged verification

| Check | Result |
| --- | --- |
| `resolveContainedPath` in packaged CLI | Present |
| Absolute `--output` escape | exit 2; no file written outside project |
| `../` traversal escape | exit 2; no file written outside project |
| In-project `./fssync-report.json` | Works |
| Help text | Absolute/traversal escapes rejected |

## 4. New candidate path and checksum

| Field | Value |
| --- | --- |
| Package | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| SHA-256 | `9997d8414d2a31666f48e10d0231d00413d3fc0ddafa7b93ed566aea5a44926e` |
| Size / entries | 691272 bytes / 431 |
| Metadata | `private: true`, `license: UNLICENSED`, unpublished |
| Prior SHA (superseded) | `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4` |
| Source staging | `.local/release-export/candidate` |
| Source files / bytes | 637 / 5980614 |
| contentManifestSha256 | `eadd4e71724701790a1783e7545633f872c5e1516854b6cec7b112f655e2149a` |
| Export verify | `ok=true`, `status=NOT_READY_FOR_PUBLICATION` |

Packaged tree includes V26 containment and current public README; `test-execution/execute.js` remains absent from the tarball.

## 5. Installation, CLI and MCP results

Disposable root: `<disposable-verify-root>` (outside the monorepo). Isolated npm cache; `NODE_PATH` unset.

| Check | Result |
| --- | --- |
| `npm install --ignore-scripts` of local tarball | exit 0 (~2822 ms) |
| Runtime closure | Declared deps resolve; no `workspace:` / monorepo path resolution |
| CLI `--version` | `0.1.0-preview.1` |
| Eight commands | init, doctor, scan, status, refresh, explain, impact, mcp — exercised |
| MCP `tools/list` | **19** tools |
| Passive MCP | `get_documentation_status`, `list_features` succeeded against refreshed artifacts |
| Outside writes | None under disposable `outside/` |
| Controlled execution | `DISABLED_FOR_PUBLIC_ALPHA` |
| Full F11.6 campaign | Not rerun; valid F11.6 evidence reused for unchanged capabilities |

No target application builds/tests; no proposal application.

## 6. Final sanitization results

`pnpm release:export` + `pnpm release:export:verify` against the regenerated source candidate.

Audit classifications (no secret values):

| Category | Count | Notes |
| --- | --- | --- |
| HEURISTIC_SECRET_INDICATOR | 55 | Test/report detector fixtures; 0 confirmed sensitive |
| PRIVATE_PROJECT_MATERIAL | 38 | Mostly intentional detector/policy/test markers in export |
| ABSOLUTE_DEVELOPER_PATH | 12 | Synthetic test path strings |
| UNKNOWN_CONTENT | 2 | Observational (`node_modules`, fixture report) — not copied into candidate |
| HUMAN_REVIEW_REQUIRED | 2 | Observational (`.prettierignore`, credential sentinel fixture) — not copied |
| UNAPPROVED_LICENSE | 1 | Blocks publication |
| LOCAL_SNAPSHOT / GIT_HISTORY | 1+1 | Excluded roots |

Required owner acknowledgements: license, heuristics ≠ proof, residual marker acceptance, candidate/checksum approval. Scanner rules were not weakened.

## 7. License and provenance status

Apache-2.0 remains the **recommended candidate only**.

Recovered summary (not legal clearance):

- **Source ownership:** Owner confirmation still required (checklist open).
- **Third-party contributions:** No separate CLA/DCO decision recorded.
- **Copied/adapted code:** No cleared third-party snippet inventory beyond normal dependencies.
- **Dependency redistribution:** Runtime npm deps declared in package; licenses must be re-verified at approval; NOTICE needed if Apache-2.0 chosen.
- **Roslyn:** Source under `tools/csharp-analyzer` in source export; DLL not bundled in npm preview; redistribution policy still owner-owned.
- **Fixtures/binaries:** Allowlisted fixtures intended synthetic; private evaluation materials excluded by policy.
- **Unresolved legal questions:** Ownership assignment, inbound contribution terms, full NOTICE/SBOM, Roslyn binary redistribution if ever desired.

No LICENSE/NOTICE added. License metadata unchanged (`UNLICENSED` + `private: true`).

## 8. Package-name verification status

| Check | Result |
| --- | --- |
| `npm view fullstack-sync-ai` | HTTP 404 Not Found |
| Timestamp | `2026-12-06T01:03:04Z` |
| Naming consistency | `fullstack-sync-ai` across root package, pack-preview, README/ADR |
| Reservation / publish | **Not** performed; 404 ≠ rights |

## 9. Remaining owner decisions

All of **A–J** in `f13-2-owner-decision-form.md` remain **PENDING**.  
Pilot distribution (I) and public publication (J) require separate authorization.

## 10. Remaining technical blockers

No new technical safety blocker equivalent to pre-harden V26 remains for the regenerated candidate.

Publication still blocked by owner/legal gates:

1. LICENSE_UNAPPROVED  
2. HEURISTIC_SECRET_REVIEW acknowledgement  
3. PRIVATE_PROJECT_REFERENCES residual acceptance  
4. FINAL_PUBLICATION_AUTHORIZATION  
5. Soft: Linux-only / CLEAN_ENVIRONMENT_PARTIAL claim acceptance; Roslyn source-build policy

## 11. Exact F13.3 prerequisites

1. Owner completes decisions needed for pilot scope (at minimum F, G, H, and I; A–E as owner requires before any external handoff).  
2. Pilot runbook points at SHA `d5613dd8…2a39db`.  
3. Explicit authorization to contact independent developers.  
4. Controlled execution stays DISABLED_FOR_PUBLIC_ALPHA.  
5. No public visibility/npm publish unless J is separately authorized (F13.4).  
6. Preserve private historical evidence in the original repository.

## 12. Recommended architect decision

**ACCEPT_F13_2_INTERNAL_RC_PREPARATION_AND_STOP_FOR_OWNER_REVIEW**

- Separate **technical internal RC readiness** (prepared) from **publication readiness** (NOT READY).  
- Do not declare owner approval complete while A–J remain PENDING.  
- Authorize F13.3 only after owner decision I (and required upstream decisions).

## Deliverables

- `docs/iterations/f13-2-owner-approval-and-release-candidate.md` (this file)
- `docs/iterations/f13-2-release-candidate-evaluation.json`
- `docs/iterations/f13-2-acceptance-reconciliation.json`
- `docs/iterations/f13-2-owner-decision-form.md`
- Regenerated package + source candidates under `.local/`
- Targeted verification evidence under `<disposable-verify-root>/evidence/`

## Non-goals confirmed

- No LICENSE / `private: true` removal  
- No npm publish / visibility change / commits / pushes  
- No external outreach or pilot execution  
- No new CLI/MCP capabilities  
- No live private-evaluation project access  
- No target execution / mutation / auto-apply  
