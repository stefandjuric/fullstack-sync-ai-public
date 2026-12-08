# F11.1 — Open Source Release Readiness Audit

- **Status:** COMPLETE — audit only (no implementation, no publish, no visibility change)
- **Date:** 2026-12-05
- **Branch / HEAD:** `feature/context-budget-optimization` @ `7f4bc1e` (+ large pre-existing uncommitted F1–F10 tree; preserved)
- **Target release label:** `v0.1.0-alpha` (proposed; not cut)
- **Remote:** `stefandjuric/fullstack-sync-ai` — **PRIVATE** (unchanged)
- **Scope:** Source-backed readiness assessment for a public open-source alpha
- **Non-goals:** Feature work, package publication, repository publicity, license selection finalization, history rewrite

---

## 0. Session initialization (verified)

| Check | Result |
| --- | --- |
| `AGENTS.md` | Read (workspace rules + on-disk) |
| Branch | `feature/context-budget-optimization` |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` (matches handover `7f4bc1e`) |
| Working tree | Substantial modified + untracked F6–F10 work retained; no reset/clean/stash |
| F10.10 posture | Static + passive MCP pilot readiness only; execution PARTIAL; not production-ready |

Pilot readiness is **not** reinterpreted as production readiness.

---

## 1. Executive verdict

**NOT READY for public `v0.1.0-alpha` release.**

The product has strong local-first static intelligence foundations and a coherent MCP surface (19 production tools in current source). A controlled developer pilot remains plausible. A trustworthy public open-source alpha is blocked by distribution, documentation drift, missing user-facing artifact workflows, licensing absence, and public-repository safety risk around proprietary evaluation material and a private development history.

| Gate | Verdict |
| --- | --- |
| Core static scanner (React/OpenAPI) | Technically mature for preview use |
| MCP static + passive tools | Implemented (19 tools); docs claim 7 in places |
| Installable npm / tarball for current tree | **Broken / stale** vs F9–F10 packages |
| User-facing docs/TI generation CLI | **Missing** |
| License | **None** (explicitly UNLICENSED) |
| Public repo safety | **High risk** if this tree/history is published as-is |
| Controlled execution in public alpha | Must remain **DISABLED** |
| Overall public alpha | **NOT READY** |

Recommended path: remediate distribution + docs + license + sanitize (prefer a **new sanitized public repository** or a carefully curated export), then cut `v0.1.0-alpha` with a **narrow** default surface.

---

## 2. Product positioning (accepted for planning)

Open-source, local-first application intelligence for AI coding agents.

- **Primary stack:** React, TypeScript, ASP.NET Core, C#, OpenAPI
- **Primary integrations:** Cursor (verified locally), Codex (documented, not locally verified), other MCP stdio clients where verified
- **Priorities:** Simple install, predictable behavior, useful static intelligence, safe defaults, transparent limitations, practical docs, trust, contributions
- **Out of scope for alpha planning:** Billing, subscriptions, cloud infra, commercial licensing systems

---

## 3. Existing user-facing workflow audit

### 3.1 Commands that exist today (CLI)

From `apps/cli/src/help.ts` / `apps/cli/src/main.ts` (version string `0.1.0-preview.1`):

| Command | Status | Purpose |
| --- | --- | --- |
| `fullstack-sync-ai` / `fssync` `--help` / `--version` | **Implemented** | Usage / version |
| `init [--project] [--config] [--dry-run] [--json] [--force]` | **Implemented** | Discover layout; write `fssync.config.json` |
| `scan [--project] [--config] [--format] [--output]` | **Implemented** | Contract scan |
| `doctor [--project] [--config] [--format] [--debug]` | **Implemented** | Prerequisites / readiness |
| `explain [<ruleId\|topic>]` | **Implemented** | Rule / supported / exit-codes / modes |
| `impact (--node \| --operation) …` | **Implemented** | Static dependents |
| `mcp [--experimental-tools]` | **Implemented** | MCP stdio server |
| `fssync-mcp` bin | **Implemented** | Direct MCP entry (`apps/mcp-server`) |
| Monorepo: `pnpm fssync`, `pnpm fssync-mcp`, `pnpm build`, `pnpm test`, `pnpm pack:preview` | **Internal / maintainer** | Dev & local preview pack |

**Not present as user-facing CLI commands** (proposed in the F11.1 brief or needed by F9/F10):

| Proposed / needed | Status |
| --- | --- |
| `npx fullstack-sync-ai analyze` | **Missing** (scan/impact exist; no umbrella analyze) |
| `npx fullstack-sync-ai setup cursor` / `setup codex` | **Missing** (manual `.cursor/mcp.json`) |
| Docs generation / refresh CLI | **Missing** (package APIs + eval scripts only) |
| Test Intelligence generation / refresh CLI | **Missing** (package APIs + prepare fixtures / scripts only) |
| Graph export CLI | **Partial** (MCP `get_dependency_graph`; CLI has `impact` only) |
| Artifact status CLI beyond `doctor` | **Partial** (`doctor` covers scan/MCP; docs/TI freshness via MCP status tools only) |

### 3.2 Exact current newcomer path (honest)

**Path A — Local preview tarball (documented, but packaging stale for F9/F10):**

```bash
pnpm install && pnpm pack:preview
pnpm add -D /path/to/fullstack-sync-ai-0.1.0-preview.1.tgz
npx fullstack-sync-ai init --project .
npx fullstack-sync-ai doctor --project .
npx fullstack-sync-ai scan --project .
npx fullstack-sync-ai mcp
# Cursor: create project .cursor/mcp.json pointing at npx fullstack-sync-ai mcp
```

**Path B — Clone monorepo (what full F9/F10 actually requires today):**

```bash
pnpm install && pnpm build
pnpm fssync -- init|doctor|scan|impact|mcp
# MCP often via absolute path to apps/mcp-server/dist/main.js (.cursor/mcp.example.json)
# Living Documentation / Test Intelligence: call @fssync/docs and @fssync/test-intelligence APIs
#   or internal scripts under scripts/; write .fssync/** artifacts manually
# Optional Roslyn: dotnet build tools/csharp-analyzer ...; set FSSYNC_CSHARP_ANALYZER or auto-discover
```

### 3.3 Knowledge / friction inventory

| Friction | Evidence |
| --- | --- |
| Internal package architecture | Docs/TI MCP tools tell users to prepare artifacts with `@fssync/docs` / `@fssync/test-intelligence` APIs |
| Manual file editing | `fssync.config.json` on ambiguity; `.cursor/mcp.json` hand-authored; no `setup cursor` |
| Absolute filesystem paths | `.cursor/mcp.example.json` requires `<absolute-path-to-this-repo>/apps/mcp-server/dist/main.js`; several historical eval/tests hard-coded developer checkout paths (remediated toward repo-relative resolution in F11.5) |
| Artifact refresh | Pilot guide: refresh graph, docs, TI together — **no single user command** |
| Troubleshooting | `doctor`, `explain`, OpenAPI section in developer-preview guide — solid for scan; weak for docs/TI missing artifacts |

### 3.4 MCP integration reality

| Client | Status |
| --- | --- |
| Cursor | **Verified** locally (stdio). Project-scoped `.cursor/mcp.json` |
| Codex | **Documented only** — `codex` CLI not present in validation env |
| Production tool count | **19** in `apps/mcp-server/src/tool-names.ts` and tests |
| README / developer-preview / Cursor skill docs | Still describe **7** stable tools in multiple places — **documentation drift** |

Default production tools (source of truth: `PRODUCTION_TOOL_NAMES`):

1. Original 7: `scan_project`, `get_findings`, `get_contract_operation`, `get_dependency_graph`, `get_change_impact`, `get_task_context`, `get_scan_summary`
2. Docs 6: `list_features`, `get_feature_context`, `get_business_rules`, `get_requirements`, `detect_documentation_drift`, `get_documentation_status`
3. TI 6: `get_test_context`, `get_affected_tests`, `detect_test_gaps`, `plan_tests`, `generate_tests`, `get_test_quality`

Experimental: `analyze_api_change` and experimental `get_task_context` modes remain opt-in.

---

## 4. Installation and distribution audit

### 4.1 Package identity

| Item | Evidence |
| --- | --- |
| Root `package.json` | `fullstack-sync-ai@0.1.0`, `"private": true`, Node `>=22` |
| Workspace packages | All `@fssync/*` + apps: `0.1.0`, `"private": true`, **no `license` field** |
| Preview pack version | `0.1.0-preview.1` (`scripts/pack-preview.mjs`) |
| npm name availability | **Not verified** (no registry query performed; do not claim) |

### 4.2 Preview tarball vs current monorepo

`pnpm pack:preview` builds a single private tarball bundling compiled:

`openapi`, `graph`, `react-analyzer`, `core`, `context`, `retrieval`, `reporter`, `cli`, `mcp-server`

**Not bundled (critical):**

- `@fssync/docs`
- `@fssync/test-intelligence`
- `@fssync/test-execution` (incl. `/passive`)

Yet `apps/mcp-server/package.json` **depends** on those three. A preview pack built from the current tree would either fail import rewrite / runtime require for unmapped `@fssync/docs|test-*` specifiers, or ship an MCP server that cannot load F9/F10 tools.

Roslyn analyzer (`tools/csharp-analyzer`) is **explicitly excluded** from the preview tarball audit patterns and is **not** redistributed as a prebuilt binary in the pack script. Consumers needing semantic ASP.NET analysis must build with .NET SDK or fall back to the static subset.

### 4.3 Distribution channels (assessment)

| Channel | Feasible now? | Notes |
| --- | --- | --- |
| npm public package | **No** | private flags; license missing; pack incomplete; name unverified |
| GitHub Releases (tarball) | **Partial** | Pack script exists but stale vs F9/F10 |
| Source install (clone + pnpm) | **Yes (dev)** | Requires monorepo build; not newcomer-friendly |
| Packaged CLI | **Partial** | bins exist; pack broken for full surface |
| Standalone MCP server | **Partial** | Works from monorepo build; not cleanly packaged |

**Consumers today effectively need to clone and build the monorepo** for Living Documentation + Test Intelligence + current MCP.

### 4.4 Runtime dependencies (preview intent)

Documented four runtime npm deps: `@modelcontextprotocol/server`, `ts-morph`, `typescript`, `zod`. Locally sampled licenses: `zod` MIT; `ts-morph` MIT; `typescript` Apache-2.0; `@modelcontextprotocol/server` Apache-2.0. Full transitive SBOM **not** generated (no new tools; no download).

Roslyn host: .NET 8 (`net8.0`), Microsoft.CodeAnalysis.CSharp 4.11.0, EF Core / FluentValidation analyzer-owned refs — separate redistribution / notices review required.

---

## 5. Developer experience audit (proposed `npx` UX)

Proposed commands from the brief are **not** existing functionality. Feasibility against current infrastructure:

| Concern | Assessment |
| --- | --- |
| Auto stack detection | **Exists** via `discoverProject()` / `init` (confirmed / ambiguous / incomplete / unsupported) |
| Project-root detection | **Exists** (`--project`, cwd) |
| Config generation | **Exists** (`init`; refuses silent guess on ambiguity) |
| Frontend / OpenAPI discovery | **Exists** |
| Backend framework discovery | **Partial** (NestJS / ASP.NET markers; Roslyn optional) |
| Initial artifact creation (docs/TI) | **Missing user command** |
| MCP config generation | **Missing** (`setup cursor/codex`) |
| Artifact refresh | **Missing unified command** |
| Status / diagnostics | **Partial** (`doctor` + MCP status tools) |
| Stale artifact recovery | **Fail-closed messaging** in MCP loaders; no repair CLI |
| Unsupported frameworks | **Explicit** in discovery/doctor |

### Smallest coherent CLI surface for initial alpha

Prefer extending the **existing** CLI (do not invent a second architecture):

1. Keep: `init`, `doctor`, `scan`, `explain`, `impact`, `mcp`, `--help`, `--version`
2. Add (minimal, future work — not authorized in F11.1):
   - `docs prepare|status` (wrap `@fssync/docs` persistence)
   - `tests prepare|status` (wrap `@fssync/test-intelligence` discovery/associate persistence)
   - `setup cursor` (write gitignored project MCP config from template; never global)
3. Defer: `analyze` umbrella, Codex auto-setup, execution runners, generation apply

Default alpha MCP messaging must match **19 tools** or intentionally ship a **reduced** default and document it — not both.

---

## 6. Cross-platform readiness

| Platform | Evidence class |
| --- | --- |
| Linux | **Verified** (Node 24.14.1 on Ubuntu; CI-less local suites; F10.10 regression 219/219 reported) |
| macOS | **Plausible, unverified** in this audit |
| Windows | **Plausible with risk, unverified** — code often normalizes `\`→`/`; `chmod` in pack script; `HOME` env in execution adapters; MCP path examples are Unix-style; Roslyn/`dotnet` path discovery uses `which`-style helpers |

Minimum initial public alpha support recommendation:

- **Documented supported:** Linux + macOS (mark macOS “best-effort until verified”)
- **Windows:** “experimental / community” until native path + MCP + Roslyn smoke exists
- **Node:** `>=22` (as already declared)
- **.NET SDK:** optional; required only for Roslyn tier / ASP.NET semantic depth

Do not claim cross-platform verification without OS-specific evidence.

---

## 7. Public repository safety audit

### 7.1 Positive controls already present

- `.gitignore` covers `.local/`, `.env*`, credentials patterns, `.cursor/mcp.json`, `dist/`, `node_modules/`
- Preview pack forbids `synprivx` / `synprivy` / fixtures / eval / `.env` in tarball entries
- Scanner/MCP redaction of secrets and absolute paths in several paths
- Remote remains **private**

### 7.2 High-risk categories (locations only — no secret values)

| Category | Location / note | Risk |
| --- | --- | --- |
| Proprietary app snapshots | `.local/synprivx*`, `.local/f9-*-eval`, `.local/f10-10-eval` (gitignored) | Critical if ever committed or leaked via history |
| Absolute developer paths | Many internal `docs/iterations/*` and `scripts/f8-*.mjs` evaluation artifacts (excluded from public export); public tests must use synthetic or repo-relative paths | Medium (privacy / machine fingerprint) |
| Named private apps | Widespread **Synprivx** / **Synprivy** references in docs, examples, benchmarks, scripts | High (customer/private product identifiers + structure) |
| Synprivx-derived examples | `packages/docs/examples/f9-*-synprivx*`, `docs/iterations/synprivx-*`, `docs/benchmarks/f10-real-world-*` | High (API shapes, rule descriptions, paths) |
| Agent / eval telemetry | `.local/f8-23-runs/artifacts/transcripts`, `raw-telemetry` (gitignored); agent transcripts outside repo | Keep out of any public export |
| Hardcoded eval roots in tests | e.g. `apps/mcp-server/src/test-intelligence/f1010-mcp-eval.test.ts` | Must not ship as required public tests against private snapshots |
| License / redistribute uncertainty | No LICENSE; preview pack writes `license: 'MIT'` while README says unlicensed | Trust / legal inconsistency |
| Git history | Tracked baseline already includes `docs/iterations/iteration-01-synprivx-validation.md`; large untracked tree not yet committed | Publishing **this** history is riskier than a sanitized export |
| CI absence | No `.github/workflows` found | Not a secret risk; release trust gap |

**gitignore does not scrub history.** No history rewrite was performed (and none is authorized here).

### 7.3 Sanitized public repository recommendation

**Prefer a sanitized public release repository (or curated export) over making the current development repository + complete history public.**

Reasons: private benchmark inputs, Synprivx/Synprivy naming and derived artifacts throughout iteration docs, absolute paths, and a working tree that mixes product code with campaign evidence. Do **not** create that repository in F11.1.

Minimum public-export hygiene (future work):

1. Exclude `.local/**`, private snapshots, agent telemetry, campaign scripts that embed absolute paths to private trees
2. Replace Synprivx/Synprivy-specific docs with synthetic fixture narratives or redacted public case studies
3. Strip absolute home paths from any shipped docs/tests
4. Add LICENSE + NOTICE before first tag
5. Confirm no secrets in `git log -p` / secret scanning before publicity (human-operated)

---

## 8. Open source licensing audit

| Item | Finding |
| --- | --- |
| Project LICENSE file | **Absent** |
| README | Explicitly `UNLICENSED` / private developer preview |
| Workspace `license` fields | **NONE** on all inspected packages |
| Preview pack metadata | Writes `license: 'MIT'` — **inconsistent** with README |
| Direct runtime deps (sampled) | zod MIT; ts-morph MIT; typescript Apache-2.0; `@modelcontextprotocol/server` Apache-2.0 |
| Roslyn / NuGet stack | Microsoft packages — redistribution + NOTICE obligations need human legal review |
| Fixtures / examples provenance | Synthetic fixtures OK; Synprivx-derived examples need ownership review before public ship |
| MIT vs Apache-2.0 | Both viable for Node OSS; Apache-2.0 adds patent grant + NOTICE discipline — **candidate only**, not approved |

**No legal clearance is claimed.** Human review required before any public redistribution.

---

## 9. Release capability classification

Legend: ENABLED_BY_DEFAULT | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | EXPERIMENTAL | DISABLED_FOR_PUBLIC_ALPHA | NOT_SUPPORTED | BLOCKED

| Capability | Classification | Notes |
| --- | --- | --- |
| React analysis | ENABLED_BY_DEFAULT | Core scan/graph |
| OpenAPI intelligence | ENABLED_BY_DEFAULT | Local JSON only |
| Dependency graph | ENABLED_BY_DEFAULT | Via MCP / impact |
| Context retrieval (production) | ENABLED_BY_DEFAULT | Conservative defaults |
| NestJS analysis | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | When backend root/framework set |
| ASP.NET static subset | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | No .NET required |
| ASP.NET Roslyn semantic | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | Needs built analyzer + .NET |
| Living Documentation (MCP read) | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | Requires persisted `.fssync/documentation` |
| Business-rule intelligence | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | Same; graph membership gaps |
| Documentation drift | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | Needs baseline+current |
| Test discovery / traceability / impact / gaps / plan / generate (MCP) | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | Requires TI artifacts; generation weak without semantics |
| Passive execution-report inspection | AVAILABLE_WITH_EXPLICIT_CONFIGURATION | `get_test_quality` only |
| Experimental retrieval modes | EXPERIMENTAL | Opt-in `get_task_context` modes |
| `analyze_api_change` | EXPERIMENTAL | `--experimental-tools` |
| Controlled execution (target runs) | DISABLED_FOR_PUBLIC_ALPHA | F10.8 PARTIAL isolation |
| Mutation testing | DISABLED_FOR_PUBLIC_ALPHA | Denominator 1; real-world unverified |
| Stability evaluation | DISABLED_FOR_PUBLIC_ALPHA | Unverified real-world |
| MCP-triggered execution | NOT_SUPPORTED | By design |
| Auto-apply generation / repair | NOT_SUPPORTED | By design |
| Requirement auto-approval | NOT_SUPPORTED | Must remain impossible |
| Vue/Angular/Svelte/RN | NOT_SUPPORTED | Explicit |
| xUnit live execution without restored pkgs | BLOCKED | BLOCKED_DEPENDENCY |

**Recommendation:** Public alpha defaults = scanner + graph + context + read-only docs/TI **when artifacts exist**; never advertise target execution as safe; preserve passive report boundary.

---

## 10. Critical remediation assessment (A–G)

### A. Publish-endpoint impact failure

| Field | Content |
| --- | --- |
| Evidence | F10.10: publish endpoint remains `NO_IMPACT_IDENTIFIED` despite EditorialWorkflowTests; backlog production blocker #4 |
| Root cause (established) | Association / impact path incomplete for backend publish/authz via endpoint nodes |
| User workflow | `get_affected_tests` / impact for publish changes under-reports |
| Release severity | **High for TI trust** on ASP.NET authz/publish; medium if alpha scopes to FE contract scan |
| Bounded remediation | Improve endpoint↔test association for publish/authz symbols; fixture + real-world regression |
| Verification | Frozen R-scope publish case → non-`NO_IMPACT_IDENTIFIED` with evidence ids |
| Complexity | Medium–High |

### B. EditorialPolicy and graph membership gaps

| Field | Content |
| --- | --- |
| Evidence | Acceptance matrix / backlog: EditorialPolicy membership; ~34 business observations without graph membership |
| Root cause | Analyzer/graph catalog incompleteness for policy types / editor-page observations |
| User workflow | Docs rules + TI impact miss edges |
| Release severity | **Medium** (transparency + missed links; prefer miss over invent) |
| Bounded remediation | Seed/link policy nodes; document residual unsupported constructs |
| Verification | Observation→node membership counts on fixture + scoped real snapshot |
| Complexity | Medium |

### C. Missing GenerationSemantics

| Field | Content |
| --- | --- |
| Evidence | F10.10: 0 accepted deterministic gens without complete semantics; planning PARTIAL_REMEDIATION_REQUIRED |
| Root cause | Handoffs omit inputs/outcomes required by deterministic generator |
| User workflow | `generate_tests` deterministic path weak; agent-assisted packages remain |
| Release severity | **Medium** (document limitation; do not oversell) |
| Bounded remediation | UX: require/surface semantics; fail with actionable errors; keep agent-assisted |
| Verification | Synthetic handoffs with/without semantics |
| Complexity | Low–Medium |

### D. Noisy `NO_MATCHING_*` gap findings

| Field | Content |
| --- | --- |
| Evidence | High volume on broad scopes; pilot guidance treats as review hints |
| Root cause | Derived scenarios without assertion match |
| User workflow | `detect_test_gaps` overwhelms newcomers |
| Release severity | **Medium** for trust; Low for safety |
| Bounded remediation | Default narrower scopes; severity/labels clarifying “hint”; docs |
| Verification | Scoped gap counts + false-alarm qualitative review |
| Complexity | Low–Medium |

### E. Stale artifact handling

| Field | Content |
| --- | --- |
| Evidence | MCP loaders report STALE/INCOMPATIBLE; fail closed; pilot: refresh graph/docs/TI together |
| Root cause | Multi-artifact pipeline without unified refresh CLI |
| User workflow | Confusing errors until internals known |
| Release severity | **High for alpha DX** |
| Bounded remediation | CLI `docs/tests status|prepare`; single refresh story in README |
| Verification | Deliberate hash drift → clear codes + recovery steps |
| Complexity | Medium |

### F. Incomplete artifact generation workflows

| Field | Content |
| --- | --- |
| Evidence | MCP docs: “MCP will not run this for you”; TI tools require `.fssync/test-intelligence/current.json`; no CLI |
| Root cause | F9/F10 APIs exist; productization CLI not built; pack omits packages |
| User workflow | Newcomers cannot reach 12 of 19 tools without monorepo knowledge |
| Release severity | **Critical for stated product positioning** |
| Bounded remediation | Minimal prepare commands + fix pack to include docs/TI/passive; update README tool counts |
| Verification | Clean-room install → prepare → MCP list/read tools |
| Complexity | Medium–High |

### G. User-facing error handling

| Field | Content |
| --- | --- |
| Evidence | `doctor` / `formatError` / MCP explicit error codes are strong for scan; docs/TI errors assume artifact literacy |
| Root cause | Incomplete end-to-end productization |
| User workflow | Recovery from missing OpenAPI good; recovery from missing TI opaque |
| Release severity | **Medium–High** |
| Bounded remediation | Map error codes to next commands; align README with 19 tools |
| Verification | Scripted missing-config / missing-artifact matrix |
| Complexity | Low–Medium |

---

## 11. Release blockers vs alpha backlog

### Must-fix before public `v0.1.0-alpha`

1. Choose and add LICENSE (+ NOTICE if Apache-2.0); align package metadata (remove preview MIT lie)
2. Repair `pack:preview` (or successor) to include `@fssync/docs`, `@fssync/test-intelligence`, `@fssync/test-execution/passive` as needed for 19-tool MCP
3. Ship **user-facing** artifact prepare/status commands (or temporarily **disable** docs/TI tools in default alpha and document 7-tool mode honestly)
4. Resolve README/skill **7 vs 19** documentation drift
5. Public-export safety plan: sanitized repo/export; purge/redact Synprivx/Synprivy proprietary derivatives from anything published
6. Keep controlled execution **off** the public happy path
7. Declare supported platforms with evidence honesty (Linux verified; others unverified)

### Should-fix for trust (can follow quickly after tag)

- Publish-endpoint impact (A)
- Graph membership gaps (B) transparency
- Gap noise defaults (D)
- GenerationSemantics UX (C)
- Codex verification pass
- CI workflow for `test:release`
- Optional Roslyn binary distribution story (or document “build from source”)

### Explicitly out of alpha

- Monetization systems
- Claiming production readiness or token savings
- General untrusted-code execution
- Auto-apply / auto-repair
- F11 feature expansion beyond release readiness

---

## 12. Suggested alpha narrative (when unblocked)

> FullStack Sync AI `v0.1.0-alpha` is a **local-first**, **read-mostly** intelligence toolkit for React/TypeScript (+ optional NestJS/ASP.NET/OpenAPI) that helps coding agents with contract scanning, dependency impact, and optional Living Documentation / Test Intelligence over **persisted artifacts**. It does **not** execute your app tests by default, does **not** call an LLM itself, and does **not** claim requirement satisfaction or safe-to-skip guarantees.

---

## 13. Artifacts read (non-exhaustive)

- `AGENTS.md`, `README.md`, `docs/architecture.md`, ASP.NET / Living Docs / Test Intelligence / Test Execution ADRs
- `docs/iterations/f10-10-real-world-test-intelligence-evaluation.md`, `f10-test-intelligence-final-report.md`, `f10-final-acceptance-matrix.json`
- `docs/roadmap/f10-final-remediation-backlog.md`, `docs/pilot/test-intelligence-developer-pilot-guide.md`
- `docs/mcp-integration.md`, `docs/mcp/test-intelligence-tools.md`, `docs/mcp/test-intelligence-agent-guide.md`, living-documentation MCP docs
- `docs/developer-preview-guide.md`, `docs/integrations/cursor-and-codex.md`
- Root/workspace package manifests, `scripts/pack-preview.mjs`, CLI/MCP entrypoints, `.gitignore`, `.cursor/mcp.example.json`, `tools/csharp-analyzer/README.md`

Campaign raw trees under `.local/` were **not** re-read in full.

---

## 14. Authorization boundary preserved

- No implementation beyond this audit document
- No package publish
- No repository visibility change
- No git history rewrite
- No secret values copied into this report

**Stop for architect review.** Next authorized iteration should pick: (1) sanitized public-export plan, (2) pack+CLI remediation for alpha surface, (3) license decision — in that dependency order unless architect overrides.
