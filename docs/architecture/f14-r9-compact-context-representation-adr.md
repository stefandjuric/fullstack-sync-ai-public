# ADR — F14-R9 Compact Context Representation

- **Status:** Accepted for research conclusion (no production MCP default change)
- **Date:** 2026-12-09
- **Verdict context:** `F14_R9_COMPACT_MCP_COMPLETE`

## Decision

Keep the production 19-tool MCP inventory and existing full/compact hybrid envelopes as defaults.

Accept experimental library-layer techniques where measured helpful:

- `C_optimized_refs` — ~24% smaller single-call packets vs full JSON on frozen step0
- Existing `B_compact_json` representation — also ~15% smaller cumulative multi-call sequence vs full
- `D_text_packet` as an alternate model-facing form
- Progressive `DISCOVERY` for initial exploration (cumulative multi-level can exceed a single TASK packet)

Reject / do not ship:

- `H_combined` as a stronger-than-B multi-call win on this fixture (~0.4% only)
- New production MCP tools / schema changes
- Unsafe history-only session suppression
- Equating code-aware tokenizer counts with LLM billing tokens
- Production default flips based only on synthetic success

## Rules

1. Internal integrity receipts retain hashes, fingerprints, spans, and provenance.
2. Model-facing packets may reference receipts; they must surface ambiguity, omission, and truncation warnings.
3. Pointers substitute source only when cheaper (or when acknowledgement-based session reuse applies).
4. Progressive disclosure must not invent confirmed evidence.
5. Character savings are not token savings unless measured with an approved tokenizer.

## Consequences

- F14-R10 may compare live agents with pinned competitors under explicit approval.
- No production tool rename/removal/schema change in R9.
