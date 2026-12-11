# F15-R2 — External MCP Provider Foundation & Official SAP Documentation Intelligence

- **Status:** Implementation accepted for feature branch verification
- **Date:** 2026-12-11
- **Based on:** F15-R1 research evidence + owner F15-R2 brief
- **Depends on:** External MCP Intelligence Federation ADR; External MCP threat model; F14 evidence/lifecycle contracts

## Objective

Implement the **minimal reusable MCP client foundation** and the first production-oriented SNAPSHOT path for **official SAP CAP documentation intelligence**, without enabling silent live acquisition or replacing existing CSN/OData/SARIF importers.

Strategic principle: **Reuse specialized intelligence. Own application understanding.**

## Owner decisions preserved

- Accept F15-R1 verdict `F15_R1_EXTERNAL_MCP_RESEARCH_PARTIAL` with independent status distinctions.
- No public npm release in this iteration.
- SAP CAP Node.js / TypeScript remain the near-term focus.
- Do not implement a generic MCP gateway.

## In scope

1. Minimal reusable MCP client foundation inside `@fssync/intelligence` (`external-mcp/`)
2. Explicit provider configuration (default **DISABLED**)
3. Allowlisted capabilities (`search_docs` only for SAP CAP MCP)
4. Approved acquisition boundary (**SNAPSHOT**; LIVE_OPT_IN rejected)
5. Version pin `@cap-js/mcp-server@0.1.0` with isolated onnxruntime override `1.31.1`
6. Structured + semantic result validation (authentic Capire text)
7. Evidence normalization into `imported-tool-claim` projections (`technicalReferenceOnly`, `notARequirement`)
8. Explicit CLI acquisition: `fssync intelligence acquire-sap-docs --authorize-snapshot`
9. Persist under `.fssync/intelligence/providers/sap-cap-docs/`
10. Opt-in context integration via existing `includeIntelligence` budget competition (`sapDocs`)
11. Security debt closure extending F15-R1 adversarial suite
12. Authentic official SAP MCP `search_docs` verification (≥10 CAP queries)

## Out of scope

- Transparent MCP proxy / arbitrary tool endpoint
- New production MCP tools (inventory remains **19**)
- `search_model` / CAP compiler execution
- SonarQube / Storybook / Sentry / Grafana / GitHub production integration
- Automatic provider installation / `npx` during acquisition or context
- npm publication / release tags / `main` merge
- Deep CAP semantic analysis tracks (later SAP roadmap)

## Package boundary

- Foundation + SAP SNAPSHOT adapter live in `@fssync/intelligence`.
- `@modelcontextprotocol/client` is used for stdio client lifecycle.
- `@cap-js/mcp-server`, ONNX, and embedding models are **not** package dependencies.
- Provisioning is isolated under `.local/providers/sap-cap-mcp` via `tools/providers/sap-cap-mcp/provision.mjs`.

## Acceptance gates

| Id | Gate | Expected |
| --- | --- | --- |
| R2-A1 | Default DISABLED preserves zero provider process overhead | PASS |
| R2-A2 | SNAPSHOT acquisition persists normalized docs evidence | PASS |
| R2-A3 | Ordinary `get_task_context` does not live-call external MCP | PASS |
| R2-A4 | Allowlist denies `search_model` | PASS |
| R2-A5 | Authentic `search_docs` retrieval VERIFIED | PASS |
| R2-A6 | Offline/pre-provisioned path documented with measured network behavior | PARTIAL (warm offline OK; unshare not permitted) |
| R2-A7 | Evidence does not override approved requirements | PASS |
| R2-A8 | Production MCP inventory remains 19 | PASS |
| R2-A9 | Mandatory regression profiles PASS | (recorded in iteration report) |
| R2-A10 | No npm publication | PASS |

## Stop line

Do not enable LIVE_OPT_IN. Do not publish npm. Do not mutate `v0.1.0-alpha.1`.
