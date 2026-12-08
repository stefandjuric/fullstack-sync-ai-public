# F14-R7 — Incremental Analysis

- **Status:** Implemented experimentally — evaluation **PARTIAL** (`F14_R7_INCREMENTAL_ANALYSIS_PARTIAL`)
- **Depends on:** F14-R6 session deduplication (PARTIAL; library-layer ack receipts)
- **Roadmap note:** Subject to existing F14 retrieval-optimization roadmap; not F14.3 SAP/CSN.
- **Report:** `docs/iterations/f14-r7-incremental-analysis-report.md`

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

## Acceptance sketch (frozen before coding)

- Zero stale evidence leakage after edits
- Correct invalidation planning and conservative fallback behavior
- Deterministic normalized equivalence vs clean full rebuild on executed mutation cases
- Measurable localized-change speedups where safe reuse applies
- Full rebuild remains the default fallback for unsupported narrow scopes
