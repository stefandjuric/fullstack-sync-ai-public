# F14.7 — Unified Application Context Report

- **Date:** 2026-12-10
- **Branch:** `feature/f14-unified-application-context`
- **Base public develop:** `72751e187a5a58626fc8012b4ae4fe6a8f885aaa`
- **Verdict:** `F14_7_UNIFIED_APPLICATION_CONTEXT_COMPLETE`
- **F14.6 preserved:** `F14_6_INCREMENTAL_INTELLIGENCE_COMPLETE`

## Summary

Opt-in passive intelligence is packed into existing `@fssync/context` envelopes and exposed through MCP `get_task_context` via `includeIntelligence: true`. Defaults unchanged. MCP inventory remains 19.

## Integration seams reused

`assembleTaskContext` → lookup/retrieve/fit (and compact). Intelligence reserves a budget slice, then attaches a gated `intelligence` section. No second retrieval stack.

## MCP opt-in

Exact parameter: **`includeIntelligence`** (boolean, optional, default false/omitted).

## Trust / freshness

- `untrustedSourceData: true`
- `importedClaimsAreNotVerifiedFacts: true`
- `runtimeProven: false` / `actionable: false`
- `verifiedDependencyEdge: false`
- `satisfactionClaim: 'unverified'`
- Stale/incompatible evidence excluded from current lists
- `generationConsistencyRef` derived conservatively from persisted load availability

## Commits / publication

Filled in final response after push (avoid recursive report SHA churn).

## F14.8

See `docs/specifications/f14-8-real-world-evaluation-specification.md` — not implemented.
