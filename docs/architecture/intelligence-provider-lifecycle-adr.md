# ADR — Intelligence Provider Lifecycle

- **Status:** Accepted for F14.1 (specification); implementation deferred to F14.2+
- **Date:** 2026-12-08
- **Related:** `application-intelligence-v3.md`, Living Documentation ADR, artifact lifecycle ADR, framework adapter (`packages/core/src/frameworks/adapter.ts`)

## Context

Native analyzers (React/ts-morph, Roslyn ASP.NET, OpenAPI) already follow discover → analyze → normalize patterns. Future knowledge sources (SARIF, CSN, coverage, OTel, SBOM, Storybook, Git) need a shared lifecycle without a public plugin SDK or parallel engines.

Existing `FrameworkAnalyzerAdapter` is a useful precursor but is framework-scan oriented (detect + analyze into graph contributions). Importers need artifact validation, correlation, and claim-class separation that must not mutate dependency-graph traversal defaults.

## Decision

### Provider kinds

| Kind | Role | Examples |
| --- | --- | --- |
| Native analyzer | Reads project sources under containment rules | React structure, ASP.NET Roslyn, OpenAPI |
| Artifact importer | Parses user-supplied local artifacts | SARIF, CSN JSON, LCOV, TRX, CycloneDX |
| Optional managed external tool | Explicitly authorized local process (future) | Not enabled in F14.x |
| External system connector | Live remote API (future) | Not enabled in F14.x |

F14.2 implements contracts + **artifact importers** only. Managed tools and live connectors remain non-goals.

### Lifecycle stages

`Discover → Plan → Collect → Validate → Normalize → Correlate → Persist → Project`

| Stage | Meaning |
| --- | --- |
| Discover | Technology/signals present? Never implies analysis completed |
| Plan | Choose inputs, budgets, skip reasons |
| Collect | Read allowlisted local paths only |
| Validate | Schema/size/cardinality/path safety |
| Normalize | Map to internal observation/finding model; retain producer fields |
| Correlate | Bind to canonical entities with exact/inferred/ambiguous/unresolved |
| Persist | Atomic write under `.fssync/`; preserve prior valid on failure |
| Project | Bounded MCP/CLI views; redacted; prompt-injection resistant |

### Capability / readiness states

Detection must never imply completed analysis. Record independently:

| State | Meaning |
| --- | --- |
| `technology-detected` | Signals suggest the tech exists |
| `provider-available` | Code path present in this install |
| `provider-configured` | User enabled + inputs resolved |
| `analysis-completed` | Full planned collect succeeded |
| `partial-analysis` | Bounded subset completed; gaps explicit |
| `missing-evidence` | Expected artifact/source absent |
| `unsupported-input` | Format/version not handled |
| `failed-provider` | Error after attempt; prior artifacts retained |

Also retain CLI artifact availability: `AVAILABLE_CURRENT` · `AVAILABLE_STALE` · `MISSING` · `INCOMPATIBLE` · `CORRUPT` · `INCOMPLETE` · `UNSUPPORTED` · `BLOCKED`.

### Permissions and budgets

Each provider declares:

- Network: default **deny**
- Child process: default **deny**
- Path roots: project / `.fssync` / explicit artifact paths only
- Max file bytes, max findings, max nesting depth
- Timeout (for future managed tools only)
- Schema versions accepted

### Failure handling

- Fail closed on path escape, symlink escape, oversized input, XXE, remote URI fetch.
- Partial success must set `partial-analysis` and list omissions.
- Persist only after validate+normalize succeed enough to form a coherent snapshot; otherwise leave previous valid results.
- Distinguish **genuine partial analyzer execution** from **full analysis + incremental merge** (existing docs F9.6 semantics).

### Versioning

- Provider id + semver
- Input format version (e.g. SARIF 2.1.0, CSN dialect)
- Output observation schema version
- Cache key includes provider version + config hash + input hashes + dependency versions + schema version

### Ownership

- Contracts: proposed `@fssync/intelligence` (or temporary module under core/docs until package split is justified by import graph)
- Native analyzers remain in existing packages
- CLI refresh may orchestrate configured importers after docs/TI without replacing them
- MCP stays passive: load persisted projections only

## Consequences

- No public plugin SDK in F14.x
- No automatic installation or execution of Semgrep/Sonar/CodeQL/cds
- Graph enrichment from providers is correlation/projection only unless a future ADR authorizes new edge families with non-default traversal
- Extends artifact lifecycle; does not fork a second refresh engine

## Non-goals

- Dashboard
- Marketplace / third-party plugins
- Live Sonar/OTel/GitHub API connections
- Replacing `@fssync/docs` or `@fssync/test-intelligence`
