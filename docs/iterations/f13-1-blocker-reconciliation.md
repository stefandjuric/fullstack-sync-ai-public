# F13.1 — Final blocker reconciliation

**Date:** 2026-12-06  
**Branch / HEAD:** `feature/context-budget-optimization` / `7f4bc1e`  
**Public readiness:** `NOT_READY_FOR_PUBLICATION`

## Session discrepancies

| Item | Expected | Observed |
| --- | --- | --- |
| Branch / HEAD | `feature/context-budget-optimization` / `7f4bc1e` | Match |
| Preview tarball SHA | `90eeea7b…104e4` | Match |
| Pilot runbook path in brief | `docs/pilot/public-alpha-developer-pilot-runbook.md` | Actual: `docs/pilot/f13-independent-user-pilot-runbook.md` |
| F13.1 prompt | Full phases | Truncated after Phase B investigation list; remaining work inferred from objective |

## Blocker matrix

| ID | Classification | Status | Blocks technical completion? | Blocks publication? | Required action | Responsible |
| --- | --- | --- | --- | --- | --- | --- |
| `LICENSE_UNAPPROVED` | Legal / owner approval | open | No | **Yes** | Select license; authorize LICENSE/NOTICE | Owner |
| `PRIVATE_PROJECT_REFERENCES` | Sanitization + owner review | mitigated | No (export allowlist excludes historical narratives; detectors retain markers) | **Yes** until owner accepts residual risk | Owner review of mitigated residual | Owner |
| `HEURISTIC_SECRET_REVIEW` | Legal/provenance + owner approval | open | No | **Yes** | Acknowledge heuristics ≠ proof; review synthetic classifications | Owner |
| `PACKAGE_NAME_AVAILABILITY_UNVERIFIED` | External registry verification | **resolved in F13.1 (availability check)** | No | Soft — name free on npm as of check; reservation/publish still owner | Owner decides when to publish/reserve | Owner + maintainer |
| `V26_ABSOLUTE_OUTPUT_PATH_POLICY` | Safety blocker | **resolved in F13.1** | Was yes for technical gate | No after harden | Enforced project-root containment for scan report output | Maintainer (done) |
| `CONTROLLED_EXECUTION_MUST_STAY_DISABLED` | Accepted limitation | accepted-constraint | No | N/A (constraint) | Keep disabled | Maintainer |
| `PLANNING_GENERATION_STILL_PARTIAL_FOR_MESSAGING` | Accepted limitation | accepted-constraint | No | Messaging only | Keep EXPERIMENTAL labeling | Maintainer |
| `MCP_TOOL_COUNT_DOCS_DRIFT` | Documentation | resolved (F12) | No | No | — | — |
| `F11_6_CLEAN_ENVIRONMENT_INSTALL` | Technical verification | resolved (PARTIAL env split accepted) | No | No as technical blocker; OS claims remain limited | Accept Linux-only + PARTIAL Docker/Roslyn split | Owner (claim acceptance) |
| `CLEAN_ENVIRONMENT_PARTIAL` | Accepted limitation | accepted | No | Soft (honest messaging) | Do not claim unified Docker+.NET verification | Maintainer docs |
| `FINAL_PUBLICATION_AUTHORIZATION` | Owner approval | open (implicit) | No | **Yes** | Explicit publish/visibility/outreach authorization | Owner |
| `CROSS_PLATFORM_UNVERIFIED` | Accepted limitation / post-alpha backlog | accepted | No | Soft | Optional Win/macOS verification later | Post-alpha |
| `ROSLYN_NOT_BUNDLED` | Accepted limitation | accepted | No | Soft | Keep source-build prerequisite unless owner authorizes binary redistribution | Owner policy |

## Evidence pointers

- License / provenance: `tools/release-export/license-decision-checklist.md`, `docs/owner-release-decision-checklist.md`
- Heuristics: `tools/release-export/sanitization-classification-report.md` (54 synthetic test hits; 0 confirmed secrets)
- V26 harden: `apps/cli/src/lifecycle/paths.ts` (`resolveContainedPath`), `apps/cli/src/main.ts` (`writeReport`), tests in `lifecycle.test.ts` / `cli.test.ts`
- Package name: `npm view fullstack-sync-ai` → HTTP 404 Not Found (2026-12-06); not reserved by this project

## Technical completion vs publication

**Technical release gate (F13.1):** V26 safety hardening complete; package-name availability checked; owner decision package prepared.

**Publication:** Still blocked on license, heuristic acknowledgement, residual private-reference acceptance, and explicit publication authorization.
