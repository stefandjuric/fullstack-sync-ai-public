# ADR — Evidence and Observation Model

- **Status:** Accepted for F14.1 (extends Living Documentation / Test Intelligence; does not replace them)
- **Date:** 2026-12-08
- **Primary type today:** `EvidenceReference` in `@fssync/docs`

## Context

`EvidenceReference` already carries graph node ids, SourceChunk ids, file/symbol/span, content hashes, freshness, confidence, and redaction flags (`untrustedSourceData`). Test Intelligence reuses it. Framework adapters emit provenance tags (`observed` | `inferred` | `ambiguous` | `unresolved`).

External tool imports and domain models need the same spine without inventing a second evidence system or treating imported scanner output as independently verified truth.

## Decision

### Reuse `EvidenceReference` as the shared spine

Extend usage (additive fields only when required; prefer optional metadata bags over breaking schema bumps):

- Keep `id`, `kind`, `directness`, `confidence`, `freshness`, location refs, hashes, `sourceSnapshotId`, redaction fields.
- Provider observations **cite** `EvidenceReference`s; they do not embed large unredacted source by default.

### Claim classes

| Claim class | Meaning | May imply verified conclusion? |
| --- | --- | --- |
| `native-observed` | Produced by fssync analyzers from source/AST/OpenAPI | Within analyzer rules only |
| `imported-tool-claim` | Producer assertion from SARIF/Semgrep/Sonar/etc. | No — retain producer semantics |
| `human-approved` | Explicit requirement/decision | Yes (normative) |
| `inferred` | Derived by fssync heuristics | No |
| `contradiction` | Conflicting claims retained | Surfaces conflict; no auto-resolve |

**Separate imported tool claims from independently verified conclusions.** A SARIF `error` is an imported claim, not an fssync proof of a defect in production.

### Observation identity

Provider observations use deterministic ids analogous to docs helpers:

- Inputs: provider id, rule/tool identity, primary location/fingerprint, artifact content hash, snapshot id.
- Line numbers alone never define identity.
- Deduplicate within a provider+artifact using fingerprints when present; otherwise location+rule; never message-only.

### Finding identity and deduplication

| Layer | Policy |
| --- | --- |
| Within one artifact | Prefer SARIF partial fingerprints / fingerprints; else tool+rule+uri+region |
| Across refreshes | Same logical keys → same observation id when snapshot-compatible |
| Across tools | Do not merge Semgrep and ESLint findings solely by message; optional `related` links when correlation is exact |
| Suppressions | Record suppression metadata; suppressed ≠ absent |

Missing results in a report **must not** be interpreted as proof that no problems exist.

### Human review states

Reuse existing patterns:

- Requirements: draft → approved → superseded/deprecated
- Associations: suggested / accepted / rejected / stale
- Findings (new): `unreviewed` | `accepted` | `dismissed` | `suppressed-upstream` | `stale`

Dismissals must store rationale and reviewer metadata as trust-boundary records (not authentication).

### Contradiction handling

1. Detect conflicting claim classes or mutually exclusive normalized predicates.
2. Emit contradiction observation referencing both evidence ids.
3. Never silently rewrite approved requirements when observations change (existing docs invariant).
4. Prefer showing both sides in projections under budget.

### SourceChunk relationship

- Prefer citing `sourceChunkId` over inline text.
- Chunk ids may shift with line edits; matching uses `(file, kind, symbolName, enclosingSymbol, contentHash)` for incremental stability (existing chunk contract).
- Attached excerpts require `untrustedSourceData: true` and redaction via `@fssync/core` / `@fssync/context` helpers.

### Project and snapshot scoping

Every observation is scoped by `projectId` + `sourceSnapshotId` (+ optional `sourceSnapshotContentHash`). Cross-project linking is out of scope.

## Consequences

- SARIF/CSN slices normalize into observations + evidence refs, not into dependency edges.
- Eval protocols can score evidence correctness and false merges separately from retrieval IR.
- Avoid parallel “Evidence2” types in new packages; import from `@fssync/docs` or a future thin shared types package only if cycle pressure demands it.

## Non-goals

- Probability-calibrated confidence scores
- Auto-closing findings from missing reappearance without freshness context
- Embedding full source files in JSON artifacts
