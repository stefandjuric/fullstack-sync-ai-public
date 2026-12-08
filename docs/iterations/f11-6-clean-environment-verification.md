# F11.6 — Clean Environment Installation and End-to-End Release Verification

**Iteration verdict:** COMPLETE (technical verification)  
**Public release verdict:** NOT_READY_FOR_PUBLICATION  
**Recommended architect decision:** ACCEPT_F11_6_CLEAN_ENVIRONMENT_VERIFICATION_AND_AUTHORIZE_F12  
**Date:** 2026-12-06

## 1. Executive summary

An independent disposable install of `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` succeeded on the host and inside `node:22-alpine`, with declared npm dependencies fetched from the public registry (`--ignore-scripts`). The installed CLI and MCP stdio server worked without the development monorepo. React contract scan + Living Documentation / Test Intelligence refresh, Roslyn-backed ASP.NET analysis (via disposable-built DLL + `FSSYNC_CSHARP_ANALYZER`), artifact lifecycle, and sanitized source `pnpm build` were verified. Public `v0.1.0-alpha` remains blocked on license approval and residual historical private-name / heuristic acknowledgement work (F12).

F11.5’s `npm --offline` BLOCKED_DEPENDENCY result is **not** claimed as a successful independent install.

## 2. Repository identity

| Field | Value |
| --- | --- |
| Path | `/home/devuser/Desktop/fullstack-sync-ai` |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` |
| Working tree | Substantial uncommitted F1–F11.5+ work preserved (no reset/clean/stash) |
| Remote visibility | PRIVATE (unchanged) |

**Material discrepancy:** at session start, `.local/release-export/candidate` had 617 files vs F11.5 recorded 614 (uncommitted drift). Final F11.6 re-export: **615** copied files (exact `contentManifestSha256` in `f11-6-clean-environment-evaluation.json`). Package tarball checksum matched F11.5 exactly.

## 3. Verification environment

Disposable root: `/home/devuser/f11-6-clean-verify` (outside the development repository).

| Item | Value |
| --- | --- |
| OS / arch | Linux 7.0.0-44-generic / x86_64 |
| Node (host) | v24.14.1 |
| npm (host) | 11.11.0 |
| Node (Docker smoke) | 22 (node:22-alpine) |
| .NET SDK | 8.0.407 |
| Docker | 29.1.3 (used for install smoke only) |
| Isolation | Isolated npm cache; `NODE_PATH` unset; no install into development `node_modules`; Docker mount = tarball only |
| Network | npm registry + NuGet for Roslyn restore only |

**Classification:** `CLEAN_ENVIRONMENT_PARTIAL` — install verified in Docker; full Roslyn/.NET onboarding used host SDK with disposable analyzer sources (not a containerized .NET toolchain). **Linux only; no Windows/macOS claim.**

## 4. Candidate checksum and package contents

| Field | Value |
| --- | --- |
| Path | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| SHA-256 | `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4` |
| Size | 692432 bytes |
| Entries | 431 |
| Metadata | `private: true`, `license: UNLICENSED` |
| Regenerated in F11.6? | No (install succeeded without packaging correction) |

Runtime closure includes rewritten `@fssync/*` internals (docs, test-intelligence, test-execution/passive). External deps: `@modelcontextprotocol/server`, `ts-morph`, `typescript@5.9.3`, `zod`. Package `scripts` empty.

## 5. Independent installation results

**Host**

```bash
cd /home/devuser/f11-6-clean-verify/install
npm install --ignore-scripts --no-fund --no-audit \
  --cache /home/devuser/f11-6-clean-verify/npm-cache \
  /home/devuser/f11-6-clean-verify/fullstack-sync-ai-0.1.0-preview.1.tgz
```

- Exit: 0  
- Duration: ~2987 ms  
- Install tree size: ~60M  
- Bins: `fssync`, `fullstack-sync-ai`, `fssync-mcp`

**Docker**

```bash
docker run --rm -v "$TGZ:/pkg/pkg.tgz:ro" -e NODE_PATH= node:22-alpine \
  sh -c 'npm install --ignore-scripts --no-fund --no-audit /pkg/pkg.tgz && ./node_modules/.bin/fssync --version'
```

- Exit: 0; version `0.1.0-preview.1`

**Verdict:** `INSTALLATION_VERIFIED`

## 6. Dependency acquisition results

Resolved from the public npm registry (no private registry credentials):

- `@modelcontextprotocol/server@2.4.0` (+ `@modelcontextprotocol/core`)
- `ts-morph@28.0.0` (+ `@ts-morph/common` transitive)
- `typescript@5.9.3`
- `zod@4.6.7`

No `workspace:` protocol. Lifecycle scripts disabled. Target application dependencies were **not** installed.

Roslyn NuGet restore occurred only under the disposable analyzer copy (`dotnet restore` / `dotnet build` of `tools/csharp-analyzer`).

## 7. Installed CLI verification

| Check | Result |
| --- | --- |
| `--version` | `0.1.0-preview.1` |
| `--help` | Documents eight commands + DISABLED_FOR_PUBLIC_ALPHA |
| Commands | init, doctor, scan, status, refresh, explain, impact, mcp |
| Invalid command / bad format | exit 2 |
| No `execute` command | confirmed |

**Verdict:** `CLI_VERIFIED`

## 8. Actual developer onboarding workflow

Disposable copy of `fixtures/valid-project` (plus `fixtures/react-aspnet-preview` for Roslyn).

1. Install tarball (above)  
2. `fssync init` on init-sandbox → wrote config  
3. `fssync doctor --project valid-project` → ok  
4. `fssync status` → MISSING artifacts + recovery `fssync refresh`  
5. `fssync scan` → exit 0, zero findings  
6. `fssync refresh` → FULL_REFRESH, docs+TI written  
7. `fssync status` → documentation CURRENT (TI may be INCOMPLETE)  
8. `fssync explain ENDPOINT_NOT_FOUND` / `fssync impact --operation "GET /api/users"` → useful results  
9. Unchanged `fssync refresh` → `NO_CHANGE`, `analyzerInvocations: 0`  
10. Artifact reuse confirmed  

## 9. Time to first useful result

| Metric | ms |
| --- | --- |
| Install | 2987 |
| Init | 647 |
| Doctor | 677 |
| Scan | 1158 |
| First refresh (useful intelligence artifacts) | 1769 |
| **Install → first useful refresh** | **~7913** |
| From install-complete → first useful refresh | ~4926 |

Objective “under five minutes” met on this Linux host for the synthetic fixture. Not a cross-platform performance claim.

## 10. Roslyn distribution verification

| Question | Answer |
| --- | --- |
| Bundled in npm tarball? | No |
| Distributed how? | Source under `tools/csharp-analyzer` in sanitized export; build locally or set `FSSYNC_CSHARP_ANALYZER` |
| Prerequisite | .NET SDK ≥ 8 |
| Disposable build | `dotnet restore` + `dotnet build -c Release` exit 0 (~10s) |
| With DLL | doctor reported Roslyn routes/DI; refresh FULL_REFRESH ok |
| Missing DLL + `csharpAnalyzer=roslyn` | doctor error exit 2; explicit “binary not found”; **no silent downgrade** |

**Verdict:** `ROSLYN_VERIFIED` (Linux + host SDK). Not claimed for Windows/macOS.

## 11. Installed MCP verification

Entry: `fssync-mcp` → `dist/mcp/main.js`  
Transport: **newline-delimited JSON-RPC** on stdio (protocol `2025-11-25`).

### Verified MCP configuration example (session-local)

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "fssync-mcp",
      "args": [],
      "env": {}
    }
  }
}
```

Or absolute: `"command": "node", "args": ["/path/to/node_modules/fullstack-sync-ai/dist/mcp/main.js"]`.

Do not modify global Cursor/Codex config for verification; point `projectPath` at the disposable project after `fssync refresh`.

| Check | Result |
| --- | --- |
| Initialize | ok |
| `tools/list` | **19** tools |
| Tools invoked | all 19 (representative args; some expected validation errors then corrected) |
| stdout corruption | none |
| Missing artifacts | actionable `*_UNAVAILABLE` + refresh recovery |
| Stale artifacts | `status: STALE`, `requiredRefresh: true` |

**Verdict:** `MCP_TRANSPORT_VERIFIED`

## 12. Artifact lifecycle verification

- Seeded approved requirement + reviewed association + human feature  
- Source edit → `AVAILABLE_STALE` / MCP `STALE`  
- Explicit refresh → CURRENT docs; TI may remain INCOMPLETE  
- Analyzer budget: 3 FULL_REFRESH invocations used (valid-project, react-aspnet-preview, post-edit)

## 13. Reviewed knowledge preservation

After post-edit refresh:

- `preservedApprovedRequirements`: 1  
- `preservedReviewedAssociations`: 1  
- `preservedHumanFeatures`: 1  
- Requirement `req:f11-6-preserve` remained `status: approved`, revision 2  

## 14. Failure and recovery results

| Case | Classification | Recovery guidance |
| --- | --- | --- |
| Missing config | doctor error `config-missing` | init / create config |
| Invalid config | doctor error `config-invalid` | fix schema fields |
| Missing artifacts | status/MCP MISSING/UNAVAILABLE | `fssync refresh` |
| Corrupt docs JSON | `CORRUPT` | regenerate via refresh |
| Incompatible schema | load/schema failure surfaced | regenerate |
| Unsupported empty project | init dry-run `unsupported` | provide React/OpenAPI layout |
| Missing Roslyn when required | doctor error | build analyzer or set env / use auto |
| Invalid project root | exit 2; MISSING artifacts | pass existing directory |

**V26 PARTIAL:** lifecycle artifact resolution fails closed (covered by existing unit tests). Installed CLI `scan --output /tmp/...` accepted an absolute report path (user-directed). Absolute `--config /etc/passwd` failed as invalid JSON rather than path-policy rejection. Optional F12 hardening if public alpha requires stricter path policy.

## 15. Sanitization results

- Reworded public architecture ADRs, MCP TI doc, pilot guide (portable wording)  
- Excluded `docs/iterations/f11-1-...` and `docs/skills/**` from public export allowlist  
- Re-ran `pnpm release:export` + `pnpm release:export:verify` → `ok=true`, status `NOT_READY_FOR_PUBLICATION`  
- Intentional private markers remain in detector/policy/tests  
- Some historical F11.2/F11.4/F11.5 narratives still mention private markers → F12  
- Heuristic indicators: no broad suppression; owner acknowledgement still required  
- Confirmed secrets: 0  

### Owner acknowledgement checklist

- [ ] License selected and approved (Apache-2.0 candidate only until approved)  
- [ ] Acknowledge export heuristics do **not** prove absence of secrets  
- [ ] Accept residual historical private-name cleanup as F12  
- [ ] Confirm Roslyn remains source-build prerequisite (or authorize binary redistribution separately)  
- [ ] Confirm controlled execution stays DISABLED_FOR_PUBLIC_ALPHA  
- [ ] Authorize any public package-name reservation / npm publish only after F12+  

## 16. Source build verification

From disposable copy of `.local/release-export/candidate`:

```bash
pnpm install --frozen-lockfile --ignore-scripts --store-dir <isolated-store>
pnpm build
```

- Install exit 0; build exit 0 (~18s)  
- CLI/MCP/`@fssync/docs` dist outputs present  
- Zero symlinks into the development checkout  

**Verdict:** `SOURCE_BUILD_VERIFIED`

## 17. Frozen acceptance results

See `f11-6-frozen-verification-manifest.json`: **35 PASS**, **1 PARTIAL (V26)**, **0 FAIL**.

## 18. Actual versus simulated verification

| Area | Mode |
| --- | --- |
| npm install (host + Docker) | Actual |
| CLI onboarding / refresh / impact | Actual |
| Roslyn build + doctor/refresh | Actual |
| MCP stdio tools/list + calls | Actual |
| Lifecycle stale/preserve | Actual |
| Failure cases | Actual focused CLI (not full re-analysis) |
| Absolute path policy edge | Actual observation + existing unit-test evidence for lifecycle fail-closed |
| Cross-platform Win/macOS | Not executed |

## 19. Remaining platform limitations

- Verified on Linux x86_64 only  
- Roslyn requires .NET SDK ≥ 8 and a local build or `FSSYNC_CSHARP_ANALYZER`  
- Planning/generation remain experimental messaging  
- Controlled execution DISABLED_FOR_PUBLIC_ALPHA  
- TI status may be INCOMPLETE on sparse fixtures without failing lifecycle  

## 20. Remaining owner decisions

See owner checklist above (license, heuristics, F12 private-name campaign, Roslyn redistribution policy).

## 21. Remaining publication blockers

1. LICENSE_UNAPPROVED  
2. Residual historical private-name mentions in some allowlisted iteration narratives  
3. Heuristic review acknowledgement  
4. Package name availability not network-verified  

## 22. Exact F12 prerequisites

1. Owner license decision and LICENSE file authorization  
2. Finish public-doc private-marker rewrite/exclude for remaining historical narratives  
3. Sign heuristic acknowledgement checklist  
4. Optional: absolute path policy hardening for public alpha  
5. Optional: npm package name availability check when publish is authorized  
6. Keep execution disabled; no F13 without F12 acceptance  

## 23. Recommended architect decision

**ACCEPT_F11_6_CLEAN_ENVIRONMENT_VERIFICATION_AND_AUTHORIZE_F12**

Keep technical verification and public release readiness separate: F11.6 complete; publication not ready.

## Reproducible clean-environment instructions

1. Copy `fullstack-sync-ai-0.1.0-preview.1.tgz` and verify SHA-256.  
2. Create a directory **outside** the monorepo.  
3. `npm install --ignore-scripts <tarball>` with an isolated cache; ensure `NODE_PATH` is unset.  
4. Copy a synthetic fixture (e.g. `fixtures/valid-project`).  
5. Run `fssync doctor|scan|refresh|status` via `./node_modules/.bin/fssync`.  
6. For ASP.NET Roslyn: build `tools/csharp-analyzer` and export `FSSYNC_CSHARP_ANALYZER` to the DLL.  
7. Start MCP with `fssync-mcp` and newline JSON-RPC; pass absolute `projectPath`.  

Evidence mirror (local, disposable): `/home/devuser/f11-6-clean-verify/evidence/`.

## Persistent handover

| Item | Value |
| --- | --- |
| Branch / HEAD | `feature/context-budget-optimization` / `7f4bc1e…` |
| Candidate | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| SHA-256 | `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4` |
| Files added | `docs/iterations/f11-6-*.md|json` |
| Files modified | ADRs/pilot/MCP docs; `tools/release-export/policy.v1.json`; roadmap/blockers/progress; `AGENTS.md`; `public-distribution-adr.md`; developer-preview guide |
| Commits / pushes | None |
| Next session docs | this file + evaluation/acceptance/frozen JSON + `open-source-release-blockers.json` + `public-distribution-adr.md` |
