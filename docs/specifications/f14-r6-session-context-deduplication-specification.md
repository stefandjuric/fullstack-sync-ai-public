# F14-R6 — Session-Scoped Context Deduplication

- **Status:** Implemented experimentally (library / evaluation harness) — evaluation **PARTIAL** (`F14_R6_SESSION_DEDUPLICATION_PARTIAL`)
- **Depends on:** F14-R5 structural packing (PARTIAL; within-packet consolidation opt-in)
- **Hypothesis:** H3 (session / cross-call deduplication)
- **Report:** `docs/iterations/f14-r6-session-deduplication-report.md`

## Objective

Reduce repeated source emission **across successive hybrid context assemblies in one agent session**, without weakening integrity, freshness, or explicit seed authority.

F14-R5 addresses **within-packet** overlapping/adjacent ranges. This iteration addresses **across-call** repetition of already-delivered exact source coordinates.

## In scope

1. Session fingerprint keyed by project + snapshot + canonical file + source hash + chunk id + content hash + exact span + representation + redaction policy.
2. Explicit caller acknowledgement receipts before safe suppression.
3. Compact evidence pointers with full-source recovery (`requestFullSource`).
4. Fail closed on session/project/snapshot mismatch, expiry, missing ack, or fabricated receipts.
5. Ablation vs frozen packing controls with embeddings disabled.
6. Diagnostic unsafe history-only suppression for comparison — **not an accepted feature**.

## Out of scope

- Production default enablement
- New production MCP tools or schema changes for receipts
- SQLite / durable cross-session store
- Embedding experiments
- Competitor implementation copying
- Incremental analysis / watchers (follow-up)
- Target application execution

## Lifecycle / acknowledgement / fallback

| Event | Behavior |
| --- | --- |
| Policy `off` | Stateless; legacy envelopes unchanged |
| First delivery | Record evidence identities (no source body by default) as `returned` |
| Caller receipt ack | Upgrade matching identities to `acknowledged` when session/project/snapshot match and not expired |
| Safe suppress (`ack-pointer` / `ack-realloc` / `ack-reserved`) | Replace full text with deterministic pointer only when acknowledged + hashes match + not partial + not `requestFullSource` |
| Missing / invalid / expired / cross-session receipt | Fail closed → emit full source |
| `contextReset` | Clear session ledger for that project |
| Snapshot / content hash change | Identity miss → full source |
| Stateless fallback | Always available when policy disabled or receipt rejected |

## Acceptance sketch (frozen before final evaluation)

- Zero incorrect suppression / cross-session leakage / integrity / budget violations in suite
- Measurable cross-call duplicate source reduction when baseline duplication is material
- Deterministic output for equivalent transcripts
- Explicit opt-in; MCP inventory remains 19 tools
- Unsafe history-only suppression must not be promoted
