# ADR — F14-R9 Compact Context Representation

- **Status:** Accepted for research conclusion (no production MCP default change)
- **Date:** 2026-12-09
- **Verdict context:** `F14_R9_COMPACT_MCP_COMPLETE`

## Decision

Keep the production 19-tool MCP inventory and existing full/compact hybrid envelopes as defaults.

Accept experimental library-layer techniques where measured helpful:

- C_optimized_refs (experimental library)
- B_compact_json experimental representation (already exists)
- D_text_packet as alternate model-facing form (experimental)

Reject / do not ship:

- H_combined as proven multi-call size win (target missed on this fixture)
- new production MCP tools / schema changes
- unsafe history-only session suppression
- claiming code-aware tokens equal LLM tokens

## Rules

1. Internal integrity receipts retain hashes, fingerprints, spans, and provenance.
2. Model-facing packets may reference receipts; they must surface ambiguity, omission, and truncation warnings.
3. Pointers substitute source only when cheaper (or when acknowledgement-based session reuse applies).
4. Progressive disclosure must not invent confirmed evidence.
5. Character savings are not token savings unless measured with an approved tokenizer.

## Consequences

- F14-R10 may compare live agents with pinned competitors under explicit approval.
- No production tool rename/removal/schema change in R9.

## F14-R11 consolidation note

R10/R11 fixture held-out ablations attribute the reported ~18.2% serialized character reduction primarily to `representation: 'compact'` (4110→~3371), with `adaptive-combined` alone near-neutral. Compact remains **OPT_IN_ONLY** for production MCP (experimental-hybrid modes). Character reduction is still not established LLM token savings. See `docs/iterations/f14-r11-production-promotion-matrix.json`.
