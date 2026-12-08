# Application Intelligence v3 — Unified Knowledge Architecture

- **Status:** Accepted as F14.1 foundation specification (documentation only)
- **Date:** 2026-12-08
- **Supersedes:** None. Extends `docs/roadmap/application-intelligence-vision.md`, Living Documentation ADR, Test Intelligence ADR, and artifact lifecycle ADR.
- **Non-goal:** Platform rewrite. Existing React/ASP.NET Core engines remain authoritative.

## 1. Product statement

FullStack Sync AI is evolving from a React/ASP.NET Core application intelligence engine into a **local-first, evidence-backed application intelligence ecosystem** for developers and AI coding agents.

v3 introduces a single logical knowledge model with complementary projections. It does **not** replace the dependency graph, Living Documentation, Test Intelligence, MCP tools, or CLI lifecycle.

## 2. Architectural invariants

| Invariant | Rule |
| --- | --- |
| Local-first | Analysis and queries run on local artifacts; no mandatory cloud service |
| Determinism | Prefer deterministic analyzers/importers; record uncertainty when not |
| Evidence-backed claims | Every claim cites evidence; abstain when evidence is missing |
| Explicit uncertainty | Prefer `unresolved` / `ambiguous` over silent merge |
| Preserve React + ASP.NET Core | Existing analyzers, fixtures, and MCP tools stay valid |
| Protect graph semantics | Dependency traversal direction and edge meanings stay unchanged |
| MCP compatibility | Passive query tools remain the default production surface |
| Preserve approved knowledge | Approved requirements and reviewed associations survive refresh |
| Passive by default | MCP/status do not run analyzers or execute targets |
| Controlled execution disabled | Target execution remains opt-in / disabled for public alpha |
| No mandatory LLM | No AI provider required for core intelligence |
| No auto tool install/exec | External scanners/tools are never installed or executed automatically |

## 3. Four complementary projections

One logical knowledge model, four projections. Cross-links use canonical identities (see correlation ADR). Projections must not collapse into a single undifferentiated graph.

### 3.1 Structural dependency graph (`@fssync/graph`)

- Schema `1.1.0` remains the dependency projection.
- Direction: `source → target` means **target depends on source**.
- Edge types: `DEPENDS_ON`, `CALLS`, `REFERENCES`, `IMPORTS`, `CONSUMES_API`, `USES_HOOK`, `USES_DTO`, `RENDERS`, `ENCLOSED_BY`.
- Node types: `API_OPERATION`, `DTO`, `API_CALL`, `FUNCTION`, `REACT_HOOK`, `REACT_COMPONENT`, `MODULE`, `TEST`.
- Impact / context walks reuse this projection only through explicit relation filters.

**Protection rule:** Quality findings, telemetry events, Git co-change, SARIF results, and coverage hits must **not** become ordinary dependency edges. If linked for exploration, they use a separate relationship family with a non-default traversal policy.

### 3.2 Evidence and semantic facts (`@fssync/docs` EvidenceReference + observations)

- `EvidenceReference` is the shared evidence spine (graph node, SourceChunk, file/symbol/span, hashes, freshness, redaction).
- Semantic facts include business-rule observations, feature candidates, associations, and future provider-normalized facts.
- Observed ≠ approved. Inferred ≠ verified.

### 3.3 Engineering and runtime observations (provider artifacts)

- Passive imports: SARIF, CSN, coverage, OTel exports, SBOM, test reports, Storybook/CSF, etc.
- Claims retain **producer semantics** and are marked `imported-tool-claim` until independently verified.
- Missing results never prove absence of problems.

### 3.4 Human-approved requirements and decisions

- Approved requirements (`req:…`), human-defined features, accepted/rejected associations, and review metadata.
- Normative only after explicit human/import provenance.
- Never auto-approved from observations or tool findings.

## 4. Entity types (logical)

| Family | Examples | Primary owners today |
| --- | --- | --- |
| Project / snapshot | `projectId`, `sourceSnapshotId`, content hash | core / docs / TI / lifecycle |
| Structural symbol | functions, hooks, components, modules, tests | graph + analyzers |
| API contract | OpenAPI ops, routes, DTOs | openapi + core + Roslyn |
| Documentation | features, rules, requirements, associations | `@fssync/docs` |
| Test intelligence | suites, cases, assertions, subjects, plans | `@fssync/test-intelligence` |
| Source units | files, spans, SourceChunks | react-analyzer / core |
| Provider findings | SARIF results, lint issues, vulns | **new** (F14.2+) |
| Domain models | CDS entities/services, OData ops | **new** (CSN slice) |
| Runtime identities | service names, trace resources | **future** |
| Governance | CODEOWNERS, ADR decisions | **future** |

## 5. Relationship families and traversal policies

| Family | Default in impact walk? | Notes |
| --- | --- | --- |
| Dependency (`EDGE_TYPES`) | Yes (relation filter applies) | Existing semantics protected |
| Documentation association | No | Queried via docs APIs |
| Test association | No | Queried via TI APIs |
| Evidence citation | No | Pointers, not edges |
| Finding ↔ entity correlation | No | Exact/inferred/ambiguous/unresolved |
| Co-change / ownership / telemetry | No | Never mixed into default dependents walk |

## 6. Provenance, freshness, contradiction

- Every persisted observation records: provider id/version, input artifact hash, schema version, snapshot id, claim class (`native-observed` | `imported-tool-claim` | `human-approved` | `inferred`).
- Freshness: `current` | `stale` | `historical` | `unknown` relative to `sourceSnapshotContentHash`.
- Contradictions: retain both claims; emit a contradiction finding; never silently drop approved requirements.
- Invalidation: content-hash inventory mismatch or incompatible schema → mark stale/incompatible; prior valid artifacts remain until successful atomic publish.

## 7. Package ownership (proposed)

| Concern | Owner package | Notes |
| --- | --- | --- |
| Dependency graph | `@fssync/graph` | No provider coupling |
| Contract scan / project graph build | `@fssync/core` | Reuse analyzers; extend adapter patterns carefully |
| Evidence + Living Docs | `@fssync/docs` | Shared `EvidenceReference` |
| Test Intelligence | `@fssync/test-intelligence` | Must not depend on execution |
| Passive execution reports | `@fssync/test-execution/passive` | MCP-only unsafe boundary |
| Context / retrieval | `@fssync/context`, `@fssync/retrieval` | Budgeted projections |
| Eval harness | `@fssync/eval` | Synthetic + recorded baselines |
| Provider contracts + importers | **`@fssync/intelligence` (proposed F14.2)** or staged under `packages/docs`/`core` until split justified | Internal only; no public plugin SDK |
| Orchestration | `@fssync/cli` refresh / status | Extend artifact availability states |
| MCP projections | `@fssync/mcp-server` | Passive loaders |

## 8. Compatibility risks

- Graph schema `1.1.0` must not absorb finding/telemetry edges without a major version + explicit migration.
- Duplicate `COMPATIBLE_GRAPH_SCHEMA_VERSION` constants in docs and test-intelligence are a maintenance risk (not a rewrite trigger).
- `docs/roadmap.md` still lists Living Docs / Test Intelligence as unimplemented; treat campaign docs + AGENTS.md as authoritative for shipped capability.
- Working tree on `feature/context-budget-optimization` contains substantial uncommitted F7–F13 work relative to early HEAD history; architecture docs must not assume a clean publish state.

## 9. Storage stance (summary)

JSON artifacts under `.fssync/` remain the persistence model. SQLite/FTS5 is **not** introduced in F14.1/F14.2. Re-evaluate only after demonstrated retrieval/cardinality limits (see storage ADR).
