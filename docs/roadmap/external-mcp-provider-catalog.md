# External MCP Provider Catalog (versioned)

- **Catalog version:** `0.1.0-research`
- **Date:** 2026-12-11
- **Status:** Research candidates only — **not** production-integrated
- **Authoritative detail:** `docs/iterations/f15-r1-provider-capability-matrix.json`

## Principle

Reuse specialized intelligence. Own application understanding.

## Official providers researched in F15-R1

| Id | Package / image | Pinned research version | License (observed) | Preferred fssync mode |
| --- | --- | --- | --- | --- |
| sap-cap-mcp | `@cap-js/mcp-server` | `0.1.0` / `657bd80…` | Apache-2.0 | External MCP for `search_docs`; keep passive CSN for model |
| sap-ui5-mcp | `@ui5/mcp-server` | `0.3.3` / `c0df687…` | Apache-2.0 | Later UI5 track; read-only allowlist |
| sap-fiori-tools-mcp | `@sap-ux/fiori-mcp-server` | `1.18.12` | Apache-2.0 | Later; docs-only first; deny generators by default |
| sonarqube-mcp | SonarSource MCP `1.34.0.5518` | tag commit `0e9e75ee…` | SonarSource terms — review before redistribute | Prefer SARIF; MCP complementary |
| storybook-mcp | `@storybook/addon-mcp` | pin with Storybook ≥10.6 | MIT (confirm at pin) | Prefer passive CSF/index; MCP later |
| sentry-mcp | `@sentry/mcp-server` `4.8.0` | npm 4.8.0 | FSL-1.1-ALv2 | Snapshot exports first; live opt-in later |
| grafana-mcp | `mcp-grafana` | `v2.7.0` | Apache-2.0 | Deferred behind SAP track |
| github-mcp | `github/github-mcp-server` | `v2.3.0` | MIT | Agent-direct short-term; optional later |

## Explicit non-substitutions

- Do **not** replace SARIF with SonarQube MCP.
- Do **not** replace SAP CSN / OData importers with CAP/Fiori MCP model/metadata tools.
- Do **not** expose arbitrary upstream tools through the production fssync MCP inventory (remains **19**).

## Implementation status

| Layer | Status |
| --- | --- |
| Research catalog | Complete (F15-R1) |
| Production client foundation | NOT_IMPLEMENTED (planned F15-R2) |
| Official SAP docs acquisition | PARTIAL authentic feasibility (protocol OK; embeddings blocked in research env) |
| Live Sonar backend | NOT_VERIFIED |
