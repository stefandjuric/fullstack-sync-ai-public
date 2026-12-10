# FullStack Sync AI

**Give your AI coding agent a deeper understanding of your application.**

FullStack Sync AI is a local-first Application Knowledge Infrastructure for developers and AI coding agents. It builds source-backed knowledge about frontend components, backend endpoints, API contracts, architecture, dependencies, business rules, requirements, tests, change impact, and potential test gaps — then exposes that knowledge through a CLI and an MCP server your coding agent can query.

> **Status:** Pre-1.0 developer preview. License: **Apache-2.0**. The canonical public development branch is **`develop`** (complete product source, including Living Documentation, Test Intelligence, SARIF/intelligence foundations, and eval harnesses). `main` / `v0.1.0-alpha.1` preserve the earlier alpha snapshot. Full open-source availability is **not** stable release maturity. npm publication remains a **separate** owner-authorized step (`private: true` until then). See [ROADMAP.md](ROADMAP.md) and [docs/development-workflow.md](docs/development-workflow.md).

It is **not** a replacement for coding agents, static analyzers, test runners, or observability systems. Analysis is static and incomplete by design: prefer a missed finding over a guessed one.

## 1. Product overview

FullStack Sync AI runs on your machine. It reads configured TypeScript/React sources, a local OpenAPI 3.x JSON contract, and optionally NestJS or ASP.NET Core backend sources. It does not execute scanned application code, start your services, call an AI provider, or upload telemetry.

Typical workflow:

1. Install the local preview package.
2. `fssync init` → `fssync doctor`.
3. `fssync scan` for contract findings.
4. `fssync refresh` to generate Living Documentation and Test Intelligence under `.fssync/`.
5. Connect an MCP client and ask grounded questions about the application.

## 2. Why structured application knowledge matters

Coding agents work from chat context and whatever files they open. Structured, evidence-backed application knowledge helps them:

- Locate the right components, endpoints, and contracts faster.
- Distinguish observed behavior from approved requirements.
- Inspect static change impact without claiming runtime safety.
- Explore existing tests and evidence-backed potential gaps.

The tool stores a description of a task as metadata; production retrieval uses explicit seeds and graph walks, not free-form guessing.

## 3. Supported capabilities

| Capability | Status |
| --- | --- |
| OpenAPI contract scan (`scan`) | ENABLED_BY_DEFAULT |
| Dependency graph + change impact | ENABLED_BY_DEFAULT |
| Living Documentation + Test Intelligence (`refresh`) | ENABLED_BY_DEFAULT |
| MCP read-only tools (19 production) | ENABLED_BY_DEFAULT |
| NestJS static backend analysis | AVAILABLE_WITH_EXPLICIT_CONFIGURATION |
| ASP.NET Core Roslyn analysis | AVAILABLE_WITH_EXPLICIT_CONFIGURATION (source-build) |
| ASP.NET Core static subset | AVAILABLE_WITH_EXPLICIT_CONFIGURATION (`auto` fallback) |
| Experimental hybrid / adaptive context modes | EXPERIMENTAL (opt-in tool args) |
| Compact task context representation | EXPERIMENTAL (opt-in; serialized **character** budgets ≠ measured LLM **token** savings) |
| Passive SARIF / intelligence import (`@fssync/intelligence`) | AVAILABLE (imported-tool-claim only) |
| Passive SAP CAP CSN import (`importCsnArtifact`) | AVAILABLE (library + `fssync intelligence import`; imported-tool-claim semantic model only; no cds) |
| Cross-provider correlation (`correlateProviders`) | AVAILABLE (library + `fssync intelligence correlate`; evidence proposals/hooks; not dependency-graph edges) |
| Provider discovery / lifecycle (`assessProviderLifecycle`) | AVAILABLE (library + `fssync intelligence discover/status`; discovery ≠ import/analysis) |
| Passive OData V4 metadata import (`importODataArtifact` / `importODataArtifacts`) | AVAILABLE (library + `fssync intelligence import/refresh`; multi-artifact inventory F15.1; local EDMX only; imported-tool-claim; no runtime/CAP proof) |
| Incremental intelligence orchestration (`refreshIncrementalIntelligence`) | AVAILABLE (library + `fssync intelligence refresh`; fingerprint-driven passive provider refresh + monolithic correlation when required; not analyzer file-scoped incrementality) |
| Intelligence CLI (`fssync intelligence …`) | AVAILABLE (F15.2; discover/status/import/refresh/correlate; passive; no new MCP tools) |
| Unified application context intelligence (`includeIntelligence`) | AVAILABLE (opt-in on existing `get_task_context`; library packing in `@fssync/context`; default off; MCP inventory still 19) |
| Authentic SAP CAP evaluation (F14.8 L0/L1) | AVAILABLE (eval harness + isolated provisioner; no production `cds`; see `docs/integrations/f14-8-authentic-evaluation.md`) |
| Retrieval / MCP evaluation harness (`@fssync/eval`) | AVAILABLE (deterministic; no AI provider) |
| Experimental test planning / generation | EXPERIMENTAL |
| Passive execution-report inspection | AVAILABLE (persisted reports only) |
| Controlled target test execution | DISABLED_FOR_PUBLIC_ALPHA |

