# ADR — Canonical Identity and Correlation

- **Status:** Accepted for F14.1 (specification)
- **Date:** 2026-12-08
- **Related:** `packages/docs/src/identity.ts`, `packages/test-intelligence/src/identity.ts`, graph node ids, SourceChunk ids

## Context

Living Documentation and Test Intelligence already use deterministic fingerprint identities (`feat:`, `rule:`, `ev:`, `rel:`, `test:`, explicit `req:`). Graph nodes use analyzer-assigned ids. SourceChunks include span coordinates in ids (line shifts change chunk ids; content-hash matching recovers stable units).

Multi-provider intelligence requires correlation across files, symbols, HTTP routes, CDS/OData/UI entities, tests, tool findings, and runtime identities **without merging on bare names**.

## Decision

### Identity layers

1. **Native identity** — producer-assigned id inside an artifact (SARIF result guid, CSN qualified name, graph node id).
2. **Canonical entity id** — stable fssync id for a project-scoped entity when correlation is exact.
3. **Correlation record** — link between native identity and entity candidates with outcome + evidence.
4. **Historical alias** — previous ids retained when files rename or snapshots advance.

### Correlation outcomes

| Outcome | Meaning | Merge entities? |
| --- | --- | --- |
| `exact` | Deterministic unique match under declared keys | Yes (link) |
| `inferred` | High-confidence heuristic with recorded reason | Link marked inferred; do not collapse ids |
| `ambiguous` | Multiple plausible targets | Keep all candidates; no silent merge |
| `unresolved` | No acceptable target | Retain finding/entity as orphaned |

**Name equality alone is never sufficient for `exact`.**

### Correlation key families

| Domain | Exact keys (examples) | Insufficient alone |
| --- | --- | --- |
| Source file | project-relative POSIX path + content hash | basename |
| Source span | file + 1-based inclusive span + optional content hash | line only |
| Language symbol | file + exported/qualified name + kind (+ overload signature when available) | short name |
| HTTP operation | method + canonical `{param}` route (+ service root when multiple) | path text without method |
| OpenAPI op | operationId when unique; else method+path | summary text |
| CDS / CSN | fully qualified name (`Namespace.Entity`) + kind | local name |
| OData | service root + entity set / action / function qualified name | entity set name alone |
| UI component | file + export name (+ framework) | component display name |
| Test | framework + file + symbol (existing `testLogicalId`) | test title string |
| SARIF finding | tool.driver.name/version + ruleId + primary location + fingerprints when present | message text |
| Runtime service | resource attributes allowlist (service.name + namespace) | hostname |

### Hard cases

| Case | Policy |
| --- | --- |
| Duplicate short names | Require file/qualification; else `ambiguous` |
| Overloads | Include parameter/type fingerprint; else `ambiguous` |
| Multiple service roots | Include root/base path in key |
| Ambiguous locations | Prefer artifact URI + region; if multi-location, correlate each; do not pick first silently |
| Stale reports | Snapshot compatibility check; mark `stale` / reject merge into current if incompatible |
| Renamed files | Content-hash / git-path history (future) may yield `inferred`; keep historical evidence ids |
| Incompatible snapshots | Do not rewrite foreign snapshot evidence; may rebind containing `sourceSnapshotId` only where existing TI preservation rules apply (`originalSourceSnapshotId` retained) |

### Historical evidence preservation

- Evidence ids are content/logical fingerprints and must remain stable across refreshes when logical inputs match (existing docs helpers).
- When associations are preserved across snapshot publish, retain `originalSourceSnapshotId` (TI pattern).
- Supersession creates a new revision/link; it does not delete prior evidence records from historical stores.

### Graph protection

Correlation may store `graphNodeId` on evidence/findings. It must not invent dependency edges for quality/telemetry/Git relations.

## Consequences

- Importers emit correlation records with explicit outcomes.
- MCP projections surface ambiguity instead of fabricating unique owners.
- Future CAP handler / OData / Fiori correlation builds on qualified CSN names + route templates, not UI labels.

## Non-goals

- Fuzzy NLP entity resolution
- Auto-merge of approved requirements by similar wording
- Global unique ids across unrelated projects
