# F12 — Public Documentation Evaluation

**Iteration verdict:** COMPLETE (documentation / DX)  
**Public release verdict:** NOT_READY_FOR_PUBLICATION  
**Date:** 2026-12-06  
**Branch / HEAD:** `feature/context-budget-optimization` / `7f4bc1e`  
**Working tree:** Preserved (no reset/clean/stash/publish)

## Executive summary

F12 prepared accurate public documentation and developer onboarding materials for the existing product without expanding intelligence capabilities, changing the CLI/MCP contract, adding a LICENSE, removing `private: true`, publishing, or performing outreach.

Frozen scenarios **D01–D36: 36 PASS, 0 PARTIAL, 0 FAIL** (`f12-frozen-verification-manifest.json`).

## Recovered discrepancies (session start)

| Discrepancy | Resolution |
| --- | --- |
| README / Cursor guide claimed 7 MCP tools | Rewritten to 19 tools |
| README omitted `status` / `refresh` | Documented across README, quickstart, CLI reference |
| Roslyn framed as future / no SDK | Documented source-build + `FSSYNC_CSHARP_ANALYZER` |
| Missing CONTRIBUTING / SECURITY / issue templates | Added |
| Allowlisted F11 narratives with private markers / absolute paths | Removed from public export allowlist (retained as private-repo evidence) |
| Blockers JSON private-name wording | Sanitized |

## Deliverables

| Phase | Artifact |
| --- | --- |
| A | `docs/iterations/f12-public-documentation-structure.md` |
| B | `README.md` |
| C | `docs/quickstart.md` |
| D | `docs/cli-reference.md` |
| E | `docs/mcp/tool-reference.md` + updated MCP docs |
| F | `docs/integrations/cursor-and-codex.md` |
| G | `docs/use-cases.md` |
| H | `docs/developer-onboarding.md` |
| I | `docs/demonstration-fixture.md` (`fixtures/valid-project`) |
| J | `SECURITY.md` |
| K | `docs/capability-matrix.md` |
| L | `docs/troubleshooting.md` |
| M | `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/*` |
| N | `docs/launch/*` (unpublished drafts) |
| O | `docs/pilot/f13-independent-user-pilot-runbook.md` |
| P | Export allowlist update; blockers sanitization |
| Q | `docs/owner-release-decision-checklist.md` |

## V26 classification

Absolute `scan --output` paths currently write outside the project despite help text saying relative-to-project. Lifecycle artifact paths fail closed. **Not** documented as an intentional supported contract. Tracked as open soft safety limitation / hardening candidate in `open-source-release-blockers.json`.

## Verification notes

- Public markdown relative links for the freeze set: **0 broken** (scripted check).
- Production MCP tool names: **19** unique (`tool-names.ts`).
- CLI help documents eight commands.
- No `LICENSE` file added.
- Preview package candidate unchanged (SHA-256 `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4`).
- Representative scan output on `fixtures/valid-project` captured from actual CLI run.

## Remaining publication blockers

1. Owner license approval  
2. Heuristic acknowledgement  
3. Package-name availability verification  
4. Final publication authorization  
5. Optional V26 path hardening  
6. Owner acceptance of mitigated private-reference residual risk in detector/tests  

## Non-goals confirmed

- No new MCP tools or CLI commands  
- No controlled execution enablement  
- No external outreach / pilot contact  
- No telemetry  
- No npm publish / visibility change  

## Recommended architect decision

**ACCEPT_F12_PUBLIC_DOCUMENTATION_AND_DX** for documentation readiness.

Keep technical verification and publication readiness separate: F12 complete; public `v0.1.0-alpha` remains **NOT_READY_FOR_PUBLICATION**.
