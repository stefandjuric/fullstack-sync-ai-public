# F10 Test Intelligence — Remediation / Carry-forward Backlog

- **Updated:** 2026-12-05 (after F10.10)
- **Status:** F10.1–F10.9 implemented; F10.8 PARTIAL; F10.10 evaluation COMPLETE (architect review)
- **Canonical backlog:** `docs/roadmap/f10-final-remediation-backlog.md`

## Closed by F10.10

1. Deferred MCP scenarios M04/M06/M09/M24/M25/M39/M40 — dedicated tests added.
2. Incorrect assertion polarity — deterministic generators fixed + dedicated tests.
3. Real-world Synprivx static workflow smoke — executed on retained snapshot (graph reuse + 1 Roslyn run).
4. Graph-without-catalog structural association miss — `seedCatalogFromGraph` remediation.

## Still open

See `docs/roadmap/f10-final-remediation-backlog.md` for pilot vs production vs research separation.

## Explicit non-goals until separately authorized

- F11+
- Exposing process execution through MCP
- Automatic patch application / test repair / application fixes
- Embeddings / new retrieval algorithms
- Requirement auto-approval or mutation
- Duplicate dependency graph
- Live Synprivx/Synprivy modifications / live target execution
