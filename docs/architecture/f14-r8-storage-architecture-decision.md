# ADR — F14-R8 Storage Architecture Decision

- **Status:** Accepted for research conclusion (no production migration)
- **Date:** 2026-12-08
- **Extends:** `intelligence-storage-and-snapshot-adr.md` (F14.1)

## Context

F14-R8 measured JSON vs optimized JSON vs selective loading vs derived indexes vs disposable `node:sqlite` research on synthetic graphs up to 100k nodes, plus publication integrity/recovery.

## Decision

**Optimize existing JSON and in-memory loading**

Measured write amplification from pretty stableStringify dominates persistence cost; compact JSON and selective loading give material benefits without a database. SQLite research remains optional/deferred for production.

### Explicit non-decisions

- No production database migration
- No mandatory SQLite / FTS5 runtime dependency
- No second authoritative graph or knowledge store
- Graph edge semantics and schema `1.1.0` unchanged
- Observations/SARIF findings must not become ordinary dependency edges

### Allowed follow-ups (optional, separate iterations)

1. Compact JSON writers on hot non-human-facing artifacts where readability is unnecessary
2. Selective/lazy loading of edge lists when cold tools need symbols only
3. Optional derived symbol/file sidecars invalidated by corpus fingerprint + schema/analyzer versions
4. Revisit SQLite only if multi-GB artifacts or concurrent durable query pain is measured on real projects

## Consequences

- Production defaults remain JSON + in-memory indexes
- F14-R9 may pursue compact MCP envelopes without storage migration
- Release/export and MCP inventories unchanged by this ADR

## F14-R11 consolidation note

Compact JSON persistence and selective/lazy loading remain **REQUIRES_FOLLOW_UP** for production wiring: validate independently per artifact family, preserve atomic writes and recovery, and do not promote on initial-load latency alone. SQLite stays **REJECTED** for current architecture. See `docs/iterations/f14-r11-production-promotion-matrix.json`.
