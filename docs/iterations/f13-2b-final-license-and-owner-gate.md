# F13.2b — Final License Application and Owner Gate Closure

**Iteration verdict:** COMPLETE (Apache-2.0 applied; internal RC regenerated; owner B–J PENDING)  
**Technical candidate readiness:** INTERNAL_RC_REGENERATED_PENDING_OWNER_B_J  
**Public release verdict:** NOT_READY_FOR_PUBLICATION  
**Recommended architect decision:** ACCEPT_F13_2B_LICENSE_APPLICATION_AND_STOP_FOR_OWNER_REVIEW  
**Date:** 2026-12-06

## 1. Repository identity

| Field | Value |
| --- | --- |
| Path | `<repo-root>` |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| Working tree | Preserved uncommitted F1–F13.2b work (no commit/push) |
| Remote | PRIVATE |

## 2. Architect / owner context recovered

- F13.2 internal RC preparation accepted at report level.
- Owner **explicitly approved Apache License 2.0** → Decision **A = APPROVED**.
- All other owner decisions remain pending unless independently authorized.
- Public `v0.1.0-alpha` remains **NOT_READY_FOR_PUBLICATION**.
- Prior candidate SHA `9997d841…44926e` superseded by this regeneration.

## 3. Provenance findings (concise)

See [f13-2b-provenance-and-redistribution.md](f13-2b-provenance-and-redistribution.md).

- First-party apps/packages/tools sources; synthetic fixtures intended.
- Runtime deps declared separately (local licenses: typescript + MCP Apache-2.0; zod + ts-morph MIT).
- Roslyn: source-build; DLLs not in npm preview; `bin`/`obj` excluded from source export.
- No cleared copied/adapted snippet inventory; ownership confirmation is Decision B.
- **No blocking provenance conflict prevented Apache-2.0 application to first-party materials.** Unresolved items remain owner B/C.

## 4. Apache-2.0 application status

| Item | Status |
| --- | --- |
| Official `LICENSE` text | Applied (`https://www.apache.org/licenses/LICENSE-2.0.txt`) |
| `NOTICE` + `THIRD_PARTY_NOTICES.md` | Added (no invented copyright holder name) |
| First-party `package.json` `license` | `Apache-2.0` (all workspace packages) |
| Preview pack stamp | `Apache-2.0` + `private: true` |
| LICENSE/NOTICE in tarball | Present |
| Export policy `licenseApproved` | `true` |
| Publication eligibility | Still `NOT_READY_FOR_PUBLICATION` |

## 5. Sanitization before/after

| Category | Before (F13.2) | After (F13.2b) |
| --- | --- | --- |
| HEURISTIC_SECRET_INDICATOR | 55 | 55 |
| PRIVATE_PROJECT_MATERIAL | 38 | 33 |
| ABSOLUTE_DEVELOPER_PATH | 12 | 12 |
| UNAPPROVED_LICENSE | 1 | 0 |
| Confirmed secrets | 0 | 0 |

Remediation: synthetic `Demo.Api` paths in `packages/retrieval/src/seed-discovery.test.ts`. Detector markers retained. Grouped report: [f13-2b-sanitization-findings.md](f13-2b-sanitization-findings.md).

## 6. Final candidate

| Field | Value |
| --- | --- |
| Package | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| SHA-256 | `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866` |
| Size / entries | 696275 bytes / 434 |
| Source contentManifestSha256 | `cd6fa029cc8eabe64c780fc267a86cc5cd4061e4b818081cb8c4246c34bbf54e` |
| Source files / bytes | 645 / 6030121 |
| Export verify | `ok=true`, `NOT_READY_FOR_PUBLICATION` |
| License status | `APACHE_2_0_APPLIED_PUBLICATION_PENDING` |

## 7. Installed-package verification (focused)

Disposable root outside monorepo; isolated npm cache; `NODE_PATH` unset.

| Check | Result |
| --- | --- |
| `npm install --ignore-scripts` | exit 0 |
| CLI `--version` | `0.1.0-preview.1` |
| Eight CLI commands in help | init, doctor, scan, status, refresh, explain, impact, mcp |
| V26 absolute `--output` | exit 2; no outside write |
| V26 traversal `--output` | exit 2; no outside write |
| In-project scan output | OK |
| MCP `tools/list` | **19** tools |
| Passive `get_documentation_status` | succeeded after refresh |
| Controlled execution | `DISABLED_FOR_PUBLIC_ALPHA` |
| `test-execution/execute.js` in tarball | absent |
| Full F11.6 campaign | Not rerun; valid evidence reused |

## 8. Remaining owner decisions

| ID | Status |
| --- | --- |
| A | APPROVED |
| B–J | PENDING |

Executable form: [f13-2b-owner-decision-form.md](f13-2b-owner-decision-form.md).

## 9. Exact F13.3 prerequisites

1. Owner completes decisions required for pilot scope (recommended minimum: B, C, D, E, F, G, H, then **I**).
2. Pilot runbook points at package SHA `029d596ab6189c90eaa57619556857d44c2c50b081d2ecb87824792f14cc7866`.
3. Explicit authorization to contact independent developers (Decision I).
4. Controlled execution stays DISABLED_FOR_PUBLIC_ALPHA.
5. No public visibility / npm publish unless **J** is separately authorized (F13.4).
6. Preserve private historical evidence in the original repository.

## 10. Recommended architect decision

**ACCEPT_F13_2B_LICENSE_APPLICATION_AND_STOP_FOR_OWNER_REVIEW**

- Separate technical license application (done) from publication readiness (not ready).
- Do not auto-approve B–J.
- Authorize F13.3 only after Decision I (and required upstream decisions).

## Deliverables

- This report
- `f13-2b-release-evaluation.json`
- `f13-2b-provenance-and-redistribution.md`
- `f13-2b-sanitization-findings.md`
- `f13-2b-owner-decision-form.md`
- Regenerated `.local/release-export/candidate` and `.local/pack-preview/*.tgz`

## Non-goals confirmed

- No `private: true` removal  
- No npm publish / visibility change / commits / pushes  
- No external outreach or pilot execution  
- No new product capabilities  
- No live private-evaluation project access  
- No automatic owner approvals for B–J  
