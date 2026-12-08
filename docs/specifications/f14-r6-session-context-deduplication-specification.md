# F14-R6 — Session-Scoped Context Deduplication (follow-up only)

- **Status:** Specification only — **do not implement in F14-R5**
- **Depends on:** F14-R5 structural packing (PARTIAL; within-packet consolidation opt-in)
- **Hypothesis:** H3 (session / cross-call deduplication)

## Objective

Reduce repeated source emission **across successive hybrid context assemblies in one agent session**, without weakening integrity, freshness, or explicit seed authority.

F14-R5 addresses **within-packet** overlapping/adjacent ranges. This follow-up addresses **across-call** repetition of already-delivered exact source coordinates.

## In scope (bounded)

1. Session fingerprint keyed by canonical file identity + snapshot identity + content/source hashes + exact spans.
2. Omit or pointer-replace ranges already delivered in prior envelopes when the active snapshot remains compatible.
3. Preserve provenance and omitted-evidence pointers for every suppressed range.
4. Fail closed on snapshot mismatch, stale hashes, redaction disagreements, or conflicting span claims.
5. Ablation vs frozen packing controls with embeddings disabled unless a later ADR opts in.

## Out of scope

- Production default enablement
- SQLite / durable session store (in-memory or caller-supplied map only unless a new ADR)
- New MCP tools
- Embedding experiments
- Competitor implementation copying
- Mutating ranking to hide packing defects
- Target application execution

## Acceptance sketch (freeze before coding)

- Zero integrity / budget / stale leakage in tested cases
- Measurable cross-call duplicate source reduction on overlap-heavy multi-turn scripts
- No silent loss of provenance or required omission metadata
- Deterministic output for identical session transcripts
- Explicit opt-in; legacy single-call behavior unchanged when disabled

## Non-goals for H3

Do not merge unrelated files because textual contents match. Do not invent source outside the indexed corpus. Do not implement session state inside F14-R5.
