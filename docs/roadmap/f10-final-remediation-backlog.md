# F10 Final Remediation Backlog

- **Updated:** 2026-12-06 (F11.4)
- **Source:** F10.1–F10.10 evaluation artifacts + F11.4 remediation
- **Do not auto-schedule implementation**

## Pilot blockers

None for a **static + passive MCP** pilot, provided operators:

- Do not enable target execution via MCP
- Treat gap `NO_MATCHING_*` as review hints, not defects
- Supply GenerationSemantics for deterministic proposals
- Refresh TI/docs/graph artifacts together

## Production blockers

1. **F10.8 general untrusted-code isolation** — PARTIAL (Docker partial; host bwrap/unshare unavailable; trusted-fixture ≠ sandbox)
2. **xUnit live execution** — BLOCKED_DEPENDENCY without offline restored packages
3. **Real-world mutation effectiveness** — only synthetic paired denominator 1
4. **Requirement satisfaction / auto-approval** — must remain impossible

## Remediated in F11.4 (do not re-open without evidence)

- Backend publish endpoint impact via HTTP assertion route evidence (synthetic; real-world Synprivx P/R not recomputed)
- Explicit missing graph membership limitations for source-backed rules (no fabricated nodes)
- Technical-relevance gap derivation noise reduction
- Generation handoff expectedOutcomes from existing evidence; missing outcomes still block deterministic mode

## Noncritical improvements

- Indirect impact fan-out via shared ContentEditorPage/App (P2 relevance)
- Remaining gap derivation noise on broad non-technical rule scopes
- Unsupported-pattern diagnostics clarity
- F10.2 formal stratified discovery P/R dataset (currently NOT_AVAILABLE beyond frozen inventory)
- F10.3 ambiguous formatLabel B assertion association
- F9 editor-page / observations without graph membership (explicit limitation; membership not fabricated)
- Analyzer-level incremental analysis
- Finding-level documentation drift P/R
- Documentation clarity for MCP truncation markers when `omittedCount=0`

## Research / separately blocked

- F8.23 live agent benchmark (BLOCKED_EXTERNAL_QUOTA / INCONCLUSIVE)
- Paid external agent sessions for generation effectiveness
- Embeddings / new retrieval algorithms (not authorized)

## Completed in F10.10 (do not re-open without evidence)

- MCP deferred M04/M06/M09/M24/M25/M39/M40 dedicated cases
- Deterministic negative polarity fidelity
- Graph catalog seeding for real-world structural association/impact

## Explicit non-goals until architect acceptance

- F11.5+ packaging/publication work (authorized separately)
- New MCP tools or MCP execution modes
- Automatic proposal apply / repair loops
- Live Synprivx/Synprivy modification
