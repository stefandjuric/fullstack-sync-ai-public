# SAP CAP Enterprise Intelligence — SAP-first roadmap

- **Date:** 2026-12-11
- **Owner decision:** Defer the next public npm release until comprehensive SAP CAP Enterprise Intelligence has been implemented and evaluated.
- **Focus:** CAP **Node.js** and **TypeScript** first. Do **not** claim comprehensive CAP Java support.
- **Publication eligibility:** Remains `NOT_READY_FOR_PUBLICATION`.
- **Proposed version `0.2.0-alpha.1`:** Future release target only — not authorized for publication by F15-R1.

## Compatibility with existing specifications

Preserve existing F15.3+ / F14 SAP authoritative specifications where present. Do **not** formally renumber without reconciliation. This document proposes sequencing that is compatible with those specs.

## Proposed sequencing

| Order | Track | Notes |
| --- | --- | --- |
| 1 | F15-R2 External MCP foundation + official SAP documentation intelligence | Minimal client + SNAPSHOT docs acquisition |
| 2 | CAP source location intelligence | Implemented in F15.3.1 (Hybrid D; LIVE_OPT_IN still rejected) |
| 3 | CDS semantic lineage (aspects, extensions, inheritance, projections) | Implemented in F15.4 (Hybrid D′; CSN-local lineage; handlers/CQL deferred) |
| 4 | CAP event handler semantic analysis | Implemented in **F15.5** (static Node/TS handler binding via upstream lookup precedence; no target app execution; see `docs/iterations/f15-5-implementation-report.md`) |
| 5 | SAP change impact | **F15.6** — specification only (`docs/specifications/f15-6-sap-change-impact-intelligence-specification.md`); review list over lineage + handlers + OData + graph, not breakage prediction |
| 6 | CQL / CQN understanding | Query/shape intelligence |
| 7 | Authorization (`@restrict`, roles) | Correlate docs + model + handlers |
| 8 | Transactions | Handler/tx boundaries |
| 9 | Draft behavior | Draft-enabled entities/services |
| 10 | External services / S/4HANA integrations | Destination/service bindings as evidence |
| 11 | Business events / messaging | Event definitions and emitters |
| 12 | SAP Fiori / UI5 | Prefer UI5/Fiori MCP read-only + passive manifests |
| 13 | CAP Test Intelligence | Extend TI for CAP tests without execution claims |
| 14 | SAP BTP configuration | Passive/service bindings metadata |
| 15 | Unified SAP Enterprise Context | Budgeted CAP-aware task context |
| 16 | Retrieval and performance evaluation | Authentic CAP corpora; no false token claims |
| 17 | Independent enterprise evaluation | Non-author pilot after deep capabilities |

## External MCP tracks (subsequent unless required)

- SonarQube MCP / portfolio quality
- Storybook MCP
- Sentry / Grafana runtime providers
- GitHub lifecycle MCP

These remain subsequent unless a bounded dependency is required for SAP evaluation.

## Release messaging

The next public release should represent **meaningful deep SAP CAP capabilities**, not merely technical package readiness after F15.2.2.
