# F15-R2 — External MCP Provider Foundation & Official SAP Documentation Intelligence

- **Status:** Specification only (do **not** implement during F15-R1)
- **Date:** 2026-12-11
- **Based on:** F15-R1 research evidence
- **Depends on:** External MCP Intelligence Federation ADR; External MCP threat model; F14 evidence/lifecycle contracts

## Objective

Implement the **minimal reusable MCP client foundation** and the first production-oriented SNAPSHOT path for **official SAP CAP documentation intelligence**, without enabling silent live acquisition or replacing existing CSN/OData/SARIF importers.

## In scope

1. Minimal reusable MCP client foundation inside an appropriate package boundary (prefer extending `@fssync/intelligence` contracts; avoid monorepo reorganization)
2. Explicit provider configuration (default **DISABLED**)
3. Allowlisted capabilities (`search_docs` only for SAP CAP MCP in this iteration)
4. Approved acquisition boundary (**SNAPSHOT** first; LIVE_OPT_IN interfaces may be stubbed but not enabled)
5. Version compatibility pins for `@cap-js/mcp-server@0.1.0` (or newer reviewed pin)
6. Structured result validation
7. Evidence normalization into `EvidenceReference` / `imported-tool-claim` compatible observations
8. SAP documentation acquisition under explicit authorization
9. Cache and snapshot integration under `.fssync/intelligence/`
10. Existing context integration (compete in current budgets; no production budget inflation)
11. Security verification extending F15-R1 adversarial suite
12. Actual official SAP MCP protocol evaluation with successful `search_docs` retrieval (resolve onnxruntime/offline provisioning blockers observed in F15-R1)

## Out of scope

- Transparent MCP proxy / arbitrary tool endpoint
- Exposing new production MCP tools beyond inventory **19** unless separately authorized
- `search_model` / CAP compiler execution in production defaults
- SonarQube / Storybook / Sentry / Grafana / GitHub production integration
- Fiori mutating generators
- Automatic provider installation
- npm publication / release tags / `main` merge
- Deep CAP semantic analysis (handlers, CQL/CQN, drafts, etc. — later SAP track)

## Acceptance gates (draft)

| Id | Gate |
| --- | --- |
| R2-A1 | Default DISABLED preserves zero process/network overhead |
| R2-A2 | SNAPSHOT acquisition persists normalized docs evidence with provenance |
| R2-A3 | Ordinary `get_task_context` does not live-call external MCP |
| R2-A4 | Allowlist denies `search_model` and mutating tools |
| R2-A5 | Authentic `search_docs` retrieval VERIFIED on pinned CAP MCP |
| R2-A6 | Offline/pre-provisioned embedding path documented with measured network behavior |
| R2-A7 | Evidence does not override approved requirements |
| R2-A8 | Production MCP inventory remains 19 |
| R2-A9 | Mandatory regression profiles PASS |
| R2-A10 | No npm publication |

## Preferred approach confirmation

F15-R1 **supports** the preferred approach (fssync as MCP client + SNAPSHOT acquisition + evidence normalization). It does **not** support transparent proxying. Authentic docs retrieval remains an environment/dependency remediation item for F15-R2, not a reason to abandon federation.

## Suggested package touchpoints

- `@fssync/intelligence` — contracts, normalize/correlate/persist/project
- CLI acquisition command (explicit) — later wiring, not silent refresh default
- MCP — passive consumption of persisted projections only
- Research harness may remain under `tools/research/external-mcp/` for adversarial fixtures

## Stop line

Implement F15-R2 only after this specification is accepted in a dedicated iteration. Do not implement F15-R2 during F15-R1.