See [docs/capability-matrix.md](docs/capability-matrix.md) for the full matrix and limitations.

## 4. Quickstart

**Prerequisites (supported configuration):** Node.js `>=22`, npm (or pnpm/yarn for install).  
**Verified environment (F11.6):** Linux x86_64, Node.js 24.14.1 host and Node 22 Alpine Docker install smoke. Windows and macOS are not claimed as verified.

```bash
# 1. Install the local preview tarball (package is not published)
npm install --ignore-scripts --no-fund --no-audit \
  /path/to/fullstack-sync-ai-0.1.0-preview.1.tgz

# 2. Verify
./node_modules/.bin/fssync --version   # 0.1.0-preview.1

# 3. Initialize and check a project
./node_modules/.bin/fssync init --project /path/to/your-app
./node_modules/.bin/fssync doctor --project /path/to/your-app

# 4. Contract scan + Application Intelligence refresh
./node_modules/.bin/fssync scan --project /path/to/your-app
./node_modules/.bin/fssync refresh --project /path/to/your-app
./node_modules/.bin/fssync status --project /path/to/your-app

# 5. Start MCP (stdio)
./node_modules/.bin/fssync-mcp
```

Verified internal candidate checksum (F13.2b) is recorded in [docs/quickstart.md](docs/quickstart.md) and [docs/iterations/f13-2b-owner-decision-form.md](docs/iterations/f13-2b-owner-decision-form.md) (not inlined here so the preview tarball checksum stays stable).

Full walkthrough: [docs/quickstart.md](docs/quickstart.md). Synthetic demo: [docs/demonstration-fixture.md](docs/demonstration-fixture.md) (`fixtures/valid-project`).

> **Pending publication:** Public `npm install fullstack-sync-ai` examples are not authorized. `npm view fullstack-sync-ai` returned HTTP 404 as of 2026-12-06 (unpublished). That check does not reserve the name or grant publication rights.

### Roslyn (ASP.NET Core)

The Roslyn analyzer is **not** bundled in the npm tarball. Build `tools/csharp-analyzer` with .NET SDK ≥ 8 and set `FSSYNC_CSHARP_ANALYZER` to the Release DLL, or use `backend.csharpAnalyzer=auto` (explicit static-subset fallback labeling). `csharpAnalyzer=roslyn` never silently downgrades when the DLL is missing.

## 5. CLI overview

| Command | Purpose |
| --- | --- |
| `fssync init` | Discover layout; write or preview `fssync.config.json` |
| `fssync doctor` | Check Node, config, OpenAPI, backend analyzer, MCP readiness |
| `fssync scan` | Contract-only OpenAPI comparison (does not write `.fssync/` intelligence) |
| `fssync status` | Artifact availability and freshness (**zero analyzers**) |
| `fssync refresh` | Generate/refresh Living Documentation + Test Intelligence under `.fssync/` |
| `fssync explain` | Explain rule IDs / topics (`supported`, `exit-codes`, `modes`) |
| `fssync impact` | Static dependents of a graph node or API operation |
| `fssync mcp` | Start the local MCP stdio server (19 production tools) |

`scan` ≠ `refresh` ≠ `status`. Contract findings come from `scan`. MCP documentation and Test Intelligence tools need a prior `refresh`. Unchanged sources can yield `NO_CHANGE` refresh with zero analyzer invocations. Source edits require an explicit refresh.

Full reference: [docs/cli-reference.md](docs/cli-reference.md).

## 6. MCP integration

Default production discovery registers **19** read-only tools:

- **Scanner / graph (7):** `scan_project`, `get_findings`, `get_contract_operation`, `get_scan_summary`, `get_dependency_graph`, `get_change_impact`, `get_task_context`
- **Living Documentation (6):** `list_features`, `get_feature_context`, `get_business_rules`, `get_requirements`, `detect_documentation_drift`, `get_documentation_status`
- **Test Intelligence (6):** `get_test_context`, `get_affected_tests`, `detect_test_gaps`, `plan_tests`, `generate_tests`, `get_test_quality`

Planning and generation are **EXPERIMENTAL**. Controlled execution is **not** exposed. `get_test_quality` is passive over persisted reports only.

Project-scoped Cursor example (installed package):

```json
{
  "mcpServers": {
    "fullstack-sync-ai": {
      "command": "fssync-mcp",
      "args": []
    }
  }
}
```

