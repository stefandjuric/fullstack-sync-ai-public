# F12 — Public Documentation Structure (Frozen)

**Iteration:** F12  
**Date:** 2026-12-06  
**Branch / HEAD:** `feature/context-budget-optimization` / `7f4bc1e`  
**Product status:** Local developer preview `0.1.0-preview.1`  
**Public release:** `NOT_READY_FOR_PUBLICATION`

## Session recovery

| Field | Observed |
| --- | --- |
| Repository | Local development checkout of FullStack Sync AI (identity verified in-session) |
| Branch | `feature/context-budget-optimization` (matches prior report) |
| HEAD | `7f4bc1e3cdb2a3f7fc3ef786f3cf16c0aacec36d` (matches prior report) |
| Working tree | Substantial uncommitted F1–F11.6 work preserved (no reset/clean/stash) |
| Preview tarball | `.local/pack-preview/fullstack-sync-ai-0.1.0-preview.1.tgz` |
| SHA-256 | `90eeea7bc7df2b8273ec13c5184ce431b8a3052bde6b64691bab69c2fe8104e4` (matches F11.6) |
| Remote | PRIVATE (unchanged) |

## Material discrepancies recovered at session start

1. `README.md` still described a **7-tool** MCP surface and omitted `status` / `refresh`.
2. `docs/integrations/cursor-and-codex.md` and parts of `docs/developer-preview-guide.md` still claimed 7 stable tools.
3. README ASP.NET text still framed Roslyn as a “future bridge” and claimed no .NET SDK was required, contradicting F11.6 Roslyn source-build prerequisites.
4. `docs/mcp-integration.md`, `docs/cli-artifact-lifecycle.md`, and `AGENTS.md` already described the current 19-tool + lifecycle surface.
5. `CONTRIBUTING.md`, `SECURITY.md`, and `.github/` issue templates were missing.
6. Allowlisted F11 iteration narratives and `open-source-release-blockers.json` still contained private-project markers or absolute developer paths.

## Frozen public documentation set

Prefer update-in-place. User-facing truth order:

```text
README.md
├── docs/quickstart.md
├── docs/cli-reference.md
├── docs/cli-artifact-lifecycle.md
├── docs/mcp-integration.md
├── docs/mcp/*
├── docs/integrations/cursor-and-codex.md
├── docs/use-cases.md
├── docs/developer-onboarding.md
├── docs/demonstration-fixture.md
├── docs/capability-matrix.md
├── docs/troubleshooting.md
├── SECURITY.md
├── CONTRIBUTING.md
├── .github/ISSUE_TEMPLATE/*
├── docs/architecture.md + docs/architecture/*
├── docs/pilot/f13-independent-user-pilot-runbook.md
├── docs/owner-release-decision-checklist.md
└── docs/launch/*          (drafts only; unpublished)
```

### Classification freeze

| Class | Paths |
| --- | --- |
| Public user documentation | README, quickstart, CLI/MCP refs, use-cases, onboarding, demonstration, troubleshooting, capability matrix, developer-preview-guide, integrations, docs/mcp, docs/pilot |
| Public architecture documentation | `docs/architecture.md`, `docs/architecture/*` |
| Public contributor documentation | `CONTRIBUTING.md`, `AGENTS.md`, `.github/ISSUE_TEMPLATE/*` |
| Public-compatible examples | `examples/*`, `fixtures/valid-project` (demo via docs) |
| Security / privacy | `SECURITY.md`, README privacy section |
| Release readiness (exportable summaries) | open-source-release-roadmap, blockers (sanitized), owner checklist, F12 iteration evidence |
| Internal evaluation evidence (repo-only; not marketed as user docs) | Most `docs/iterations/*`, `docs/benchmarks/*`, campaign roadmaps |
| Private project material | Explicitly excluded via release-export `privateProjectMarkers` / path deny patterns and `docs/skills/**` |
| Launch drafts (unpublished) | `docs/launch/*` |

## Demonstration fixture choice

**Selected:** `fixtures/valid-project` (policy `bestPublicDemoFixtureCandidate`).

**Why:** Synthetic React + OpenAPI, zero findings, allowlisted, F11.6 verified end-to-end onboarding path.

**Complementary (not primary public demo):** `fixtures/react-aspnet-preview` for Roslyn/ASP.NET; `examples/minimal-react-openapi` and `examples/react-nestjs-tanstack` for smaller walkthroughs.

## Non-goals (F12)

- No new product intelligence capabilities
- No new MCP tools
- No CLI contract changes
- No LICENSE file without owner approval
- No removal of `private: true`
- No publish, outreach, telemetry, or external pilot contact
- No rewrite of historical evaluation reports merely to export them

## V26 absolute `--output` classification

**Classification:** unresolved soft **safety limitation / release blocker candidate**, not an intentional “absolute output is supported” contract.

Help text says `--output` is relative to `--project`. Implementation resolves with `path.resolve`, so absolute paths such as `/tmp/...` write outside the project. Lifecycle artifact paths fail closed. Document actual behavior; do not claim complete path containment.
