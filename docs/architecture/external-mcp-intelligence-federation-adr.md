# ADR — External MCP Intelligence Federation

- **Status:** Accepted; F15-R2 implements SNAPSHOT foundation + SAP docs provider (LIVE_OPT_IN still **NOT_IMPLEMENTED**)
- **Date:** 2026-12-11
- **Iteration:** F15-R1
- **Related:** `intelligence-provider-lifecycle-adr.md`, `evidence-and-observation-model-adr.md`, `provider-security-and-trust-policy.md`, `canonical-identity-and-correlation-adr.md`, F14.4–F14.7 specs

## Context

Specialized MCP servers already provide CAP documentation search, UI5 guidance, SonarQube portfolio intelligence, Storybook component docs, Sentry/Grafana observations, and GitHub lifecycle tools. FullStack Sync AI already owns application graph, business knowledge, Test Intelligence, passive SARIF/CSN/OData importers, correlation, retrieval, and task context budgeting.

Reproducing every specialized capability natively would dilute the SAP CAP differentiation roadmap. Blindly proxying external MCP tools would surrender evidence authority, security boundaries, and context quality.

## Decision

### Strategic principle

**Reuse specialized intelligence. Own application understanding.**

### What FullStack Sync AI continues to own

- Source-code analysis and dependency graph schema `1.1.0`
- Cross-stack relationships and change impact
- Human-approved business knowledge and Living Documentation
- Test Intelligence associations and non-executing projections
- Evidence correlation, freshness, provenance, redaction
- Context retrieval, ranking, packing, and budgets
- Passive artifact importers (SARIF, CSN, OData, OpenAPI)

### When each acquisition mode is preferable

| Prefer | When |
| --- | --- |
| Native analysis | Structural truth must come from local source/AST/contract under containment rules |
| Passive import | A stable artifact (SARIF, CSN, EDMX, SBOM, coverage export) is reproducible, offline-friendly, and higher integrity than a live API |
| External MCP | Specialized knowledge is maintained elsewhere (official docs search, portfolio quality APIs, UI guidelines) and can be normalized into existing evidence contracts |
| Direct vendor API | Only if MCP is unavailable and a narrower authenticated client is justified by a later ADR |
| No integration | Capability is out of roadmap, too mutating, or agent-direct use is sufficient |

### Rejected alternatives

| Alternative | Why rejected |
| --- | --- |
| Transparent MCP proxy / arbitrary tool endpoint | Confused deputy, unbounded surface, no normalization/budgeting, annotations become fake security |
| Exposing all external tools through fssync MCP | Inflates production inventory; mixes untrusted catalogs into agent tool choice |
| Forking upstream MCP servers by default | Maintenance and supply-chain cost without measured need |
| Undocumented internal library imports | Brittle vs protocol boundary; couples release cadence |
| Silent live acquisition during ordinary `get_task_context` | Violates default-deny network/process posture and freshness honesty |
| Second graph / retrieval / evidence identity system | Breaks F14 architecture invariants |

### External MCP Provider Layer (minimal)

Design the smallest reusable layer supporting:

- Explicit provider registration and capability declarations
- Explicit configuration (disabled by default)
- Version compatibility pins
- MCP client lifecycle with approved transports only
- Tool discovery + schema validation
- Explicit tool allowlists (independent of server annotations)
- Input/output validation, timeouts, cancellation
- Bounded concurrency and response sizes
- Project and authentication isolation
- Evidence provenance, freshness evaluation, availability diagnostics
- Cache/snapshot policy and graceful degradation

Reuse existing `@fssync/intelligence` lifecycle stages:

`Discover → Plan → Collect → Validate → Normalize → Correlate → Persist → Project`

Add provider kind usage: existing `managed-external-tool` / future connector semantics remain fail-closed until a production iteration authorizes them. F15-R1 does not enable them in production packages.

### Execution modes

| Mode | Behavior |
| --- | --- |
| `DISABLED` | Default. No process creation, external requests, or integration overhead. Existing behavior preserved. |
| `SNAPSHOT` | Authorized acquisition runs separately from ordinary task-context requests. Normalize/persist reviewed evidence. Ordinary retrieval consumes persisted projections only. |
| `LIVE_OPT_IN` | Future capability. Requires explicit caller authorization plus project/provider/tool scope. Never silent. |

### Evidence authority and provenance

- Reuse `EvidenceReference` and `imported-tool-claim` (and related claim classes).
- SAP documentation = technical reference guidance, not project requirements.
- Sonar findings = imported analysis claims, not proven defects.
- Storybook stories = declared examples, not complete runtime proof.
- Sentry/Grafana = bounded observations, not complete coverage.
- External evidence cannot override human-approved requirements.
- Acquisition time ≠ analysis time; missing provenance must not be fabricated.
- Do not silently promote external relationships into verified dependency-graph edges.

Compatible extensions (additive metadata only):

- `providerId` / `providerVersion`
- `externalToolName` / `externalEvidenceId`
- `acquisitionTimestamp` / `analysisTimestamp`
- `artifactFingerprint` / `trustClassification`
- correlation outcome (`exact` \| `inferred` \| `ambiguous` \| `unresolved`)

### Context enrichment

External evidence must compete inside existing total context budgets. Do not append raw MCP responses or forward raw tool catalogs. Preserve essential source anchors and approved business knowledge. Do not raise production budgets merely to fit more providers.

### Compatibility and upgrades

- Pin provider package/image version and reviewed tool schema hashes.
- Fail closed on identity, authorization, or schema mismatch.
- Provider upgrades require re-review of allowlisted tools and threat deltas.

### Failure degradation

- Unavailable/unauthorized provider → omit external evidence, keep native/passive context.
- Timeout/cancel → bounded diagnostic, process cleanup.
- Invalid schemas/oversized payloads → reject, do not partial-persist corrupt observations.

## Consequences

- F15-R2 should implement the minimal client foundation + SAP documentation acquisition under SNAPSHOT-oriented boundaries.
- Sonar/Storybook/runtime providers remain later tracks unless a bounded SAP evaluation dependency appears.
- Production MCP inventory remains **19** until a dedicated iteration authorizes any new fssync tool.
- Public npm publication remains deferred until deep SAP CAP Enterprise Intelligence is evaluated.

## Unresolved research questions

1. Exact offline guarantees of `CDS_MCP_OFFLINE` under incomplete embedding caches (must be measured).
2. Whether CAP `search_model` can be isolated without production compiler execution policy exceptions.
3. Sonar Community Build toolset parity (live backend NOT_VERIFIED).
4. Whether SAP doc snapshots can be redistributed inside `.fssync` without Capire/model license issues.
5. Persistent vs per-acquisition provider process economics at enterprise scale.

## Non-goals

- Production gateway in F15-R1
- Automatic provider installation
- LLM-based provider routing
- Replacing CSN/OData/SARIF importers
