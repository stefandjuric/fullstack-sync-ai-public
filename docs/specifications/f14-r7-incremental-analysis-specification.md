# F14-R7 — Incremental Analysis (next bounded experiment)

- **Status:** Specification only — **do not implement in F14-R6**
- **Depends on:** F14-R6 session deduplication (PARTIAL; library-layer ack receipts)
- **Roadmap note:** Subject to existing F14 retrieval-optimization roadmap; not F14.3 SAP/CSN.

## Objective

Reduce end-to-end refresh/retrieval latency after localized source edits by incrementally updating graph, SourceChunk, and BM25 artefacts for changed files only — without weakening snapshot integrity or freshness fail-closed behavior.

## In scope (bounded)

1. Change detection via existing fileHashes / content hashes (no mandatory filesystem watcher daemon in the first experiment).
2. Bounded re-extraction and index patch for affected frontend files and attached graph nodes.
3. Explicit invalidation of session evidence identities whose `sourceFileHash` or snapshot fingerprint no longer matches.
4. Ablation vs full rebuild on synthetic edit sequences; embeddings remain disabled unless separately opted in.
5. Preserve graph schema `1.1.0` and BM25 index version `1.1.0` compatibility or document a versioned migration.

## Out of scope

- Always-on file watchers / background daemons without a new ADR
- SQLite migration
- Production MCP schema changes
- Cross-repo incremental sync
- Target application execution
- SAP / CSN work (separate worktree)

## Acceptance sketch (freeze before coding)

- Zero stale evidence leakage after edits
- Correct invalidation of session receipts for changed files
- Measurable rebuild-time reduction on localized edits without correctness regressions
- Full rebuild remains the default fallback
- Deterministic fingerprints for equivalent trees
