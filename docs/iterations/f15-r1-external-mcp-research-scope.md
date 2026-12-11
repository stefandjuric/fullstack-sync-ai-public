# F15-R1 — External MCP Intelligence Federation Research Scope

- **Iteration:** F15-R1
- **Date:** 2026-12-11
- **Branch:** `feature/f15-r1-external-mcp-intelligence-research`
- **Starting public develop HEAD:** `418b2777dfdc76a435a8bedfae44e9cebb27285a`
- **Previous F15.2.2 feature HEAD:** `cd9a458af88936e3b52f8465691318153d716e5e`
- **Canonical remote:** `git@github.com:stefandjuric/fullstack-sync-ai-public.git`
- **Release tag integrity:** `v0.1.0-alpha.1` → `e24308c09aa8a8bc2fe45269f33b09094f59bcef` (unchanged)

## Strategic principle

**Reuse specialized intelligence. Own application understanding.**

FullStack Sync AI must not unnecessarily reproduce capabilities already provided by established tools. External MCP servers may supply specialized evidence. FullStack Sync AI remains authoritative for application structure, business knowledge, correlation, freshness, ranking, and task context.

## Owner decisions accepted into this iteration

| Decision | Status |
| --- | --- |
| `F15_2_2_RELEASE_CANDIDATE_PREPARATION_COMPLETE` | Accepted |
| `RELEASE_CANDIDATE_READY` | Accepted |
| Publication eligibility | Remains `NOT_READY_FOR_PUBLICATION` |
| Next public npm release | Deferred until comprehensive SAP CAP Enterprise Intelligence is implemented and evaluated |
| Proposed `0.2.0-alpha.1` | Future release target only — not authorized for publication |
| Near-term product focus | SAP CAP Node.js and TypeScript |
| Public open-source development | Continue through meaningful individual commits |

## Accepted F15.2.2 baseline (preserve)

| Gate | Expected |
| --- | --- |
| Standard regression profile | 990 passed, 0 failed, 10 skipped |
| Provisioned CAP profile | 999 passed, 0 failed, 1 optional Model2Vec skip |
| Typecheck / Roslyn source-build / pack-preview / no-execution | PASS |
| MCP inventory | 19 |
| Export plan | `PLAN_READY`, zero blocking findings, `reviewRequiredCount=0` |
| A21 selective-refresh correlation freshness | Corrected and preserved |
| Timeout flakes under parallel load | Record explicitly; do not hide with unlimited retries |

The previous preview package remains a historical candidate. Its checksum does not represent subsequent development builds.

## Three complementary acquisition mechanisms

| Mechanism | Role | Examples |
| --- | --- | --- |
| Native Intelligence | Owned by FullStack Sync AI | Source analysis, dependency graph, business knowledge, Test Intelligence, impact, correlation, retrieval, context optimization, freshness/provenance |
| Passive Intelligence | Previously generated artifacts | SARIF, SAP CSN, OData EDMX, OpenAPI, future SBOM/coverage/runtime/UI metadata |
| External MCP Intelligence | Reviewed specialized MCP servers | SAP docs/platform knowledge, SonarQube claims, UI docs, runtime observations, lifecycle evidence |

All three must contribute through compatible existing evidence and context contracts. Do **not** introduce a second authoritative dependency graph, retrieval engine, evidence identity system, or business knowledge store.

## Non-goals for F15-R1

- Production MCP gateway or transparent proxy
- Production external MCP execution during ordinary context requests
- Automatic provider package installation
- F15-R2 implementation
- F15.3 / deep CAP feature implementation
- npm publication, release tag changes, or `main` merge
- Live SonarQube analysis or mutating operations
- Private/customer artifact publication
- Competing evidence taxonomy

## Research workstreams

1. Architecture audit of existing F14 provider/lifecycle/evidence/security contracts
2. External provider catalog with pinned versions/commits and licensing notes
3. Native vs passive vs MCP vs API vs none decision matrix
4. SAP CAP MCP and SonarQube MCP deep research
5. Shared External MCP Provider Layer design (disabled / snapshot / live-opt-in)
6. Evidence normalization and correlation research
7. Security threat model against authoritative MCP guidance
8. Isolated mock MCP feasibility prototype + second-provider abstraction test
9. Optional authentic SAP CAP MCP documentation-search feasibility under research authorization
10. Comparative context/performance evaluation on a public-safe corpus
11. ADR, SAP-first roadmap update, and F15-R2 specification
12. Regression verification without weakening mandatory gates

## Verdict placeholders

Final iteration verdict will be one of:

- `F15_R1_EXTERNAL_MCP_RESEARCH_COMPLETE`
- `F15_R1_EXTERNAL_MCP_RESEARCH_PARTIAL`
- `F15_R1_EXTERNAL_MCP_RESEARCH_BLOCKED`

Production integration status for this iteration must remain **`NOT_IMPLEMENTED`**.
Publication eligibility remains **`NOT_READY_FOR_PUBLICATION`**.