Copy from [`.cursor/mcp.example.json`](.cursor/mcp.example.json). Do not edit global editor settings automatically. Details: [docs/mcp-integration.md](docs/mcp-integration.md), [docs/integrations/cursor-and-codex.md](docs/integrations/cursor-and-codex.md).

## 7. Practical examples

Reproducible workflows on synthetic fixtures:

- Understand architecture and dependencies
- Trace React → OpenAPI → backend endpoints
- Inspect business-rule observations vs approved requirements
- Analyze static change impact
- Explore tests, potential gaps, experimental plans and proposals
- Refresh after source changes

See [docs/use-cases.md](docs/use-cases.md) and [docs/developer-onboarding.md](docs/developer-onboarding.md).

## 8. Supported technologies

| Layer | Support | Notes |
| --- | --- | --- |
| React + TypeScript (`.ts` / `.tsx`) | Supported | `fetch`, axios, wrappers, components/hooks, Zustand |
| TanStack Query | Supported | Queries, mutations, keys, invalidation warnings |
| OpenAPI 3.x JSON | Supported | Local file; local `#/` `$ref` only |
| NestJS (TypeScript) | Supported | Controllers, DTOs, guards, modules (static) |
| ASP.NET Core | Partial | Static subset always; Roslyn with .NET SDK ≥ 8 + built analyzer |
| Vue / Angular / Svelte / React Native / `.js` | Not supported | Reported by discovery / doctor |

## 9. Current limitations

- Static analysis only — dynamic URLs, reflection, and unsupported clients become `UNRESOLVED_CALL` or are skipped.
- Business-rule observations are not approved requirements.
- Static test discovery is not execution evidence; potential gaps are not confirmed missing coverage.
- Impact reachability is not a runtime or breakage prediction; `NO_IMPACT_IDENTIFIED` is not “safe to change”.
- Experimental planning/generation must not be treated as compiled or executed.
- Controlled target execution: `DISABLED_FOR_PUBLIC_ALPHA`.
- Live embedding / L2–L3 agent evaluation tracks remain deferred where noted in F14 docs.
- Compact/hybrid size wins are reported as serialized character (and related) metrics — **do not** treat them as measured LLM token savings.
- Scan report `--output` paths must stay under `--project` (absolute/traversal escapes rejected; see CLI reference).
- Verified on Linux x86_64 only for clean-environment install.

## 10. Architecture overview

Monorepo packages analyze OpenAPI, React, NestJS/ASP.NET, build an in-memory dependency graph, assemble bounded task context, persist Living Documentation and Test Intelligence, and expose CLI + MCP adapters. Packages do not call AI providers. See [docs/architecture.md](docs/architecture.md) and [docs/architecture/](docs/architecture/).

## 11. Privacy and security

Analysis stays local. Artifacts are written under the project’s `.fssync/` directory. When you connect an MCP client (Cursor, Codex, or another host), **tool outputs may leave the machine** via that client’s model provider. Do not pass `.env` or secret files as `configPath`. See [SECURITY.md](SECURITY.md).

## 12. Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Synthetic fixtures and regression tests are the expected contribution path for analyzer rules.

## 13. Roadmap

Release readiness and blockers: [docs/roadmap/open-source-release-roadmap.md](docs/roadmap/open-source-release-roadmap.md). Product vision (non-normative): [docs/roadmap/application-intelligence-vision.md](docs/roadmap/application-intelligence-vision.md). Draft launch copy lives under `docs/launch/` and remains unpublished.

## 14. License status

Owner Decision A selected **Apache License 2.0**. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Preview packages stamp `license: "Apache-2.0"` and keep `private: true`. Public `v0.1.0-alpha` remains **NOT_READY_FOR_PUBLICATION** until remaining owner decisions in [docs/owner-release-decision-checklist.md](docs/owner-release-decision-checklist.md) / [docs/iterations/f13-2b-owner-decision-form.md](docs/iterations/f13-2b-owner-decision-form.md) are completed.

## Further documentation

| Doc | Purpose |
| --- | --- |
| [docs/quickstart.md](docs/quickstart.md) | Verified installation and first useful result |
| [docs/cli-reference.md](docs/cli-reference.md) | CLI commands including F15.2 `intelligence` |
| [docs/integrations/intelligence-cli-quickstart.md](docs/integrations/intelligence-cli-quickstart.md) | Verified preview-package intelligence CLI + MCP quickstart (F15.2.1) |
| [docs/integrations/cursor-intelligence-validation.md](docs/integrations/cursor-intelligence-validation.md) | Owner Cursor IDE checklist (manual pending) |
| [docs/mcp-integration.md](docs/mcp-integration.md) | MCP tools, trust model, budgets |
| [docs/troubleshooting.md](docs/troubleshooting.md) | Recovery guidance |
| [docs/capability-matrix.md](docs/capability-matrix.md) | Capability and limitation matrix |
| [docs/demonstration-fixture.md](docs/demonstration-fixture.md) | `fixtures/valid-project` demo |
