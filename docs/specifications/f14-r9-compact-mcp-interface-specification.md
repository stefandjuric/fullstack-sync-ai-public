# F14-R9 — Compact MCP Interface Experiment (Specification Only)

- **Status:** Evaluated in F14-R9 — see `docs/iterations/f14-r9-compact-mcp-interface-report.md` (library/harness only; production 19-tool inventory unchanged)
- **Depends on:** F14-R5 structural packing (PARTIAL), F14-R6 session deduplication (PARTIAL), F14-R8 storage decision

## Objective

Measure and reduce **MCP tool/response overhead** separately from retrieval quality, without adding production tools or changing the 19-tool inventory defaults.

## Recovered R5/R6 limitations

- R5 structural packing reduced synthetic duplicate source but **increased** serialized size in assembly comparisons.
- R6 session dedup reduced duplicate source by ~**53.4%** but increased total serialized size by ~**16.3%**.
- No proven real-client acknowledgement channel for session receipts.

## In scope (bounded experiment)

Separate and measure:

1. Tool-definition overhead (list_tools / schema payload)
2. Response metadata overhead (envelope, budgets, diagnostics)
3. Source content bytes/chars
4. Evidence pointers / receipts (without full source replay)
5. Progressive disclosure (summary → pointer → content on demand)
6. Actual agent context requirements (what callers retain across turns)

Preserve:

- All **19** production MCP tools
- Passive defaults; no execution tools
- Graph schema `1.1.0`
- Freshness fail-closed behavior
- Redaction policy

## Out of scope

- New production MCP tools
- Storage database migration
- Automatic background analysis / file watchers
- External AI calls
- Claiming token savings from character metrics alone

## Proposed experimental arms (future)

| Arm | Focus |
| --- | --- |
| M0 | Current production envelopes |
| M1 | Metadata-stripped projections |
| M2 | Pointer-first progressive disclosure |
| M3 | Session pointer reuse with explicit ack (if client channel exists) |

## Acceptance sketch

- Zero reduction in production tool count or safety gates
- Measured overhead attribution by category
- No silent source omission without pointers
- Explicit statement when character savings do not imply token savings

## Non-goals

Implementing the experiment in R8; changing public alpha defaults.
